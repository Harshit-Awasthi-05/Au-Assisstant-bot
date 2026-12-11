# AU Bank Conversational Search Assistant

## Step 1 — Crawl the website (`crawler/run_crawl.py`)

```bash
pip install -r requirements.txt
python -m pytest tests/ -q      # 21 tests; search tests need the db (docker compose up -d db)

python -m crawler.run_crawl --limit 30          # quick check that the site lets you in
python -m crawler.run_crawl                     # full site; later runs are incremental
python -m crawler.run_crawl --full              # force re-fetch of everything
```

How it works:
1. Reads `robots.txt`, gets the sitemap list, walks sitemap indexes recursively (gzip ok)
2. Normalises every URL: `aubank.in` → `au.bank.in`, drops `utm_*`, fragments and trailing slashes
3. Skips images, login, apply and search pages, plus anything `robots.txt` disallows
4. Fetches politely (4 workers, 0.5 s delay, retries on 429/5xx, honours `Retry-After`)
5. HTML: main content only (no nav or footer), tables kept, FAQ accordions captured
6. PDFs: found in the sitemap **and** in links inside pages, extracted page by page (see below)
7. Dedupes redirects, canonical URLs and identical content, citing the cleanest URL
8. Incremental runs skip pages whose sitemap `lastmod` hasn't changed and use ETag / If-Modified-Since for the rest. A 404 removes the page; a temporary error keeps the last good copy.

Outputs in `data/`:
| File | Used by |
|---|---|
| `pages.jsonl` | Indexer: one record per HTML page or PDF page (`url, title, text, tables_md, lang, category, citation_url, content_hash`) |
| `crawl_report.json` | Admin page: counts, failures, `changed` (re-embed these) and `removed` (delete these) |
| `crawl_state.json` | Next incremental run |

If the site blocks the bot, set a browser user agent: `export CRAWLER_USER_AGENT="Mozilla/5.0 ..."`

## Step 2 — Chunking (`indexer/chunk.py`)

```bash
python -m indexer.chunk          # data/pages.jsonl -> data/chunks.jsonl, prints stats
```

| Content | How it's chunked |
|---|---|
| Normal text | Split at headings, then packed to ~350 words (max 500), ~50-word overlap |
| Tables | One chunk each, with the line just above it as a caption; big tables split by rows, header repeated |
| FAQs | One question + answer per chunk (stray duplicate answers removed) |
| PDFs | Headings like "1. Overview" detected; a section that crosses a page break keeps its heading; table rows aren't indexed twice |
| Tiny bits | Merged into a neighbour; kept alone only if they contain a number (phone, rate) |

Each chunk has `text` (shown to users and the LLM) and `embed_text` (the same text with a
`Title > Section > Subsection (PDF page N)` header in front, which is what gets embedded).
Other fields: `chunk_id, url, citation_url, chunk_type, section_path, lang, category,
word_count, content_hash` (used to re-embed only changed chunks).

Check the printed stats after each run: a median text chunk of roughly 150–350 words is healthy.

## Step 3 — Embeddings (`indexer/embed.py`)

```bash
export AWS_REGION=us-east-1      # the region where your sandbox has Bedrock model access

# pick the model on a sample first (same 500 chunks for both)
python -m indexer.embed --model cohere-multilingual-v3 --limit 500
python -m indexer.embed --model titan-v2 --limit 500

# then embed everything with the winner
python -m indexer.embed --model cohere-multilingual-v3

# no AWS access yet? test the whole pipeline offline
python -m indexer.embed --model fake
```

| Model key | Bedrock ID | Dims | Notes |
|---|---|---|---|
| `cohere-multilingual-v3` | `cohere.embed-multilingual-v3` | 1024 | Separate document/query modes; **512-token (~2,048 char) input limit**, 96 texts per call |
| `titan-v2` | `amazon.titan-embed-text-v2:0` | 1024 | 8K-token input; one text per call (run in parallel) |

**If you use Cohere**, re-chunk smaller first so nothing gets cut off:
`python -m indexer.chunk --target-words 250 --max-words 300`
The embed step reports `truncated_inputs`; aim for roughly zero.

- Cache: `data/embed_cache.sqlite`, keyed by model + chunk hash, so re-runs only pay for new or changed chunks
- Output: `data/vectors/<model>.npz` (vectors aligned with `chunk_ids`), loaded into the database in the next step
- Query side: `get_embedder(model).embed_query(text)` uses the `search_query` mode, which Cohere needs for good results
- Errors: missing model access, credentials or wrong region print a hint on what to fix

## Step 4 — Database + hybrid search

```bash
cp .env.example .env            # set a long random ADMIN_API_KEY before using Compose
# Then load it for local Python commands: set -a; source .env; set +a
docker compose up -d db         # Postgres 16 + pgvector (also creates aubank_test for tests)

python -m indexer.store --model cohere-multilingual-v3        # load chunks + vectors
python -m api.rag.retrieve "FD rate for senior citizens"      # try a search
```

**Sync (`indexer/store.py`)**: after each crawl → chunk → embed, re-run it. It only writes changed
chunks, deletes removed ones, and **refuses** if the new data is under half the current index
(a broken crawl can't wipe your search; `--force` overrides).

**Search (`api/rag/retrieve.py`)**, per question:
1. Keyword: Postgres full-text, OR-query of the meaningful words. Hinglish fillers (kya, hai, kaise)
   are dropped, a few Hinglish words are mapped (byaj→interest, khata→account), and abbreviations
   expanded (FD→fixed deposit). Title/section matches weigh most; exact tokens like "15G" and Hindi words are kept.
2. Vector: pgvector HNSW, cosine, same model as the chunks (query mode for Cohere)
3. Top 20 from each are merged with Reciprocal Rank Fusion
4. Top 20 reranked by Cohere Rerank 3.5 on Bedrock (`RERANK_REGION`; **not available in ap-south-1**)
5. At most 2 chunks per page in the final top k; returns timings per stage

`RERANKER=overlap` or `none` and `EMBED_MODEL=fake` run everything offline.

## Step 5 — Retrieval test (`eval/retrieval_eval.py`)

```bash
python -m eval.retrieval_eval --label      # shows top 5 for each unlabelled question
# copy the correct URL(s) into eval/questions.jsonl -> expected_urls
python -m eval.retrieval_eval              # Hit@1, Hit@5, MRR for keyword / vector / hybrid / hybrid+rerank
```

The report (saved to `eval/results/`) also breaks results down by language and category, lists every
miss with what came back instead, and compares top rerank scores for answerable vs unanswerable
questions, which is how you pick the "I couldn't find this" threshold for the answer step.
Target: Hit@5 ≥ 85% with hybrid_rerank before building answers. Run it once per embedding model to choose.

## PDF extraction (`crawler/pdf_extract.py`)

Turns AU Bank PDFs (schedule of charges, rate cards, policies, Citizen's Charter) into
page-level records ready for chunking and embedding.

What it does:
- Downloads with retries, redirect following, a 40 MB size cap and a `%PDF` check
- Extracts text in reading order and removes repeated headers, footers and page numbers
- Converts tables (ruled and borderless) to Markdown, so fee and rate rows stay intact
- Tags each page's language (`en` / `hi` / `mixed`) for Hindi PDFs
- Flags scanned pages (`needs_ocr`) instead of silently indexing nothing
- Uses a SHA-256 content hash so the daily refresh skips unchanged PDFs
- Gives every page a `citation_url` like `…/charges.pdf#page=3`, which opens the exact page

### Setup
```bash
pip install -r requirements.txt
python -m pytest tests/ -q
```

### Run
```bash
# one PDF
python -m crawler.pdf_extract --url https://www.au.bank.in/notice-board-language/Citizen-Charter/English.pdf

# many PDFs (one URL per line; the sitemap crawler will produce this list)
python -m crawler.pdf_extract --urls-file data/pdf_urls.txt --out data/pdf_pages.jsonl --delay 1
```

Output:
- `data/pdf_pages.jsonl` has one record per page: `url, title, page, text, tables_md, lang, needs_ocr, citation_url`
- `data/pdf_pages_docs.jsonl` has one record per PDF: `content_hash, page_count, status (ok/unchanged/error), error`, which feeds the admin crawl-status page

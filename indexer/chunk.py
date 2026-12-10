"""
Split crawled pages into retrieval chunks.

  python -m indexer.chunk                       # data/pages.jsonl -> data/chunks.jsonl
  python -m indexer.chunk --in X --out Y

Rules:
  - text is split at headings first, then packed to ~350 words (max 500) on
    paragraph boundaries, with ~50 words of overlap between neighbours
  - every table is its own chunk (big tables split by rows, header repeated)
  - every FAQ question stays with its answer, one chunk each
  - tiny leftovers are merged into a neighbour instead of being indexed alone
  - each chunk carries a context header "Title > Section > Subsection" that is
    embedded with the text (embed_text) but kept out of the display text (text)
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import statistics
from collections import Counter
from dataclasses import asdict, dataclass, field
from pathlib import Path

from crawler.pdf_extract import detect_lang

TARGET_WORDS = 350
MAX_WORDS = 500
OVERLAP_WORDS = 50
MIN_WORDS = 30          # smaller text chunks get merged into a neighbour
DROP_BELOW_WORDS = 8    # ...or dropped if they can't be merged and say nothing useful

HEADING = re.compile(r"^(#{1,6})\s+(.*\S)\s*$")
FAQ_Q = re.compile(r"^\*\*Q:\s*(.+?)\*\*\s*$")
FAQ_A = re.compile(r"^A:\s*(.+)$")
SENTENCE_END = re.compile(r"(?<=[.!?।])\s+")
# PDF text has no markdown headings; catch "1. Overview", "2.3 Fees", "SCHEDULE OF CHARGES"
PDF_HEADING = re.compile(r"^(\d+(\.\d+)*\.?\s+[A-Z][^.]{2,80}|[A-Z][A-Z0-9 &/,()\-]{4,80})$")
TITLE_SUFFIX = re.compile(r"\s*[|\-–—]\s*AU (Small Finance )?Bank.*$", re.I)


LIGATURES = str.maketrans({"\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl", "\ufb05": "st", "\ufb06": "st"})
UI_LEFTOVERS = re.compile(r"(?im)(?:^[ \t]*(?:see|read|view) (?:more|less|all)[ \t]*$\n?|[ \t]+(?:see|read) (?:more|less)[ \t]*$)")


@dataclass
class Block:
    kind: str                     # text | table | faq
    text: str
    path: list[str] = field(default_factory=list)


@dataclass
class Chunk:
    chunk_id: str
    doc_id: str
    url: str
    citation_url: str
    title: str
    section_path: list[str]
    chunk_type: str
    text: str
    embed_text: str
    word_count: int
    lang: str
    category: str
    source_type: str
    page: int | None
    last_modified: str | None
    content_hash: str


INVISIBLE = re.compile("[\u200b\u200c\u200d\u2060\ufeff\u00ad]")


def words(s: str) -> int:
    return len(s.split())


def clean_title(title: str, url: str) -> str:
    title = TITLE_SUFFIX.sub("", title or "").strip()
    if title and " " not in title:          # filename-style: "UC1_Search_Assistant"
        title = re.sub(r"[_\-]+", " ", title).strip()
    if title.islower():                     # "fd rates" from a filename -> "Fd Rates"
        title = title.title()
    if not title:
        slug = url.rstrip("/").split("/")[-1].split("#")[0]
        title = re.sub(r"\.pdf$", "", slug, flags=re.I).replace("-", " ").replace("_", " ").title()
    return title


# ---------------------------------------------------------------- parsing into blocks

def parse_markdown(text: str) -> list[Block]:
    """HTML pages: walk the markdown keeping track of the heading path."""
    blocks: list[Block] = []
    path: list[tuple[int, str]] = []
    para: list[str] = []
    table: list[str] = []
    lines = text.splitlines()

    def cur_path():
        return [h for _, h in path]

    def flush_para():
        if para:
            blocks.append(Block("text", "\n".join(para).strip(), cur_path()))
            para.clear()

    def flush_table():
        if table:
            blocks.append(Block("table", "\n".join(table), cur_path()))
            table.clear()

    i = 0
    while i < len(lines):
        line = lines[i].rstrip()
        stripped = line.strip()

        if stripped.startswith("|"):
            flush_para()
            table.append(stripped)
            i += 1
            continue
        flush_table()

        m = HEADING.match(stripped)
        if m:
            flush_para()
            level, heading = len(m.group(1)), m.group(2).strip()
            path = [(l, h) for l, h in path if l < level] + [(level, heading)]
            i += 1
            continue

        q = FAQ_Q.match(stripped)
        if q:
            flush_para()
            answer = []
            i += 1
            while i < len(lines) and not FAQ_Q.match(lines[i].strip()) \
                    and not HEADING.match(lines[i].strip()):
                a = lines[i].strip()
                if a:
                    am = FAQ_A.match(a)
                    answer.append(am.group(1) if am else a)
                i += 1
            if answer:
                blocks.append(Block("faq", f"Q: {q.group(1)}\nA: {' '.join(answer)}",
                                    [h for h in cur_path() if h.lower() != "faqs"]))
            continue

        if not stripped:
            flush_para()
        else:
            para.append(stripped)
        i += 1

    flush_para()
    flush_table()
    return _drop_faq_echoes(blocks)


def _drop_faq_echoes(blocks: list[Block]) -> list[Block]:
    """Accordion answers often also appear as loose paragraphs; keep only the FAQ copy."""
    answers = {_norm(b.text.split("\nA: ", 1)[1]) for b in blocks if b.kind == "faq"}
    return [b for b in blocks if not (b.kind == "text" and _norm(b.text) in answers)]


def _norm(s: str) -> str:
    return re.sub(r"\W+", " ", s).strip().lower()


def parse_pdf_page(text: str, tables_md: list[str], start_path: list[str] | None = None) -> list[Block]:
    """PDF pages: detect numbered/ALL-CAPS headings, drop lines that are table rows
    (they are indexed via tables_md instead), group the rest into paragraphs."""
    table_rows = set()
    for t in tables_md:
        for row in t.splitlines():
            cells = [c.strip() for c in row.strip("|").split("|")]
            if cells and not set("".join(cells)) <= set("-: "):
                table_rows.add(_norm(" ".join(cells)))

    blocks: list[Block] = []
    path: list[str] = list(start_path or [])
    para: list[str] = []

    def flush():
        if para:
            blocks.append(Block("text", " ".join(para).strip(), list(path)))
            para.clear()

    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            flush()
            continue
        if _norm(line) in table_rows:
            continue
        if PDF_HEADING.match(line) and words(line) <= 12 and not line.endswith((".", ",", ";")):
            flush()
            path = [line.title() if line.isupper() else line]
            continue
        para.append(line)
    flush()

    blocks += [Block("table", t, list(path)) for t in tables_md]
    return blocks


# ---------------------------------------------------------------- packing into chunks

def split_long(text: str, limit: int) -> list[str]:
    """Split one oversized paragraph by sentences (or words as a last resort)."""
    if words(text) <= limit:
        return [text]
    parts, cur = [], []
    for sent in SENTENCE_END.split(text):
        if cur and words(" ".join(cur + [sent])) > limit:
            parts.append(" ".join(cur))
            cur = []
        if words(sent) > limit:
            toks = sent.split()
            parts += [" ".join(toks[i:i + limit]) for i in range(0, len(toks), limit)]
        else:
            cur.append(sent)
    if cur:
        parts.append(" ".join(cur))
    return parts


def tail_words(text: str, n: int) -> str:
    """Last whole sentences of `text`, at most n words, so overlap never starts mid-sentence."""
    if words(text) <= n:
        return ""
    picked: list[str] = []
    for sent in reversed(SENTENCE_END.split(text)):
        if words(" ".join([sent] + picked)) > n:
            break
        picked.insert(0, sent)
    return " ".join(picked)


def pack_text(blocks: list[Block]) -> list[Block]:
    """Group consecutive text blocks with the same heading path into ~TARGET-word chunks."""
    out: list[Block] = []
    group: list[Block] = []

    def emit_group():
        if not group:
            return
        paras = [p for b in group for p in split_long(b.text, MAX_WORDS - OVERLAP_WORDS)]
        cur: list[str] = []
        for p in paras:
            if cur and words("\n\n".join(cur + [p])) > TARGET_WORDS:
                out.append(Block("text", "\n\n".join(cur), group[0].path))
                overlap = tail_words(cur[-1], OVERLAP_WORDS) if words(cur[-1]) > OVERLAP_WORDS else cur[-1]
                cur = [overlap] if overlap and words(overlap) + words(p) <= MAX_WORDS else []
            cur.append(p)
        if cur:
            out.append(Block("text", "\n\n".join(cur), group[0].path))
        group.clear()

    for b in blocks:
        if b.kind != "text":
            emit_group()
            out.append(b)
        elif group and group[0].path != b.path:
            emit_group()
            group.append(b)
        else:
            group.append(b)
    emit_group()
    return out


def split_table(table: str) -> list[str]:
    """Split a big table by rows; every part repeats the caption and header row."""
    lines = table.splitlines()
    first = next((i for i, l in enumerate(lines) if l.startswith("|")), 0)
    caption, rows = lines[:first], lines[first:]
    if words(table) <= MAX_WORDS:
        return [table]
    if len(rows) < 4:  # one or two giant rows: fall back to plain splitting
        return split_long(table, MAX_WORDS)
    header, body = caption + rows[:2], rows[2:]
    parts, cur = [], []
    for r in body:
        if cur and words("\n".join(header + cur + [r])) > TARGET_WORDS:
            parts.append("\n".join(header + cur))
            cur = []
        cur.append(r)
    if cur:
        parts.append("\n".join(header + cur))
    return parts


def split_faq(text: str) -> list[str]:
    """A very long FAQ answer is split by sentences; each part repeats the question."""
    if words(text) <= MAX_WORDS or "\nA: " not in text:
        return [text]
    q, a = text.split("\nA: ", 1)
    room = max(60, TARGET_WORDS - words(q))
    return [f"{q}\nA: {part}" for part in split_long(a, room)]


def merge_small(blocks: list[Block]) -> list[Block]:
    """Fold tiny text chunks into a neighbour from the same section."""
    out: list[Block] = []
    for b in blocks:
        prev = out[-1] if out else None
        if (b.kind == "text" and words(b.text) < MIN_WORDS and prev and prev.kind == "text"
                and prev.path == b.path and words(prev.text) + words(b.text) <= MAX_WORDS):
            prev.text = f"{prev.text}\n\n{b.text}"
            continue
        if (prev and prev.kind == "text" and words(prev.text) < MIN_WORDS
                and b.kind in ("text", "table") and prev.path == b.path
                and words(prev.text) + words(b.text) <= MAX_WORDS):
            # short lead-in joins the next chunk; for tables it acts as a caption
            b.text = f"{prev.text}\n\n{b.text}"
            out.pop()
        out.append(b)
    # keep short chunks that carry facts (numbers, phone, rates); drop empty fluff
    return [b for b in out if b.kind != "text" or words(b.text) >= DROP_BELOW_WORDS
            or re.search(r"\d", b.text)]


# ---------------------------------------------------------------- per record

def chunk_record(rec: dict, carry_path: list[str] | None = None) -> list[Chunk]:
    """carry_path: last heading of the previous PDF page, so a section that runs
    across a page break keeps its heading."""
    title = clean_title(rec.get("title", ""), rec["url"])
    body = INVISIBLE.sub("", rec.get("text", ""))
    body = UI_LEFTOVERS.sub("", body).translate(LIGATURES)
    tables = [INVISIBLE.sub("", t).translate(LIGATURES) for t in rec.get("tables_md") or []]
    if rec.get("source_type") == "pdf":
        blocks = parse_pdf_page(body, tables, carry_path or [])
    else:
        blocks = parse_markdown(body)
        blocks += [Block("table", t, []) for t in tables]

    # the page title is usually repeated as the H1; don't put it in the path twice
    for b in blocks:
        if b.path and _norm(b.path[0]) == _norm(title):
            b.path = b.path[1:]

    expanded: list[Block] = []
    for b in merge_small(pack_text(blocks)):
        if b.kind == "table":
            expanded += [Block("table", t, b.path) for t in split_table(b.text)]
        elif b.kind == "faq":
            expanded += [Block("faq", t, b.path) for t in split_faq(b.text)]
        else:
            expanded.append(b)

    chunks = []
    page = rec.get("page")
    for i, b in enumerate(expanded):
        header = " > ".join([title] + b.path)
        if page:
            header += f" (PDF page {page})"
        text = b.text.strip()
        h = hashlib.sha256(f"{header}\n{text}".encode()).hexdigest()
        chunks.append(Chunk(
            chunk_id=f"{rec['doc_id']}-{page or 0}-{i}",
            doc_id=rec["doc_id"], url=rec["url"],
            citation_url=rec.get("citation_url") or rec["url"],
            title=title, section_path=b.path, chunk_type=b.kind,
            text=text, embed_text=f"{header}\n\n{text}",
            word_count=words(text), lang=detect_lang(text),
            category=rec.get("category", ""), source_type=rec.get("source_type", "html"),
            page=page, last_modified=rec.get("last_modified"), content_hash=h,
        ))
    return chunks


# ---------------------------------------------------------------- what not to index

# Documents that add noise but no answers for an English/Hindi/Hinglish assistant.
# Edit freely; matched against the page URL, case-insensitive. Use --keep-all to disable.
EXCLUDE_URL = re.compile(
    r"(?i)(?:[-_ .]|%20)(?:assamese|bengali|bangla|gujarati|gujrati|kannada|malayalam|marathi|"
    r"odia|oriya|punjabi|tamil|telugu|urdu|nepali|konkani)(?:[-_ .]|%20|\.pdf)"   # other-language copies
    r"|/loan-agreements/"                                                          # loan agreement / sanction letter templates
    r"|customer[-_ ]?service[-_ ]?menu|customer[-_ ]?updation"                     # blank service / re-KYC forms
    # --- investor / regulatory / marketing documents customers rarely ask about ---
    r"|/pdfs/quaterly-reports/"                                                    # investor presentations, quarterly results
    r"|/content-fragmnets/disclosure"                                              # regulatory disclosures
    r"|/pdf/reporting/"                                                            # annual / BRSR reports
    r"|/pdfs/regulatory-disclosures/"
    r"|/pdf/au-select/"                                                            # multi-column wealth brochures (garbled)
    r"|/pdfs/press-release/"
    r"|/pdfs/other-reports/"
    r"|/campaign/tnc"                                                              # expired campaign terms
    r"|bankers-guide-for-customers-with-special-needs"                             # accessibility guide
    r"|/pdf/brand-identity/"                                                       # brand guidelines
)


def is_garbled(text: str) -> bool:
    """Broken font encoding in a PDF shows up as stray Latin Extended characters (Ʊ Ĵ ƨ ...)."""
    letters = [ch for ch in text if ch.isalpha()]
    if len(letters) < 20:
        return False
    odd = sum(1 for ch in letters if 0x0100 <= ord(ch) <= 0x02AF)
    return odd / len(letters) > 0.03


# ---------------------------------------------------------------- CLI

def main():
    ap = argparse.ArgumentParser(description="Chunk crawled pages for indexing")
    ap.add_argument("--in", dest="inp", default="data/pages.jsonl")
    ap.add_argument("--out", default="data/chunks.jsonl")
    ap.add_argument("--target-words", type=int, default=TARGET_WORDS,
                    help="use ~250 for Cohere Embed v3 (512-token input limit)")
    ap.add_argument("--max-words", type=int, default=MAX_WORDS,
                    help="use ~300 for Cohere Embed v3")
    ap.add_argument("--keep-all", action="store_true",
                    help="do not drop other-language copies, blank forms or garbled PDFs")
    args = ap.parse_args()
    globals().update(TARGET_WORDS=args.target_words, MAX_WORDS=args.max_words,
                     OVERLAP_WORDS=min(OVERLAP_WORDS, args.target_words // 5))

    with open(args.inp, encoding="utf-8") as f:
        records = [json.loads(line) for line in f]
    records.sort(key=lambda r: (r["doc_id"], r.get("page") or 0))

    dropped = Counter()
    if not args.keep_all:
        kept = []
        for r in records:
            if EXCLUDE_URL.search(r["url"]):
                dropped["excluded by URL"] += 1
            elif r.get("source_type") == "pdf" and is_garbled(r.get("text", "")):
                dropped["garbled PDF text"] += 1
            else:
                kept.append(r)
        records = kept

    n_docs, empty_docs, all_chunks = len(records), [], []
    last_path: dict[str, list[str]] = {}
    for rec in records:
        carry = last_path.get(rec["doc_id"]) if rec.get("source_type") == "pdf" else None
        cs = chunk_record(rec, carry)
        if not cs:
            empty_docs.append(rec["citation_url"])
        elif rec.get("source_type") == "pdf":
            last_path[rec["doc_id"]] = cs[-1].section_path
        all_chunks += cs

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", encoding="utf-8") as f:
        for c in all_chunks:
            f.write(json.dumps(asdict(c), ensure_ascii=False) + "\n")

    wc = [c.word_count for c in all_chunks if c.chunk_type == "text"] or [0]
    if dropped:
        print("dropped records:", dict(dropped))
    print(f"{n_docs} page records -> {len(all_chunks)} chunks -> {out}")
    print("by type:", dict(Counter(c.chunk_type for c in all_chunks)))
    print("by lang:", dict(Counter(c.lang for c in all_chunks)))
    print(f"text chunk words: median {statistics.median(wc):.0f}, max {max(wc)}, "
          f"under {MIN_WORDS}: {sum(w < MIN_WORDS for w in wc)}")
    if empty_docs:
        print(f"{len(empty_docs)} records produced no chunks, e.g. {empty_docs[:3]}")


if __name__ == "__main__":
    main()
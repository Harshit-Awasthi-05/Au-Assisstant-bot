"""
PDF extraction for the AU Bank assistant.

Turns a PDF (URL or local file) into clean, citation-ready page records:
  - text per page (reading order), with repeated headers/footers removed
  - tables converted to Markdown (fee schedules, rate cards)
  - language guess per page (en / hi / mixed) for multilingual retrieval
  - scanned-page detection (flags pages that need OCR)
  - content hash so the daily refresh can skip unchanged PDFs

Usage:
  python -m crawler.pdf_extract --url https://www.au.bank.in/some.pdf
  python -m crawler.pdf_extract --file local.pdf
  python -m crawler.pdf_extract --urls-file data/pdf_urls.txt --out data/pdf_pages.jsonl
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import time
from collections import Counter
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import httpx
import pymupdf

USER_AGENT = "AUBankAssistantCrawler/0.1 (+hackathon project)"
MAX_PDF_BYTES = 40 * 1024 * 1024  # skip giant annual reports above 40 MB
MAX_PAGES = 60                    # long documents: only the first pages are indexed
TABLE_BUDGET_S = 40               # stop looking for tables after this long per PDF
MIN_CHARS_FOR_TEXT_PAGE = 40      # fewer chars than this -> probably scanned
HEADER_FOOTER_LINES = 3           # lines at top/bottom checked for repetition
REPEAT_RATIO = 0.6                # line on >=60% of pages -> header/footer

DEVANAGARI = re.compile(r"[ऀ-ॿ]")
LATIN = re.compile(r"[A-Za-z]")


@dataclass
class PageRecord:
    doc_id: str
    url: str
    title: str
    page: int                 # 1-based, used in citations: url#page=N
    text: str
    tables_md: list[str] = field(default_factory=list)
    lang: str = "en"
    needs_ocr: bool = False
    char_count: int = 0

    @property
    def citation_url(self) -> str:
        return f"{self.url}#page={self.page}"


@dataclass
class DocRecord:
    doc_id: str
    url: str
    title: str
    page_count: int
    content_hash: str
    fetched_at: str
    last_modified: str | None
    pages_needing_ocr: list[int]
    status: str = "ok"
    error: str | None = None


# ---------------------------------------------------------------- fetching

def fetch_pdf(url: str, client: httpx.Client | None = None, retries: int = 3) -> tuple[bytes, str | None]:
    """Download a PDF. Returns (bytes, last_modified_header)."""
    own_client = client is None
    client = client or httpx.Client(
        headers={"User-Agent": USER_AGENT}, follow_redirects=True, timeout=30
    )
    try:
        last_err: Exception | None = None
        for attempt in range(retries):
            try:
                with client.stream("GET", url) as r:
                    r.raise_for_status()
                    ctype = r.headers.get("content-type", "")
                    if "pdf" not in ctype and not url.lower().endswith(".pdf"):
                        raise ValueError(f"not a PDF (content-type={ctype})")
                    size = int(r.headers.get("content-length") or 0)
                    if size > MAX_PDF_BYTES:
                        raise ValueError(f"PDF too large ({size} bytes)")
                    data = b""
                    for chunk in r.iter_bytes():
                        data += chunk
                        if len(data) > MAX_PDF_BYTES:
                            raise ValueError("PDF too large (streamed)")
                    if not data.startswith(b"%PDF"):
                        raise ValueError("response is not a PDF file")
                    return data, r.headers.get("last-modified")
            except (httpx.TransportError, httpx.HTTPStatusError) as e:
                last_err = e
                # don't retry 404/403 - they won't fix themselves
                if isinstance(e, httpx.HTTPStatusError) and e.response.status_code < 500:
                    raise
                time.sleep(2 ** attempt)
        raise last_err  # type: ignore[misc]
    finally:
        if own_client:
            client.close()


# ---------------------------------------------------------------- cleaning

def _norm_line(line: str) -> str:
    """Normalise a line for header/footer comparison (page numbers vary)."""
    return re.sub(r"\d+", "#", line.strip().lower())


def find_repeated_lines(pages_lines: list[list[str]]) -> set[str]:
    """Lines appearing at the top/bottom of most pages = headers/footers."""
    if len(pages_lines) < 3:
        return set()
    counts: Counter[str] = Counter()
    for lines in pages_lines:
        edge = lines[:HEADER_FOOTER_LINES] + lines[-HEADER_FOOTER_LINES:]
        counts.update({_norm_line(l) for l in edge if l.strip()})
    threshold = REPEAT_RATIO * len(pages_lines)
    return {l for l, c in counts.items() if c >= threshold}


PAGE_NUM_ONLY = re.compile(r"^\s*(page\s*)?\d+\s*(of\s*\d+)?\s*$", re.I)


def clean_text(lines: list[str], repeated: set[str]) -> str:
    kept = [
        l for l in lines
        if _norm_line(l) not in repeated and not PAGE_NUM_ONLY.match(l)
    ]
    text = "\n".join(kept)
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)       # join hyphenated words
    text = re.sub(r"[ \t ]+", " ", text)            # collapse spaces
    text = re.sub(r"[•●▪■◦]\s*", "- ", text)             # normalise bullets
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def detect_lang(text: str) -> str:
    deva, latin = len(DEVANAGARI.findall(text)), len(LATIN.findall(text))
    total = deva + latin
    if total == 0:
        return "unknown"
    ratio = deva / total
    if ratio > 0.7:
        return "hi"
    if ratio > 0.15:
        return "mixed"
    return "en"


# ---------------------------------------------------------------- tables

def table_to_markdown(rows: list[list[str | None]]) -> str | None:
    rows = [[(c or "").replace("\n", " ").strip() for c in r] for r in rows if r]
    rows = [r for r in rows if any(r)]
    if len(rows) < 2 or max(len(r) for r in rows) < 2:
        return None
    width = max(len(r) for r in rows)
    rows = [r + [""] * (width - len(r)) for r in rows]
    header, body = rows[0], rows[1:]
    md = ["| " + " | ".join(header) + " |", "|" + "---|" * width]
    md += ["| " + " | ".join(r) + " |" for r in body]
    return "\n".join(md)


def extract_tables(doc: "pymupdf.Document") -> dict[int, list[str]]:
    """page_number (1-based) -> list of markdown tables.

    PyMuPDF's table finder handles both ruled tables and borderless rate
    cards. Rows of tables it misses still survive line-by-line in page text.
    """
    out: dict[int, list[str]] = {}
    started = time.time()
    for i, page in enumerate(doc, start=1):
        if i > MAX_PAGES or time.time() - started > TABLE_BUDGET_S:
            break  # table finding is the slow part; text of later pages is still kept
        try:
            found = page.find_tables().tables
        except Exception as e:  # tables are a bonus; never fail the doc for them
            print(f"  [warn] table extraction failed on page {i}: {e}", file=sys.stderr)
            continue
        tables = [md for t in found if (md := table_to_markdown(t.extract()))]
        if tables:
            out[i] = tables
    return out


# ---------------------------------------------------------------- main extraction

def make_doc_id(url: str) -> str:
    return hashlib.sha1(url.encode()).hexdigest()[:16]


def extract_pdf(
    pdf_bytes: bytes, url: str, last_modified: str | None = None
) -> tuple[DocRecord, list[PageRecord]]:
    doc_id = make_doc_id(url)
    content_hash = hashlib.sha256(pdf_bytes).hexdigest()
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")

    title = (doc.metadata or {}).get("title") or ""
    if not title or title.lower() in {"untitled", "(anonymous)", "anonymous", "microsoft word"} \
            or title.lower().endswith((".doc", ".docx")):
        title = Path(url.split("?")[0]).stem.replace("-", " ").replace("_", " ")

    # 1st pass: raw lines per page (sort=True gives reading order)
    pages_lines = [
        [l for l in page.get_text("text", sort=True).splitlines()]
        for page in list(doc)[:MAX_PAGES]
    ]
    repeated = find_repeated_lines(pages_lines)
    tables = extract_tables(doc)

    records: list[PageRecord] = []
    ocr_pages: list[int] = []
    for i, lines in enumerate(pages_lines, start=1):
        text = clean_text(lines, repeated)
        needs_ocr = len(text) < MIN_CHARS_FOR_TEXT_PAGE and bool(doc[i - 1].get_images())
        if needs_ocr:
            ocr_pages.append(i)
        page_tables = tables.get(i, [])
        if not text and not page_tables:
            continue
        records.append(PageRecord(
            doc_id=doc_id, url=url, title=title, page=i, text=text,
            tables_md=page_tables, lang=detect_lang(text),
            needs_ocr=needs_ocr, char_count=len(text),
        ))

    doc_rec = DocRecord(
        doc_id=doc_id, url=url, title=title, page_count=len(doc),
        content_hash=content_hash,
        fetched_at=datetime.now(timezone.utc).isoformat(),
        last_modified=last_modified, pages_needing_ocr=ocr_pages,
    )
    doc.close()
    return doc_rec, records


def process_url(url: str, client: httpx.Client | None = None,
                known_hashes: dict[str, str] | None = None):
    """Fetch + extract. Skips extraction if hash unchanged since last crawl."""
    try:
        data, lastmod = fetch_pdf(url, client)
    except Exception as e:
        return DocRecord(make_doc_id(url), url, "", 0, "", datetime.now(timezone.utc).isoformat(),
                         None, [], status="error", error=str(e)), []
    h = hashlib.sha256(data).hexdigest()
    if known_hashes and known_hashes.get(url) == h:
        return DocRecord(make_doc_id(url), url, "", 0, h, datetime.now(timezone.utc).isoformat(),
                         lastmod, [], status="unchanged"), []
    try:
        return extract_pdf(data, url, lastmod)
    except Exception as e:
        return DocRecord(make_doc_id(url), url, "", 0, h, datetime.now(timezone.utc).isoformat(),
                         lastmod, [], status="error", error=f"parse failed: {e}"), []


# ---------------------------------------------------------------- CLI

def _write(out: Path, doc: DocRecord, pages: list[PageRecord]):
    with out.open("a", encoding="utf-8") as f:
        for p in pages:
            row = asdict(p) | {"citation_url": p.citation_url}
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    with out.with_name(out.stem + "_docs.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps(asdict(doc), ensure_ascii=False) + "\n")


def main():
    ap = argparse.ArgumentParser(description="Extract AU Bank PDFs into page records")
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--url")
    src.add_argument("--file")
    src.add_argument("--urls-file", help="text file, one PDF URL per line")
    ap.add_argument("--out", default="data/pdf_pages.jsonl")
    ap.add_argument("--delay", type=float, default=1.0, help="seconds between requests")
    args = ap.parse_args()

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    if args.file:
        data = Path(args.file).read_bytes()
        doc, pages = extract_pdf(data, url=Path(args.file).resolve().as_uri())
        _write(out, doc, pages)
        print(f"{doc.title}: {len(pages)} pages, OCR needed on {doc.pages_needing_ocr or 'none'}")
        return

    urls = [args.url] if args.url else [
        u.strip() for u in Path(args.urls_file).read_text().splitlines() if u.strip()
    ]
    ok = err = 0
    with httpx.Client(headers={"User-Agent": USER_AGENT}, follow_redirects=True, timeout=30) as client:
        for n, url in enumerate(urls, 1):
            doc, pages = process_url(url, client)
            _write(out, doc, pages)
            ok += doc.status == "ok"
            err += doc.status == "error"
            print(f"[{n}/{len(urls)}] {doc.status:9} {len(pages):3} pages  {url}"
                  + (f"  ({doc.error})" if doc.error else ""))
            time.sleep(args.delay)
    print(f"done: {ok} ok, {err} errors -> {out}")


if __name__ == "__main__":
    main()
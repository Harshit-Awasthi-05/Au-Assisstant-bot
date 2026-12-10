"""
Crawl the AU Bank website into data/pages.jsonl.

  python -m crawler.run_crawl                    # incremental (default): skips unchanged pages
  python -m crawler.run_crawl --full             # re-fetch everything
  python -m crawler.run_crawl --limit 50         # quick test run
  python -m crawler.run_crawl --discover         # also follow internal links missing from the sitemap

Outputs (all in --data-dir, default data/):
  pages.jsonl         one record per HTML page or PDF page (what the indexer embeds)
  crawl_state.json    per-URL hash/etag/lastmod used by the next incremental run
  crawl_report.json   counts, failures, changed and removed URLs (shown on the admin page)
"""
from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import random
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx

from .html_extract import content_hash, detect_lang, extract_html
from .pdf_extract import MAX_PDF_BYTES, extract_pdf
from .sitemap import discover_urls, load_robots
from .urls import category_of, is_pdf, normalize_url, should_crawl

USER_AGENT = os.getenv(
    "CRAWLER_USER_AGENT",
    "Mozilla/5.0 (compatible; AUBankAssistantBot/0.1; hackathon project)",
)


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _preferred(a: str, b: str) -> str:
    """Pick which of two identical pages to cite: no query string, shorter path, then alphabetical."""
    key = lambda u: ("?" in u, any(w in u.lower() for w in ("copy", "old", "test")), len(u), u)
    return min(a, b, key=key)


def doc_id_for(url: str) -> str:
    return hashlib.sha1(url.encode()).hexdigest()[:16]


FETCH_DEADLINE = 90    # seconds, whole download incl. retries; httpx's own timeout is per-read only
PARSE_DEADLINE = 120   # seconds, one PDF/HTML parse
SLICE = 100            # URLs per checkpoint


class Crawler:
    def __init__(self, data_dir: Path, full: bool, discover: bool, limit: int | None,
                 concurrency: int, delay: float, client: httpx.AsyncClient | None = None,
                 resume: bool = False):
        self.resume = resume
        self.processed = 0
        self.t0 = time.time()
        self.data_dir = data_dir
        self.full, self.discover, self.limit = full, discover, limit
        self.sem = asyncio.Semaphore(concurrency)
        self.delay = delay
        self._client = client

        self.state: dict[str, dict] = self._load_json("crawl_state.json", {})
        self.prev_records: dict[str, list[dict]] = {}
        prev = data_dir / "pages.jsonl"
        if prev.exists():
            for line in prev.open(encoding="utf-8"):
                r = json.loads(line)
                self.prev_records.setdefault(r["url"], []).append(r)

        self.records: dict[str, list[dict]] = {}   # url -> page records
        self.new_state: dict[str, dict] = {}
        self.seen: set[str] = set()                # urls queued or done
        self.hash_owner: dict[str, str] = {}       # content hash -> first url with it
        self.failures: list[dict] = []
        self.status_counts: dict[str, int] = {}
        self.changed: list[str] = []
        self.page_pdf_links: dict[str, list[str]] = {}
        self.discovered: list[str] = []

    def _load_json(self, name: str, default):
        p = self.data_dir / name
        return json.loads(p.read_text()) if p.exists() else default

    def _count(self, status: str):
        self.status_counts[status] = self.status_counts.get(status, 0) + 1

    # ------------------------------------------------------------ fetching

    async def _get(self, client: httpx.AsyncClient, url: str, headers: dict) -> httpx.Response:
        for attempt in range(3):
            try:
                r = await client.get(url, headers=headers)
                if r.status_code == 429 or r.status_code >= 500:
                    wait = float(r.headers.get("retry-after", 2 ** attempt + random.random()))
                    if attempt < 2:
                        await asyncio.sleep(min(wait, 30))
                        continue
                return r
            except httpx.TransportError:
                if attempt == 2:
                    raise
                await asyncio.sleep(2 ** attempt + random.random())
        return r

    async def process(self, client: httpx.AsyncClient, url: str, sitemap_lastmod: str | None):
        prev = self.state.get(url, {})

        # incremental: sitemap says nothing changed since our last successful crawl
        if (not self.full and sitemap_lastmod and prev.get("status") == "ok"
                and prev.get("sitemap_lastmod") == sitemap_lastmod and url in self.prev_records):
            self._keep_previous(url, prev, "unchanged")
            return

        # --resume: trust anything an earlier (interrupted) run already finished
        if self.resume and prev.get("status") in ("ok", "empty", "duplicate", "redirect", "gone"):
            if prev["status"] == "ok" and url in self.prev_records:
                self._keep_previous(url, prev, "unchanged")
                return
            if prev["status"] != "ok":
                self.new_state[url] = prev
                self._count(prev["status"])
                return

        headers = {}
        if not self.full and prev.get("status") == "ok" and url in self.prev_records:
            if prev.get("etag"):
                headers["If-None-Match"] = prev["etag"]
            if prev.get("last_modified"):
                headers["If-Modified-Since"] = prev["last_modified"]

        async with self.sem:
            try:
                r = await asyncio.wait_for(self._get(client, url, headers), FETCH_DEADLINE)
            except asyncio.TimeoutError:
                return self._fail(url, "fetch", f"timed out after {FETCH_DEADLINE}s", sitemap_lastmod)
            except httpx.HTTPError as e:
                return self._fail(url, "fetch", str(e), sitemap_lastmod)
            finally:
                await asyncio.sleep(self.delay)

        if r.status_code == 304:
            self._keep_previous(url, prev, "unchanged")
            return
        if r.status_code in (404, 410):
            # page is gone: drop it so the assistant stops citing it
            self.failures.append({"url": url, "stage": "fetch", "error": f"HTTP {r.status_code}"})
            self._count("gone")
            self.new_state[url] = {"status": "gone", "fetched_at": now()}
            return
        if r.status_code != 200:
            return self._fail(url, "fetch", f"HTTP {r.status_code}", sitemap_lastmod)

        final_url = normalize_url(str(r.url)) or url
        if final_url != url:
            # redirect: index under the final URL only once
            if final_url in self.seen and final_url != url:
                self._count("redirect_duplicate")
                self.new_state[url] = {"status": "redirect", "redirect_to": final_url, "fetched_at": now()}
                return
            self.seen.add(final_url)

        ctype = r.headers.get("content-type", "").lower()
        meta = {"etag": r.headers.get("etag"), "last_modified": r.headers.get("last-modified"),
                "sitemap_lastmod": sitemap_lastmod}

        try:
            if "pdf" in ctype or r.content[:4] == b"%PDF":
                if len(r.content) > MAX_PDF_BYTES:
                    return self._fail(url, "parse", "PDF too large", sitemap_lastmod)
                records = await asyncio.wait_for(asyncio.to_thread(self._pdf_records, r.content, final_url, meta), PARSE_DEADLINE)
            elif "html" in ctype:
                records = await asyncio.wait_for(asyncio.to_thread(self._html_records, r.text, final_url, meta, client), PARSE_DEADLINE)
            else:
                self._count("skipped_type")
                return
        except asyncio.TimeoutError:
            return self._fail(url, "parse", f"timed out after {PARSE_DEADLINE}s", sitemap_lastmod)
        except Exception as e:
            return self._fail(url, "parse", f"{type(e).__name__}: {e}", sitemap_lastmod)

        if records is None:
            self._count("empty")
            self.new_state[url] = {"status": "empty", "fetched_at": now(), **meta}
            return

        h = hashlib.sha256("".join(rec["content_hash"] for rec in records).encode()).hexdigest()
        owner = self.hash_owner.setdefault(h, final_url)
        if owner != final_url:
            self._count("content_duplicate")
            if _preferred(owner, final_url) == owner:
                self.new_state[url] = {"status": "duplicate", "duplicate_of": owner, "fetched_at": now()}
                return
            # this URL is the better one to cite: demote the earlier copy
            if self.records.pop(owner, None) is not None and self.new_state.get(owner, {}).get("status") == "ok":
                self.status_counts["ok"] -= 1
            if owner in self.changed:
                self.changed.remove(owner)
            self.new_state[owner] = {"status": "duplicate", "duplicate_of": final_url, "fetched_at": now()}
            self.hash_owner[h] = final_url

        if self.state.get(final_url, {}).get("hash") != h:
            self.changed.append(final_url)
        self.records[final_url] = records
        self.new_state[final_url] = {"status": "ok", "hash": h, "fetched_at": now(),
                                     "type": records[0]["source_type"], **meta,
                                     "pdf_links": self.page_pdf_links.get(final_url, [])}
        self._count("ok")

    def _keep_previous(self, url: str, prev: dict, status: str):
        self.records[url] = self.prev_records[url]
        self.new_state[url] = prev
        if prev.get("hash"):
            self.hash_owner.setdefault(prev["hash"], url)
        for link in prev.get("pdf_links", []):
            self._enqueue_later(link)
        self._count(status)

    def _fail(self, url: str, stage: str, error: str, sitemap_lastmod: str | None):
        self.failures.append({"url": url, "stage": stage, "error": error})
        self._count("failed")
        prev = self.state.get(url)
        # keep serving the last good copy rather than dropping a page on a blip
        if prev and prev.get("status") == "ok" and url in self.prev_records:
            self.records[url] = self.prev_records[url]
            self.new_state[url] = {**prev, "last_error": error}
        else:
            self.new_state[url] = {"status": "failed", "error": error, "fetched_at": now(),
                                   "sitemap_lastmod": sitemap_lastmod}

    # ------------------------------------------------------------ records

    def _base(self, url: str, title: str, meta: dict) -> dict:
        return {"doc_id": doc_id_for(url), "url": url, "title": title.strip(),
                "category": category_of(url), "last_modified": meta.get("last_modified")
                or meta.get("sitemap_lastmod"), "fetched_at": now()}

    def _html_records(self, raw: str, url: str, meta: dict, client) -> list[dict] | None:
        page = extract_html(raw, url)
        if not page:
            return None
        if page["canonical_url"] and page["canonical_url"] != url and page["canonical_url"] in self.seen:
            return None  # canonical copy is crawled separately
        self.page_pdf_links[url] = page["pdf_links"]
        for link in page["pdf_links"] + (page["links"] if self.discover else []):
            self._enqueue_later(link)
        return [{
            **self._base(url, page["title"], meta), "source_type": "html", "page": None,
            "text": page["text"], "tables_md": [], "description": page["description"],
            "lang": detect_lang(page["text"]), "content_hash": content_hash(page["text"]),
            "citation_url": url,
        }]

    def _pdf_records(self, data: bytes, url: str, meta: dict) -> list[dict] | None:
        doc, pages = extract_pdf(data, url, meta.get("last_modified"))
        if not pages:
            return None
        return [{
            **self._base(url, doc.title, meta), "source_type": "pdf", "page": p.page,
            "text": p.text, "tables_md": p.tables_md, "description": "",
            "lang": p.lang, "needs_ocr": p.needs_ocr,
            "content_hash": content_hash(p.text + "".join(p.tables_md)),
            "citation_url": p.citation_url,
        } for p in pages]

    def _enqueue_later(self, url: str):
        if url not in self.seen and should_crawl(url):
            self.discovered.append(url)

    async def _tracked(self, total: int, coro):
        try:
            await coro
        finally:
            self.processed += 1
            if self.processed % 25 == 0 or self.processed == total:
                print(f"  {self.processed}/{total}  {int(time.time() - self.t0)}s  "
                      f"ok={self.status_counts.get('ok', 0)} failures={len(self.failures)}", flush=True)

    def _checkpoint(self):
        # write what is done so far, merged with untouched previous data, without
        # changing self.records (the final 'removed' calculation depends on it)
        records, state = dict(self.records), dict(self.new_state)
        for u, st in self.state.items():
            state.setdefault(u, st)
            if st.get("status") == "ok" and u not in records and u in self.prev_records:
                records[u] = self.prev_records[u]
        self._write_outputs(records, state)

    # ------------------------------------------------------------ run

    async def run(self) -> dict:
        started, t0 = now(), time.time()
        client = self._client or httpx.AsyncClient(
            headers={"User-Agent": USER_AGENT, "Accept-Language": "en-IN,en;q=0.9,hi;q=0.8"},
            follow_redirects=True, timeout=httpx.Timeout(30, connect=10),
            limits=httpx.Limits(max_connections=10),
        )
        try:
            robots, sitemaps = await load_robots(client)
            entries, sm_errors = await discover_urls(client, sitemaps)
            self.failures.extend(sm_errors)
            print(f"sitemaps: {len(sitemaps)} listed, {len(entries)} URLs found")

            todo = [(e.url, e.lastmod) for e in entries]
            # PDFs first: fee/rate PDFs are high-value and slow
            todo.sort(key=lambda t: not is_pdf(t[0]))
            budget = self.limit or 10**9
            done = 0
            while todo and done < budget:
                batch = []
                for url, lastmod in todo[: budget - done]:
                    if url in self.seen:
                        continue
                    self.seen.add(url)
                    if not robots.can_fetch(USER_AGENT, url):
                        self._count("robots_blocked")
                        continue
                    batch.append((url, lastmod))
                todo = []
                total = self.processed + len(batch)
                for i in range(0, len(batch), SLICE):
                    await asyncio.gather(*(self._tracked(total, self.process(client, u, lm))
                                           for u, lm in batch[i:i + SLICE]))
                    self._checkpoint()
                done += len(batch)
                print(f"  wave done: {done} URLs ({len(self.failures)} failures)", flush=True)
                # second wave: PDFs (and links, with --discover) found inside pages
                todo = [(u, None) for u in dict.fromkeys(self.discovered) if u not in self.seen]
                self.discovered = []
        finally:
            if not self._client:
                await client.aclose()

        removed = [] if self.limit else [
            u for u, s in self.state.items() if s.get("status") == "ok" and u not in self.records]
        if self.limit:  # partial run: keep untouched state so nothing looks removed
            for u, s in self.state.items():
                self.new_state.setdefault(u, s)
                if s.get("status") == "ok" and u not in self.records and u in self.prev_records:
                    self.records[u] = self.prev_records[u]

        self._write_outputs()
        report = {
            "started_at": started, "finished_at": now(), "duration_s": round(time.time() - t0, 1),
            "mode": "full" if self.full else "incremental",
            "counts": dict(sorted(self.status_counts.items())),
            "documents": len(self.records),
            "page_records": sum(len(v) for v in self.records.values()),
            "changed": self.changed, "removed": removed, "failures": self.failures,
        }
        (self.data_dir / "crawl_report.json").write_text(json.dumps(report, indent=2))
        return report

    def _write_outputs(self, records=None, state=None):
        records = self.records if records is None else records
        state = self.new_state if state is None else state
        self.data_dir.mkdir(parents=True, exist_ok=True)
        tmp = self.data_dir / "pages.jsonl.tmp"
        with tmp.open("w", encoding="utf-8") as f:
            for url in sorted(records):
                for rec in records[url]:
                    f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        tmp.replace(self.data_dir / "pages.jsonl")  # atomic: the API never reads half a file
        (self.data_dir / "crawl_state.json").write_text(json.dumps(state, indent=1))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data-dir", default="data")
    ap.add_argument("--full", action="store_true", help="ignore previous state, re-fetch all")
    ap.add_argument("--discover", action="store_true", help="follow internal links not in sitemap")
    ap.add_argument("--limit", type=int, help="max URLs this run (testing)")
    ap.add_argument("--resume", action="store_true",
                    help="skip URLs an earlier interrupted run already finished (use with --full)")
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--delay", type=float, default=0.5, help="pause per request per worker (s)")
    args = ap.parse_args()

    crawler = Crawler(Path(args.data_dir), args.full, args.discover, args.limit,
                      args.concurrency, args.delay, resume=args.resume)
    report = asyncio.run(crawler.run())
    print(json.dumps({k: report[k] for k in ("mode", "counts", "documents", "page_records",
                                             "duration_s")}, indent=2))
    print(f"changed: {len(report['changed'])}  removed: {len(report['removed'])}  "
          f"failures: {len(report['failures'])}  -> {args.data_dir}/crawl_report.json")
    sys.exit(1 if report["counts"].get("ok", 0) + report["counts"].get("unchanged", 0) == 0 else 0)


if __name__ == "__main__":
    main()
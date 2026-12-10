"""Discover every URL from robots.txt -> sitemap index -> child sitemaps."""
from __future__ import annotations

import gzip
import sys
from dataclasses import dataclass
from urllib.robotparser import RobotFileParser

import httpx
from lxml import etree

from .urls import CANONICAL_HOST, normalize_url, should_crawl

BASE = f"https://{CANONICAL_HOST}"
# used if robots.txt lists none; these are what the live robots.txt listed in Dec 2026
FALLBACK_SITEMAPS = [f"{BASE}/sitemap-index.xml", f"{BASE}/sitemap.xml", f"{BASE}/blog-sitemap.xml"]
MAX_SITEMAPS = 200  # guard against sitemap loops


@dataclass
class SitemapEntry:
    url: str
    lastmod: str | None
    source_sitemap: str


async def load_robots(client: httpx.AsyncClient) -> tuple[RobotFileParser, list[str]]:
    rp = RobotFileParser()
    try:
        r = await client.get(f"{BASE}/robots.txt")
        lines = r.text.splitlines() if r.status_code == 200 else []
    except httpx.HTTPError as e:
        print(f"[warn] robots.txt unreachable: {e}", file=sys.stderr)
        lines = []
    rp.parse(lines)
    sitemaps = [l.split(":", 1)[1].strip() for l in lines if l.lower().startswith("sitemap:")]
    return rp, sitemaps or FALLBACK_SITEMAPS


def _parse_xml(content: bytes) -> etree._Element | None:
    if content[:2] == b"\x1f\x8b":
        content = gzip.decompress(content)
    try:
        return etree.fromstring(content, parser=etree.XMLParser(recover=True, resolve_entities=False))
    except etree.XMLSyntaxError:
        return None


def _local(tag) -> str:
    return tag.split("}", 1)[-1] if isinstance(tag, str) else ""


async def discover_urls(client: httpx.AsyncClient, sitemap_urls: list[str]) -> tuple[list[SitemapEntry], list[dict]]:
    """Walk sitemap indexes recursively. Returns (entries, errors)."""
    queue = list(dict.fromkeys(sitemap_urls))
    seen_maps: set[str] = set()
    entries: dict[str, SitemapEntry] = {}
    errors: list[dict] = []

    while queue and len(seen_maps) < MAX_SITEMAPS:
        sm = queue.pop(0)
        if sm in seen_maps:
            continue
        seen_maps.add(sm)
        try:
            r = await client.get(sm)
            r.raise_for_status()
        except httpx.HTTPError as e:
            errors.append({"url": sm, "stage": "sitemap", "error": str(e)})
            continue
        root = _parse_xml(r.content)
        if root is None:
            errors.append({"url": sm, "stage": "sitemap", "error": "invalid XML"})
            continue

        kind = _local(root.tag)
        for node in root:
            loc = lastmod = None
            for child in node:
                name = _local(child.tag)
                if name == "loc" and child.text:
                    loc = child.text.strip()
                elif name == "lastmod" and child.text:
                    lastmod = child.text.strip()
            if not loc:
                continue
            if kind == "sitemapindex":
                queue.append(loc)
            else:
                url = normalize_url(loc)
                if url and should_crawl(url):
                    # keep the newest lastmod if a URL appears in several sitemaps
                    old = entries.get(url)
                    if not old or (lastmod or "") > (old.lastmod or ""):
                        entries[url] = SitemapEntry(url, lastmod, sm)

    return list(entries.values()), errors

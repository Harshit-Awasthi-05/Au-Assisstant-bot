"""Main-content extraction for HTML pages (drops nav, footer, cookie banners)."""
from __future__ import annotations

import hashlib
import re

import trafilatura
from lxml import html as lxml_html

from .pdf_extract import detect_lang
from .urls import normalize_url

BOILERPLATE_LINES = re.compile(
    r"^(share( this)?|print|back to top|read more|apply now|click here|download)$", re.I
)


_CHROME_WORDS = ("navbar", "nav-menu", "mega-menu", "breadcrumb", "cookie", "footer", "site-header",
                 "skip-link", "social-share", "back-to-top")
BOILERPLATE_XPATH = (
    "//nav | //header | //footer | //aside | //script | //style | //noscript | //form | "
    "//*[@role='navigation' or @role='banner' or @role='contentinfo'] | "
    + " | ".join(f"//*[contains(concat(' ', normalize-space(@class), ' '), '{w}') "
                 f"or contains(@id, '{w}')]" for w in _CHROME_WORDS)
)


def extract_html(raw: str, url: str) -> dict | None:
    """Returns {title, text, canonical_url, links, pdf_links, description} or None if empty."""
    try:
        tree = lxml_html.fromstring(raw)
    except (ValueError, lxml_html.etree.ParserError):
        return None

    canonical = None
    for href in tree.xpath('//link[@rel="canonical"]/@href'):
        canonical = normalize_url(href, base=url)
        break

    links = set()
    for href in tree.xpath("//a/@href"):
        n = normalize_url(href, base=url)
        if n:
            links.add(n)

    # FAQs first, from the untouched page (accordions use classes like "accordion-header")
    faqs = _extract_faqs(tree)

    # strip site chrome before extraction; trafilatura can keep menus on short pages
    for el in tree.xpath(BOILERPLATE_XPATH):
        if el.getparent() is not None:
            el.getparent().remove(el)
    cleaned = lxml_html.tostring(tree, encoding="unicode")

    text = trafilatura.extract(
        cleaned, url=url, output_format="markdown", include_tables=True,
        include_links=False, include_comments=False, favor_recall=True,
    ) or ""
    text = "\n".join(l for l in text.splitlines() if not BOILERPLATE_LINES.match(l.strip()))
    text = re.sub(r"\n{3,}", "\n\n", text).strip()

    meta = trafilatura.extract_metadata(raw, default_url=url)
    title = (meta.title if meta and meta.title else "") or (tree.findtext(".//title") or "").strip()
    description = meta.description if meta and meta.description else ""

    # FAQ accordions are often hidden in the DOM and missed by trafilatura
    if faqs and faqs[:60] not in text:
        text = f"{text}\n\n## FAQs\n{faqs}".strip()

    if len(text) < 50:
        return None
    return {
        "title": title, "text": text, "description": description,
        "canonical_url": canonical, "links": sorted(links),
        "pdf_links": sorted(l for l in links if l.lower().split("?")[0].endswith(".pdf")),
    }


def _extract_faqs(tree) -> str:
    """Pull Q/A pairs from schema.org FAQPage markup or common accordion classes."""
    pairs = []
    for q in tree.xpath('//*[@itemtype="https://schema.org/Question" or @itemtype="http://schema.org/Question"]'):
        qt = " ".join(q.xpath('.//*[@itemprop="name"]//text()')).strip()
        at = " ".join(q.xpath('.//*[@itemprop="text"]//text()')).strip()
        if qt and at:
            pairs.append((qt, at))
    if not pairs:
        for item in tree.xpath('//*[contains(@class,"accordion-item") or contains(@class,"faq-item")]'):
            head = item.xpath('.//*[contains(@class,"header") or contains(@class,"question") or self::button or self::h3 or self::h4]')
            body = item.xpath('.//*[contains(@class,"body") or contains(@class,"answer") or contains(@class,"content")]')
            if head and body:
                qt = " ".join(head[0].itertext()).strip()
                at = " ".join(body[0].itertext()).strip()
                if qt and at and qt != at:
                    pairs.append((qt, at))
    clean = lambda s: re.sub(r"\s+", " ", s)
    return "\n".join(f"**Q: {clean(q)}**\nA: {clean(a)}\n" for q, a in pairs)


def content_hash(text: str) -> str:
    """Hash of normalised text, so whitespace or markup tweaks don't trigger re-embedding."""
    return hashlib.sha256(re.sub(r"\s+", " ", text).strip().lower().encode()).hexdigest()


__all__ = ["extract_html", "content_hash", "detect_lang"]

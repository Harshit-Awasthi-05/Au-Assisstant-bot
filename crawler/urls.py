"""URL normalisation so the same page is never indexed twice."""
from __future__ import annotations

from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

CANONICAL_HOST = "www.au.bank.in"
# old domain and variants all map to the new one
HOST_ALIASES = {"au.bank.in", "www.au.bank.in", "aubank.in", "www.aubank.in"}

TRACKING_PARAMS = {"gclid", "fbclid", "msclkid", "ref", "source", "_ga"}
SKIP_EXTENSIONS = (
    ".jpg", ".jpeg", ".png", ".gif", ".svg", ".webp", ".ico", ".css", ".js",
    ".mp4", ".mp3", ".zip", ".xls", ".xlsx", ".doc", ".docx", ".woff", ".woff2",
)
# login, apply and calculator flows hold no answerable content
SKIP_PATH_PARTS = ("/login", "/netbanking", "/apply-now", "/track-application", "/search")


def normalize_url(url: str, base: str | None = None) -> str | None:
    """Absolute, canonical form of a URL, or None if it is out of scope."""
    if base:
        url = urljoin(base, url)
    try:
        parts = urlsplit(url.strip())
    except ValueError:
        return None
    if parts.scheme not in ("http", "https"):
        return None
    host = (parts.hostname or "").lower()
    if host not in HOST_ALIASES:
        return None

    path = parts.path or "/"
    while "//" in path:
        path = path.replace("//", "/")
    if len(path) > 1 and path.endswith("/"):
        path = path.rstrip("/")

    query = [
        (k, v) for k, v in parse_qsl(parts.query, keep_blank_values=False)
        if not k.lower().startswith("utm_") and k.lower() not in TRACKING_PARAMS
    ]
    query.sort()
    return urlunsplit(("https", CANONICAL_HOST, path, urlencode(query), ""))


def is_pdf(url: str) -> bool:
    return urlsplit(url).path.lower().endswith(".pdf")


def should_crawl(url: str) -> bool:
    path = urlsplit(url).path.lower()
    if path.endswith(SKIP_EXTENSIONS):
        return False
    return not any(part in path for part in SKIP_PATH_PARTS)


def category_of(url: str) -> str:
    """First path segment, e.g. /personal-banking/savings-account -> personal-banking.
    Used as metadata for filtering and for the eval breakdown by area."""
    segs = [s for s in urlsplit(url).path.split("/") if s]
    if not segs:
        return "home"
    return "pdf" if is_pdf(url) and len(segs) == 1 else segs[0].lower()

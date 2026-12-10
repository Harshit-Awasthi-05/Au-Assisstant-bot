"""End-to-end crawl against a fake AU Bank site (no network needed)."""
import asyncio
import io
import json

import httpx
from reportlab.lib.pagesizes import A4
from reportlab.platypus import Paragraph, SimpleDocTemplate, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet

from crawler.run_crawl import Crawler
from crawler.urls import normalize_url

B = "https://www.au.bank.in"


def _pdf() -> bytes:
    buf = io.BytesIO()
    t = Table([["Service", "Charge"], ["Cheque book", "Rs 100"], ["Duplicate statement", "Rs 50"]])
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, "black")]))
    p = Paragraph("Schedule of charges for savings accounts effective 1 April 2026.",
                  getSampleStyleSheet()["Normal"])
    SimpleDocTemplate(buf, pagesize=A4).build([p, t])
    return buf.getvalue()


def _html(title: str, body: str, extra: str = "") -> str:
    return f"""<html><head><title>{title}</title></head><body>
    <nav><a href="/">Home</a> <a href="/login">Login</a></nav>
    <main><h1>{title}</h1><p>{body}</p>{extra}</main>
    <footer>Copyright AU Small Finance Bank. All rights reserved.</footer></body></html>"""


SAVINGS = ("The AU Savings Account offers interest up to 7.25% per annum with monthly payouts. "
           "Minimum average balance is Rs 2,000 for regular accounts in metro branches.")
FAQ = """<div class="accordion-item"><button>Can I open an account online?</button>
         <div class="accordion-body">Yes, through video KYC in about 10 minutes.</div></div>"""


def make_site(fd_text: str):
    pages = {
        "/robots.txt": ("text/plain", f"User-agent: *\nDisallow: /private\nSitemap: {B}/sitemap-index.xml\n"),
        "/sitemap-index.xml": ("application/xml", f"""<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
            <sitemap><loc>{B}/sitemap-pages.xml</loc></sitemap></sitemapindex>"""),
        "/sitemap-pages.xml": ("application/xml", f"""<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
            <url><loc>{B}/savings-account</loc><lastmod>2026-12-01</lastmod></url>
            <url><loc>{B}/savings-account/?utm_source=google</loc></url>
            <url><loc>https://www.aubank.in/fixed-deposit</loc></url>
            <url><loc>{B}/old-fd-page</loc></url>
            <url><loc>{B}/copy-of-savings</loc><lastmod>2026-12-01</lastmod></url>
            <url><loc>{B}/missing-page</loc></url>
            <url><loc>{B}/private/internal</loc></url>
            <url><loc>{B}/images/logo.png</loc></url></urlset>"""),
        "/savings-account": ("text/html", _html("Savings Account", SAVINGS,
                             FAQ + '<a href="/pdf/charges.pdf">Schedule of charges</a>')),
        "/copy-of-savings": ("text/html", _html("Savings Account", SAVINGS, FAQ)),
        "/fixed-deposit": ("text/html", _html("Fixed Deposit", fd_text)),
        "/pdf/charges.pdf": ("application/pdf", _pdf()),
    }
    hits: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        path = req.url.path
        hits.append(path)
        if path == "/old-fd-page":
            return httpx.Response(301, headers={"location": f"{B}/fixed-deposit"})
        if path not in pages:
            return httpx.Response(404, text="not found")
        ctype, body = pages[path]
        return httpx.Response(200, headers={"content-type": ctype},
                              content=body if isinstance(body, bytes) else body.encode())

    return handler, hits


def _run(tmp_path, fd_text, full=False):
    handler, hits = make_site(fd_text)
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=True)
    crawler = Crawler(tmp_path, full=full, discover=False, limit=None,
                      concurrency=2, delay=0, client=client)
    report = asyncio.run(crawler.run())
    asyncio.run(client.aclose())
    records = [json.loads(l) for l in (tmp_path / "pages.jsonl").open()]
    return report, records, hits


FD1 = "Fixed deposit rates go up to 7.50% p.a. for a 18 month tenure. Senior citizens get 0.50% extra."
FD2 = "Fixed deposit rates go up to 7.75% p.a. for a 18 month tenure. Senior citizens get 0.50% extra."


def test_full_crawl_then_incremental(tmp_path):
    report, records, _ = _run(tmp_path, FD1)
    urls = {r["url"] for r in records}
    assert urls == {f"{B}/savings-account", f"{B}/fixed-deposit", f"{B}/pdf/charges.pdf"}

    savings = next(r for r in records if r["url"].endswith("/savings-account"))
    assert "7.25%" in savings["text"] and "video KYC" in savings["text"]   # FAQ kept
    assert "All rights reserved" not in savings["text"]                     # footer dropped

    pdf = next(r for r in records if r["source_type"] == "pdf")
    assert pdf["citation_url"] == f"{B}/pdf/charges.pdf#page=1"
    assert "| Cheque book | Rs 100 |" in pdf["tables_md"][0]

    c = report["counts"]
    assert c["ok"] == 3 and c["content_duplicate"] == 1 and c["gone"] == 1
    assert c["robots_blocked"] == 1 and c.get("redirect_duplicate", 0) <= 1
    assert any(f["url"].endswith("/missing-page") for f in report["failures"])

    # run 2: FD page changed; savings has an unchanged sitemap lastmod -> not even fetched
    report2, records2, hits2 = _run(tmp_path, FD2)
    assert report2["changed"] == [f"{B}/fixed-deposit"]
    assert "/savings-account" not in hits2
    assert report2["counts"]["unchanged"] >= 1
    fd = next(r for r in records2 if r["url"].endswith("/fixed-deposit"))
    assert "7.75%" in fd["text"]
    assert {r["url"] for r in records2} == urls                            # nothing lost


def test_normalize_url():
    assert normalize_url("https://aubank.in/Savings-Account/?utm_source=x&b=2&a=1") == \
        f"{B}/Savings-Account?a=1&b=2"
    assert normalize_url("/fd#rates", base=f"{B}/x") == f"{B}/fd"
    assert normalize_url("https://google.com/x") is None
    assert normalize_url("mailto:care@aubank.in") is None

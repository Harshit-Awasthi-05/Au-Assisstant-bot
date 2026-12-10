"""Run: python -m pytest tests/ -q   (from the repo root)"""
import io

from reportlab.lib.pagesizes import A4
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Table
from reportlab.lib.styles import getSampleStyleSheet

from crawler.pdf_extract import detect_lang, extract_pdf, table_to_markdown


def _make_fee_pdf() -> bytes:
    buf = io.BytesIO()

    def header_footer(canvas, doc):
        canvas.drawString(40, 810, "AU Small Finance Bank - Schedule of Charges")
        canvas.drawString(40, 20, f"Page {doc.page}")

    styles = getSampleStyleSheet()
    story = []
    for i in range(3):
        story.append(Paragraph(f"Section {i+1}: Savings Account charges", styles["Heading2"]))
        story.append(Paragraph(
            "Minimum average balance requirements apply to all savings accounts. "
            "Non-maintenance charges are levied monthly as per the table below.", styles["Normal"]))
        story.append(Table([
            ["Account type", "Min balance", "Charge"],
            ["Regular", "Rs 2,000", "Rs 150"],
            ["Royale", "Rs 25,000", "Rs 400"],
        ]))
        story.append(PageBreak())
    SimpleDocTemplate(buf, pagesize=A4).build(
        story, onFirstPage=header_footer, onLaterPages=header_footer)
    return buf.getvalue()


def test_extracts_pages_tables_and_strips_header_footer():
    doc, pages = extract_pdf(_make_fee_pdf(), "https://www.au.bank.in/fees.pdf")
    assert doc.page_count == 3 and len(pages) == 3
    p1 = pages[0]
    assert "Minimum average balance" in p1.text
    assert "Schedule of Charges" not in p1.text      # header removed
    assert "Page 1" not in p1.text                   # footer removed
    assert p1.tables_md and "| Royale | Rs 25,000 | Rs 400 |" in p1.tables_md[0]
    assert p1.citation_url == "https://www.au.bank.in/fees.pdf#page=1"
    assert len(doc.content_hash) == 64


def test_ruled_table_and_prose_not_mistaken_for_table():
    from reportlab.platypus import TableStyle
    buf = io.BytesIO()
    styles = getSampleStyleSheet()
    t = Table([["Tenure", "Rate (p.a.)"], ["1 year", "7.25%"], ["2 years", "7.50%"]])
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, "black")]))
    prose = Paragraph("This page has a long paragraph of normal prose. " * 8, styles["Normal"])
    SimpleDocTemplate(buf, pagesize=A4).build([t, PageBreak(), prose])
    doc, pages = extract_pdf(buf.getvalue(), "https://www.au.bank.in/fd-rates.pdf")
    assert "| 2 years | 7.50% |" in pages[0].tables_md[0]
    assert pages[1].tables_md == []
    assert doc.title == "fd rates"


def test_detect_lang():
    assert detect_lang("Savings account interest rate") == "en"
    assert detect_lang("बचत खाता ब्याज दर क्या है") == "hi"
    assert detect_lang("FD ki interest rate kya hai ब्याज दर") == "mixed"


def test_table_to_markdown_skips_junk():
    assert table_to_markdown([["only one cell"]]) is None
    assert table_to_markdown([["a", "b"], [None, "2"]]) == "| a | b |\n|---|---|\n|  | 2 |"

from crawler.html_extract import extract_html
from indexer.chunk import MAX_WORDS, chunk_record, words

URL = "https://www.au.bank.in/fixed-deposit"
FD_HTML = """<html><head><title>Fixed Deposit | AU Small Finance Bank</title></head><body>
<nav>Home Login</nav><main>
<h1>Fixed Deposit</h1><p>Grow your savings with assured returns on AU fixed deposits today.</p>
<h2>Interest Rates</h2><p>Rates below are effective from 1 December 2026 for deposits below 3 crore.</p>
<table><tr><th>Tenure</th><th>General</th><th>Senior</th></tr>
<tr><td>1 year</td><td>7.25%</td><td>7.75%</td></tr><tr><td>18 months</td><td>7.50%</td><td>8.00%</td></tr></table>
<h2>Eligibility</h2><ul><li>Resident individuals</li><li>HUFs and trusts</li></ul>
<h3>Documents</h3><p>PAN card and Aadhaar are required for opening.</p>
<div class="accordion-item"><button>Can I break my FD early?</button>
<div class="accordion-body">Yes, with a 1% penalty.</div></div>
</main><footer>All rights reserved</footer></body></html>"""


def _rec(text, **kw):
    return {"doc_id": "d1", "url": URL, "citation_url": URL, "title": "Fixed Deposit | AU Bank",
            "text": text, "tables_md": [], "source_type": "html", "category": "fixed-deposit", **kw}


def test_html_structure():
    text = extract_html(FD_HTML, URL)["text"]
    chunks = chunk_record(_rec(text))
    by_type = {}
    for c in chunks:
        by_type.setdefault(c.chunk_type, []).append(c)

    table = by_type["table"][0]
    assert table.section_path == ["Interest Rates"]
    assert table.text.startswith("Rates below are effective")      # caption attached
    assert "| 18 months | 7.50% | 8.00% |" in table.text
    assert table.embed_text.startswith("Fixed Deposit > Interest Rates\n\n")
    assert table.title == "Fixed Deposit"                            # " | AU Bank" stripped

    faq = by_type["faq"][0]
    assert faq.text == "Q: Can I break my FD early?\nA: Yes, with a 1% penalty."
    # the stray copy of the FAQ answer must not be indexed again
    assert sum("1% penalty" in c.text for c in chunks) == 1

    docs = next(c for c in chunks if c.section_path == ["Eligibility", "Documents"])
    assert "PAN card" in docs.text
    assert docs.embed_text.startswith("Fixed Deposit > Eligibility > Documents")


def test_long_section_split_with_overlap():
    para = " ".join(f"Sentence {i} explains the savings account features in detail." for i in range(30))
    text = "## Features\n\n" + "\n\n".join([para] * 5)          # ~1,350 words, one section
    chunks = chunk_record(_rec(text))
    assert len(chunks) >= 3
    assert all(c.word_count <= MAX_WORDS for c in chunks)
    assert all(c.section_path == ["Features"] for c in chunks)
    # overlap: chunk 2 starts with the last words of chunk 1
    first_sentence = chunks[1].text.split(".")[0] + "."
    assert first_sentence.startswith("Sentence")          # overlap begins at a sentence start
    assert first_sentence in chunks[0].text


def test_big_table_split_repeats_header():
    rows = "\n".join(f"| Service {i} | Rs {i * 10} | Applicable to all savings accounts |" for i in range(150))
    text = "## Charges\n\n| Service | Charge | Notes |\n|---|---|---|\n" + rows
    chunks = [c for c in chunk_record(_rec(text)) if c.chunk_type == "table"]
    assert len(chunks) > 1
    assert all(c.text.startswith("| Service | Charge | Notes |\n|---|---|---|") for c in chunks)
    joined = "\n".join(c.text for c in chunks)
    assert all(f"| Service {i} |" in joined for i in range(150))     # no row lost


def test_pdf_page_table_rows_not_duplicated():
    rec = _rec(
        "1. Savings Account Charges\nNon-maintenance charges are levied monthly on the average balance.\n"
        "Account type Min balance Charge\nRegular Rs 2,000 Rs 150\nRoyale Rs 25,000 Rs 400",
        source_type="pdf", page=3, url="https://www.au.bank.in/charges.pdf",
        citation_url="https://www.au.bank.in/charges.pdf#page=3", title="",
        tables_md=["| Account type | Min balance | Charge |\n|---|---|---|\n"
                   "| Regular | Rs 2,000 | Rs 150 |\n| Royale | Rs 25,000 | Rs 400 |"],
    )
    chunks = chunk_record(rec)
    assert sum("Rs 25,000" in c.text for c in chunks) == 1          # only in the table chunk
    assert chunks[0].embed_text.startswith("Charges > 1. Savings Account Charges (PDF page 3)")
    assert all(c.citation_url.endswith("#page=3") for c in chunks)


def test_hindi_and_tiny_chunks():
    text = ("## बचत खाता\n\n" + "यह खाता मासिक ब्याज देता है। " * 20 +
            "\n\n## Contact\n\nCall 1800 1200 1200\n\n## Misc\n\nShare")
    chunks = chunk_record(_rec(text))
    assert chunks[0].lang == "hi"
    assert any("1800 1200 1200" in c.text for c in chunks)          # short but has a number: kept
    assert not any(c.text == "Share" for c in chunks)                # fluff dropped


def test_pdf_section_carries_across_pages():
    base = dict(source_type="pdf", url="https://www.au.bank.in/policy.pdf", title="Policy_Doc")
    p1 = _rec("2. Grievance Redressal\nCustomers can raise complaints at any branch or online portal.",
              page=1, citation_url=base["url"] + "#page=1", **base)
    p2 = _rec("Complaints are acknowledged within 24 hours and resolved within 30 days.",
              page=2, citation_url=base["url"] + "#page=2", **base)
    c1 = chunk_record(p1)
    c2 = chunk_record(p2, carry_path=c1[-1].section_path)
    assert c1[0].title == "Policy Doc"
    assert c2[0].embed_text.startswith("Policy Doc > 2. Grievance Redressal (PDF page 2)")


def test_overlap_starts_at_sentence_boundary():
    from indexer.chunk import tail_words
    text = "First sentence is here. " * 30 + "The last sentence ends here."
    tail = tail_words(text, 20)
    assert tail.startswith(("First", "The"))
    assert tail.endswith(".")


def test_long_faq_split_repeats_question():
    from indexer.chunk import split_faq, words, MAX_WORDS
    ans = " ".join(f"Sentence number {i} explains a charge." for i in range(300))
    parts = split_faq(f"Q: What are the fees?\nA: {ans}")
    assert len(parts) > 1
    assert all(p.startswith("Q: What are the fees?") for p in parts)
    assert all(words(p) <= MAX_WORDS for p in parts)


def test_ui_leftovers_removed():
    from indexer.chunk import UI_LEFTOVERS
    assert "See more" not in UI_LEFTOVERS.sub("", "Fees apply as listed. See more\nNext line")


def test_pdf_ligatures_normalised():
    rec = _rec("## Offers\n\nSpecial oﬀer and ﬁxed deposit rates apply to every customer here.")
    text = " ".join(c.text for c in chunk_record(rec))
    assert "offer" in text and "fixed" in text


def test_exclude_and_garble_filters():
    from indexer.chunk import EXCLUDE_URL, is_garbled
    assert EXCLUDE_URL.search("https://www.au.bank.in/pdfs/au-forms/customer-service-forms/Customer-Service-Menu_Assamese.pdf")
    assert EXCLUDE_URL.search("https://www.au.bank.in/pdfs/au-forms/loan-agreements/Sanction-letter-Bengali.pdf")
    assert EXCLUDE_URL.search("https://www.au.bank.in/pdfs/x/MBL%20Agreement%20Tamil.pdf")
    assert not EXCLUDE_URL.search("https://www.au.bank.in/savings-account")
    assert not EXCLUDE_URL.search("https://www.au.bank.in/pdf/fees/schedule-of-charges-hindi.pdf")
    assert is_garbled("Ʊকািট টকা আƩ তাৰ ওপৰৰ NEFT আƩ RTGS Ʊলনেদনৰ বােব সকেলা ĴিতŽািনক ƱĴৰক Ĵথম আেবদনকাৰীৰ")
    assert not is_garbled("बचत खाता पर ब्याज दर क्या है यह जानकारी यहाँ उपलब्ध है और सरल है")
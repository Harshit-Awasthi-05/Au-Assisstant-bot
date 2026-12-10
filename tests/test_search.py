"""Needs a Postgres with pgvector. Set TEST_DATABASE_URL (or run `docker compose up -d db`).
Skipped automatically when no database is reachable."""
import io
import json
import os

import numpy as np
import psycopg
import pytest

from api.rag.retrieve import OverlapReranker, Retriever, keyword_query
from indexer.embed import get_embedder
from indexer.store import connect, sync

DB = os.getenv("TEST_DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/aubank_test")
B = "https://www.au.bank.in"


@pytest.fixture
def conn():
    try:
        c = connect(DB)
    except psycopg.OperationalError:
        pytest.skip("no test database")
    with c.cursor() as cur:
        cur.execute("DROP TABLE IF EXISTS emb_fake, chunks, index_meta CASCADE")
    c.commit()
    yield c
    c.close()


def _chunk(cid, url, title, section, text, ctype="text", lang="en", page=None):
    return {"chunk_id": cid, "doc_id": url, "url": url, "citation_url": url + (f"#page={page}" if page else ""),
            "title": title, "section_path": section.split(" > ") if section else [], "chunk_type": ctype,
            "text": text, "embed_text": f"{title} > {section}\n\n{text}", "word_count": len(text.split()),
            "lang": lang, "category": url.split("/")[3], "source_type": "pdf" if page else "html",
            "page": page, "last_modified": None, "content_hash": str(hash(text))}


CORPUS = [
    _chunk("fd1", f"{B}/fixed-deposit", "Fixed Deposit", "Interest Rates",
           "| Tenure | General | Senior citizen |\n|---|---|---|\n| 1 year | 7.25% | 7.75% |", "table"),
    _chunk("fd2", f"{B}/fixed-deposit", "Fixed Deposit", "Premature Withdrawal",
           "Premature withdrawal of a deposit attracts a penalty of 1% on the applicable rate."),
    _chunk("fd3", f"{B}/fixed-deposit", "Fixed Deposit", "Tax",
           "Submit Form 15G or Form 15H to avoid TDS on deposit interest if eligible."),
    _chunk("sa1", f"{B}/savings-account", "Savings Account", "Open an account",
           "Open a savings account online with video KYC in 10 minutes using Aadhaar and PAN."),
    _chunk("sa2", f"{B}/savings-account", "Savings Account", "Charges",
           "Non maintenance of minimum average balance attracts charges of Rs 150 per month."),
    _chunk("cb1", f"{B}/pdf/charges.pdf", "Schedule Of Charges", "Cheque Book",
           "Cheque book: first 25 leaves free each year, Rs 4 per leaf after that.", page=2),
    _chunk("cc1", f"{B}/credit-card", "Credit Card", "Block card",
           "To block a lost credit card call 1800 1200 1200 or use the AU 0101 app."),
    _chunk("hi1", f"{B}/hindi/savings-account", "बचत खाता", "",
           "बचत खाता पर ब्याज दर 7.25% प्रति वर्ष तक है।", lang="hi"),
]


def _index(conn, chunks):
    emb = get_embedder("fake")
    vecs = emb.embed([c["embed_text"] for c in chunks])
    return sync(conn, chunks, "fake", vecs)


def test_keyword_query_builder():
    q = keyword_query("FD kaise kholna hai for sr citizens?")
    terms = q.split(" or ")
    assert {"fd", "fixed", "deposit", "open", "senior", "citizens"} <= set(terms)
    assert not {"kaise", "hai", "for"} & set(terms)             # fillers dropped
    assert keyword_query("kya hai?") == ""
    assert "15g" in keyword_query("Form 15G kya hai")


def test_sync_upsert_delete_and_guard(conn):
    s1 = _index(conn, CORPUS)
    assert s1["upserted"] == 8 and s1["deleted"] == 0

    s2 = _index(conn, CORPUS)                                   # no changes
    assert s2["upserted"] == 0 and s2["vectors_written"] == 0

    changed = [dict(c) for c in CORPUS]
    changed[1] = {**changed[1], "text": "Penalty is now 0.5%.", "content_hash": "new"}
    s3 = _index(conn, changed[:-1])                             # one edit, one removal
    assert s3["upserted"] == 1 and s3["deleted"] == 1 and s3["vectors_written"] == 1

    with pytest.raises(RuntimeError, match="refusing"):
        _index(conn, changed[:2])                               # broken crawl: 2 of 7
    with conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM chunks")
        assert cur.fetchone()[0] == 7                           # index untouched


def test_hybrid_search_finds_right_pages(conn):
    _index(conn, CORPUS)
    r = Retriever(conn, "fake", embedder=get_embedder("fake"), reranker=OverlapReranker())

    top = r.search("Form 15G", k=3)
    assert top[0].chunk_id == "fd3"                             # exact token

    top = r.search("FD rate for senior citizens", k=3)          # abbreviation expansion
    assert top[0].chunk_id == "fd1" and top[0].chunk_type == "table"

    top = r.search("cheque book charges", k=3)
    assert top[0].citation_url == f"{B}/pdf/charges.pdf#page=2"

    top = r.search("credit card kaise band kare", k=3)          # Hinglish
    assert top[0].chunk_id == "cc1"

    top = r.search("बचत खाता ब्याज दर", k=3)                     # Hindi
    assert top[0].chunk_id == "hi1"


def test_modes_filters_diversity_timings(conn):
    _index(conn, CORPUS)
    r = Retriever(conn, "fake", embedder=get_embedder("fake"), reranker=OverlapReranker())
    for mode in ("keyword", "vector", "hybrid", "hybrid_rerank"):
        assert r.search("savings account charges", k=5, mode=mode), mode

    hits = r.search("fixed deposit", k=5, mode="hybrid")
    assert sum(h.url.endswith("/fixed-deposit") for h in hits) <= 2  # max 2 per page

    hits = r.search("charges", k=5, filters={"source_type": "pdf"})
    assert hits and all(h.source_type == "pdf" for h in hits)

    tm = {}
    r.search("savings account", timings=tm)
    assert {"keyword_ms", "vector_ms", "rerank_ms", "total_ms"} <= tm.keys()
    both = [h for h in r.search("savings account video KYC", mode="hybrid") if len(h.ranks) == 2]
    assert both, "fusion should merge hits found by both retrievers"


def test_cohere_reranker_request_format():
    from api.rag.retrieve import CohereReranker

    class Fake:
        def invoke_model(self, modelId, body, contentType, accept):
            self.model, self.body = modelId, json.loads(body)
            res = [{"index": 1, "relevance_score": 0.9}, {"index": 0, "relevance_score": 0.1}]
            return {"body": io.BytesIO(json.dumps({"results": res}).encode())}

    fake = Fake()
    scores = CohereReranker(client=fake).rerank("fd rate", ["savings", "fixed deposit rates"])
    assert scores == [0.1, 0.9]
    assert fake.model == "cohere.rerank-v3-5:0"
    assert fake.body["api_version"] == 2 and fake.body["top_n"] == 2

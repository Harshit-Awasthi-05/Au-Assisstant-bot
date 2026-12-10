"""API tests: fake LLM + real Postgres search (skipped without a test DB)."""
import json
import os

import psycopg
import pytest
from fastapi.testclient import TestClient

from api.llm import FakeLLM
from api.main import app, get_pipeline
from api.rag.pipeline import Pipeline, Settings
from api.rag.prompts import ROUTER_SYSTEM
from api.rag.retrieve import OverlapReranker, Retriever
from indexer.embed import get_embedder
from indexer.store import connect, sync
from tests.test_search import CORPUS, DB


@pytest.fixture
def client(tmp_path):
    try:
        conn = connect(DB)
    except psycopg.OperationalError:
        pytest.skip("no test database")
    with conn.cursor() as cur:
        cur.execute("DROP TABLE IF EXISTS emb_fake, chunks, index_meta CASCADE")
    conn.commit()
    emb = get_embedder("fake")
    sync(conn, CORPUS, "fake", emb.embed([c["embed_text"] for c in CORPUS]))

    def respond(system, messages):
        text = messages[-1].text
        if system == ROUTER_SYSTEM:
            q = text.split("NEW MESSAGE:\n", 1)[1]
            return json.dumps({"intent": "info", "language": "en", "standalone_question": q, "search_query": q})
        if "Cheque book" in text:
            return "First 25 leaves are free each year, then Rs 4 per leaf [1].\n---FOLLOWUPS---\nHow do I order a cheque book?"
        return "NO_ANSWER"

    pipeline = Pipeline(Retriever(conn, "fake", embedder=emb, reranker=OverlapReranker()),
                        FakeLLM(respond), settings=Settings(log_dir=str(tmp_path), min_score=0.3))
    app.dependency_overrides[get_pipeline] = lambda: pipeline
    yield TestClient(app)
    app.dependency_overrides.clear()
    conn.close()


def test_chat_json(client):
    r = client.post("/v1/chat", json={"message": "cheque book charges", "session_id": "abc"})
    assert r.status_code == 200
    d = r.json()
    assert d["status"] == "answered" and "[1]" in d["answer"]
    assert d["sources"][0]["citation_url"].endswith("charges.pdf#page=2")
    assert d["followups"] == ["How do I order a cheque book?"]


def test_chat_stream_events(client):
    with client.stream("POST", "/v1/chat/stream", json={"message": "cheque book charges"}) as r:
        assert r.headers["content-type"].startswith("text/event-stream")
        events = [json.loads(l[6:]) for l in r.iter_lines() if l.startswith("data: ")]
    kinds = [e["type"] for e in events]
    assert kinds[0] == "meta" and kinds[-1] == "done"
    assert kinds.count("token") > 5                                   # word by word
    assert "".join(e["text"] for e in events if e["type"] == "token").startswith("First 25 leaves")
    assert next(e for e in events if e["type"] == "sources")["sources"][0]["page"] == 2


def test_validation_feedback_health(client, tmp_path):
    assert client.post("/v1/chat", json={"message": ""}).status_code == 422
    assert client.post("/v1/chat", json={"message": "x" * 1001}).status_code == 422
    assert client.post("/v1/chat", json={"message": "hi", "session_id": "bad id!"}).status_code == 422

    mid = client.post("/v1/chat", json={"message": "cheque book charges"}).json()["message_id"]
    assert client.post("/v1/feedback", json={"message_id": mid, "rating": "down",
                                             "comment": "wrong"}).json() == {"ok": True}
    fb = [json.loads(l) for l in (tmp_path / "feedback.jsonl").open()]
    assert fb[0]["message_id"] == mid and fb[0]["rating"] == "down"
    logs = [json.loads(l) for l in (tmp_path / "chat.jsonl").open()]
    assert logs[-1]["status"] == "answered" and logs[-1]["top_score"] > 0

    h = client.get("/health").json()
    assert h["status"] == "ok" and h["index"]["chunks"] == len(CORPUS)

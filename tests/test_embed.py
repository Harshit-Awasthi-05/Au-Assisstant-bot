import io
import json

import numpy as np

from indexer.embed import EmbedCache, embed_chunks, get_embedder


class FakeBedrock:
    """Mimics bedrock-runtime invoke_model for Cohere and Titan, recording requests."""

    def __init__(self, dims=1024, dict_shape=False):
        self.requests, self.dims, self.dict_shape = [], dims, dict_shape

    def _vec(self, text):
        rng = np.random.default_rng(abs(hash(text)) % 2**32)
        return (rng.standard_normal(self.dims) * 3).tolist()

    def invoke_model(self, modelId, body, contentType, accept):
        req = json.loads(body)
        self.requests.append((modelId, req))
        if "texts" in req:
            embs = [self._vec(t) for t in req["texts"]]
            out = {"embeddings": {"float": embs} if self.dict_shape else embs}
        else:
            out = {"embedding": self._vec(req["inputText"]), "inputTextTokenCount": 5}
        return {"body": io.BytesIO(json.dumps(out).encode())}


def _chunks(n, long_every=0):
    out = []
    for i in range(n):
        text = f"FD > Rates\n\nChunk {i} about fixed deposit rates."
        if long_every and i % long_every == 0:
            text += " padding" * 400        # > 2048 chars
        out.append({"chunk_id": f"c{i}", "content_hash": f"h{i}", "embed_text": text})
    return out


def test_cohere_batches_and_request_format(tmp_path):
    fake = FakeBedrock()
    emb = get_embedder("cohere-multilingual-v3", client=fake)
    m, stats = embed_chunks(_chunks(200, long_every=50), emb, EmbedCache(tmp_path / "c.sqlite"))

    assert m.shape == (200, 1024)
    assert np.allclose(np.linalg.norm(m, axis=1), 1, atol=1e-5)          # normalised
    model_id, req = fake.requests[0]
    assert model_id == "cohere.embed-multilingual-v3"
    assert req["input_type"] == "search_document" and req["truncate"] == "END"
    assert all(len(r["texts"]) <= 96 for _, r in fake.requests)          # API batch limit
    assert all(len(t) <= 2048 for _, r in fake.requests for t in r["texts"])
    assert stats["truncated_inputs"] == 4 and stats["api_calls"] == 3    # 96 + 96 + 8


def test_cache_means_rerun_is_free_and_only_changes_reembed(tmp_path):
    cache = EmbedCache(tmp_path / "c.sqlite")
    chunks = _chunks(50)
    m1, _ = embed_chunks(chunks, get_embedder("cohere-multilingual-v3", client=FakeBedrock()), cache)

    fake2 = FakeBedrock()
    m2, s2 = embed_chunks(chunks, get_embedder("cohere-multilingual-v3", client=fake2), cache)
    assert s2["api_calls"] == 0 and s2["from_cache"] == 50
    assert np.array_equal(m1, m2)

    chunks[7] = {**chunks[7], "content_hash": "changed", "embed_text": "new FD rates 7.75%"}
    fake3 = FakeBedrock()
    _, s3 = embed_chunks(chunks, get_embedder("cohere-multilingual-v3", client=fake3), cache)
    assert s3["newly_embedded"] == 1
    assert fake3.requests[0][1]["texts"] == ["new FD rates 7.75%"]


def test_titan_format_and_query_mode(tmp_path):
    fake = FakeBedrock()
    emb = get_embedder("titan-v2", client=fake)
    m, _ = embed_chunks(_chunks(5), emb, EmbedCache(tmp_path / "t.sqlite"))
    assert m.shape == (5, 1024) and len(fake.requests) == 5
    model_id, req = fake.requests[0]
    assert model_id == "amazon.titan-embed-text-v2:0"
    assert req["dimensions"] == 1024 and req["normalize"] is True and "inputText" in req

    cfake = FakeBedrock(dict_shape=True)                                  # newer response shape
    q = get_embedder("cohere-multilingual-v3", client=cfake).embed_query("FD rate kya hai")
    assert q.shape == (1024,) and cfake.requests[0][1]["input_type"] == "search_query"


def test_identical_chunks_embedded_once(tmp_path):
    chunks = _chunks(3) + [{"chunk_id": "dup", "content_hash": "h0", "embed_text": "same"}]
    fake = FakeBedrock()
    m, s = embed_chunks(chunks, get_embedder("cohere-multilingual-v3", client=fake),
                        EmbedCache(tmp_path / "c.sqlite"))
    assert s["newly_embedded"] == 3 and m.shape[0] == 4 and np.array_equal(m[0], m[3])


def test_cohere_api_embedding_and_rerank(monkeypatch):
    import httpx
    from indexer.embed import Embedder, MODELS
    from api.rag.retrieve import CohereAPIReranker, get_reranker

    seen = []

    class Resp:
        def __init__(self, code, data): self.status_code, self._d, self.text = code, data, str(data)
        def json(self): return self._d

    def fake_post(url, json=None, **kw):
        seen.append(url)
        if url.endswith("/v2/embed"):
            return Resp(200, {"embeddings": {"float": [[1.0] + [0.0] * 1023 for _ in json["texts"]]}})
        return Resp(200, {"results": [{"index": 1, "relevance_score": 0.9}, {"index": 0, "relevance_score": 0.1}]})

    monkeypatch.setattr(httpx, "post", fake_post)
    monkeypatch.setenv("COHERE_API_KEY", "test-key")
    emb = Embedder(MODELS["cohere-api"], workers=1)
    vecs = emb.embed(["fixed deposit rates", "savings account"])
    assert vecs.shape == (2, 1024)
    assert CohereAPIReranker().rerank("q", ["a", "b"]) == [0.1, 0.9]
    assert isinstance(get_reranker("cohere-api"), CohereAPIReranker)
    assert any(u.endswith("/v2/embed") for u in seen)


def test_cohere_api_needs_key(monkeypatch):
    import pytest
    from indexer.embed import Embedder, MODELS
    monkeypatch.delenv("COHERE_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="COHERE_API_KEY"):
        Embedder(MODELS["cohere-api"], workers=1).embed(["x"])

def _gemini_resp_cls():
    class Resp:
        def __init__(self, code, data, headers=None):
            self.status_code, self._d, self.text, self.headers = code, data, str(data), headers or {}
        def json(self): return self._d
    return Resp


def test_gemini_embedding_request_format(monkeypatch):
    import httpx
    from indexer.embed import Embedder, MODELS
    Resp, seen = _gemini_resp_cls(), []

    def fake_post(url, json=None, headers=None, **kw):
        seen.append((url, json, headers))
        return Resp(200, {"embeddings": [{"values": [3.0] + [0.0] * 767} for _ in json["requests"]]})

    monkeypatch.setattr(httpx, "post", fake_post)
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.delenv("GEMINI_EMBED_MODEL", raising=False)
    emb = Embedder(MODELS["gemini"], workers=1)
    v = emb.embed(["fixed deposit rates", "savings account"])
    assert v.shape == (2, 768) and np.allclose(np.linalg.norm(v, axis=1), 1)      # normalised
    url, body, headers = seen[0]
    assert url.endswith("/models/gemini-embedding-001:batchEmbedContents")
    assert headers["x-goog-api-key"] == "test-key"
    assert body["requests"][0]["taskType"] == "RETRIEVAL_DOCUMENT"
    assert body["requests"][0]["outputDimensionality"] == 768
    assert body["requests"][0]["model"] == "models/gemini-embedding-001"

    q = emb.embed_query("FD rate kya hai")
    assert q.shape == (768,) and seen[-1][1]["requests"][0]["taskType"] == "RETRIEVAL_QUERY"


def test_gemini_batches_of_100(monkeypatch, tmp_path):
    import httpx
    from indexer.embed import Embedder, MODELS
    Resp, sizes = _gemini_resp_cls(), []

    def fake_post(url, json=None, **kw):
        sizes.append(len(json["requests"]))
        return Resp(200, {"embeddings": [{"values": [1.0] * 768} for _ in json["requests"]]})

    monkeypatch.setattr(httpx, "post", fake_post)
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    m, s = embed_chunks(_chunks(250), Embedder(MODELS["gemini"], workers=1), EmbedCache(tmp_path / "g.sqlite"))
    assert m.shape == (250, 768) and sorted(sizes) == [50, 100, 100]


def test_gemini_retries_on_429_then_succeeds(monkeypatch):
    import httpx
    from indexer.embed import Embedder, MODELS
    Resp, n = _gemini_resp_cls(), {"c": 0}
    sleeps = []

    def fake_post(url, json=None, **kw):
        n["c"] += 1
        if n["c"] < 3:
            return Resp(429, "quota", {"retry-after": "7"})
        return Resp(200, {"embeddings": [{"values": [1.0] * 768}]})

    monkeypatch.setattr(httpx, "post", fake_post)
    monkeypatch.setattr("indexer.embed.time.sleep", lambda s: sleeps.append(s))
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    emb = Embedder(MODELS["gemini"], workers=1)
    assert emb.embed(["x"]).shape == (1, 768) and emb.calls == 3
    assert len(sleeps) == 2 and all(s >= 7 for s in sleeps)       # honours Retry-After


def test_gemini_error_and_missing_key(monkeypatch):
    import httpx
    import pytest
    from indexer.embed import Embedder, MODELS
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="GEMINI_API_KEY"):
        Embedder(MODELS["gemini"], workers=1).embed(["x"])

    Resp = _gemini_resp_cls()
    monkeypatch.setattr(httpx, "post", lambda *a, **k: Resp(400, "API key not valid"))
    monkeypatch.setenv("GEMINI_API_KEY", "bad")
    with pytest.raises(RuntimeError, match="Gemini API 400"):
        Embedder(MODELS["gemini"], workers=1).embed(["x"])


def test_local_model_prefixes_and_shape(tmp_path):
    from indexer.embed import Embedder, MODELS

    class FakeST:
        def __init__(self): self.seen = []
        def encode(self, texts, batch_size, normalize_embeddings, show_progress_bar):
            self.seen.append(list(texts))
            return np.ones((len(texts), 384), dtype=np.float32)

    emb = Embedder(MODELS["local"], workers=4)
    emb._st = FakeST()
    m, s = embed_chunks(_chunks(70), emb, EmbedCache(tmp_path / "l.sqlite"))
    assert m.shape == (70, 384) and np.allclose(np.linalg.norm(m, axis=1), 1, atol=1e-5)
    assert all(t.startswith("passage: ") for b in emb._st.seen for t in b)
    assert [len(b) for b in emb._st.seen] == [32, 32, 6]
    assert emb.embed_query("FD rate")[0] != 0 and emb._st.seen[-1] == ["query: FD rate"]
    assert MODELS["local-base"].dims == 768
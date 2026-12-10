"""
Embed chunks with Amazon Bedrock, Cohere's API, or Google Gemini.

  python -m indexer.embed --model cohere-multilingual-v3      # data/chunks.jsonl -> data/vectors/<model>.npz
  python -m indexer.embed --model titan-v2 --limit 500        # quick sample for comparing models
  python -m indexer.embed --model gemini --workers 2          # Gemini API (GEMINI_API_KEY), 768-d
  python -m indexer.embed --model local --workers 1           # runs on CPU, no API key, no quota (pip install sentence-transformers)
  python -m indexer.embed --model fake                        # no AWS: test the pipeline offline

Embeddings are cached in data/embed_cache.sqlite by (model, content_hash), so
re-running after a daily crawl only calls Bedrock for new or changed chunks.

AWS setup: credentials from your sandbox (env vars, ~/.aws, or SSO profile) and
  export AWS_REGION=us-east-1        # or whichever region your Bedrock access is in

At query time, use the same model:
  from indexer.embed import get_embedder
  vec = get_embedder("cohere-multilingual-v3").embed_query("FD rate for senior citizens")
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sqlite3
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np


# ---------------------------------------------------------------- model registry

@dataclass(frozen=True)
class ModelSpec:
    key: str
    model_id: str
    kind: str                  # cohere | titan | cohere_api | gemini | local | fake
    dims: int
    batch_size: int            # texts per API call
    max_chars: int             # input cut-off per text (header is at the start, so it survives)


MODELS = {
    # 1024-d, 100+ languages incl. Hindi; separate document/query modes
    "cohere-multilingual-v3": ModelSpec("cohere-multilingual-v3", "cohere.embed-multilingual-v3",
                                        "cohere", 1024, 96, 2048),
    # 1024/512/256-d, multilingual, one text per call, long inputs allowed
    "titan-v2": ModelSpec("titan-v2", "amazon.titan-embed-text-v2:0", "titan", 1024, 1, 30000),
    # same Cohere model, called through Cohere's own API (COHERE_API_KEY) - no AWS account needed
    "cohere-api": ModelSpec("cohere-api", "embed-multilingual-v3.0", "cohere_api", 1024, 96, 2048),
    # Google Gemini embeddings (GEMINI_API_KEY, free tier). 768-d via outputDimensionality;
    # supports 100+ languages incl. Hindi. Model overridable with GEMINI_EMBED_MODEL.
    "gemini": ModelSpec("gemini", "gemini-embedding-001", "gemini", 768, 100, 8000),
    # open multilingual-e5 models run locally via sentence-transformers: no key, no quota.
    # e5 expects "passage: " / "query: " prefixes (added in _local). max_chars is conservative (512-token limit).
    "local": ModelSpec("local", "intfloat/multilingual-e5-small", "local", 384, 32, 1800),
    "local-base": ModelSpec("local-base", "intfloat/multilingual-e5-base", "local", 768, 32, 1800),
    # offline stand-in: deterministic hashed bag-of-words; only for testing the pipeline
    "fake": ModelSpec("fake", "fake", "fake", 256, 64, 100000),
}


# ---------------------------------------------------------------- embedders

class Embedder:
    def __init__(self, spec: ModelSpec, client=None, workers: int = 4):
        self.spec = spec
        self.workers = workers
        self.calls = 0
        self.truncated = 0
        self._client = client
        self._st = None            # sentence-transformers model (kind "local"), loaded on first use

    @property
    def client(self):
        if self._client is None and self.spec.kind not in ("fake", "cohere_api", "gemini", "local"):
            import boto3
            from botocore.config import Config
            self._client = boto3.client(
                "bedrock-runtime",
                region_name=os.getenv("AWS_REGION") or os.getenv("AWS_DEFAULT_REGION") or "us-east-1",
                config=Config(retries={"max_attempts": 10, "mode": "adaptive"},
                              read_timeout=60, max_pool_connections=self.workers * 2),
            )
        return self._client

    def _prep(self, texts: list[str]) -> list[str]:
        out = []
        for t in texts:
            t = t.strip() or "(empty)"
            if len(t) > self.spec.max_chars:
                self.truncated += 1
                t = t[: self.spec.max_chars]
            out.append(t)
        return out

    def _invoke(self, body: dict) -> dict:
        self.calls += 1
        resp = self.client.invoke_model(
            modelId=self.spec.model_id, body=json.dumps(body),
            contentType="application/json", accept="application/json",
        )
        return json.loads(resp["body"].read())

    def _cohere_api(self, texts: list[str], input_type: str) -> list[list[float]]:
        import httpx
        key = os.getenv("COHERE_API_KEY")
        if not key:
            raise RuntimeError("COHERE_API_KEY is not set (get a free trial key at dashboard.cohere.com)")
        body = {"model": self.spec.model_id, "texts": texts, "input_type": input_type,
                "embedding_types": ["float"], "truncate": "END"}
        for attempt in range(8):
            self.calls += 1
            r = httpx.post("https://api.cohere.com/v2/embed", json=body, timeout=60,
                           headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
            if r.status_code == 429 or r.status_code >= 500:    # trial keys are rate limited: back off
                time.sleep(min(2 ** attempt, 30))
                continue
            if r.status_code != 200:
                raise RuntimeError(f"Cohere API {r.status_code}: {r.text[:200]}")
            return r.json()["embeddings"]["float"]
        raise RuntimeError("Cohere API: still rate limited after 8 attempts")

    def _gemini(self, texts: list[str], input_type: str) -> list[list[float]]:
        import httpx
        key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
        if not key:
            raise RuntimeError("GEMINI_API_KEY is not set (create a free key at aistudio.google.com/apikey)")
        model = os.getenv("GEMINI_EMBED_MODEL") or self.spec.model_id
        task = "RETRIEVAL_QUERY" if input_type == "search_query" else "RETRIEVAL_DOCUMENT"
        body = {"requests": [{"model": f"models/{model}",
                              "content": {"parts": [{"text": t}]},
                              "taskType": task,
                              "outputDimensionality": self.spec.dims} for t in texts]}
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:batchEmbedContents"
        for attempt in range(8):
            self.calls += 1
            r = httpx.post(url, json=body, timeout=120,
                           headers={"x-goog-api-key": key, "Content-Type": "application/json"})
            if r.status_code == 429 or r.status_code >= 500:    # free tier: per-minute limits, back off
                wait = min(2 ** attempt * 2, 60)
                try:
                    wait = max(wait, float(r.headers.get("retry-after", 0)))
                except (TypeError, ValueError, AttributeError):
                    pass
                if attempt == 0:
                    print(f"  Gemini {r.status_code}: {r.text[:300]}", flush=True)
                time.sleep(wait)
                continue
            if r.status_code != 200:
                raise RuntimeError(f"Gemini API {r.status_code}: {r.text[:300]}")
            return [e["values"] for e in r.json()["embeddings"]]
        raise RuntimeError(f"Gemini API: still rate limited after 8 attempts. Last reply: {r.text[:400]}")

    def _local(self, texts: list[str], input_type: str) -> list[list[float]]:
        if self._st is None:
            try:
                from sentence_transformers import SentenceTransformer
            except ImportError:
                raise RuntimeError("local embeddings need: pip install sentence-transformers") from None
            self._st = SentenceTransformer(self.spec.model_id, device="cpu")
            self._st.max_seq_length = 512
        prefix = "query: " if input_type == "search_query" else "passage: "
        self.calls += 1
        vecs = self._st.encode([prefix + t for t in texts], batch_size=len(texts),
                               normalize_embeddings=True, show_progress_bar=False)
        return [list(map(float, v)) for v in vecs]

    def _embed_batch(self, texts: list[str], input_type: str) -> list[list[float]]:
        k = self.spec.kind
        if k == "local":
            return self._local(texts, input_type)
        if k == "gemini":
            return self._gemini(texts, input_type)
        if k == "cohere_api":
            return self._cohere_api(texts, input_type)
        if k == "cohere":
            out = self._invoke({"texts": texts, "input_type": input_type, "truncate": "END"})
            emb = out["embeddings"]
            return emb["float"] if isinstance(emb, dict) else emb   # handles both response shapes
        if k == "titan":
            return [self._invoke({"inputText": t, "dimensions": self.spec.dims,
                                  "normalize": True})["embedding"] for t in texts]
        if k == "fake":
            self.calls += 1
            return [_fake_vector(t, self.spec.dims) for t in texts]
        raise ValueError(k)

    def embed(self, texts: list[str], input_type: str = "search_document") -> np.ndarray:
        """Embed many texts in parallel batches. Returns L2-normalised float32 (n, dims)."""
        texts = self._prep(texts)
        bs = int(os.getenv("EMBED_BATCH", 0)) or self.spec.batch_size     # EMBED_BATCH=20 for tight quotas
        batches = [texts[i:i + bs] for i in range(0, len(texts), bs)]
        if self.spec.kind == "titan":   # one text per call: parallelise across texts
            batches = [texts[i:i + 1] for i in range(len(texts))]
        workers = 1 if self.spec.kind == "local" else self.workers     # torch already uses all cores
        with ThreadPoolExecutor(workers) as pool:
            results = list(pool.map(lambda b: self._embed_batch(b, input_type), batches))
        vecs = np.asarray([v for r in results for v in r], dtype=np.float32)
        if vecs.size and vecs.shape[1] != self.spec.dims:
            raise ValueError(f"{self.spec.key}: expected {self.spec.dims} dims, got {vecs.shape[1]}")
        return _normalise(vecs)

    def embed_query(self, text: str) -> np.ndarray:
        return self.embed([text], input_type="search_query")[0]


def _normalise(v: np.ndarray) -> np.ndarray:
    if v.size == 0:
        return v.reshape(0, 0)
    n = np.linalg.norm(v, axis=1, keepdims=True)
    return v / np.where(n == 0, 1, n)


def _fake_vector(text: str, dims: int) -> list[float]:
    v = np.zeros(dims, dtype=np.float32)
    for tok in text.lower().split():
        h = int(hashlib.md5(tok.encode()).hexdigest(), 16)
        v[h % dims] += 1.0 if (h >> 8) % 2 else -1.0
    return v.tolist()


def get_embedder(model: str, client=None, workers: int = 4) -> Embedder:
    if model not in MODELS:
        raise SystemExit(f"unknown model {model!r}; choose from {', '.join(MODELS)}")
    return Embedder(MODELS[model], client=client, workers=workers)


# ---------------------------------------------------------------- cache

class EmbedCache:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.execute("""CREATE TABLE IF NOT EXISTS emb (
            model TEXT, content_hash TEXT, vec BLOB, created_at REAL,
            PRIMARY KEY (model, content_hash))""")

    def get_many(self, model: str, hashes: list[str]) -> dict[str, np.ndarray]:
        out = {}
        for i in range(0, len(hashes), 900):   # sqlite parameter limit
            part = hashes[i:i + 900]
            q = f"SELECT content_hash, vec FROM emb WHERE model=? AND content_hash IN ({','.join('?' * len(part))})"
            for h, blob in self.db.execute(q, [model, *part]):
                out[h] = np.frombuffer(blob, dtype=np.float32)
        return out

    def put_many(self, model: str, items: list[tuple[str, np.ndarray]]):
        now = time.time()
        self.db.executemany("INSERT OR REPLACE INTO emb VALUES (?,?,?,?)",
                            [(model, h, v.astype(np.float32).tobytes(), now) for h, v in items])
        self.db.commit()


# ---------------------------------------------------------------- pipeline

def embed_chunks(chunks: list[dict], embedder: Embedder, cache: EmbedCache,
                 save_every: int = 960) -> tuple[np.ndarray, dict]:
    """Returns (matrix aligned with chunks, stats). Only uncached chunks hit Bedrock."""
    model = embedder.spec.key
    hashes = [c["content_hash"] for c in chunks]
    cached = cache.get_many(model, hashes)
    todo = [c for c in chunks if c["content_hash"] not in cached]
    todo = list({c["content_hash"]: c for c in todo}.values())   # identical chunks embed once

    t0 = time.time()
    for i in range(0, len(todo), save_every):   # save as we go: a crash loses one slice at most
        part = todo[i:i + save_every]
        vecs = embedder.embed([c["embed_text"] for c in part], "search_document")
        cache.put_many(model, [(c["content_hash"], v) for c, v in zip(part, vecs)])
        cached.update({c["content_hash"]: v for c, v in zip(part, vecs)})
        print(f"  embedded {min(i + save_every, len(todo))}/{len(todo)} "
              f"({time.time() - t0:.0f}s, {embedder.calls} API calls)", flush=True)

    matrix = np.stack([cached[h] for h in hashes]) if hashes else np.zeros((0, embedder.spec.dims))
    stats = {"model": model, "chunks": len(chunks), "from_cache": len(chunks) - len(todo),
             "newly_embedded": len(todo), "api_calls": embedder.calls,
             "truncated_inputs": embedder.truncated,
             "chars_sent": sum(len(c["embed_text"]) for c in todo),
             "seconds": round(time.time() - t0, 1)}
    return matrix, stats


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default="cohere-multilingual-v3", choices=list(MODELS))
    ap.add_argument("--in", dest="inp", default="data/chunks.jsonl")
    ap.add_argument("--out-dir", default="data/vectors")
    ap.add_argument("--cache", default="data/embed_cache.sqlite")
    ap.add_argument("--limit", type=int, help="only the first N chunks (for model comparison)")
    ap.add_argument("--workers", type=int, default=4, help="parallel API calls (use 2 for Gemini free tier)")
    args = ap.parse_args()

    with open(args.inp, encoding="utf-8") as f:
        chunks = [json.loads(l) for l in f]
    if args.limit:
        chunks = chunks[: args.limit]

    embedder = get_embedder(args.model, workers=args.workers)
    print(f"{len(chunks)} chunks, model {embedder.spec.model_id}")
    try:
        matrix, stats = embed_chunks(chunks, embedder, EmbedCache(Path(args.cache)))
    except Exception as e:
        name = type(e).__name__
        hint = ""
        if "AccessDenied" in name or "AccessDenied" in str(e):
            hint = "\n  -> enable this model in the Bedrock console (Model access) for your region"
        elif "NoCredentials" in name:
            hint = "\n  -> set AWS credentials for your sandbox (aws configure / env vars)"
        elif "ValidationException" in str(e):
            hint = "\n  -> model ID or region may be wrong; check Bedrock console for the exact ID"
        sys.exit(f"embedding failed: {name}: {e}{hint}")

    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out / f"{args.model}.npz", vectors=matrix,
                        chunk_ids=np.array([c["chunk_id"] for c in chunks]),
                        content_hashes=np.array([c["content_hash"] for c in chunks]))
    print(json.dumps(stats, indent=2))
    if stats["truncated_inputs"]:
        print(f"note: {stats['truncated_inputs']} chunks were longer than "
              f"{embedder.spec.max_chars} chars and were cut for embedding "
              f"(the full text is still stored and shown). If this is more than a few percent, "
              f"lower TARGET_WORDS in indexer/chunk.py.")
    print(f"-> {out / (args.model + '.npz')}  shape {matrix.shape}")


if __name__ == "__main__":
    main()
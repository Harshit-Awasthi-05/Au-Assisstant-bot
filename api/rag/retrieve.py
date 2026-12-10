"""
Hybrid retrieval: keyword (Postgres full-text) + vector (pgvector), merged with
Reciprocal Rank Fusion, then reranked with Cohere Rerank on Bedrock.

    from api.rag.retrieve import Retriever
    r = Retriever.from_env()
    for hit in r.search("FD rate for senior citizens", k=5):
        print(hit.rerank_score, hit.citation_url, hit.section)

Modes (for the retrieval eval): keyword | vector | hybrid | hybrid_rerank (default)
"""
from __future__ import annotations

import json
import os
import re
import time
from dataclasses import dataclass, field
from functools import lru_cache

import numpy as np

from indexer.embed import get_embedder
from pgvector.psycopg import register_vector

from indexer.store import DATABASE_URL, connect, emb_table

CANDIDATES = 20      # taken from each retriever before fusion
RRF_K = 60           # standard RRF constant
MAX_PER_URL = 2      # keep results diverse: at most 2 chunks from one page

# Abbreviations customers type vs words the site uses. Keyword search only
# (vector search already knows FD ~ fixed deposit).
EXPANSIONS = {
    "fd": "fixed deposit", "fds": "fixed deposit", "rd": "recurring deposit",
    "sa": "savings account", "ca": "current account", "cc": "credit card",
    "dc": "debit card", "nri": "non resident", "kyc": "know your customer",
    "emi": "equated monthly instalment", "roi": "rate of interest", "p.a.": "per annum",
    "sr": "senior", "atm": "atm cash", "upi": "upi payment", "ppf": "public provident fund",
    "nach": "mandate", "tds": "tax deducted", "ifsc": "ifsc code", "mab": "average balance",
}
# English + Hinglish fillers that only add noise to an OR keyword query
STOPWORDS = set("""
a an the is are was were be been am do does did of to in on at for from by with about as
and or not no it its this that these those i me my we our you your he she they them what
which who whom how when where why can could should would will shall may might must
please tell want need know get give show any some all much many there here
kya hai hain ka ki ke ko se me mein mai main kaise kaisa kitna kitni kitne kab kahan kyu kyun
mujhe mera meri mere hum aap apna batao bataiye chahiye karna karne karo krna hota hoti hote
ye yeh woh wo bhi aur ya liye wala wali wale tha thi the raha rahi rahe sakta sakti sakte
""".split())
# a few Hinglish banking words -> English, so keyword search can match English pages
HINGLISH = {
    "byaj": "interest", "byaaj": "interest", "khata": "account", "khaata": "account",
    "kholna": "open", "kholne": "open", "kholu": "open", "paisa": "money", "paise": "money",
    "shulk": "charges", "charge": "charges", "jama": "deposit", "loan": "loan", "karz": "loan",
    "dar": "rate", "band": "block", "naya": "new", "nikalna": "withdraw", "nikalne": "withdraw",
}


@dataclass
class Hit:
    chunk_id: str
    url: str
    citation_url: str
    title: str
    section: str
    chunk_type: str
    text: str
    embed_text: str
    lang: str
    source_type: str
    page: int | None
    rrf_score: float = 0.0
    rerank_score: float | None = None
    ranks: dict = field(default_factory=dict)   # {"keyword": 3, "vector": 1}

    @property
    def score(self) -> float:
        return self.rerank_score if self.rerank_score is not None else self.rrf_score


# ---------------------------------------------------------------- rerankers

class CohereReranker:
    """Cohere Rerank 3.5 via Bedrock invoke_model.
    Not available in every region (e.g. not ap-south-1), hence its own region setting."""
    model_id = "cohere.rerank-v3-5:0"

    def __init__(self, client=None, region: str | None = None):
        self._client, self.region = client, region or os.getenv("RERANK_REGION", "us-east-1")

    @property
    def client(self):
        if self._client is None:
            import boto3
            from botocore.config import Config
            self._client = boto3.client("bedrock-runtime", region_name=self.region,
                                        config=Config(retries={"max_attempts": 5, "mode": "adaptive"}))
        return self._client

    def rerank(self, query: str, docs: list[str]) -> list[float]:
        if not docs:
            return []
        body = {"query": query, "documents": [d[:4000] for d in docs],   # 4K-token context
                "top_n": len(docs), "api_version": 2}
        resp = self.client.invoke_model(modelId=self.model_id, body=json.dumps(body),
                                        contentType="application/json", accept="application/json")
        scores = [0.0] * len(docs)
        for r in json.loads(resp["body"].read())["results"]:
            scores[r["index"]] = float(r["relevance_score"])
        return scores


class CohereAPIReranker:
    """Cohere Rerank 3.5 through Cohere's own API (COHERE_API_KEY); no AWS needed."""

    def rerank(self, query: str, docs: list[str]) -> list[float]:
        if not docs:
            return []
        import httpx, time
        key = os.getenv("COHERE_API_KEY")
        if not key:
            raise RuntimeError("COHERE_API_KEY is not set")
        body = {"model": "rerank-v3.5", "query": query, "documents": [d[:4000] for d in docs],
                "top_n": len(docs)}
        for attempt in range(6):
            r = httpx.post("https://api.cohere.com/v2/rerank", json=body, timeout=30,
                           headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(min(2 ** attempt, 20))
                continue
            if r.status_code != 200:
                raise RuntimeError(f"Cohere rerank {r.status_code}: {r.text[:200]}")
            scores = [0.0] * len(docs)
            for item in r.json()["results"]:
                scores[item["index"]] = float(item["relevance_score"])
            return scores
        raise RuntimeError("Cohere rerank: rate limited")


class OverlapReranker:
    """Offline stand-in (word overlap). For tests and for working without Bedrock."""

    def rerank(self, query: str, docs: list[str]) -> list[float]:
        q = set(_tokens(query))
        return [len(q & set(_tokens(d))) / (len(q) or 1) for d in docs]


def get_reranker(name: str):
    return {"cohere": CohereReranker, "cohere-api": CohereAPIReranker, "overlap": OverlapReranker, "none": lambda: None}[name]()


# ---------------------------------------------------------------- query processing

def _tokens(s: str) -> list[str]:
    return re.findall(r"[\wऀ-ॿ]+(?:\.\w+)*", s.lower())


def keyword_query(query: str) -> str:
    """Natural question -> OR query for websearch_to_tsquery.
    'FD kaise kholna hai for sr citizens' -> 'fd or fixed or deposit or open or senior or citizens'"""
    terms: list[str] = []
    for tok in _tokens(query):
        if tok in STOPWORDS or len(tok) < 2 and not tok.isdigit():
            continue
        tok = HINGLISH.get(tok, tok)
        terms.append(tok)
        terms += EXPANSIONS.get(tok, "").split()
    terms = list(dict.fromkeys(terms))
    return " or ".join(terms)


# ---------------------------------------------------------------- retriever

def _is_pool(db) -> bool:
    try:
        from psycopg_pool import ConnectionPool
    except ImportError:
        return False
    return isinstance(db, ConnectionPool)


def _configure(conn):
    register_vector(conn)
    conn.execute("SET hnsw.ef_search = 80")
    conn.commit()


class Retriever:
    """`db` is either a psycopg Connection (scripts, tests) or a ConnectionPool (API server)."""

    def __init__(self, db, model: str, embedder=None, reranker=None):
        self.db, self.model = db, model
        self.table = emb_table(model)
        self.embedder = embedder or get_embedder(model)
        self.reranker = reranker
        self._embed_query = lru_cache(maxsize=2048)(self.embedder.embed_query)
        if not _is_pool(db):
            _configure(db)

    @classmethod
    def from_env(cls, pool: bool = False):
        model = os.getenv("EMBED_MODEL", "cohere-multilingual-v3")
        reranker = get_reranker(os.getenv("RERANKER", "cohere"))
        if pool:
            from psycopg_pool import ConnectionPool
            db = ConnectionPool(DATABASE_URL, min_size=2, max_size=int(os.getenv("DB_POOL_SIZE", "10")),
                                configure=_configure, open=True)
        else:
            db = connect(DATABASE_URL)
        return cls(db, model, reranker=reranker)

    def _conn(self):
        from contextlib import nullcontext
        return self.db.connection() if _is_pool(self.db) else nullcontext(self.db)

    # -- single retrievers ------------------------------------------------

    _COLS = ("c.chunk_id, c.url, c.citation_url, c.title, c.section, c.chunk_type, c.text, "
             "c.embed_text, c.lang, c.source_type, c.page")

    def _where(self, filters: dict | None) -> tuple[str, list]:
        sql, args = [], []
        for col in ("category", "source_type", "lang", "chunk_type"):
            if filters and filters.get(col):
                sql.append(f"c.{col} = %s")
                args.append(filters[col])
        return (" AND " + " AND ".join(sql)) if sql else "", args

    def keyword(self, query: str, n: int = CANDIDATES, filters: dict | None = None) -> list[Hit]:
        q = keyword_query(query)
        if not q:
            return []
        where, args = self._where(filters)
        sql = (f"SELECT {self._COLS} FROM chunks c, websearch_to_tsquery('english', %s) q "
               f"WHERE c.tsv @@ q {where} ORDER BY ts_rank_cd(c.tsv, q, 1) DESC LIMIT %s")
        return self._run(sql, [q, *args, n], "keyword")

    def vector(self, query: str, n: int = CANDIDATES, filters: dict | None = None) -> list[Hit]:
        vec = np.asarray(self._embed_query(query), dtype=np.float32)
        where, args = self._where(filters)
        sql = (f"SELECT {self._COLS} FROM {self.table} e JOIN chunks c USING (chunk_id) "
               f"WHERE true {where} ORDER BY e.embedding <=> %s LIMIT %s")
        return self._run(sql, [*args, vec, n], "vector")

    def _run(self, sql: str, args: list, source: str) -> list[Hit]:
        with self._conn() as conn:
            with conn.cursor() as cur:
                cur.execute(sql, args)
                rows = cur.fetchall()
            conn.commit()
        hits = [Hit(*r) for r in rows]
        for rank, h in enumerate(hits, 1):
            h.ranks[source] = rank
        return hits

    # -- fusion + rerank ----------------------------------------------------

    @staticmethod
    def fuse(*result_lists: list[Hit]) -> list[Hit]:
        merged: dict[str, Hit] = {}
        for hits in result_lists:
            for h in hits:
                m = merged.setdefault(h.chunk_id, h)
                if m is not h:
                    m.ranks.update(h.ranks)
        for h in merged.values():
            h.rrf_score = sum(1.0 / (RRF_K + r) for r in h.ranks.values())
        return sorted(merged.values(), key=lambda h: h.rrf_score, reverse=True)

    def search(self, query: str, k: int = 5, mode: str = "hybrid_rerank",
               filters: dict | None = None, timings: dict | None = None) -> list[Hit]:
        t = time.perf_counter()
        timings = timings if timings is not None else {}

        if mode == "keyword":
            hits = self.keyword(query, filters=filters)
        elif mode == "vector":
            hits = self.vector(query, filters=filters)
        else:
            kw = self.keyword(query, filters=filters)
            timings["keyword_ms"] = _ms(t)
            t1 = time.perf_counter()
            vec = self.vector(query, filters=filters)
            timings["vector_ms"] = _ms(t1)
            hits = self.fuse(kw, vec)
            if mode == "hybrid_rerank" and self.reranker and hits:
                t2 = time.perf_counter()
                pool = hits[:CANDIDATES]
                for h, s in zip(pool, self.reranker.rerank(query, [h.embed_text for h in pool])):
                    h.rerank_score = s
                hits = sorted(pool, key=lambda h: h.rerank_score, reverse=True)
                timings["rerank_ms"] = _ms(t2)

        if mode in ("keyword", "vector"):
            for h in hits:
                h.rrf_score = 1.0 / (RRF_K + h.ranks[mode])
        timings["total_ms"] = _ms(t)
        return _diversify(hits, k)


def _diversify(hits: list[Hit], k: int) -> list[Hit]:
    out, per_url = [], {}
    for h in hits:
        if per_url.get(h.url, 0) < MAX_PER_URL:
            out.append(h)
            per_url[h.url] = per_url.get(h.url, 0) + 1
        if len(out) == k:
            break
    return out


def _ms(t0: float) -> float:
    return round((time.perf_counter() - t0) * 1000, 1)


if __name__ == "__main__":   # quick manual check: python -m api.rag.retrieve "fd rates"
    import sys
    r = Retriever.from_env()
    tm: dict = {}
    for i, h in enumerate(r.search(" ".join(sys.argv[1:]) or "fixed deposit rates", timings=tm), 1):
        where = f"{h.title} > {h.section}" if h.section else h.title
        print(f"{i}. [{h.score:.3f}] {where}  {h.citation_url}  ranks={h.ranks}")
        print("   ", h.text[:160].replace("\n", " "))
    print(tm)
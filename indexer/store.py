"""
Load chunks + vectors into Postgres/pgvector and keep them in sync.

  docker compose up -d db
  python -m indexer.store --model cohere-multilingual-v3

Sync rules (safe to run after every daily crawl):
  - new or changed chunks (by content_hash) are upserted
  - chunks that no longer exist (page removed, re-chunked) are deleted
  - if the new set is less than half the current index, nothing is changed
    unless --force: a broken crawl must never wipe a working index
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path

import numpy as np
import psycopg
from pgvector.psycopg import register_vector

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/aubank")

CHUNK_COLS = ["chunk_id", "doc_id", "url", "citation_url", "title", "section", "chunk_type",
              "text", "embed_text", "word_count", "lang", "category", "source_type", "page",
              "last_modified", "content_hash"]

SCHEMA = """
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS chunks (
    chunk_id      text PRIMARY KEY,
    doc_id        text NOT NULL,
    url           text NOT NULL,
    citation_url  text NOT NULL,
    title         text,
    section       text,          -- "Interest Rates > Senior Citizens"
    chunk_type    text,          -- text | table | faq
    text          text NOT NULL,
    embed_text    text NOT NULL,
    word_count    int,
    lang          text,
    category      text,
    source_type   text,          -- html | pdf
    page          int,
    last_modified text,
    content_hash  text NOT NULL,
    updated_at    timestamptz DEFAULT now(),
    -- keyword search: title/section weigh most; 'simple' copy keeps Hindi and
    -- exact tokens (NEFT, 15G) that English stemming would mangle
    tsv tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('english', coalesce(title, '') || ' ' || coalesce(section, '')), 'A') ||
        setweight(to_tsvector('english', text), 'B') ||
        setweight(to_tsvector('simple', text), 'D')
    ) STORED
);
CREATE INDEX IF NOT EXISTS chunks_tsv_idx ON chunks USING gin (tsv);
CREATE INDEX IF NOT EXISTS chunks_url_idx ON chunks (url);
CREATE INDEX IF NOT EXISTS chunks_category_idx ON chunks (category);

CREATE TABLE IF NOT EXISTS index_meta (
    model      text PRIMARY KEY,
    dims       int NOT NULL,
    chunks     int,
    updated_at timestamptz DEFAULT now()
);
"""


def emb_table(model: str) -> str:
    return "emb_" + re.sub(r"[^a-z0-9]+", "_", model.lower()).strip("_")


def connect(url: str = DATABASE_URL) -> psycopg.Connection:
    conn = psycopg.connect(url, autocommit=False)
    with conn.cursor() as cur:
        cur.execute("CREATE EXTENSION IF NOT EXISTS vector")
    conn.commit()
    register_vector(conn)
    return conn


def init_schema(conn: psycopg.Connection, model: str, dims: int):
    t = emb_table(model)
    with conn.cursor() as cur:
        cur.execute(SCHEMA)
        cur.execute(f"""
            CREATE TABLE IF NOT EXISTS {t} (
                chunk_id     text PRIMARY KEY REFERENCES chunks(chunk_id) ON DELETE CASCADE,
                content_hash text NOT NULL,
                embedding    vector({dims}) NOT NULL
            )""")
        cur.execute(f"CREATE INDEX IF NOT EXISTS {t}_hnsw ON {t} "
                    f"USING hnsw (embedding vector_cosine_ops) WITH (m = 16, ef_construction = 64)")
    conn.commit()


def _clean(v):
    """Postgres text cannot hold NUL (0x00) bytes; PDF extraction sometimes produces them."""
    if isinstance(v, str):
        return v.replace("\x00", "")
    if isinstance(v, list):
        return [_clean(x) for x in v]
    return v


def _row(c: dict) -> tuple:
    c = {**c, "section": " > ".join(c.get("section_path") or [])}
    return tuple(_clean(c.get(k)) for k in CHUNK_COLS)


def sync(conn: psycopg.Connection, chunks: list[dict], model: str, vectors: np.ndarray,
         force: bool = False) -> dict:
    """Make the DB match `chunks` exactly. Returns counts."""
    assert len(chunks) == len(vectors), "chunks and vectors must be aligned"
    init_schema(conn, model, vectors.shape[1])
    t = emb_table(model)
    t0 = time.time()

    with conn.cursor() as cur:
        cur.execute("SELECT chunk_id, content_hash FROM chunks")
        existing = dict(cur.fetchall())
        cur.execute(f"SELECT chunk_id, content_hash FROM {t}")
        existing_emb = dict(cur.fetchall())

    incoming = {c["chunk_id"]: c for c in chunks}
    if existing and len(incoming) < 0.5 * len(existing) and not force:
        raise RuntimeError(
            f"refusing to sync: new set has {len(incoming)} chunks vs {len(existing)} in the index "
            f"(crawl may have failed). Re-run with --force if this is intended.")

    to_upsert = [c for cid, c in incoming.items() if existing.get(cid) != c["content_hash"]]
    to_delete = [cid for cid in existing if cid not in incoming]
    vec_by_id = {c["chunk_id"]: v for c, v in zip(chunks, vectors)}
    to_embed = [cid for cid, c in incoming.items() if existing_emb.get(cid) != c["content_hash"]]

    cols = ", ".join(CHUNK_COLS)
    ph = ", ".join(["%s"] * len(CHUNK_COLS))
    updates = ", ".join(f"{k} = EXCLUDED.{k}" for k in CHUNK_COLS if k != "chunk_id")
    with conn.cursor() as cur:
        if to_delete:
            cur.execute("DELETE FROM chunks WHERE chunk_id = ANY(%s)", (to_delete,))
        if to_upsert:
            cur.executemany(
                f"INSERT INTO chunks ({cols}) VALUES ({ph}) "
                f"ON CONFLICT (chunk_id) DO UPDATE SET {updates}, updated_at = now()",
                [_row(c) for c in to_upsert])
        if to_embed:
            cur.executemany(
                f"INSERT INTO {t} (chunk_id, content_hash, embedding) VALUES (%s, %s, %s) "
                f"ON CONFLICT (chunk_id) DO UPDATE SET content_hash = EXCLUDED.content_hash, "
                f"embedding = EXCLUDED.embedding",
                [(cid, incoming[cid]["content_hash"], vec_by_id[cid]) for cid in to_embed])
        cur.execute("INSERT INTO index_meta (model, dims, chunks) VALUES (%s, %s, %s) "
                    "ON CONFLICT (model) DO UPDATE SET dims = EXCLUDED.dims, chunks = EXCLUDED.chunks, "
                    "updated_at = now()", (model, vectors.shape[1], len(incoming)))
    conn.commit()
    with conn.cursor() as cur:
        cur.execute("ANALYZE chunks")
    conn.commit()
    return {"model": model, "total": len(incoming), "upserted": len(to_upsert),
            "deleted": len(to_delete), "vectors_written": len(to_embed),
            "unchanged": len(incoming) - len(to_upsert), "seconds": round(time.time() - t0, 1)}


def load_inputs(chunks_path: str, vectors_path: str) -> tuple[list[dict], np.ndarray]:
    with open(chunks_path, encoding="utf-8") as f:
        chunks = [json.loads(l) for l in f]
    npz = np.load(vectors_path)
    by_id = dict(zip(npz["chunk_ids"].tolist(), npz["vectors"]))
    missing = [c["chunk_id"] for c in chunks if c["chunk_id"] not in by_id]
    if missing:
        sys.exit(f"{len(missing)} chunks have no vector (e.g. {missing[:3]}). "
                 f"Run `python -m indexer.embed` on the same chunks.jsonl first.")
    return chunks, np.stack([by_id[c["chunk_id"]] for c in chunks])


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", default="cohere-multilingual-v3")
    ap.add_argument("--chunks", default="data/chunks.jsonl")
    ap.add_argument("--vectors", help="default: data/vectors/<model>.npz")
    ap.add_argument("--force", action="store_true", help="allow large deletions")
    args = ap.parse_args()

    chunks, vectors = load_inputs(args.chunks, args.vectors or f"data/vectors/{args.model}.npz")
    try:
        conn = connect()
    except psycopg.OperationalError as e:
        sys.exit(f"cannot connect to {DATABASE_URL}: {e}\n  -> start it with `docker compose up -d db`")
    with conn:
        try:
            print(json.dumps(sync(conn, chunks, args.model, vectors, force=args.force), indent=2))
        except RuntimeError as e:
            sys.exit(str(e))


if __name__ == "__main__":
    main()

"""
AU Bank assistant API.

  uvicorn api.main:app --reload --port 8000
  open http://localhost:8000/docs

Endpoints
  POST /v1/chat          {"message", "session_id"?} -> full JSON answer
  POST /v1/chat/stream   same body -> Server-Sent Events: meta, token..., sources, followups, done
  POST /v1/feedback      {"message_id", "rating": "up"|"down", "comment"?}
  POST /v1/session/reset {"session_id"}
  GET  /health           index status
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time
import uuid
from pathlib import Path
from typing import Literal

from collections import defaultdict, deque

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from api.rag.pipeline import MAX_MESSAGE_CHARS, Pipeline

log = logging.getLogger(__name__)

app = FastAPI(title="AU Bank Assistant API", version="0.1.0",
              description="Answers questions using only AU Bank website content, with citations.")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",")],
    allow_methods=["GET", "POST"], allow_headers=["*"],
)

# the embeddable widget: <script src="/widget/embed.js"> and a demo page at /demo
_WIDGET_DIR = Path(__file__).resolve().parent.parent / "widget"
if _WIDGET_DIR.is_dir():
    app.mount("/widget", StaticFiles(directory=_WIDGET_DIR), name="widget")

    @app.get("/demo", include_in_schema=False)
    def demo():
        return RedirectResponse("/widget/demo.html")

_pipeline: Pipeline | None = None
_lock = threading.Lock()


def get_pipeline() -> Pipeline:
    """Built on first request (tests override this dependency)."""
    global _pipeline
    if _pipeline is None:
        with _lock:
            if _pipeline is None:
                from api.llm import get_llm
                from api.rag.retrieve import Retriever
                _pipeline = Pipeline(Retriever.from_env(pool=True), get_llm("answer"), get_llm("router"))
    return _pipeline


# ---------------------------------------------------------------- rate limit

RATE_LIMIT_PER_MIN = int(os.getenv("RATE_LIMIT_PER_MIN", "30"))
_hits: dict[str, deque] = defaultdict(deque)
_hits_lock = threading.Lock()


def rate_limit(request: Request):
    """Per-client sliding window (in memory: one server; use the load balancer / WAF at scale)."""
    if RATE_LIMIT_PER_MIN <= 0:
        return
    fwd = request.headers.get("x-forwarded-for", "")
    client = (fwd.split(",")[0].strip() if fwd else "") or (request.client.host if request.client else "?")
    now = time.monotonic()
    with _hits_lock:
        q = _hits[client]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= RATE_LIMIT_PER_MIN:
            raise HTTPException(429, "Too many requests. Please wait a moment.",
                                headers={"Retry-After": "30"})
        q.append(now)
        if len(_hits) > 10000:   # keep memory bounded
            for k in [k for k, v in _hits.items() if not v or now - v[-1] > 60]:
                _hits.pop(k, None)


# ---------------------------------------------------------------- schemas

class ChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=MAX_MESSAGE_CHARS)
    session_id: str | None = Field(None, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


class Source(BaseModel):
    id: int
    title: str
    section: str = ""
    url: str
    citation_url: str
    page: int | None = None


class ChatResponse(BaseModel):
    message_id: str
    status: Literal["answered", "not_found", "redirect", "declined", "greeting", "error"]
    intent: str
    language: str
    standalone_question: str
    answer: str
    sources: list[Source]
    followups: list[str]
    timings: dict
    usage: dict


class Feedback(BaseModel):
    message_id: str = Field(..., max_length=32, pattern=r"^[a-f0-9]+$")
    rating: Literal["up", "down"]
    comment: str | None = Field(None, max_length=1000)


class ResetRequest(BaseModel):
    session_id: str = Field(..., max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


# ---------------------------------------------------------------- routes

def _sse(ev: dict) -> str:
    return f"event: {ev['type']}\ndata: {json.dumps(ev, ensure_ascii=False)}\n\n"


@app.post("/v1/chat", response_model=ChatResponse)
def chat(req: ChatRequest, pipeline: Pipeline = Depends(get_pipeline), _: None = Depends(rate_limit)):
    return pipeline.answer(req.message, req.session_id)


@app.post("/v1/chat/stream")
def chat_stream(req: ChatRequest, pipeline: Pipeline = Depends(get_pipeline), _: None = Depends(rate_limit)):
    def events():
        saw_done = False
        try:
            for ev in pipeline.run(req.message, req.session_id):
                if ev.get("type") == "done":
                    saw_done = True
                yield _sse(ev)
        except Exception:
            # Not BaseException: a client disconnect (GeneratorExit) must still close normally.
            log.exception("chat stream failed")
        if not saw_done:
            # Guarantee every stream ends with a complete `done` frame, even after
            # a mid-stream failure or a pipeline branch that forgot to emit one.
            yield _sse({"type": "done", "status": "error", "message_id": uuid.uuid4().hex})

    return StreamingResponse(events(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/v1/feedback")
def feedback(fb: Feedback, pipeline: Pipeline = Depends(get_pipeline)):
    p = Path(pipeline.s.log_dir)
    p.mkdir(parents=True, exist_ok=True)
    with (p / "feedback.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({**fb.model_dump(), "ts": time.strftime("%Y-%m-%dT%H:%M:%S")},
                           ensure_ascii=False) + "\n")
    return {"ok": True}


@app.post("/v1/session/reset")
def reset(req: ResetRequest, pipeline: Pipeline = Depends(get_pipeline)):
    pipeline.memory.clear(req.session_id)
    return {"ok": True}


@app.get("/health")
def health(pipeline: Pipeline = Depends(get_pipeline)):
    try:
        with pipeline.retriever._conn() as conn:
            row = conn.execute("SELECT model, dims, chunks, updated_at FROM index_meta "
                               "WHERE model = %s", (pipeline.retriever.model,)).fetchone()
            conn.commit()
    except Exception as e:
        raise HTTPException(503, f"database unavailable: {type(e).__name__}")
    if not row:
        raise HTTPException(503, "index is empty: run indexer.store")
    return {"status": "ok", "index": {"model": row[0], "dims": row[1], "chunks": row[2],
                                      "updated_at": row[3].isoformat()}}


# ---------------------------------------------------------------- admin API + web pages
from api.admin import router as admin_router  # noqa: E402
app.include_router(admin_router)

_dist = Path(__file__).resolve().parent.parent / "web" / "dist"
_web = Path(__file__).resolve().parent.parent / "web"

if _dist.is_dir():
    app.mount("/", StaticFiles(directory=_dist, html=True), name="frontend")
elif _web.is_dir():
    app.mount("/web", StaticFiles(directory=_web, html=True), name="web")
"""
The answer engine: memory -> route -> search -> confidence check -> generate -> check -> respond.

`Pipeline.run(message, session_id)` yields events, used by both API endpoints:
  {"type": "meta", "message_id", "status", "intent", "language", "standalone_question"}
  {"type": "token", "text"}                      answer text, word by word
  {"type": "sources", "sources": [...]}          only the sources the answer cites, numbered 1..n
  {"type": "followups", "items": [...]}
  {"type": "done", "timings", "usage", "checks"}

status: answered | not_found | redirect | declined | greeting | error

Streaming note: the answer is generated, checked, and only then streamed, so a user never
sees text that later fails the number/citation checks. With a fast model this adds ~1-2 s
before the first word; that's the price of never showing an unverified rate.
"""
from __future__ import annotations

import json
import os
import re
import time
import uuid
from dataclasses import dataclass
from pathlib import Path

from api.llm import LLMResult, Message
from api.rag import checks
from api.rag.memory import SessionMemory
from api.rag import security
from api.rag.prompts import ANSWER_SYSTEM, ANSWER_USER, FIX_NUMBERS, LANGUAGE_NAMES, REPLIES
from api.rag.router import Route, route

MAX_MESSAGE_CHARS = 1000


@dataclass
class Settings:
    top_k: int = 5
    min_score: float = float(os.getenv("MIN_RERANK_SCORE", "0.15"))  # calibrate with eval report
    closest_min_score: float = 0.02      # below this, not even worth linking
    contact_url: str = os.getenv("CONTACT_URL", "https://www.au.bank.in/customer-support")
    log_dir: str = os.getenv("LOG_DIR", "data/logs")
    max_answer_tokens: int = 700


def _reply(kind: str, lang: str, **kw) -> str:
    return REPLIES[kind].get(lang, REPLIES[kind]["en"]).format(**kw)


def _redact(text: str) -> str:
    return re.sub(r"\d(?:[ -]?\d){5,}", "[number]", text)


class Pipeline:
    def __init__(self, retriever, llm, router_llm=None, memory: SessionMemory | None = None,
                 settings: Settings | None = None):
        self.retriever, self.llm = retriever, llm
        self.router_llm = router_llm or llm
        self.memory = memory or SessionMemory()
        self.s = settings or Settings()

    @classmethod
    def from_env(cls):
        from api.llm import get_llm
        from api.rag.retrieve import Retriever
        return cls(Retriever.from_env(), get_llm("answer"), get_llm("router"))

    # ------------------------------------------------------------------ main entry

    def run(self, message: str, session_id: str | None = None):
        message_id = uuid.uuid4().hex[:16]
        session_id = session_id or message_id
        t0 = time.perf_counter()
        timings: dict = {}
        usage = {"input_tokens": 0, "output_tokens": 0, "llm_calls": 0}
        log = {"message_id": message_id, "session_id": session_id, "question": _redact(message)}

        def track(res: LLMResult | None, key: str):
            if res:
                usage["input_tokens"] += res.input_tokens
                usage["output_tokens"] += res.output_tokens
                usage["llm_calls"] += 1
                timings[key] = res.ms

        try:
            message = (message or "").strip()[:MAX_MESSAGE_CHARS]
            history = self.memory.get(session_id)

            # ---- security screen: obvious injection / prompt-extraction -> fixed refusal, no model call
            sec = security.screen_input(message)
            if sec.blocked:
                rt = Route("blocked", sec.language, "", "", "rule")
                log.update(intent="blocked", language=sec.language, blocked_reasons=sec.reasons)
                yield from self._emit(message_id, "declined", rt, _reply("blocked", sec.language),
                                      [], [], timings, usage, t0, log)   # not stored in session memory
                return

            rt, res = route(self.router_llm, message, history)
            track(res, "route_ms")
            log.update(intent=rt.intent, language=rt.language, standalone=rt.standalone_question,
                       route_source=rt.source)

            if rt.intent != "info":
                kind = {"account": "account", "sensitive": "sensitive",
                        "out_of_scope": "out_of_scope", "greeting": "greeting"}[rt.intent]
                status = {"account": "redirect", "sensitive": "redirect",
                          "out_of_scope": "declined", "greeting": "greeting"}[rt.intent]
                text = _reply(kind, rt.language, contact_url=self.s.contact_url)
                sources = ([{"id": 1, "title": "AU Bank customer support", "url": self.s.contact_url,
                             "citation_url": self.s.contact_url, "page": None, "section": ""}]
                           if status == "redirect" else [])
                if rt.intent != "sensitive":      # never keep sensitive messages
                    self.memory.add_turn(session_id, message, text)
                yield from self._emit(message_id, status, rt, text, sources, [], timings, usage, t0, log)
                return

            # ---- search
            t = time.perf_counter()
            hits = self.retriever.search(rt.search_query or rt.standalone_question, k=self.s.top_k)
            timings["search_ms"] = round((time.perf_counter() - t) * 1000)
            top = hits[0].score if hits else 0.0
            log["top_score"] = round(top, 4)

            # ---- indirect injection: drop instruction-like lines from retrieved website text
            removed = 0
            for h in hits:
                h.text, n = security.sanitize_source(h.text)
                removed += n
            log["sanitized_lines"] = removed

            # ---- confidence check: weak retrieval -> no LLM call at all
            if not hits or top < self.s.min_score:
                text, sources = self._not_found(rt.language, hits)
                self.memory.add_turn(session_id, message, text)
                yield from self._emit(message_id, "not_found", rt, text, sources, [], timings, usage, t0, log)
                return

            # ---- generate + check (one retry with feedback)
            texts = [h.text for h in hits]
            msgs = [Message("user", ANSWER_USER.format(
                sources=self._format_sources(hits), question=rt.standalone_question))]
            system = ANSWER_SYSTEM.format(language_name=LANGUAGE_NAMES[rt.language])
            answer, followups, problems = "", [], []
            for attempt in range(2):
                res = self.llm.complete(system, msgs, max_tokens=self.s.max_answer_tokens)
                track(res, f"generate_{attempt + 1}_ms")
                answer, followups = checks.split_followups(res.text)
                answer = checks.normalise_citations(answer)
                if answer.strip().upper().startswith("NO_ANSWER"):
                    break
                guard = security.guard_output(answer, system)   # prompt leak / foreign links: no retry
                if guard:
                    problems = guard
                    log["output_blocked"] = guard
                    break
                problems = checks.check_answer(answer, texts, message + " " + rt.standalone_question)
                if not problems:
                    break
                msgs += [Message("assistant", res.text),
                         Message("user", FIX_NUMBERS.format(problems="; ".join(problems)))]
            log["check_problems"] = problems

            if answer.strip().upper().startswith("NO_ANSWER") or problems:
                status = "not_found"
                text, sources = self._not_found(rt.language, hits)
                followups = []
            else:
                status = "answered"
                ids = [i for i in checks.cited_ids(answer) if 1 <= i <= len(hits)]
                text = checks.renumber(answer, ids)
                sources = [self._source(n, hits[i - 1]) for n, i in enumerate(ids, 1)]
                if checks.mentions_money_or_rate(text):
                    text += "\n\n" + _reply("verify_note", rt.language)

            self.memory.add_turn(session_id, message, text)
            yield from self._emit(message_id, status, rt, text, sources, followups, timings, usage, t0, log)

        except Exception as e:  # never leak a stack trace to the widget
            log["error"] = f"{type(e).__name__}: {e}"
            rt = Route("info", "en", message, message, "error")
            yield from self._emit(message_id, "error", rt, _reply("error", "en"), [], [],
                                  timings, usage, t0, log)

    # ------------------------------------------------------------------ helpers

    @staticmethod
    def _format_sources(hits) -> str:
        out = []
        for i, h in enumerate(hits, 1):
            where = " > ".join(x for x in (h.title, h.section) if x)
            page = f" (PDF page {h.page})" if h.page else ""
            out.append(f"[{i}] {where}{page}\nURL: {h.citation_url}\n{h.text}")
        return "\n\n".join(out)

    @staticmethod
    def _source(n: int, h) -> dict:
        return {"id": n, "title": h.title, "section": h.section, "url": h.url,
                "citation_url": h.citation_url, "page": h.page}

    def _not_found(self, lang: str, hits) -> tuple[str, list[dict]]:
        close, seen = [], set()
        for h in hits:
            if h.score >= self.s.closest_min_score and h.url not in seen:
                seen.add(h.url)
                close.append(h)
            if len(close) == 3:
                break
        text = _reply("not_found", lang)
        if close:
            text += " " + _reply("closest", lang)
        return text, [self._source(n, h) for n, h in enumerate(close, 1)]

    def _emit(self, message_id, status, rt: Route, text, sources, followups, timings, usage, t0, log):
        yield {"type": "meta", "message_id": message_id, "status": status, "intent": rt.intent,
               "language": rt.language, "standalone_question": rt.standalone_question}
        for word in re.findall(r"\S+\s*", text):
            yield {"type": "token", "text": word}
        yield {"type": "sources", "sources": sources}
        yield {"type": "followups", "items": followups}
        timings["total_ms"] = round((time.perf_counter() - t0) * 1000)
        yield {"type": "done", "timings": timings, "usage": usage}
        self._log({**log, "status": status, "sources": [s["citation_url"] for s in sources],
                   "timings": timings, "usage": usage})

    def _log(self, row: dict):
        try:
            p = Path(self.s.log_dir)
            p.mkdir(parents=True, exist_ok=True)
            row["ts"] = time.strftime("%Y-%m-%dT%H:%M:%S")
            with (p / "chat.jsonl").open("a", encoding="utf-8") as f:
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
        except OSError:
            pass   # logging must never break answering

    # ------------------------------------------------------------------ non-streaming

    def answer(self, message: str, session_id: str | None = None) -> dict:
        out = {"answer": "", "sources": [], "followups": []}
        for ev in self.run(message, session_id):
            t = ev["type"]
            if t == "meta":
                out.update({k: v for k, v in ev.items() if k != "type"})
            elif t == "token":
                out["answer"] += ev["text"]
            elif t == "sources":
                out["sources"] = ev["sources"]
            elif t == "followups":
                out["followups"] = ev["items"]
            elif t == "done":
                out.update(timings=ev["timings"], usage=ev["usage"])
        out["answer"] = out["answer"].strip()
        return out

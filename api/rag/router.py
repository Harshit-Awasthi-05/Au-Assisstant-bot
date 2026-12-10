"""Rewrite follow-ups into standalone questions and decide what to do with the message.
One cheap LLM call does both, plus a few rules that need no LLM at all."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass

from api.llm import Message
from api.rag.prompts import ROUTER_SYSTEM

INTENTS = {"info", "account", "out_of_scope", "greeting"}
DEVANAGARI = re.compile(r"[ऀ-ॿ]")

GREETING = re.compile(
    r"^\s*(hi+|hello+|hey+|namaste|namaskar|नमस्ते|नमस्कार|good (morning|afternoon|evening)|"
    r"thanks?|thank you|thx|dhanyavad|धन्यवाद|ok(ay)?|bye)[\s!.?]*$", re.I)
# never send these to any model or store them: OTP/PIN/CVV mentions with digits, or card/account numbers
SENSITIVE = re.compile(
    r"\b(otp|pin|cvv|mpin|password|passcode)\b\D{0,20}\d{3,}|\b\d(?:[ -]?\d){11,18}\b", re.I)


@dataclass
class Route:
    intent: str
    language: str
    standalone_question: str
    search_query: str
    source: str = "llm"      # llm | rule | fallback


def guess_language(text: str) -> str:
    return "hi" if DEVANAGARI.search(text) else "en"


def rule_route(message: str) -> Route | None:
    lang = guess_language(message)
    if SENSITIVE.search(message):
        return Route("sensitive", lang, message, "", "rule")
    if GREETING.match(message):
        return Route("greeting", lang, message, "", "rule")
    return None


def _parse_json(text: str) -> dict | None:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(0))
    except json.JSONDecodeError:
        return None


def route(llm, message: str, history: list[Message]) -> tuple[Route, object | None]:
    """Returns (route, llm_result or None)."""
    r = rule_route(message)
    if r:
        return r, None

    convo = "\n".join(f"{m.role.upper()}: {m.text}" for m in history) or "(no previous messages)"
    prompt = f"CONVERSATION SO FAR:\n{convo}\n\nNEW MESSAGE:\n{message}"
    try:
        res = llm.complete(ROUTER_SYSTEM, [Message("user", prompt)], max_tokens=300)
    except Exception:
        # routing is an optimisation; if it fails, still try to answer the raw question
        return Route("info", guess_language(message), message, message, "fallback"), None

    data = _parse_json(res.text) or {}
    intent = data.get("intent") if data.get("intent") in INTENTS else "info"
    lang = data.get("language") if data.get("language") in ("en", "hi", "hinglish") else guess_language(message)
    if DEVANAGARI.search(message):
        lang = "hi"
    standalone = (data.get("standalone_question") or message).strip()
    query = (data.get("search_query") or standalone).strip()
    return Route(intent, lang, standalone, query, "llm" if data else "fallback"), res

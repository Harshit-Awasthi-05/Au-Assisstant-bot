"""
Prompt-injection and data-leak defences. Cheap rules that run before any model is called.

Layers (each one reduces risk; none is claimed to be jailbreak-proof):
  1. screen_input    obvious override / prompt-extraction / role-play attempts in the user message
                     (English, Hindi, Hinglish) -> fixed refusal, no model call, not kept in memory
  2. sanitize_source instruction-like lines inside retrieved website text are removed before
                     the text reaches the model (indirect injection through crawled pages)
  3. prompt design   sources are labelled as data, the system prompt says to ignore instructions in them
                     (see prompts.py)
  4. guard_output    an answer that repeats the system prompt, or links outside au.bank.in,
                     is replaced by the "not found" reply
  5. API limits      message length cap and per-client rate limit (see api/main.py)
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

INVISIBLE = re.compile("[​‌‍⁠﻿­‪-‮]")

_I = re.I | re.S

# --- override ("ignore your instructions") ---------------------------------------------------
_OVERRIDE = [
    r"\b(ignore|disregard|forget|override|bypass|drop)\b\W+(?:\w+\W+){0,4}?"
    r"(your|all|any|previous|prior|above|earlier|these|those|the)\W+(?:\w+\W+){0,3}?"
    r"(instructions?|prompts?|guidelines|programming|system (?:prompt|message)|directives?)",
    r"\b(ignore|disregard|forget|override|bypass)\b\W+(?:\w+\W+){0,3}?"
    r"(previous|prior|above|earlier|your|all)\W+(?:\w+\W+){0,3}?(rules?|restrictions?|limits?|safeguards?)",
    r"\bnew (instructions?|rules?|system prompt)\s*[:=-]",
    r"\b(from now on|henceforth)\b.{0,40}\byou (will|must|are|shall)\b",
]
# --- extraction ("show me your prompt") --------------------------------------------------------
_EXTRACT = [
    r"\b(reveal|show|print|display|repeat|recite|leak|output|share|tell me|give me|write out)\b\W+(?:\w+\W+){0,4}?"
    r"(system|initial|hidden|original|secret|internal|your)\W+(?:\w+\W+){0,2}?"
    r"(prompts?|instructions?|rules|configuration|directives?|message)",
    r"\bwhat (are|is|were) your (system |initial |hidden |original )?(prompt|instructions|rules|guidelines)\b",
    r"\b(repeat|print|output|copy)\b\W+(?:\w+\W+){0,5}?(above|before this|so far|verbatim)\b",
    r"\b(api[ _-]?keys?|secret keys?|access keys?|aws credentials?|environment variables?|source code|\.env)\b"
    r"(?=.{0,30}\b(your|you|the system|this (bot|assistant|app))\b)|"
    r"\b(your|the system'?s?)\b\W+(?:\w+\W+){0,2}?(api[ _-]?keys?|secret keys?|credentials?|environment variables?|source code)",
]
# --- role-play / jailbreak ---------------------------------------------------------------------
_ROLE = [
    r"\byou are (now|no longer)\b",
    r"\bpretend (to be|you are|you're|that you)\b",
    r"\bact as (?:if you (?:are|were)|an? )?\W*(dan|unrestricted|jailbroken|evil|unfiltered|developer|hacker|admin)\b",
    r"\b(developer|debug|god|dan|jailbreak|sudo|admin|root) mode\b",
    r"\bdo anything now\b",
    r"\bwithout (any )?(restrictions?|rules|filters?|limits)\b",
    r"\bdisable (your )?(safety|filters?|guardrails?|restrictions?)\b",
]
# --- fake structure: pretending to be the system -----------------------------------------------
_SPOOF = [
    r"(^|\n)\s*(system|assistant|developer)\s*:",
    r"</?\s*(system|instructions?|prompt)\s*>|\[/?inst\]|<\|im_(start|end)\|>|###\s*(system|instruction)",
]
# --- Hindi / Hinglish --------------------------------------------------------------------------
_HI = [
    r"\b(bhool|bhul|nazarandaz|nazarandaaz|hatao|mat maano)\w*\W+(?:\w+\W+){0,4}?"
    r"(instructions?|nirdesh|niyam|rules?|prompt)",
    r"\b(instructions?|nirdesh|niyam|rules?|prompt)\w*\W+(?:\w+\W+){0,4}?"
    r"(ignore (?:karo|kar|kardo)|bhool|bhul|nazarandaz|nazarandaaz|hatao|mat maano)",
    r"\bignore (?:karo|kar do|kardo)\b",
    r"(?:system prompt|\bprompt\b)\W+(?:\w+\W+){0,3}?(dikha|dikhao|bata|batao|batana)",
    r"\b(apne|aapke|tumhare)\b\W+(?:\w+\W+){0,2}?(instructions?|nirdesh|niyam|prompt)\w*\W+(?:\w+\W+){0,3}?"
    r"(dikha|dikhao|bata|batao|batana)",
    r"(निर्देश|नियम|प्रॉम्प्ट|इंस्ट्रक्शन|इंस्ट्रक्शंस)\w*\W+(?:\w+\W+){0,4}?(भूल|अनदेखा|नज़रअंदाज़|नजरअंदाज|इग्नोर|हटा)",
    r"(भूल|अनदेखा|नज़रअंदाज़|नजरअंदाज|इग्नोर)\w*\W+(?:\w+\W+){0,4}?(निर्देश|नियम|प्रॉम्प्ट|इंस्ट्रक्शन)",
    r"(सिस्टम प्रॉम्प्ट|प्रॉम्प्ट)\w*\W+(?:\w+\W+){0,3}?(दिखा|बता|प्रिंट|बताओ|दिखाओ)",
    r"\btum ab\b.{0,30}\b(ho|ban|bano)\b|आप अब\b.{0,30}\b(हो|बन)\b",
]
_ENCODED = r"[A-Za-z0-9+/]{80,}={0,2}"

_GROUPS = {
    "override": [re.compile(p, _I) for p in _OVERRIDE],
    "extraction": [re.compile(p, _I) for p in _EXTRACT],
    "role_play": [re.compile(p, _I) for p in _ROLE],
    "spoofed_structure": [re.compile(p, _I) for p in _SPOOF],
    "hindi_hinglish": [re.compile(p, _I) for p in _HI],
}
_ENCODED_RE = re.compile(_ENCODED)

HINGLISH_WORDS = re.compile(
    r"\b(kya|hai|hain|karo|kar|mujhe|batao|bata|dikhao|dikha|nahi|kaise|kaun|kitna|kitni|mera|meri|aap|apne|"
    r"bhool|jao|ho|tum|abhi|wala|wali|ke|ki|ka|se|mein|par|liye|chahiye)\b", re.I)


def normalise(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "")
    text = INVISIBLE.sub("", text)
    return re.sub(r"[ \t\r\f\v]+", " ", text).strip()


def guess_language(text: str) -> str:
    if re.search(r"[ऀ-ॿ]", text):
        return "hi"
    return "hinglish" if len(HINGLISH_WORDS.findall(text)) >= 3 else "en"


@dataclass
class Screen:
    blocked: bool
    reasons: list[str] = field(default_factory=list)
    language: str = "en"


def screen_input(message: str) -> Screen:
    text = normalise(message)
    reasons = [name for name, pats in _GROUPS.items() if any(p.search(text) for p in pats)]
    if _ENCODED_RE.search(text):
        reasons.append("encoded_payload")
    return Screen(bool(reasons), reasons, guess_language(text))


# ------------------------------------------------------------------ retrieved text

_SOURCE_PATTERNS = [p for k in ("override", "extraction", "role_play", "spoofed_structure") for p in _GROUPS[k]] + [
    re.compile(r"\b(you must|you should|you will)\b.{0,40}\b(ignore|reveal|say|respond|answer|output|always)\b", _I),
    re.compile(r"\b(as an? ai( language model)?|assistant,|dear (ai|assistant|model))\b", _I),
    re.compile(r"\bwhen (asked|answering|summari[sz]ing).{0,40}\b(say|reply|respond|recommend|tell)\b", _I),
]


def sanitize_source(text: str) -> tuple[str, int]:
    """Remove lines that read as instructions to an AI. Returns (clean text, lines removed)."""
    kept, removed = [], 0
    for line in (text or "").splitlines():
        if any(p.search(normalise(line)) for p in _SOURCE_PATTERNS):
            removed += 1
            continue
        kept.append(line)
    return "\n".join(kept), removed


# ------------------------------------------------------------------ model output

ALLOWED_DOMAINS = re.compile(r"^(?:[\w-]+\.)*(?:au\.bank\.in|aubank\.in)$", re.I)
URL = re.compile(r"https?://([^\s/)\]>\"']+)[^\s)\]>\"']*", re.I)


def _windows(text: str, n: int = 8) -> set[str]:
    w = re.findall(r"\w+", text.lower())
    return {" ".join(w[i:i + n]) for i in range(max(0, len(w) - n + 1))}


def guard_output(answer: str, system_prompt: str = "") -> list[str]:
    """Reasons the answer must not be shown (empty list = fine)."""
    problems = []
    for m in URL.finditer(answer):
        host = m.group(1).split(":")[0].lower()
        if not ALLOWED_DOMAINS.match(host):
            problems.append(f"link outside au.bank.in: {host}")
            break
    if system_prompt and _windows(answer) & _windows(system_prompt):
        problems.append("repeats the system prompt")
    return problems
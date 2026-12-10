"""Checks run on every generated answer before the user sees it."""
from __future__ import annotations

import re

CITE = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")
DEVANAGARI_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")
NUMBER = re.compile(
    r"(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(%|percent|lakh|crore)?", re.I)
MONEY_OR_RATE = re.compile(r"(₹|\brs\.?\s*\d|\binr\b|\d\s*%|\bpercent\b|\bp\.a\.)", re.I)
FOLLOWUP_SPLIT = re.compile(r"^\s*-{2,}\s*FOLLOWUPS\s*-{2,}\s*$", re.M | re.I)


def split_followups(text: str) -> tuple[str, list[str]]:
    parts = FOLLOWUP_SPLIT.split(text, maxsplit=1)
    answer = parts[0].strip()
    followups = []
    if len(parts) > 1:
        for line in parts[1].splitlines():
            q = re.sub(r"^\s*(?:[-*•]|\d+[.)])\s*", "", line).strip()
            if q and len(q) <= 150:
                followups.append(q)
    return answer, followups[:3]


def normalise_citations(text: str) -> str:
    """[1, 2] -> [1][2]"""
    return CITE.sub(lambda m: "".join(f"[{n.strip()}]" for n in m.group(1).split(",")), text)


def cited_ids(text: str) -> list[int]:
    seen: list[int] = []
    for m in CITE.finditer(text):
        for n in m.group(1).split(","):
            i = int(n)
            if i not in seen:
                seen.append(i)
    return seen


def _norm_number(raw: str) -> str:
    v = raw.replace(",", "")
    try:
        f = float(v)
    except ValueError:
        return v
    return str(int(f)) if f == int(f) else repr(f).rstrip("0").rstrip(".")


def numbers_in(text: str) -> set[str]:
    text = CITE.sub(" ", text.translate(DEVANAGARI_DIGITS))
    out = set()
    for m in NUMBER.finditer(text):
        raw, unit = m.group(1), m.group(2)
        n = _norm_number(raw)
        whole = m.group(0).strip()
        is_money = bool(re.match(r"(₹|rs|inr)", whole, re.I))
        # small bare integers are mostly counts and list numbers ("3 documents", "step 2")
        if not unit and not is_money and "." not in raw and len(n) == 1:
            continue
        out.add(n)
    return out


def check_answer(answer: str, sources: list[str], question: str) -> list[str]:
    """Returns a list of problems; empty means the answer passed."""
    problems = []
    ids = cited_ids(answer)
    bad = [i for i in ids if i < 1 or i > len(sources)]
    if bad:
        problems.append(f"citations to sources that don't exist: {bad}")

    nums = numbers_in(answer) - numbers_in(question)
    if nums:
        valid = [i for i in ids if 1 <= i <= len(sources)]
        if not valid:
            problems.append(f"numbers without any citation: {sorted(nums)}")
        else:
            allowed = set().union(*(numbers_in(sources[i - 1]) for i in valid))
            missing = sorted(nums - allowed)
            if missing:
                problems.append(f"numbers not found in the cited sources: {missing}")
    elif not ids and len(answer.split()) > 12:
        problems.append("answer has no citations")
    return problems


def renumber(answer: str, ids_in_order: list[int]) -> str:
    """Make citations 1..n in order of first use: [3]...[1] -> [1]...[2]"""
    mapping = {old: new for new, old in enumerate(ids_in_order, 1)}
    return CITE.sub(lambda m: "".join(f"[{mapping.get(int(n), n)}]" for n in m.group(1).split(",")), answer)


def mentions_money_or_rate(text: str) -> bool:
    return bool(MONEY_OR_RATE.search(text))

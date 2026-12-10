"""
Retrieval test: is the right page in the top results? (No LLM involved.)

  python -m eval.retrieval_eval                       # all 4 modes, writes eval/results/retrieval_<time>.md
  python -m eval.retrieval_eval --modes hybrid_rerank
  python -m eval.retrieval_eval --label               # show top 5 for questions without an expected URL

eval/questions.jsonl, one JSON per line:
  {"id": "q01", "question": "...", "lang": "en|hi|hinglish", "category": "fd",
   "expected_urls": ["https://www.au.bank.in/..."]}      # any of these counts as correct
  expected_urls ["NONE"] = the site can't answer it (used to pick the "I don't know" threshold)
  expected_urls []       = not labelled yet (use --label)

URLs are compared without #page=N, so any page of the right PDF counts.
"""
from __future__ import annotations

import argparse
import json
import statistics
from datetime import datetime
from pathlib import Path

from api.rag.retrieve import Retriever

MODES = ["keyword", "vector", "hybrid", "hybrid_rerank"]


def base(url: str) -> str:
    return url.split("#")[0].rstrip("/")


def rank_of(hits, expected: list[str]) -> int | None:
    exp = {base(u) for u in expected}
    for i, h in enumerate(hits, 1):
        if base(h.url) in exp:
            return i
    return None


def load(path: str) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip() and not l.startswith("//")]


def evaluate(retriever: Retriever, questions: list[dict], mode: str, k: int = 10) -> dict:
    rows = []
    for q in questions:
        tm: dict = {}
        hits = retriever.search(q["question"], k=k, mode=mode, timings=tm)
        rows.append({**q, "rank": rank_of(hits, q["expected_urls"]),
                     "top_score": hits[0].score if hits else 0.0,
                     "got": [base(h.url) for h in hits[:3]], "ms": tm["total_ms"]})
    return {"mode": mode, "rows": rows}


def summarise(rows: list[dict]) -> dict:
    n = len(rows) or 1
    ranks = [r["rank"] for r in rows]
    ms = sorted(r["ms"] for r in rows) or [0]
    return {
        "n": len(rows),
        "hit@1": sum(1 for x in ranks if x == 1) / n,
        "hit@5": sum(1 for x in ranks if x and x <= 5) / n,
        "mrr@10": sum(1 / x for x in ranks if x) / n,
        "p50_ms": ms[len(ms) // 2], "p95_ms": ms[min(len(ms) - 1, int(len(ms) * 0.95))],
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--questions", default="eval/questions.jsonl")
    ap.add_argument("--modes", nargs="+", default=MODES, choices=MODES)
    ap.add_argument("--label", action="store_true", help="print top 5 for unlabelled questions")
    args = ap.parse_args()

    questions = load(args.questions)
    retriever = Retriever.from_env()

    if args.label:
        for q in (q for q in questions if not q.get("expected_urls")):
            print(f"\n{q['id']}: {q['question']}")
            for i, h in enumerate(retriever.search(q["question"], k=5), 1):
                print(f"  {i}. [{h.score:.2f}] {h.citation_url}\n      {h.title} > {h.section}: "
                      f"{h.text[:120]!r}")
        print("\nCopy the correct URL(s) into expected_urls, then run without --label.")
        return

    labelled = [q for q in questions if q.get("expected_urls") and q["expected_urls"] != ["NONE"]]
    unanswerable = [q for q in questions if q.get("expected_urls") == ["NONE"]]
    skipped = len(questions) - len(labelled) - len(unanswerable)
    print(f"{len(labelled)} labelled, {len(unanswerable)} unanswerable, {skipped} unlabelled (skipped)")

    results = {m: evaluate(retriever, labelled, m) for m in args.modes}
    lines = [f"# Retrieval eval — {datetime.now():%Y-%m-%d %H:%M}",
             f"Model: `{retriever.model}`, questions: {len(labelled)}\n",
             "| Mode | Hit@1 | Hit@5 | MRR@10 | p50 ms | p95 ms |", "|---|---|---|---|---|---|"]
    for m, res in results.items():
        s = summarise(res["rows"])
        lines.append(f"| {m} | {s['hit@1']:.0%} | {s['hit@5']:.0%} | {s['mrr@10']:.2f} | "
                     f"{s['p50_ms']:.0f} | {s['p95_ms']:.0f} |")

    best = args.modes[-1]
    rows = results[best]["rows"]
    lines += ["", f"## By language ({best})", "| Lang | n | Hit@5 |", "|---|---|---|"]
    for lang in sorted({r.get("lang", "?") for r in rows}):
        part = [r for r in rows if r.get("lang", "?") == lang]
        lines.append(f"| {lang} | {len(part)} | {summarise(part)['hit@5']:.0%} |")
    lines += ["", f"## By category ({best})", "| Category | n | Hit@5 |", "|---|---|---|"]
    for cat in sorted({r.get("category", "?") for r in rows}):
        part = [r for r in rows if r.get("category", "?") == cat]
        lines.append(f"| {cat} | {len(part)} | {summarise(part)['hit@5']:.0%} |")

    misses = [r for r in rows if not r["rank"] or r["rank"] > 5]
    lines += ["", f"## Misses ({best}): {len(misses)}"]
    for r in misses:
        lines.append(f"- **{r['id']}** {r['question']}\n  - expected: {r['expected_urls']}\n"
                     f"  - got: {r['got']}")

    if unanswerable and best == "hybrid_rerank":
        un = evaluate(retriever, unanswerable, best)["rows"]
        ans_scores = [r["top_score"] for r in rows if r["rank"] == 1]
        un_scores = [r["top_score"] for r in un]
        lines += ["", "## Top rerank score: answerable vs unanswerable",
                  f"- answerable (correct at #1): median {statistics.median(ans_scores or [0]):.2f}, "
                  f"min {min(ans_scores or [0]):.2f}",
                  f"- unanswerable: median {statistics.median(un_scores):.2f}, max {max(un_scores):.2f}",
                  "- pick the \"I couldn't find this\" threshold between the two"]

    report = "\n".join(lines)
    out = Path("eval/results") / f"retrieval_{datetime.now():%Y%m%d_%H%M}.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(report, encoding="utf-8")
    print(report)
    print(f"\n-> {out}")


if __name__ == "__main__":
    main()

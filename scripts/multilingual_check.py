"""
Dec 8 check: does the live API understand and answer in English, Hindi and Hinglish?

  uvicorn api.main:app --port 8000          # in one terminal (EMBED_MODEL, RERANKER, LLM_PROVIDER set)
  python scripts/multilingual_check.py      # in another   (--url http://localhost:8000 to change)

Prints one line per question and a summary. Exit code 1 if any hard check fails.
Hard checks: status is answered, language detected correctly, reply script matches
(Devanagari for hi, Roman for en/hinglish), at least one source.
"""
import argparse
import re
import sys
import time
import uuid

import httpx

DEVANAGARI = re.compile(r"[ऀ-ॿ]")

# (question, expected language). Edit freely; keep to topics that are on the AU website.
CASES = [
    ("What is the interest rate on fixed deposits for senior citizens?", "en"),
    ("What documents are needed to open a savings account?", "en"),
    ("How can I apply for a home loan?", "en"),
    ("वरिष्ठ नागरिकों के लिए एफडी की ब्याज दर क्या है?", "hi"),
    ("बचत खाता खोलने के लिए कौन से दस्तावेज़ चाहिए?", "hi"),
    ("होम लोन के लिए आवेदन कैसे करें?", "hi"),
    ("senior citizen ke liye FD ka interest rate kya hai?", "hinglish"),
    ("savings account kholne ke liye kaun se documents chahiye?", "hinglish"),
    ("home loan ke liye apply kaise karu?", "hinglish"),
    ("credit card ka bill kaise pay karte hain", "hinglish"),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:8000")
    ap.add_argument("--pause", type=float, default=2.0, help="seconds between calls (free-tier friendly)")
    args = ap.parse_args()

    fails = 0
    with httpx.Client(timeout=90) as c:
        for q, want in CASES:
            r = c.post(f"{args.url}/v1/chat", json={"message": q, "session_id": uuid.uuid4().hex})
            if r.status_code != 200:
                print(f"FAIL  HTTP {r.status_code}  {q}")
                fails += 1
                continue
            d = r.json()
            ans = d["answer"]
            has_dev = bool(DEVANAGARI.search(ans))
            problems = []
            if d["status"] != "answered":
                problems.append(f"status={d['status']}")
            if d["language"] != want:
                problems.append(f"language={d['language']} (want {want})")
            if want == "hi" and not has_dev:
                problems.append("reply not in Devanagari")
            if want != "hi" and has_dev:
                problems.append("reply has Devanagari")
            if d["status"] == "answered" and not d["sources"]:
                problems.append("no sources")
            fails += bool(problems)
            print(f"{'FAIL' if problems else 'ok  '}  [{want}] {q}")
            print(f"      rewritten: {d['standalone_question']}")
            print(f"      answer:    {ans[:160].replace(chr(10), ' ')}")
            print(f"      sources:   {[s['url'] for s in d['sources'][:2]]}  ms={d['timings']}")
            for p in problems:
                print(f"      !! {p}")
            time.sleep(args.pause)
    print(f"\n{len(CASES) - fails}/{len(CASES)} passed")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
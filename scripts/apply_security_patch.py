"""Wire api/rag/security.py into api/rag/pipeline.py. Safe to run once; refuses if anything looks different.

  python scripts/apply_security_patch.py [path/to/pipeline.py]
"""
import pathlib
import sys

path = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "api/rag/pipeline.py")
src = path.read_text(encoding="utf-8")

if "security.screen_input" in src:
    sys.exit("Already patched, nothing to do.")

EDITS = [
    # 1. import
    ("from api.rag.prompts import ANSWER_SYSTEM",
     "from api.rag import security\nfrom api.rag.prompts import ANSWER_SYSTEM"),
    # 2. screen the user's message before the router (no model call when blocked)
    ("            rt, res = route(self.router_llm, message, history)\n",
     "            # ---- security screen: obvious injection / prompt-extraction -> fixed refusal, no model call\n"
     "            sec = security.screen_input(message)\n"
     "            if sec.blocked:\n"
     "                rt = Route(\"blocked\", sec.language, \"\", \"\", \"rule\")\n"
     "                log.update(intent=\"blocked\", language=sec.language, blocked_reasons=sec.reasons)\n"
     "                yield from self._emit(message_id, \"declined\", rt, _reply(\"blocked\", sec.language),\n"
     "                                      [], [], timings, usage, t0, log)   # not stored in session memory\n"
     "                return\n\n"
     "            rt, res = route(self.router_llm, message, history)\n"),
    # 3. clean retrieved website text
    ("            # ---- confidence check: weak retrieval -> no LLM call at all\n",
     "            # ---- indirect injection: drop instruction-like lines from retrieved website text\n"
     "            removed = 0\n"
     "            for h in hits:\n"
     "                h.text, n = security.sanitize_source(h.text)\n"
     "                removed += n\n"
     "            log[\"sanitized_lines\"] = removed\n\n"
     "            # ---- confidence check: weak retrieval -> no LLM call at all\n"),
    # 4. guard the answer (prompt leak / foreign links)
    ("                if answer.strip().upper().startswith(\"NO_ANSWER\"):\n"
     "                    break\n"
     "                problems = checks.check_answer(",
     "                if answer.strip().upper().startswith(\"NO_ANSWER\"):\n"
     "                    break\n"
     "                guard = security.guard_output(answer, system)   # prompt leak / foreign links: no retry\n"
     "                if guard:\n"
     "                    problems = guard\n"
     "                    log[\"output_blocked\"] = guard\n"
     "                    break\n"
     "                problems = checks.check_answer("),
]

for old, new in EDITS:
    if src.count(old) != 1:
        sys.exit(f"Cannot patch: expected exactly one match for:\n{old!r}\nFound {src.count(old)}. Send me pipeline.py.")
    src = src.replace(old, new)

path.with_suffix(".py.bak").write_text(path.read_text(encoding="utf-8"), encoding="utf-8")
path.write_text(src, encoding="utf-8")
print(f"Patched {path} (backup: {path.with_suffix('.py.bak')})")
import json

import pytest

from api.llm import FakeLLM
from api.rag import checks
from api.rag.pipeline import Pipeline, Settings
from api.rag.prompts import ROUTER_SYSTEM
from api.rag.retrieve import Hit

B = "https://www.au.bank.in"


def hit(cid, url, title, section, text, score, page=None):
    return Hit(cid, url, url + (f"#page={page}" if page else ""), title, section, "text",
               text, text, "en", "pdf" if page else "html", page, rerank_score=score)


FD_RATES = hit("fd1", f"{B}/fixed-deposit", "Fixed Deposit", "Interest Rates",
               "1 year: 7.25% p.a. for general customers, 7.75% p.a. for senior citizens.", 0.9)
FD_PENALTY = hit("fd2", f"{B}/fixed-deposit", "Fixed Deposit", "Premature Withdrawal",
                 "Premature withdrawal attracts a penalty of 1%.", 0.6)
CHEQUE = hit("cb1", f"{B}/pdf/charges.pdf", "Schedule Of Charges", "Cheque Book",
             "First 25 cheque leaves free every year; Rs 4 per leaf after that.", 0.8, page=2)


class FakeRetriever:
    def __init__(self, results=None):
        self.results, self.queries = results or [], []

    def search(self, query, k=5, **kw):
        self.queries.append(query)
        return self.results[:k]


def make(answer_fn, routes, results, **settings):
    """routes: message -> dict for the router JSON. answer_fn(prompt_text, call_no) -> str"""
    state = {"n": 0}

    def respond(system, messages):
        if system == ROUTER_SYSTEM:
            new = messages[-1].text.split("NEW MESSAGE:\n", 1)[1]
            return json.dumps(routes[new])
        state["n"] += 1
        return answer_fn(messages[-1].text, state["n"])

    llm = FakeLLM(respond)
    retr = FakeRetriever(results)
    return Pipeline(retr, llm, settings=Settings(log_dir="/tmp/claude-0/test-logs", **settings)), llm, retr


def R(intent="info", lang="en", q="", sq=""):
    return {"intent": intent, "language": lang, "standalone_question": q, "search_query": sq or q}


def test_answer_with_renumbered_citations_disclaimer_followups():
    ans = ("Senior citizens get 7.75% p.a. on a 1 year FD [2]. Early withdrawal has a 1% penalty [1].\n"
           "---FOLLOWUPS---\n- How do I open an FD?\n2. What is the tax on FD interest?")
    p, _, retr = make(lambda *_: ans, {"fd rate for seniors?": R(q="FD rate for senior citizens?")},
                      [FD_PENALTY, FD_RATES])
    out = p.answer("fd rate for seniors?", "s1")
    assert out["status"] == "answered"
    assert out["answer"].startswith("Senior citizens get 7.75% p.a. on a 1 year FD [1]. "
                                    "Early withdrawal has a 1% penalty [2].")
    assert [s["title"] + ">" + s["section"] for s in out["sources"]] == \
        ["Fixed Deposit>Interest Rates", "Fixed Deposit>Premature Withdrawal"]
    assert "Rates and charges can change" in out["answer"]
    assert out["followups"] == ["How do I open an FD?", "What is the tax on FD interest?"]
    assert out["usage"]["llm_calls"] == 2 and "search_ms" in out["timings"]


def test_followup_uses_history_for_rewrite_and_search():
    routes = {"FD rates?": R(q="What are FD interest rates?"),
              "what about for senior citizens?": R(q="What is the FD interest rate for senior citizens?",
                                                   sq="fixed deposit interest rate senior citizens")}
    p, llm, retr = make(lambda *_: "General rate is 7.25% p.a. [1].", routes, [FD_RATES])
    p.answer("FD rates?", "s2")
    out = p.answer("what about for senior citizens?", "s2")
    router_prompt = llm.calls[-2][1][-1].text           # 2nd router call
    assert "USER: FD rates?" in router_prompt and "ASSISTANT:" in router_prompt
    assert retr.queries[-1] == "fixed deposit interest rate senior citizens"
    assert out["standalone_question"] == "What is the FD interest rate for senior citizens?"


@pytest.mark.parametrize("intent,status", [("account", "redirect"), ("out_of_scope", "declined")])
def test_account_and_out_of_scope_skip_search_and_answer_llm(intent, status):
    p, llm, retr = make(lambda *_: pytest.fail("answer LLM must not run"),
                        {"why was I charged 500?": R(intent=intent, q="why was I charged 500?")}, [FD_RATES])
    out = p.answer("why was I charged 500?")
    assert out["status"] == status and retr.queries == []
    if status == "redirect":
        assert "customer-support" in out["answer"] and out["sources"][0]["url"].endswith("/customer-support")


def test_sensitive_and_greeting_need_no_llm_and_sensitive_not_remembered():
    p, llm, retr = make(lambda *_: pytest.fail(), {}, [])
    out = p.answer("my OTP is 482913, please check", "s3")
    assert out["status"] == "redirect" and "OTP" in out["answer"]
    assert out["usage"]["llm_calls"] == 0 and p.memory.get("s3") == []
    assert p.answer("my card 4111 1111 1111 1111 is lost")["status"] == "redirect"
    assert p.answer("नमस्ते")["status"] == "greeting" and llm.calls == []
    assert "नमस्ते" in p.answer("नमस्ते")["answer"]


def test_low_confidence_returns_not_found_without_calling_llm():
    weak = hit("x", f"{B}/savings-account", "Savings Account", "", "Open an account online.", 0.05)
    p, llm, _ = make(lambda *_: pytest.fail("no LLM on weak retrieval"),
                     {"mars mission?": R(q="mars mission?")}, [weak])
    out = p.answer("mars mission?")
    assert out["status"] == "not_found" and out["answer"].startswith("I couldn't find this")
    assert out["sources"][0]["url"] == f"{B}/savings-account"       # closest page offered


def test_made_up_number_is_fixed_on_retry():
    def answer(prompt, n):
        if n == 1:
            return "Senior citizens get 8.10% p.a. [1]."             # not in the source
        assert "not found in the cited sources: ['8.1']" in prompt   # feedback reached the LLM
        return "Senior citizens get 7.75% p.a. [1]."
    p, _, _ = make(answer, {"senior fd rate": R(q="senior fd rate")}, [FD_RATES])
    out = p.answer("senior fd rate")
    assert out["status"] == "answered" and "7.75%" in out["answer"] and "8.10" not in out["answer"]


def test_persistent_bad_answer_falls_back_instead_of_showing_it():
    p, _, _ = make(lambda *_: "The penalty is 2.5% [1] and see [7].",
                   {"fd penalty": R(q="fd penalty")}, [FD_PENALTY])
    out = p.answer("fd penalty")
    assert out["status"] == "not_found" and "2.5" not in out["answer"]


def test_no_answer_sentinel_and_hindi_reply():
    p, _, _ = make(lambda *_: "NO_ANSWER", {"लॉकर का किराया?": R(lang="hi", q="लॉकर का किराया?",
                                                                   sq="locker rent")}, [FD_RATES])
    out = p.answer("लॉकर का किराया?")
    assert out["status"] == "not_found" and out["language"] == "hi"
    assert out["answer"].startswith("मुझे यह जानकारी")


def test_pdf_source_has_page_and_error_is_safe():
    p, _, _ = make(lambda *_: "First 25 leaves are free, then Rs 4 per leaf [1].",
                   {"cheque book charges": R(q="cheque book charges")}, [CHEQUE])
    out = p.answer("cheque book charges")
    assert out["sources"][0]["page"] == 2 and out["sources"][0]["citation_url"].endswith("#page=2")

    class Broken(FakeRetriever):
        def search(self, *a, **k):
            raise RuntimeError("db down")
    p.retriever = Broken()
    out = p.answer("cheque book charges")
    assert out["status"] == "error" and "db down" not in out["answer"]


def test_number_check_details():
    src = ["Rates: 7.25% p.a. Minimum balance Rs 2,000. Call 1800 1200 1200."]
    assert checks.check_answer("Rate is 7.25% [1]; balance ₹2000 [1].", src, "") == []
    assert checks.check_answer("Rate is 7.250% [1].", src, "") == []            # same number
    assert checks.check_answer("Rate is 7.5% [1].", src, "")                     # different number
    assert checks.check_answer("For 3 years the rate is 7.25% [1].", src, "for 3 years") == []
    assert "citations to sources that don't exist" in checks.check_answer("Yes [2].", src, "")[0]
    assert checks.check_answer("Rate is 7.25%.", src, "")[0].startswith("numbers without any citation")
    assert checks.normalise_citations("a [1, 3] b") == "a [1][3] b"

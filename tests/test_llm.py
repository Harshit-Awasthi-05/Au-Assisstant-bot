import httpx
import pytest

from api.llm import GeminiChat, Message, OpenAIChat, get_llm


def _client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler))


def _ok(request):
    return httpx.Response(200, json={"choices": [{"message": {"content": "hi [1]"}}],
                                     "usage": {"prompt_tokens": 5, "completion_tokens": 2}})


def test_gemini_request_shape(monkeypatch):
    import json
    seen = {}

    def handler(request):
        seen["url"], seen["auth"], seen["body"] = str(request.url), request.headers["authorization"], json.loads(request.content)
        return _ok(request)

    monkeypatch.delenv("GEMINI_REASONING_EFFORT", raising=False)
    g = GeminiChat("gemini-2.5-flash", api_key="k", client=_client(handler))
    r = g.complete("sys", [Message("user", "hello")], max_tokens=300)
    assert r.text == "hi [1]" and r.input_tokens == 5 and r.output_tokens == 2
    assert seen["url"] == "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    assert seen["auth"] == "Bearer k"
    b = seen["body"]
    assert b["max_tokens"] == 300 + 1024 and b["reasoning_effort"] == "low" and b["temperature"] == 0.0
    assert b["messages"][0] == {"role": "system", "content": "sys"}


def test_gemini_retries_429(monkeypatch):
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        return httpx.Response(429) if calls["n"] < 3 else _ok(request)

    monkeypatch.setattr("api.llm.time.sleep", lambda s: None)
    g = GeminiChat("m", api_key="k", client=_client(handler))
    assert g.complete("s", [Message("user", "q")]).text == "hi [1]" and calls["n"] == 3


def test_gemini_missing_key(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="GEMINI_API_KEY"):
        GeminiChat("m").complete("s", [Message("user", "q")])


def test_get_llm_gemini_router_and_answer(monkeypatch):
    monkeypatch.setenv("LLM_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_MODEL", "big")
    monkeypatch.setenv("GEMINI_ROUTER_MODEL", "small")
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    assert get_llm("answer").model == "big" and get_llm("router").model == "small"
    monkeypatch.delenv("GEMINI_ROUTER_MODEL")
    assert get_llm("router").model == "big"


def test_openai_behaviour_unchanged(monkeypatch):
    import json
    seen = {}

    def handler(request):
        seen["body"] = json.loads(request.content)
        return _ok(request)

    monkeypatch.delenv("OPENAI_TEMPERATURE", raising=False)
    OpenAIChat("gpt-x", api_key="k", client=_client(handler)).complete("s", [Message("user", "q")], max_tokens=50)
    assert seen["body"]["max_completion_tokens"] == 50 and "temperature" not in seen["body"]
    assert "reasoning_effort" not in seen["body"]
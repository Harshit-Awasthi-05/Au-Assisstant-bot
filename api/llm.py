"""
One small interface over the LLMs the sandbox provides.

  LLM_PROVIDER=bedrock  LLM_MODEL=global.anthropic.claude-haiku-5-5     (default)
  LLM_PROVIDER=openai   OPENAI_MODEL=<model name>  OPENAI_API_KEY=...
  LLM_PROVIDER=gemini   GEMINI_MODEL=<model name>  GEMINI_API_KEY=...   (free tier, OpenAI-compatible endpoint)
                        GEMINI_ROUTER_MODEL for the cheap routing call; GEMINI_REASONING_EFFORT (default low)
  LLM_PROVIDER=fake                                                      (tests / offline)

ROUTER_MODEL can point the cheap rewrite/routing call at a different model.
Bedrock note: Claude on bedrock-runtime needs an inference profile ID. "global." works
from any region incl. ap-south-1; "in.anthropic.claude-haiku-4-5-20251001-v1:0" keeps
traffic inside India (Mumbai/Hyderabad).
"""
from __future__ import annotations

import os
import time
from dataclasses import dataclass, field
from typing import Callable

import httpx


@dataclass
class LLMResult:
    text: str
    input_tokens: int = 0
    output_tokens: int = 0
    ms: float = 0.0
    model: str = ""


@dataclass
class Message:
    role: str      # user | assistant
    text: str


class BedrockLLM:
    def __init__(self, model: str, region: str | None = None, client=None):
        self.model = model
        self.region = region or os.getenv("AWS_REGION") or os.getenv("AWS_DEFAULT_REGION") or "us-east-1"
        self._client = client

    @property
    def client(self):
        if self._client is None:
            import boto3
            from botocore.config import Config
            self._client = boto3.client("bedrock-runtime", region_name=self.region, config=Config(
                retries={"max_attempts": 4, "mode": "adaptive"}, read_timeout=60, max_pool_connections=50))
        return self._client

    def complete(self, system: str, messages: list[Message], max_tokens: int = 600,
                 temperature: float = 0.0) -> LLMResult:
        t = time.perf_counter()
        resp = self.client.converse(
            modelId=self.model,
            system=[{"text": system}],
            messages=[{"role": m.role, "content": [{"text": m.text}]} for m in messages],
            inferenceConfig={"maxTokens": max_tokens, "temperature": temperature},
        )
        text = "".join(c.get("text", "") for c in resp["output"]["message"]["content"])
        u = resp.get("usage", {})
        return LLMResult(text, u.get("inputTokens", 0), u.get("outputTokens", 0),
                         round((time.perf_counter() - t) * 1000), self.model)


class OpenAIChat:
    """ChatGPT API (the brief's sandbox also provides it)."""

    def __init__(self, model: str, api_key: str | None = None, base_url: str | None = None,
                 client: httpx.Client | None = None):
        self.model = model
        self.base_url = (base_url or os.getenv("OPENAI_BASE_URL") or "https://api.openai.com/v1").rstrip("/")
        self.api_key = api_key or os.getenv("OPENAI_API_KEY", "")
        self.client = client or httpx.Client(timeout=60)

    retries = 3
    backoff = 1

    def _body(self, system: str, messages: list[Message], max_tokens: int, temperature: float) -> dict:
        body = {"model": self.model, "max_completion_tokens": max_tokens,
                "messages": [{"role": "system", "content": system}]
                + [{"role": m.role, "content": m.text} for m in messages]}
        if os.getenv("OPENAI_TEMPERATURE"):           # some models only accept the default
            body["temperature"] = float(os.getenv("OPENAI_TEMPERATURE"))
        return body

    def complete(self, system: str, messages: list[Message], max_tokens: int = 600,
                 temperature: float = 0.0) -> LLMResult:
        t = time.perf_counter()
        body = self._body(system, messages, max_tokens, temperature)
        for attempt in range(self.retries):
            r = self.client.post(f"{self.base_url}/chat/completions", json=body,
                                 headers={"Authorization": f"Bearer {self.api_key}"})
            if r.status_code in (429, 500, 502, 503) and attempt < self.retries - 1:
                time.sleep(min(2 ** attempt * self.backoff, 30))
                continue
            r.raise_for_status()
            break
        data = r.json()
        u = data.get("usage", {})
        return LLMResult(data["choices"][0]["message"]["content"] or "",
                         u.get("prompt_tokens", 0), u.get("completion_tokens", 0),
                         round((time.perf_counter() - t) * 1000), self.model)


class GeminiChat(OpenAIChat):
    """Gemini through Google's OpenAI-compatible endpoint (GEMINI_API_KEY, free tier available).
    Thinking models spend part of the token budget on reasoning, so we add headroom and
    ask for low reasoning effort; otherwise short answers can come back empty."""

    BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai"
    retries = 5
    backoff = 4          # free tier is per-minute limited: wait 4s, 8s, 16s, 30s

    def __init__(self, model: str, api_key: str | None = None, base_url: str | None = None,
                 client: httpx.Client | None = None):
        key = api_key or os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY", "")
        super().__init__(model, api_key=key, base_url=base_url or self.BASE_URL, client=client)

    def _body(self, system, messages, max_tokens, temperature):
        body = {"model": self.model, "max_tokens": max_tokens + int(os.getenv("GEMINI_TOKEN_HEADROOM", "1024")),
                "temperature": temperature,
                "messages": [{"role": "system", "content": system}]
                + [{"role": m.role, "content": m.text} for m in messages]}
        effort = os.getenv("GEMINI_REASONING_EFFORT", "low")
        if effort:                      # set GEMINI_REASONING_EFFORT= (empty) to omit it
            body["reasoning_effort"] = effort
        return body

    def complete(self, system, messages, max_tokens=600, temperature=0.0) -> LLMResult:
        if not self.api_key:
            raise RuntimeError("GEMINI_API_KEY is not set (create a free key at aistudio.google.com/apikey)")
        return super().complete(system, messages, max_tokens, temperature)


@dataclass
class FakeLLM:
    """Scripted LLM for tests: `respond(system, messages) -> str`."""
    respond: Callable[[str, list[Message]], str]
    model: str = "fake"
    calls: list = field(default_factory=list)

    def complete(self, system, messages, max_tokens=600, temperature=0.0) -> LLMResult:
        self.calls.append((system, messages))
        return LLMResult(self.respond(system, messages), 10, 10, 1.0, self.model)


def _offline_respond(system: str, messages: list[Message]) -> str:
    """LLM_PROVIDER=fake: no model at all. Routes everything as 'info' and answers by
    quoting the first sentence of source [1]. Lets you run the API and widget offline."""
    import json
    import re
    text = messages[-1].text
    if "NEW MESSAGE:" in text:
        q = text.split("NEW MESSAGE:\n", 1)[1].strip()
        return json.dumps({"intent": "info", "language": "en", "standalone_question": q, "search_query": q})
    m = re.search(r"\[1\][^\n]*\nURL: [^\n]*\n(.+?)(?:\n\n\[2\]|\n\nQUESTION:)", text, re.S)
    if not m:
        return "NO_ANSWER"
    first = re.split(r"(?<=[.!?])\s", m.group(1).strip().replace("\n", " "), maxsplit=1)[0]
    return f"{first} [1]"


def get_llm(role: str = "answer"):
    """role: 'answer' or 'router' (router can use a cheaper model)."""
    provider = os.getenv("LLM_PROVIDER", "bedrock")
    if provider == "bedrock":
        default = os.getenv("LLM_MODEL", "global.anthropic.claude-haiku-5-5")
        return BedrockLLM(os.getenv("ROUTER_MODEL", default) if role == "router" else default)
    if provider == "openai":
        model = os.getenv("OPENAI_MODEL")
        if not model:
            raise SystemExit("set OPENAI_MODEL (and OPENAI_API_KEY) to use LLM_PROVIDER=openai")
        return OpenAIChat(os.getenv("OPENAI_ROUTER_MODEL", model) if role == "router" else model)
    if provider == "gemini":
        model = os.getenv("GEMINI_MODEL", "gemini-flash-latest")
        return GeminiChat(os.getenv("GEMINI_ROUTER_MODEL", model) if role == "router" else model)
    if provider == "fake":
        return FakeLLM(_offline_respond)
    raise SystemExit(f"unknown LLM_PROVIDER {provider!r} (bedrock | openai | gemini | fake)")
"""Per-session chat history (last few turns), kept in memory with expiry.
Swap for Redis/DynamoDB when running more than one API instance."""
from __future__ import annotations

import threading
import time
from collections import OrderedDict

from api.llm import Message

MAX_TURNS = 3            # user+assistant pairs kept for rewriting follow-ups
TTL_SECONDS = 30 * 60    # forget a session after 30 idle minutes
MAX_SESSIONS = 10_000
MAX_ANSWER_CHARS = 500   # stored answers are trimmed: the router only needs the gist


class SessionMemory:
    def __init__(self, max_turns=MAX_TURNS, ttl=TTL_SECONDS, max_sessions=MAX_SESSIONS):
        self.max_turns, self.ttl, self.max_sessions = max_turns, ttl, max_sessions
        self._data: OrderedDict[str, tuple[float, list[Message]]] = OrderedDict()
        self._lock = threading.Lock()

    def get(self, session_id: str) -> list[Message]:
        with self._lock:
            item = self._data.get(session_id)
            if not item or time.time() - item[0] > self.ttl:
                self._data.pop(session_id, None)
                return []
            return list(item[1])

    def add_turn(self, session_id: str, user: str, assistant: str):
        with self._lock:
            _, hist = self._data.pop(session_id, (0, []))
            hist = hist + [Message("user", user), Message("assistant", assistant[:MAX_ANSWER_CHARS])]
            self._data[session_id] = (time.time(), hist[-2 * self.max_turns:])
            while len(self._data) > self.max_sessions:
                self._data.popitem(last=False)          # drop least recently used

    def clear(self, session_id: str):
        with self._lock:
            self._data.pop(session_id, None)

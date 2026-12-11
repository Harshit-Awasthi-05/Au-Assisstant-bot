"""Per-session chat history (last few turns), kept in memory with expiry.
Swap for Redis/DynamoDB when running more than one API instance.

Reset fence: a request calls `begin()` when it starts and passes the token to `add_turn()`
when it finishes. If `clear()` ran in between (the user pressed "New chat"), the late
write is dropped instead of recreating the cleared session's history.
"""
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
        self._seq = 0                                            # monotonic event counter
        # session_id -> (seq when cleared, wall time). Kept for one TTL so that requests
        # that started before the reset can still be recognised and fenced.
        self._cleared: OrderedDict[str, tuple[int, float]] = OrderedDict()
        self._lock = threading.Lock()

    def begin(self, session_id: str) -> int:
        """Call when a request starts; pass the returned token to add_turn()."""
        with self._lock:
            self._seq += 1
            return self._seq

    def get(self, session_id: str) -> list[Message]:
        with self._lock:
            item = self._data.get(session_id)
            if not item or time.time() - item[0] > self.ttl:
                self._data.pop(session_id, None)
                return []
            return list(item[1])

    def add_turn(self, session_id: str, user: str, assistant: str, token: int | None = None) -> bool:
        """Store a turn. Returns False (and stores nothing) if the session was cleared
        after `token` was issued. token=None skips the check (legacy callers)."""
        with self._lock:
            if token is not None:
                cleared = self._cleared.get(session_id)
                if cleared and cleared[0] > token:
                    return False
            _, hist = self._data.pop(session_id, (0, []))
            hist = hist + [Message("user", user), Message("assistant", assistant[:MAX_ANSWER_CHARS])]
            self._data[session_id] = (time.time(), hist[-2 * self.max_turns:])
            while len(self._data) > self.max_sessions:
                self._data.popitem(last=False)          # drop least recently used
            return True

    def clear(self, session_id: str):
        with self._lock:
            self._seq += 1
            self._data.pop(session_id, None)
            now = time.time()
            self._cleared.pop(session_id, None)
            self._cleared[session_id] = (self._seq, now)
            # prune: expired tombstones first, then cap the size
            while self._cleared:
                _, (_, ts) = next(iter(self._cleared.items()))
                if now - ts > self.ttl or len(self._cleared) > self.max_sessions:
                    self._cleared.popitem(last=False)
                else:
                    break
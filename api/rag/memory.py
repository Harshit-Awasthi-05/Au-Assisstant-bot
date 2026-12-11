"""Per-session chat history (last few turns), kept in memory with expiry.
Swap for Redis/DynamoDB when running more than one API instance.

Reset fence
-----------
A request calls `begin()` when it starts, passes the token to `add_turn()` when it
finishes, and calls `end()` in a `finally`. If `clear()` ran in between (the user pressed
"New chat"), the late write is dropped instead of recreating the cleared session.

The fence stays valid however long the request runs:
  * `add_turn` only accepts a token that is still *active*. A token that was ended, expired
    or evicted is rejected (fail closed), never accepted.
  * A "cleared" marker is kept only while an older active request could still write, so it
    is never pruned out from under a request it needs to fence.
  * Requests that outlive the TTL are abandoned: their writes are rejected.
  * If the marker table hits its hard cap, the requests the evicted marker would have
    fenced are deactivated, so the fence still holds (those turns are simply not saved).
Requests that start after a clear get a newer token and are stored normally.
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
        self._seq = 0                                      # monotonic event counter
        # token -> start time, ascending by token (insertion order == token order)
        self._active: OrderedDict[int, float] = OrderedDict()
        # session_id -> seq of its latest clear, ascending by seq. Only kept while an
        # active request older than that clear exists.
        self._cleared: OrderedDict[str, int] = OrderedDict()
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ request lifetime

    def begin(self, session_id: str) -> int:
        """Call when a request starts; pass the token to add_turn() and end()."""
        with self._lock:
            now = time.time()
            self._prune(now)
            self._seq += 1
            self._active[self._seq] = now
            return self._seq

    def end(self, token: int | None):
        """Call when the request is finished (use try/finally). Safe to call twice."""
        if token is None:
            return
        with self._lock:
            self._active.pop(token, None)
            self._prune(time.time())

    # ------------------------------------------------------------------ history

    def get(self, session_id: str) -> list[Message]:
        with self._lock:
            item = self._data.get(session_id)
            if not item or time.time() - item[0] > self.ttl:
                self._data.pop(session_id, None)
                return []
            return list(item[1])

    def add_turn(self, session_id: str, user: str, assistant: str, token: int | None = None) -> bool:
        """Store a turn. Returns False (and stores nothing) if `token` is no longer active
        or the session was cleared after it was issued. token=None skips the check
        (legacy callers)."""
        with self._lock:
            if token is not None:
                self._prune(time.time())
                if token not in self._active:                 # ended, expired or evicted
                    return False
                cleared_at = self._cleared.get(session_id)
                if cleared_at is not None and cleared_at > token:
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
            self._cleared.pop(session_id, None)
            # Every active request started before this clear, so it must be fenced.
            # With no active request there is nothing to fence.
            if self._active:
                self._cleared[session_id] = self._seq
            self._prune(time.time())

    # ------------------------------------------------------------------ internals

    def _prune(self, now: float):
        """Caller holds the lock."""
        # 1. Abandon requests that outlived the TTL (their writes are rejected).
        while self._active:
            started = next(iter(self._active.values()))
            if now - started <= self.ttl:
                break
            self._active.popitem(last=False)
        oldest = next(iter(self._active), None)

        # 2. A marker is needed only while an older active request could still write.
        #    Markers are in ascending seq order, so the unneeded ones are a prefix.
        while self._cleared:
            seq = next(iter(self._cleared.values()))
            if oldest is None or oldest > seq:
                self._cleared.popitem(last=False)
            else:
                break

        # 3. Hard cap. Evicting a marker that is still needed would unfence its requests,
        #    so deactivate them instead: their writes are rejected (fail closed).
        while len(self._cleared) > self.max_sessions:
            _, seq = self._cleared.popitem(last=False)
            while self._active and next(iter(self._active)) < seq:
                self._active.popitem(last=False)
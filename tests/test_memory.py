from api.rag.memory import SessionMemory


def test_late_write_after_clear_is_dropped():
    m = SessionMemory()
    token = m.begin("a")                       # request starts
    m.clear("a")                               # user presses New chat
    assert m.add_turn("a", "hi", "hello", token=token) is False
    assert m.get("a") == []


def test_request_started_after_clear_is_stored():
    m = SessionMemory()
    m.clear("a")
    token = m.begin("a")
    assert m.add_turn("a", "hi", "hello", token=token) is True
    assert [x.text for x in m.get("a")] == ["hi", "hello"]


def test_clear_only_fences_its_own_session():
    m = SessionMemory()
    token = m.begin("a")
    m.clear("b")
    assert m.add_turn("a", "hi", "hello", token=token) is True


def test_legacy_add_turn_without_token_still_works():
    m = SessionMemory()
    m.clear("a")
    assert m.add_turn("a", "hi", "hello") is True


def test_tombstones_expire_and_stay_bounded():
    m = SessionMemory(ttl=0, max_sessions=2)
    for sid in "abcd":
        m.clear(sid)
    assert len(m._cleared) <= 2


def test_add_turn_prunes_expired_tokens(monkeypatch):
    m = SessionMemory(ttl=10)
    now = [100.0]
    monkeypatch.setattr("api.rag.memory.time.time", lambda: now[0])

    expired = m.begin("a")
    now[0] = 111.0

    assert m.add_turn("a", "hi", "hello", token=expired) is False
    assert expired not in m._active


def test_add_turn_accepts_unexpired_token(monkeypatch):
    m = SessionMemory(ttl=10)
    now = [100.0]
    monkeypatch.setattr("api.rag.memory.time.time", lambda: now[0])

    token = m.begin("a")
    now[0] = 109.0

    assert m.add_turn("a", "hi", "hello", token=token) is True


def test_legacy_add_turn_bypasses_expired_token_check():
    m = SessionMemory(ttl=0)
    assert m.add_turn("a", "hi", "hello", token=None) is True
import json
import sys
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api import admin

KEY = "test-key-123"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("ADMIN_API_KEY", KEY)
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.delenv("ADMIN_POST_CRAWL", raising=False)
    admin._state.update(running=False, full=False, started_at=None, finished_at=None, exit_code=None)
    app = FastAPI()
    app.include_router(admin.router)
    return TestClient(app)


H = {"X-Admin-Key": KEY}


def test_disabled_without_key(client, monkeypatch):
    monkeypatch.delenv("ADMIN_API_KEY")
    assert client.get("/admin/status", headers=H).status_code == 503


def test_wrong_or_missing_key(client):
    assert client.get("/admin/status").status_code == 401
    assert client.get("/admin/status", headers={"X-Admin-Key": "nope"}).status_code == 401
    assert client.post("/admin/refresh", json={}).status_code == 401


def test_status_reads_report_and_failures(client, tmp_path):
    (tmp_path / "crawl_report.json").write_text(json.dumps({
        "mode": "incremental", "counts": {"ok": 24, "empty": 1, "redirect_duplicate": 5},
        "failures": [{"url": "https://www.au.bank.in/x", "error": "HTTP 500"}, "https://www.au.bank.in/y"]}))
    d = client.get("/admin/status", headers=H).json()
    assert d["running"] is False
    assert d["report"]["pages_crawled"] == 30 and d["report"]["finished_at"]
    assert d["failures"][0] == {"url": "https://www.au.bank.in/x", "error": "HTTP 500"}
    assert d["failures"][1]["url"].endswith("/y")


def test_status_without_report(client):
    d = client.get("/admin/status", headers=H).json()
    assert d["report"] == {} and d["failures"] == []


def test_refresh_runs_and_blocks_second_start(client, tmp_path, monkeypatch):
    slow = [sys.executable, "-c", "import time; print('crawling'); time.sleep(1.5)"]
    monkeypatch.setattr(admin, "_commands", lambda full: [slow])
    assert client.post("/admin/refresh", json={"full": True}, headers=H).json()["started"] is True
    assert client.get("/admin/status", headers=H).json()["running"] is True
    assert client.post("/admin/refresh", json={}, headers=H).json()["started"] is False
    for _ in range(40):
        d = client.get("/admin/status", headers=H).json()
        if not d["running"]:
            break
        time.sleep(0.2)
    assert d["running"] is False and d["last_exit_code"] == 0 and "crawling" in d["log_tail"]


def test_failed_command_is_reported(client, monkeypatch):
    monkeypatch.setattr(admin, "_commands", lambda full: [[sys.executable, "-c", "raise SystemExit(3)"], [sys.executable, "-c", "print('never')"]])
    client.post("/admin/refresh", json={}, headers=H)
    for _ in range(40):
        d = client.get("/admin/status", headers=H).json()
        if not d["running"]:
            break
        time.sleep(0.1)
    assert d["last_exit_code"] == 3 and "never" not in d["log_tail"] and "Stopped" in d["log_tail"]
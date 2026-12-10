"""
Admin API for the crawl: status, failures, and a "refresh now" button.

  GET  /admin/status    -> {running, report, failures, log_tail, ...}
  POST /admin/refresh   {"full": false}  -> starts a crawl in the background

Every call needs the header  X-Admin-Key: <ADMIN_API_KEY>.
If ADMIN_API_KEY is not set, the admin API is switched off (503), so it is never open by accident.

Env:
  ADMIN_API_KEY     required. Use a long random value.
  DATA_DIR          default "data" (where crawl_report.json lives)
  ADMIN_POST_CRAWL  optional commands run after the crawl, separated by ";", for example
                    "python -m indexer.chunk; python -m indexer.embed --model local; python -m indexer.store --model local"
                    Leave empty to refresh the crawl data only. The sequence stops at the first command that fails.
"""
from __future__ import annotations

import hmac
import json
import os
import shlex
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent.parent
router = APIRouter(prefix="/admin", tags=["admin"])

_lock = threading.Lock()
_state: dict = {"running": False, "full": False, "started_at": None, "finished_at": None, "exit_code": None}


def _data_dir() -> Path:
    d = Path(os.getenv("DATA_DIR", "data"))
    return d if d.is_absolute() else ROOT / d


def require_key(x_admin_key: str = Header(default="")) -> None:
    expected = os.getenv("ADMIN_API_KEY", "")
    if not expected:
        raise HTTPException(503, "Admin is disabled: ADMIN_API_KEY is not set on the server.")
    if not hmac.compare_digest(x_admin_key.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(401, "Wrong or missing admin key.")


def _commands(full: bool) -> list[list[str]]:
    cmds = [[sys.executable, "-m", "crawler.run_crawl"] + (["--full"] if full else [])]
    for part in os.getenv("ADMIN_POST_CRAWL", "").split(";"):
        part = part.strip()
        if part:
            cmds.append(shlex.split(part))
    return cmds


def _run(cmds: list[list[str]], log_path: Path) -> None:
    code = 0
    try:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        with open(log_path, "w", encoding="utf-8") as log:
            for cmd in cmds:
                log.write("$ " + " ".join(cmd) + "\n")
                log.flush()
                code = subprocess.run(cmd, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT).returncode
                if code != 0:
                    log.write(f"\nStopped: command exited with code {code}\n")
                    break
    except Exception as e:  # never leave the page stuck on "running"
        code = -1
        try:
            with open(log_path, "a", encoding="utf-8") as log:
                log.write(f"\nCould not run the crawl: {type(e).__name__}: {e}\n")
        except OSError:
            pass
    finally:
        with _lock:
            _state.update(running=False, exit_code=code, finished_at=time.time())


class RefreshBody(BaseModel):
    full: bool = False


@router.post("/refresh")
def refresh(body: RefreshBody | None = None, _: None = Depends(require_key)):
    full = bool(body.full) if body else False
    with _lock:
        if _state["running"]:
            return {"started": False, "message": "A crawl is already running."}
        _state.update(running=True, full=full, started_at=time.time(), finished_at=None, exit_code=None)
    log_path = _data_dir() / "logs" / "crawl_last.log"
    threading.Thread(target=_run, args=(_commands(full), log_path), daemon=True).start()
    return {"started": True, "message": "Full re-crawl started." if full else "Crawl started (changed pages only)."}


def _failures(report: dict) -> list[dict]:
    out = []
    for f in (report.get("failures") or [])[:200]:
        if isinstance(f, dict):
            out.append({"url": f.get("url", ""), "error": f.get("error") or f.get("reason") or f.get("status") or ""})
        else:
            out.append({"url": str(f), "error": ""})
    return out


@router.get("/status")
def status(_: None = Depends(require_key)):
    data = _data_dir()
    report_path = data / "crawl_report.json"
    report: dict = {}
    if report_path.exists():
        try:
            report = json.loads(report_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            report = {}
    summary = {k: v for k, v in report.items() if k != "failures"}
    counts = report.get("counts") if isinstance(report.get("counts"), dict) else {}
    if counts:
        summary["pages_crawled"] = sum(v for v in counts.values() if isinstance(v, int))
    if report_path.exists():
        summary["finished_at"] = datetime.fromtimestamp(
            report_path.stat().st_mtime, timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    log_tail = ""
    log_path = data / "logs" / "crawl_last.log"
    if log_path.exists():
        try:
            log_tail = "\n".join(log_path.read_text(encoding="utf-8", errors="replace").splitlines()[-40:])[-4000:]
        except OSError:
            pass
    with _lock:
        st = dict(_state)
    return {"running": st["running"], "last_full": st["full"], "last_exit_code": st["exit_code"],
            "report": summary, "failures": _failures(report), "log_tail": log_tail}
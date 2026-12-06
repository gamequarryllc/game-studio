# SPDX-License-Identifier: GPL-3.0-or-later
"""File-based messages between the tray app and the native host.

The browser starts the native host; the tray app runs separately from login.
They share two things in the data folder:
  status.json   written by the host: the extension's latest status + heartbeat
  commands/     one small JSON file per command from the tray (pause, resume...)
  conditions.json  written by the tray app: battery, metered, CPU and so on,
                   for a host inside a Flatpak sandbox that can't see them itself
  writer-requests/ written by the host: sessions the extension wants written
  writer-responses/ written by the tray app: the written searches
  writer.json      written by the tray app: the on-device writer's state
A Flatpak browser's host keeps these files in a folder inside the browser's
own area (paths.shared_dirs), so the browser's sandbox stays closed.
Every write is atomic (write a temp file, then rename), so no locking is needed.
"""
import json
import os
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import paths


def write_json_atomic(path: Path, data: Any) -> None:
    tmp = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    tmp.write_text(json.dumps(data), encoding="utf-8")
    os.replace(tmp, path)


def read_json(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_status(status: Dict[str, Any]) -> None:
    status = dict(status)
    status["heartbeat"] = time.time()
    write_json_atomic(paths.status_path(), status)


def read_status() -> Optional[Dict[str, Any]]:
    """The freshest status among every host folder."""
    best = None
    for d in paths.shared_dirs():
        st = read_json(d / "status.json")
        if isinstance(st, dict) and (best is None or float(st.get("heartbeat", 0)) > float(best.get("heartbeat", 0))):
            best = st
    return best


def heartbeat_age(now: Optional[float] = None) -> float:
    st = read_status()
    if not st or "heartbeat" not in st:
        return float("inf")
    return (now or time.time()) - float(st["heartbeat"])


def send_command(cmd: str, **args: Any) -> str:
    cid = uuid.uuid4().hex[:12]
    body = {"type": "command", "id": cid, "cmd": cmd, "at": time.time(), **args}
    name = f"{int(time.time() * 1000)}-{cid}.json"
    for d in paths.shared_dirs():  # whichever host is running picks it up
        cdir = d / "commands"
        cdir.mkdir(parents=True, exist_ok=True)
        write_json_atomic(cdir / name, body)
    return cid


CONDITIONS_FRESH = 180  # seconds


def write_conditions(cond: Dict[str, Any]) -> None:
    """Tray app: share what it sees with sandboxed hosts."""
    body = {**cond, "at": time.time()}
    for d in paths.shared_dirs()[1:]:
        write_json_atomic(d / "conditions.json", body)


def read_conditions(now: Optional[float] = None) -> Optional[Dict[str, bool]]:
    """Host: the tray app's latest conditions, if fresh."""
    body = read_json(paths.data_dir() / "conditions.json")
    if not isinstance(body, dict) or (now or time.time()) - float(body.get("at", 0)) > CONDITIONS_FRESH:
        return None
    return {k: bool(v) for k, v in body.items() if k != "at"}


IDLE_FRESH = 5  # seconds


def write_idle(ms: Optional[int]) -> None:
    """Tray app: share the input idle time with sandboxed hosts."""
    body = {"ms": ms, "at": time.time()}
    for d in paths.shared_dirs()[1:]:
        write_json_atomic(d / "idle.json", body)


def read_idle(now: Optional[float] = None) -> Optional[int]:
    """Host: idle ms now, from the tray app's last reading (or None)."""
    body = read_json(paths.data_dir() / "idle.json")
    now = now or time.time()
    if not isinstance(body, dict) or body.get("ms") is None or now - float(body.get("at", 0)) > IDLE_FRESH:
        return None
    return int(body["ms"] + (now - float(body["at"])) * 1000)


def take_commands(max_age: float = 600) -> List[Dict[str, Any]]:
    """Read and remove pending commands, oldest first. Stale ones are dropped."""
    out = []
    now = time.time()
    for f in sorted(paths.commands_dir().glob("*.json")):
        body = read_json(f)
        try:
            f.unlink()
        except OSError:
            continue
        if body and now - float(body.get("at", 0)) <= max_age:
            out.append(body)
    return out


# ---------------------------------------------------------------- writer
# The on-device writer (writer.py) runs in the tray app; requests and answers
# go through small files, like commands. Only persona text, never the user's.

def write_writer_request(body: Dict[str, Any]) -> None:
    """Host: queue a batch of sessions to write."""
    d = paths.data_dir() / "writer-requests"
    d.mkdir(parents=True, exist_ok=True)
    write_json_atomic(d / f"{int(time.time() * 1000)}-{uuid.uuid4().hex[:8]}.json", {**body, "at": time.time()})


def pending_writer_requests(max_age: float = 12 * 3600) -> List[Path]:
    """Tray: request files in every host folder, oldest first. Stale ones are removed."""
    out = []
    now = time.time()
    for d in paths.shared_dirs():
        for f in sorted((d / "writer-requests").glob("*.json")):
            body = read_json(f)
            if not isinstance(body, dict) or now - float(body.get("at", 0)) > max_age:
                f.unlink(missing_ok=True)
                continue
            out.append(f)
    return out


def write_writer_response(request: Path, results: List[Dict[str, Any]]) -> None:
    """Tray: answer a request next to it, then remove the request."""
    d = request.parent.parent / "writer-responses"
    d.mkdir(parents=True, exist_ok=True)
    write_json_atomic(d / request.name, {"results": results, "at": time.time()})
    request.unlink(missing_ok=True)


def take_writer_responses() -> List[Dict[str, Any]]:
    """Host: read and remove written answers, oldest first."""
    out = []
    for f in sorted((paths.data_dir() / "writer-responses").glob("*.json")):
        body = read_json(f)
        f.unlink(missing_ok=True)
        if isinstance(body, dict) and isinstance(body.get("results"), list):
            out.append(body)
    return out


def write_writer_status(st: Dict[str, Any]) -> None:
    body = {**st, "at": time.time()}
    for d in paths.shared_dirs():
        write_json_atomic(d / "writer.json", body)


def read_writer_status(max_age: float = 600) -> Optional[Dict[str, Any]]:
    body = read_json(paths.data_dir() / "writer.json")
    if not isinstance(body, dict) or time.time() - float(body.get("at", 0)) > max_age:
        return None
    return body

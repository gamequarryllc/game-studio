# SPDX-License-Identifier: GPL-3.0-or-later
"""File-based messages between the tray app and the native host.

The browser starts the native host; the tray app runs separately from login.
They share two things in the data folder:
  status.json   written by the host: the extension's latest status + heartbeat
  commands/     one small JSON file per command from the tray (pause, resume...)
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
    return read_json(paths.status_path())


def heartbeat_age(now: Optional[float] = None) -> float:
    st = read_status()
    if not st or "heartbeat" not in st:
        return float("inf")
    return (now or time.time()) - float(st["heartbeat"])


def send_command(cmd: str, **args: Any) -> str:
    cid = uuid.uuid4().hex[:12]
    body = {"type": "command", "id": cid, "cmd": cmd, "at": time.time(), **args}
    write_json_atomic(paths.commands_dir() / f"{int(time.time() * 1000)}-{cid}.json", body)
    return cid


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

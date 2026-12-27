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

A Flatpak's folder can be changed from inside its sandbox, and the tray app is
not sandboxed, so every read, write and delete goes through safefs: nothing
below the Flatpak's root is followed if it is a symlink, only regular files
of at most 1 MiB are read, and a folder that fails the check is skipped.
"""
import json
import math
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from . import paths, safefs


def write_json_atomic(path: Path, data: Any) -> None:
    path = Path(path)
    safefs.write_file_nofollow(path, json.dumps(data), root=paths.trusted_root(path), fsync=False)


def read_json(path: Path, default: Any = None) -> Any:
    path = Path(path)
    try:
        return json.loads(safefs.read_file_nofollow(path, root=paths.trusted_root(path)).decode("utf-8"))
    except (OSError, ValueError):
        return default


def _ensure_dir(d: Path) -> Path:
    return safefs.ensure_real_dir(d, paths.trusted_root(d))


def _number(v: Any) -> Optional[float]:
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return None
    v = float(v)
    return v if math.isfinite(v) else None


HEARTBEAT_SKEW = 60  # seconds a heartbeat may be ahead of our clock


def write_status(status: Dict[str, Any]) -> None:
    status = dict(status)
    status["heartbeat"] = time.time()
    write_json_atomic(paths.status_path(), status)


def read_status() -> Optional[Dict[str, Any]]:
    """The freshest status among every host folder."""
    best, best_hb = None, None
    now = time.time()
    for d in paths.shared_dirs():
        st = read_json(d / "status.json")
        if not isinstance(st, dict):
            continue
        hb = _number(st.get("heartbeat", 0))
        if hb is None or hb > now + HEARTBEAT_SKEW:  # garbage, or a host pretending to be alive forever
            continue
        if best is None or hb > best_hb:
            best, best_hb = st, hb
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
        try:
            _ensure_dir(cdir)
            write_json_atomic(cdir / name, body)
        except safefs.UnsafePathError:
            continue
    return cid


def _write_shared(path: Path, body: Any) -> None:
    try:
        write_json_atomic(path, body)
    except safefs.UnsafePathError:
        pass  # the folder changed under us since shared_dirs() checked it: skip it


CONDITIONS_FRESH = 180  # seconds


def write_conditions(cond: Dict[str, Any]) -> None:
    """Tray app: share what it sees with sandboxed hosts."""
    body = {**cond, "at": time.time()}
    for d in paths.shared_dirs()[1:]:
        _write_shared(d / "conditions.json", body)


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
        _write_shared(d / "idle.json", body)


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
    d = _ensure_dir(paths.data_dir() / "writer-requests")
    write_json_atomic(d / f"{int(time.time() * 1000)}-{uuid.uuid4().hex[:8]}.json", {**body, "at": time.time()})


def pending_writer_requests(max_age: float = 12 * 3600) -> List[Path]:
    """Tray: request files in every host folder, oldest first. Stale ones are removed."""
    out = []
    now = time.time()
    for d, root in paths.shared_locations():
        rdir = d / "writer-requests"
        try:
            names = safefs.regular_files(rdir, root, ".json")  # no symlinks, FIFOs or folders
        except OSError:  # missing, or not a real folder of ours: skip
            continue
        for name in names:
            f = rdir / name
            try:
                body = json.loads(safefs.read_file_nofollow(f, root).decode("utf-8"))
            except (OSError, ValueError):
                body = None
            at = _number(body.get("at", 0)) if isinstance(body, dict) else None
            if at is None or now - at > max_age:
                try:
                    safefs.unlink_nofollow(f, root)
                except OSError:
                    pass
                continue
            out.append(f)
    return out


def _location_of_request(request: Path):
    for d, root in paths.shared_locations():
        if request.parent == d / "writer-requests":
            return d, root
    return None


def write_writer_response(request: Path, results: List[Dict[str, Any]]) -> None:
    """Tray: answer a request in the writer-responses folder of the host folder
    it came from, then remove the request. Only for known, checked host folders."""
    request = Path(request)
    loc = _location_of_request(request)
    if loc is None or request.name.startswith(".") or not request.name.endswith(".json"):
        return
    d, root = loc
    rdir = d / "writer-responses"
    try:
        safefs.ensure_real_dir(rdir, root)
        safefs.write_file_nofollow(rdir / request.name, json.dumps({"results": results, "at": time.time()}), root=root, fsync=False)
        safefs.unlink_nofollow(request, root)
    except safefs.UnsafePathError:
        return


def take_writer_responses() -> List[Dict[str, Any]]:
    """Host: read and remove written answers, oldest first."""
    out = []
    for f in sorted((paths.data_dir() / "writer-responses").glob("*.json")):
        body = read_json(f)
        safefs.unlink_nofollow(f)
        if isinstance(body, dict) and isinstance(body.get("results"), list):
            out.append(body)
    return out


def write_writer_status(st: Dict[str, Any]) -> None:
    body = {**st, "at": time.time()}
    for d in paths.shared_dirs():
        _write_shared(d / "writer.json", body)


def read_writer_status(max_age: float = 600) -> Optional[Dict[str, Any]]:
    body = read_json(paths.data_dir() / "writer.json")
    if not isinstance(body, dict) or time.time() - float(body.get("at", 0)) > max_age:
        return None
    return body

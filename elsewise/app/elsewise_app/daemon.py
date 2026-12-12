# SPDX-License-Identifier: GPL-3.0-or-later
"""The tray app. Starts at login, shows status, and opens your browser (with
your normal profile) when it is closed, so the extension can run its
sessions. It never opens a browser while your battery is low (20% or less, unplugged) or on a metered
connection, outside the configured hours, or when the extension is not
answering (so a missing extension cannot make it relaunch in a loop).
"""
import datetime as dt
import logging
import logging.handlers
import os
import sys
import threading
import time
from dataclasses import dataclass, field
from typing import Any, Dict, Optional

from . import browsers, conditions, config, idle, ipc, paths, writer

HEARTBEAT_FRESH = 3 * 60  # seconds
LAUNCH_GRACE = 4 * 60  # time for the extension to say hello after a launch
MAX_FAILURES = 3

log = logging.getLogger("elsewise")
PKG = os.path.dirname(os.path.abspath(__file__))


def code_stamp(pkg: str = PKG) -> float:
    """Newest change time of the app's own .py files. When ./install.sh
    replaces them, the running tray app restarts itself so an update never
    leaves old code running (Alex 2026-12-05: a stale tray kept an old rule)."""
    try:
        return max(os.stat(os.path.join(pkg, f)).st_mtime for f in os.listdir(pkg) if f.endswith(".py"))
    except (OSError, ValueError):
        return 0.0


@dataclass
class LaunchState:
    launched_at: Optional[float] = None
    failures: int = 0
    backoff_until: float = 0.0
    failure_day: str = ""
    notes: Dict[str, Any] = field(default_factory=dict)


def decide(now: float, hour: int, heartbeat_age: float, browser_running: bool, cfg: Dict[str, Any],
           cond: Dict[str, bool], st: LaunchState, today: str) -> str:
    """Return one of: ok, launch, wait, outside_hours, resting, no_extension, gave_up, disabled."""
    if st.failure_day != today:
        st.failures, st.failure_day, st.backoff_until = 0, today, 0.0
    if heartbeat_age < HEARTBEAT_FRESH:
        st.launched_at = None
        st.failures = 0
        return "ok"
    if st.launched_at is not None:
        if now - st.launched_at < LAUNCH_GRACE:
            return "wait"
        # We opened the browser but the extension never answered.
        st.launched_at = None
        st.failures += 1
        st.backoff_until = now + 30 * 60 * st.failures
    if not cfg.get("launch_when_closed", True):
        return "disabled"
    if st.failures >= MAX_FAILURES:
        return "gave_up"
    if browser_running:
        # Browser is open but the extension is silent: not installed there,
        # turned off, or the host is not registered. Do not touch it.
        return "no_extension"
    lo, hi = cfg.get("launch_hours", [8, 23])
    if not (lo <= hour < hi):
        return "outside_hours"
    if cond.get("onBattery") or cond.get("metered"):
        return "resting"
    if now < st.backoff_until:
        return "wait"
    return "launch"


MESSAGES = {
    "ok": "Running",
    "launch": "Opening your browser for the next session",
    "wait": "Waiting for the extension",
    "outside_hours": "Resting outside active hours",
    "resting": "Resting (low battery or metered connection)",
    "no_extension": "The extension is not answering. Is it installed and turned on?",
    "gave_up": "The extension did not start after 3 tries today",
    "disabled": "Running (browser auto-open is off)",
}


def pick_browser(cfg: Dict[str, Any]) -> Optional[browsers.Browser]:
    if cfg.get("browser") not in (None, "", "auto"):
        return browsers.by_id(cfg["browser"])
    for bid in cfg.get("browsers") or []:
        b = browsers.by_id(bid)
        if b and b.find_command():
            return b
    found = browsers.installed()
    return found[0] if found else None


class Daemon:
    def __init__(self) -> None:
        self.state = LaunchState()
        self.status_text = "Starting"
        self.stop = threading.Event()
        self.on_change = lambda text: None

    def step(self) -> str:
        cfg = config.load()
        b = pick_browser(cfg)
        now = time.time()
        local = dt.datetime.now()
        hb = ipc.heartbeat_age(now)
        full = conditions.snapshot()
        ipc.write_conditions(full)  # for hosts inside a Flatpak sandbox
        cond = {"onBattery": full["onBattery"], "metered": full["metered"]}
        running = browsers.is_running(b) if b else False
        verdict = decide(now, local.hour, hb, running, cfg, cond, self.state, local.date().isoformat())
        if verdict == "launch" and b:
            if browsers.launch(b):
                self.state.launched_at = now
                log.info("opened %s", b.label)
            else:
                verdict = "no_extension"
        text = MESSAGES[verdict]
        st = ipc.read_status() or {}
        if verdict == "ok" and st.get("paused"):
            text = f"Paused: {st.get('pauseReason') or 'paused'}"
        elif verdict == "ok" and st.get("activity"):
            text = f"Running: {st['activity']}"
        if text != self.status_text:
            self.status_text = text
            self.on_change(text)
        return verdict

    def idle_loop(self) -> None:
        """Sandboxed (Flatpak) hosts can't read input idle time themselves, so
        the tray shares it once a second. Only the idle time, never keys."""
        while not self.stop.is_set():
            if len(paths.shared_dirs()) > 1:
                try:
                    ipc.write_idle(idle.input_idle_ms())
                except Exception:  # noqa: BLE001
                    log.exception("idle share failed")
                self.stop.wait(1)
            else:
                self.stop.wait(60)

    def writer_loop(self) -> None:
        """The on-device search writer answers the extension's requests here,
        off the main loop (a first download or a batch can take minutes)."""
        svc = writer.Service(log)
        while not self.stop.is_set():
            try:
                svc.step(config.load(), conditions.snapshot())
            except Exception:  # noqa: BLE001
                log.exception("writer step failed")
            self.stop.wait(60)

    def restart_if_updated(self, started: float) -> None:
        now = code_stamp()
        if started and now > started:
            log.info("app updated on disk, restarting")
            os.execv(sys.executable, [sys.executable, "-m", "elsewise_app", "run"])

    def loop(self) -> None:
        threading.Thread(target=self.idle_loop, daemon=True).start()
        threading.Thread(target=self.writer_loop, daemon=True).start()
        started = code_stamp()
        while not self.stop.is_set():
            self.restart_if_updated(started)
            try:
                self.step()
            except Exception:  # noqa: BLE001 - keep the tray alive
                log.exception("step failed")
            self.stop.wait(config.load().get("check_seconds", 60))


def setup_logging() -> None:
    handler = logging.handlers.RotatingFileHandler(paths.log_path(), maxBytes=512_000, backupCount=2)
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    log.addHandler(handler)
    log.setLevel(logging.INFO)


def run() -> None:
    setup_logging()
    d = Daemon()
    from . import tray

    tray.run(d)

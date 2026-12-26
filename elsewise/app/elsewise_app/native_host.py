# SPDX-License-Identifier: GPL-3.0-or-later
"""Native messaging host. The browser starts this when the extension
connects, and talks to it over stdin/stdout (4-byte length + JSON).

  extension -> host: hello, status, idle, write (sessions for the on-device writer)
  host -> extension: conditions (every 30 s), command (from the tray app),
                     writer (the writer's state), written (written searches)
"""
import json
import struct
import sys
import threading
import time
from typing import Any, BinaryIO, Dict, Optional

from . import conditions, idle, ipc, paths

CONDITIONS_EVERY = 30.0
COMMAND_POLL = 2.0


def read_message(stream: BinaryIO) -> Optional[Dict[str, Any]]:
    header = stream.read(4)
    if len(header) < 4:
        return None
    (length,) = struct.unpack("<I", header)
    if length > 1024 * 1024:
        raise ValueError("message too large")
    body = stream.read(length)
    if len(body) < length:
        return None
    return json.loads(body.decode("utf-8"))


def encode_message(msg: Dict[str, Any]) -> bytes:
    data = json.dumps(msg, separators=(",", ":")).encode("utf-8")
    return struct.pack("<I", len(data)) + data


def current_conditions() -> Dict[str, bool]:
    """Inside a Flatpak sandbox the host can't see battery, network or other
    apps, so it uses what the tray app shares. Otherwise it looks itself."""
    if paths.in_sandbox():
        shared = ipc.read_conditions()
        return shared if shared is not None else dict(conditions.UNKNOWN)
    return conditions.snapshot()


class Host:
    def __init__(self, inp: BinaryIO, out: BinaryIO) -> None:
        self.inp = inp
        self.out = out
        self.lock = threading.Lock()
        self.alive = True
        self.last_status: Dict[str, Any] = {}

    def send(self, msg: Dict[str, Any]) -> None:
        with self.lock:
            self.out.write(encode_message(msg))
            self.out.flush()

    def handle(self, msg: Dict[str, Any]) -> None:
        t = msg.get("type")
        if t == "hello":
            self.last_status = {"extensionVersion": msg.get("version"), "connectedAt": time.time()}
            ipc.write_status(self.last_status)
            self.send({"type": "conditions", **current_conditions()})
            self.send({"type": "writer", **(ipc.read_writer_status() or {"available": False, "state": "unknown"})})
        elif t == "idle":
            # Only how long since the last keyboard or mouse input; never which keys.
            ms = ipc.read_idle() if paths.in_sandbox() else idle.input_idle_ms()
            self.send({"type": "idle", "id": msg.get("id"), "ms": ms})
        elif t == "write":
            tasks = [x for x in msg.get("tasks") or [] if isinstance(x, dict)][:40]
            threads = [x for x in msg.get("threads") or [] if isinstance(x, dict)][:8]  # THREADS: whole plans, larger model
            if tasks or threads:
                ipc.write_writer_request({"tasks": tasks, "style": msg.get("style") or {}, **({"threads": threads} if threads else {})})
        elif t == "status":
            self.last_status.update({k: v for k, v in msg.items() if k != "type"})
            ipc.write_status(self.last_status)

    def reader(self) -> None:
        try:
            while self.alive:
                msg = read_message(self.inp)
                if msg is None:
                    break
                self.handle(msg)
        finally:
            self.alive = False

    def run(self) -> None:
        threading.Thread(target=self.reader, daemon=True).start()
        next_conditions = time.time() + CONDITIONS_EVERY
        while self.alive:
            for cmd in ipc.take_commands():
                self.send(cmd)
            for body in ipc.take_writer_responses():
                self.send({"type": "written", "results": body["results"]})
            if time.time() >= next_conditions:
                self.send({"type": "conditions", **current_conditions()})
                self.send({"type": "writer", **(ipc.read_writer_status() or {"available": False, "state": "unknown"})})
                ipc.write_status(self.last_status)  # heartbeat
                next_conditions = time.time() + CONDITIONS_EVERY
            time.sleep(COMMAND_POLL)


def main() -> None:
    Host(sys.stdin.buffer, sys.stdout.buffer).run()

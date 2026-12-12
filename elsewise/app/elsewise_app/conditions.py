# SPDX-License-Identifier: GPL-3.0-or-later
"""What the computer is doing right now, so the noise can rest.

Each check is best effort and returns False when it cannot tell, so a missing
tool never stops the noise by mistake. Linux is first-class; Windows and Mac
have the simpler checks.
"""
import glob
import os
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Dict, Optional, Tuple

from .paths import platform

SYS = Path(os.environ.get("ELSEWISE_SYSFS", "/sys"))
PROC = Path(os.environ.get("ELSEWISE_PROCFS", "/proc"))
# "Computer is busy" means sustained heavy load (a build, a game, a render),
# not the bursts right after boot or while apps open (Alex 2026-12-05: paused
# right after a reboot). Busy = average over the last CPU_WINDOW samples (one
# a minute from the tray app) above CPU_HIGH_PERCENT, never in the first
# BOOT_GRACE seconds after the computer starts.
CPU_HIGH_PERCENT = 85.0
CPU_WINDOW = 5
BOOT_GRACE = 10 * 60


def _read(p: Path) -> str:
    try:
        return p.read_text().strip()
    except OSError:
        return ""


def _run(cmd, timeout=3) -> str:
    if not shutil.which(cmd[0]):
        return ""
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout
    except (OSError, subprocess.SubprocessError):
        return ""


# ------------------------------------------------------------------ battery
# Noise rests only when the laptop is unplugged AND the battery is at or
# below this level (Alex, 2026-12-05: "I want to be able to use my portable
# laptop"). The key stays "onBattery" for compatibility; it means "low battery".
LOW_BATTERY_PCT = 20


def on_battery() -> bool:
    """True when running on a low battery (unplugged and <= LOW_BATTERY_PCT)."""
    p = platform()
    if p == "linux":
        return _linux_on_battery(SYS / "class" / "power_supply")
    if p == "windows":
        return _windows_on_battery()
    return _mac_low_battery(_run(["pmset", "-g", "batt"]))


def _mac_low_battery(out: str) -> bool:
    if "Battery Power" not in out:
        return False
    m = re.search(r"(\d+)%", out)
    return bool(m) and int(m.group(1)) <= LOW_BATTERY_PCT


def _linux_on_battery(root: Path) -> bool:
    low = False
    for supply in root.glob("*"):
        kind = _read(supply / "type")
        if kind == "Battery":
            if _read(supply / "scope") == "Device":
                continue  # a mouse or headset battery, not the computer's
            if _read(supply / "status") == "Discharging":
                cap = _read(supply / "capacity")
                # Unknown level: keep running rather than guess low.
                if cap.isdigit() and int(cap) <= LOW_BATTERY_PCT:
                    low = True
        elif kind in ("Mains", "USB", "USB_C", "USB_PD") and _read(supply / "online") == "1":
            return False
    return low


def _windows_on_battery() -> bool:
    try:
        import ctypes

        class SPS(ctypes.Structure):
            _fields_ = [("ACLineStatus", ctypes.c_byte), ("BatteryFlag", ctypes.c_byte), ("BatteryLifePercent", ctypes.c_byte),
                        ("SystemStatusFlag", ctypes.c_byte), ("BatteryLifeTime", ctypes.c_ulong), ("BatteryFullLifeTime", ctypes.c_ulong)]

        s = SPS()
        if ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(s)):
            pct = s.BatteryLifePercent & 0xFF  # 255 = unknown
            return s.ACLineStatus == 0 and pct <= LOW_BATTERY_PCT
    except Exception:  # noqa: BLE001 - best effort
        pass
    return False


# ------------------------------------------------------------------ network
def metered() -> bool:
    if platform() != "linux":
        return False
    out = _run(["nmcli", "-t", "-f", "GENERAL.STATE,GENERAL.METERED", "device", "show"])
    return parse_nmcli_metered(out)


def parse_nmcli_metered(out: str) -> bool:
    """True if any connected device is metered ('yes' or 'yes (guessed)')."""
    state = ""
    for line in out.splitlines():
        if line.startswith("GENERAL.STATE:"):
            state = line.split(":", 1)[1]
        elif line.startswith("GENERAL.METERED:"):
            val = line.split(":", 1)[1].strip().lower()
            if "connected" in state and "disconnected" not in state and val.startswith("yes"):
                return True
    return False


# ------------------------------------------------------------------ cpu
class CpuSampler:
    """Busy share of all CPUs between two calls (Linux /proc/stat)."""

    def __init__(self) -> None:
        self.prev: Optional[Tuple[int, int]] = None

    def _snap(self) -> Optional[Tuple[int, int]]:
        line = _read(PROC / "stat").splitlines()[:1]
        if not line or not line[0].startswith("cpu "):
            return None
        nums = [int(x) for x in line[0].split()[1:]]
        idle = nums[3] + (nums[4] if len(nums) > 4 else 0)
        return idle, sum(nums)

    def percent(self) -> Optional[float]:
        snap = self._snap()
        if snap is None:
            try:
                return min(100.0, os.getloadavg()[0] / (os.cpu_count() or 1) * 100)
            except (OSError, AttributeError):
                return None
        if self.prev is None:
            self.prev = snap
            time.sleep(0.5)
            snap = self._snap()
        idle0, total0 = self.prev
        idle1, total1 = snap
        self.prev = snap
        dt = total1 - total0
        return None if dt <= 0 else 100.0 * (1 - (idle1 - idle0) / dt)


# ------------------------------------------------------------------ calls
def mic_in_use() -> bool:
    """A capture stream is running on any sound card (a call, usually)."""
    if platform() != "linux":
        return False
    for status in glob.glob(str(PROC / "asound" / "card*" / "pcm*c" / "sub*" / "status")):
        if "RUNNING" in _read(Path(status)):
            return True
    return False


# ------------------------------------------------------------------ fullscreen
def fullscreen_app() -> bool:
    """X11 only (Wayland does not let apps ask this; returns False there)."""
    if platform() != "linux" or not os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"):
        return False
    active = _run(["xprop", "-root", "_NET_ACTIVE_WINDOW"])
    if "#" not in active:
        return False
    wid = active.split("#", 1)[1].strip().split(",")[0]
    if not wid or wid == "0x0":
        return False
    return "_NET_WM_STATE_FULLSCREEN" in _run(["xprop", "-id", wid, "_NET_WM_STATE"])


_cpu = CpuSampler()
_cpu_recent: list = []


def uptime_seconds() -> Optional[float]:
    try:
        return float(_read(PROC / "uptime").split()[0])
    except (ValueError, IndexError):
        return None


def cpu_busy(sample: Optional[float], recent: list, uptime: Optional[float]) -> bool:
    """Sustained load: a full window of samples averaging above the limit."""
    if sample is not None:
        recent.append(sample)
        del recent[:-CPU_WINDOW]
    if uptime is not None and uptime < BOOT_GRACE:
        return False
    return len(recent) >= CPU_WINDOW and sum(recent) / len(recent) > CPU_HIGH_PERCENT


UNKNOWN = {"onBattery": False, "metered": False, "cpuHigh": False, "fullscreen": False, "inCall": False}


def snapshot() -> Dict[str, bool]:
    fake = os.environ.get("ELSEWISE_FAKE_CONDITIONS")  # used by the end-to-end test
    if fake:
        import json

        return {k: bool(v) for k, v in json.loads(fake).items()}
    cpu = _cpu.percent()
    return {
        "onBattery": on_battery(),
        "metered": metered(),
        "cpuHigh": cpu_busy(cpu, _cpu_recent, uptime_seconds()),
        "fullscreen": fullscreen_app(),
        "inCall": mic_in_use(),
    }

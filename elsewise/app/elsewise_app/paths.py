# SPDX-License-Identifier: GPL-3.0-or-later
"""Where Elsewise keeps its files on each platform."""
import os
import sys
from pathlib import Path


def platform() -> str:
    if sys.platform.startswith("win"):
        return "windows"
    if sys.platform == "darwin":
        return "mac"
    return "linux"


def data_dir() -> Path:
    p = platform()
    if p == "windows":
        base = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local")) / "Elsewise"
    elif p == "mac":
        base = Path.home() / "Library" / "Application Support" / "Elsewise"
    else:
        base = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share")) / "elsewise"
    override = os.environ.get("ELSEWISE_HOME")
    path = Path(override) if override else base
    path.mkdir(parents=True, exist_ok=True)
    return path


def config_path() -> Path:
    return data_dir() / "config.json"


def status_path() -> Path:
    return data_dir() / "status.json"


def commands_dir() -> Path:
    d = data_dir() / "commands"
    d.mkdir(parents=True, exist_ok=True)
    return d


def log_path() -> Path:
    return data_dir() / "app.log"


FLATPAK_IDS = ["com.google.Chrome", "org.chromium.Chromium", "com.brave.Browser", "com.microsoft.Edge", "org.mozilla.firefox"]


def in_sandbox() -> bool:
    """True when this process is the native host running inside a Flatpak browser."""
    return os.environ.get("ELSEWISE_SANDBOX") == "1"


def flatpak_state_dir(flatpak_root: Path) -> Path:
    """Folder inside a Flatpak browser's own area that both the sandboxed host
    and the tray app can reach. The sandbox sees it at the same path."""
    return flatpak_root / "data" / "elsewise" / "state"


def shared_dirs() -> list:
    """Every folder a native host may be using: ours, plus one per Flatpak
    browser that has Elsewise installed. The sandboxed host only knows its own."""
    dirs = [data_dir()]
    if in_sandbox() or platform() != "linux":
        return dirs
    for fid in FLATPAK_IDS:
        d = flatpak_state_dir(Path.home() / ".var" / "app" / fid)
        if d.is_dir():
            dirs.append(d)
    return dirs

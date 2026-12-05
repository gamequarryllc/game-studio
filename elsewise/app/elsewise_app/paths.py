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

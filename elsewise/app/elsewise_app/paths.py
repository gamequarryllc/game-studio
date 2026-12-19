# SPDX-License-Identifier: GPL-3.0-or-later
"""Where Elsewise keeps its files on each platform."""
import logging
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


_refused: set = set()


def flatpak_roots() -> list:
    """~/.var/app/<id> for every Flatpak browser we know."""
    return [Path.home() / ".var" / "app" / fid for fid in FLATPAK_IDS]


def shared_locations() -> list:
    """(folder, trusted root) for every folder a native host may be using: ours,
    plus one per Flatpak browser that has Elsewise installed. The sandboxed host
    only knows its own. A Flatpak's folder can be changed from inside its
    sandbox, so it is only used if it and every folder between it and the
    Flatpak's own root are real folders of ours (no symlinks)."""
    from . import safefs

    d = data_dir()
    out = [(d, d)]
    if in_sandbox() or platform() != "linux":
        return out
    for root in flatpak_roots():
        d = flatpak_state_dir(root)
        if not os.path.lexists(d):
            continue
        if safefs.is_real_dir(d, root):
            out.append((d, root))
        elif d not in _refused:
            _refused.add(d)
            logging.getLogger("elsewise").warning("ignoring %s: it, or a folder above it, is a symlink or not ours", d)
    return out


def shared_dirs() -> list:
    return [d for d, _ in shared_locations()]


def trusted_root(path: Path) -> Path:
    """The folder from which `path` must be reached without following symlinks:
    the Flatpak's own root for a file in a Flatpak's area, else its own folder."""
    path = Path(path)
    if not in_sandbox():
        for root in flatpak_roots():
            try:
                path.relative_to(root)
            except ValueError:
                continue
            return root
    return path.parent

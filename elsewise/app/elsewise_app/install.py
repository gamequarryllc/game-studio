# SPDX-License-Identifier: GPL-3.0-or-later
"""Register the native messaging host with each browser and turn on the
login item. Run: python3 -m elsewise_app install [--browser chrome ...]"""
import json
import os
import shutil
import stat
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, Optional

from . import CHROME_EXTENSION_IDS, FIREFOX_EXTENSION_ID, NATIVE_HOST_NAME, autostart, browsers, config, paths
from .paths import platform


def host_manifest(kind: str, host_path: str, extra_chrome_ids: Optional[List[str]] = None) -> Dict:
    m = {"name": NATIVE_HOST_NAME, "description": "Elsewise background app", "path": host_path, "type": "stdio"}
    if kind == "firefox":
        m["allowed_extensions"] = [FIREFOX_EXTENSION_ID]
    else:
        ids = CHROME_EXTENSION_IDS + list(extra_chrome_ids or [])
        m["allowed_origins"] = [f"chrome-extension://{i}/" for i in ids]
    return m


def write_host_launcher(pythonpath: str) -> Path:
    """The browser runs this file to start the host."""
    d = paths.data_dir()
    if platform() == "windows":
        p = d / "elsewise-native-host.bat"
        p.write_text(f'@echo off\r\nset PYTHONPATH={pythonpath}\r\n"{sys.executable}" -m elsewise_app native-host %*\r\n')
    else:
        p = d / "elsewise-native-host"
        p.write_text(f'#!/bin/sh\nPYTHONPATH="{pythonpath}" exec "{sys.executable}" -m elsewise_app native-host "$@"\n')
        p.chmod(p.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return p


def register(b: browsers.Browser, launcher: Path, extra_chrome_ids: Optional[List[str]] = None) -> List[str]:
    manifest = host_manifest(b.kind, str(launcher), extra_chrome_ids)
    written = []
    p = platform()
    if p == "windows":
        import winreg  # type: ignore

        mpath = paths.data_dir() / f"{NATIVE_HOST_NAME}.{b.id}.json"
        mpath.write_text(json.dumps(manifest, indent=2))
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, f"{b.windows_reg}\\{NATIVE_HOST_NAME}") as k:
            winreg.SetValueEx(k, "", 0, winreg.REG_SZ, str(mpath))
        written.append(str(mpath))
        return written
    for d in b.native_dirs.get(p, []):
        d.mkdir(parents=True, exist_ok=True)
        f = d / f"{NATIVE_HOST_NAME}.json"
        f.write_text(json.dumps(manifest, indent=2))
        written.append(str(f))
    return written


FLATPAK_LAUNCHER = "elsewise-native-host-flatpak"


def copy_app(dest: Path) -> None:
    """Put a copy of the app's Python code where a sandboxed browser can read it."""
    src = Path(__file__).resolve().parent
    target = dest / "elsewise_app"
    if target.exists():
        shutil.rmtree(target)
    shutil.copytree(src, target, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))


def flatpak_shim(state: Path, app: Path, launcher: Path) -> str:
    return (
        "#!/bin/sh\n"
        "# Elsewise native host for a Flatpak browser. It runs inside the\n"
        "# browser's sandbox with the sandbox's own Python, and talks to the tray\n"
        "# app through files in this folder, so the browser needs no extra\n"
        "# permissions.\n"
        "if command -v python3 >/dev/null 2>&1; then\n"
        f'  ELSEWISE_SANDBOX=1 ELSEWISE_HOME="{state}" PYTHONPATH="{app}" exec python3 -m elsewise_app native-host "$@"\n'
        "fi\n"
        "# No Python in this sandbox: start the host outside it. That only works\n"
        "# if you have given the browser the org.freedesktop.Flatpak permission.\n"
        f'exec flatpak-spawn --host "{launcher}" "$@"\n'
    )


def sandbox_has_python(b: browsers.Browser) -> Optional[bool]:
    """Ask the Flatpak runtime whether it ships Python 3 (the usual Flathub
    runtime does). None if we can't tell."""
    if not shutil.which("flatpak"):
        return None
    try:
        r = subprocess.run(["flatpak", "run", "--command=python3", b.flatpak_id, "--version"],
                           capture_output=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return None
    return r.returncode == 0


def register_flatpak(b: browsers.Browser, launcher: Path, extra_chrome_ids: Optional[List[str]] = None) -> List[str]:
    """A Flatpak browser is sandboxed: it reads host registrations from its own
    folder and runs the host inside its sandbox, where it can only see that
    folder. So we put a copy of the host's code there, plus a state folder
    that the tray app also watches (paths.shared_dirs)."""
    root = b.flatpak_dir()
    if not root or not b.flatpak_native_dir:
        return []
    inner = root / "data" / "elsewise"
    app = inner / "app"
    state = paths.flatpak_state_dir(root)
    app.mkdir(parents=True, exist_ok=True)
    (state / "commands").mkdir(parents=True, exist_ok=True)
    copy_app(app)
    shim = inner / FLATPAK_LAUNCHER
    shim.write_text(flatpak_shim(state, app, launcher))
    shim.chmod(shim.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    d = root / b.flatpak_native_dir
    d.mkdir(parents=True, exist_ok=True)
    f = d / f"{NATIVE_HOST_NAME}.json"
    f.write_text(json.dumps(host_manifest(b.kind, str(shim), extra_chrome_ids), indent=2))
    return [str(f)]


def unregister(b: browsers.Browser) -> None:
    for d in b.native_dirs.get(platform(), []):
        (d / f"{NATIVE_HOST_NAME}.json").unlink(missing_ok=True)
    root = b.flatpak_dir()
    if root and b.flatpak_native_dir:
        (root / b.flatpak_native_dir / f"{NATIVE_HOST_NAME}.json").unlink(missing_ok=True)
        shutil.rmtree(root / "data" / "elsewise", ignore_errors=True)


def install(selected: Optional[List[str]] = None, extra_chrome_ids: Optional[List[str]] = None, with_autostart: bool = True) -> Dict:
    pythonpath = str(Path(__file__).resolve().parent.parent)
    launcher = write_host_launcher(pythonpath)
    targets = [browsers.by_id(i) for i in selected] if selected else [b for b in browsers.BROWSERS if b.find_command() or b.flatpak_dir()]
    targets = [t for t in targets if t]
    if not targets:  # nothing found: register for all, harmless
        targets = list(browsers.BROWSERS)
    report = {"launcher": str(launcher), "browsers": {}, "autostart": None, "flatpak": []}
    for b in targets:
        report["browsers"][b.id] = register(b, launcher, extra_chrome_ids)
        flat = register_flatpak(b, launcher, extra_chrome_ids)
        if flat:
            report["browsers"][f"{b.id} (flatpak)"] = flat
            report["flatpak"].append({"id": b.flatpak_id, "python": sandbox_has_python(b)})
    cfg = config.load()
    cfg["browsers"] = [b.id for b in targets]
    config.save(cfg)
    if with_autostart:
        report["autostart"] = autostart.enable(pythonpath)
    return report


def uninstall() -> None:
    for b in browsers.BROWSERS:
        unregister(b)
    autostart.disable()

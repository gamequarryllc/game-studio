# SPDX-License-Identifier: GPL-3.0-or-later
"""Register the native messaging host with each browser and turn on the
login item. Run: python3 -m elsewise_app install [--browser chrome ...]"""
import json
import os
import stat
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


def flatpak_override_command(b: browsers.Browser) -> str:
    return f"flatpak override --user --talk-name=org.freedesktop.Flatpak {b.flatpak_id}"


def register_flatpak(b: browsers.Browser, launcher: Path, extra_chrome_ids: Optional[List[str]] = None) -> List[str]:
    """A Flatpak browser is sandboxed: it reads host registrations from its own
    folder and can only start programs outside the sandbox through
    flatpak-spawn --host. We put a small launcher inside its folder that does
    exactly that, and register it there. (The browser also needs permission
    to use flatpak-spawn; see flatpak_override_command.)"""
    root = b.flatpak_dir()
    if not root or not b.flatpak_native_dir:
        return []
    inner = root / "data" / "elsewise"
    inner.mkdir(parents=True, exist_ok=True)
    shim = inner / FLATPAK_LAUNCHER
    shim.write_text(f'#!/bin/sh\nexec flatpak-spawn --host "{launcher}" "$@"\n')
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
        (root / "data" / "elsewise" / FLATPAK_LAUNCHER).unlink(missing_ok=True)


def install(selected: Optional[List[str]] = None, extra_chrome_ids: Optional[List[str]] = None, with_autostart: bool = True) -> Dict:
    pythonpath = str(Path(__file__).resolve().parent.parent)
    launcher = write_host_launcher(pythonpath)
    targets = [browsers.by_id(i) for i in selected] if selected else [b for b in browsers.BROWSERS if b.find_command() or b.flatpak_dir()]
    targets = [t for t in targets if t]
    if not targets:  # nothing found: register for all, harmless
        targets = list(browsers.BROWSERS)
    report = {"launcher": str(launcher), "browsers": {}, "autostart": None, "flatpak_commands": []}
    for b in targets:
        report["browsers"][b.id] = register(b, launcher, extra_chrome_ids)
        flat = register_flatpak(b, launcher, extra_chrome_ids)
        if flat:
            report["browsers"][f"{b.id} (flatpak)"] = flat
            report["flatpak_commands"].append(flatpak_override_command(b))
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

# SPDX-License-Identifier: GPL-3.0-or-later
"""Supported browsers: how to find them, start them and register the host."""
import os
import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional

from .paths import platform

HOME = Path.home()


@dataclass
class Browser:
    id: str
    label: str
    kind: str  # "chromium" or "firefox"
    linux_cmds: List[str]
    process_names: List[str]
    native_dirs: Dict[str, List[Path]]
    windows_reg: Optional[str] = None  # registry path for native hosts
    mac_app: Optional[str] = None
    windows_exe: List[str] = field(default_factory=list)
    flatpak_id: Optional[str] = None
    flatpak_native_dir: Optional[str] = None  # inside ~/.var/app/<id>/

    def flatpak_dir(self) -> Optional[Path]:
        """The Flatpak's own folder, if this browser is installed as a Flatpak."""
        if platform() != "linux" or not self.flatpak_id:
            return None
        d = HOME / ".var" / "app" / self.flatpak_id
        return d if d.is_dir() else None

    def find_command(self) -> Optional[List[str]]:
        p = platform()
        if p == "linux":
            for c in self.linux_cmds:
                if shutil.which(c):
                    return [c]
            for c in self.linux_cmds:  # Flatpak
                fp = {"google-chrome": "com.google.Chrome", "chromium": "org.chromium.Chromium", "brave-browser": "com.brave.Browser", "firefox": "org.mozilla.firefox", "microsoft-edge": "com.microsoft.Edge"}.get(c)
                if fp and shutil.which("flatpak") and subprocess.run(["flatpak", "info", fp], capture_output=True).returncode == 0:
                    return ["flatpak", "run", fp]
            return None
        if p == "mac":
            return ["open", "-a", self.mac_app] if self.mac_app and Path(f"/Applications/{self.mac_app}.app").exists() else None
        for exe in self.windows_exe:
            path = Path(os.path.expandvars(exe))
            if path.exists():
                return [str(path)]
        return None

    def launch_args(self, chrome_ids: Optional[List[str]] = None, profile: Optional[str] = None) -> List[str]:
        # Chromium browsers open straight onto the extension's own idle page,
        # and the extension adopts that window as its noise window, so the
        # app never opens a window of yours. Firefox gives extensions a random
        # address per install, so it simply starts as usual.
        # Without a profile Chromium opens the profile used last, which may
        # be someone else's or one without Elsewise, so name the profile
        # Elsewise runs in when we know it.
        if self.kind == "chromium" and chrome_ids:
            pre = [f"--profile-directory={profile}"] if profile else []
            return pre + [f"chrome-extension://{chrome_ids[0]}/ui/idle.html"]
        return []

    def user_data_dir(self, flatpak: bool = False) -> Optional[Path]:
        """Where this Chromium browser keeps its profiles."""
        if self.kind != "chromium":
            return None
        p = platform()
        if p == "linux":
            rel = _LINUX_DATA.get(self.id)
            if not rel:
                return None
            if flatpak and self.flatpak_id:
                return HOME / ".var" / "app" / self.flatpak_id / "config" / rel
            return _cfg(rel)
        if p == "mac":
            rel = _MAC_DATA.get(self.id)
            return MAC_SUPPORT / rel if rel else None
        rel = _WIN_DATA.get(self.id)
        local = os.environ.get("LOCALAPPDATA")
        return Path(local) / rel if rel and local else None


_LINUX_DATA = {"chrome": "google-chrome", "chromium": "chromium", "brave": "BraveSoftware/Brave-Browser", "edge": "microsoft-edge"}
_MAC_DATA = {"chrome": "Google/Chrome", "chromium": "Chromium", "brave": "BraveSoftware/Brave-Browser", "edge": "Microsoft Edge"}
_WIN_DATA = {"chrome": r"Google\Chrome\User Data", "chromium": r"Chromium\User Data", "brave": r"BraveSoftware\Brave-Browser\User Data", "edge": r"Microsoft\Edge\User Data"}


def extension_profile(data_dir: Optional[Path], chrome_ids: List[str]) -> Optional[str]:
    """The profile folder (e.g. "Default", "Profile 2") where Elsewise runs.

    The extension keeps its state in chrome.storage.local, which Chromium
    stores per profile under "Local Extension Settings/<extension id>". If
    more than one profile has it, the one written most recently wins. None
    when nothing is found, and the browser then opens as before.
    """
    if not data_dir or not chrome_ids:
        return None
    best, best_t = None, -1.0
    try:
        profiles = [d for d in data_dir.iterdir() if d.is_dir()]
    except OSError:
        return None
    for prof in profiles:
        if prof.name in ("Guest Profile", "System Profile"):
            continue
        for ext_id in chrome_ids:
            store = prof / "Local Extension Settings" / ext_id
            try:
                if not store.is_dir():
                    continue
                t = max([store.stat().st_mtime] + [f.stat().st_mtime for f in store.iterdir()])
            except OSError:
                continue
            if t > best_t:
                best, best_t = prof.name, t
    return best


def _cfg(*parts: str) -> Path:
    return Path(os.environ.get("XDG_CONFIG_HOME", HOME / ".config")).joinpath(*parts)


MAC_SUPPORT = HOME / "Library" / "Application Support"

BROWSERS: List[Browser] = [
    Browser("chrome", "Google Chrome", "chromium", ["google-chrome", "google-chrome-stable"], ["chrome", "google-chrome"],
            {"linux": [_cfg("google-chrome", "NativeMessagingHosts")], "mac": [MAC_SUPPORT / "Google" / "Chrome" / "NativeMessagingHosts"]},
            r"Software\Google\Chrome\NativeMessagingHosts", "Google Chrome",
            [r"%ProgramFiles%\Google\Chrome\Application\chrome.exe", r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"],
            "com.google.Chrome", "config/google-chrome/NativeMessagingHosts"),
    Browser("chromium", "Chromium", "chromium", ["chromium", "chromium-browser"], ["chromium", "chromium-browser"],
            {"linux": [_cfg("chromium", "NativeMessagingHosts")], "mac": [MAC_SUPPORT / "Chromium" / "NativeMessagingHosts"]},
            r"Software\Chromium\NativeMessagingHosts", "Chromium", [], "org.chromium.Chromium", "config/chromium/NativeMessagingHosts"),
    Browser("brave", "Brave", "chromium", ["brave-browser", "brave"], ["brave", "brave-browser"],
            {"linux": [_cfg("BraveSoftware", "Brave-Browser", "NativeMessagingHosts")], "mac": [MAC_SUPPORT / "BraveSoftware" / "Brave-Browser" / "NativeMessagingHosts"]},
            r"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts", "Brave Browser",
            [r"%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe"],
            "com.brave.Browser", "config/BraveSoftware/Brave-Browser/NativeMessagingHosts"),
    Browser("edge", "Microsoft Edge", "chromium", ["microsoft-edge", "microsoft-edge-stable"], ["msedge", "microsoft-edge"],
            {"linux": [_cfg("microsoft-edge", "NativeMessagingHosts")], "mac": [MAC_SUPPORT / "Microsoft Edge" / "NativeMessagingHosts"]},
            r"Software\Microsoft\Edge\NativeMessagingHosts", "Microsoft Edge",
            [r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"],
            "com.microsoft.Edge", "config/microsoft-edge/NativeMessagingHosts"),
    Browser("firefox", "Firefox", "firefox", ["firefox", "firefox-esr"], ["firefox", "firefox-esr", "firefox-bin"],
            {"linux": [HOME / ".mozilla" / "native-messaging-hosts"], "mac": [MAC_SUPPORT / "Mozilla" / "NativeMessagingHosts"]},
            r"Software\Mozilla\NativeMessagingHosts", "Firefox",
            [r"%ProgramFiles%\Mozilla Firefox\firefox.exe"],
            "org.mozilla.firefox", ".mozilla/native-messaging-hosts"),
]


def by_id(bid: str) -> Optional[Browser]:
    return next((b for b in BROWSERS if b.id == bid), None)


def installed() -> List[Browser]:
    return [b for b in BROWSERS if b.find_command()]


def running_process_names() -> List[str]:
    try:
        import psutil  # type: ignore

        return [(p.info.get("name") or "").lower() for p in psutil.process_iter(["name"])]
    except ImportError:
        pass
    p = platform()
    if p == "linux":
        names = []
        for comm in Path("/proc").glob("[0-9]*/comm"):
            try:
                names.append(comm.read_text().strip().lower())
            except OSError:
                pass
        return names
    if p == "windows":
        out = subprocess.run(["tasklist", "/fo", "csv", "/nh"], capture_output=True, text=True).stdout
        return [line.split(",")[0].strip('"').lower().removesuffix(".exe") for line in out.splitlines() if line]
    out = subprocess.run(["ps", "-axco", "command"], capture_output=True, text=True).stdout
    return [x.strip().lower() for x in out.splitlines()]


def is_running(b: Browser, names: Optional[List[str]] = None) -> bool:
    names = names if names is not None else running_process_names()
    # /proc/<pid>/comm is cut to 15 characters
    return any(n == pn or n == pn[:15] for n in names for pn in b.process_names)


def launch(b: Browser, chrome_ids: Optional[List[str]] = None) -> bool:
    cmd = b.find_command()
    if not cmd:
        return False
    if chrome_ids is None:
        from . import CHROME_EXTENSION_IDS

        chrome_ids = CHROME_EXTENSION_IDS
    profile = extension_profile(b.user_data_dir(flatpak=cmd[0] == "flatpak"), chrome_ids) if b.kind == "chromium" else None
    args = b.launch_args(chrome_ids, profile)
    if cmd[0] == "open":  # mac
        cmd = cmd + (["--args"] + args if args else [])
    else:
        cmd = cmd + args
    kwargs = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "stdin": subprocess.DEVNULL}
    if platform() == "windows":
        kwargs["creationflags"] = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    try:
        subprocess.Popen(cmd, **kwargs)  # noqa: S603 - fixed command list
        return True
    except OSError:
        return False

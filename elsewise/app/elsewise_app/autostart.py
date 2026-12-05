# SPDX-License-Identifier: GPL-3.0-or-later
"""Start the tray app at login on Linux, Windows and Mac."""
import sys
from pathlib import Path
from typing import List

from .paths import platform

APP_ID = "elsewise"


def command(python: str = sys.executable) -> List[str]:
    return [python, "-m", "elsewise_app", "run"]


def linux_desktop_entry(cmd: List[str], pythonpath: str) -> str:
    exec_line = " ".join(f'"{c}"' if " " in c else c for c in cmd)
    return (
        "[Desktop Entry]\n"
        "Type=Application\n"
        "Name=Elsewise\n"
        "Comment=Background app for Elsewise\n"
        f"Exec=env PYTHONPATH={pythonpath} {exec_line}\n"
        "X-GNOME-Autostart-enabled=true\n"
        "X-GNOME-Autostart-Delay=20\n"
        "NoDisplay=true\n"
        "Terminal=false\n"
    )


def mac_plist(cmd: List[str], pythonpath: str) -> str:
    args = "".join(f"    <string>{c}</string>\n" for c in cmd)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
        '<plist version="1.0"><dict>\n'
        "  <key>Label</key><string>app.elsewise</string>\n"
        f"  <key>ProgramArguments</key><array>\n{args}  </array>\n"
        f"  <key>EnvironmentVariables</key><dict><key>PYTHONPATH</key><string>{pythonpath}</string></dict>\n"
        "  <key>RunAtLoad</key><true/>\n"
        "</dict></plist>\n"
    )


def linux_path() -> Path:
    return Path.home() / ".config" / "autostart" / f"{APP_ID}.desktop"


def mac_path() -> Path:
    return Path.home() / "Library" / "LaunchAgents" / "app.elsewise.plist"


def enable(pythonpath: str) -> str:
    cmd = command()
    p = platform()
    if p == "linux":
        path = linux_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(linux_desktop_entry(cmd, pythonpath))
        return str(path)
    if p == "mac":
        path = mac_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(mac_plist(cmd, pythonpath))
        return str(path)
    import winreg  # type: ignore

    pyw = Path(sys.executable).with_name("pythonw.exe")
    exe = str(pyw if pyw.exists() else sys.executable)
    value = f'cmd /c "set PYTHONPATH={pythonpath}&& "{exe}" -m elsewise_app run"'
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", 0, winreg.KEY_SET_VALUE) as k:
        winreg.SetValueEx(k, "Elsewise", 0, winreg.REG_SZ, value)
    return r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run\Elsewise"


def disable() -> None:
    p = platform()
    if p == "linux":
        linux_path().unlink(missing_ok=True)
    elif p == "mac":
        mac_path().unlink(missing_ok=True)
    else:
        import winreg  # type: ignore

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run", 0, winreg.KEY_SET_VALUE) as k:
                winreg.DeleteValue(k, "Elsewise")
        except OSError:
            pass

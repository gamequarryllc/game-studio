"""How long since the user last touched the keyboard or mouse, in ms.

Used for one thing: a persona holds its typing until the user has been
still for a few seconds, so two people never seem to type on one account at
the same moment (red team finding 9). Nothing is recorded or sent; only the
idle time is read, never which keys.

Methods, first that works wins:
  X11       XScreenSaverQueryInfo (libXss), the standard idle counter
  GNOME     org.gnome.Mutter.IdleMonitor over D-Bus (also on Wayland)
  Windows   GetLastInputInfo
Returns None when none works (for example some Wayland desktops); the
extension then skips the pause instead of guessing.
"""
import ctypes
import ctypes.util
import os
import re
import subprocess
import sys
from typing import Optional

_method = None  # cached once a method works: 'x11' | 'gnome' | 'win' | 'none'


class _XSSInfo(ctypes.Structure):
    _fields_ = [("window", ctypes.c_ulong), ("state", ctypes.c_int), ("kind", ctypes.c_int),
                ("til_or_since", ctypes.c_ulong), ("idle", ctypes.c_ulong), ("eventMask", ctypes.c_ulong)]


_x = None


def _x11() -> Optional[int]:
    global _x
    if not os.environ.get("DISPLAY") or os.environ.get("XDG_SESSION_TYPE") == "wayland":
        return None
    try:
        if _x is None:
            xlib = ctypes.cdll.LoadLibrary(ctypes.util.find_library("X11") or "libX11.so.6")
            xss = ctypes.cdll.LoadLibrary(ctypes.util.find_library("Xss") or "libXss.so.1")
            xlib.XOpenDisplay.restype = ctypes.c_void_p
            xlib.XDefaultRootWindow.restype = ctypes.c_ulong
            xlib.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
            xss.XScreenSaverAllocInfo.restype = ctypes.POINTER(_XSSInfo)
            xss.XScreenSaverQueryInfo.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.POINTER(_XSSInfo)]
            dpy = xlib.XOpenDisplay(None)
            if not dpy:
                return None
            _x = (xlib, xss, dpy, xss.XScreenSaverAllocInfo())
        xlib, xss, dpy, info = _x
        if not xss.XScreenSaverQueryInfo(dpy, xlib.XDefaultRootWindow(dpy), info):
            return None
        return int(info.contents.idle)
    except (OSError, AttributeError):
        return None


def parse_gdbus_uint64(out: str) -> Optional[int]:
    m = re.search(r"uint64\s+(\d+)", out)
    return int(m.group(1)) if m else None


def _gnome() -> Optional[int]:
    try:
        out = subprocess.run(
            ["gdbus", "call", "--session", "--dest", "org.gnome.Mutter.IdleMonitor", "--object-path",
             "/org/gnome/Mutter/IdleMonitor/Core", "--method", "org.gnome.Mutter.IdleMonitor.GetIdletime"],
            capture_output=True, text=True, timeout=1,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        return None
    return parse_gdbus_uint64(out)


def _win() -> Optional[int]:
    if sys.platform != "win32":
        return None

    class LASTINPUTINFO(ctypes.Structure):
        _fields_ = [("cbSize", ctypes.c_uint), ("dwTime", ctypes.c_uint)]

    li = LASTINPUTINFO(ctypes.sizeof(LASTINPUTINFO), 0)
    if not ctypes.windll.user32.GetLastInputInfo(ctypes.byref(li)):  # type: ignore[attr-defined]
        return None
    return int(ctypes.windll.kernel32.GetTickCount() - li.dwTime)  # type: ignore[attr-defined]


_METHODS = {"x11": _x11, "gnome": _gnome, "win": _win}


def input_idle_ms() -> Optional[int]:
    global _method
    if _method == "none":
        return None
    if _method:
        return _METHODS[_method]()
    for name, fn in _METHODS.items():
        v = fn()
        if v is not None:
            _method = name
            return v
    _method = "none"
    return None


def method() -> str:
    return _method or "unknown"

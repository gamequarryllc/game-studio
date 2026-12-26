# SPDX-License-Identifier: GPL-3.0-or-later
"""Tray icon. Uses pystray when it is installed; otherwise runs without an
icon (the app still works, you just cannot see it)."""
import logging
import threading

from . import browsers, config, ipc

log = logging.getLogger("elsewise")


def _icon_image():
    from PIL import Image, ImageDraw  # type: ignore

    s = 64
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=16, fill=(15, 110, 90, 255))
    r = 13
    for cx, cy in ((23, 26), (41, 26)):
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(159, 211, 195, 255), width=4)
    d.ellipse([32 - r, 40 - r, 32 + r, 40 + r], fill=(255, 255, 255, 255))
    return im


def run(daemon) -> None:
    try:
        import pystray  # type: ignore
    except Exception:  # noqa: BLE001 - no tray library or no display
        log.info("pystray not available; running without a tray icon")
        daemon.loop()
        return

    def open_browser_now(icon, item):
        b = __import__("elsewise_app.daemon", fromlist=["pick_browser"]).pick_browser(config.load())
        if b and not browsers.is_running(b):
            browsers.launch(b)

    menu = pystray.Menu(
        pystray.MenuItem(lambda item: daemon.status_text, None, enabled=False),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Open dashboard", lambda i, it: ipc.send_command("open-dashboard")),
        pystray.MenuItem("Pause for 1 hour", lambda i, it: ipc.send_command("pause", minutes=60)),
        pystray.MenuItem("Resume", lambda i, it: ipc.send_command("resume")),
        pystray.MenuItem("Open browser now", open_browser_now),
        pystray.Menu.SEPARATOR,
        pystray.MenuItem("Quit", lambda icon, it: (daemon.stop.set(), icon.stop())),
    )
    icon = pystray.Icon("elsewise", _icon_image(), "Elsewise", menu)

    def changed(text):
        icon.title = f"Elsewise: {text}"
        try:
            icon.update_menu()
        except Exception:  # noqa: BLE001
            pass

    daemon.on_change = changed
    threading.Thread(target=daemon.loop, daemon=True).start()
    icon.run()

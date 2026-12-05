#!/bin/sh
# Elsewise installer for Linux (Windows and Mac installers come later).
# Copies the extension and the background app to ~/.local/share/elsewise,
# registers the app with your browsers and turns on start-at-login.
# SPDX-License-Identifier: GPL-3.0-or-later
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/elsewise"

command -v python3 >/dev/null 2>&1 || { echo "Elsewise needs Python 3.9 or newer (sudo apt install python3)."; exit 1; }
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' || { echo "Elsewise needs Python 3.9 or newer."; exit 1; }

mkdir -p "$DEST"
rm -rf "$DEST/extension" "$DEST/app"
cp -R "$HERE/extension" "$DEST/extension"
cp -R "$HERE/app" "$DEST/app"
rm -rf "$DEST/app/tests"

cd "$DEST/app"
REPORT=$(PYTHONPATH="$DEST/app" python3 -m elsewise_app install "$@")
FLATPAK_OK=$(printf '%s' "$REPORT" | python3 -c 'import json,sys; print(" ".join(f["id"] for f in json.load(sys.stdin).get("flatpak", []) if f["python"] is not False))')
FLATPAK_NOPY=$(printf '%s' "$REPORT" | python3 -c 'import json,sys; print(" ".join(f["id"] for f in json.load(sys.stdin).get("flatpak", []) if f["python"] is False))')

echo
echo "Elsewise is installed."
echo
echo "Last step, add the extension to your browser:"
echo "  Chrome, Brave, Edge or Chromium:"
echo "    1. Open chrome://extensions and turn on Developer mode (top right)."
echo "    2. Click 'Load unpacked' and choose: $DEST/extension"
echo "  Firefox: see docs/install-linux.md (Firefox needs a signed build)."
echo
if [ -n "$FLATPAK_OK" ]; then
  echo "Flatpak browser found ($FLATPAK_OK). The link to the background app runs"
  echo "inside the browser's sandbox, so it needs no extra permissions. Fully quit"
  echo "and reopen the browser once."
  echo
fi
if [ -n "$FLATPAK_NOPY" ]; then
  echo "Flatpak browser found ($FLATPAK_NOPY), but its sandbox has no Python, so the"
  echo "link to the background app can't run inside it. The extension still works"
  echo "without the link. See 'Flatpak browsers' in docs/install-linux.md."
  echo
fi
if ! python3 -c 'import pystray, PIL' >/dev/null 2>&1; then
  echo "Optional: for a tray icon, install pystray and Pillow:"
  echo "    sudo apt install python3-pil python3-pystray   (or: pip install --user pystray pillow)"
  echo
fi
echo "The background app starts at your next login. To start it now:"
echo "    PYTHONPATH=\"$DEST/app\" python3 -m elsewise_app run &"

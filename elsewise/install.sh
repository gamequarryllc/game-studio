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

# Update a folder's contents in place. The folder itself is kept, because
# a browser that loaded it as an unpacked extension (and a Flatpak
# browser's sandbox shortcut to it) breaks if the folder is replaced.
sync_dir() {
  mkdir -p "$2"
  find "$2" -mindepth 1 -delete
  cp -R "$1/." "$2/"
}

mkdir -p "$DEST"
rm -rf "$DEST/app"
sync_dir "$HERE/extension" "$DEST/extension"
cp -R "$HERE/app" "$DEST/app"
rm -rf "$DEST/app/tests"

cd "$DEST/app"
REPORT=$(PYTHONPATH="$DEST/app" python3 -m elsewise_app install "$@")
FLATPAK_OK=$(printf '%s' "$REPORT" | python3 -c 'import json,sys; print(" ".join(f["id"] for f in json.load(sys.stdin).get("flatpak", []) if f["python"] is not False))')
FLATPAK_ALL=$(printf '%s' "$REPORT" | python3 -c 'import json,sys; print(" ".join(f["id"] for f in json.load(sys.stdin).get("flatpak", [])))')
FLATPAK_NOPY=$(printf '%s' "$REPORT" | python3 -c 'import json,sys; print(" ".join(f["id"] for f in json.load(sys.stdin).get("flatpak", []) if f["python"] is False))')

# A Flatpak browser can't see ~/.local/share, only its own folder, so it
# gets its own copy of the extension there.
# That folder is writable from inside the browser's sandbox, so the copy is
# done by the app, which refuses to follow any symlink planted there.
for id in $FLATPAK_ALL; do
  PYTHONPATH="$DEST/app" python3 -m elsewise_app sync-flatpak-extension "$HERE/extension" "$id" || {
    echo "Elsewise: $HOME/.var/app/$id/data/elsewise (or a folder in it) is a symlink or not yours; not copying the extension there."
    exit 1
  }
done

echo
echo "Elsewise is installed."
echo
echo "Last step, add the extension to your browser (only the first time; after"
echo "an update, just click the reload arrow on Elsewise in chrome://extensions):"
echo "  Chrome, Brave, Edge or Chromium:"
echo "    1. Open chrome://extensions and turn on Developer mode (top right)."
for id in $FLATPAK_ALL; do
  echo "    2. ($id, a Flatpak) Click 'Load unpacked', press Ctrl+L and paste:"
  echo "         $HOME/.var/app/$id/data/elsewise/extension"
done
echo "    2. Otherwise: click 'Load unpacked' and choose: $DEST/extension"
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

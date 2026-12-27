#!/bin/sh
# Removes the background app, its browser registration and login item.
# Remove the extension itself from your browser's extensions page.
# SPDX-License-Identifier: GPL-3.0-or-later
set -eu
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/elsewise"
if [ -d "$DEST/app" ]; then
  PYTHONPATH="$DEST/app" python3 -m elsewise_app uninstall
fi
rm -rf "$DEST"
echo "Elsewise background app removed. Remove the extension from your browser's extensions page."

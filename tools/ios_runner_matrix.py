#!/usr/bin/env python3
"""Prints the iOS app build's matrix: each app with the Mac runner it asks for in apps/<app>/ios-runner.txt
(for example xcode-27), or macos-latest. Usage: tools/ios_runner_matrix.py '["plainproof","plainkeep"]'"""
import json
import os
import re
import sys

out = []
for app in json.loads(sys.argv[1]):
    f = f"apps/{app}/ios-runner.txt"
    runner = open(f).read().strip() if os.path.exists(f) else "macos-latest"
    if not re.fullmatch(r"[a-z0-9.-]+", runner):
        raise SystemExit(f"bad runner label in {f}: {runner!r}")
    out.append({"app": app, "runner": runner})
print(json.dumps({"include": out}))

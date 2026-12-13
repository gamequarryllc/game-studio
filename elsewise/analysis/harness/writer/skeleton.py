#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Simulator output -> one line per session for a writer model, and back.

  python3 skeleton.py make personas.jsonl skeleton.jsonl
  python3 skeleton.py fill personas.jsonl written.jsonl out.jsonl
"""
import collections
import json
import sys
import time


def sessions(rows):
    order = list(collections.OrderedDict((r["session"], 1) for r in rows))
    return {s: i + 1 for i, s in enumerate(order)}


def make(src, dst):
    rows = [json.loads(l) for l in open(src) if l.strip()]
    idx = sessions(rows)
    out = collections.OrderedDict()
    for r in rows:
        s = out.setdefault(r["session"], {"id": idx[r["session"]], "persona": r.get("persona"), "interest": r.get("label"), "names_read_before": r.get("names", []), "n": 0})
        if "ts" in r and "month" not in s:  # the writer's year rules use the session's month (US Eastern, fixed UTC-5)
            s["month"] = time.strftime("%Y-%m", time.gmtime(r["ts"] - 5 * 3600))
        if r.get("style") and "style" not in s:  # round 29: the style the app had re-read by then (simulate --style-schedule)
            s["style"] = r["style"]
        if r.get("stage") == "after" and "stage" not in s:  # round 40: a finished storyline comes back (simulate --after on)
            s["stage"], s["thread"] = "after", r.get("thread")
        s["n"] += 1
    with open(dst, "w") as f:
        f.write("\n".join(json.dumps(x) for x in out.values()) + "\n")


def fill(src, written, dst):
    rows = [json.loads(l) for l in open(src) if l.strip()]
    w = {o["id"]: o["queries"] for o in (json.loads(l) for l in open(written) if l.strip())}
    idx = sessions(rows)
    seen = collections.Counter()
    out = []
    for r in rows:
        sid = idx[r["session"]]
        if seen[sid] < len(w.get(sid, [])):  # a session the writer left short loses its last searches
            r["query"] = w[sid][seen[sid]]
            out.append(r)
        seen[sid] += 1
    with open(dst, "w") as f:
        f.write("\n".join(json.dumps(r) for r in out) + "\n")


if __name__ == "__main__":
    {"make": make, "fill": fill}[sys.argv[1]](*sys.argv[2:])

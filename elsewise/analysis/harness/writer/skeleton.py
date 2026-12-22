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


def planned(r):
    """Round 44: an account check (simulate --accounts on) is searched as the
    planner made it; it is never written, and it takes no session number, so
    every other session keeps its number and its written searches."""
    return r.get("stage") == "account"


def tail(r):
    """Round 56 (AFTER): a tail sitting (simulate --after on) is drawn on a
    stream of its own beside the year's sittings. It is numbered after all of
    them, so every other session keeps its number and its written searches
    (writer bench --reuse writes only the tails). Round 63 (THREADS): a
    thread visit (simulate --threads on) is numbered the same way."""
    return r.get("stage") in ("after", "shelved", "thread")


def replaced(r):
    """Round 63 (THREADS): a sitting a thread visit took the place of. It keeps
    its session number and its written searches (so every later sitting
    keeps its own), but it is not searched: fill drops it."""
    return bool(r.get("replaced"))


def sessions(rows):
    order = list(collections.OrderedDict((r["session"], 1) for r in rows if not planned(r) and not tail(r)))
    tails = list(collections.OrderedDict((r["session"], 1) for r in rows if tail(r)))
    return {s: i + 1 for i, s in enumerate(order + tails)}


def make(src, dst):
    rows = [json.loads(l) for l in open(src) if l.strip()]
    idx = sessions(rows)
    out = collections.OrderedDict()
    for r in rows:
        if planned(r):
            continue
        s = out.setdefault(r["session"], {"id": idx[r["session"]], "persona": r.get("persona"), "interest": r.get("label"), "names_read_before": r.get("names", []), "n": 0})
        if "ts" in r and "month" not in s:  # the writer's year rules use the session's month (the owner's local time, a fixed offset)
            s["month"] = time.strftime("%Y-%m", time.gmtime(r["ts"] - 5 * 3600))
        if r.get("style") and "style" not in s:  # round 29: the style the app had re-read by then (simulate --style-schedule)
            s["style"] = r["style"]
        if r.get("stage") == "work" and "stage" not in s:  # round 40: a sitting about the persona's job (simulate --work on)
            s["stage"] = "work"
        if r.get("thread") and "thread" not in s:  # round 45: an interest handed on by a retired persona (simulate --lasting on)
            s["thread"] = r["thread"]
        if r.get("stage") == "after" and "stage" not in s:  # round 56 (AFTER): a finished storyline comes back (simulate --after on)
            s["stage"], s["after_of"] = "after", r.get("afterOf")
        if r.get("stage") == "thread" and "stage" not in s:  # round 63: a visit to one of the account's long threads
            s["stage"] = "thread"
        if tail(r):  # round 56: a shelved storyline continues under its own label, at the stage it stopped
            s["tail"] = True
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
        if planned(r):
            out.append(r)
            continue
        if replaced(r):
            continue
        sid = idx[r["session"]]
        if seen[sid] < len(w.get(sid, [])):  # a session the writer left short loses its last searches
            r["query"] = w[sid][seen[sid]]
            if r.get("host"):  # round 77 (THREADS.embed): a thread visit searched right after its host sitting is part of that sitting
                r["visit"], r["session"] = r["session"], r["host"]  # typed as its own visit (type.mjs), sampled with its host
            out.append(r)
        seen[sid] += 1
    with open(dst, "w") as f:
        f.write("\n".join(json.dumps(r) for r in out) + "\n")


if __name__ == "__main__":
    {"make": make, "fill": fill}[sys.argv[1]](*sys.argv[2:])

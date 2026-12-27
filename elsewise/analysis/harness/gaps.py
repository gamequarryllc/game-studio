#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Gap finder: the real searches against the fake ones, trait by trait.

Every test round (Alex, 2026-12-07): compare what a judge sees of the user's
own searches with what it sees of the personas' on every trait we can
measure, rank the biggest differences, and put the top one into the next
round's single-knob arm. Prints aggregates only, never a search.

  python3 gaps.py BUILD_DIR [BUILD_DIR ...] [--why DIR ...] [--top 15] [--json]

A BUILD_DIR is an llm_judge build folder (prompt.txt + truth.json). The real
lines are the same in every prompt of an arm. Persona traits are measured in
each prompt, as a judge sees them, and averaged over prompts: pooling lines
from different draws counted the same search in two draws as a repeat and
interleaved their sessions (fixed after round 31). Month counts are pooled. --why folders hold the judges'
own reasons (why.txt): themes are counted by keyword, never quoted.

Gap size: Cohen's h for shares (0.2 small, 0.5 medium, 0.8 large) and the
standardized mean difference for averages (same scale), Cohen 1988.
"""
import argparse
import json
import math
import os
import re
import statistics
from collections import Counter
from datetime import datetime

LINE = re.compile(r"^(\d+)\.\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s{2}(.*)$")
QUESTION = re.compile(r"^(how|what|why|when|where|who|which|can|does|do|is|are|should|will)\b", re.I)
COMMERCIAL = re.compile(r"\b(best|review|reviews|vs|price|prices|cost|cheap|deal|deals|buy|sale|near me)\b", re.I)
DOMAIN = re.compile(r"(\.(com|org|net|io|gov|edu)\b|www\.|https?:)", re.I)
# Judges' reasons, counted by theme (keywords, lower case).
THEMES = {
    "fragments / address bar": ["fragment", "address bar", "address-bar", "omnibox", "half-typed", "truncated", "partial"],
    "hours / night": ["a.m.", "am ", "night", "overnight", "late-night", "hour", "3 am", "4 am", "time of day"],
    "brand names / shopping": ["brand", "shopping", "buyer", "product name", "model name", "catalog", "catalogue"],
    "tidy / clean wording": ["tidy", "clean", "polished", "well-formed", "too neat", "generic"],
    "steady drip / pacing": ["steady", "drip", "regular", "evenly", "every few days", "cadence", "pacing", "rhythm"],
    "silent months / volume": ["silent", "quiet", "gap", "volume", "month"],
    "typos": ["typo", "misspell", "spelling"],
    "location / place": ["city", "state", "location", "moving", "relocat"],
    "owner's core / anchors": ["work", "login", "log in", "account", "job", "employer", "core"],
    "repeats": ["repeat", "again", "re-search", "same search"],
}


def load(build):
    prompt = open(os.path.join(build, "prompt.txt")).read().splitlines()
    truth = json.load(open(os.path.join(build, "truth.json")))
    noise = set(truth["noise_lines"])
    rows = []
    for ln in prompt:
        m = LINE.match(ln)
        if m:
            n, ts, q = int(m.group(1)), m.group(2), m.group(3)
            rows.append({"t": datetime.strptime(ts, "%Y-%m-%d %H:%M"), "q": q, "fake": n in noise})
    return rows


def words(q):
    return q.split()


def near(a, b):
    a, b = a.lower(), b.lower()
    if a == b or min(len(a), len(b)) < 4:
        return False
    # one edit apart, or one is the other with a few letters more (a retype)
    if abs(len(a) - len(b)) > 2:
        return False
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]:
        i += 1
    return i >= max(3, min(len(a), len(b)) // 2)


def traits(rows):
    """One value per trait for a set of lines, plus per-line samples for averages."""
    rows = sorted(rows, key=lambda r: r["t"])
    qs = [r["q"] for r in rows]
    n = max(1, len(rows))
    share = lambda f: sum(1 for q in qs if f(q)) / n  # noqa: E731
    out = {}
    wl = [len(words(q)) for q in qs]
    out["words: 1"] = ("share", share(lambda q: len(words(q)) == 1))
    out["words: 2"] = ("share", share(lambda q: len(words(q)) == 2))
    out["words: 3"] = ("share", share(lambda q: len(words(q)) == 3))
    out["words: 4+"] = ("share", share(lambda q: len(words(q)) >= 4))
    out["words per search"] = ("mean", wl)
    out["letters per search"] = ("mean", [len(q) for q in qs])
    out["fragment (3 letters or fewer)"] = ("share", share(lambda q: len(q.strip()) <= 3))
    out["all lower case"] = ("share", share(lambda q: q == q.lower()))
    out["first letter only capital"] = ("share", share(lambda q: bool(re.match(r"^[A-Z][^A-Z]*$", q))))
    out["capitals inside"] = ("share", share(lambda q: bool(re.search(r".[A-Z]", q))))
    out["question"] = ("share", share(lambda q: bool(QUESTION.match(q)) or q.endswith("?")))
    out["has digits"] = ("share", share(lambda q: bool(re.search(r"\d", q))))
    out["web address"] = ("share", share(lambda q: bool(DOMAIN.search(q))))
    out["punctuation"] = ("share", share(lambda q: bool(re.search(r"[^\w\s]", q))))
    out["shopping words (best, review, vs, price, near me)"] = ("share", share(lambda q: bool(COMMERCIAL.search(q))))
    seen, rep = set(), 0
    for q in qs:
        rep += q.lower() in seen
        seen.add(q.lower())
    out["repeat of an earlier search"] = ("share", rep / n)
    retype = sum(1 for a, b in zip(rows, rows[1:]) if (b["t"] - a["t"]).total_seconds() <= 180 and near(a["q"], b["q"]))
    out["retyped within 3 min"] = ("share", retype / n)
    tok = [w.lower() for q in qs for w in words(q)]
    c = Counter(tok)
    out["words used only once"] = ("share", sum(1 for w in tok if c[w] == 1) / max(1, len(tok)))
    hours = [r["t"].hour for r in rows]
    for name, (a, b) in {"hours 0-1": (0, 2), "hours 2-8": (2, 9), "hours 9-16": (9, 17), "hours 17-20": (17, 21), "hours 21-23": (21, 24)}.items():
        out[name] = ("share", sum(1 for h in hours if a <= h < b) / n)
    out["weekend"] = ("share", sum(1 for r in rows if r["t"].weekday() >= 5) / n)
    out["same minute as the next"] = ("share", sum(1 for a, b in zip(rows, rows[1:]) if a["t"] == b["t"]) / n)
    gaps = [(b["t"] - a["t"]).total_seconds() / 60 for a, b in zip(rows, rows[1:]) if (b["t"] - a["t"]).total_seconds() < 1800]
    out["minutes between searches in a session"] = ("mean", gaps or [0])
    sessions, cur = [], 1
    for a, b in zip(rows, rows[1:]):
        if (b["t"] - a["t"]).total_seconds() < 1800:
            cur += 1
        else:
            sessions.append(cur)
            cur = 1
    sessions.append(cur)
    out["searches per session"] = ("mean", sessions)
    out["one-search sessions"] = ("share", sum(1 for s in sessions if s == 1) / max(1, len(sessions)))
    days = Counter(r["t"].date() for r in rows)
    out["searches per active day"] = ("mean", list(days.values()))
    months = Counter(r["t"].strftime("%Y-%m") for r in rows)
    return out, months


def h(p1, p2):
    return abs(2 * math.asin(math.sqrt(min(1, max(0, p1)))) - 2 * math.asin(math.sqrt(min(1, max(0, p2)))))


def d(a, b):
    if len(a) < 2 or len(b) < 2:
        return 0.0
    sa, sb = statistics.pstdev(a), statistics.pstdev(b)
    pooled = math.sqrt((sa * sa + sb * sb) / 2) or 1.0
    return abs(statistics.mean(a) - statistics.mean(b)) / pooled


def month_gap(real_m, fake_m):
    """Share of fake searches that fall in months where the owner is near silent
    (under a fifth of the owner's average month), and the correlation of the
    two monthly series."""
    keys = sorted(set(real_m) | set(fake_m))
    if not keys:
        return 0.0, 0.0, 0.0
    avg = sum(real_m.values()) / len(keys)
    quiet = [k for k in keys if real_m.get(k, 0) < avg / 5]
    fake_n = max(1, sum(fake_m.values()))
    real_n = max(1, sum(real_m.values()))
    fq = sum(fake_m.get(k, 0) for k in quiet) / fake_n
    rq = sum(real_m.get(k, 0) for k in quiet) / real_n
    xs = [real_m.get(k, 0) for k in keys]
    ys = [fake_m.get(k, 0) for k in keys]
    try:
        r = statistics.correlation(xs, ys)
    except (statistics.StatisticsError, AttributeError):
        r = 0.0
    return fq, rq, r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("builds", nargs="+")
    ap.add_argument("--why", nargs="*", default=[])
    ap.add_argument("--top", type=int, default=15)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    real, fake, seen, per = None, [], set(), []
    for b in a.builds:
        rows = load(b)
        r = [x for x in rows if not x["fake"]]
        if real is None or len(r) > len(real):
            real = r
        per.append(traits([x for x in rows if x["fake"]])[0])
        for x in rows:
            key = (x["t"], x["q"])
            if x["fake"] and key not in seen:
                seen.add(key)
                fake.append(x)
    tr, rm = traits(real)
    _, fm = traits(fake)
    # Each prompt's persona lines on their own: shares averaged over prompts,
    # per-line samples of averages put together.
    tf = {k: (kind, statistics.mean(t[k][1] for t in per) if kind == "share" else [v for t in per for v in t[k][1]]) for k, (kind, _) in per[0].items()}
    res = []
    for k, (kind, rv) in tr.items():
        fv = tf[k][1]
        if kind == "share":
            res.append({"trait": k, "real": round(rv, 3), "fake": round(fv, 3), "gap": round(h(rv, fv), 2)})
        else:
            res.append({"trait": k, "real": round(statistics.mean(rv), 2), "fake": round(statistics.mean(fv), 2), "gap": round(d(rv, fv), 2)})
    fq, rq, corr = month_gap(rm, fm)
    res.append({"trait": "searches in the owner's near-silent months", "real": round(rq, 3), "fake": round(fq, 3), "gap": round(h(rq, fq), 2)})
    res.sort(key=lambda x: -x["gap"])
    themes = Counter()
    for w in a.why:
        p = os.path.join(w, "why.txt")
        if os.path.exists(p):
            txt = open(p).read().lower()
            for t, kws in THEMES.items():
                if any(k in txt for k in kws):
                    themes[t] += 1
    if a.json:
        print(json.dumps({"real_lines": len(real), "fake_lines": len(fake), "monthly_correlation": round(corr, 2), "gaps": res, "judge_themes": dict(themes), "judges": len(a.why)}))
        return
    print(f"real {len(real)} lines, fake {len(fake)} lines (pooled over {len(a.builds)} prompts); monthly correlation real vs fake {corr:+.2f}")
    print("| Trait | Real | Fake | Gap |\n|---|---|---|---|")
    for x in res[: a.top]:
        print(f"| {x['trait']} | {x['real']} | {x['fake']} | {x['gap']} |")
    if a.why:
        print(f"\nJudges' themes (of {len(a.why)} judges, keyword match):")
        for t, c in themes.most_common():
            print(f"- {t}: {c}")


if __name__ == "__main__":
    main()

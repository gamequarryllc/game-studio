#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Compare a control and a treatment dashboard export (the 60-day test).

    python3 analysis/compare.py control.json treatment.json [--reader google]

For each weekly profile read after day 0 it computes M1 (real-interest share)
and M2 (profile drift), using the same rules as the dashboard, then reports
treatment minus control with a bootstrap 95% confidence interval and a
two-sided permutation test. Standard library only.
"""
import argparse
import json
import random
import re
import statistics
import sys
import unicodedata

DAY = 86_400_000
STOP = {"and", "or", "the", "a", "an", "of", "for", "to", "in", "on", "with", "vs", "best", "near", "how", "what"}


def normalize(s):
    s = unicodedata.normalize("NFKD", str(s or "").lower())
    s = "".join(c for c in s if not unicodedata.combining(c)).replace("&", " and ")
    s = re.sub(r"[^a-z0-9+\-\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def tokens(s):
    return [t for t in normalize(s).split(" ") if len(t) > 1 and t not in STOP]


def label_matches(topic, labels):
    tt = tokens(topic)
    if not tt:
        return False
    for label in labels:
        lt = tokens(label)
        if lt and all(any(t.startswith(l) or l.startswith(t) for t in tt) for l in lt):
            return True
    return False


def m1(topics, baseline, injected, corrections):
    if not topics:
        return None
    base = {normalize(t) for t in baseline}
    real = 0
    for t in topics:
        k = normalize(t)
        lab = corrections.get(k) or ("real" if k in base else "noise" if label_matches(t, injected) else "probably-real")
        real += lab != "noise"
    return real / len(topics)


def m2(baseline, topics):
    a, b = {normalize(t) for t in baseline}, {normalize(t) for t in topics}
    if not a and not b:
        return None
    union = len(a | b)
    return 1 - len(a & b) / union if union else 0.0


def series(export, reader):
    m = export.get("measurement") or {}
    st = export.get("state") or {}
    base = (m.get("baseline") or {}).get(reader)
    if not base:
        raise SystemExit(f"No day-0 snapshot for '{reader}' in this export.")
    injected = sorted({l for p in (st.get("personas") or []) + (st.get("retired") or []) for l in p.get("injectedLabels") or []})
    corr = m.get("corrections") or {}
    out = []
    for s in m.get("snapshots") or []:
        if s.get("readerId") != reader or not s.get("ok") or s["at"] <= base["at"]:
            continue
        out.append({"day": (s["at"] - base["at"]) / DAY, "m1": m1(s["topics"], base["topics"], injected, corr), "m2": m2(base["topics"], s["topics"])})
    baseline_m1 = m1(base["topics"], base["topics"], injected, corr)
    return baseline_m1, out


def at_day(points, day, key):
    near = [p for p in points if p[key] is not None and abs(p["day"] - day) <= 4]
    return min(near, key=lambda p: abs(p["day"] - day))[key] if near else None


def permutation_p(a, b, n=10_000, seed=1):
    rng = random.Random(seed)
    observed = abs(statistics.mean(b) - statistics.mean(a))
    pool = a + b
    hits = 0
    for _ in range(n):
        rng.shuffle(pool)
        if abs(statistics.mean(pool[len(a):]) - statistics.mean(pool[: len(a)])) >= observed - 1e-12:
            hits += 1
    return (hits + 1) / (n + 1)


def bootstrap_ci(a, b, n=10_000, seed=2):
    rng = random.Random(seed)
    diffs = sorted(statistics.mean(rng.choices(b, k=len(b))) - statistics.mean(rng.choices(a, k=len(a))) for _ in range(n))
    return diffs[int(0.025 * n)], diffs[int(0.975 * n) - 1]


def compare(control, treatment, reader="google"):
    c0, c = series(control, reader)
    t0, t = series(treatment, reader)
    report = {"reader": reader, "day0": {"control_m1": c0, "treatment_m1": t0}, "metrics": {}}
    for key in ("m1", "m2"):
        a = [p[key] for p in c if p[key] is not None]
        b = [p[key] for p in t if p[key] is not None]
        r = {f"day{d}": {"control": at_day(c, d, key), "treatment": at_day(t, d, key)} for d in (30, 60)}
        if len(a) >= 2 and len(b) >= 2:
            r["mean_difference"] = statistics.mean(b) - statistics.mean(a)
            r["ci95"] = bootstrap_ci(a, b)
            r["p_value"] = permutation_p(a, b)
        report["metrics"][key] = r
    d60 = report["metrics"]["m1"]["day60"]["treatment"]
    report["primary_success"] = None if d60 is None or t0 is None else bool(
        (d60 <= 0.30 or d60 <= t0 / 2) and report["metrics"]["m1"].get("ci95", (0, 0))[1] < 0
    )
    return report


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("control")
    p.add_argument("treatment")
    p.add_argument("--reader", default="google", choices=["google", "meta"])
    a = p.parse_args(argv)
    with open(a.control) as f:
        control = json.load(f)
    with open(a.treatment) as f:
        treatment = json.load(f)
    json.dump(compare(control, treatment, a.reader), sys.stdout, indent=2)
    print()


if __name__ == "__main__":
    main()

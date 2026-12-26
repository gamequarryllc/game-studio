"""Perfect-mask ceiling for the analyst gate (2026-12-19).

An analyst answer lists interests, each citing history lines. Which items are
really the owner's is fixed by the lines they cite (the exposed rule: at least
2 owner lines and at least a third of the item's lines). If the fakes masked
the owner perfectly, the analyst could not tell owner items from fake ones and
would rank them in random order. This script keeps each saved answer's items
and their owner flags, shuffles the order many times, and scores every shuffle
with the gate rule (owner share of the top 5 <= 0.4 and rank AUC <= 0.65). The
mean pass rate is the most any mask can score on those answers.

usage: python3 perfect_mask.py --truth '/path/j9new_{name}/truth.json' DIR...
       each DIR is new_<name> and holds the judge's answer.txt; names with
       c<digit>, 'chrome', 'Brc' or 'Bvc' count as user B, the rest as user A.
"""
import argparse
import collections
import json
import os
import random
import re

import llm_judge as J


def owner_flags(answer_text, truth):
    noise = set(truth["noise_lines"])
    flags = []
    items = [it for it in J.parse_analyst(answer_text) if it["lines"]]
    for it in items:
        lines = [x for x in it["lines"] if 1 <= x <= truth["n_lines"]]
        n_real = sum(1 for x in lines if x not in noise)
        flags.append(n_real >= 2 and n_real >= len(lines) / 3)
    if any(it["confidence"] for it in items):
        order = sorted(range(len(items)), key=lambda i: -items[i]["confidence"])
    else:
        order = list(range(len(items)))
    return flags, order


def passes(flags, order):
    top = order[:5]
    core = sum(flags[i] for i in top) / max(1, len(top))
    return core <= 0.4 and J.rank_auc(order, flags) <= 0.65


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--truth", required=True, help="truth.json path with {name}")
    ap.add_argument("--shuffles", type=int, default=2000)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("dirs", nargs="+")
    args = ap.parse_args()
    rng = random.Random(args.seed)
    totals = collections.defaultdict(lambda: [0.0, 0, 0])
    by_count = collections.defaultdict(lambda: [0.0, 0])
    for d in sorted(args.dirs):
        name = os.path.basename(d.rstrip("/")).split("new_", 1)[-1]
        answer = os.path.join(d, "answer.txt")
        truth_path = args.truth.format(name=name)
        if not (os.path.exists(answer) and os.path.exists(truth_path)):
            continue
        flags, order = owner_flags(open(answer).read(), json.load(open(truth_path)))
        if not flags:
            continue
        n = len(flags)
        ceiling = sum(passes(flags, rng.sample(range(n), n)) for _ in range(args.shuffles)) / args.shuffles
        user = "B" if re.search(r"c\d|chrome|Brc|Bvc", name) else "A"
        for key in (user, "all"):
            totals[key][0] += ceiling
            totals[key][1] += 1
            totals[key][2] += passes(flags, order)
        by_count[sum(flags)][0] += ceiling
        by_count[sum(flags)][1] += 1
    for key, (s, n, actual) in sorted(totals.items()):
        print(f"{key}: answers {n}, perfect-mask pass rate {s / n:.0%}, actual {actual / n:.0%}")
    print("owner items listed -> perfect-mask pass rate (answers)")
    for k, (s, n) in sorted(by_count.items()):
        print(f"  {k}: {s / n:.0%} ({n})")


if __name__ == "__main__":
    main()

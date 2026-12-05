#!/usr/bin/env python3
"""Adversary harness: our own detectors try to separate persona searches
from real human searches. Offline only, on files you provide; nothing is
sent anywhere. We never test against Google's, Meta's or Cloudflare's live
systems (legal guardrail); these detectors are ours.

Inputs
  --personas FILE   JSONL from simulate.mjs (source=persona)
  --takeout FILE    Google Takeout "My Activity" Search JSON (real, yours)
  --aol FILE        AOL-format TSV: AnonID, Query, QueryTime, ... (real)
  --out DIR         where report.md and report.json go

Without real data the harness still runs its sanity checks: the detectors
must catch crude TrackMeNot-style fakes (if they can't, they are too weak
to trust), and it reports the copyable-pool share across installs.

Attackers (see docs/adversary-harness.md)
  A1  query level: one search at a time (length, rarity, wording, typos)
  A2  session level: a whole session (count, overlap, gaps, hour, rhythm)
  A3  clustering: mix one real user's week with one install's week and
      cluster; how pure is the cluster that holds the real user?
  A5  copyable pool: share of persona queries seen verbatim in other installs

Gate (proposals, docs/research-register.md: adversary-gate)
  A1/A2 AUC <= 0.60, and <= 10% of persona activity caught at 1% FPR
  A3 real-cluster purity <= 0.60
  Sanity: TrackMeNot-style fakes must be caught with AUC > 0.90
"""
import argparse
import json
import math
import os
import random
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

import numpy as np
from sklearn.cluster import KMeans
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score, roc_curve
from sklearn.model_selection import GroupKFold

QUESTION = re.compile(r"^(how|what|why|when|where|which|who|is|are|can|do|does|should)\b", re.I)


# ----------------------------------------------------------------- loading

def load_personas(path):
    rows = []
    with open(path) as f:
        for line in f:
            line = line.strip()
            if line:
                r = json.loads(line)
                rows.append({"source": "persona", "user": r["user"], "install": r.get("install", r["user"]), "session": r["session"], "ts": int(r["ts"]), "query": r["query"]})
    return rows


def load_takeout(path, user="takeout", after=None, before=None):
    """Google Takeout My Activity (Search) JSON: items titled 'Searched for ...'.

    One person's file is one user, so for cross-validation their searches are
    grouped by calendar quarter (each quarter is held out whole, like an
    install). `before` drops searches from the day Elsewise was installed on,
    so its own noise is never counted as real."""
    with open(path) as f:
        items = json.load(f)
    rows = []
    for it in items:
        title = it.get("title", "")
        if not title.startswith("Searched for "):
            continue
        q = title[len("Searched for "):].strip()
        try:
            ts = int(datetime.fromisoformat(it["time"].replace("Z", "+00:00")).timestamp())
        except (KeyError, ValueError):
            continue
        day = it["time"][:10]
        if (before and day >= before) or (after and day < after):
            continue
        quarter = f"{it['time'][:4]}q{(int(it['time'][5:7]) - 1) // 3 + 1}"
        rows.append({"source": "real", "user": user, "install": f"{user}:{quarter}", "session": None, "ts": ts, "query": q})
    return sessionize(rows)


def load_aol(path, max_users=2000):
    rows = []
    with open(path, errors="replace") as f:
        header = f.readline()
        if not header.lower().startswith("anonid"):
            f.seek(0)
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 3 or not parts[1] or parts[1] == "-":
                continue
            try:
                ts = int(datetime.strptime(parts[2], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp())
            except ValueError:
                continue
            rows.append({"source": "real", "user": f"aol:{parts[0]}", "install": f"aol:{parts[0]}", "session": None, "ts": ts, "query": parts[1]})
    users = sorted({r["user"] for r in rows})
    random.Random(0).shuffle(users)
    keep = set(users[:max_users])
    return sessionize([r for r in rows if r["user"] in keep])


def sessionize(rows, gap=30 * 60):
    """30-minute inactivity gap (Jansen et al. 2007), as Elsewise uses."""
    rows.sort(key=lambda r: (r["user"], r["ts"]))
    last, n = {}, defaultdict(int)
    for r in rows:
        u = r["user"]
        if u not in last or r["ts"] - last[u] > gap:
            n[u] += 1
        last[u] = r["ts"]
        r["session"] = f"{u}:s{n[u]}"
    return rows


def trackmenot_fakes(vocab, n_users=40, per_user=300, seed=7):
    """Crude TrackMeNot-style fakes: incoherent word draws on a near-fixed timer."""
    rnd = random.Random(seed)
    rows = []
    for u in range(n_users):
        t = 1767600000 + rnd.randint(0, 86400)
        for i in range(per_user):
            words = rnd.sample(vocab, rnd.choice([1, 2, 2, 3, 3, 4]))
            t += int(rnd.gauss(60, 8))
            rows.append({"source": "tmn", "user": f"tmn{u}", "install": f"tmn{u}", "session": None, "ts": t, "query": " ".join(words)})
    return sessionize(rows)


# ----------------------------------------------------------------- features

def tokenize(q):
    return re.findall(r"[a-z0-9']+", q.lower())


def query_features(rows, df, n_docs, vocab_known):
    X = []
    for r in rows:
        toks = tokenize(r["query"])
        idf = [math.log((1 + n_docs) / (1 + df.get(t, 0))) + 1 for t in toks] or [0]
        unknown = sum(1 for t in toks if t not in vocab_known) / max(1, len(toks))
        X.append([
            len(toks),
            len(r["query"]),
            float(np.mean(idf)),
            float(np.max(idf)),
            sum(1 for v in idf if v > 6) / max(1, len(idf)),
            int(any(c.isdigit() for c in r["query"])),
            int(bool(QUESTION.match(r["query"]))),
            unknown,
        ])
    return np.array(X, dtype=float)


QUERY_FEATURES = ["words", "chars", "mean_idf", "max_idf", "rare_share", "has_digit", "question", "unknown_word_share"]


def session_features(rows):
    by = defaultdict(list)
    for r in rows:
        by[r["session"]].append(r)
    X, y, groups = [], [], []
    for sid, rs in by.items():
        rs.sort(key=lambda r: r["ts"])
        toks = [set(tokenize(r["query"])) for r in rs]
        overlaps = [len(a & b) / max(1, len(a | b)) for a, b in zip(toks, toks[1:])]
        gaps = [b["ts"] - a["ts"] for a, b in zip(rs, rs[1:])]
        hour = datetime.fromtimestamp(rs[0]["ts"], tz=timezone.utc).hour
        X.append([
            len(rs),
            float(np.mean(overlaps)) if overlaps else -1,
            float(np.mean(gaps)) if gaps else -1,
            float(np.std(gaps) / (np.mean(gaps) + 1e-9)) if len(gaps) > 1 else -1,  # timer regularity
            math.sin(2 * math.pi * hour / 24),
            math.cos(2 * math.pi * hour / 24),
            float(np.mean([len(t) for t in toks])),
        ])
        y.append(rs[0]["source"])
        groups.append(rs[0]["install"])
    return np.array(X, dtype=float), y, groups


SESSION_FEATURES = ["queries", "consecutive_overlap", "mean_gap_s", "gap_cv", "hour_sin", "hour_cos", "mean_words"]


# ----------------------------------------------------------------- attackers

def catch_at_fpr(y, s, fpr=0.01):
    f, t, _ = roc_curve(y, s)
    return float(np.interp(fpr, f, t))


def grouped_cv_scores(make_model, X, y, groups, folds=5):
    y = np.asarray(y)
    s = np.zeros(len(y))
    gkf = GroupKFold(n_splits=min(folds, len(set(groups))))
    for tr, te in gkf.split(X, y, groups):
        m = make_model()
        m.fit(X[tr], y[tr])
        s[te] = m.predict_proba(X[te])[:, 1]
    return s


def attack_query(pos, neg, label):
    """A1. pos = rows we try to catch (persona or fakes), neg = real/reference."""
    rows = pos + neg
    df = Counter(t for r in rows for t in set(tokenize(r["query"])))
    known = {t for t, c in df.items() if c >= 3}
    X = query_features(rows, df, len(rows), known)
    y = np.array([1] * len(pos) + [0] * len(neg))
    groups = [r["install"] for r in rows]
    s_gb = grouped_cv_scores(lambda: HistGradientBoostingClassifier(max_iter=200), X, y, groups)
    # Wording model: character n-grams of the query text.
    texts = [r["query"].lower() for r in rows]
    s_txt = np.zeros(len(y))
    for tr, te in GroupKFold(n_splits=min(5, len(set(groups)))).split(texts, y, groups):
        vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=2, max_features=50000)
        Xt = vec.fit_transform([texts[i] for i in tr])
        m = LogisticRegression(max_iter=2000, C=2.0).fit(Xt, y[tr])
        s_txt[te] = m.predict_proba(vec.transform([texts[i] for i in te]))[:, 1]
    best = max((roc_auc_score(y, s_gb), "features", s_gb), (roc_auc_score(y, s_txt), "wording", s_txt), key=lambda t: t[0])
    fi = HistGradientBoostingClassifier(max_iter=200).fit(X, y)
    # Permutation-free importance proxy: AUC drop when one feature is shuffled.
    base = roc_auc_score(y, fi.predict_proba(X)[:, 1])
    rnd = np.random.default_rng(0)
    imp = {}
    for j, name in enumerate(QUERY_FEATURES):
        Xp = X.copy()
        Xp[:, j] = rnd.permutation(Xp[:, j])
        imp[name] = round(base - roc_auc_score(y, fi.predict_proba(Xp)[:, 1]), 3)
    return {"attacker": "A1 query", "against": label, "auc": round(best[0], 3), "best_model": best[1], "auc_features": round(roc_auc_score(y, s_gb), 3), "auc_wording": round(roc_auc_score(y, s_txt), 3), "caught_at_1pct_fpr": round(catch_at_fpr(y, best[2]), 3), "top_features": sorted(imp.items(), key=lambda kv: -kv[1])[:4], "n_pos": len(pos), "n_neg": len(neg)}


def attack_session(pos, neg, label):
    """A2."""
    X, src, groups = session_features(pos + neg)
    pos_src = pos[0]["source"]
    y = np.array([1 if s == pos_src else 0 for s in src])
    s = grouped_cv_scores(lambda: HistGradientBoostingClassifier(max_iter=200), X, y, groups)
    fi = HistGradientBoostingClassifier(max_iter=200).fit(X, y)
    base = roc_auc_score(y, fi.predict_proba(X)[:, 1])
    rnd = np.random.default_rng(0)
    imp = {}
    for j, name in enumerate(SESSION_FEATURES):
        Xp = X.copy()
        Xp[:, j] = rnd.permutation(Xp[:, j])
        imp[name] = round(base - roc_auc_score(y, fi.predict_proba(Xp)[:, 1]), 3)
    return {"attacker": "A2 session", "against": label, "auc": round(roc_auc_score(y, s), 3), "caught_at_1pct_fpr": round(catch_at_fpr(y, s), 3), "top_features": sorted(imp.items(), key=lambda kv: -kv[1])[:4], "n_sessions": int(len(y))}


def attack_cluster(personas, real, weeks=4, seed=0):
    """A3. One real user's week + one install's week, clustered by wording."""
    rnd = random.Random(seed)
    real_users = defaultdict(list)
    for r in real:
        real_users[r["user"]].append(r)
    installs = defaultdict(list)
    for r in personas:
        installs[r["install"]].append(r)
    purities = []
    for _ in range(weeks * 5):
        ru = rnd.choice([u for u, rs in real_users.items() if len(rs) >= 20] or [None])
        if ru is None:
            return None
        inst = rnd.choice(list(installs))
        rr = real_users[ru]
        start = rnd.choice(rr)["ts"]
        week_r = [r for r in rr if start <= r["ts"] < start + 7 * 86400]
        pr = installs[inst]
        p0 = rnd.choice(pr)["ts"]
        week_p = [r for r in pr if p0 <= r["ts"] < p0 + 7 * 86400]
        if len(week_r) < 10 or len(week_p) < 10:
            continue
        texts = [r["query"] for r in week_r + week_p]
        X = TfidfVectorizer(min_df=1).fit_transform(texts)
        k = min(len(texts) - 1, len({r["user"] for r in week_p}) + 1)
        lab = KMeans(n_clusters=k, n_init=5, random_state=seed).fit_predict(X)
        is_real = np.array([1] * len(week_r) + [0] * len(week_p))
        # The cluster holding most of the real queries: how pure is it?
        c = Counter(lab[is_real == 1]).most_common(1)[0][0]
        purities.append(float(is_real[lab == c].mean()))
    if not purities:
        return None
    return {"attacker": "A3 clustering", "real_cluster_purity_median": round(float(np.median(purities)), 3), "trials": len(purities)}


def pool_share(personas):
    """A5. Share of persona queries that appear verbatim in another install."""
    seen = defaultdict(set)
    for r in personas:
        seen[r["query"].lower()].add(r["install"])
    shared = sum(1 for r in personas if len(seen[r["query"].lower()]) > 1)
    return {"attacker": "A5 copyable pool", "shared_with_other_installs": round(shared / max(1, len(personas)), 3)}


# ----------------------------------------------------------------- report

GATE = {"auc": 0.60, "caught": 0.10, "purity": 0.60, "sanity_auc": 0.90}


def verdicts(results, has_real):
    out = []
    for r in results:
        if r is None:
            continue
        if r.get("against") == "trackmenot (sanity)":
            ok = r["auc"] > GATE["sanity_auc"]
            out.append((r, "PASS" if ok else "FAIL", "detector strong enough" if ok else "detector too weak to trust"))
        elif r.get("against") == "real":
            ok = r["auc"] <= GATE["auc"] and r["caught_at_1pct_fpr"] <= GATE["caught"]
            out.append((r, "PASS" if ok else "FAIL", "noise passes as human" if ok else "noise is separable"))
        elif r["attacker"].startswith("A3"):
            ok = r["real_cluster_purity_median"] <= GATE["purity"]
            out.append((r, "PASS" if ok else "FAIL", "real user hidden in the mix" if ok else "real user clusters apart"))
        elif r["attacker"].startswith("A5"):
            ok = r["shared_with_other_installs"] < 0.05
            out.append((r, "PASS" if ok else "OPEN", "target under 5%; real people share common short searches too, so compare with the real cross-user share once real data is in"))
    if not has_real:
        out.append(({"attacker": "A1/A2/A3 vs real"}, "NOT RUN", "needs real searches (Takeout or AOL file)"))
    return out


def write_report(outdir, results, has_real, meta):
    os.makedirs(outdir, exist_ok=True)
    v = verdicts(results, has_real)
    with open(os.path.join(outdir, "report.json"), "w") as f:
        json.dump({"meta": meta, "results": [r for r in results if r], "verdicts": [(x[0].get("attacker"), x[0].get("against"), x[1], x[2]) for x in v]}, f, indent=2)
    lines = ["# Adversary harness report", "", f"Run {meta['when']}. Persona queries: {meta['n_personas']}. Real queries: {meta['n_real']} ({meta['real_source'] or 'none'}).", "", "| Attacker | Against | Result | Verdict | Meaning |", "|---|---|---|---|---|"]
    for r, verdict, meaning in v:
        if "auc" in r:
            res = f"AUC {r['auc']}, caught at 1% FPR {r['caught_at_1pct_fpr']}"
        elif "real_cluster_purity_median" in r:
            res = f"purity {r['real_cluster_purity_median']} over {r['trials']} trials"
        elif "shared_with_other_installs" in r:
            res = f"{r['shared_with_other_installs']:.1%} shared"
        else:
            res = "-"
        lines.append(f"| {r.get('attacker')} | {r.get('against', '-')} | {res} | {verdict} | {meaning} |")
    lines += ["", "Top features each detector used (AUC drop when shuffled):", ""]
    for r in results:
        if r and r.get("top_features"):
            lines.append(f"- {r['attacker']} vs {r['against']}: " + ", ".join(f"{k} {v}" for k, v in r["top_features"]))
    with open(os.path.join(outdir, "report.md"), "w") as f:
        f.write("\n".join(lines) + "\n")
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--personas", required=True)
    ap.add_argument("--takeout")
    ap.add_argument("--aol")
    ap.add_argument("--real-after", help="YYYY-MM-DD: only real searches from this day on")
    ap.add_argument("--real-before", help="YYYY-MM-DD: drop real searches from this day on (use your Elsewise install day)")
    ap.add_argument("--out", default="harness-out")
    a = ap.parse_args(argv)
    personas = load_personas(a.personas)
    real, real_source = [], None
    if a.takeout:
        real, real_source = load_takeout(a.takeout, after=a.real_after, before=a.real_before), "Google Takeout"
    elif a.aol:
        real, real_source = load_aol(a.aol), "AOL-format TSV"
    vocab = sorted({t for r in personas for t in tokenize(r["query"])})
    tmn = trackmenot_fakes(vocab)
    results = [attack_query(tmn, personas, "trackmenot (sanity)"), attack_session(tmn, personas, "trackmenot (sanity)"), pool_share(personas)]
    if real:
        results += [attack_query(personas, real, "real"), attack_session(personas, real, "real"), attack_cluster(personas, real)]
    meta = {"when": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"), "n_personas": len(personas), "n_real": len(real), "real_source": real_source}
    print(write_report(a.out, results, bool(real), meta))


if __name__ == "__main__":
    sys.exit(main())

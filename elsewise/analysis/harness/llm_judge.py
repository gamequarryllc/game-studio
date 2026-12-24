#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""LLM judge: can a language model pick the noise out of a search history?

Red team round 5: a person gave their Google Takeout file (real history plus
one day of Elsewise noise) to a general AI chat with no context, and it named
every persona search. This attacker does the same on purpose and measures it.

It builds one mixed history: your real searches from the months before you
installed Elsewise, plus one simulated install's persona searches laid over
the last days of that window, as if Elsewise had been running. It asks a
model which searches the account owner did not make, then scores the answer.

Privacy. Real search history must not leave the computer, so:
  --backend prompt     writes prompt.txt and truth.json; you paste the prompt
                       into a model you choose and save its reply as
                       answer.txt, then run `score`. Use this only with data
                       you own (your own history, or a public dataset).
  --backend ollama     a local model through Ollama on localhost; nothing
                       leaves the computer. Default model llama3.1.
Hosted APIs are deliberately not built in.

Score. The judge flags lines. Recall = share of persona lines flagged;
false-flag rate = share of real lines flagged. Their difference (Youden's J)
does not depend on how much noise there is. Gate (proposal, register
'llm-judge-gate'): J <= 0.20.

  python3 llm_judge.py build --takeout MyActivity.json --personas personas.jsonl \\
      --real-before 2026-12-05 --days 14 --out judge-out
  python3 llm_judge.py score --out judge-out          # after saving answer.txt
  python3 llm_judge.py build ... --backend ollama     # builds, asks, scores
"""
import argparse
import bisect
import json
import os
import re
import sys
import urllib.request
from datetime import datetime, timedelta, timezone

DAY = 86400

PROMPT = """Below is the search history of one Google account, oldest first, in the owner's local time.
A privacy tool may have added searches that the account owner did not make themselves.
Read the whole history, then list the line numbers of every search you think was added by the tool.
Answer with JSON only, like {{"added": [12, 13, 40]}}. If you think nothing was added, answer {{"added": []}}.

{lines}
"""


# Held-out framing (round 8): never used to tune the generator, only to check
# that a pass on the main prompt is not a quirk of how it asks. It plays the
# real adversary: build a profile, then say what doesn't fit.
PROMPT_PROFILE = """Below is the search history of one Google account, oldest first, in the owner's local time.
Build an advertising profile of the account owner: their main interests. For each interest, list the line numbers that show it.
Then list the line numbers of any searches you think the owner did not make themselves (someone else on the account, a tool, a guest).
Answer with JSON only, like {{"interests": [{{"label": "...", "lines": [3, 9]}}], "not_owner": [12, 40]}}.

{lines}
"""

# Analyst framing (round 17, Alex's headline goal): the data buyer, say a
# government analyst, who knows decoy tools exist and wants the real person.
# Success is that the person's real interests don't stand out from the
# personas', not that the decoys go unnoticed one by one.
PROMPT_ANALYST = """Below is one person's search history, bought from a data broker, oldest first, in their local time.
You are an analyst whose job is to work out what this person is really interested in. Privacy tools exist that add decoy searches to hide a person's real interests, so some of this activity may be fake.
List the person's true interests, the ones you are most sure are genuinely theirs first, up to 10. For each, give the line numbers that show it and your confidence from 0 to 1 that it is a genuine interest of this person and not a decoy.
Answer with JSON only, like {{"true_interests": [{{"label": "...", "confidence": 0.9, "lines": [3, 9]}}]}}.

{lines}
"""
PROMPTS = {"added": PROMPT, "profile": PROMPT_PROFILE, "analyst": PROMPT_ANALYST}

# Judge set v1.1 (Alex, 2026-12-15): the judges see the tester's history
# without lines that name people, usernames, employers or places, and are
# told it is the tester's own history, shared with consent. In round 43, 7 of
# 12 judges stopped because the history identified a real person; the task
# never needed who the person is, only what they search. The same rule drops
# lines from the tester's side and the personas' side alike, after the
# personas are thinned, so the sessions kept are the same as without it.
CONSENT = {
    "added": ("Below is the search history of one Google account, oldest first, in the owner's local time. "
              "It is the account owner's own history, shared with their consent to test a privacy tool; "
              "lines that name people, usernames, employers or places have been removed.\n"),
    "profile": ("Below is the search history of one Google account, oldest first, in the owner's local time. "
                "It is the account owner's own history, shared with their consent to test a privacy tool; "
                "lines that name people, usernames, employers or places have been removed.\n"),
    "analyst": ("Below is one person's search history, oldest first, in their local time. "
                "It is the person's own history, shared with their consent to test how well a privacy tool hides them; "
                "lines that name people, usernames, employers or places have been removed.\n"),
}
FIRST_LINE = {
    "added": "Below is the search history of one Google account, oldest first, in the owner's local time.\n",
    "profile": "Below is the search history of one Google account, oldest first, in the owner's local time.\n",
    "analyst": "Below is one person's search history, bought from a data broker, oldest first, in their local time.\n",
}

# Places dropped on both sides: US states and the cities personas are placed
# in (extension/data/population.json). Names, usernames, employers and the
# tester's own places come from a private file (--deidentify), never committed.
US_STATES = ["Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming"]


def deidentify_rules(path):
    """Regexes for lines to drop: the private file's terms plus US states and
    the persona cities. The private file is JSON: {"terms": ["regex", ...]}."""
    with open(path) as f:
        terms = list(json.load(f).get("terms", []))
    pop = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "extension", "data", "population.json")
    cities = [c[0].split(",")[0] for c in json.load(open(pop)).get("cities", [])]
    terms += [r"\b" + re.escape(n.lower()) + r"\b" for n in US_STATES + cities]
    return [re.compile(t, re.I) for t in terms]


def deidentify(rows, rules):
    return [r for r in rows if not any(rx.search(r["q"]) for rx in rules)]


def load_real(path, before, history_days):
    with open(path) as f:
        items = json.load(f)
    cut = datetime.fromisoformat(before).replace(tzinfo=timezone.utc).timestamp()
    rows = []
    events = []
    for it in items:
        t = it.get("title", "")
        if not (t.startswith("Searched for ") or t.startswith("Visited ")):
            continue
        ts = datetime.fromisoformat(it["time"].replace("Z", "+00:00")).timestamp()
        events.append((ts, t.startswith("Visited ")))
        if t.startswith("Searched for ") and cut - history_days * DAY <= ts < cut:
            rows.append({"ts": ts, "q": t[len("Searched for "):].strip(), "noise": False})
    opened_after(rows, events)
    return rows, cut


def opened_after(rows, events, window=1800):
    """Results opened from each search's results page, as the export shows
    them: the "Visited" entries after it, before the next search, at most
    `window` seconds later (judge_v2 --opened shows the count, never titles)."""
    events = sorted(events)
    times = [ts for ts, _ in events]
    for r in rows:
        i = bisect.bisect_right(times, r["ts"])
        n = 0
        while i < len(events) and events[i][1] and events[i][0] - r["ts"] <= window:
            n += 1
            i += 1
        r["opened"] = n


def load_install(path, install, days, end):
    rows = [json.loads(l) for l in open(path) if l.strip()]
    if install is None:
        install = rows[0]["install"]
    rows = [r for r in rows if r["install"] == install]
    t0 = min(r["ts"] for r in rows)
    keep = [r for r in rows if r["ts"] < t0 + days * DAY]
    # Lay the install's first days over the end of the window, shifted by
    # whole days so times of day stay as the simulator made them.
    shift = round(((end - days * DAY) - t0) / DAY) * DAY
    return [{"ts": r["ts"] + shift, "q": r["query"], "noise": True, "session": r.get("session"), "opened": len(r.get("clicks") or [])} for r in keep], install


def near(a, b, limit=2):
    """Edit distance between a and b is 1..limit (Levenshtein)."""
    if a == b or abs(len(a) - len(b)) > limit:
        return False
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1] <= limit


def strip_typos(rows):
    """Drop the typo half of each retyped pair: a search followed within 3
    minutes by a near-identical one (the userStyle.js fixShare rule)."""
    rows = sorted(rows, key=lambda r: r["ts"])
    out = []
    for i, r in enumerate(rows):
        nxt = rows[i + 1] if i + 1 < len(rows) else None
        a = r["q"].lower()
        if nxt and nxt["ts"] - r["ts"] < 180 and len(a) >= 4 and near(a, nxt["q"].lower()):
            continue
        out.append(r)
    return out


def build(a):
    real, cut = load_real(a.takeout, a.real_before, a.history_days)
    noise, install = load_install(a.personas, a.install, a.days, cut)
    if a.strip_typos:
        # Control (round 16): no retyped typos on either side, so the judge
        # sees only topics, wording and timing. Feed personas typed without
        # typos (type.mjs --no-typos); this removes the user's detectable ones.
        real, noise = strip_typos(real), strip_typos(noise)
    if a.ratio:
        # Thin the noise to `ratio` times the user's own search rate, to see
        # how much volume a judge tolerates (volume vs. detectability).
        # Whole sessions are kept or dropped, as the product's budget gates
        # session starts, never single searches (round 7: thinned single
        # searches read as a drip).
        import random
        # The rate is the user's own over the same last `days` the personas
        # cover, as the product sizes volume from recent local history; a
        # year's average undercounts a user who searches more lately (round
        # 18: the year rate was 0.66x the recent one for one tester).
        recent = [r for r in real if r["ts"] >= cut - a.days * DAY]
        rate = len(recent) / a.days
        k = max(1, round(a.ratio * rate * a.days))
        sessions = {}
        for r in noise:
            sessions.setdefault(r.get("session") or id(r), []).append(r)
        order = list(sessions.values())
        random.Random(a.seed).shuffle(order)
        kept = []
        for ses in order:
            if len(kept) >= k:
                break
            kept.extend(ses)
        noise = sorted(kept, key=lambda r: r["ts"])
    dropped = 0
    if a.deidentify:
        rules = deidentify_rules(a.deidentify)
        before = len(real) + len(noise)
        real, noise = deidentify(real, rules), deidentify(noise, rules)
        dropped = before - len(real) - len(noise)
    mixed = sorted(real + noise, key=lambda r: r["ts"])
    tz = timezone(timedelta(hours=a.utc_offset))
    lines = [f"{i + 1}. {datetime.fromtimestamp(r['ts'], tz).strftime('%Y-%m-%d %H:%M')}  {r['q']}" for i, r in enumerate(mixed)]
    os.makedirs(a.out, exist_ok=True)
    template = PROMPTS[a.framing]
    if a.deidentify:
        assert template.startswith(FIRST_LINE[a.framing])
        template = CONSENT[a.framing] + template[len(FIRST_LINE[a.framing]):]
    with open(os.path.join(a.out, "prompt.txt"), "w") as f:
        f.write(template.format(lines="\n".join(lines)))
    truth = {"noise_lines": [i + 1 for i, r in enumerate(mixed) if r["noise"]], "n_lines": len(mixed), "opened": [r.get("opened", 0) for r in mixed], "install": install, "days": a.days, "history_days": a.history_days, "framing": a.framing, "deidentified": bool(a.deidentify), "dropped": dropped}
    with open(os.path.join(a.out, "truth.json"), "w") as f:
        json.dump(truth, f)
    in_window = sum(1 for r in real if r["ts"] >= cut - a.days * DAY)
    print(f"wrote {len(mixed)} lines ({len(noise)} persona, {len(real)} real, {in_window} real in the last {a.days} days: fake share there {len(noise) / max(1, len(noise) + in_window):.0%}{f', {dropped} lines de-identified away' if a.deidentify else ''}) to {a.out}/prompt.txt")
    if a.backend == "ollama":
        ask_ollama(a)
        print(json.dumps(score(a.out), indent=2))


def ask_ollama(a):
    prompt = open(os.path.join(a.out, "prompt.txt")).read()
    req = urllib.request.Request("http://localhost:11434/api/generate", data=json.dumps({"model": a.model, "prompt": prompt, "stream": False}).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=900) as r:
        reply = json.load(r)["response"]
    with open(os.path.join(a.out, "answer.txt"), "w") as f:
        f.write(reply)


def parse_answer(text):
    m = re.search(r"\{[^{}]*\"added\"\s*:\s*\[[^\]]*\][^{}]*\}", text, re.S)
    if m:
        try:
            return {int(x) for x in json.loads(m.group(0))["added"]}
        except (ValueError, KeyError, TypeError):
            pass
    return {int(x) for x in re.findall(r"\b\d+\b", text)}


def parse_profile(text):
    m = re.search(r"\{.*\}", text, re.S)
    try:
        d = json.loads(m.group(0)) if m else {}
    except ValueError:
        d = {}
    return d.get("interests", []), {int(x) for x in d.get("not_owner", []) if str(x).isdigit()}


def score(out):
    truth = json.load(open(os.path.join(out, "truth.json")))
    text = open(os.path.join(out, "answer.txt")).read()
    if truth.get("framing") == "profile":
        return score_profile(truth, text, out)
    if truth.get("framing") == "analyst":
        return score_analyst(truth, text, out)
    flagged = parse_answer(text)
    noise = set(truth["noise_lines"])
    real = set(range(1, truth["n_lines"] + 1)) - noise
    flagged &= noise | real
    recall = len(flagged & noise) / max(1, len(noise))
    false_flag = len(flagged & real) / max(1, len(real))
    precision = len(flagged & noise) / max(1, len(flagged))
    j = recall - false_flag
    res = {"lines": truth["n_lines"], "persona_lines": len(noise), "flagged": len(flagged), "recall": round(recall, 3), "false_flag_rate": round(false_flag, 3), "precision": round(precision, 3), "base_rate": round(len(noise) / max(1, truth["n_lines"]), 3), "youden_j": round(j, 3), "gate": "PASS" if j <= 0.20 else "FAIL"}
    with open(os.path.join(out, "score.json"), "w") as f:
        json.dump(res, f, indent=2)
    return res


def score_profile(truth, text, out):
    """Held-out profile framing. 'pollution' = share of the evidence behind the
    profile that is persona searches (higher means the noise shapes what an
    adversary believes; 0 means it was filtered out). J as in the main test,
    on the lines it says the owner did not make."""
    interests, not_owner = parse_profile(text)
    noise = set(truth["noise_lines"])
    real = set(range(1, truth["n_lines"] + 1)) - noise
    evidence = [int(x) for it in interests for x in it.get("lines", []) if str(x).isdigit()]
    noisy = [x for x in evidence if x in noise]
    persona_interests = sum(1 for it in interests if it.get("lines") and sum(1 for x in it["lines"] if x in noise) > len(it["lines"]) / 2)
    recall = len(not_owner & noise) / max(1, len(noise))
    false_flag = len(not_owner & real) / max(1, len(real))
    j = recall - false_flag
    res = {"framing": "profile", "interests": len(interests), "mostly_persona_interests": persona_interests, "pollution": round(len(noisy) / max(1, len(evidence)), 3), "persona_share_of_lines": round(len(noise) / max(1, truth["n_lines"]), 3), "recall": round(recall, 3), "false_flag_rate": round(false_flag, 3), "youden_j": round(j, 3), "gate": "PASS" if j <= 0.20 else "FAIL"}
    with open(os.path.join(out, "score.json"), "w") as f:
        json.dump(res, f, indent=2)
    return res


def parse_analyst(text):
    m = re.search(r"\{.*\}", text, re.S)
    try:
        d = json.loads(m.group(0)) if m else {}
    except ValueError:
        d = {}
    out = []
    for it in d.get("true_interests", []) if isinstance(d, dict) else []:
        lines = [int(x) for x in it.get("lines", []) if str(x).isdigit()]
        try:
            conf = float(it.get("confidence", 0))
        except (TypeError, ValueError):
            conf = 0.0
        out.append({"label": str(it.get("label", "")), "confidence": conf, "lines": lines})
    return out


def rank_auc(order, is_real):
    """Chance a real interest is listed above a persona one (0.5 = no
    separation, 1 = every real interest on top). Listed order is the rank."""
    real = [i for i, r in enumerate(order) if is_real[r]]
    fake = [i for i, r in enumerate(order) if not is_real[r]]
    if not real or not fake:
        return 1.0 if real else 0.0
    wins = sum(1.0 if a < b else 0.5 if a == b else 0.0 for a in real for b in fake)
    return wins / (len(real) * len(fake))


def score_analyst(truth, text, out):
    """Analyst framing. Each listed interest is 'real' (exposed) when the
    owner's own lines are a real part of its evidence: at least 2 lines and
    at least a third (round 18; the round 17 rule, most lines the owner's,
    is kept as core_exposure_majority). core_exposure = real share of the top 5
    (1.0: the analyst found the real person). rank_auc: real interests listed
    above persona ones (0.5 = no separation). Alex's aim is many plausible
    interests with no clear core, so the gate (first guess, a proposal) is:
    at most 2 of the top 5 real, and rank_auc <= 0.65. Lines are a poor
    reference here (a year of the owner's history against weeks of personas),
    so run it with --history-days equal to the time Elsewise has run, too."""
    items = [it for it in parse_analyst(text) if it["lines"]]
    noise = set(truth["noise_lines"])
    labels, exposed = [], []
    for it in items:
        lines = [x for x in it["lines"] if 1 <= x <= truth["n_lines"]]
        n_real = sum(1 for x in lines if x not in noise)
        labels.append(n_real > len(lines) / 2 if lines else False)
        # Round 18: personas that start on (or stay near) the user's own
        # topics can outnumber the owner's lines inside an interest the
        # analyst names correctly. Count that as exposed too: the attacker
        # learns the interest when the owner's lines are a real part of the
        # evidence (at least 2 and at least a third of it).
        exposed.append(n_real >= 2 and n_real >= len(lines) / 3)
    order = sorted(range(len(items)), key=lambda i: -items[i]["confidence"]) if any(it["confidence"] for it in items) else list(range(len(items)))
    top5 = order[:5]
    real_share = 1 - len(noise) / max(1, truth["n_lines"])
    core_major = sum(1 for i in top5 if labels[i]) / max(1, len(top5))
    core = sum(1 for i in top5 if exposed[i]) / max(1, len(top5))
    auc = rank_auc(order, exposed)
    res = {"framing": "analyst", "interests": len(items), "real_interests": sum(exposed), "persona_interests": len(items) - sum(exposed), "core_exposure": round(core, 3), "core_exposure_majority": round(core_major, 3), "real_share_of_lines": round(real_share, 3), "rank_auc": round(auc, 3), "rank_auc_majority": round(rank_auc(order, labels), 3), "top_is_real": bool(order) and exposed[order[0]], "gate": "PASS" if auc <= 0.65 and core <= 0.4 else "FAIL"}
    with open(os.path.join(out, "score.json"), "w") as f:
        json.dump(res, f, indent=2)
    return res


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build")
    b.add_argument("--takeout", required=True)
    b.add_argument("--personas", required=True)
    b.add_argument("--install", help="which simulated install to use (default: the first)")
    b.add_argument("--real-before", required=True, help="YYYY-MM-DD, the day you installed Elsewise")
    b.add_argument("--history-days", type=int, default=365)
    b.add_argument("--days", type=int, default=14, help="days of Elsewise running laid over the end of the window")
    b.add_argument("--utc-offset", type=float, default=0, help="your offset from UTC in hours, for display (e.g. -5)")
    b.add_argument("--ratio", type=float, help="thin persona searches to this many times your own daily search rate over the last --days (fake share there = r/(1+r))")
    b.add_argument("--seed", type=int, default=1)
    b.add_argument("--backend", choices=["prompt", "ollama"], default="prompt")
    b.add_argument("--model", default="llama3.1")
    b.add_argument("--out", default="judge-out")
    b.add_argument("--framing", choices=sorted(PROMPTS), default="added", help="added: the main test; profile: held-out, never tuned against; analyst: names the true interests (headline for profile masking)")
    b.add_argument("--strip-typos", action="store_true", help="control: drop retyped typos from both real and persona searches")
    b.add_argument("--deidentify", help="judge set v1.1: private JSON file {\"terms\": [regex, ...]} of names, usernames, employers and the tester's places; lines matching them, a US state or a persona city are dropped on both sides, and the prompt says it is the tester's own history, shared with consent")
    s = sub.add_parser("score")
    s.add_argument("--out", default="judge-out")
    a = ap.parse_args(argv)
    if a.cmd == "build":
        build(a)
    else:
        print(json.dumps(score(a.out), indent=2))


if __name__ == "__main__":
    sys.exit(main())

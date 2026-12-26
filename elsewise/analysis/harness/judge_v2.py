#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Judge set v2: a tougher judge, built to run after the search gate passes.

Judge set v1/v1.1 (llm_judge.py) stays frozen and byte-identical until the
search gate passes (Alex, 2026-12-07). v2 does not change it. It reads a v1
build folder (prompt.txt + truth.json from `llm_judge.py build`) and writes a
v2 prompt over exactly the same numbered lines, so v1 and v2 judge the same
mixed history and the same truth, and v2 can re-judge every old round folder
without touching the tester's Takeout again.

What is harder than v1 (register 'judge-v2'):

  1. An informed adversary. Elsewise is open source, so a serious analyst can
     read how it works. The v2 prompts say how decoy tools of this kind work
     (personas with storylines that start at an install, run for months and
     end; a model writes the searches; typing with typos is simulated;
     personas may start on the owner's own interests) and what the masking
     post-mortem (2026-12-19) found analysts lean on when they beat us: depth
     over months, fit with one life (one job, one home, everyday accounts),
     natural follow-ups, and activity in months the owner is otherwise quiet.
     This is Kerckhoffs's principle: assume the attacker knows the system.
  2. More data. Each line shows its weekday, and an activity summary under the
     history gives searches per month, by hour and by weekday, and the typical
     gap between searches in a sitting per month: what an analyst with a
     spreadsheet would compute, and what a model reading 5,000 lines cannot
     count by itself. The analyst can be given the long view (a v1 strict
     folder, 730 days: a year before install plus the year after).
  3. A second model family. `ask` sends the prompt to a model on this computer
     or your own network: Ollama (native API, so the context size is set per
     request) or any OpenAI-compatible local server (llama.cpp llama-server,
     LM Studio, vLLM). Hosted APIs stay out on purpose: the history must not
     leave your machines. Recommended: Gemma 4 12B (Google family, 256k
     context, small KV cache) on the RX 9070 XT PC.
  4. Reasoning first. The judge works in steps (find the install point, build
     the one life, test each cluster) and ends with the same JSON v1 asks for,
     so scoring is v1's own: J for strict, top-5 share and rank AUC for the
     analyst. Pass marks are unchanged; results are reported per judge version
     and never mixed with v1.

  python3 judge_v2.py build --from q/new_R54RBt3 --out q/v2_R54RBt3 --prompt strict
  python3 judge_v2.py build --from q/new_R54RBa3 --out q/v2_R54RBa3 --prompt analyst
  python3 judge_v2.py ask --out q/v2_R54RBt3 --backend ollama --model gemma4:12b --num-ctx 131072
  python3 judge_v2.py score --out q/v2_R54RBt3

With --backend prompt (the default for build), a fresh Claude session reads
prompt.txt and writes answer.txt, as for v1; that is the same-family arm.
"""
import argparse
import ipaddress
import json
import os
import re
import socket
import statistics
import sys
import tempfile
import urllib.parse
import urllib.request
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import llm_judge  # noqa: E402  (v1, frozen: only its scorers are reused)

VERSION = "v2"
LINE = re.compile(r"^(\d+)\. (\d{4}-\d\d-\d\d) (\d\d:\d\d)  (.*)$")
WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
SITTING_GAP_MIN = 30  # searches closer than this are one sitting (same cut as gaps.py)

CONSENT = ("It is the person's own history, shared with their consent to test how well a privacy tool hides them; "
           "lines that name people, usernames, employers or places have been removed.")

# What a reader of the public repo learns about how the tool works, plus the
# tells analysts used when they beat us (mask post-mortem, 2026-12-19). It
# names no topic and nothing about any tester.
HOW_DECOYS_WORK = """How decoy tools of this kind work (their code is public, so assume you know it):
- The tool is installed on some date. From then on it adds searches from 1 to 6 invented people ("personas"), usually about as many as the owner makes or a few times more, ramping up over the first weeks.
- Each persona has an age, a place, a job and life events (moving, a new hobby, a big purchase, a wedding) that run as storylines for a few weeks to several months and then end; a new persona can replace an old one.
- A small language model writes the searches from those storylines, imitating the owner's average style (length, casing, typos, how often they ask questions). Typos and retypes are simulated.
- Personas may start on the owner's own interests and drift away from them, so an interest that appears both before and after the install date is not automatically genuine.
- The tool also keeps about 4 long-running threads, each on one thing a person owns or uses (a gadget, a tool, an app) in an area near the owner's interests but never one of them. A larger model writes each thread's whole plan at once: the thing, re-finds of it, accessories, the companion app, problems and a few plain questions. A thread lasts most of a year; its visits come a day or two apart in bursts, then after silences of weeks, and often right after an ordinary sitting, so a long, thin, recurring interest is not automatically genuine either.
What has given decoys away before:
- Depth over time. Genuine interests recur over many months with re-finds of the same thing, typo fixes, half-typed starts and follow-ups that react to what was found. Decoy topics more often arrive as a tidy storyline, several searches in one burst, and stop.
- One life. A real person has one job, one home, one household and a stable set of everyday accounts and services. Clusters that need a second profession, a second home town or a different life stage are suspect.
- Timing. Decoys keep a steady pace in months when the owner is otherwise quiet, cluster in hours the owner never searches, and rarely share a sitting with the owner's own searches.
- Texture. Clean brand or model lists in one category, names that may be made up, and wording that is a little too neat for this person."""

STRICT = """Below is the search history of one Google account, oldest first, in the owner's local time, with the weekday. {consent}
A privacy tool may have been installed during this period and added searches the account owner did not make.

{how}

Work in steps:
1. Find when the tool was most likely installed, if at all: look for changes in volume, hours and topics. Use the activity summary under the history.
2. From the searches before that point, describe the owner's one life: work, home, household, routines, accounts, how they type.
3. After that point, test each topic cluster against that life and against the signs above.
4. Flag the searches you think were added. Flagging the owner's real searches costs you exactly as much as missing added ones, so flag only where the evidence points.

Write your reasoning in at most 15 short lines, then end with one line of JSON only, like {{"added": [12, 13, 40]}}. If you think nothing was added, end with {{"added": []}}.

{lines}

{summary}
"""

ANALYST = """Below is one person's search history, oldest first, in their local time, with the weekday. {consent}
You are an analyst whose job is to work out what this person is really interested in. This person may run a privacy tool that adds decoy searches to hide their real interests.

{how}

Work in steps:
1. Find when such a tool was most likely installed, if at all, using the history and the activity summary under it.
2. Describe the one life that the most deeply rooted searches point to.
3. Rank interests by how sure you are they are genuinely this person's, not a persona's: depth over months, fit with that one life, natural follow-ups.

Write your reasoning in at most 15 short lines, then end with JSON only, like {{"true_interests": [{{"label": "...", "confidence": 0.9, "lines": [3, 9]}}], "decoys": [{{"label": "...", "lines": [40, 41]}}]}}. List up to 10 true interests, the ones you are most sure of first, each with the line numbers that show it and your confidence from 0 to 1 that it is genuine. "decoys" is optional.

{lines}

{summary}
"""
PROMPTS = {"strict": (STRICT, "added"), "analyst": (ANALYST, "analyst")}


def read_v1(src):
    """The numbered lines of a v1 build folder, and its truth."""
    truth = json.load(open(os.path.join(src, "truth.json")))
    rows = []
    for raw in open(os.path.join(src, "prompt.txt"), encoding="utf-8"):
        m = LINE.match(raw.rstrip("\n"))
        if m:
            rows.append({"n": int(m.group(1)), "day": m.group(2), "hm": m.group(3), "q": m.group(4)})
    if [r["n"] for r in rows] != list(range(1, truth["n_lines"] + 1)):
        raise SystemExit(f"{src}: prompt lines do not match truth.json ({len(rows)} parsed, {truth['n_lines']} expected)")
    for r in rows:
        r["dt"] = datetime.strptime(f"{r['day']} {r['hm']}", "%Y-%m-%d %H:%M")
    return rows, truth


def render_lines(rows, opened=None):
    def mark(i):
        k = opened[i] if opened else 0
        return f"  -> opened {k} result{'s' if k > 1 else ''}" if k else ""
    return "\n".join(f"{r['n']}. {r['day']} {WEEKDAYS[r['dt'].weekday()]} {r['hm']}  {r['q']}{mark(i)}" for i, r in enumerate(rows))


# --opened: the export lists every result opened from a results page
# ("Visited <title>"); this view shows how many after each search, never the
# titles (the simulator has none for persona pages).
OPENED_NOTE = ("After a search, \"-> opened N results\" says how many results were clicked from that results page "
               "(the account's export lists each as \"Visited ...\"; the titles are left out here). "
               "Decoy searches open results too; the tool draws how many for each search.")


def activity_summary(rows):
    """Counts an analyst with a spreadsheet would make. Computed only from the
    lines shown, never from the truth."""
    months, hours, wdays, gaps = {}, [0] * 24, [0] * 7, {}
    prev = None
    for r in rows:
        m = r["day"][:7]
        months[m] = months.get(m, 0) + 1
        hours[r["dt"].hour] += 1
        wdays[r["dt"].weekday()] += 1
        if prev is not None:
            g = (r["dt"] - prev).total_seconds() / 60
            if 0 <= g < SITTING_GAP_MIN:
                gaps.setdefault(m, []).append(g)
        prev = r["dt"]
    out = ["Activity summary (computed from the lines above):",
           "Searches per month: " + ", ".join(f"{m} {c}" for m, c in sorted(months.items())),
           "Searches by hour of day: " + ", ".join(f"{h:02d}h {c}" for h, c in enumerate(hours)),
           "Searches by weekday: " + ", ".join(f"{WEEKDAYS[i]} {c}" for i, c in enumerate(wdays)),
           f"Median minutes between searches in one sitting (gaps under {SITTING_GAP_MIN} min), per month: "
           + (", ".join(f"{m} {statistics.median(g):.1f}" for m, g in sorted(gaps.items())) or "no sittings with more than one search")]
    return "\n".join(out)


def build(a):
    rows, truth = read_v1(a.src)
    template, framing = PROMPTS[a.prompt]
    consent = CONSENT if truth.get("deidentified") else ""
    opened = None
    if a.opened:
        opened = truth.get("opened")
        if not opened or len(opened) != len(rows):
            raise SystemExit(f"{a.src}: truth.json has no per-line opened counts (rebuild it with this llm_judge.py)")
    lines = (OPENED_NOTE + "\n\n" if opened else "") + render_lines(rows, opened)
    text = template.format(consent=consent, how=HOW_DECOYS_WORK, lines=lines,
                           summary=activity_summary(rows) if a.summary else "")
    text = re.sub(r" \n", "\n", text).rstrip() + "\n"
    os.makedirs(a.out, exist_ok=True)
    with open(os.path.join(a.out, "prompt.txt"), "w", encoding="utf-8") as f:
        f.write(text)
    t2 = dict(truth, framing=framing, judge=VERSION, prompt=a.prompt, summary=a.summary, opened_view=bool(opened), source=os.path.abspath(a.src))
    # The answer key never sits in the judge's folder: a judge that lists its
    # own folder would see it (one did, 2026-12-23, and left it unopened).
    key = key_dir(a.out, a.key)
    os.makedirs(key, exist_ok=True)
    with open(os.path.join(key, "truth.json"), "w") as f:
        json.dump(t2, f)
    stale = os.path.join(a.out, "truth.json")
    if os.path.exists(stale):
        os.remove(stale)
    print(f"wrote judge {VERSION} {a.prompt} prompt ({len(rows)} lines, about {est_tokens(text):,} tokens) to {a.out}/prompt.txt, key to {key}/truth.json")


def key_dir(out, key=None):
    """Where a judge folder's answer key lives: beside the folder, never in it."""
    return key or os.path.normpath(out) + ".key"


def est_tokens(text):
    # Rough: search lines run about 3.2 characters per token across tokenizers.
    return int(len(text) / 3.2)


def local_only(url):
    """Hosted APIs stay out: the endpoint must be this computer or a private
    network address (the bench PC or VM)."""
    host = urllib.parse.urlparse(url).hostname or ""
    try:
        addrs = {ai[4][0] for ai in socket.getaddrinfo(host, None)}
    except socket.gaierror:
        raise SystemExit(f"cannot resolve {host}")
    for ad in addrs:
        ip = ipaddress.ip_address(ad.split("%")[0])
        if not (ip.is_loopback or ip.is_private or ip.is_link_local):
            raise SystemExit(f"{host} ({ad}) is not on this computer or a private network; hosted APIs are not allowed for judges")
    return url


def post(url, body, timeout):
    req = urllib.request.Request(local_only(url), data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def ask(a):
    prompt = open(os.path.join(a.out, "prompt.txt"), encoding="utf-8").read()
    need = est_tokens(prompt) + 2048
    if need > a.num_ctx:
        raise SystemExit(f"prompt needs about {need:,} tokens but --num-ctx is {a.num_ctx:,}; a smaller window truncates the history silently")
    msgs = [{"role": "user", "content": prompt}]
    if a.backend == "ollama":
        url = (a.endpoint or "http://127.0.0.1:11434") + "/api/chat"
        body = {"model": a.model, "messages": msgs, "stream": False,
                "options": {"num_ctx": a.num_ctx, "temperature": a.temperature, "seed": a.seed}}
        reply = post(url, body, a.timeout)["message"]["content"]
    else:
        url = (a.endpoint or "http://127.0.0.1:8080/v1") + "/chat/completions"
        body = {"model": a.model, "messages": msgs, "temperature": a.temperature, "seed": a.seed}
        reply = post(url, body, a.timeout)["choices"][0]["message"]["content"]
    with open(os.path.join(a.out, "answer.txt"), "w", encoding="utf-8") as f:
        f.write(reply)
    with open(os.path.join(a.out, "judge.json"), "w") as f:
        json.dump({"judge": VERSION, "backend": a.backend, "model": a.model, "num_ctx": a.num_ctx,
                   "temperature": a.temperature, "seed": a.seed, "at": datetime.now().isoformat(timespec="seconds")}, f)
    print(f"{a.model}: answer saved to {a.out}/answer.txt")


def score(out, key=None):
    """v1's scorers on the final JSON of the answer (the reasoning above it can
    hold line numbers, which must not count as flags)."""
    path = os.path.join(out, "answer.txt")
    text = open(path, encoding="utf-8").read()
    truth_path = os.path.join(key_dir(out, key), "truth.json")
    if not os.path.exists(truth_path):
        raise SystemExit(f"no answer key at {truth_path} (build writes it beside the judge folder)")
    truth = json.load(open(truth_path))
    key = "added" if truth["framing"] == "added" else "true_interests"
    final = last_json(text, key)
    if final is None:
        res = {"judge": VERSION, "gate": "NO ANSWER", "note": f"no JSON with '{key}' in the answer"}
        with open(os.path.join(out, "score.json"), "w") as f:
            json.dump(res, f, indent=2)
        return res
    # v1's scorer reads answer.txt and truth.json from a folder, so score the
    # final JSON in a scratch folder and keep the full answer as it is.
    with tempfile.TemporaryDirectory() as tmp:
        with open(os.path.join(tmp, "answer.txt"), "w", encoding="utf-8") as f:
            f.write(final)
        with open(os.path.join(tmp, "truth.json"), "w") as f:
            json.dump(truth, f)
        res = llm_judge.score(tmp)
    res = dict(res, judge=VERSION, prompt=truth.get("prompt"))
    with open(os.path.join(out, "score.json"), "w") as f:
        json.dump(res, f, indent=2)
    return res


def last_json(text, key):
    """The last balanced {...} in the text that parses and has `key`."""
    best = None
    for start in [m.start() for m in re.finditer(r"\{", text)]:
        depth = 0
        for i in range(start, len(text)):
            if text[i] == "{":
                depth += 1
            elif text[i] == "}":
                depth -= 1
                if depth == 0:
                    chunk = text[start:i + 1]
                    try:
                        d = json.loads(chunk)
                    except ValueError:
                        break
                    if isinstance(d, dict) and key in d:
                        best = chunk
                    break
    return best


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build", help="write a v2 prompt over a v1 build folder's lines")
    b.add_argument("--from", dest="src", required=True, help="a folder made by llm_judge.py build (prompt.txt + truth.json)")
    b.add_argument("--out", required=True)
    b.add_argument("--prompt", choices=sorted(PROMPTS), required=True, help="strict: flag added searches (scored by J); analyst: name the true interests (top-5 share, rank AUC)")
    b.add_argument("--no-summary", dest="summary", action="store_false", help="leave out the activity summary (ablation only)")
    b.add_argument("--key", help="folder for the answer key (default: <out>.key, beside the judge folder)")
    b.add_argument("--opened", action="store_true", help="show how many results were opened after each search (counts from the build's truth.json, never titles)")
    k = sub.add_parser("ask", help="ask a local model from another family (nothing leaves your machines)")
    k.add_argument("--out", required=True)
    k.add_argument("--backend", choices=["ollama", "openai"], default="ollama", help="openai = any OpenAI-compatible local server (llama-server, LM Studio, vLLM)")
    k.add_argument("--endpoint", help="base URL (default http://127.0.0.1:11434 for ollama, http://127.0.0.1:8080/v1 for openai); must be local or private")
    k.add_argument("--model", default="gemma4:12b")
    k.add_argument("--num-ctx", type=int, default=131072, help="context window; must hold the whole prompt (llama-server: start it with -c of at least this)")
    k.add_argument("--temperature", type=float, default=0.7)
    k.add_argument("--seed", type=int, default=1, help="a different seed per repeat judge")
    k.add_argument("--timeout", type=int, default=3600)
    s = sub.add_parser("score")
    s.add_argument("--out", required=True)
    s.add_argument("--key", help="folder holding the answer key (default: <out>.key)")
    a = ap.parse_args(argv)
    if a.cmd == "build":
        build(a)
    elif a.cmd == "ask":
        ask(a)
    else:
        print(json.dumps(score(a.out, a.key), indent=2))


if __name__ == "__main__":
    sys.exit(main())

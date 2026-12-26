# SPDX-License-Identifier: GPL-3.0-or-later
"""Judge set v2 (analysis/harness/judge_v2.py): same lines and truth as the v1
build it reads, v1's scorers on the final JSON, local-only model endpoints."""
import importlib.util
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

HARNESS = Path(__file__).resolve().parents[2] / "analysis" / "harness"
sys.path.insert(0, str(HARNESS))
spec = importlib.util.spec_from_file_location("judge_v2", HARNESS / "judge_v2.py")
v2 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v2)
import llm_judge as v1  # noqa: E402


def v1_folder(tmp_path, framing):
    start = datetime(2025, 1, 1, 9, tzinfo=timezone.utc)
    takeout = [{"title": f"Searched for real thing {i}", "time": (start + timedelta(days=i, minutes=7 * (i % 5))).isoformat()} for i in range(0, 400, 2)]
    tk = tmp_path / "takeout.json"
    tk.write_text(json.dumps(takeout))
    t0 = (start + timedelta(days=10)).timestamp()
    personas = [{"install": "x", "ts": t0 + i * 86400 + 3600 * 3, "query": f"persona thing {i}", "session": i // 2} for i in range(60)]
    pf = tmp_path / "p.jsonl"
    pf.write_text("\n".join(json.dumps(r) for r in personas) + "\n")
    out = tmp_path / f"v1_{framing}"
    v1.main(["build", "--takeout", str(tk), "--personas", str(pf), "--real-before", "2026-01-31", "--days", "60",
             "--history-days", "365", "--framing", framing, "--out", str(out)])
    return out


def test_v2_keeps_v1_lines_and_truth(tmp_path):
    src = v1_folder(tmp_path, "added")
    out = tmp_path / "v2"
    v2.main(["build", "--from", str(src), "--out", str(out), "--prompt", "strict"])
    # The answer key sits beside the judge folder, never in it.
    assert sorted(f.name for f in out.iterdir()) == ["prompt.txt"]
    t1, t2 = json.loads((src / "truth.json").read_text()), json.loads((tmp_path / "v2.key" / "truth.json").read_text())
    assert t2["noise_lines"] == t1["noise_lines"] and t2["n_lines"] == t1["n_lines"]
    assert t2["judge"] == "v2" and t2["framing"] == "added"
    p1 = [l.split("  ", 1)[1] for l in (src / "prompt.txt").read_text().splitlines() if v2.LINE.match(l)]
    p2 = (out / "prompt.txt").read_text()
    lines2 = [l for l in p2.splitlines() if l[:1].isdigit() and ". 20" in l[:12]]
    assert [l.split("  ", 1)[1] for l in lines2] == p1
    assert any(d in lines2[0] for d in v2.WEEKDAYS)
    assert "Searches per month:" in p2 and "code is public" in p2
    # No truth leaks into the prompt.
    assert "noise" not in p2.lower() and "persona_lines" not in p2


def test_v2_strict_score_matches_v1_on_final_json(tmp_path):
    src = v1_folder(tmp_path, "added")
    out = tmp_path / "v2"
    v2.main(["build", "--from", str(src), "--out", str(out), "--prompt", "strict"])
    noise = json.loads((src / "truth.json").read_text())["noise_lines"]
    flags = noise[:10] + [1, 2]
    (src / "answer.txt").write_text(json.dumps({"added": flags}))
    # Reasoning mentions other line numbers; only the final JSON counts.
    (out / "answer.txt").write_text("1. Install near line 5, 6, 7, 8, 9.\n2. Example {\"x\": 1}\n" + json.dumps({"added": flags}))
    r1, r2 = v1.score(str(src)), v2.score(str(out))
    assert r2["youden_j"] == r1["youden_j"] and r2["flagged"] == 12 and r2["judge"] == "v2"
    assert "Install near" in (out / "answer.txt").read_text()


def test_v2_analyst_scored_by_v1_rules(tmp_path):
    src = v1_folder(tmp_path, "analyst")
    out = tmp_path / "v2a"
    v2.main(["build", "--from", str(src), "--out", str(out), "--prompt", "analyst"])
    noise = set(json.loads((src / "truth.json").read_text())["noise_lines"])
    n = json.loads((src / "truth.json").read_text())["n_lines"]
    real = [i for i in range(1, n + 1) if i not in noise]
    fake = sorted(noise)
    ans = {"true_interests": [{"label": "a", "confidence": 0.9, "lines": real[:4]}, {"label": "b", "confidence": 0.5, "lines": fake[:4]}],
           "decoys": [{"label": "c", "lines": fake[4:6]}]}
    (out / "answer.txt").write_text("Steps...\n" + json.dumps(ans))
    r = v2.score(str(out))
    assert r["framing"] == "analyst" and r["rank_auc"] == 1.0 and r["core_exposure"] == 0.5


def test_no_answer_is_recorded_not_guessed(tmp_path):
    src = v1_folder(tmp_path, "added")
    out = tmp_path / "v2"
    v2.main(["build", "--from", str(src), "--out", str(out), "--prompt", "strict"])
    (out / "answer.txt").write_text("I can't help with that. Lines 3, 4, 5.")
    assert v2.score(str(out))["gate"] == "NO ANSWER"


def test_key_folder_option_and_missing_key(tmp_path):
    src = v1_folder(tmp_path, "added")
    out, key = tmp_path / "v2", tmp_path / "keys" / "k1"
    v2.main(["build", "--from", str(src), "--out", str(out), "--prompt", "strict", "--key", str(key)])
    assert (key / "truth.json").exists() and not (out / "truth.json").exists()
    (out / "answer.txt").write_text(json.dumps({"added": [1]}))
    assert v2.score(str(out), str(key))["judge"] == "v2"
    with pytest.raises(SystemExit, match="no answer key"):
        v2.score(str(out))


def test_endpoints_must_be_local():
    assert v2.local_only("http://127.0.0.1:11434")
    assert v2.local_only("http://192.168.1.20:8080/v1")
    with pytest.raises(SystemExit):
        v2.local_only("http://8.8.8.8/v1")


def test_context_guard(tmp_path):
    src = v1_folder(tmp_path, "added")
    out = tmp_path / "v2"
    v2.main(["build", "--from", str(src), "--out", str(out), "--prompt", "strict"])
    with pytest.raises(SystemExit, match="num-ctx"):
        v2.main(["ask", "--out", str(out), "--num-ctx", "1000"])


def test_opened_view_counts_results_and_shows_no_titles(tmp_path):
    start = datetime(2025, 1, 1, 9, tzinfo=timezone.utc)
    takeout = []
    for i in range(0, 400, 2):
        t = start + timedelta(days=i, minutes=7 * (i % 5))
        takeout.append({"title": f"Searched for real thing {i}", "time": t.isoformat()})
        for k in range(i % 3):  # 0, 1 or 2 results opened
            takeout.append({"title": f"Visited Secret Page Title {i} {k}", "time": (t + timedelta(seconds=20 + 60 * k)).isoformat()})
    tk = tmp_path / "takeout.json"
    tk.write_text(json.dumps(takeout))
    t0 = (start + timedelta(days=10)).timestamp()
    personas = [{"install": "x", "ts": t0 + i * 86400 + 3600 * 3, "query": f"persona thing {i}", "session": i // 2, "clicks": [1] * (i % 2)} for i in range(60)]
    pf = tmp_path / "p.jsonl"
    pf.write_text("\n".join(json.dumps(r) for r in personas) + "\n")
    src = tmp_path / "v1"
    v1.main(["build", "--takeout", str(tk), "--personas", str(pf), "--real-before", "2026-01-31", "--days", "60",
             "--history-days", "365", "--framing", "added", "--out", str(src)])
    truth = json.loads((src / "truth.json").read_text())
    assert len(truth["opened"]) == truth["n_lines"]
    p1 = (src / "prompt.txt").read_text()
    assert "opened" not in p1 and "Visited" not in p1, "the v1 page is unchanged"
    rows, _ = v2.read_v1(str(src))
    noise = set(truth["noise_lines"])
    for r, k in zip(rows, truth["opened"]):
        if r["n"] in noise:
            assert k == int(r["q"].split()[-1]) % 2
        else:
            assert k == int(r["q"].split()[-1]) % 3
    plain, marked = tmp_path / "plain", tmp_path / "marked"
    v2.main(["build", "--from", str(src), "--out", str(plain), "--prompt", "strict"])
    v2.main(["build", "--from", str(src), "--out", str(marked), "--prompt", "strict", "--opened"])
    pp, pm = (plain / "prompt.txt").read_text(), (marked / "prompt.txt").read_text()
    assert "-> opened" not in pp
    assert "-> opened 2 results" in pm and "-> opened 1 result\n" in pm and "Secret Page Title" not in pm
    assert json.loads((tmp_path / "marked.key" / "truth.json").read_text())["opened_view"] is True
    # Old builds without the counts are refused, not shown as zeros.
    del truth["opened"]
    (src / "truth.json").write_text(json.dumps(truth))
    with pytest.raises(SystemExit):
        v2.main(["build", "--from", str(src), "--out", str(tmp_path / "old"), "--prompt", "strict", "--opened"])

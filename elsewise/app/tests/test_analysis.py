# SPDX-License-Identifier: GPL-3.0-or-later
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("compare", Path(__file__).resolve().parents[2] / "analysis" / "compare.py")
compare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(compare)

DAY = 86_400_000
REAL = ["Cycling", "Jazz", "Hiking", "Coffee", "Sci-fi Books"]


def export(noise_per_week):
    snaps = [{"readerId": "google", "at": 0, "ok": True, "topics": REAL}]
    for w in range(1, 10):
        noise = ["Moving & Relocation", "Cars", "Real Estate", "Weddings", "Dogs", "Travel"][: min(6, noise_per_week * w)]
        snaps.append({"readerId": "google", "at": w * 7 * DAY, "ok": True, "topics": REAL + noise})
    return {
        "measurement": {"baseline": {"google": {"at": 0, "topics": REAL}}, "snapshots": snaps, "corrections": {}},
        "state": {"personas": [{"injectedLabels": ["moving", "real estate", "cars", "weddings", "dogs", "travel"]}], "retired": []},
    }


def test_labels_match_dashboard_rules():
    assert compare.m1(["Cycling", "Moving & Relocation", "Jazz", "Cars"], ["Cycling", "Jazz"], ["moving", "cars"], {}) == 0.5
    assert compare.m2(["a", "b"], ["c", "d"]) == 1


def test_treatment_beats_control():
    r = compare.compare(export(0), export(2))
    m1 = r["metrics"]["m1"]
    assert m1["mean_difference"] < 0
    assert m1["ci95"][1] < 0
    assert m1["p_value"] < 0.05
    assert m1["day60"]["treatment"] < m1["day60"]["control"]

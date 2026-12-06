"""Re-run the writer's selection on a bench's raw answers, without the model.

The bench saves every candidate the model wrote and its confidence score
(<out>.raw.jsonl). When only the selection changes (filters, cut-offs,
picks), replaying those answers shows the effect at once instead of another
laptop run. Prompts can't change this way: the model saw the old history.

    python3 replay.py skeleton.jsonl style.json run.raw.jsonl out.jsonl
"""
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "app"))
from elsewise_app import writer  # noqa: E402


def replay(skeleton, style, raws):
    history, rows = {}, []
    for task in skeleton:
        raw = raws.get(task["id"], {})
        key = (task["persona"], task["interest"])
        taken = [q for (p, i), qs in history.items() if i == task["interest"] and p != task["persona"] for q in qs]
        rng = random.Random(str(task.get("id", "")) + str(task.get("persona", "")) + str(task.get("interest", "")))
        first = str(task.get("persona", "")).split(",")[0].strip()
        qs = writer.parse(raw.get("raw", "[]"), int(task["n"]), history.get(key, []), [first] if first else [], style, rng,
                          interest=str(task.get("interest", "")), read=task.get("names_read_before") or [], taken=taken,
                          scores=raw.get("scores") or {})
        history.setdefault(key, []).extend(qs)
        rows.append({"id": task["id"], "queries": qs})
    return rows


def main(argv):
    sk, st, raw, out = (Path(a) for a in argv[1:5])
    skeleton = [json.loads(l) for l in sk.read_text().splitlines() if l.strip()]
    raws = {r["id"]: r for r in (json.loads(l) for l in raw.read_text().splitlines() if l.strip())}
    rows = replay(skeleton, json.loads(st.read_text()), raws)
    out.write_text("".join(json.dumps(r) + "\n" for r in rows))
    qs = [q for r in rows for q in r["queries"]]
    words = [len(q.split()) for q in qs] or [0]
    print(f"{len(qs)} searches, {sum(1 for r in rows if not r['queries'])} empty sessions, "
          f"mean words {sum(words) / len(words):.2f}, one-word {sum(1 for w in words if w == 1) / len(words):.2f}")


if __name__ == "__main__":
    main(sys.argv)

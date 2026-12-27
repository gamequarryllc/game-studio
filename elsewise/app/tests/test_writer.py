# SPDX-License-Identifier: GPL-3.0-or-later
import io
import json
import os
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from elsewise_app import writer  # noqa: E402


class FakeResponse(io.BytesIO):
    def __init__(self, data: bytes, url: str) -> None:
        super().__init__(data)
        self._url = url

    def geturl(self) -> str:
        return self._url

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.close()


class WriterTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["ELSEWISE_HOME"] = self.tmp.name

    def tearDown(self) -> None:
        os.environ.pop("ELSEWISE_HOME", None)
        self.tmp.cleanup()

    def test_prompt_has_style_numbers_and_never_user_searches(self) -> None:
        task = {"persona": "Grace, 21, early career", "interest": "Drones", "n": 3,
                "names_read_before": ["DJI Mini 4 Pro"], "earlier": ["fpv drone"]}
        system, user = writer.build_prompt(task, {"meanWords": 2.4, "oneWord": 0.31, "lower": 0.95, "question": 0.05})
        self.assertIn("is the paperwhite waterproof", system)  # plain examples for a user who types 2.4 words
        self.assertIn("about 2.4 words", system)
        terse, _ = writer.build_prompt(task, {"meanWords": 1.4, "oneWord": 0.76, "lower": 0.93, "question": 0})
        self.assertIn('"kobo clara bw"', terse)
        self.assertIn("List the specific things", terse)
        self.assertIn("Today is", system)
        self.assertIn("exactly 3 strings", system)
        self.assertNotIn("Grace", user)
        self.assertIn("DJI Mini 4 Pro", user)
        self.assertIn("fpv drone", user)
        _, first = writer.build_prompt(dict(task, earlier=[]), None)
        self.assertIn("first time", first)

    def test_depth_stage_only_when_on_and_never_for_storylines(self) -> None:
        task = {"persona": "Grace, 21, early career", "interest": "Drones", "n": 2, "earlier": ["dji mini 4 pro"]}
        style = {"meanWords": 1.4, "oneWord": 0.76, "lower": 0.93, "question": 0}
        off = writer.build_prompt(task, style)
        self.assertEqual(off, writer.build_prompt(dict(task, sittings=12), style))  # knob off: prompt unchanged
        with mock.patch.dict(writer.WRITER, {"depthStages": True}):
            self.assertIsNone(writer.depth_stage(0))
            self.assertIn("getting to know", writer.depth_stage(2))
            self.assertIn("picked one or two", writer.depth_stage(4))
            _, late = writer.build_prompt(dict(task, sittings=12), style)
            self.assertIn("owns or uses one exact thing", late)
            _, arc = writer.build_prompt(dict(task, sittings=12, stage="narrow"), style)
            self.assertIn("comparing a few specific options", arc)
            self.assertNotIn("owns or uses", arc)
            self.assertEqual(writer.parse(json.dumps(["zola settings", "kobo", "rad power bike parts"]), 3, []), ["kobo"])
        self.assertEqual(writer.parse(json.dumps(["zola settings", "kobo"]), 2, []), ["zola settings", "kobo"])  # knob off: kept
        pats = writer.arc_label_patterns()
        self.assertTrue(any(p.match("Buying a Ford F-150") for p in pats))
        self.assertFalse(any(p.match("Drones") for p in pats))

    def test_work_stage_puts_the_sitting_at_work(self) -> None:
        # Round 40 (WORK): only the planner sends stage "work", with its knob on.
        task = {"id": 4, "persona": "Grace, 31, early career", "interest": "Work as a registered nurse", "n": 2, "earlier": [], "stage": "work"}
        _, user = writer.build_prompt(task, {"meanWords": 1.4, "oneWord": 0.76, "lower": 0.93, "question": 0})
        self.assertIn("Where they are with it: at work, in the middle of the job", user)
        _, plain = writer.build_prompt(dict(task, stage=None), {"meanWords": 1.4, "oneWord": 0.76, "lower": 0.93, "question": 0})
        self.assertNotIn("at work", plain)
        # Freeze v2: a work sentence and work examples instead of the shopping ones,
        # no "first time", and a tool glued to a support word is dropped.
        system, _ = writer.build_prompt(task, {"meanWords": 1.4, "oneWord": 0.76, "lower": 0.93, "question": 0})
        self.assertIn("This sitting is at work", system)
        self.assertIn("dentrix", system)
        self.assertNotIn("one close rival", system)
        self.assertNotIn("first time", user)
        kept = writer.parse('["zendesk support portal", "pyxis"]', 2, [], interest="Work as a registered nurse", work=True)
        self.assertEqual(kept, ["pyxis"])
    def test_after_stage_asks_for_names_of_what_they_have_and_drops_echoes(self) -> None:
        # Round 40 (AFTER): only the planner sends stage "after", with its knob on.
        task = {"id": 3, "persona": "Grace, 21, early career", "interest": "Owning a Honda CR-V", "n": 2, "earlier": [], "stage": "after"}
        _, user = writer.build_prompt(task, {"meanWords": 3.4, "oneWord": 0.1, "lower": 0.9, "question": 0.1})
        self.assertIn("lives with it now", user)
        self.assertIn("never new rival brands", user)
        text = '["honda cr-v settings", "honda cr-v hybrid", "weathertech floor mats"]'
        kept = writer.parse(text, 3, [], interest="Owning a Honda CR-V", after=True)
        self.assertNotIn("honda cr-v settings", kept)

    def test_thread_visits_keep_to_one_product_and_repeat_only_so_much(self) -> None:
        # Round 65 (THREADS v2, freeze v4): only the planner sends stage "thread", with its knob on.
        earlier = ["dji avata 2", "dji care", "dji fly", "part 107", "dji avata 2", "avata 2 propellers"]
        self.assertEqual(writer.thread_anchor(earlier), "dji avata 2")
        self.assertEqual(writer.thread_anchor(["reddit", "tesla app", "dji.com", "how to fly in rain", "dji neo"]), "dji neo")  # a product, not a site or app
        self.assertEqual(writer.thread_anchor(["reddit", "neovim", "dji.com"]), "neovim")  # v5: one word when no product came
        self.assertIsNone(writer.thread_anchor(["reddit", "tesla app"]))
        self.assertTrue(writer.product_like("kindle paperwhite") and not writer.product_like("tesla owners forum"))
        base = {"persona": "Grace, 21, early career", "interest": "Drones", "n": 1, "stage": "thread"}
        self.assertEqual(writer.thread_need(dict(base, id=1, earlier=[])), ("first", None))
        self.assertEqual(writer.thread_need(dict(base, id=1, earlier=["reddit"]))[0], "first")  # still nothing to follow
        needs = [writer.thread_need(dict(base, id=i, earlier=earlier)) for i in range(400)]
        self.assertTrue(all(a == "dji avata 2" for _, a in needs))
        share = {k: sum(n == k for n, _ in needs) / len(needs) for k, _ in writer.THREAD_NEEDS}
        for k, w in writer.THREAD_NEEDS:
            self.assertAlmostEqual(share[k], w, delta=0.08)
        self.assertEqual(writer.thread_need(dict(base, id=5, earlier=earlier)), writer.thread_need(dict(base, id=5, earlier=earlier)))
        # A name comes back until it is a third of the thread's searches (twice at least).
        self.assertTrue(writer.can_repeat("dji care", earlier) and writer.can_repeat("dji avata 2", earlier + ["x"] * 3))
        self.assertFalse(writer.can_repeat("dji avata 2", earlier))
        worn = ["dji avata 2"] * 4 + ["dji fly"] * 2
        self.assertIsNone(writer.thread_again(dict(base, id=3, earlier=worn), "dji avata 2"))
        self.assertTrue(all(writer.thread_need(dict(base, id=i, earlier=worn))[0] != "again" for i in range(200)))
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 1.0, "question": 0.03}
        ask = next(dict(base, id=i, earlier=earlier) for i in range(400) if needs[i][0] == "ask")
        system, user = writer.build_prompt(ask, terse, 4)
        self.assertIn(writer.NAMES_ASK, system)
        self.assertIn("keep coming back to: dji avata 2", user)
        self.assertNotIn("don't repeat any", user)
        # First visit: only a product name can start a thread.
        self.assertEqual(writer.parse('["reddit", "tesla app", "dji mini 4 pro", "dji.com", "avata"]', 1, [], first_thread=True, interest="Drones"), ["dji mini 4 pro"])
        self.assertEqual(writer.parse('["reddit", "traxxas", "rcgroups.com"]', 1, [], first_thread=True, interest="RC cars"), ["traxxas"])
        # Rivals, unrelated names and model numbers the thread never searched are dropped;
        # other personas' searches are not repeats of the thread's.
        kept = writer.parse('["dji mini 4 pro", "skydio x10", "avata 3", "dji fly app", "avata 2 battery"]', 2, earlier,
                            anchor="dji avata 2", read=["DJI Mini 4 Pro"], interest="Drones", taken=["avata 2 battery"])
        self.assertEqual(kept, ["dji fly app", "avata 2 battery"])
        # A looser made-up-name floor for searches that name the anchor.
        self.assertEqual(writer.parse('["dji avata 2 nd filters", "skydio"]', 1, earlier, anchor="dji avata 2", interest="Drones",
                                      scores={"dji avata 2 nd filters": -2.6, "skydio": -0.1}), ["dji avata 2 nd filters"])
        # Nothing new: look up again what the model repeated, while it may come back; else nothing.
        self.assertEqual(writer.parse('["dji care", "skydio x10"]', 1, earlier, anchor="dji avata 2", interest="Drones"), ["dji care"])
        self.assertEqual(writer.parse('["dji avata 2", "skydio x10"]', 1, earlier, anchor="dji avata 2", interest="Drones"), [])

        class Srv:
            calls = 0
            last_scores: dict = {}

            def chat(self, system, user, schema, max_tokens=200, temperature=None):
                Srv.calls += 1
                return json.dumps(["avata 2 propellers", "dji goggles 2", "fpv remote", "skydio 2"]), {}

        # v6: a first visit looks up a product the person read about, with no model.
        first = dict(base, id=9, earlier=[], names_read_before=["Remote ID", "DJI Avata 2", "dji.com"])
        self.assertEqual(writer.write_session(Srv(), first, terse)[0], ["dji avata 2"])
        self.assertEqual(Srv.calls, 0)
        long = earlier + ["avata 2 battery", "dji fly", "dji care refresh", "avata 2 nd filters"]
        needs = [writer.thread_need(dict(base, id=i, earlier=long)) for i in range(400)]
        agains = [dict(base, id=i, earlier=long) for i in range(400) if needs[i][0] == "again"]
        looked = [writer.write_session(Srv(), t, terse)[0] for t in agains]
        self.assertEqual(Srv.calls, 0)  # a one-search re-visit needs no model
        self.assertTrue(all(len(q) == 1 and q[0] in long and writer.can_repeat(q[0], long) for q in looked))
        self.assertAlmostEqual(sum(q == ["dji avata 2"] for q in looked) / len(looked), writer.THREAD_AGAIN_ANCHOR, delta=0.12)
        qs = writer.write_session(Srv(), dict(agains[0], n=2), terse)[0]
        self.assertIn(qs[0], long)
        self.assertEqual(len(qs), 2)
        self.assertEqual(Srv.calls, 1)

    def test_intents_only_when_on_steady_per_task_and_never_for_storylines(self) -> None:
        task = {"id": 7, "persona": "Grace, 21, early career", "interest": "Drones", "n": 2, "earlier": []}
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 0.93, "question": 0}
        plain = {"meanWords": 3.4, "oneWord": 0.1, "lower": 0.9, "question": 0.1}
        off = writer.build_prompt(task, terse)
        self.assertIn("one close rival", off[0])  # knob off: the round 31 prompt
        self.assertIsNone(writer.intent_for(task))
        with mock.patch.dict(writer.WRITER, {"intents": True}):
            it = writer.intent_for(task)
            self.assertIn(it, writer.INTENTS)
            self.assertEqual(it, writer.intent_for(dict(task)))  # same task, same purpose
            system, user = writer.build_prompt(task, terse)
            self.assertNotIn("one close rival", system)
            self.assertIn("one purpose", system)
            self.assertIn(f"Purpose this sitting: {it[2]}.", user)
            system_p, user_p = writer.build_prompt(task, plain)
            self.assertIn("every search serves it", system_p)
            self.assertIn(f"Purpose this sitting: {it[3]}.", user_p)
            # storylines keep their stage and the round 31 prompt
            self.assertIsNone(writer.intent_for(dict(task, stage="narrow")))
            self.assertIsNone(writer.intent_for(dict(task, arc=True)))
            self.assertEqual(writer.build_prompt(dict(task, arc=True), terse), off)
            # every purpose comes up, near its weight
            got = {}
            for i in range(4000):
                k = writer.intent_for(dict(task, id=i))[0]
                got[k] = got.get(k, 0) + 1
            for key, w, _, _ in writer.INTENTS:
                self.assertAlmostEqual(got[key] / 4000, w, delta=0.03)
            self.assertEqual(writer.parse(json.dumps(["runna", "lando norris", "skydio"]), 3, []), ["skydio"])  # its example names are never kept
        self.assertEqual(writer.parse(json.dumps(["runna", "skydio"]), 2, []), ["runna", "skydio"])  # knob off: kept

    def test_ask_only_when_on_for_terse_users_near_the_target(self) -> None:
        task = {"id": 3, "persona": "Grace, 21, early career", "interest": "E-readers", "n": 1, "earlier": []}
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 0.93, "question": 0, "questionTarget": 0.25}
        plain = {"meanWords": 3.4, "oneWord": 0.1, "lower": 0.9, "question": 0.1, "questionTarget": 0.25}
        off = writer.build_prompt(task, terse)
        self.assertFalse(writer.ask_for(task, terse))  # knob off
        self.assertIn(writer.NAMES_NO_QUESTION, off[0])
        self.assertEqual(writer.question_target({"question": 0.02}), 0.02)  # no blended target: own share
        self.assertEqual(writer.question_target({"question": 0.02, "questionTarget": 0.03}), 0.03)
        self.assertEqual(writer.question_target(None), 0.0)
        with mock.patch.dict(writer.WRITER, {"ask": True}):
            self.assertFalse(writer.ask_for(task, plain))  # phrase users ask at their own share already
            got = sum(writer.ask_for(dict(task, id=i), terse) for i in range(4000)) / 4000
            self.assertAlmostEqual(got, 0.25, delta=0.03)  # target x 1 search
            got3 = sum(writer.ask_for(dict(task, id=i, n=2), terse) for i in range(4000)) / 4000
            self.assertAlmostEqual(got3, 0.5, delta=0.03)  # target x 2 searches
            self.assertTrue(all(writer.ask_for(dict(task, id=i, n=4), terse) for i in range(50)))  # capped at 1
            asked = next(dict(task, id=i) for i in range(100) if writer.ask_for(dict(task, id=i), terse))
            self.assertEqual(writer.ask_for(dict(asked), terse), True)  # same task, same choice
            system, user = writer.build_prompt(asked, terse, 4)
            self.assertNotIn(writer.NAMES_NO_QUESTION, system)
            self.assertIn(writer.NAMES_ASK, system)
            self.assertIn(writer.ASK_LINE.format(example=writer.ask_example(asked)), user)
            self.assertEqual(len({writer.ask_example(dict(task, id=i)) for i in range(200)}), len(writer.ASK_EXAMPLES))  # every form comes up
            self.assertIn("List 4 items: 3 names and one question.", user)
        self.assertEqual(writer.build_prompt(dict(asked, id=task["id"]), terse), off)  # knob off again: the usual prompt

    def test_ask_keeps_one_question_where_the_model_put_it(self) -> None:
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 1.0, "question": 0}
        text = json.dumps(["boox go 7", "why does my boox go 7 keep freezing on the home screen?", "is the boox go 7 waterproof", "calibre"])
        # knob off: both questions are over the names cap
        self.assertEqual(writer.parse(text, 2, [], style=terse), ["boox go 7", "calibre"])
        kept = writer.parse(text, 2, [], style=terse, ask=True)
        self.assertEqual(kept, ["boox go 7", "why does my boox go 7 keep freezing on the home screen"])  # no "?", one question only
        self.assertEqual(writer.parse(text, 1, [], style=terse, ask=True), ["why does my boox go 7 keep freezing on the home screen"])
        first = json.dumps(["how do i send library books to a boox", "boox palma", "calibre"])
        self.assertEqual(writer.parse(first, 3, [], style=terse, ask=True), ["how do i send library books to a boox", "boox palma", "calibre"])
        for ex in writer.ASK_EXAMPLES:
            self.assertEqual(writer.parse(json.dumps([ex, "calibre"]), 2, [], style=terse, ask=True), ["calibre"])  # the prompt's examples
        # a sentence's weakest word scores lower than a name's: the question has its own floor
        q = "why does my boox go 7 keep freezing on the home screen"
        scores = {q: -3.2, "boox go 7": -0.5, "calibre": -2.5}
        self.assertEqual(writer.parse(json.dumps(["boox go 7", q, "calibre"]), 3, [], style=terse, ask=True, scores=scores), ["boox go 7", q])
        self.assertEqual(writer.parse(json.dumps(["boox go 7", q]), 2, [], style=terse, ask=True, scores={q: -4.5}), ["boox go 7"])
        self.assertEqual(writer.parse(json.dumps(["boox go 7", q]), 2, [], style=terse, scores=scores), ["boox go 7"])  # knob off: no question
        # no usable question: names as usual
        self.assertEqual(writer.parse(json.dumps(["boox palma", "calibre"]), 2, [], style=terse, ask=True), ["boox palma", "calibre"])
        # a question asked before is not asked again: the next one is
        self.assertEqual(writer.parse(text, 2, ["why does my boox go 7 keep freezing on the home screen"], style=terse, ask=True), ["boox go 7", "is the boox go 7 waterproof"])

    def test_bench_reuse_writes_only_the_sessions_the_knob_changes(self) -> None:
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 1.0, "question": 0, "questionTarget": 0.3}
        tasks = [{"id": i, "persona": "Grace, 21, early career", "interest": f"Reading {i}", "n": 1} for i in range(40)]  # no shared history
        d = Path(self.tmp.name)
        (d / "sk.jsonl").write_text("".join(json.dumps(t) + "\n" for t in tasks))
        (d / "old.jsonl").write_text("".join(json.dumps({"id": t["id"], "queries": [f"boox go {t['id']}"]}) + "\n" for t in tasks))

        class FakeServer:
            load_seconds = 0.0
            last_scores: dict = {}

            def __init__(self, *a, **k) -> None:
                self.calls = 0

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def chat(self, system, user, schema, max_tokens=200, temperature=None):
                return json.dumps(["how do i send library books to a boox", "boox palma", "calibre", "pocketbook era"]), {}

            def usage(self):
                return {}

        manifest = {"models": {"m": {"file": "m.gguf", "size": 1}}, "runtime": {writer.platform_key(False): {"asset": "rt", "size": 1}}}
        with mock.patch.object(writer, "load_manifest", return_value=manifest), mock.patch.object(writer, "ensure_runtime", return_value=d), \
                mock.patch.object(writer, "ensure_model", return_value=d / "m.gguf"), mock.patch.object(writer, "_battery_watts", return_value=None), \
                mock.patch.object(writer, "Server", FakeServer), mock.patch.dict(writer.WRITER, {"ask": True}):
            res = writer.bench("m", d / "sk.jsonl", d / "new.jsonl", terse, log=lambda *_: None, reuse=d / "old.jsonl")
            asked = {t["id"] for t in tasks if writer.ask_for(t, terse)}
            rows = [json.loads(l) for l in (d / "new.jsonl").read_text().splitlines()]
            self.assertTrue(0 < len(asked) < 40)
            self.assertEqual(res["reused_sessions"], 40 - len(asked))
            for r in rows:
                if r["id"] in asked:
                    self.assertEqual(r["queries"], ["how do i send library books to a boox"])
                else:
                    self.assertEqual(r["queries"], [f"boox go {r['id']}"])  # the earlier write, untouched
            (d / "short.jsonl").write_text(json.dumps({"id": 0, "queries": []}) + "\n")
            with self.assertRaises(ValueError):
                writer.bench("m", d / "sk.jsonl", d / "x.jsonl", terse, log=lambda *_: None, reuse=d / "short.jsonl")

    def test_bench_history_bans_only_personas_alive_then_and_replay_needs_no_model(self) -> None:
        # Round 61: "product" shows and filters against the persona's own
        # last 12 searches and the other personas alive at the time (the
        # app's short memory then); "all" (the default, as judged) uses every
        # search of the year.
        tasks = [{"id": 0, "persona": "Grace, 21, early career", "interest": "E-readers", "n": 1},
                 {"id": 1, "persona": "Grace, 21, early career", "interest": "E-readers", "n": 1},
                 {"id": 2, "persona": "Omar, 30, early career", "interest": "E-readers", "n": 1}]  # Grace has retired by now
        answers = {0: ["kindle paperwhite signature"], 1: ["kobo libra colour"], 2: ["kindle paperwhite signature"]}
        d = Path(self.tmp.name)
        (d / "sk.jsonl").write_text("".join(json.dumps(t) + "\n" for t in tasks))
        (d / "old.raw.jsonl").write_text("".join(json.dumps({"id": i, "raw": json.dumps(a), "scores": {}}) + "\n" for i, a in answers.items()))

        class NoServer:
            def __init__(self, *a, **k) -> None:
                raise AssertionError("replay must not start a model")

        manifest = {"models": {"m": {"file": "m.gguf", "size": 1}}, "runtime": {writer.platform_key(False): {"asset": "rt", "size": 1}}}
        with mock.patch.object(writer, "load_manifest", return_value=manifest), \
                mock.patch.object(writer, "ensure_runtime", side_effect=AssertionError("no runtime")), \
                mock.patch.object(writer, "ensure_model", side_effect=AssertionError("no model")), \
                mock.patch.object(writer, "_battery_watts", return_value=None), mock.patch.object(writer, "Server", NoServer):
            with mock.patch.dict(writer.WRITER, {"benchHistory": "product"}):
                writer.bench("m", d / "sk.jsonl", d / "now.jsonl", None, log=lambda *_: None, replay=d / "old.raw.jsonl")
            now = {r["id"]: r["queries"] for r in map(json.loads, (d / "now.jsonl").read_text().splitlines())}
            self.assertEqual(now[0], ["kindle paperwhite signature"])
            self.assertEqual(now[2], ["kindle paperwhite signature"], "a retired persona's search is not banned")
            writer.bench("m", d / "sk.jsonl", d / "old.jsonl", None, log=lambda *_: None, replay=d / "old.raw.jsonl")
            old = {r["id"]: r["queries"] for r in map(json.loads, (d / "old.jsonl").read_text().splitlines())}
            self.assertEqual(old[2], [], "before round 61 every search of the year was banned")
        self.assertEqual(writer._last_distinct(["a", "B", "a", "c"], 2), ["a", "c"])

    def test_bench_reuse_writes_the_tail_sittings_and_keeps_the_rest(self) -> None:
        # Round 56 (AFTER): tail sittings are new sessions numbered after the
        # year's own; --reuse keeps every other session and writes only them.
        style = {"meanWords": 2.4, "oneWord": 0.3, "lower": 1.0, "question": 0}
        tasks = [{"id": i, "persona": "Grace, 21, early career", "interest": "Buying a Honda CR-V", "n": 1} for i in range(1, 6)]
        tasks.insert(3, {"id": 6, "persona": "Grace, 21, early career", "interest": "Owning a Honda CR-V", "n": 1, "stage": "after", "after_of": "Buying a Honda CR-V", "tail": True})
        d = Path(self.tmp.name)
        (d / "sk.jsonl").write_text("".join(json.dumps(t) + "\n" for t in tasks))
        (d / "old.jsonl").write_text("".join(json.dumps({"id": i, "queries": [f"cr-v {i}"]}) + "\n" for i in range(1, 6)))
        seen = []

        class FakeServer:
            load_seconds = 0.0
            last_scores: dict = {}

            def __init__(self, *a, **k) -> None:
                pass

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def chat(self, system, user, schema, max_tokens=200, temperature=None):
                seen.append(user)
                return json.dumps(["cr-v oil change interval", "cr-v floor mats"]), {}

            def usage(self):
                return {}

        manifest = {"models": {"m": {"file": "m.gguf", "size": 1}}, "runtime": {writer.platform_key(False): {"asset": "rt", "size": 1}}}
        with mock.patch.object(writer, "load_manifest", return_value=manifest), mock.patch.object(writer, "ensure_runtime", return_value=d), \
                mock.patch.object(writer, "ensure_model", return_value=d / "m.gguf"), mock.patch.object(writer, "_battery_watts", return_value=None), \
                mock.patch.object(writer, "Server", FakeServer):
            res = writer.bench("m", d / "sk.jsonl", d / "new.jsonl", style, log=lambda *_: None, reuse=d / "old.jsonl")
        rows = {r["id"]: r["queries"] for r in (json.loads(l) for l in (d / "new.jsonl").read_text().splitlines())}
        self.assertEqual(res["reused_sessions"], 5)
        self.assertEqual([rows[i] for i in range(1, 6)], [[f"cr-v {i}"] for i in range(1, 6)])  # untouched
        self.assertTrue(rows[6])
        self.assertEqual(len(seen), 1)
        self.assertIn("cr-v 3", seen[0])  # the tail continues the storyline's own earlier searches

    def test_thread_plan_is_written_once_and_split_across_the_visits(self) -> None:
        # Round 68 (THREADS v3): one call writes a thread's plan at its first visit.
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 1.0, "question": 0.03}
        visit = lambda i, n=1: {"id": i, "persona": "Grace, 21, early career", "interest": "Smartphones", "n": n, "month": f"2026-0{1 + i // 3}",  # noqa: E731
                                "thread": "thread 1: Smartphones", "stage": "thread", "tail": True, **({"names_read_before": ["Kobo Clara"]} if i == 2 else {})}
        tasks = [{"id": 1, "persona": "Grace, 21, early career", "interest": "Cooking", "n": 1}, visit(2), visit(3, 2), {"id": 4, "persona": "Grace, 21, early career", "interest": "Cooking", "n": 1}, visit(5), visit(6), visit(7)]
        system, user, n = writer.thread_plan_prompt([t for t in tasks if t.get("stage")], terse)
        self.assertEqual(n, 6)
        self.assertIn("Kobo Clara", user)
        self.assertIn("5 times, from January 2026 to March 2026", user)
        self.assertIn("1.4 words", system)
        # Sites, the example's own searches, repeats past a fifth (freeze v4) and a second question are dropped.
        text = json.dumps({"thing": "kobo clara", "searches": ["kobo clara", "kobo clara case", "espresso reddit", "kobo clara", "how to reset kobo clara",
                                                             "kobo clara", "pixel.com/help", "kobo clara", "how do i update kobo clara", "r/googlepixel"]})
        self.assertEqual(writer.parse_thread_plan(text, n), ("kobo clara", ["kobo clara", "kobo clara case", "kobo clara", "how to reset kobo clara"]))
        self.assertEqual(writer.parse_thread_plan('{"thing": "kobo clara", "searches": ["kobo clara", "kobo clara ca', n), ("kobo clara", ["kobo clara"]))  # cut off
        # Freeze v2: a search other than the thing comes back at most once (no loops).
        loop = json.dumps({"thing": "eufy cam", "searches": ["eufy cam", "eufy app", "eufy app", "eufy app", "eufy cam", "eufy app login", "eufy app login"]})
        self.assertEqual(writer.parse_thread_plan(loop, 9)[1], ["eufy cam", "eufy app", "eufy cam", "eufy app login"])
        # Freeze v4: the thing (or a shorter name made of its words) comes back, never twice running; any other search once only.
        self.assertEqual(writer.parse_thread_plan(json.dumps({"thing": "eufy cam", "searches": ["eufy cam", "eufy cam", "eufy app", "eufy cam", "eufy app"]}), 9)[1],
                         ["eufy cam", "eufy app", "eufy cam"])
        self.assertEqual(writer.parse_thread_plan(json.dumps({"thing": "shure sm7b", "searches": [
            "shure sm7b", "sm7b", "cloudlifter cl-1", "sm7b", "sm7b pop filter", "sm7b", "sm7b pop filter", "sm7b xlr cable gain booster preamp setting",
            "sm7b sm7b gain", "why does my sm7b sound so quiet on my focusrite scarlett", "shure sm7b"]}), 12)[1],
            ["shure sm7b", "sm7b", "cloudlifter cl-1", "sm7b", "sm7b pop filter", "sm7b", "why does my sm7b sound so quiet on my focusrite scarlett"])
        # Freeze v5: no year the thing doesn't have; one "vs" and one forum search per thread.
        self.assertEqual(writer.parse_thread_plan(json.dumps({"thing": "garmin forerunner 265", "searches": [
            "garmin forerunner 265", "forerunner 265 2025", "garmin connect", "forerunner 265 vs 965", "forerunner 265 reddit",
            "forerunner 265 vs coros pace 3", "garmin forums", "forerunner 265 bands"]}), 12)[1],
            ["garmin forerunner 265", "garmin connect", "forerunner 265 vs 965", "forerunner 265 reddit", "forerunner 265 bands"])
        self.assertEqual(writer.parse_thread_plan(json.dumps({"thing": "kia ev6 2024", "searches": ["kia ev6 2024", "ev6 2024 floor mats"]}), 4)[1],
                         ["kia ev6 2024", "ev6 2024 floor mats"])
        visits = [t for t in tasks if t.get("stage")]
        # Freeze v4: a plan that runs short is spread evenly over all the visits.
        self.assertEqual(writer.split_thread_plan(visits, ["kobo clara", "kobo clara case"], "kobo clara"),
                         {2: [], 3: ["kobo clara"], 5: [], 6: ["kobo clara case"], 7: []})
        # A full plan: each visit takes its own number of searches.
        self.assertEqual(writer.split_thread_plan(visits, ["a", "b", "c", "d", "e", "f"], "a"), {2: ["a"], 3: ["b", "c"], 5: ["d"], 6: ["e"], 7: ["f"]})
        d = Path(self.tmp.name)
        (d / "sk.jsonl").write_text("".join(json.dumps(t) + "\n" for t in tasks))
        (d / "old.jsonl").write_text("".join(json.dumps({"id": i, "queries": [f"pasta {i}"]}) + "\n" for i in (1, 4)))
        calls = []

        class FakeServer:
            load_seconds = 0.0
            last_scores: dict = {}

            def __init__(self, *a, **k) -> None:
                pass

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def chat(self, system, user, schema, max_tokens=200, temperature=None):
                calls.append(schema)
                return json.dumps({"thing": "kobo clara", "searches": ["kobo clara", "kobo clara case", "kobo clara", "kobo clara update", "kobo reddit", "kobo clara"]}), {}

            def usage(self):
                return {}

        manifest = {"models": {"m": {"file": "m.gguf", "size": 1}}, "runtime": {writer.platform_key(False): {"asset": "rt", "size": 1}}}
        with mock.patch.object(writer, "load_manifest", return_value=manifest), mock.patch.object(writer, "ensure_runtime", return_value=d), \
                mock.patch.object(writer, "ensure_model", return_value=d / "m.gguf"), mock.patch.object(writer, "_battery_watts", return_value=None), \
                mock.patch.object(writer, "Server", FakeServer), mock.patch.dict(writer.WRITER, {"threadPlans": True}):
            res = writer.bench("m", d / "sk.jsonl", d / "new.jsonl", terse, log=lambda *_: None, reuse=d / "old.jsonl")
        rows = {r["id"]: r["queries"] for r in (json.loads(l) for l in (d / "new.jsonl").read_text().splitlines())}
        self.assertEqual([c["properties"]["searches"]["minItems"] for c in calls], [6, 1])  # 5 kept, one more asked for, nothing new
        self.assertEqual(rows, {1: ["pasta 1"], 2: ["kobo clara"], 3: ["kobo clara case", "kobo clara"], 4: ["pasta 4"], 5: [], 6: ["kobo clara update"], 7: ["kobo reddit"]})
        self.assertEqual((res["reused_sessions"], res["short_sessions"]), (2, 1))
        raws = [json.loads(l) for l in (d / "new.raw.jsonl").read_text().splitlines()]
        self.assertEqual([r["thing"] for r in raws if "thing" in r], ["kobo clara"])
        # A saved plan replays with no model (bench --replay), through today's selection.
        with mock.patch.object(writer, "load_manifest", return_value=manifest), mock.patch.object(writer, "_battery_watts", return_value=None), \
                mock.patch.object(writer, "ensure_runtime", side_effect=AssertionError("no runtime")), mock.patch.dict(writer.WRITER, {"threadPlans": True}):
            writer.bench("m", d / "sk.jsonl", d / "rep.jsonl", terse, log=lambda *_: None, reuse=d / "old.jsonl", replay=d / "new.raw.jsonl")
        self.assertEqual((d / "rep.jsonl").read_text(), (d / "new.jsonl").read_text())

    def test_short_thread_plan_asks_for_the_next_searches(self) -> None:
        # Round 72: a plan that collapses into the thing's name is continued, at most THREAD_PLAN_MORE times.
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 1.0, "question": 0.03}
        visits = [{"id": i, "persona": "Grace, 21, early career", "interest": "Smartphones", "n": 1, "month": "2026-01",
                   "thread": "thread 1: Smartphones", "stage": "thread", "tail": True} for i in range(1, 13)]
        answers = [json.dumps({"thing": "kobo clara", "searches": ["kobo clara"] * 12}),
                   json.dumps({"thing": "kobo clara", "searches": ["kobo clara case", "kobo clara", "kobo sleepcover", "how to reset kobo clara",
                                                                "kobo reddit", "kobo clara case", "kobo clara screen protector"]}),
                   json.dumps({"thing": "kobo clara", "searches": ["kobo clara case", "kobo clara case"]})]
        calls = []

        class FakeServer:
            last_scores: dict = {}

            def chat(self, system, user, schema, max_tokens=200, temperature=None):
                calls.append((user, schema["properties"]["searches"]["minItems"]))
                return answers[len(calls) - 1], {}

        out, text, tm = writer.write_thread_plan(FakeServer(), visits, terse)
        self.assertEqual([c[1] for c in calls], [12, 10, 5])  # freeze v6's caps count the 11 dropped repeats, so all 7 new searches are kept
        self.assertIn("Write 12 searches in order", calls[0][0])
        self.assertIn("so far, in order: kobo clara.", calls[1][0])
        self.assertIn("Write their next 10 searches, in order, later on: new searches, none of the ones above again", calls[1][0])
        self.assertNotIn("Write 12 searches", calls[1][0])
        self.assertEqual((tm["first"], tm["planned"]), (1, 7))
        # Freeze v4: the 7 searches are spread over the 12 visits, in order, to the thread's end (the same case as tests/threads.test.mjs).
        self.assertEqual([out[i] for i in range(1, 13)], [["kobo clara"], [], ["kobo clara case"], [], ["kobo clara"], ["kobo sleepcover"], [],
                                                         ["how to reset kobo clara"], [], ["kobo reddit"], [], ["kobo clara screen protector"]])
        # Saved with its continuations, the plan replays with no model.
        raw = Path(self.tmp.name) / "plan.raw.jsonl"
        raw.write_text(json.dumps({"thread": "thread 1: Smartphones", "raw": text, "more": tm["more"], "more_scores": tm["more_scores"]}) + "\n")
        srv = writer.ReplayServer(raw)
        srv.next_task(("thread", "thread 1: Smartphones"))
        self.assertEqual(writer.write_thread_plan(srv, visits, terse)[0], out)
        # An older saved plan with no continuations replays as it was written.
        raw.write_text(json.dumps({"thread": "thread 1: Smartphones", "raw": text}) + "\n")
        srv = writer.ReplayServer(raw)
        srv.next_task(("thread", "thread 1: Smartphones"))
        self.assertEqual(writer.write_thread_plan(srv, visits, terse)[2]["planned"], 1)

    def test_freeze_v6_breaks_the_name_template_and_never_picks_a_main_device(self) -> None:
        # Rounds 80-81: "full model name + one word" on nearly every line, and a thread on the person's own computer, gave threads away.
        self.assertEqual(writer.thing_alias("garmin epix gen 2", ["garmin epix gen 2", "epix gen 2 band", "epix gen 2", "garmin connect"]), "epix gen 2")
        self.assertIsNone(writer.thing_alias("macbook pro m2", ["macbook pro m2", "macbook pro m2 case"]))
        self.assertIsNone(writer.thing_alias("neovim", ["neovim", "lazyvim"]))
        # The whole name with other words on at most one line in three; then the model's own shorter name.
        plan = writer.keep_plan(["garmin epix gen 2", "garmin epix gen 2 band", "garmin epix gen 2 solar", "garmin epix gen 2 maps", "epix gen 2",
                                 "garmin connect", "garmin epix gen 2 sleep"], 12, "garmin epix gen 2")
        self.assertEqual(plan, ["garmin epix gen 2", "garmin epix gen 2 band", "garmin epix gen 2 solar", "epix gen 2 maps", "epix gen 2",
                                "garmin connect", "garmin epix gen 2 sleep"])
        # With no shorter name, a line past the cap is dropped.
        self.assertEqual(writer.keep_plan(["macbook pro m2", "macbook pro m2 case", "macbook pro m2 stand", "macbook pro m2 dock", "macbook pro m2 charger",
                                           "magic mouse"], 12, "macbook pro m2"), ["macbook pro m2", "macbook pro m2 case", "macbook pro m2 stand", "macbook pro m2 charger", "magic mouse"])
        # The caps count every search the model wrote (the first VM plans stalled at about 5 when they counted kept ones), and a
        # one-word thing is already its own short name.
        lines = ["replit"] + [f"replit {w}" for w in ("python", "app", "deploy", "community", "database", "github", "templates", "pricing", "extensions", "teams", "ai")]
        kept = writer.keep_plan(lines, 40, "replit")
        self.assertEqual(kept, ["replit", "replit python", "replit app", "replit deploy", "replit github", "replit pricing", "replit ai"])
        self.assertEqual(writer.plan_dropped(lines, kept), 5)
        more = kept + [f"replit {w}" for w in ("secrets", "agent", "shell", "docs", "mobile")]
        grown = writer.keep_plan(more, 40, "replit", None, writer.plan_dropped(lines, kept))
        self.assertEqual(grown[:len(kept)], kept)
        self.assertEqual(grown[len(kept):], ["replit secrets", "replit agent", "replit mobile"])
        # "Thing + word" lines kept for at most about 40% of the searches the model wrote, each word new to the account's other live threads.
        many = ["quest 3", "quest 3 case", "quest 3 strap", "quest 3 battery", "beat saber", "quest 3 lens", "quest 3 charger", "sidequest", "quest 3 wifi"]
        self.assertEqual(writer.keep_plan(many, 12, "quest 3"), ["quest 3", "quest 3 case", "quest 3 strap", "beat saber", "quest 3 lens", "sidequest", "quest 3 wifi"])
        others = [{"thing": "kobo clara", "searches": ["kobo clara", "kobo clara case", "kobo strap"]}]
        self.assertEqual(writer.taken_aspects(others), {frozenset({"case"}), frozenset({"strap"})})
        self.assertEqual(writer.keep_plan(many, 12, "quest 3", others), ["quest 3", "quest 3 battery", "beat saber", "quest 3 lens", "quest 3 charger", "sidequest", "quest 3 wifi"])
        self.assertIn("never their phone or computer", writer.PROMPT_THREAD_PLAN)
        for name in ("macbook pro m2", "iPhone 15", "pixel 8a", "galaxy s24 ultra", "thinkpad x1 carbon", "apple watch series 9", "dell xps 13"):
            self.assertTrue(writer.MAIN_DEVICE.search(name), name)
        for name in ("garmin epix gen 2", "kindle paperwhite", "pixel buds pro", "meta quest 3", "neovim", "ipad air", "sony wh-1000xm5"):
            self.assertFalse(writer.MAIN_DEVICE.search(name), name)
        # A main device is asked for again like an invented thing; with none left the thread gets no plan.
        visits = [{"id": i, "persona": "Grace, 21, early career", "interest": "Home office", "n": 1, "month": "2026-01"} for i in range(1, 4)]
        answers = [json.dumps({"thing": "macbook pro m2", "searches": ["macbook pro m2", "macbook pro m2 dock"]}),
                   json.dumps({"thing": "neovim", "searches": ["neovim", "lazyvim", "telescope nvim"]})]

        class FakeServer:
            last_scores: dict = {}

            def __init__(self, answers) -> None:
                self.answers, self.n = answers, 0

            def chat(self, system, user, schema, max_tokens=200, temperature=None):
                self.n += 1
                return self.answers[min(self.n, len(self.answers)) - 1], {}

        thing, plan, _, tm = writer.plan_thread(FakeServer(answers), visits, None)
        self.assertEqual((thing, plan, tm["chosen"]), ("neovim", ["neovim", "lazyvim", "telescope nvim"], 1))
        thing, plan, _, tm = writer.plan_thread(FakeServer(answers[:1]), visits, None)
        self.assertEqual((thing, plan, len(tm["tries"])), (None, [], writer.THREAD_THING_TRIES - 1))
        # The app: other threads come with the request, and plans written earlier in the same request count too.
        seen = []

        class Recorder(FakeServer):
            def chat(self, system, user, schema, max_tokens=200, temperature=None):
                seen.append(user)
                return super().chat(system, user, schema, max_tokens, temperature)

        reqs = [{"id": "a", "key": "thread|t1", "thread": "t1", "persona": "Mo, 40", "interest": "VR", "visits": [{"n": 4, "month": "2026-01"}],
                 "others": [{"thing": "kobo clara", "searches": ["kobo clara case", 3, "x" * 200]}, "junk"]},
                {"id": "b", "key": "thread|t2", "thread": "t2", "persona": "Mo, 40", "interest": "Drones", "visits": [{"n": 4, "month": "2026-01"}]}]
        self.assertEqual(writer.app_thread_others(reqs[0]), [{"thing": "kobo clara", "searches": ["kobo clara case"]}])
        calls = []
        real = writer.plan_thread
        with mock.patch.object(writer, "plan_thread", side_effect=lambda srv, v, st, others=None: calls.append(others) or real(srv, v, st, others)):
            out = writer.write_thread_plans(Recorder([json.dumps({"thing": "dji mini 4 pro", "searches": ["dji mini 4 pro", "dji fly app"]})]), reqs, None)
        self.assertEqual([o["thing"] for o in out], ["dji mini 4 pro", "dji mini 4 pro"])
        self.assertEqual(calls[0], [{"thing": "kobo clara", "searches": ["kobo clara case"]}])
        self.assertEqual(calls[1], [{"thing": "dji mini 4 pro", "searches": ["dji mini 4 pro", "dji fly app"]}])

    def test_product_path_writes_the_plan_the_app_asks_for(self) -> None:
        # Before ship (bench --thread-tasks): the plan comes from the app's own request (the visits it expects,
        # no names read yet) and is handed out over the visits that came, as the extension's takeVisit does.
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 1.0, "question": 0.03}
        visit = lambda i, n=1: {"id": i, "persona": "Grace, 21, early career", "interest": "Smartphones", "n": n, "month": "2026-02",  # noqa: E731
                                "thread": "thread 1: Smartphones", "stage": "thread", "tail": True, **({"names_read_before": ["Kobo Clara"]} if i == 2 else {})}
        tasks = [{"id": 1, "persona": "Grace, 21, early career", "interest": "Cooking", "n": 1}, visit(2), visit(3, 2), visit(4)]
        asked = {"id": "x1", "key": "thread|thread 1: Smartphones", "thread": "thread 1: Smartphones", "persona": "Mo, 40, mid career",
                 "interest": "Smartphones", "names_read_before": [], "visits": [{"n": 2, "month": "2026-01"}] * 4}
        d = Path(self.tmp.name)
        (d / "sk.jsonl").write_text("".join(json.dumps(t) + "\n" for t in tasks))
        (d / "old.jsonl").write_text(json.dumps({"id": 1, "queries": ["pasta 1"]}) + "\n")
        (d / "tt.jsonl").write_text(json.dumps(asked) + "\n")
        users = []

        class FakeServer:
            load_seconds = 0.0
            last_scores: dict = {}

            def __init__(self, *a, **k) -> None:
                pass

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def chat(self, system, user, schema, max_tokens=200, temperature=None):
                users.append((user, schema["properties"]["searches"]["minItems"]))
                return json.dumps({"thing": "kobo clara", "searches": ["kobo clara", "kobo sleepcover", "kobo reddit", "kobo clara case"]}), {}

            def usage(self):
                return {}

        manifest = {"models": {"m": {"file": "m.gguf", "size": 1}}, "runtime": {writer.platform_key(False): {"asset": "rt", "size": 1}}}
        with mock.patch.object(writer, "load_manifest", return_value=manifest), mock.patch.object(writer, "ensure_runtime", return_value=d), \
                mock.patch.object(writer, "ensure_model", return_value=d / "m.gguf"), mock.patch.object(writer, "_battery_watts", return_value=None), \
                mock.patch.object(writer, "Server", FakeServer), mock.patch.dict(writer.WRITER, {"threadPlans": True}):
            res = writer.bench("m", d / "sk.jsonl", d / "new.jsonl", terse, log=lambda *_: None, reuse=d / "old.jsonl", thread_tasks=d / "tt.jsonl")
        self.assertEqual(users[0][1], 8)  # sized on the 4 expected visits of 2, not the 3 that came
        self.assertIn("40, mid career", users[0][0])  # the request's persona, not the first visit's
        self.assertNotIn("Kobo Clara", users[0][0])  # the app has read no names when it asks
        rows = {r["id"]: r["queries"] for r in (json.loads(l) for l in (d / "new.jsonl").read_text().splitlines())}
        # 5 searches for 8 planned (the continuation adds one repeat of the thing): each visit takes its share (threads.js visitShare).
        self.assertEqual(rows, {1: ["pasta 1"], 2: ["kobo clara"], 3: ["kobo sleepcover"], 4: ["kobo reddit"]})
        self.assertEqual(res["app_plans_missing"], 0)
        raws = [json.loads(l) for l in (d / "new.raw.jsonl").read_text().splitlines()]
        self.assertEqual([(r.get("app"), r["searches"]) for r in raws if "thing" in r], [(True, 8)])
        # The continuation added one repeat of the thing (5 for 8). The share follows the planned size:
        self.assertEqual(writer.split_thread_plan([visit(2), visit(3, 2), visit(4)], ["a", "b", "c", "d"], "a", planned=8), {2: ["a"], 3: ["b"], 4: []})
        self.assertEqual(writer.split_thread_plan([visit(2), visit(3, 2), visit(4)], ["a", "b", "c", "d"], "a", planned=6), {2: ["a"], 3: ["b"], 4: ["c"]})
        self.assertEqual(writer.split_thread_plan([visit(2), visit(3, 2), visit(4)], ["a", "b", "c", "d"], "a"), {2: ["a"], 3: ["b", "c"], 4: ["d"]})

    def test_a_thing_the_model_is_unsure_of_is_asked_for_again(self) -> None:
        # Freeze v4: a thing named with a token below THREAD_THING_MIN_LOGPROB is asked for again, keeping the surest.
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 1.0, "question": 0.03}
        visits = [{"id": i, "persona": "Grace, 21, early career", "interest": "Kayaking", "n": 1, "month": "2026-01",
                   "thread": "thread 2: Kayaking", "stage": "thread", "tail": True} for i in range(1, 4)]
        answers = [("sunfish 16", -2.2), ("pelican maxim 100x", -2.6), ("old town loon 106", -0.4)]
        temps = []

        class FakeServer:
            last_scores: dict = {}

            def chat(self, system, user, schema, max_tokens=200, temperature=None):
                temps.append(temperature)
                thing, sc = answers[len(temps) - 1]
                self.last_scores = {thing: sc}
                return json.dumps({"thing": thing, "searches": [thing, thing + " paddle", thing + " seat"]}), {}

        out, text, tm = writer.write_thread_plan(FakeServer(), visits, terse)
        self.assertEqual(temps, [None, 0.3, 0.3])
        self.assertEqual((tm["thing"], tm["chosen"], out[1]), ("old town loon 106", 2, ["old town loon 106"]))
        raw = Path(self.tmp.name) / "plan.raw.jsonl"
        raw.write_text(json.dumps({"thread": "thread 2: Kayaking", "raw": text, "scores": tm["scores"], "tries": tm["tries"], "try_scores": tm["try_scores"],
                                   "more": tm["more"], "more_scores": tm["more_scores"]}) + "\n")
        srv = writer.ReplayServer(raw)
        srv.next_task(("thread", "thread 2: Kayaking"))
        self.assertEqual(writer.write_thread_plan(srv, visits, terse)[0], out)
        # A sure first answer is kept with no second call.
        answers[0] = ("old town loon 106", -0.1)
        temps.clear()
        self.assertEqual(writer.write_thread_plan(FakeServer(), visits, terse)[2]["chosen"], 0)
        self.assertEqual(temps, [None])

    def test_thread_writer_v7_owned_a_while_and_no_made_up_codes(self) -> None:
        # Thread writer v7 (knob, off): the brief starts after the purchase, and a model or part code no page showed is dropped or asked again.
        self.assertEqual(writer.plan_codes("netgear orbi rbke7531 hobbywing lrc-30 ps5 a7c fenix 7 solar 2024"), {"rbke7531", "lrc-30"})
        lines = ["netgear orbi", "orbi rbs750 satellite", "orbi app", "rbke7531 firmware", "orbi wifi 6e", "netgear armor"]
        off = writer.keep_plan(lines, 12, "netgear orbi")
        self.assertIn("orbi rbs750 satellite", off)
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 1.0, "question": 0.03}
        visits = [{"id": i, "persona": "Grace, 21, early career", "interest": "Home networking", "n": 1, "month": "2026-01",
                   "thread": "thread 1: Home networking", "stage": "thread", "tail": True, "names_read_before": ["Orbi RBS750"]} for i in range(1, 4)]
        with mock.patch.dict(writer.WRITER, {"threadV7": True}):
            self.assertEqual(writer.keep_plan(lines, 12, "netgear orbi", names=["Orbi RBS750"]),
                             ["netgear orbi", "orbi rbs750 satellite", "orbi app", "orbi wifi 6e", "netgear armor"])
            self.assertEqual(writer.keep_plan(lines, 12, "netgear orbi"), ["netgear orbi", "orbi app", "orbi wifi 6e", "netgear armor"])
            system, _, _ = writer.thread_plan_prompt(visits, terse)
            self.assertIn("never shop for it", system)
            self.assertIn("never make up a model number", system)
            answers = [("netgear orbi rbke7531", -0.3), ("netgear orbi", -0.5)]
            temps = []

            class FakeServer:
                last_scores: dict = {}

                def chat(self, system, user, schema, max_tokens=200, temperature=None):
                    temps.append(temperature)
                    thing, sc = answers[min(len(temps), len(answers)) - 1]
                    self.last_scores = {thing: sc}
                    return json.dumps({"thing": thing, "searches": [thing, "orbi app", "netgear armor"]}), {}

            _, _, tm = writer.write_thread_plan(FakeServer(), visits, terse)
            self.assertEqual((tm["thing"], tm["chosen"], temps), ("netgear orbi", 1, [None, 0.3]))
            # A code a page showed is fine in the thing too.
            answers[0] = ("netgear orbi rbs750", -0.3)
            temps.clear()
            self.assertEqual(writer.write_thread_plan(FakeServer(), visits, terse)[2]["chosen"], 0)
        system, _, _ = writer.thread_plan_prompt(visits, terse)
        self.assertNotIn("never shop for it", system)  # off: the shipped brief

    def test_pin_takes_the_models_own_quantization(self) -> None:
        # Round 72 diagnostic: the 9B at Q3_K_M pins its Q3_K_M file; every other model keeps Q4_K_M.
        tree = [{"path": f"Qwen3.5-9B-{q}.gguf", "lfs": {"oid": q.lower(), "size": 1}} for q in ("Q3_K_M", "Q4_K_M")]

        def get(url):
            if "api.github.com" in url:
                return [] if "per_page" in url else {}
            return {"sha": "abc"} if url.endswith("GGUF") else tree

        with mock.patch.object(writer, "_get_json", side_effect=get), mock.patch.object(writer, "writer_dir", return_value=Path(self.tmp.name)):
            m = writer.pin(models=["qwen3.5-9b", "qwen3.5-9b-q3"], thread_model="qwen3.5-9b")
        self.assertEqual((m["models"]["qwen3.5-9b"]["sha256"], m["models"]["qwen3.5-9b-q3"]["sha256"]), ("q4_k_m", "q3_k_m"))
        self.assertEqual(m["threadModel"], "qwen3.5-9b")

    def test_parse_drops_page_slugs_but_keeps_model_names(self) -> None:
        text = json.dumps(["irs-2026-schedule-1", "sony str-ds9s-vs-jbl-bar-71", "esp-wroom-32-v2", "rpi-pico-usb-c", "therm-a-rest neoair", "rx-a7a"])
        self.assertEqual(writer.parse(text, 6, []), ["therm-a-rest neoair", "rx-a7a"])  # one and two hyphens stay

    def test_parse_drops_repeats_long_and_junk(self) -> None:
        text = json.dumps(["DJI Mini 4 Pro", "fpv drone", "dji mini 4 pro", "a b c d e f g h i j k l m", 7, "  dji  care refresh "])
        self.assertEqual(writer.parse(text, 4, ["FPV drone"]), ["DJI Mini 4 Pro", "dji care refresh"])
        self.assertEqual(writer.parse("not json", 2, []), [])
        self.assertEqual(writer.parse('<think>hm</think>["a"]', 1, []), ["a"])

    def test_parse_drops_urls_listicles_names_and_the_example(self) -> None:
        text = json.dumps(["google.com/search?q=drones", "https://dji.com", "best drones for beginners", "drone tips",
                           "darnell drones", "kindle paperwhite", "google drones", "dji mini 4 pro", "site:reddit.com dji", "dji.com"])
        self.assertEqual(writer.parse(text, 5, [], ["Darnell"]), ["dji mini 4 pro", "dji.com"])

    def test_parse_salvages_a_cut_off_reply(self) -> None:
        self.assertEqual(writer.parse('["dji mini 4 pro", "dji care refr', 3, []), ["dji mini 4 pro"])

    def test_model_never_sees_the_persona_name(self) -> None:
        system, user = writer.build_prompt({"persona": "Darnell, 22, early career", "interest": "Drones", "n": 2}, None, 4)
        self.assertNotIn("Darnell", user + system)
        self.assertIn("22, early career", user)
        self.assertIn("exactly 4 strings", system)

    def test_terse_users_get_the_names_prompt(self) -> None:
        task = {"persona": "Darnell, 22, early career", "interest": "Drones", "n": 2}
        system, user = writer.build_prompt(task, {"meanWords": 1.4, "oneWord": 0.76}, 5)
        self.assertIn("List the specific things", system)
        self.assertIn("exactly 5 names", system)
        self.assertIn("List 5 names.", user)
        system, user = writer.build_prompt(task, {"meanWords": 2.8, "oneWord": 0.2}, 5)
        self.assertIn("exactly 5 strings", system)

    def test_parse_drops_glued_underscored_non_ascii_and_long_names(self) -> None:
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 0.0}
        text = json.dumps(["smart_home", "best入门", "dji neo", "trek domane al 2 disc", "philips hue"])
        self.assertEqual(writer.parse(text, 5, [], None, terse), ["dji neo", "philips hue"])

    def test_parse_drops_old_years_and_shopping_phrases_for_terse_users(self) -> None:
        import random as _r
        text = json.dumps(["best drones 2024", "dji neo 2026", "drones near me", "dji neo", "Mini 5 Pro", "drone prices"])
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 1.0}
        self.assertEqual(writer.parse(text, 6, [], None, terse, _r.Random(1), 2026), ["dji neo 2026", "dji neo", "mini 5 pro"])
        plain = {"meanWords": 3.0, "oneWord": 0.2, "lower": 0.0}
        # A user who never types lowercase: a capital first letter, as phone keyboards type it
        # Round 19: one thing and one rival per sitting, so the third thing (Mini 5 Pro) goes;
        # "drone prices" is two everyday words once the word list has every word form
        self.assertEqual(writer.parse(text, 6, [], None, plain, _r.Random(1), 2026), ["Dji neo 2026", "Drones near me", "Dji neo"])

    def test_parse_drops_the_interest_word_on_its_own(self) -> None:
        self.assertTrue(writer.generic("guitar", "Guitar"))
        self.assertTrue(writer.generic("3d printer", "3D printing"))
        self.assertTrue(writer.generic("italy", "Italy trip"))
        self.assertFalse(writer.generic("road bike", "Road cycling"))
        self.assertFalse(writer.generic("fender player", "Guitar"))
        # Names come capitalised from the model or are among the names read
        # (round 18: lowercase everyday words alone are dropped).
        got = writer.parse('["guitar", "Fender Player", "Guitars", "sweetwater"]', 4, [], interest="Guitar")
        self.assertEqual([q.lower() for q in got], ["fender player", "sweetwater"])
        got = writer.parse('["guitar", "fender player", "Guitars", "sweetwater"]', 2, [], interest="Guitar", read=["Fender Player II"])
        self.assertEqual(got, ["fender player", "sweetwater"])

    def test_short_answer_is_topped_up_with_names_read(self) -> None:
        read = ["Shimano 105", "Strava", "Trek Domane AL 2", "x" * 90]
        got = writer.parse('["strava", "strava"]', 4, ["shimano 105"], read=read)
        self.assertEqual(got, ["strava", "Trek Domane AL 2"])
        self.assertEqual(writer.parse('[]', 1, [], read=read), ["Shimano 105"])

    def test_names_read_and_the_generic_rule_go_into_the_prompt(self) -> None:
        _, user = writer.build_prompt({"persona": "Ana, 30, young family", "interest": "Road cycling", "n": 2,
                                       "names_read_before": ["Strava"]}, {"meanWords": 1.4})
        self.assertIn("current; use some of them): Strava", user)
        self.assertIn('on its own ("road cycling")', user)

    def test_other_personas_searches_are_avoided_and_shown(self) -> None:
        got = writer.parse('["matter", "philips hue", "aqara fp2"]', 3, [], taken=["Matter", "philips hue"])
        self.assertEqual(got, ["aqara fp2"])
        _, user = writer.build_prompt({"persona": "Ana, 30", "interest": "Smart home", "n": 2, "taken": ["matter"]}, {"meanWords": 1.4})
        self.assertIn("Other people already looked these up, so pick different things: matter.", user)

    def test_a_random_n_of_the_good_answers_is_kept_in_order(self) -> None:
        import random as _r
        text = json.dumps([f"name {i}" for i in range(6)])
        got = writer.parse(text, 3, [], rng=_r.Random(3))
        self.assertEqual(len(got), 3)
        self.assertEqual(got, sorted(got))
        self.assertNotEqual({tuple(writer.parse(text, 3, [], rng=_r.Random(s))) for s in range(8)}, {("name 0", "name 1", "name 2")})

    def test_style_fit_pick_and_word_cap(self) -> None:
        import random as _r
        terse = {"meanWords": 1.4, "oneWord": 0.76, "lower": 1.0, "question": 0}
        text = json.dumps(["bambu lab p2s", "makerworld", "prusa core one", "sunlu", "printables", "centauri carbon"])
        got = writer.parse(text, 3, [], None, terse, _r.Random(5))
        # Six different things: two are kept (round 19), the one-word names first for a terse user
        self.assertEqual(len(got), 2)
        self.assertGreaterEqual(sum(1 for q in got if " " not in q), 1)
        st = writer.style_numbers({"meanWords": 3.6, "oneWord": 0.06, "lower": 0.9, "question": 0.04})
        self.assertEqual(writer.word_cap(st), 9)
        self.assertEqual(writer.word_cap(writer.style_numbers({"meanWords": 1.4})), writer.NAME_MAX_WORDS)
        self.assertEqual(writer.word_cap(writer.style_numbers({"meanWords": 5.5})), writer.WRITER["maxWords"])
        self.assertLess(writer.style_gap(["what tent for two people?"], writer.style_numbers({"meanWords": 5, "oneWord": 0, "question": 1})),
                        writer.style_gap(["tent"], writer.style_numbers({"meanWords": 5, "oneWord": 0, "question": 1})))

    def test_names_the_model_was_unsure_of_are_dropped(self) -> None:
        text = '["strava", "specialized dulgueone", "road.cc"]'
        toks = [('["', -0.1), ("str", -2.0), ("ava", -0.05), ('", "', 0.0), ("special", -1.5), ("ized", -0.01),
                (" dul", -6.2), ("gue", -2.0), ("one", -1.0), ('", "', 0.0), ("road", -2.5), (".cc", -0.4), ('"]', 0.0)]
        scores = writer.item_scores(text, toks)
        self.assertEqual(scores, {"strava": -0.05, "specialized dulgueone": -6.2, "road.cc": -0.4})
        self.assertEqual(writer.parse(text, 3, [], scores=scores), ["strava", "road.cc"])
        self.assertEqual(writer.item_scores(text, [("x", -1.0)]), {})  # tokens that don't add up: no scores, nothing dropped
        # No scores: nothing dropped for confidence, but three different things become two (round 19)
        self.assertEqual(writer.parse(text, 3, [], scores={}), ["strava", "specialized dulgueone"])

    def test_a_sitting_keeps_one_thing_and_one_rival(self) -> None:
        # Round 19: rival-brand lists read as a generator; narrowing chains read as research
        self.assertEqual(writer.coherent(["garmin fenix 7", "fitbit", "apple watch", "garmin connect", "wahoo"], 2),
                         ["garmin fenix 7", "fitbit", "garmin connect"])
        self.assertEqual(writer.coherent(["kia telluride", "kia telluride 2026", "edmunds kia telluride", "honda cr-v"], 2),
                         ["kia telluride", "kia telluride 2026", "edmunds kia telluride", "honda cr-v"])
        self.assertEqual(writer.parse('["coursera", "udemy", "skillshare", "khan academy"]', 4, []), ["coursera", "udemy"])

    def test_made_up_site_names_are_dropped_when_a_ranking_is_there(self) -> None:
        import os
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            src = Path(d) / "top.csv"
            src.write_text("1,google.com\n2,taxslayer.com\n3,two-men-and-a-truck.com\n4,bbc.co.uk\n", encoding="utf-8")
            out = Path(d) / "names.txt"
            self.assertEqual(writer.build_known_names(src, out), 5)  # google, taxslayer, two-men..., twomenandatruck, bbc
            old = os.environ.get("ELSEWISE_KNOWN_NAMES")
            os.environ["ELSEWISE_KNOWN_NAMES"] = str(out)
            writer._KNOWN = None
            try:
                # 12-month run: "budgetbaker" came back again and again once kept
                self.assertEqual(writer.parse('["taxslayer", "budgetbaker"]', 2, []), ["taxslayer"])
                self.assertEqual(writer.parse('["twomenandatruck"]', 1, []), ["twomenandatruck"])
                # short names, several words, sites read on a page, and everyday words aren't checked here
                self.assertEqual(writer.parse('["irs", "turbo tax deluxe"]', 2, []), ["irs", "turbo tax deluxe"])
                self.assertEqual(writer.parse('["relocrate"]', 1, [], read=["Relocrate"]), ["relocrate"])
            finally:
                if old is None:
                    os.environ.pop("ELSEWISE_KNOWN_NAMES", None)
                else:
                    os.environ["ELSEWISE_KNOWN_NAMES"] = old
                writer._KNOWN = None
        # No ranking: the check is off
        self.assertFalse(writer.made_up_site("budgetbaker", set()) and not writer.known_names())

    def test_an_answer_stuck_repeating_itself_is_dropped(self) -> None:
        # Run 11: "springfield springs springs", "satellite" four times
        self.assertEqual(writer.parse('["springfield", "springfield springs", "springfield springs springs"]', 2, []), [])
        self.assertEqual(writer.parse('["satellite", "satellite", "satellite", "nasa"]', 2, []), [])
        self.assertEqual(writer.parse('["goodreads", "netgalley", "goodreads"]', 2, []), ["goodreads", "netgalley"])
        # Every word form counts as everyday now (run 11: "adaptable" got through as a stem-only list missed it)
        self.assertTrue(writer.plain_words("adaptable", set()))

    def test_capitals_are_chosen_per_session(self) -> None:
        import random as _r
        st = {"meanWords": 1.4, "oneWord": 0.76, "lower": 0.5, "question": 0}
        text = json.dumps(["strava", "road.cc", "zwift", "wahoo kickr"])
        kinds = set()
        for seed in range(30):
            got = writer.parse(text, 4, [], None, st, _r.Random(seed))
            caps = {q[:1].isupper() for q in got}
            self.assertEqual(len(caps), 1, got)
            kinds |= caps
        self.assertEqual(kinds, {True, False})

    def test_gpu_runtime_key_and_assets(self) -> None:
        import re
        from unittest import mock
        with mock.patch.object(writer.paths, "platform", return_value="windows"), mock.patch.object(writer._platform, "machine", return_value="AMD64"):
            self.assertEqual(writer.platform_key(), "windows-x64")
            self.assertEqual(writer.platform_key(True), "windows-x64-vulkan")
        name = "llama-b13023-bin-win-vulkan-x64.zip"
        self.assertEqual([k for k, ps in writer.ASSET_PATTERNS.items() if any(re.search(x, name) for x in ps)], ["windows-x64-vulkan"])

    def test_model_sampling_overrides(self) -> None:
        self.assertEqual(writer.sampling_for("qwen3.5-4b")["presencePenalty"], writer.WRITER["presencePenalty"])
        self.assertEqual(writer.sampling_for("ministral3-3b")["temperature"], 0.5)

    def test_schema_fixes_the_count_and_allows_only_plain_ascii(self) -> None:
        import re as _re
        s = writer.schema_for(4)
        self.assertEqual((s["minItems"], s["maxItems"]), (4, 4))
        pat = _re.compile(s["items"]["pattern"])
        for ok in ("dji mini 4 pro", "recreation.gov", "pla+", "ben & jerry's", "home-barista", "is the paperwhite waterproof?"):
            self.assertTrue(pat.match(ok), ok)
        for bad in ("google.com/search", "a:b", 'say "hi"', "q=1", "x" * 81, "smart_home", "入门", " lead", "a?b"):
            self.assertFalse(pat.match(bad), bad)

    def test_download_refuses_unpinned_or_foreign_hosts(self) -> None:
        dest = Path(self.tmp.name) / "m.gguf"
        with self.assertRaises(ValueError):
            writer.download("https://example.com/m.gguf", dest, "0" * 64)
        with self.assertRaises(ValueError):
            writer.download("http://huggingface.co/m.gguf", dest, "0" * 64)
        with self.assertRaises(ValueError):
            writer.download("https://huggingface.co/m.gguf", dest, "")

    def test_download_checks_digest_and_deletes_mismatch(self) -> None:
        data = b"model bytes"
        good = __import__("hashlib").sha256(data).hexdigest()
        dest = Path(self.tmp.name) / "m.gguf"
        url = "https://huggingface.co/x/resolve/abc/m.gguf"
        with mock.patch("urllib.request.urlopen", return_value=FakeResponse(data, url)):
            with self.assertRaises(ValueError):
                writer.download(url, dest, "f" * 64)
        self.assertFalse(dest.exists())
        self.assertFalse(dest.with_name("m.gguf.part").exists())
        with mock.patch("urllib.request.urlopen", return_value=FakeResponse(data, url)):
            writer.download(url, dest, good, len(data))
        self.assertEqual(dest.read_bytes(), data)
        with mock.patch("urllib.request.urlopen", return_value=FakeResponse(data, "https://evil.example/m")):
            dest.unlink()
            with self.assertRaises(ValueError):
                writer.download(url, dest, good)

    def test_extract_rejects_paths_outside(self) -> None:
        z = Path(self.tmp.name) / "a.zip"
        with zipfile.ZipFile(z, "w") as f:
            f.writestr("../escape.txt", "x")
        with self.assertRaises(ValueError):
            writer._safe_extract(z, Path(self.tmp.name) / "out")
        self.assertFalse((Path(self.tmp.name) / "escape.txt").exists())

    def test_extract_keeps_exec_bit_and_finds_server(self) -> None:
        z = Path(self.tmp.name) / "rt.zip"
        name = "llama-server.exe" if writer.paths.platform() == "windows" else "llama-server"
        with zipfile.ZipFile(z, "w") as f:
            info = zipfile.ZipInfo(f"build/bin/{name}")
            info.external_attr = 0o755 << 16
            f.writestr(info, "#!/bin/sh\n")
        out = Path(self.tmp.name) / "rt"
        writer._safe_extract(z, out)
        b = writer.server_binary(out)
        self.assertIsNotNone(b)
        if writer.paths.platform() != "windows":
            self.assertTrue(os.access(b, os.X_OK))

    def test_platform_key_and_threads(self) -> None:
        self.assertIn(writer.platform_key(), writer.ASSET_PATTERNS)
        self.assertGreaterEqual(writer.threads(), 1)
        self.assertLessEqual(writer.threads(), writer.WRITER["threadsMax"])

    def test_shipped_manifest_parses_and_pins_are_digests(self) -> None:
        m = json.loads(writer.SHIPPED_MANIFEST.read_text())
        for spec in list(m.get("runtime", {}).values()) + list(m.get("models", {}).values()):
            self.assertRegex(spec["sha256"], r"^[0-9a-f]{64}$")
            self.assertTrue(spec["url"].startswith("https://"))
        # The search gate passed with these builds (VM bench manifest of 2026-12-12): ship exactly them, no diagnostics.
        self.assertEqual((m["default"], m["threadModel"]), ("qwen3.5-4b", "qwen3.5-9b"))
        self.assertEqual(sorted(m["models"]), ["qwen3.5-4b", "qwen3.5-9b"])
        self.assertEqual({k: (v["repo"], v["revision"][:8], v["file"]) for k, v in m["models"].items()},
                         {"qwen3.5-4b": ("ggml-org/Qwen3.5-4B-GGUF", "8d43d974", "Qwen3.5-4B-Q4_K_M.gguf"),
                          "qwen3.5-9b": ("unsloth/Qwen3.5-9B-GGUF", "3885219b", "Qwen3.5-9B-Q4_K_M.gguf")})
        self.assertEqual({v["tag"] for v in m["runtime"].values()}, {"b13023"})
        self.assertTrue(set(writer.ASSET_PATTERNS) <= set(m["runtime"]))

FAKE_SERVER = r"""#!/usr/bin/env python3
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
a = sys.argv
port, key = int(a[a.index("--port") + 1]), a[a.index("--api-key") + 1]
assert a[a.index("--host") + 1] == "127.0.0.1"
class H(BaseHTTPRequestHandler):
    def log_message(self, *x): pass
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b"{}")
    def do_POST(self):
        if self.headers.get("Authorization") != "Bearer " + key:
            self.send_response(401); self.end_headers(); return
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        schema = body["response_format"]["json_schema"]["schema"]
        words = ["zarvo " + x for x in ["kalpi", "quenta", "brimlo", "taskon", "vexil", "morda", "ulvan", "dresko", "nombu", "pelko"]]  # made-up names without numbers (other_variant reads "item 0", "item 1" as one line)
        if schema.get("type") == "object":  # a thread plan
            n = schema["properties"]["searches"]["minItems"]
            content = json.dumps({"thing": "zarvo kalpi", "searches": (words * 3)[:n]})
        else:
            content = json.dumps(words[:schema["minItems"]])
        lp = {"content": [{"token": ch, "logprob": -0.1} for ch in content]} if body.get("logprobs") else None
        out = {"choices": [{"message": {"content": content}, "logprobs": lp}],
               "timings": {"predicted_n": 10, "predicted_ms": 100.0, "prompt_n": 50, "prompt_ms": 50.0}}
        data = json.dumps(out).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(data)
HTTPServer(("127.0.0.1", port), H).serve_forever()
"""


class ServerTest(unittest.TestCase):
    @unittest.skipIf(sys.platform.startswith("win"), "needs a POSIX script as the server binary")
    def test_server_round_trip_with_key_and_schema(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            os.environ["ELSEWISE_HOME"] = d
            try:
                b = Path(d) / "llama-server"
                b.write_text(FAKE_SERVER.replace("#!/usr/bin/env python3", "#!" + sys.executable))
                b.chmod(0o755)
                task = {"persona": "Grace, 21, early career", "interest": "Drones", "n": 3, "earlier": ["zarvo quenta"]}
                with writer.Server(b, Path(d) / "m.gguf") as srv:
                    qs, tm, raw = writer.write_session(srv, task, None)
                self.assertEqual(qs, ["zarvo kalpi", "zarvo brimlo", "zarvo taskon"])  # asks for n + 2; the repeat of an earlier search is dropped
                self.assertEqual(len(json.loads(raw)), 3 + writer.WRITER["extra"])
                self.assertEqual(tm["predicted_n"], 10)
                self.assertIsNotNone(srv.proc.poll())  # stopped after the batch
            finally:
                os.environ.pop("ELSEWISE_HOME", None)


class ServerLogTest(unittest.TestCase):
    def test_server_log_never_gets_request_text(self) -> None:
        # Verbose modes would write every prompt and answer to server.log (threat map round 6).
        cmd = writer.server_args(Path("/x/llama-server"), Path("/x/m.gguf"), 4242, "k", gpu=True)
        verbose = {"-v", "--verbose", "-lv", "--log-verbosity", "--log-verbose", "--verbose-prompt", "--log-file", "--slots", "--metrics"}
        self.assertFalse(verbose & set(cmd), cmd)
        env = writer.server_env({"PATH": "/bin", "LLAMA_ARG_VERBOSE": "1", "LLAMA_LOG_VERBOSITY": "9", "HOME": "/h"})
        self.assertEqual(env, {"PATH": "/bin", "HOME": "/h"})


class ServiceTest(unittest.TestCase):
    @unittest.skipIf(sys.platform.startswith("win"), "needs a POSIX script as the server binary")
    def test_request_to_response_through_files(self) -> None:
        import hashlib
        from elsewise_app import ipc

        with tempfile.TemporaryDirectory() as d:
            os.environ["ELSEWISE_HOME"] = d
            try:
                wd = writer.writer_dir()
                rt = wd / "runtime" / "b1" / "bin"
                rt.mkdir(parents=True)
                b = rt / "llama-server"
                b.write_text(FAKE_SERVER.replace("#!/usr/bin/env python3", "#!" + sys.executable))
                b.chmod(0o755)
                (wd / "models").mkdir()
                (wd / "models" / "m.gguf").write_bytes(b"weights")
                sha = hashlib.sha256(b"weights").hexdigest()
                manifest = {"default": "m", "runtime": {writer.platform_key(): {"tag": "b1", "asset": "a.zip", "url": "https://github.com/a.zip", "sha256": "0" * 64, "size": 1}},
                            "models": {"m": {"file": "m.gguf", "url": "https://huggingface.co/m.gguf", "sha256": sha, "size": 7}}}
                (wd / "manifest.json").write_text(json.dumps(manifest))
                svc = writer.Service()
                cfg = {"writer": True, "writer_local_manifest": True}
                self.assertEqual(svc.step(cfg, {})["state"], "ready")
                shipped = writer.Service().step({"writer": True}, {})  # the shipped manifest pins the judged 4B and 9B
                self.assertEqual((shipped["state"], shipped["model"], shipped["threadModel"]), ("not_downloaded", "qwen3.5-4b", "qwen3.5-9b"))
                self.assertEqual(svc.step({"writer": False}, {})["state"], "off")
                tasks = [{"id": "a", "key": "p1|topic:x", "persona": "Grace, 21, early career", "interest": "Drones", "n": 2, "earlier": []},
                         {"id": "b", "key": "p1|topic:x", "persona": "Grace, 21, early career", "interest": "Drones", "n": 3, "earlier": []}]
                ipc.write_writer_request({"tasks": tasks, "style": {"meanWords": 1.4}})
                self.assertEqual(svc.step(cfg, {"onBattery": True})["state"], "waiting_battery")
                st = svc.step(cfg, {})
                self.assertEqual(st["state"], "ready", st)
                self.assertEqual(ipc.pending_writer_requests(), [])
                (resp,) = ipc.take_writer_responses()
                got = {r["id"]: r["queries"] for r in resp["results"]}
                self.assertEqual(len(got["a"]), 2)
                self.assertEqual(len(got["b"]), 3)
                self.assertTrue(all(q.lower().startswith("zarvo ") for q in got["a"] + got["b"]))
                self.assertFalse({q.lower() for q in got["a"]} & {q.lower() for q in got["b"]})  # sees the batch's earlier session on the same interest
                self.assertEqual(ipc.read_writer_status()["state"], "ready")
                # THREADS: a thread plan is written by the manifest's thread model, only with memory to spare.
                (wd / "models" / "t.gguf").write_bytes(b"bigger")
                manifest["threadModel"] = "t"
                manifest["models"]["t"] = {"file": "t.gguf", "url": "https://huggingface.co/t.gguf", "sha256": hashlib.sha256(b"bigger").hexdigest(), "size": 6}
                (wd / "manifest.json").write_text(json.dumps(manifest))
                thread = {"id": "c", "key": "thread|thread 1: Drones", "thread": "thread 1: Drones", "persona": "Grace, 21, early career", "interest": "Drones",
                          "names_read_before": [], "visits": [{"n": 2, "month": "2026-01"}, {"n": 1, "month": "2026-02"}, {"n": 2, "month": "2026-03"}]}
                with mock.patch.object(writer, "total_ram_gb", return_value=8.0):
                    self.assertFalse(svc.step(cfg, {})["threads"])
                    ipc.write_writer_request({"tasks": [], "threads": [thread], "style": {}})
                    svc.step(cfg, {})
                    (resp,) = ipc.take_writer_responses()
                    self.assertEqual(resp["results"], [])  # too little memory: no plan, and the extension stops asking
                with mock.patch.object(writer, "total_ram_gb", return_value=16.0):
                    self.assertTrue(svc.step(cfg, {})["threads"])
                    ipc.write_writer_request({"tasks": tasks[:1], "threads": [thread], "style": {}})
                    svc.step(cfg, {})
                    (resp,) = ipc.take_writer_responses()
                (plan,) = [r for r in resp["results"] if r.get("thread")]
                self.assertEqual((plan["id"], plan["thing"], plan["n"]), ("c", "zarvo kalpi", 5))
                self.assertEqual(plan["queries"][:3], ["zarvo kalpi", "zarvo quenta", "zarvo brimlo"])
                self.assertEqual(len([r for r in resp["results"] if not r.get("thread")]), 1)
            finally:
                os.environ.pop("ELSEWISE_HOME", None)

    def test_stage_goes_into_the_prompt(self) -> None:
        _, user = writer.build_prompt({"persona": "A, 30, young family", "interest": "Buying a car", "n": 1, "stage": "decision"}, None)
        self.assertIn("about to decide", user)

    def test_short_searches_of_everyday_words_are_dropped(self) -> None:
        # Round 18: judges caught bare category words at every fake share.
        names = writer.name_words("Camping", ["Coleman", "Sea to Summit"])
        for q in ["backpack", "campsite", "recreational vehicle", "article cooking", "recipes", "racing", "gp"]:
            self.assertTrue(writer.plain_words(q, names), q)
        for q in ["coleman tent", "4 person tent", "rv rental", "kingsford", "minecraft", "Steam", "The Ordinary", "teacher.com", "campgrounds near grand rapids"]:
            self.assertFalse(writer.plain_words(q, names), q)
        self.assertFalse(writer.plain_words("tucson", writer.name_words("Buying a Hyundai Tucson", [])))
        raw = json.dumps(["backpack", "coleman sundome", "campsite", "sea to summit"])
        self.assertEqual([q.lower() for q in writer.parse(raw, 2, [], interest="Camping", read=["Coleman", "Sea to Summit"])], ["coleman sundome", "sea to summit"])

    def test_glued_multiword_names_and_second_arrays(self) -> None:
        self.assertTrue(writer.glued_name("modely long range", "Buying a Tesla Model Y", []))
        self.assertFalse(writer.glued_name("model y long range", "Buying a Tesla Model Y", []))
        self.assertEqual(writer._items('["a", "b"]\n["c"]'), ["a", "b"])

    def test_invented_version_tags_on_names_in_play(self) -> None:
        # round 21: "alphafly 3 v3", v4, v5, v6 across sessions
        self.assertTrue(writer.invented_version("alphafly 3 v4", {"alphafly 3", "alphafly 3 v3"}, []))
        self.assertTrue(writer.invented_version("nike alphafly 3 v2", {"nike alphafly 3"}, []))
        self.assertFalse(writer.invented_version("alphafly 3 v4", {"alphafly 3"}, ["Nike Alphafly 3 v4 review"]))
        self.assertFalse(writer.invented_version("gopro hero v2", {"dji osmo"}, []))
        self.assertFalse(writer.invented_version("nordictrack 1750", {"nordictrack"}, []))
        raw = json.dumps(["alphafly 3 v5", "boston marathon"])
        self.assertEqual(writer.parse(raw, 2, ["alphafly 3", "alphafly 3 v4"]), ["boston marathon"])

    def test_roman_numeral_models_and_session_years(self) -> None:
        # round 23: "xperia 5 vii" then "viii", "a7c ii" then "iv"; "turbotax 2027" in spring 2026
        self.assertTrue(writer.invented_version("sony xperia 5 viii", {"sony xperia 5 vii"}, []))
        self.assertTrue(writer.other_variant("sony a7c iv", {"sony a7c ii"}, []))
        self.assertFalse(writer.other_variant("sony a7c iv", {"sony a7c ii"}, ["Sony A7C IV first look"]))
        self.assertFalse(writer.other_variant("rad power bike 7000x", {"trek fx 3"}, []))
        self.assertEqual(writer.allowed_years(2026, 3), {2025, 2026})
        self.assertEqual(writer.allowed_years(2026, 11), {2026, 2027})
        self.assertIn(2027, writer.allowed_years(2026, 6, "Planning a 2027 wedding"))
        raw = json.dumps(["turbotax 2027", "turbotax 2025", "h&r block"])
        out = writer.parse(raw, 3, [], year=2026, month=3)
        self.assertNotIn("turbotax 2027", out)
        self.assertIn("turbotax 2025", out)

    def test_one_model_number_per_name_unless_read(self) -> None:
        # round 22: rad power bike 3000x, 6000x ... 11000x; stockfish 16..23
        seen = {"rad power bike 3000x"}
        self.assertTrue(writer.other_variant("rad power bike 6000x", seen, []))
        self.assertFalse(writer.other_variant("rad power bike 6000x", seen, ["Rad Power Bike 6000x review"]))
        self.assertTrue(writer.other_variant("stockfish 17", {"stockfish 16"}, []))
        self.assertTrue(writer.other_variant("ecobee4 pro", {"ecobee4 plus"}, []))
        self.assertFalse(writer.other_variant("sony a7c", {"sony a7iv"}, []))  # different model lines
        self.assertFalse(writer.other_variant("stockfish 16", {"stockfish 16"}, []))  # the same one again
        self.assertFalse(writer.other_variant("hoka rocket x 2", {"boston marathon"}, []))
        self.assertFalse(writer.other_variant("ps5", {"ps4"}, []))  # no real word to anchor a line
        raw = json.dumps(["alphafly 4", "boston marathon"])
        self.assertEqual(writer.parse(raw, 2, ["alphafly 3"]), ["boston marathon"])

    def test_repeats_stay_at_the_users_own_share(self) -> None:
        earlier = [f"thing {i}" for i in range(10)]
        self.assertTrue(writer.repeat_allowed(earlier, {"repeat": 0.1}))
        self.assertFalse(writer.repeat_allowed(earlier + ["thing 1"], {"repeat": 0.1}))
        raw = json.dumps(["thing 1"])
        self.assertEqual(writer.parse(raw, 1, earlier + ["thing 1"], style={"repeat": 0.1}), [])

    def test_services_that_only_exist_outside_the_us_are_dropped(self) -> None:
        # Tell-fix batch 2 (round 46): "freeagent" for taxes, "rightmove" for a home.
        raw = json.dumps(["freeagent pro", "turbotax", "rightmove"])
        self.assertEqual(writer.parse(raw, 3, [], interest="Taxes"), ["turbotax"])
        kept = writer.parse(json.dumps(["zillow"]), 3, [], interest="Buying a first home", read=["Rightmove", "Redfin"])
        self.assertNotIn("Rightmove", kept)


if __name__ == "__main__":
    unittest.main()

# Adversary harness

Our own detectors try to tell persona searches apart from real human searches. If they can, a platform can too, so the generator gets fixed and the harness runs again (the red team loop). Everything runs offline on files on your computer. Nothing is uploaded, and we never test against Google's, Meta's or Cloudflare's live systems.

## Run it

```
pip install scikit-learn numpy
node analysis/harness/simulate.mjs --installs 20 --days 28 --out personas.jsonl
python3 analysis/harness/harness.py --personas personas.jsonl --takeout MyActivity.json --real-before YYYY-MM-DD --out harness-out
```

`--takeout` is your own Google search history: [Google Takeout](https://takeout.google.com) → deselect all → My Activity → only Search → JSON. `--aol FILE` takes an AOL-format TSV instead (research only; never shipped). Without either, only the sanity checks run.

Set `--real-before` to the day you installed Elsewise, so its own searches (which also land in your Google history) are not counted as real. `--real-after` limits the real side to recent years. One person's history is held out by calendar quarter in cross-validation, the way installs are. `simulate.mjs --user-style FILE` takes the five averages the extension measures from your history (see `extension/engine/userStyle.js`), to test persona searches as they would be on your computer. Run it with `TZ=<your zone>` (for example `TZ=America/Chicago`), because the harness compares hours of the day and your Takeout times are in UTC.

## Attackers

| | What it looks at | Pass (proposal) |
|---|---|---|
| A1 query | One search at a time: length, word rarity, digits, question form, unknown words; plus a wording model on character n-grams | AUC ≤ 0.60 and ≤ 10% of persona searches caught at 1% false positives |
| A2 session | A whole session: number of searches, overlap between consecutive searches, gaps, timer regularity, hour | Same |
| A3 clustering | One real person's week mixed with one install's week, clustered by wording | The cluster holding the real person is ≤ 60% real |
| A5 copyable pool | Share of persona searches that appear word for word in another install | Under 5%, to be re-based on the real cross-user share |
| Sanity | The same detectors against crude TrackMeNot-style fakes (random words on a timer) | Must be caught with AUC > 0.90, or the detectors are too weak to trust |

Training and testing are split by install (or by real user), so a detector can't win by memorising one install's quirks.

The report lists the features each detector leaned on. Those map to generator rules in the [research register](research-register.md), which is where fixes go.

## LLM judge (A6)

The strongest attacker so far, added in round 5 after a general AI chat picked out a day of noise from a Takeout file. `analysis/harness/llm_judge.py build` mixes your real searches from the year before install with one simulated install laid over the last days, and asks a model which searches the owner did not make. `--ratio 1` thins the noise to your own search rate. Score with `llm_judge.py score`: recall, false-flag rate, and Youden's J (gate: J <= 0.20).

`--framing profile` is a held-out judge: instead of asking which searches are fake, it asks the model to build an advertising profile with evidence lines, and only then to list searches the owner didn't make. It scores pollution (the share of profile evidence that comes from persona searches) as well as J. Held-out judges are never used to tune the generator; they only confirm a result the tuning judge already passed, so the generator can't overfit one prompt.

### Judge ladder

Each time the generator passes, the judge gets harder:

| Level | Sees | Status |
|---|---|---|
| L1 | Search text and times | Built (`added` framing tunes, `profile` framing is held out) |
| L2 | Plus clicks, dwell and sites visited | Planned |
| L3 | Months-long patterns (interest arcs, seasonality, density) | Planned |
| L4 | A trained classifier on many installs | Planned |

A judge from a different model family stays held out as well, once one is available locally.

Real history never goes to a hosted API from this script. Use `--backend prompt` (paste the prompt into a model yourself, only with data you own) or `--backend ollama` (a local model).

## Results log

| Date | Persona data | Real data | Result |
|---|---|---|---|
| 2026-12-05 | 20 installs × 28 days, 11,348 searches | none yet | Sanity passed (A1 AUC 0.985, A2 1.0). A5: 39% of persona searches appear in another install, mostly short common searches. A1-A3 against real searches not run yet |
| 2026-12-05 (round 3) | 20 installs × 28 days, ~11,300 searches | one volunteer's own search history, kept on their side; only detector scores recorded here | Fails. Query detector AUC 0.91-0.99, session detector 0.62-0.87; clustering passes. Persona wording didn't follow population habits (no one-word searches); fixed with population defaults plus on-device style matching. Main remaining tell: persona topics come from a public catalog |
| 2026-12-05 (round 4) | 20 installs × 28 days, ~11,100 searches; simulator now times typing, results-page scanning, page loads and Back like the runtime | same volunteer, recent years | Query detector AUC 0.93 (suggestion picks can't be simulated offline, so not reflected), session detector 0.61 (gate 0.60), clustering passes. Rerun with the simulator in the volunteer's time zone: session detector 0.59, passes |
| 2026-12-05 (round 5) | 1 install × 90 days, thinned to the volunteer's own search rate | same volunteer, year before install | LLM judge (Claude): J 0.95 before; 0.94 after region, alternative-selves and natural-wording fixes; 0.95 with near-only interests. Fails. At full product volume the judge simply cuts at the day volume jumps (J 0.98). Persona searches read as generic catalogue searches next to a real person's idiosyncratic ones |
| 2026-12-05 (round 6) | 1 install × 90 days, thinned to the volunteer's own search rate; personas reuse names from pages (simulated with a stand-in list) and repeat searches only at the user's own rate | same volunteer, year before install | LLM judge (Claude): J 0.91 (was 0.95); a second judge run 0.88. Fails. The judge's stated tells, strongest first: a steady drip of single searches from install day vs the owner's bursts and gaps (partly a harness artefact: thinning kept single searches, not whole sessions); topic areas absent from the earlier history; template wording; themes returning in pairs; life-stage and region misfit; no follow-up searches or typo retries; mainstream rather than niche sites |
| 2026-12-05 (round 7) | 1 install × 90 days through the product's own volume model (no thinning), the volunteer's own rhythm, age range and topic proxy | same volunteer, year before install | LLM judge (Claude): J 0.95, then 0.98 after near-me, home area, bigger catalogue and fewer add-ons. Fails. New tells: the same generic phrase repeated weeks apart (small template pools running dry), searches at hours the owner is never online, unrelated topics within a minute, buyer's-guide register vs the owner's terse navigation. Fixes in progress: owner's hour profile, sessions end instead of repeating |
| 2026-12-05 (round 8) | Same simulated install; (a) templates, (b) names-first rules, (c) a language model writing the searches from the same sessions (see `analysis/harness/writer/`). Also a heavier baseline: the volunteer's 2019 history (2.8 searches a day) | same volunteer | (a) 0.95, (b) 0.90, (c) **-0.06, passes** (the judge flagged 5 real searches and no persona searches). Heavier baseline with templates: 1.0, but confounded: the simulator used 2026 product names in a 2019 window and a later life stage. One run each; writer and judge are the same model family, so a judge from another family must confirm (c) |
| 2026-12-06 (round 8b) | Same install as round 8, templates vs language-model writer | same volunteer | Held-out profile judge (never tuned against): templates J 0.93, profile pollution 0.06 (0 of 11 interests mostly persona); writer J 0.00, pollution 0.62 (13 of 23 interests mostly persona, against a 0.51 persona share of lines). Confirms (c). Still the same model family as the writer |
| 2026-12-06 (round 9) | Same install; searches written on a laptop by small open models (Qwen 3.5 2B and 4B via llama.cpp, prompt v2) | same volunteer | Fails. 4B: J 0.97, held-out profile judge 0.98 with 0% pollution; 2B: J 0.97. Tells: a second, consumer-shopping voice ("best X", "X vs Y", "near me", "under $N") next to the owner's terse names; 3.6-3.9 words per search vs 1.4; "2024" in late 2026; topics recycled with stock endings. The large-model writer that passed wrote 1.5 words, 57% single names. Prompt v3 (hard word caps in the schema) broke the 4B on the laptop before judging: glued words and Chinese. Next: v4, ask terse users' personas for the names of things looked up, ASCII-only schema, no caps |
| 2026-12-06 (round 10) | Same install; 4B on the laptop with prompt v4 (names of things for terse users, ASCII-only schema), two runs | same volunteer | Mixed. Added-searches judge: J 0.86 and 0.92 (fails; recall 89-94%, 2% real flagged). Held-out profile judge: J -0.12, pollution 0.59 (passes for the first time; 9 interests mostly persona). Tells: a generic hobby word then brands, a category-to-model-to-shop path, products a year or two old, some made-up names and wrong local places, tidy lowercase typing with no typos, bursts on days with no other activity. Next (v5): drop searches made only of the interest's words, offer names read on pages as current and top up with them, type written searches with the planner's kept typos (harness: writer/type.mjs) |
| 2026-12-06 (round 11) | Same install; 4B on the laptop with prompt v5, two runs, typed with the planner's kept typos (writer/type.mjs) | same volunteer | Mixed again. Added-searches judge: J 0.87 and 0.97 (fails). Held-out profile judge: J -0.02, pollution 0.61 (passes; 11 interests mostly persona). Control: a fresh judge on the round 8 large-model searches, same prompt file: J -0.06 again (flagged 5 real, 0 persona), so topics, timing and volume are not what gives the small model away. Tells: the same stock list from personas sharing an interest, several rival brands within minutes, invented names, one judge read typo-then-retype pairs as mimicry. Next (v6): other personas' searches on the interest passed as 'pick different things', presence penalty 0, one-word share in the names prompt, random n of the good answers, capital first letters at the user's share; Ministral 3 3B and Qwen 3.5 9B (diagnostic) alongside the 4B |
| 2026-12-06 (round 12) | Same install; writer v6 on the laptop: Qwen 3.5 4B, Qwen 3.5 9B (size diagnostic, 5.7 GB, 15 s per session, 8.5 GB RAM), Ministral 3 3B | same volunteer | Fails. 4B J 0.92, 9B J 0.95; Ministral not judged (many invented names). A bigger model of the same family does not close the gap. Tells: product names that don't exist, sweeps across rival brands, capitals that flip mid-session, a civic cluster for a city unrelated to the owner (simulation artefact), typo-then-retype pairs read as mimicry. Next (v7): drop names whose later tokens the model itself found unlikely (log-probability under -3.5), capitals per session |
| 2026-12-06 (round 13) | Run 7 (writer v7, 4B) raw answers re-selected offline with the v8 rules (writer/replay.py): confidence cut -2.0, glued-name filter, earlier searches as last resort | same volunteer | Fails: J 0.94 and 0.93. Controls on the same day: the round 8 large-model text rebuilt with today's builder is line-for-line the same prompt; with our typo layer added it still passes (J -0.05). So the builder, timing, volume, topics and typos are not the problem; the small model's word choice is. Tells: lists of sibling brands rather than refining one need, hobby themes with no earlier trace, vague single words, capitalised generic nouns |
| 2026-12-06 (round 14) | Round 13 outputs plus names read on pages mid-session (writer/type.mjs --pages; the fixture stands in for real pages, now covering every test interest) | same volunteer | Fails, best so far: J 0.86 and 0.88. 14-15 of ~78 searches switched to a page name. Tells: hobby themes appearing in September with no history, a near-daily stream, vague single words, catalog capitalisation of copied names. Next: phone-style capitals on borrowed names, single words must be brand/site/app names; and a much larger model as a diagnostic (Alex's 9070 XT) |
| 2026-12-06 (round 15) | Full comparison on the same install: a fresh set of searches written by the large model (Claude) from the round 8 outline and instructions, typed like the product; the latest local writer (round 14) on the held-out judge | same volunteer | The round 8 pass does not reproduce. Fresh large-model set: strict judge J 0.95 and 0.97 (two runs), held-out profile judge J 0.93, pollution 0.0. Round 8 set re-judged three times today: -0.06, -0.06, -0.05. Local 4B (round 14 output with page names): held-out J 0.10, pollution 0.45 (passes; with rounds 10-11 that is 3 of 3). Judges are close to all-or-nothing: they either accept the persona hobbies as the owner's or flag almost all of them. Tells for the fresh set: hobbies and a city move with no trace in the owner's past, a jump in daily volume from September, smart-home gear unlikely for a privacy-minded owner, staged typo-fix pairs. Conclusion: the writer is no longer the bottleneck; persona interests and pacing are. Single judge runs are not enough: report several runs per condition from here on |

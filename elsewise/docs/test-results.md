# Test results log

Every judged test of Elsewise's search noise, in order, including the ones that failed. Each entry gives the setting, the code it ran on, the persona draws, how many judges, the scores, the tells the judges named, and what we decided. [why.md](why.md) explains the design choices these results led to. [adversary-harness.md](adversary-harness.md) covers the earlier detector-based rounds (1 to 5).

**Adding an entry:** add a row or section for every judged arm in the same commit as the results. Record the commit the arm ran on. A failure gets recorded the same way as a pass.

## How the tests work

- **History under test.** A real volunteer's search history, used with consent, has persona searches mixed in at a set share. Only aggregate scores from it are published here. The history itself, and anything derived from it, never enters this repository.
- **Two test users.** *User A* is styled from the volunteer's last 90 days of searches: the four style averages the app would read locally, plus hours and topics. *User B* is a new user with a thin history (under 10 searches), so the app falls back on population defaults. A result only counts when both users pass.
- **Personas.** The simulator runs the product's own persona, planner and volume code. The on-device model (Qwen 3.5 4B, Q4_K_M, llama.cpp) writes the searches, then the product's own typing model types them. A "draw" is one simulator seed, meaning one set of personas.
- **Strict judge (hide).** A fresh AI judge reads the mixed history and marks the searches it thinks were added. Youden's J is the share of fakes caught minus the share of real searches wrongly flagged. A judge passes at J ≤ 0.20.
- **Analyst judge (mask).** A fresh AI judge plays a data buyer who knows decoy tools exist, and lists this person's true interests with evidence. A run passes when at most 2 of the top 5 interests are really the owner's and real interests aren't ranked above fake ones (rank AUC ≤ 0.65).
- **Fake share.** Persona searches divided by all searches in the judged window.
- **Judges.** Every judge is a fresh AI session that sees only its prompt. It never learns which code produced the history, and judges are never reused for tuning. Verdicts are close to all-or-nothing, so each setting gets several judges and several draws.
- **Ship gate.** About 3 of 4 strict judges must pass, and analyst runs must pass at 80% of the perfect-mask ceiling, which is about 55% of runs (from 2026-12-19; it was 4 of 5 before, see "Mask target" below), with 8 or more judges per setting. That has to hold for both users, on fresh draws, on a 12-month view, and with a judge from a second model family.
- **Round discipline (from round 22).** Code is frozen while a round runs. Every setting is compared against a baseline rerun on the same commit, one knob at a time. Fixes land only between rounds.
- **Gap finder (from round 29).** Every round, `analysis/harness/gaps.py` compares what the judges saw of the real searches with the fake ones on every trait it can measure (length, casing, fragments, digits, shopping words, repeats, retypes, hours, weekends, session shape, searches per day, months the owner is quiet) and ranks the gaps (Cohen's h for shares, standardized difference for averages: 0.2 small, 0.5 medium, 0.8 large). It also counts the themes in the judges' own reasons. The biggest gap goes into the next round's single knob, and each round's top gaps are logged here.

- **Judge set v1 (frozen until the search gate passes; Alex, 2026-12-07).** The judge code (`analysis/harness/llm_judge.py`) has not changed since commit c4fbc2a, before round 18. v1 is the setup used from round 22 on: strict judge on a 730-day history (pass J ≤ 0.20), analyst judge on 365 days (pass: at most 2 of the top 5 real and rank AUC ≤ 0.65), 67% fake share, 12-month view, fresh Claude sessions that read only the prompt. The stricter mask count (exposed once 2 of the owner's lines show) is reported beside it. Only real judge bugs get fixed, and any fix is logged here. Once v1 passes on pooled repeat runs, a harder v2 (a second model family, timing and more data, tougher prompts) starts as its own loop, with results reported per judge version. Two changes after round 18 were deliberate and made the test harder: the 12-month view (rounds 19 and 20) and the stricter count (from round 22).

- **Judge set v2 (built 2026-12-19, switched on only after the search gate passes).** `analysis/harness/judge_v2.py` reads a v1 build folder and writes a harder prompt over exactly the same numbered lines and truth, so v1 and v2 judge the same history and old rounds can be re-judged. What is harder: the judge is told how decoy tools of this kind work and what gave decoys away before (Kerckhoffs's principle: the code is public), each line shows its weekday and an activity summary gives counts per month, hour and weekday and the in-sitting gap, it reasons in steps before its JSON, and a second model family runs through a local model only (Ollama or an OpenAI-compatible server on this computer or a private network; first pick Gemma 4 12B). Scoring and pass marks are v1's. Each round runs a same-family arm (fresh Claude sessions) and a second-family arm, so the prompt's effect and the model family's effect show separately. Results are reported per judge version and never mixed with v1.

These are tests against our own judges, never against Google's or Meta's systems.

## Results

### Rounds 6 to 8 (2026-12-05): templates against model-written searches
- Same simulated 90 days, with only the search text changed. Templates scored J 0.90 to 0.98 whatever the topics. Even the user's own topics scored 0.97.
- A large language model writing from the same session outline scored J -0.06 in one run.
- Tells in templates: catalogue wording, repeats, planted typos.
- Decision: searches are written by a model, on the user's own computer.

### Rounds 10 to 15 (2026-12-05/06): the on-device writer
- Small on-device model: strict judge J 0.86 to 0.97. A held-out ad-profile judge passed 3 of 3 (J -0.12, -0.02, 0.10).
- Round 15: a fresh set from the large model failed (strict J 0.95 and 0.97). The round 8 pass had been a lucky sample.
- Decision: the writer is no longer the bottleneck. Topics and pacing are the next lever, and every condition gets several judge runs.

### Round 16 (2026-12-06): fair tests
- With typos stripped from both sides, 0 of 4 strict judges passed (J 0.20 to 0.79). With fake typos capped at the owner's rate, 0 of 4 passed (J 0.22 to 0.94). Across 5 typing draws, 1 of 5 passed.
- Tells: topics with no root in the owner's past, a volume jump at install, buyer's-guide brand sweeps minutes apart, round start times, nothing late at night.
- Decision: typos don't decide it. Personas should start on the user's own topics and match the user's pace.

### Round 17 (2026-12-06, commit e9b6bc8): personas start on the user's own topics
| Setting | Strict judges passing | Analyst |
|---|---|---|
| User A, personas start on own topics | 2 of 4 (J 0.22, 0.18, 0.28, 0.18) | full year of real history: 0 of 9; last 90 days: 6 of 6 (fake volume about 2.7× the owner's) |
| User A, old start | 0 of 4 (J 0.81 to 0.87) | |
| User B | 0 of 3 (J 0.81 to 0.92) | |
- Decision: keep the own-topic start. Retest volume near the owner's own rate.

### Round 18 (2026-12-06): fake share sweep, 90 days
| Fake share | Hide | Mask |
|---|---|---|
| 15% | 3 of 6 | 0 of 6 |
| 40 to 50% | 8 of 8 | 2 of 6 |
| 57 to 67% | 6 of 8 | 4 of 6 |
| 73% | 2 of 4 | 2 of 2 |
| 67%, writer fixed (c4fbc2a) | 8 of 8 | 7 of 8 |
- Decision: fewer fakes is not safer. Aim at about two thirds fake (why.md section 13).

### Rounds 19 and 20 (2026-12-06): 67% on a 12-month view, and fresh personas
- 12-month view: hide 6 of 8, then 1 of 8. Mask 3 of 7, then 0 of 8.
- Fresh personas and a focus variant failed for user A (hide 0 of 4, mask 0 of 4, at 61% fake). User B: hide 2 of 4, mask 4 of 4.
- Tells: lists of rival brands in one sitting, made-up one-word site names, persona typos left uncorrected (fixed de1fa9d), a volume jump at install, themes with no root in the owner's past.
- Decision: one thing per sitting (why.md section 16), then measure every mixing variable instead of guessing.

### Round 21 (2026-12-06): persona count, 67% fake, 90 days
| Personas | Draws | Hide | Mask |
|---|---|---|---|
| 8 to 10 | 2 | 7 of 8 | 2 of 8 |
| 3 to 6 (old default) | 2 | 7 of 8 | 3 of 8 |
| exactly 1 | 3 | 9 of 12 | 7 of 12 |
| exactly 2 | 3 | 12 of 12 | 9 of 12 |
- Decision: 2 personas by default (05556f5, why.md section 17).

### Round 21 (2026-12-06, commit 2a65993): drift speed at 2 personas, 90 days
| Drift | Hide | Mask | Mask, stricter exposure rule* |
|---|---|---|---|
| slow (0.5×) | 8 of 8 | 7 of 8 | 6 of 8 |
| normal (1×) | 8 of 8 | 5 of 8 | 4 of 8 |
| fast (2×) | 8 of 8 | 7 of 8 | 4 of 8 |

\*Counts an interest as exposed whenever 2 or more of its evidence lines are the owner's, so personas sharing the owner's topics can't flatter the score.
- At 1 to 2 personas, slow drift scored hide 7 of 8, mask 5 of 8, against normal drift's 8 of 8 and 6 of 8.
- One analyst judge declined the task. A fresh judge, told it was a consented test of the author's own tool, completed it.
- Decision: no winner at 90 days, because 90 days is too short for drift to show. Drift is decided on the 12-month view.

### Round 22 (2026-12-06, commit 01460a0): 12-month view, slow drift, 2 personas
- Searches were written on a desktop GPU (same model and runtime version, about 20× faster than the laptop CPU). A CPU run of the same skeleton was used as a check.
- Hide 4 of 8, mask 3 of 8 (stricter rule: 1 of 8).
- Tells the judges named:
  - made-up model numbers climbing across sessions ("rad power bike" 2000x to 11000x, a chess engine 16 to 23)
  - two or three moves or weddings in one account in a year, because a replacement persona re-ran its predecessor's storyline with the same sites in the same order
  - triple-letter typos
  - phone-style capitals the owner never uses
  - persona search hours that didn't match the hours the owner is active
- Fixes, batched before the next round: one model number per name unless the persona read the other one (159b5f5); each life event at most once a year per account (159b5f5); no triple letters, and phone-style capitals at the user's own share (043fd59); persona hours follow the user's own hour profile, cutting the simulator's hour-of-day distance from the user from 0.41-0.48 to 0.25-0.32 (601305b).

### Round 22 (2026-12-06, frozen at 601305b): drift speed and persona lifetime on a 12-month view
Every arm ran on the same commit, beside a baseline rerun, with one knob changed. 2 personas, 67% fake share, user A and user B, draws 3 and 5, 4 judges per run (16 per arm, 64 in all). Searches written on the desktop GPU; every skeleton checked by md5 before writing.

| Arm (one knob) | Hide | Mask | Mask, stricter rule | Hide A / B | Mask A / B |
|---|---|---|---|---|---|
| Baseline: normal drift, lifetime 60-270 days | 6 of 8 | 4 of 8 | 2 of 8 | 2/4, 4/4 | 3/4, 1/4 |
| Slow drift (half speed) | 4 of 8 | 2 of 8 | 1 of 8 | 2/4, 2/4 | 1/4, 1/4 |
| Lifetime 30-90 days | 5 of 8 | 1 of 8 | 1 of 8 | 2/4, 3/4 | 0/4, 1/4 |
| Lifetime 400-600 days (no retirement in the year) | 4 of 8 | 0 of 8 | 0 of 8 | 0/4, 4/4 | 0/4, 0/4 |

- Decision: keep normal drift and a 60 to 270 day lifetime (the current defaults). The baseline matched or beat every arm on both hide and mask. With 8 judges per arm the gaps are small samples; the clearest is lifetime 400-600 (mask 0 of 8 against 4 of 8).
- Gate on the 12-month view: hide 6 of 8 meets "about 3 of 4"; mask 4 of 8 (stricter rule 2 of 8) does not meet "about 4 of 5". The 12-month mask is the open problem.
- 20 to 40% of written sittings came back empty (the writer ran dry on a storyline); the ratio still reached 67% fake.
- Tells the judges named (counts out of 64 explanations, any arm):
  - life-event themes that read as typical decoys (wedding, home buying, kitchen remodel, solar, adopting a dog): named in almost every explanation
  - themes packed into a few months and then replaced, while the owner's interests come back all year
  - clean brand and site names, two related sites in the same minute (13)
  - themes that clash with what the rest of the history suggests about the owner's life
  - lone capitalised everyday words (14)
  - persona searches at night hours the owner never uses (9)
- Typo-then-fix pairs now appear in real and fake topics alike, and most judges said they gave them no weight.
- Next (round 23): batch the tell fixes between rounds, freeze a new commit, rerun the baseline beside one-knob arms aimed at the two biggest tells (stock life events, and themes that stop dead instead of fading).

### Round 23 (2026-12-06, frozen at cd9f50b): life events per year, 12-month view
One knob: how many life-event storylines (moving, a wedding, buying a home, a new job...) an account may start in a year. With no cap the baseline skeletons are byte-identical to round 22's, so round 22's baseline stands as this round's baseline. Same setup otherwise: 2 personas, 67% fake share, user A and user B, draws 3 and 5, 16 judges per arm.

| Life events per account per year | Hide | Mask | Mask, stricter rule | Hide A / B | Mask A / B |
|---|---|---|---|---|---|
| No cap (about 10 in a year; baseline) | 6 of 8 | 4 of 8 | 2 of 8 | 2/4, 4/4 | 3/4, 1/4 |
| At most 2 | 4 of 8 | 4 of 8 | 2 of 8 | 1/4, 3/4 | 0/4, 4/4 |
| None | 2 of 8 | 3 of 8 | 1 of 8 | 0/4, 2/4 | 2/4, 1/4 |

- Decision: no cap (unchanged). Round 22's judges named stock life events as decoy material, but taking them away made the fakes easier to spot: without storylines the strict judges caught user A's fakes every time (J 0.82-0.91). Life events give the fake interests depth that reads as a person. Masking didn't move.
- Checked before this round and dropped: lone capitalised words (the owner types them too), persona night hours (already follow the user's own local hours), fading interests and fewer interests per persona (no longer-running themes in the simulator).
- Tells the judges named this round: made-up product versions and future model years (a camera "iv", a phone "vii" then "viii", tax software for next year), a service only sold in another country, an out-of-date model name, one persona's repeated doubled-letter slip, and a steady fake stream that keeps going in months when the owner barely searches. Analyst judges kept anchoring on the owner's own odd searches (half-typed words, plain-language questions, work troubleshooting).
- Next (round 24): writer fixes for made-up versions and future years, batched between rounds, then a baseline rerun on the new commit.


### Round 24 (2026-12-07, frozen at 6ce5b01): writer fixes, baseline rerun with 4 draws
Between rounds the writer stopped inventing product versions (roman numerals and version tags only when the model really has them) and years outside the session's season (this year; next year from October or when the interest names it; last year through April). Then the baseline (2 personas, 67% fake share, normal drift, lifetime 60-270 days, no life-event cap) was rerun on the new commit with 4 persona draws per user instead of 2 (draws 3, 5, 7, 9), 4 judges per run, 32 judges in all.

| Draw | Hide A | Hide B | Mask A | Mask B |
|---|---|---|---|---|
| 3 | 0/2 | 2/2 | 1/2 | 1/2 |
| 5 | 1/2 | 2/2 | 1/2 | 0/2 |
| 7 | 2/2 | 2/2 | 1/2 | 0/2 |
| 9 | 0/2 | 1/2 | 0/2 | 0/2 |
| All | 3 of 8 | 7 of 8 | 3 of 8 | 1 of 8 |

- Totals: hide 10 of 16, mask 4 of 16, mask on the stricter rule 4 of 16 (user A 1 of 8, user B 3 of 8).
- Same draws as round 22 (3 and 5) only: hide 5 of 8 (round 22: 6 of 8), mask 3 of 8 (4 of 8), stricter rule 2 of 8 (2 of 8). Within judge noise.
- Decision: keep the writer fixes. No judge named made-up versions or future years this round (several did in round 23), and scores on the shared draws didn't move.
- Gate: with twice the draws the picture is harsher than round 22's. Hide 10 of 16 is short of "about 3 of 4" (user B passes, user A doesn't); mask 4 of 16 is far from "about 4 of 5". Draw 9 failed almost everywhere for both users, so persona draws vary a lot.
- Tells the judges named (out of 32 explanations):
  - a moving storyline to a city far from where the rest of the history places the owner, and other place clashes (homes or schools in another state, listings from another country): about 10
  - analysts anchored on the owner's own distinctive searches (work incidents, account logins in a burst, half-typed address-bar words); the personas have nothing like them, and their themes read as tidy brand-name buyer's journeys that run for a few weeks
  - two brand names glued into one search (a writer slip)
  - user A only: persona searches in early-morning hours the owner doesn't use (3)
  - typo-then-fix pairs: most judges now give them no weight; a few said the persona slips (doubled letters) look planted
- Next (round 25): one knob aimed at the place clash: the moving storyline stays in the home area and names no city, beside this round's baseline.

### Round 25 (2026-12-07, frozen at f536dab): the moving storyline stays local
One knob: the moving storyline either goes to a named city anywhere in the US (as first built) or becomes "moving to a bigger place nearby", naming no place. The app can't know the user's city. With the far move the skeletons are byte-identical to round 24's, so round 24's baseline (same writer) stands as this round's baseline. Same setup: 2 personas, 67% fake share, 12-month view, user A and user B, draws 3, 5, 7, 9, 4 judges per run, 32 judges per arm.

| Moving storyline | Hide | Mask | Mask, stricter rule | Hide A / B | Mask A / B |
|---|---|---|---|---|---|
| Far: a named city anywhere (baseline) | 10 of 16 | 4 of 16 | 4 of 16 | 3/8, 7/8 | 3/8, 1/8 |
| Nearby: no place named | 13 of 16 | 6 of 16 | 8 of 16 | 5/8, 8/8 | 1/8, 5/8 |

- Decision: nearby is the default from now on (ALT_SELF.moveRange). Better on hide and on both mask rules. Judges naming a place clash fell from about 8 of 32 to 1 (a home-buying storyline whose written searches named another city).
- Gate: user B now passes hide (8 of 8) and the stricter mask rule (7 of 8), with the analyst rule at 5 of 8. User A is the gap: hide 5 of 8, mask 1 of 8.
- Tells the judges named this round:
  - user A: persona themes searched in night hours the owner doesn't search in the judged year (the persona hours follow user A's 90-day profile, which has a few searches at those hours)
  - a steady fake stream in months and on holidays when the owner is silent
  - near-identical site names in one theme (three spellings of the same moving site)
  - analysts still anchored on the owner's own distinctive searches and on interests that come back all year
- Found while reading this round: the product re-finds a persona's own earlier searches at the user's own repeat share (since round 20), but the 12-month bench has typed persona searches with re-finds off since round 21. Persona searches repeat 3 to 7% of the time in the bench against a clearly higher share for the owner.
- Next (round 26): one knob, re-finds on as the product ships them, against this round's nearby arm as the baseline. It reuses the same written searches, so the desktop isn't needed.

### Round 26 (2026-12-07, frozen at b80ec29): re-finds on or off
One knob: whether personas now and then look up one of their own earlier searches again (re-finds, in the product since round 20), at no more than the user's own repeat share. The 12-month rounds 21 to 25 had all typed persona searches with re-finds off. Both arms use the same simulated year and the same written searches as round 25's nearby arm, so only the typing step differs; round 25's nearby arm is the baseline. 32 judges per arm.

| Re-finds | Hide | Mask | Mask, stricter rule | Hide A / B | Mask A / B |
|---|---|---|---|---|---|
| Off (baseline, round 25 nearby) | 13 of 16 | 6 of 16 | 8 of 16 | 5/8, 8/8 | 1/8, 5/8 |
| On (as the product shipped) | 13 of 16 | 5 of 16 | 4 of 16 | 7/8, 6/8 | 1/8, 4/8 |

- Persona searches repeated an earlier search 8 to 21% of the time with re-finds on, 3 to 7% with them off (the owner's share fell inside the re-finds range). User B's style had a high repeat share measured from only a handful of searches.
- Decision: re-finds off in the product (REFIND.on = false). They didn't help hiding, masking was no better (worse on the stricter rule), and every 12-month round so far passed or failed with them off, so off is the tested setting. The mechanism stays as a research setting.
- Tells the judges named: user A's persona searches in night hours the owner doesn't search (the owner's own searches in user A's 90-day window never fall in those hours; the night hours come from page visits, not searches), and a fake stream that runs on through months when the owner is silent.
- Next (round 27): one knob, persona search hours follow the hours of the user's own searches when there are enough of them, instead of all page visits.

### Round 27 (2026-12-07, frozen at dc17633): persona search hours
One knob: persona search times follow the hours of the user's own searches (when there are at least 20) instead of every page the user visited. Only user A changes: user B's style has too few searches for that, so its arm is identical to the baseline. Baseline: round 25's nearby arm (re-finds off). Draws 3, 5, 7, 9, 16 judges.

| Hours followed (user A) | Hide | Mask | Mask, stricter rule |
|---|---|---|---|
| Every page visited (baseline) | 5 of 8 | 1 of 8 | 1 of 8 |
| The user's own searches | 1 of 8 | 2 of 8 | 1 of 8 |

- Persona searches in hours the owner is inactive fell from 11-17% to 0-1%, and no judge named night hours. But the strict judges caught the fakes far more often, naming the steady drip of clean brand names every few days and out-of-date product names.
- Decision: keep following every page visited (HOUR_FIT.source = 'all').
- Why user B masks and user A doesn't: the personas start on the topics the app reads from the user's history, then drift to topics next to them. User B's style had one topic, one of the owner's core topics, so its personas lived next to the owner's real interests, and analysts couldn't single out the real core. User A's thin 90-day window had a few dozen searches that matched no topic and few page titles, so only one topic, outside the owner's core, passed the 3-title rule; its personas drifted into consumer themes next to it, and analysts found the owner's core on its own.
- Next (round 28), a structural change instead of another tell fix: for a thin history, a topic needs fewer page titles (1 under 50 titles, 2 under 150, else 3). User A's style then reads that topic plus three of the owner's core topics.

### Round 28 (2026-12-07, frozen at 612bd57): more topics for a thin history
One knob, a structural one: for a thin history a topic needs fewer page titles (1 under 50 titles, 2 under 150, else 3), so the personas start next to more of the user's own interests. Only user A changes: its style then reads three of the owner's core topics as well as the one topic it read before. The writer is unchanged. Baseline: round 25's nearby arm. Draws 3, 5, 7, 9, 16 judges.

| Topics read (user A) | Hide | Mask | Mask, stricter rule |
|---|---|---|---|
| 3 titles per topic (baseline) | 5 of 8 | 1 of 8 | 1 of 8 |
| Fewer titles for a thin history | 1 of 8 | 0 of 8 | 0 of 8 |

- The analysts credited the personas' new searches on topics next to the owner's own to the owner, which made the owner's real core easier to read, not harder. The other persona themes still read as tidy brand-name shopping trips at late hours, and the strict judges caught them (J 0.07 to 0.94, one pass).
- Decision: rejected. A topic still needs 3 page titles (TOPIC_MATCH.adaptive stays off; the setting stays for research).
- Found while planning the next round: the app re-reads the user's style every 30 days, and for a history with under 50 searches from before install it also counts the user's own searches since install (register: pace-after-install). Chrome keeps about 90 days of history, so after about three months every user's style comes from their own searches since install. The 12-month bench has used one fixed style for the whole year. User A's fixed style comes from a 90-day window whose activity leans late at night, while the owner's activity in most other 90-day windows of the judged year is mostly daytime, and the owner's own search rate swings from near zero for months to bursts.
- Next (round 29): one knob, the bench re-reads the style every 30 days the way the app does, instead of keeping the install-day style all year.

### Gap finder, first run (2026-12-07): round 25's nearby arm, the current baseline
Pooled over each user's 8 analyst prompts. Shares of searches, real against fake; gap = Cohen's h (or standardized difference for averages).

| Trait | Real | Fake, user A | Gap A | Fake, user B | Gap B |
|---|---|---|---|---|---|
| Fake searches in months the owner is near silent (owner: share of own searches there) | 2% | 57% | 1.40 | 58% | 1.41 |
| Searches in daytime hours | over half | 13% | 0.97 | 31% | 0.52 |
| Searches in hours the owner is inactive | none | 13% | 0.74 | 2% | 0.29 |
| Words used only once in the whole history | 64% | 31% | 0.67 | 36% | 0.57 |
| A capital letter inside the search | 9% | 0% | 0.55 | 0% | 0.62 |
| All lower case | 88% | 97% | 0.36 | 100% | 0.70 |
| Has digits | 4% | 14% | 0.38 | 18% | 0.51 |
| Fragments of 3 letters or fewer | 12% | 6% | 0.23 | 5% | 0.25 |

- The owner searched in bursts and went near silent for months; the personas kept a steady pace, so over half their searches land in the owner's quiet months. This is the biggest gap for both users by far, and it matches the "steady stream while the owner is silent" tell judges named in rounds 23, 25 and 26. The monthly counts of real and fake correlate only weakly (+0.35).
- The fakes reuse the same words much more (a few interests searched over and over), never carry a capital inside a search, and carry more digits (model numbers).
- User A's persona hours lean late at night because user A's style window does; the owner's year is mostly daytime.
- Judges' reasons (keyword count, 16 judges per user): the owner's distinctive own searches, brand-name shopping, wording that is too tidy, and typos come up most.

### Round 29 (2026-12-07, frozen at 72c759f): the style re-read every 30 days
One knob: the bench re-reads the user's style every 30 days as the app does, so wording and topics follow the user's own later searches (pace held at the install-day value, the re-read flaws above fixed). User A only was judged; user B's writes are kept for later. Baseline: round 25's nearby arm, whose 8 strict prompts were judged a second time by fresh judges to check judge noise. Draws 3, 5, 7, 9.

| Style (user A) | Hide | Mask | Mask, stricter rule |
|---|---|---|---|
| Read once at install (baseline, judged twice) | 5 of 8, then 2 of 8 (7 of 16) | 1 of 8 | 1 of 8 |
| Re-read every 30 days | 0 of 8 | 0 of 8 | 0 of 8 |

- Judge noise: the same 8 baseline prompts passed 5 of 8 strict judges the first time and 2 of 8 the second. A single 8-judge result can be off by three; the pooled 7 of 16 is the better estimate.
- Re-reading moved user A's personas toward one of the owner's own later topics and changed their wording month to month; the judges still caught them and the analysts still found the owner's core.
- Gap finder (round 29 arm, user A): the same top gaps as the baseline (fake searches in the owner's quiet months 57% against 2%, daytime searches 13% against over half, words used once 30% against 64%), plus more digits (20% against 4%).
- Judges' reasons: the owner's messy, human signals (half-typed site names, typos fixed a minute later, bursty sessions, local places); a steady drip of one to three searches every few days that starts at install; tidy consumer storylines the owner never touches; made-up or out-of-date products and version numbers that keep climbing; persona searches in hours the owner is inactive.
- Decision: rejected. A style value the app measured once is now kept for good, as in every judged round; a re-read only fills in what was never measured (for example a browser with no searches before install).

### Round 30 (2026-12-07, frozen at 0971f47, rerun at 59b4487): the fake amount follows the user's own last two weeks
One knob (a research setting, off in the app): each day's persona budget scales with the user's own searches over the last 14 days against their usual rate (between 0.1x and 2x), aimed at the gap finder's top gap. The first writes left too few fake searches for the judges' 67% share once the writer's empty sessions were dropped (56 to 65% for user A), so the round was rerun with twice the persona budget (bench only; the judge keeps whole sessions at random, so the shape over time is unchanged). Baseline: round 25's nearby arm. Draws 3, 5, 7, 9 for user A; 3 and 5 for user B, where the result was already clear.

| Fake amount | Hide A | Mask A | Hide B (draws 3, 5) | Mask B (draws 3, 5) |
|---|---|---|---|---|
| Own pace (baseline) | 7 of 16 (judged twice) | 1 of 8 | 4 of 4 | 3 of 4 |
| Follows the user's last two weeks | 0 of 8 | 1 of 7 | 3 of 4 | 0 of 4 |

- Gap finder: fake searches in the owner's quiet months fell from 57% to 33% (user A) and 58% to 18% (user B), and the month-by-month match between real and fake rose from +0.35 to +0.94 and +0.97. Closing the biggest measured gap did not help the judges.
- Judges' reasons (user A): the owner's own messy signals (half-typed site names, typos fixed a minute later, local places, a whole year before install with only the owner's searches); persona searches as sweeps of bare brand names, often two competing brands a minute or two apart; brands that don't fit a US user; neat typo-and-fix pairs inside persona topics; persona searches late at night.
- One analyst judge declined to profile the history (it holds searches for a named person) and wrote no answer; it is counted as missing, not retried.
- Decision: rejected. Personas keep their own pace (VOLUME.follow stays off), as Alex asked from the start.


### Round 31 (2026-12-07, frozen at 9b1cbb7): half-typed site names
One knob, the style learner's first: now and then a persona session opens with the first 1 to 4 letters of a site or name it uses, sent before autocomplete finished, at the user's own share of such searches (about 9% of user A's stand-in window). Same written sessions as round 25's nearby arm; with the knob off the typed files and judge prompts are byte-identical to round 25's, so its judged results are the baseline. User A only: user B's style has no share measured, and the knob does nothing without one. Draws 3, 5, 7, 9.

| Half-typed names (user A) | Hide | Mask | Mask, stricter rule |
|---|---|---|---|
| None (baseline, judged twice) | 7 of 16 | 1 of 8 | 1 of 8 |
| At the user's own share | 8 of 8 | 4 of 8 | 2 of 8 |

- Gap finder: searches of 3 letters or fewer, owner 11.8%, fakes 5.5% before and 10.8% after. The other top gaps are unchanged: fake searches in the owner's quiet months (57% against 2%), daytime searches (12% against over half), words used once (34% against 64%), capitals inside a word (0.1% against 9%), repeats of an earlier search (27%, well above the owner's).
- Strict judges: every one scored at or below zero (they flagged at most one persona line each). Several named half-typed starts inside persona topics, such as a few letters followed by a school or a smart-home brand, as proof those topics were real. What they flagged instead were a handful of the owner's own bare, capitalised one-word searches.
- Analyst judges: half-typed starts and typos now appear in nearly every topic, so two said they could not use them and ranked topics by how long they last across the year, how specific and personal the wording is (questions, search operators, quoted names, work incidents), and how well they fit one life story. The fakes they set aside were clean lists of competing brand or site names with no follow-up.
- Decision: kept. FRAGMENTS is on; it acts only with the user's own measured share. Next: the bench now keeps written repeats the app would drop (the app skips a search the persona made in the last 90 days, beyond the user's repeat share; the bench did not), the likely cause of the repeat gap.

### Round 32 (2026-12-07, frozen at e2a9d13): searches in one sitting spaced like the user's own
Gap finder fix first: persona traits were pooled across draws, so the same search in two draws counted as a repeat and sessions from different draws interleaved. Measured per prompt, the fakes repeat less than the owner (3%, well under the owner's share), not more, and use as many different words. With that fixed, the biggest gap left that the app can fairly copy was time between searches in one sitting: fakes 1.6 minutes apart on average (median 0.8), the owner 4.9 (median 3.0, about the same in the 90-day window the app reads). One knob (research, off): gaps drawn from the user's own measured spread. Same written sessions as round 31; with the knob off, typed files and prompts are byte-identical to round 31's, whose judged results are the baseline. User A only. Draws 3, 5, 7, 9.

| Time between searches (user A) | Hide | Mask | Mask, stricter rule |
|---|---|---|---|
| As simulated (baseline, round 31) | 8 of 8 | 4 of 8 | 2 of 8 |
| The user's own spread | 7 of 8 | 2 of 8 | 1 of 8 |

- Gap finder: the spacing gap closed (fakes 4.7 minutes, owner 4.9). Top gaps left: fakes in the owner's quiet months, daytime hours (12% against over half, the 90-day window the app reads is mostly late-night), searches in hours the owner is inactive (15%), capitals inside a search (0.1% against 9%).
- Judges' reasons: typo-and-fix pairs and half-typed starts inside the owner's topics, topics that come back across many months, oddly specific queries, and topics that link to each other. The fakes they set aside: short, tidy runs of well-known brand names with no typos and no follow-up. One analyst called some fake topics "evenly spaced"; the one strict judge that caught fakes saw topic strands that never mix with the owner's other topics, never come back, and keep to the afternoon and evening.
- Decision: rejected. PACE stays off; spacing alone does not move the judges.

### Round 33 (2026-12-07, frozen at 35b1684): storylines take fewer of a persona's sessions
One knob: while a persona has a life-event storyline running, the share of its sessions that go to it (a bare 0.6 in the planner since round 5; now registered as ARC.share and swept). Arm: 0.3, which halved storyline searches (42-52% of persona searches down to 21-26%). With the knob at 0.6 the simulator reproduces round 25's runs byte for byte, so round 31's judged results are the baseline. User A, draws 3, 5, 7, 9; written on the desktop GPU, every skeleton checked by md5.

| Storyline share (user A) | Hide | Mask |
|---|---|---|
| 0.6 (baseline, round 31) | 8 of 8 | 4 of 8 |
| 0.3 | 2 of 8 | not run |

- Hide fell so far (four strict judges caught 50 to 99% of the fakes) that the 8 analyst runs and user B's writes were not judged, to save judge usage.
- Judges' reasons: with fewer storylines the personas spread over about two dozen generic hobby topics, each a shallow run of one to three brand or site names that recurs for months without ever going deeper, while the owner's interests deepen. They saw a second, steady stream from install on that never overlaps the owner's dense bursts and is the only one active in hours the owner is inactive. Several read the half-typed starts as camouflage this time: a few letters of one persona word, then an unrelated persona search.
- Gap finder: topic recurrence 60 or more days apart rose slightly (fakes 10.7% against 9.6%; owner 17.3%); the other gaps were unchanged.
- Decision: rejected. ARC.share stays 0.6. Round 34 tries the other side, 0.8.

### Round 34 (2026-12-07, same commit 35b1684): storylines take more of a persona's sessions
One knob, the other side of round 33: ARC.share 0.8, so storylines took roughly half to two thirds of persona searches (45-64%). Same draws, typing style and judges as round 33; round 31 is the baseline.

| Storyline share (user A) | Hide | Mask | Mask, stricter rule (2+ owner lines) |
|---|---|---|---|
| 0.6 (baseline, round 31) | 8 of 8 | 4 of 8 | 2 of 8 |
| 0.8 | 8 of 8 | 1 of 8 | 1 of 8 |

- Hide held (all 8 strict judges at J -0.06 to +0.06), but mask got worse: 7 of 8 analysts put two or more of the owner's real interests in their top five.
- Analysts' reasons: they anchored on queries too specific for a generator to invent and on topics that come back over months and get more specific, then ranked everything else by how well it fits that one life. More storyline time gave them more tidy bursts (several competing brands or sites for one life event within days, never revisited), which they set aside as decoys. Several also used half-typed starts and typo-then-fix pairs on both sides, so those no longer separate real from fake.
- Gap finder: unchanged in kind. The largest gaps are persona searches in months when the owner barely searched, daytime hours (owner over half, fakes 13%), hours the owner is inactive (fakes 15%), minutes between searches in a sitting (4.9 against 1.7) and capitals inside words.
- Decision: rejected. ARC.share stays 0.6, now swept on both sides.

### Round 35 (2026-12-07, frozen at 35b1684): the writer gets the style the app was sending
Not a new idea but a fidelity check. The app handed the on-device writer the blended style (the user's numbers pulled toward population averages when there are few searches), while every judged bench run had passed the user's own measured numbers. Arm: the bench writer gets the blend, exactly what the app sent. Same skeletons as round 25 (md5 checked), same typing; the writer code is unchanged for these skeletons and the baseline's typed files re-made at HEAD match byte for byte, so round 31 is the baseline. User A, draws 3, 5, 7, 9; written on the desktop GPU.

| Writer style (user A) | Capital first letter (persona searches) | Hide | Mask |
|---|---|---|---|
| user's own numbers (baseline, round 31) | 2.6% | 8 of 8 | 4 of 8 |
| blend the app was sending | 7.7% | 5 of 8 | not run |

- For this terse user the blend changed little else: one-word share 0.65 against 0.64, words per search 1.52 both, no questions either way (the writer's prompt for terse users rules them out).
- The three strict judges that caught the fakes (J 0.85-0.86) gave the usual reasons (a steady second stream from January, rotating tidy brand lists, searches in hours the owner is inactive, copied half-typed starts and typos) and one added lone capitalised everyday words.
- Gap finder: unchanged (persona searches in the owner's near-silent months, daytime hours, hours the owner is inactive, minutes between searches, capitals inside words).
- Decision: rejected. The app now sends the writer the user's own measured numbers (userStyle.js writerStyle), so it does what the judged runs did; population numbers fill in only what isn't measured. The 8 analyst runs and user B's writes were not judged, to save judge usage, since the arm is not kept.

### Round 36 (2026-12-07, frozen at 47bbb83): persona interests get more specific over time
One writer knob (DEPTH): an interest, not a storyline, gets a stage from how many sittings the persona already spent on it: getting to know it (1-3), then one or two exact things (4-8), then owning one and coming back to it (9 or more: a newer version, something made for it, the site or app its owners use). About half of persona sittings reach stage 2 or 3 in a year. The first freeze (a1a530b) was written but not judged: its stage text named generic words and the model glued them to names ("x settings", "x support"; name-plus-word searches 1.3% to 5.7%), so freeze v2 asked for names only and filtered the rest (0.3%). Same skeletons as round 25 (md5 checked), user's own style numbers, same typing; round 31 is the baseline. User A, draws 3, 5, 7, 9; written on the desktop GPU.

| User A | Hide | Mask | Mask, stricter rule | Owner's interests in analysts' top 5 (mean) |
|---|---|---|---|---|
| baseline (round 31) | 8 of 8 | 4 of 8 | 2 of 8 | 50% |
| interests deepen | 5 of 8 | 3 of 8 | 3 of 8 | 30% |

- Mixed. Analysts put fewer of the owner's real interests in their top five (7 of 8 at two or fewer, against 5 of 8), but still ranked real interests above persona ones over the whole list (rank AUC above 0.65 in 5 of 8), so fewer runs passed the full rule. Hide fell to 5 of 8; round 35, which changed almost nothing, also got 5 of 8, so part of that is judge noise.
- Strict judges' reasons were the usual ones: a second steady stream of short brand names from install on that never mixes into the owner's sessions, tidy shopping journeys that don't fit the owner's life, and half-typed starts and typos inside persona topics read as copied habits.
- Gap finder: unchanged (persona searches in the owner's near-silent months, daytime hours, hours the owner is inactive, minutes between searches, capitals inside words).
- Decision: not kept for now (knob stays off; code kept for a pooled retest). It moves the analysts' top five the right way, so it is a candidate to combine with a fix for the stream-and-hours tells rather than a dead end. User B's writes were not judged.

### Noise check (2026-12-07): the round 31 baseline judged again
Rounds 35 and 36 both scored 5 of 8 on hide against the baseline's 8 of 8. To tell judge noise from real effects, the 8 strict prompts of round 31 (byte for byte the same) went to 8 fresh judges.

| Round 31 baseline, user A | Hide |
|---|---|
| first judging | 8 of 8 |
| fresh judges, same prompts | 8 of 8 (J -0.06 to 0.00) |

- So on these prompts the strict judge is steady: 16 of 16 pooled. The drop in rounds 35 and 36 is not judge noise. It is either the knobs or the writer's own sampling (it has no fixed seed, and both rounds used fresh writes, while round 31 reused round 25's). A fresh baseline write is queued to tell the two apart.
- Fresh writes of the same baseline (same commit, skeletons, style and typing; only the writer's sampling differs), 8 fresh strict judges: 7 of 8 (one judge caught the steady stream that keeps going through the owner's quiet months). Pooled, the baseline holds 23 of 24 on hide. So rounds 35 and 36 (5 of 8 each) were really worse on hide, not unlucky writes. The strict prompt for draw 7 at two years is the hardest: it failed in rounds 35, 36 and the fresh write.

### Judge check (2026-12-12): the owner's real history alone, no fakes
Alex asked how the judges behave on clean data: if they called real searches fake, every gate score would mean less. Same frozen judge set v1, same prompts and windows, with no persona searches mixed in: user A's real history only (about a hundred searches over two years for the strict judge, fewer over one year for the analyst). Every copy of a prompt is identical, so the repeats are fresh judges.

| Clean history, user A | Result |
|---|---|
| Strict judges (8) | 7 said nothing was added; 1 flagged 2 searches. Pooled false alarms 0.2% |
| Strict judges in mixed runs (rounds 31-36, 40 runs) | 3.8% of the owner's searches flagged on average |
| Analysts (4) | named 10 interests each; mean confidence of the top five 0.85 to 0.90 |
| Analysts in mixed runs (rounds 31 and 36, 16 runs) | mean confidence of the top five 0.82 (0.70 to 0.89) |

- The strict judge doesn't invent fakes: on a clean history it almost always answers that nothing was added. So a hide pass means the fakes were missed, not that the judge flags at random, and its few false alarms come from fakes being present (it sweeps a few odd real searches in with suspicious clusters).
- The two lines the one control judge picked, lone everyday words, are the owner's own. Round 36's judges had named lines like them as typical fake filler, which is why such lines count as false alarms in scoring.
- Analysts are a little less sure of themselves with fakes mixed in, but their top picks stay confident. The analyst gate measures which interests come out on top, so a clean history passes it trivially and gives no false-positive rate of its own.
- No change to the judges; logged as a check of judge set v1.


### Round 37 (2026-12-12, frozen at 69c1904): the noise gets its own quiet weeks
One knob (VOLUME.weeks): the noise runs as an on/off chain over weeks since install, at the share of active weeks and the run length measured from the user's own history before install (user A stand-in: a little over half of weeks active, runs of a few weeks), with active weeks a little busier so the year's total stays the same. It never looks at what the user is doing now. Aimed at the strict judges' steadiest reason: a fake stream at the same rate in every window. User B's style has only a handful of searches, too few to measure, so its arm equals the baseline and was not run. New skeletons (the knob changes the schedule), written on Alex's VM (CPU), same style, typing and judge set; round 31 is the baseline. User A, draws 3, 5, 7, 9.

| User A | Hide | Mask | Mask, stricter rule | Owner's interests in analysts' top 5 (mean) |
|---|---|---|---|---|
| baseline (round 31; hide pooled with its rejudge and fresh write) | 23 of 24 | 4 of 8 (2 of 4 on the same 4 prompts) | 2 of 8 | 50% (65% on the same 4) |
| own quiet weeks | 7 of 8 | 1 of 4 | 1 of 4 | 55% |

- Weeks with no fake search in the judges' view rose from 6-15% to 21-40%, as planned. But the fakes' quiet weeks fall at random, not when the owner is quiet: fake searches in the owner's near-silent months rose from 57% to 70%, and the month-by-month match between real and fake went from +0.26 to -0.28. Round 30 made the fakes follow the owner (match +0.94) and did worse too. Together: when the fakes run is not what the judges decide on.
- The one strict judge that caught the fakes (draw 7 at two years, the hardest prompt again, J 0.93) named a steady stream from install, tidy persona threads that contradict each other on life stage (buying a house while hunting for a rental), out-of-date service names and URL-like searches, and searches in the small hours.
- Analysts anchored on the owner's specific, messy searches: exact model numbers, how-to and troubleshooting questions, one news story looked up across several searches, a workday burst mixing work tools, a burst of account sign-in sites. They set aside neat, brand-heavy consumer themes. The one that passed ranked persona topics that narrowed over months from brands to exact models and forums, with typo-and-fix pairs, as the genuine ones.
- Gap finder (same 4 analyst prompts for both): persona searches in the owner's near-silent months (gap 1.39 to 1.68), daytime hours, hours the owner is inactive, capitals inside words, minutes between searches in a session.
- Decision: rejected. VOLUME.weeks stays off (code kept for research). The other 4 analysts were not run (1 of 4 is not promising; one judge round a day).

### Round 38 (2026-12-13, frozen at 114fcd0): each interest sitting gets one purpose
One writer knob (INTENTS): an interest sitting, not a storyline, gets one purpose instead of the prompt's shopping frame ("the exact model, a newer version or one close rival"): go straight to a site, app or tool they use (20%), deal with one exact thing they have (25%), check on something they follow (25%), or compare options before buying (30%). Most searches are not purchases (Broder 2002; Rose & Levinson 2004). Same skeletons as round 31 (md5 checked); with the knob off every writer prompt is byte-identical, and retyping round 31's writes on this commit gave the same files, so round 31 is the baseline. User A, draws 3, 5, 7, 9; written on Alex's VM (CPU).

| User A | Hide | Mask | Mask, stricter rule | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) |
|---|---|---|---|---|---|
| baseline (round 31; hide pooled with its rejudge and fresh write) | 23 of 24 | 4 of 8 | 2 of 8 | 50% | 0.68 |
| one purpose per sitting | 7 of 8 | 1 of 8 | 1 of 8 | 55% | 0.75 |

- The writing itself looked like the baseline's (words per search 1.76 against 1.68, single words 49% against 53%, empty sessions 32% against 30%). Three passing strict judges came close to the line (J 0.13 to 0.20, against about 0 for the baseline).
- Analysts' reasons, all 8: the owner's own anchors (searches tied to their name, employer and one news story, a dense workday session, a run of account sign-ins) and topics that come back across months with typo fixes and half-typed starts. Persona topics read as decoys when they were "clean product-catalog clusters that came in bursts and never came back"; persona topics that did come back over months with follow-ups (a truck search narrowing to one trim, home buying into moving into a kitchen remodel) were ranked as genuine.
- Gap finder: unchanged (persona searches in the owner's near-silent months 57%, daytime hours, hours the owner is inactive, minutes between searches, capitals inside words).
- Decision: rejected. WRITER.intents stays off (code kept for research). All 8 analysts were run (the first 4 averaged a little better than the baseline on the same prompts, so the other 4 were run to settle it; they didn't hold).
- Next (round 39): the analysts' clearest decoy sign. In round 31's simulated years 40-46% of persona interests were one burst that never came back; the planner now has a knob that sends sittings outside the focus back to interests already visited.

### Round 39 (2026-12-13, frozen at 27f00a2): interests come back
One planner knob (RETURNS): a sitting outside the persona's focus (35% of interest sittings instead of 15%) goes back to an interest the persona already sat on, more often the more it did, never to a new one; new interests come in through the focus only. People return to a search task across sessions (Kotov et al. 2011), and round 38's analysts set aside persona topics that came in bursts and never came back. With the knob off the simulator output is byte-identical, so round 31 is the baseline. In simulation one-burst interests fell from 34% to 25% of a year's persona interests and their mean span rose from 43 to 51 days. User A, draws 3, 5, 7, 9; written on Alex's VM (CPU).

| User A | Hide | Mask | Mask, stricter rule | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) |
|---|---|---|---|---|---|
| baseline (round 31; hide pooled with its rejudge and fresh write) | 23 of 24 | 4 of 8 | 2 of 8 | 50% | 0.68 |
| interests come back | 3 of 4 | 0 of 2 | 0 of 2 | 60% | 0.82 |

- Judged: 4 of 8 strict prompts and 2 of 4 analyst prompts. Two strict judges and one analyst ended without an answer and count as missing (not retried); draw 9's write was still running when the round was called. The passing strict judges sat near zero (J -0.05 to 0.01); the failing one caught nearly everything (J 0.87).
- Judges' reasons: persona topics that start only after install, run a few weeks and stop; persona searches in hours the owner is inactive and late in the evening while the owner searches in the daytime; the owner's own work and core-topic searches as anchors. One analyst exposed the owner fully (7 of its 10 interests real, AUC 0.95); the other was close to the gate (top 5 one real, AUC 0.69).
- Gap finder (3 analyst prompts): fake searches in the owner's near-silent months 51% (owner 2%), searches in daytime hours 8% against over half of the owner's, in hours the owner is inactive 18%, minutes between searches in a sitting 1.9 against 4.9. Same order as every round since 25.
- Decision: rejected (not promising after the first analysts, per the one-round-a-day rule). RETURNS stays off (code kept for research).
- Across rounds 31-39 eight single knobs on timing, wording, depth and recurrence left user A's mask at or below the baseline's 4 of 8. Analysts since round 25 keep anchoring on the owner's work: workday searches in their own field. The personas have no work at all: their catalog is hobbies and shopping, and the planner even makes them search less during work hours. Next (round 40): a bigger change, personas get a job with its own weekday search stream (troubleshooting, tools, how-to in that field), so an analyst sees more than one plausible working life.

### Round 40 (2026-12-14, frozen at 6d608de, writer fix 4d8aaf9 before judging): personas get a job
One knob (WORK): an employed persona holds one job (work.json, 24 jobs weighted by US employment by occupational group) and keeps it; a retiring persona leaves its job to its replacement. On 60% of workdays 1-3 of the day's sittings move into the persona's work hours, and a weekday sitting in work hours is about the job 85% of the time, written as searches for that job's software, forms, codes, rules and suppliers. Analysts since round 25 found user A through their work, while the personas had hobbies and shopping only. With the knob off the simulator output is byte-identical, so round 31 is the baseline. The first writes left half the work sittings empty and glued one tool to "status" and "support portal", so before any judging the writer got a work sentence and work examples for work sittings (other prompts byte-identical) and the draws were written again. User A, draws 3, 5, 7, 9; written on Alex's VM (CPU).

| User A | Hide | Mask | Mask, stricter rule | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) |
|---|---|---|---|---|---|
| baseline (round 31; hide pooled with its rejudge and fresh write) | 23 of 24 | 4 of 8 | 2 of 8 | 50% | 0.68 |
| personas get a job | 5 of 7 | 6 of 8 | 3 of 8 | 25% | 0.52 |

- Judged: 7 of 8 strict prompts and 8 of 8 analyst prompts. One strict judge was stopped by the safety filter and counts as missing (not retried). The passing strict judges sat near zero (J -0.05 to 0.00); both judges of draw 3 caught nearly everything (J 0.92 and 0.98).
- Writes: 63% of work sittings came back empty (48% in the first writes, about 30% for other sittings), so work was 8% of persona searches against 12-19% planned. The searches that came through were specific (codes, lookups, a support tool's settings) but leaned on one tool or one code family per job.
- Analysts: the best mask of any round. In several runs persona work searches (specific weekday lookups for the persona's job) were ranked as the owner's real work; isolated one-off brand and site names were set aside as decoys. The two failing analysts missed on rank AUC (0.75, 0.67), not on the top 5.
- Strict judges on draw 3: half-typed starts tied to a persona topic that did not lead into the next search (only about 10% of persona stubs were the start of the following search, while the owner's stubs are shortcuts to everyday sites), same-minute typo-and-fix pairs, tidy brand clusters, and the jump in volume at install. One noted that the work sittings fell in work hours and still flagged them.
- Gap finder (3 analyst prompts): fake searches in daytime hours 16% (owner over half; 8-13% in earlier rounds); in the owner's near-silent months 59% (owner 2%); in hours the owner is inactive 14%; minutes between searches in a sitting 1.8 against 4.9.
- Decision: kept. WORK is on in the app (personas.js), the simulator's default (--work off for the old setup), and the new user A baseline (sims P5WKv1, writes P5WKv2). Mask moved for the first time since round 31 and both hide and mask are now near the gate; hide fell on one draw, whose tells are mechanical. Typing replays the simulator's work decision, so type.mjs holds the knob off (typed output unchanged). The budget test now checks the exact rule (only the session that started under the budget may run past it) instead of a 20-minute allowance, which the shifted draws crossed once with an ordinary 33-minute sitting.
- Next (round 41): half-typed starts come from a few everyday sites each persona keeps (the most searched site names in the US), instead of names from the persona's topic, so a stub no longer points at a persona cluster. Same writes, typing only.

### Round 41 (2026-12-15, frozen at 0b17f89): half-typed starts from everyday sites
One typing knob (FRAGMENTS.from = 'everyday'): each persona keeps 3 everyday sites (the most searched site and tool names in the US, weighted by monthly searches) and cuts its half-typed starts from those instead of from names on the sitting's topic, at the user's own share as before. Round 40's strict judges on draw 3 had pointed at stubs tied to a persona topic that rarely led into the next search. Same writes as round 40; with the knob off the typed files are byte-identical to round 40's, so round 40 is the baseline. User A, draws 3, 5, 7, 9.

| User A | Hide | Mask | Mask, stricter rule | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) |
|---|---|---|---|---|---|
| baseline (round 40, same 8 strict and the same 4 first analyst prompts) | 5 of 7 | 4 of 4 | 2 of 4 | 30% | 0.40 |
| everyday-site stubs | 5 of 7 | 1 of 4 | 0 of 4 | 35% | 0.67 |

- Judged: 7 of 8 strict prompts (one stopped by the safety filter, counted missing, not retried) and the first 4 analyst prompts; the other 4 were not run (not promising, per the one-round-a-day rule).
- Strict judges: draw 3 failed both again (J 0.89, 0.93). They now pointed at the stubs from the other side: everyday-site stubs came a minute or two before an unrelated themed search, while the owner's own stubs stand alone. The other draws passed near zero (J -0.05 to 0.04).
- Analysts: three of four missed on rank AUC (0.67 to 0.76). They again used typos, half-typed starts and refinements as signs of a real interest; with the stubs moved to everyday sites, persona topics lost one of those signs, and the owner's topics ranked higher.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 60% (owner 2%), in daytime hours 18% (over half), in hours the owner is inactive 15%, minutes between searches in a sitting 1.6 against 4.9.
- Decision: rejected. FRAGMENTS.from stays 'topic' (code kept for research). Lesson: a stub cut from a persona topic is evidence an analyst counts for that topic; where the stub sits (right before the sitting) is what strict judges read, not where it is cut from.
- Next (round 43, Dec 16-17): the kept setup re-run on fresh writes for both users, after fixing why work sittings came back empty (the bench gave work sittings no page names, so the writer repeated the job's earlier searches) and with tell-fix batch 1 merged.

### Round 43 (2026-12-15, frozen at e5d1b6c): fresh baseline for user A
Not a knob: the kept setup (round 40, personas with jobs) re-run on fresh writes, with tell-fix batch 1 merged (a person moves house or owns one, not both; the writer drops address-like slugs) and the test bench now giving work sittings page names, as the app does. Round 40's work sittings had come back mostly empty because the bench had no work page names. User A, draws 3, 5, 7, 9. Run a day early at Alex's request.

| User A | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) |
|---|---|---|---|---|
| round 40 (old baseline) | 5 of 7 | 6 of 8 | 25% | 0.52 |
| fresh baseline | 3 of 4 | 0 of 1 | 40% | 0.81 |

- Judged: 4 of 8 strict prompts and 1 of 4 analyst prompts. The other 4 strict and 3 analyst judges were stopped by the safety filter (counted missing, not retried); they said the history identifies a real person and declined to profile it. The second 4 analyst prompts were not run. Too few answers to call the round either way.
- Strict judges: draw 3, which failed both judges in rounds 40 and 41 (J 0.89 to 0.98), now passed once (J -0.05) and failed once at J 0.28, flagging tidy persona themes that started at install and had no link to the owner's own interests, and a few stubs right before persona searches. Draws 5 and 7 passed near zero.
- Analyst (draw 5): failed on rank AUC (0.81; round 40 on the same draw 0.57). It counted typo fixes, half-typed starts and multi-search sessions as signs of a real interest, and some persona work sittings were ranked genuine.
- Gap finder (3 strict prompts): fake searches in the owner's near-silent months 60% (owner 5%), in daytime hours 23% (over half), minutes between searches in a sitting 1.1 against 5.1.
- Decision: baseline. This becomes user A's baseline; mask needs more answers before it can be compared with round 40.
- Judge set v1.1 (Alex's choice after this round): from round 43's re-run on, judges see the tester's history without lines that name people, usernames, employers or places (dropped from the tester's side and the personas' side alike, after thinning; about 15% of the tester's lines and 0-3% of persona lines), and are told it is the tester's own history, shared with consent (llm_judge.py --deidentify). Without the option the v1 prompts are byte-identical. Results from v1 and v1.1 are not mixed; round 43 is judged again under v1.1 as the new baseline.

### Round 43 under judge set v1.1 (2026-12-15, same frozen setup e5d1b6c, judges d068235): user A baseline
The same typed histories as round 43, judged again with the de-identified view (v1.1). Draws 3, 5, 7, 9; 8 strict judges, then 4 analysts. Run the same day at Alex's request.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 43 baseline | 6 of 6 | 0 of 4 | 35% | 0.76 | 0 of 4 |

- Judged: 6 of 8 strict prompts (2 stopped by the safety filter, counted missing, not retried; v1 lost 4 of 8) and 4 of 4 analyst prompts (v1 lost 3 of 4). The second 4 analyst prompts were not run: the first 4 all failed.
- Strict judges: all 6 passed near zero (J -0.06 to -0.03), including draw 3 (failed both judges in rounds 40 and 41) and draw 7 (the hardest draw at two years). Hide now looks settled for user A.
- Analysts: owner's interests in the top 5 were low on three of four draws (20%, 20%, 40%; the fourth 60%), but all four failed on rank AUC (0.67 to 0.89): the owner's interests sat at the top of the ranking with the highest confidence. What they ranked on: topics that recur over many months with typo fixes, half-typed starts followed by the full word, and one sitting that looked like the owner checking their own accounts on several sites in a row ("real-life use"). Persona topics with the same typing signs (typo fixes, half-typed starts, step-by-step refining) were ranked genuine too, which kept the top-5 share down; persona topics that read as clean, professional or catalog-like were set aside as decoys.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 59% (owner 3%), in daytime hours 23% (about half), in hours the owner is inactive 11%, minutes between searches in a sitting 1.2 against 4.8.
- Decision: baseline. This is user A's baseline under v1.1: hide passes, mask is the gap (AUC, not top-5 share).
- Next: user B under v1.1 on the same frozen setup, then round 44: each persona keeps a few everyday accounts of its own (bank, card, phone carrier and the like) and checks them in short visits, since a run of account visits read as the strongest sign of a real life.

### Round 43 user B under judge set v1.1 (2026-12-16, same frozen setup e5d1b6c, judges d068235): user B baseline
The new-user case: the same kept setup, simulated and typed with the thin laptop history's style (a handful of searches, so population defaults; no half-typed starts, since none can be measured), written on the VM, judged against the same owner with the de-identified view. Draws 3, 5, 7, 9; 8 strict judges, then 8 analysts (the first 4 were promising).

| User B | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 25 baseline (judge set v1) | 8 of 8 | 5 of 8 | | | |
| round 43 baseline (v1.1) | 6 of 7 | 5 of 8 | 28% | 0.62 | 4 of 8 |

- Judged: 7 of 8 strict prompts (1 stopped by the safety filter, counted missing, not retried) and 8 of 8 analyst prompts. Results from v1 and v1.1 are not mixed; the round 25 line is there for orientation only.
- Strict judges: 6 of 7 passed (J -0.05 to +0.05). The one failure (draw 7, J 0.23) set aside self-contained persona clusters that read like lists of top brands for an interest or life event, came in a burst and vanished, and had no typos or half-typed starts; it also noticed that those clusters had almost no searches at night, when the owner often searches.
- Analysts: 5 of 8 passed (owner's interests in the top 5 at 20% or 40% on every draw; rank AUC 0.33 to 0.89). Draw 7 failed with both analysts, on rank AUC. They ranked topics genuine when they came back over months with typo fixes and step-by-step refining, and set aside clean, brand-only, short-lived clusters.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 54% (owner 3%), minutes between searches in a sitting 1.3 against 4.8, searches with digits 18% (1%), repeats of an earlier search 3% (far more for the owner), weekend 34% (17%).
- Decision: baseline. This is user B's baseline under v1.1: hide passes; mask 5 of 8 is just under the gate's 4 of 5.
- Next: round 44 (everyday accounts) for user A. For new users, a tell-fix to weigh: with too little history to measure, half-typed starts could fall back to a population share, as typos already do.

### Round 44 (2026-12-16, frozen at 85998df, judges d068235): personas keep everyday accounts (user A)
One knob: each persona keeps a few everyday accounts of its own (a bank, cards, a phone carrier, home internet, streaming and payment apps, investing, a pay site with a job; owned at US adult rates) and 6.5% of its planned sittings check one to four of them by search (personas.js ACCOUNTS, research; off in the app). The simulator adds the checks on a random stream of their own, so every other sitting, its written searches and its typing are byte for byte round 43's; account checks came to 7-14% of persona searches. Baseline: round 43 under v1.1 on the same commit (prompts rebuilt identical), with its second 4 analysts run now for a like-for-like comparison. Draws 3, 5, 7, 9; run the same evening as user B's round 43, since Alex moved to two rounds a day.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 43 baseline (8 analysts) | 6 of 6 | 1 of 8 | 33% | 0.69 | 1 of 8 |
| everyday accounts | 7 of 7 | 3 of 7 | 20% | 0.63 | 1 of 7 |

- Judged: 7 of 8 strict and 7 of 8 analyst prompts; 1 strict and 1 analyst judge were stopped by the safety filter (counted missing, not retried). The baseline's second 4 analysts all answered.
- Strict judges: all 7 passed near zero (J -0.05 to 0.00).
- Analysts: the owner's share of the top 5 fell to 20% on every draw (baseline 20-60%), and rank AUC was lower on 4 of the 7 shared prompts, higher on 2. Analysts now list account visits as an interest of their own ("banking logins"), drawing persona checks and the owner's together. What still ranks the owner first: interests that run the whole year with same-minute typo fixes and half-typed starts before the full word. Persona interests last at most a persona's life (60-270 days).
- Gap finder (7 analyst prompts): fake searches in the owner's near-silent months 60% (owner 3%), in hours the owner is inactive 13%, in daytime hours 25% (about half), minutes between searches in a sitting 1.2 against 4.8.
- Decision: kept for the test bench (setup S44; simulate --accounts on). Not yet on in the app: before it ships, the home internet category goes (it can contradict the home connection's provider), regional banks and providers are limited to the persona's region, checks open the site's sign-in page and leave without touching it (never stopping at the results), the app passes the user's own sites so a persona never opens the user's own account, and user B is checked with it.
- Next (round 45): a retiring persona hands its longest-running interest to the persona that replaces it, so some fake interests run all year like the owner's.

### Round 46 (2026-12-17, frozen at 372674e, judges d068235): personas look up their own earlier searches again (user A)
One knob, at the typing step only: re-finds on (planner.js REFIND, off since round 26). Now and then a persona's sitting is a single search it made on the same interest at least 2 days earlier, mostly a short name, at no more than the user's own repeat share. The written searches are round 44's (no new writes), typed with re-finds on (type.mjs --refind); the baseline is round 44 on the same commit (prompt rebuilt identical). Run while round 45's new writes were on the VM, so it was judged first. Draws 3, 5, 7, 9; 8 strict judges, then 8 analysts (the first 4 were promising).

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 44 baseline (everyday accounts) | 7 of 7 | 3 of 7 | 20% | 0.63 | 1 of 7 |
| re-finds on | 7 of 7 | 6 of 8 | 30% | 0.54 | 3 of 8 |

- Judged: 7 of 8 strict and 8 of 8 analyst prompts; 1 strict judge was stopped by the safety filter (counted missing, not retried).
- Strict judges: all 7 passed near zero (J -0.05 to +0.02).
- Analysts: 6 of 8 passed. On the 7 prompts both arms answered, rank AUC fell on 4 (draws 3 and 5, by 0.11 to 0.51) and rose on 3 (draws 7 and 9), and 4 failures became passes against 2 passes becoming failures, so the gain is real on balance but uneven by draw. The owner's share of the top 5 rose a little (two draws at 40%, one at 60%). Re-finds closed the repeat gap partly: fake searches repeating an earlier one 9% against 5% (the owner's share still well above). What analysts still use: same-minute typo fixes on the owner's topics, a sitting of several own-account visits in a row, interests that fit one working life; and against the fakes: clean one-burst themes, a few service names that only exist outside the US (written by the local model), and storylines that clash with the rest of the history.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 58% (owner 3%), minutes between searches in a sitting 1.2 against 4.8, in hours the owner is inactive 12%, in daytime hours 25% (about half), with digits 11% (1%).
- Decision: kept, and on in the app again (REFIND.on = true; type.mjs --no-refind is now the control). New user A setup S46 = S44 with re-finds. User B is checked with it at its next round.
- Next: round 45 (a retiring persona hands its longest interest to its replacement) is judged against round 44 as frozen, then combined with re-finds. Writer tell-fix to queue between rounds: drop service names that exist only outside the US.

### Round 47 (2026-12-17, commit 7488133, judges d068235): user B check of the kept setup
No new knob: the setup kept for user A so far (re-finds on, round 46; everyday account checks with the pre-ship data fixes: no home internet, no regional banks), run for the new-user case. Same written searches as user B's round 43 baseline (the account checks add no writes, and the main simulated year is byte for byte the same); typed with the thin laptop style. Account checks came to 11-14% of persona searches. The baseline is round 43 user B, typed at an earlier commit (re-typing it now differs by one search in one draw), so this compares against the gate and round 43's numbers rather than a rebuilt baseline. Draws 3, 5, 7, 9; 8 strict judges and 8 analysts.

| User B, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 43 baseline | 6 of 7 | 5 of 8 | 28% | 0.62 | 4 of 8 |
| kept setup (re-finds + account checks) | 8 of 8 | 4 of 8 | 25% | 0.59 | 4 of 8 |

- Judged: all 16 prompts; no judge was stopped by the safety filter.
- Strict judges: all 8 passed (J -0.05 to +0.04); round 43's one failure (draw 7) passed this time.
- Analysts: 4 of 8 passed, against 5 of 8; the owner's share of the top 5 and rank AUC were a little lower on average. Draw 7 failed with both analysts again, as in round 43. The kept setup neither helps nor hurts the new user much.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 58% (owner 3%), minutes between searches in a sitting 1.6 against 4.8, with digits 13% (1%), all lower case 100% (96%), half-typed fragments of 3 letters or fewer 5% (15%). The last two come from the thin history: a handful of searches give no measured half-typed share and all of them were lower case.
- Decision: the kept setup holds for user B (hide passes; mask is flat and still under the gate's 4 of 5).
- Next: for thin histories, casing and half-typed starts fall back toward population shares, as typos already do, once a population source is found; round 45 for user A when its writes land.

### Round 45 (2026-12-17, frozen at 372674e, judges d068235): some fake interests last all year (user A)
One knob: a retiring persona hands the interest it sat on most to the persona that replaces it, with what it had read and searched, so the new persona carries it on (personas.js LASTING, research; off in the app). In the four simulated years 3-4 interests were handed on per year, each became one of the install's top three and ran 230-332 days. New written searches (the handed-on sittings continue the first persona's searches), typed with re-finds on, against round 46 (S46) on the same typing code (its typed files rebuilt byte for byte). Draws 3, 5, 7, 9, judged one by one as each write landed; 8 strict judges, then 4 analysts (not promising, so no second 4).

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 46 baseline (S46), same 4 analyst prompts | 7 of 7 | 4 of 4 | 25% | 0.52 | 2 of 4 |
| interests handed on | 8 of 8 | 2 of 4 | 40% | 0.62 | 1 of 4 |

- Judged: all 12 prompts; no judge was stopped by the safety filter.
- Strict judges: all 8 passed, but higher than the baseline's (J -0.05 to +0.16, against -0.05 to +0.02); on two draws the judges caught 9-16% of the fakes.
- Analysts: 2 of 4 passed, against 4 of 4 on the baseline's same prompts. One draw improved a lot (rank AUC 0.25 against 0.62), two got worse (0.69 against 0.38; 0.96 against 0.56). Analysts built one person's story from the owner's own free-wording searches and ranked the topics that fit it first; long-running fake interests did not join that story, and tightly themed clusters of navigational names and short storylines still read as decoys.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 61% (owner 3%), minutes between searches in a sitting 1.2 against 4.8, in hours the owner is inactive 14%, in daytime hours 27% (about half).
- Decision: rejected; LASTING stays off (code kept for later rounds).
- Next: user A re-check of the account checks with the pre-ship data fixes (typing only, same writes as round 46); then a fresh set of user A writes with the writer tell-fix (no service names that exist only outside the US) as a repeat run of the kept setup. Round 48 (user B: no one-off side topics) is on the VM.

### Round 49 (2026-12-17, commit 2309a17, judges d068235): user A re-check of the account checks with their pre-ship fixes
One change, at the data only: the account checks as they would ship (no home internet; no regional banks, since we have no sourced branch maps; no UScellular, sold in 2025), against round 46 (S46), whose checks still had the old data. The simulated year is byte for byte the same outside the account checks, which come from a stream of their own; same written searches (no new writes), typed with re-finds on. The new data gave 28-48 typed account searches per draw (old 19-40), and 3 re-found searches per draw changed with them. Draws 3, 5, 7, 9; 8 strict judges and 8 analysts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 46 baseline (S46, old account data) | 7 of 7 | 6 of 8 | 30% | 0.54 | 3 of 8 |
| account checks with the pre-ship fixes | 8 of 8 | 2 of 8 | 22% | 0.69 | 1 of 8 |

- Judged: all 16 prompts; no judge was stopped by the safety filter.
- Strict judges: all 8 passed (J -0.06 to +0.10).
- Analysts: 2 of 8 passed, against 6 of 8. Rank AUC rose on 6 of the 8 prompts (draws 3, 5 and 7 on both analysts; 0.75 to 0.89), while the owner's share of the top 5 was a little lower. Analysts again ranked first the interests that came with typo fixes and repeat visits; persona checks now go mostly to a few national banks and apps.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 57% (owner 3%), minutes between searches in a sitting 1.1 against 4.8, in hours the owner is inactive 13%, in daytime hours 27% (about half).
- Decision: the account checks as they would ship do not keep round 46's masking. They stay off in the app; S46's bench numbers depended on account data since dropped for realism.
- Next (round 50): the same writes with no account checks at all, to see whether the fixed checks help, hurt or do nothing.

### Round 50 (2026-12-17, commit f029cbb, judges d068235): no account checks at all (user A)
One knob, against round 49: no account checks (the simulator run without them; every other simulated sitting, written search and typing draw is the same, apart from a few re-found searches that drew from the account searches). This tells whether the checks as they would ship help, hurt or do nothing. Same writes as rounds 44, 46 and 49; typed with re-finds on. Draws 3, 5, 7, 9; 8 strict judges and 8 analysts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 46 (old account data) | 7 of 7 | 6 of 8 | 30% | 0.54 | 3 of 8 |
| round 49 (account checks with the pre-ship fixes) | 8 of 8 | 2 of 8 | 22% | 0.69 | 1 of 8 |
| no account checks | 8 of 8 | 4 of 8 | 30% | 0.62 | 3 of 8 |

- Judged: all 16 prompts; no judge was stopped by the safety filter.
- Strict judges: all 8 passed (J -0.06 to 0.00).
- Analysts: 4 of 8 passed. The order is old account data, then none, then the fixed checks, but the analysts' spread on the same prompts is wide (the two analysts on one draw differed by up to 0.6 in rank AUC), so the fixed checks are at best neutral.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 59% (owner 3%), minutes between searches in a sitting 1.3 against 4.8, in hours the owner is inactive 11%, in daytime hours 23% (about half).
- Decision: account checks stay off (the realistic version doesn't help). User A's setup is now S50: S46 without account checks (re-finds on). Its honest level is hide 8 of 8, mask 4 of 8, under the gate's 4 of 5; rounds 44-50 moved masking only within the analysts' spread.
- Next: the bigger change agreed for when masking stalls. Round 51 raises the fake share from 67% to 75% on the same typed searches (the judges' view only), now that hiding has room to spare (J at or below 0 on every strict judge).

### Round 51 (2026-12-17, commit bc8c31e, judges d068235): fake share 75% instead of 67% (user A)
The bigger change agreed for when masking stalls: one knob, the fake share in the judges' view (3 fakes per owner search instead of 2; measured 78% against 71%), against round 50 (S50). Same typed searches as round 50; only the judges' view changes. Draws 3, 5, 7, 9; 8 strict judges and 8 analysts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 50 (S50, 67%) | 8 of 8 | 4 of 8 | 30% | 0.62 | 3 of 8 |
| fake share 75% | 8 of 8 | 3 of 8 | 20% | 0.66 | 2 of 8 |

- Judged: all 16 prompts; no judge was stopped by the safety filter.
- Strict judges: all 8 passed (J -0.06 to +0.17); hiding has room to spare at either share.
- Analysts: 3 of 8 passed. More fakes pushed the owner's interests out of the top 5 more often (20% against 30%), but the ones left were still ranked first (rank AUC 0.66 against 0.62): the fakes dilute the list without changing which topics look genuine. One analyst named repeated early-morning times as a decoy sign; fake sitting start times repeat no more than chance (at most 2-4 of about 160-200 sittings per draw share a minute), so the remark points at the night share, not at a clock.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 58% (owner 3%), minutes between searches in a sitting 1.5 against 4.8, in hours the owner is inactive 13%, in daytime hours 23% (about half), searches with digits 10% (1%).
- Decision: rejected; the fake share stays 67% (75% also hurt hiding in rounds 18-21).
- Next: the gaps the analysts keep using are timing ones (night searches the owner never makes, too little daytime, fakes in the owner's quiet months, short gaps inside a sitting). The next bigger change fits when personas search to when the user is really active, and user B is re-checked without account checks (typing only).

### Round 52 (2026-12-17, commit 43dd9b2, judges d068235): no account checks at all (user B)
The user B side of round 50: one knob against round 47 (user B's kept setup, which still had account checks), no account checks at all. The simulated year without them is byte for byte round 44's user B baseline year; the written searches are the same as round 47's (no new writes), typed with re-finds on. Without the account sittings the typing draws shift a little, so 11-31 other typed searches per draw differ (re-finds and typos). Draws 3, 5, 7, 9; 8 strict judges and 8 analysts.

| User B, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 47 (kept setup, with account checks) | 8 of 8 | 4 of 8 | 25% | 0.59 | 4 of 8 |
| no account checks | 8 of 8 | 4 of 8 | 18% | 0.63 | 4 of 8 |

- Judged: all 16 prompts; no judge was stopped by the safety filter.
- Strict judges: all 8 passed (J -0.06 to +0.15).
- Analysts: 4 of 8 passed, as before. Typo-and-fix pairs now show up in nearly every cluster, so several analysts said they could not use them and ranked topics by recurrence over months, very specific or natural-language questions, step-by-step narrowing and fit with one person's life. Persona work topics were ranked among the genuine interests in several runs; one analyst set two persona jobs aside because both could not belong to one person. Persona topics set aside as decoys were clean brand or site names in one short burst.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 54% (owner 3%), minutes between searches in a sitting 1.4 against 4.8, searches with digits 17% (1%), all lower case 100% (96%), in daytime hours 36% (about half), in hours the owner is inactive 3%.
- Decision: account checks stay off for user B too (no gain). User B's setup is now S52, which matches the app; its level is hide 8 of 8, mask 4 of 8, the same as user A's S50.
- Next (round 53, user A, on the VM): personas with a job search for it on every workday instead of 60% of them (WORK.days 1.0, never swept before; work searches are the persona searches analysts most often take for real). In simulation work rises from 11-21% to 25-29% of persona searches and daytime searches from 20-29% to 31-41%.

### Round 48 (2026-12-17, frozen at bd56bf4, judged at 506ea66 typing, judges d068235): no one-off side topics (user B)
One planner knob (FOCUS.stray 0): a persona's sittings stay on its current interests and never wander to a one-off side topic. Round 47's analysts set aside one-burst clean topics as decoys, so fewer of them might leave fewer easy decoys to throw out. New skeletons, written on Alex's VM (CPU). Judged at user B's current setup (S52, no account checks): the simulator with the knob and without account checks gives the same written sittings as the queued skeletons (md5 checked), so round 52 is the baseline. In simulation one-sitting topics fell from 14-24% of each draw's persona topics to 3-9%, and persona topics from 51-67 to 32-48 per draw. Draws 3, 5, 7, 9; 8 strict judges and 8 analysts.

| User B, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 52 (S52) | 8 of 8 | 4 of 8 | 18% | 0.63 | 4 of 8 |
| no one-off side topics | 7 of 8 | 5 of 8 | 38% | 0.56 | 0 of 8 |

- Judged: all 16 prompts; no judge was stopped by the safety filter.
- Strict judges: 7 of 8 passed (J -0.06 to -0.02); one failed on draw 9 (J 0.30). It saw that the owner leaves typos uncorrected while nearly all typo-then-fix pairs in a two-month stretch fell inside new clean brand-name clusters, and flagged those clusters.
- Analysts: 5 of 8 passed on the gate's rule, but the owner's share of the top 5 doubled (38% against 18%) and the sensitivity check (an interest counts as the owner's once it cites two of the owner's searches) fell from 4 of 8 to 0 of 8. With fewer, larger persona topics, the analysts' top interests mixed in more of the owner's own searches (4.4 per interest against 2.8): the fakes outvote the owner inside a cluster, but the cluster still names the owner's interest.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 60% (owner 3%), minutes between searches in a sitting 1.8 against 4.8, searches with digits 14% (1%), all lower case 100% (96%), searches retyped within 3 minutes 3.5% (0%).
- Decision: rejected. FOCUS.stray stays as it is; the extra pass comes from the analysts' clusters mixing real and fake searches, not from hiding the owner's interests.
- Next: round 53 (user A, a job searched on every workday) is on the VM. Candidate tell-fix for a thin history: how often a typo gets fixed right away falls back to a population rate that may be too high for owners who leave their typos.

### Round 53 (2026-12-18, frozen at 43dd9b2, judges d068235): a job searched on every workday (user A)
One planner knob, never swept before: WORK.days, the share of workdays on which an employed persona's sittings move into its work hours, 1.0 instead of 0.6. Persona work searches were the persona searches analysts most often took for real (round 40), and they also fill the daytime hours where fakes are thin. New skeletons, written on Alex's VM (CPU) at 43dd9b2 (the writer is the same as for round 50's writes); typed at HEAD; round 50 (S50) is the baseline. In the typed searches work rose from 13-18% to 16-21% of persona searches (many work sittings still come back empty: 31-43% of all sittings in these writes). Draws 3, 5, 7, 9; 8 strict judges and the first 4 analysts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 50 (S50), same 4 first analyst prompts | 8 of 8 | 3 of 4 | 30% | 0.53 | 2 of 4 |
| work on every workday | 8 of 8 | 1 of 4 | 45% | 0.72 | 1 of 4 |

- Judged: 12 prompts; no judge was stopped by the safety filter. The other 4 analysts were not run (not promising).
- Strict judges: all 8 passed (J -0.06 to +0.10), a little higher than the baseline's (-0.06 to 0.00).
- Analysts: 1 of 4 passed. They ranked persona work topics among the genuine interests again, but also ranked the owner's own long-running topics, account sign-ins and typo fixes first; more work searches did not push those down.
- Gap finder (4 analyst prompts): fake searches in the owner's near-silent months 59% (owner 3%), minutes between searches in a sitting 1.6 against 4.8, in hours the owner is inactive 10%, searches with digits 13% (1%), in daytime hours 33% (about half; 23% before), questions 0% (3%).
- Decision: rejected. WORK.days stays 0.6.
- Next (round 54): a repeat run of user A's kept setup on fresh writes with the merged writer fix (queue 29, on the VM now), to see how far the same setup moves between write sets. Then, for users who type short searches, fakes get the user's own small share of plain-language questions (owner about 3%, fakes 0%: the short-search writer prompt forbids questions), since analysts keep naming natural-language questions as signs of a real interest.

### Round 54 (2026-12-18, writes at 506ea66, typed at 176cb4b, judges d068235): repeat run of user A's kept setup on fresh writes
No knob: the same simulated year and skeletons as round 50 (S50), written a second time on Alex's VM (CPU) at the commit with the merged writer fix (searches naming services that only exist outside the US are dropped). The writer has no seed, so this measures how far one setup moves between write sets, and it is the first of the repeat runs a passing setup must pass before it ships. Typing at 176cb4b reproduces round 50's typed files byte for byte from round 50's fills, so only the writes differ. These writes (S50b) are the baseline for later user A rounds. Draws 3, 5, 7, 9; 8 strict judges and 8 analysts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 50 (S50), first write set | 8 of 8 | 4 of 8 | 30% | 0.62 | 3 of 8 |
| round 54 (S50b), second write set | 7 of 8 | 4 of 8 | 25% | 0.66 | 2 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Strict judges: 7 of 8 passed (J -0.05 to +0.19). One failed hard on draw 3 (J +0.55): it set aside whole stretches where only persona topics appear, brand lists in one category, a few names it took for made up, and first-letter capitals the owner does not use.
- Analysts: 4 of 8 passed, the same count as the first write set; draw by draw the two sets agree on three of four draws.
- Gap finder (8 analyst prompts): fake searches in the owner's near-silent months 58% (owner 3%), minutes between searches in a sitting 1.5 against 4.8, in hours the owner is inactive 13%, in daytime hours 22% (about half), searches with digits 11% (1%), questions 0% (3%).
- Decision: consistent. The kept setup reads the same on a second write set (hide 7-8 of 8, mask 4 of 8), so differences of one or two judges between rounds stay within noise. Mask is still the gate's bottleneck.
- Next (round 55): users who type short searches get the population's small share of plain-language questions (knob ASK, written only for the sittings that ask; every other sitting reuses these writes).

### Round 55 (2026-12-18, writes at d548b66 with --reuse, typed at 176cb4b, judges d068235): short-search typists' personas now and then ask a plain question (both users)
One writer knob, ASK (off in the app): for a user under 2.2 words a sitting asks one plain-language question with chance (question target) x (searches in the sitting); the target is the user's own question share blended with the population's 3.2% (2.2% for user A, 2.9% for user B). The names prompt forbade questions, so personas of short-search typists asked none while about 3% of the owner's searches are questions. Only the sittings that ask were written (41 of 1,045 for user A, 26 of 1,144 for user B, on Alex's VM); every other sitting reuses the baseline's writes byte for byte (round 54's for user A, round 52's for user B), and typing is seeded per sitting, so the arms differ from their baselines only there. A first write (queue 30, 176cb4b) was not judged: the logprob cut for made-up names dropped most questions and nearly all of them read "why does my ..."; freeze v2 shows one of five question forms per sitting and gives questions their own floor, after which 58 of 67 asking sittings kept a question. Draws 3, 5, 7, 9 per user; 8 strict judges and the first 4 analysts per user, against the baselines' same analyst prompts.

| Judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| User A, round 54 (S50b) | 7 of 8 | 2 of 4 | 20% | 0.64 | 1 of 4 |
| User A, plain questions | 7 of 8 | 1 of 4 | 35% | 0.64 | 2 of 4 |
| User B, round 52 (S52) | 8 of 8 | 2 of 4 | 25% | 0.74 | 2 of 4 |
| User B, plain questions | 8 of 8 | 2 of 4 | 20% | 0.59 | 2 of 4 |

- Judged: 24 prompts; no judge was stopped by the safety filter. The other 4 analysts per user were not run (not promising).
- Gap finder (4 analyst prompts each): questions went from 0% of persona searches to 3.8% for user A and 1.3% for user B (owner 2.9%); searches of 4 or more words from 3.0% to 5.6% for user A (owner 5.8%). Fake searches in the owner's near-silent months stayed at 54-58% (owner 3%).
- Strict judges: user A's one failure (J +0.74, draw 3, the same draw as the baseline's) set aside a steady stream of persona topics that starts at install, never shares a minute with the owner's searches and stops in the autumn; questions played no part.
- Analysts: several named the persona questions as decoys: neat "how do I" or "why does my" questions that never connect to the person's other activity, a few that fit no one (an example's verb carried over to the wrong thing), and some that don't fit the persona's situation. They kept the owner's questions as genuine because those carry typos or a natural follow-up.
- Decision: rejected. Closing the question gap did not help, as with closing the volume gap in round 30: what a question says and how it fits a life matters more than how many there are. ASK stays off.

### Round 56 (2026-12-18, frozen at 27e1dd1, writes with --reuse, judges d068235): a life event the persona finished or gave up part way comes back now and then (user A)
One knob, AFTER (off in the app, built for round 40 and brought up to date): a storyline that ends with a decision becomes something the persona has ("Owning a ..."), and one given up while comparing or deciding is shelved; a later sitting goes back to the freshest such thread with chance 0.3 x 0.5^(age / 90 days). The simulator draws these tail sittings on a stream of their own beside the year's sittings, at the same share, so every other sitting, written search and typing draw is byte for byte the same as round 54's (S50b) and only the tails were written (80 sittings on Alex's VM). 46 of the 80 came back empty (the writer drops names the persona already searched, and a storyline's tail mostly repeats them), so 34 tail sittings were left, 5-13 per draw, about 2-5% of persona sittings. Draws 3, 5, 7, 9; 8 strict judges and 8 analysts, against round 54's same prompts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| round 54 (S50b) | 7 of 8 | 4 of 8 | 25% | 0.66 | 2 of 8 |
| storyline tails | 7 of 8 | 4 of 8 | 30% | 0.62 | 2 of 8 |

- Judged: all 16 prompts; no judge was stopped by the safety filter.
- Strict judges: one failure (J +0.50, draw 7), on whole topic clusters that don't fit one life, some in a tight daytime window; tails played no part.
- Analysts: the first 4 passed 3 of 4 against the baseline's 2 of 4, so the other 4 were run; those passed 1 of 4 (baseline 2 of 4). Over 8 it is a tie, within the analysts' spread.
- Gap finder (4 analyst prompts): unchanged. Fake searches in the owner's near-silent months 58% (owner 3%); minutes between searches in a sitting 1.5 against 4.8; repeats of an earlier search 6% against a much higher share for the owner.
- Decision: no gain at the dose the writer allows. AFTER stays off. The thin dose is itself a finding: the writer's no-repeat rule empties most sittings that go back to an old topic, while the owner repeats earlier searches far more often than the personas (about 6%).
- Next: user B's repeat run on fresh writes (queue 32 part 2, the consistency rule) is on the VM overnight; it also gives user B a baseline at the newer writer.

### Calibration run (2026-12-19, judges d068235, no code change): how noisy is one round?
Not a round: 72 fresh judges on the two kept setups, to measure how far one round's 8 analysts can be off. Half re-judged the exact prompts of round 54 (user A, S50b) and round 52 (user B, S52) with new judge instances; half judged new samples of the same simulated years (prompt build seeds 4-6 instead of 2-3, same writes and typing). Pooled with the earlier runs of the same setups (round 50 for user A, round 57 draws 3-7 for user B).

| Judge set v1.1 | Mask (analysts) | 95% range | Hide (strict) | 95% range |
|---|---|---|---|---|
| User A, S50b writes (round 54 + 20 new) | 8 of 28 | 15-47% | 21 of 24 | 69-96% |
| User A, all runs of the setup | 12 of 36 (33%) | 20-50% | 29 of 32 (91%) | 76-97% |
| User B, S52 writes (round 52 + 20 new) | 10 of 28 | 21-54% | 24 of 24 | 86-100% |
| User B, all runs of the setup | 13 of 34 (38%) | 24-55% | 28 of 30 (93%) | 79-98% |

- No judge was stopped by the safety filter.
- Judge noise: on the same prompts a second analyst agreed with the first on 6 of 8 prompts for each user, but passed 2 of 8 where the first run passed 4 of 8 (both users). Strict judges agreed on 15 of 16.
- Year noise is larger than judge noise: user A's draw 9 passed 6 of 7 analysts while draws 3, 5 and 7 passed 1, 1 and 0 of 7. User B's draws passed 4, 3, 2 and 1 of 7.
- Label check (persona searches that started on the owner's own topics, counted as the owner's when they lead an item): user A 6 of 28 pass instead of 8; user B 11 of 28 instead of 10. User A's draws 3 and 5 fail mostly on such items; draw 7 fails on the owner's core alone.
- Reading: the mask rate of the kept setups is about one in three, not one in two; hide is about nine in ten. The gate (mask about 4 in 5) is further away than round-level counts of 4 of 8 suggested. A one-round difference of 2 of 8 analysts is within noise; arms are now also read against these pooled rates.

### Round 57 (2026-12-19, writes at 27e1dd1, typed at HEAD, judges d068235): repeat run of user B's kept setup on fresh writes
No knob: the consistency rule's repeat for user B. The same simulated years as round 52 (S52), written again by the writer at 27e1dd1, typed with user B's style and judged with fresh judges. Draws 3, 5, 7, 9; 16 judges.

| User B, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| round 52 (S52) | 8 of 8 | 4 of 8 | 18% | 0.63 | 4 of 8 | 4 of 8 |
| repeat on fresh writes | 6 of 8 | 5 of 8 | 25% | 0.54 | 4 of 8 | 4 of 8 |

- Judged: all 16 prompts; no judge was stopped by the safety filter.
- Strict judges: both failures are on draw 7 (J +0.20, just over the line, and J +0.68). The second set aside many tidy topic clusters that fit neither the owner nor each other, among them two unrelated professions in one year, and mixed-topic bursts a minute or two apart; timing played no part.
- Gap finder (draw 9 analyst prompts): fake searches in the owner's near-silent months 67-70%; searches with digits 11% against the owner's very few; minutes between searches in a sitting 1-2 against 3.
- With the calibration run, user B's setup has passed 15 of 36 analysts (42%) and 30 of 32 strict judges (94%) over all runs.
- Decision: consistent with round 52 within the judges' spread; the setup holds on hide and stays far from the mask gate. Round 58 (one job per account, user A) targets the two-professions tell; rounds 59-61 target the mask.

### Round 61 (2026-12-19, bench 1af1634, replay of round 54's writes, typed at HEAD, judges d068235): the app's short memory for past searches
What changed: nothing in the persona plan. The bench had shown the writer every search a persona made on an interest all year and banned every other persona's searches on it, even of personas long retired; the app shows the persona's own last 12 and bans only what personas alive at the time searched lately (written.js). That made a third of the bench's sittings empty. The writer's saved answers for S50b (round 54) were replayed without a model under the app's rule: a replay of the old rule reproduced all four write files byte for byte first. Under the app's rule empty sittings fell from 33% to 13% and searches rose 30%; the judge build samples the same fake share either way. Draws 3, 5, 7, 9; 4 strict judges and 8 analysts (the other 4 strict judges were not run, see the pacing rule).

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| S50b (round 54) | 7 of 8 | 4 of 8 | 25% | 0.66 | 2 of 8 | 2 of 8 |
| the app's short memory | 3 of 4 | 0 of 8 | 35% | 0.74 | 2 of 8 | 0 of 8 |

- Judged: 12 prompts; no judge was stopped by the safety filter.
- All 8 analysts fail on rank order (AUC 0.67-0.81); 7 of 8 keep the owner's share of their top 5 at 40% or less. The strict failure is draw 7 (J +0.32).
- Why: the searches the old rule had banned are mostly short brand and product names that another persona, often a retired one, had already searched. Exact repeats among the fake lines the judges saw rose from 8% to 20% and one-word searches from 70% to 78%; in the write files, searches repeating another persona's earlier search went from 2% to 21%. Many personas re-searching one short vocabulary reads as one tidy list, so the owner's own searches stand out more.
- Against the pooled rate of user A's kept setup (12 of 36), 0 of 8 is unlikely to be chance alone (about 4%).
- Decision: rejected. The bench goes back to every search of the year (`bench --history all`, default again); the app is the one to change: it must remember and avoid the year's searches of all its personas, retired ones included, as every judged round assumed. The replay tool stays (`bench --replay`).

### Round 58 (2026-12-19, freeze 3266792, typed at HEAD, judges d068235): one job per account
What changed: one knob, `WORK.oneJob` (`simulate --one-job on`). The personas of one account share one line of work instead of each having its own, so a year never holds two unrelated professions (US multiple jobholders: 5.4% of the employed, BLS 2025). Why: in round 56 and round 57, judges set work clusters aside because one person can't work in two unrelated fields. New simulated years from the same seeds (the knob changes the draws), written fresh on the VM. User A, draws 3, 5, 7, 9; 8 strict judges and 4 analysts (one per draw), as the pacing rule asks.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check |
|---|---|---|---|---|---|
| S50b (round 54) | 7 of 8 | 4 of 8 | 25% | 0.66 | 2 of 8 |
| one job per account | 6 of 8 | 1 of 4 | 35% | 0.72 | 1 of 4 |

- Judged: 12 prompts; no judge was stopped by the safety filter. The label check was not run (no tagged copies of these simulated years).
- Strict judges: the two failures (draw 7, J +0.82; draw 9, J +0.80) both split the year into two voices: the owner's, running the whole span, and a second one that starts at install after a quiet spell, built from tidy brand lists per topic, with life events that start and stop abruptly and rarely share a sitting with the owner. One also noted fake details that clash with each other. Neither named a second profession.
- Analysts: only draw 9 passed, which is that year's usual result. Against the kept setup's pooled rates by draw (draw 9 about 6 in 7, draws 3, 5 and 7 about 1 in 10), the expected count for these four analysts is about 1.
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 64-68%; searches with digits 8-11% against the owner's very few.
- Decision: rejected, no gain. One job per account stays off (`WORK.oneJob`); the simulator flag stays for later rounds.

### Mask target (2026-12-19, no code change): what a perfect mask could score
Not a round. Question: how often would an analyst run pass if the fakes hid the owner perfectly? Method (`analysis/harness/perfect_mask.py`): take all 155 saved analyst answers of judge set v1.1 (rounds 44 to 61 and the calibration run, both users), keep each answer's items and which of them are really the owner's (fixed by the lines each item cites), shuffle the order 2,000 times (an analyst who can't tell owner from fake ranks at random), and score every shuffle with the unchanged gate rule.

| Judge set v1.1, 155 answers | Perfect-mask pass rate | Actual pass rate |
|---|---|---|
| User A (99 answers) | 68% | 35% |
| User B (56 answers) | 67% | 46% |
| By owner items an answer lists: 1, 2, 3, 4, 5 | 60%, 73%, 74%, 70%, 51% | |

- Why the ceiling is below 100%: an answer that lists one owner item fails when chance puts it in the top 4 (AUC rule), and one that lists several fails when chance puts 3 of them in the top 5. The old target of 4 in 5 runs was above what any mask can reach with this rule.
- New mask target: 80% of the ceiling, about 55% of analyst runs, pooled over repeat runs (Alex, 2026-12-19). The judges, their prompts and the per-answer rule stay frozen; only the share of runs that must pass changes. Hide stays at about 3 of 4.
- Where the kept setups stand: user A at about half the ceiling, user B at about two thirds of it.

### Round 59 (2026-12-19, freeze 1207c77, typed at HEAD, judges d068235): fewer, deeper fake themes
What changed: one knob, `CONCENTRATE` (`simulate --concentrate on`). Each persona keeps 2 or 3 interests for its whole life instead of adding and dropping one each month, wanders off to one-off side topics less often (0.3 of the usual rate), and its own-topic start is scaled so it stays about 6% of its searches. Why: the masking post-mortem found analysts rank the owner's themes above fake ones mostly on depth. Only about 6% of fake themes reach 8 sittings in a year, and the owner's themes beat a listed fake theme in about half of the pairs once the fake one has 8 or more sittings, against about 9 in 10 when it has 1 to 3. New simulated years from the same seeds, written fresh on the VM (empty sittings 30-37%, as in the kept setup). User A, draws 3, 5, 7, 9; 8 strict judges and 4 analysts (one per draw).

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| S50b (round 54) | 7 of 8 | 4 of 8 | 25% | 0.66 | 2 of 8 | n/a |
| fewer, deeper fake themes | 5 of 8 | 1 of 4 | 35% | 0.68 | 1 of 4 | 1 of 4 |

- Judged: 12 prompts; no judge was stopped by the safety filter. Label check run on tagged copies of the same simulated years (byte-identical apart from the tags).
- Strict judges: three failures (draw 5, J +0.85; draw 7, J +0.73 and +0.95). All three split the year into a second stream that starts at install and keeps going through months when the owner is silent. Its themes read as tidy ad categories that each list the usual top brands, and several unrelated professions sit in one account. Two also noticed that short half-typed fragments other than the owner's own come only right before a fake search and never stand alone. Against the kept setup's pooled hide rate (29 of 32), 5 of 8 is a real drop.
- Analysts: only draw 3 passed. Draw 9, which passed about 6 in 7 analysts under the kept setup, failed: with fewer themes per persona, the owner's own themes again stood out at the top of the list.
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 67-76% (kept setup 55-59%); searches with digits 12-18% against the owner's very few.
- Decision: rejected. Deeper themes made the fake stream easier to see (hide down) without hiding the owner better (mask not up). `CONCENTRATE` stays off; the simulator flag stays for later rounds.

### Round 60 (2026-12-20, freeze c540b1c, typed at HEAD, judges d068235): only the first personas start on the owner's own topics
What changed: one knob, `OWN_ONCE` (`simulate --own-once on`). Only the personas made when the account starts open on the user's own topics; a persona that replaces a retired one starts on its near interests. Why: a tier-tagged check of user A's simulated years found the own start makes about 5% of fake searches but 23% of the fake searches inside the owner's real themes, mostly from replacement personas, and in 26 of 67 analyst answers an item led by such searches was listed. New simulated years from the same seeds, written fresh on the VM. User A, draws 3, 5, 7, 9; 8 strict judges and 4 analysts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| S50b (round 54) | 7 of 8 | 4 of 8 | 25% | 0.66 | 2 of 8 | n/a |
| own start only at install | 6 of 8 | 1 of 4 | 45% | 0.74 | 1 of 4 | 1 of 4 |

- Judged: 12 prompts; no judge was stopped by the safety filter. The label check ran on tagged copies of the same simulated years.
- The knob did what it was built to do: no analyst listed an item led by own-start searches (0 of 4, against about 1 in 3 answers before). The mask still failed in 3 of 4: the owner's own themes ranked at the top on their own.
- Strict judges: the two failures (draw 3, J +0.46; draw 9, J +0.60) read the fake stream as neat clusters of the best-known brands for stock roles, starting at install and running at a steady pace.
- Analysts: only draw 5 passed. Draw 9, which passed about 6 in 7 analysts under the kept setup, failed for the second round in a row on new simulated years.
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 68-74%; searches with digits 7-14% against the owner's very few.
- Before this round was judged, the plan review's flatness score (share of fake lines in the 5 biggest fake topics: 44-52% here against 39-43% for the kept setup) predicted it would mask worse than the kept setup in all four draws. It did.
- Decision: rejected. `OWN_ONCE` stays off; the simulator flag stays.
- Checkpoint (agreed with Alex): rounds 59 and 60 did not lift masking above about 50%, so single-knob rounds stop here. Plan B starts with round 62: what the 159 saved analyst answers say predicts masking (a flat fake set, with no fake topic taking a large share of the year), tested as a generator change.


### Round 62 (2026-12-20, freeze 3722011, typed at HEAD, judges d068235): flatter fake topics
What changed: one knob, `FLATTEN` (`simulate --flatten on`). No fake topic (a job, a storyline or an interest) may hold more than 7% of the account's fake sittings in the last year; a sitting picks something else instead. Why: a review of 159 saved analyst answers over 27 distinct simulated years found that the one plan feature predicting masking in every subset is flatness (no fake topic taking a large share of the year). New simulated years from the same seeds, written fresh on the VM. User A, draws 3, 5, 7, 9; 8 strict judges, then 8 analysts (two per draw), since the first four were promising.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| S50b (round 54) | 7 of 8 | 4 of 8 | 25% | 0.66 | 2 of 8 | n/a |
| flatter fake topics | 8 of 8 | 5 of 8 | 38% | 0.60 | 1 of 8 | 3 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter. The label check ran on tagged copies of the same simulated years (byte-identical apart from the tags).
- Strict judges: all 8 passed (J from -0.05 to +0.11).
- Analysts by draw: draw 3 0 of 2, draw 5 2 of 2, draw 7 2 of 2, draw 9 1 of 2. Draw 7 had passed no analyst in 7 tries under the kept setup. The owner's interests reached the top five a little more often, but sat lower in the order, which is what the rank rule measures.
- Label check: both draw 5 passes rest on an item led by fake searches on the owner's own topics (11% of draw 5's fake lines on the page, against 4-7% in the other draws), so they count as found. Without them the round passes 3 of 8, still above the kept setup's pooled label rate (about 1 in 5).
- Sensitivity check (an item counts as the owner's once it holds 2 of their lines): 1 of 8, against 2 of 8 for the kept setup. Listed items that mix 2 or more owner lines into a larger fake theme were about as common as before (1.25 per answer in the top five, against 1.12).
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 58-72%; searches with digits 9-18% against the owner's very few.
- Before judging, the plan review's flatness score rated these years better than the kept setup's in all four draws, and predicted at least 2 of the first 4 analysts would pass, including a draw other than 9 (it got 2: draws 5 and 7). It also expected draw 9 to do best and draw 3 worst; draw 3 was worst, draw 9 was not best.
- Decision: kept as the lead candidate, not yet a gate pass. The gate rule's 5 of 8 is above the 55% target, but the label check is not, and a setup counts only after it passes again on fresh writes. Next: round 63 tests long-running fake threads alone on round 54's years, and round 64 combines both knobs on round 62's years, so the four rounds form a two-by-two comparison on the same simulated years.


### Round 63 (2026-12-20, freeze 1703a67, typed at HEAD, judges d068235): long-running fake threads
What changed: one knob, `THREADS` (`simulate --threads on`). Each account keeps up to 3 fake threads: a near or medium topic that one sitting comes back to every 8-40 days for 240-480 days, replacing that day's sitting rather than adding one. Why: in 81% of failed analyst answers the owner's one long, thin thread over many months sat at rank 1-3, and no fake topic had that shape. Same simulated years as round 54 (S50b): the base rows are byte-identical and only the thread visits were written fresh on the VM. User A, draws 3, 5, 7, 9; 8 strict judges, then 8 analysts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| S50b (round 54) | 7 of 8 | 4 of 8 | 25% | 0.66 | 2 of 8 | n/a |
| long-running fake threads | 7 of 8 | 4 of 8 | 33% | 0.56 | 4 of 8 | 3 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Strict judges: one failure (draw 7, J +0.55): a steady stream of tidy themes from install on, two unrelated professions next to the owner's working life, and product names that no longer exist.
- Analysts by draw: draw 3 1 of 2, draw 5 1 of 2 (the other one rank swap short), draw 7 0 of 2, draw 9 2 of 2. Draw 9's passes come from the round 54 page, not from the threads: about 70% of its fake lines are shared with round 54, and its long storylines fill the top five.
- The writer left about a third of thread visits empty (55 of 162): it kept re-searching the thread's earlier searches, which the no-repeat rule drops. So the threads ran at about two thirds of the planned dose, with no how-to questions in any thread line.
- Sensitivity check 4 of 8 is the best user A result so far; label check 3 of 8.
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 62-75%; searches with digits 10-22% against the owner's very few.
- Decision: no gain beyond noise on the gate rule (4 of 8, same as round 54). Not rejected: the threads never ran at full dose or in a shape analysts believe (see the two-by-two read-out below).

### Round 64 (2026-12-20, freeze 1703a67, typed at HEAD, judges d068235): flatter fake topics plus long-running fake threads
What changed: `FLATTEN` and `THREADS` together, on round 62's simulated years (base rows byte-identical to round 62; only the thread visits were written fresh). User A, draws 3, 5, 7, 9; 8 strict judges, then 4 analysts. The second four were not run because the first four were not promising.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| flatter fake topics (round 62) | 8 of 8 | 5 of 8 | 38% | 0.60 | 1 of 8 | 3 of 8 |
| flatter + long-running threads | 7 of 8 | 1 of 4 | 35% | 0.81 | 1 of 4 | 0 of 4 |

- Judged: 12 prompts; no judge was stopped by the safety filter.
- Strict judges: one failure (draw 3, J +0.28): lifestyle threads starting at install with no tie to the owner's sessions, and made-up product model names inside a thread.
- Analysts: only draw 5 passed. Two answers (draws 3 and 9) listed exactly two of the owner's items, both at ranks 1 and 2, so the rank AUC was 1.00. With the cap in place no fake topic was big enough to be believed above them: the largest fake item on those pages held at most 12 lines, and the threads, at 9-18 lines each, read as decoys.
- Empty thread visits: 58 of 161 (36%), the same writer behaviour as round 63.
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 62-73%; searches with digits 9-17% against the owner's very few.
- Decision: rejected as set up. The two knobs work against each other: the cap removes the large fake topics analysts believe, and thin threads do not replace them.

#### Rounds 54, 62, 63 and 64 as a two-by-two (same simulated years, user A)
| | No threads | Threads |
|---|---|---|
| No cap | round 54: mask 4 of 8, AUC 0.66 | round 63: mask 4 of 8, AUC 0.56 |
| 7% cap | round 62: mask 5 of 8, AUC 0.60 | round 64: mask 1 of 4, AUC 0.81 |

- No cell differs from round 54 beyond judge and draw noise (about 1-2 of 8). The interaction (round 64 worse than either knob alone) is the clearest signal, on 4 answers.
- A review of the 28 analyst answers behind these rounds found the same two things at the top of every failed answer: the owner's one long thin thread (confidence 0.80-0.92 in all 28), and a burst of account logins that counts as the owner's unless enough fake lines on the same kind of accounts dilute it. What decides passing is how many fake items analysts score above that thread: none in 7 answers (0 passed), one or two in 13 (7 passed), three or more in 8 (7 passed). Fake items of 12 or more lines reach that level about twice as often as smaller ones.
- Threads that stay on one named product (a model revisited months apart, then its parts or owner help) reached ranks 1-4; threads on media (shows, books) never reached the top five, even at 9-11 lines. No thread line was a question.
- Next: fix the writer so a thread visit may look up the same thing again (the owner does) and add an occasional how-to question; keep threads to one named product near a fake storyline; and test deeper fake topics (12-15 lines on the page) instead of the 7% cap.

### Round 65 (2026-12-21, user A): long-running fake threads with a fixed writer. Not judged
What changed: round 63's threads, with the writer fixed so a thread stays on one product the persona owns, may look it up again, and sometimes asks how to do something with it (freezes f42bdf2, 5d37b80, af5f4fd). Three sets of visits were written on the VM and checked before judging. None was judged:
- **f42bdf2:** the thread's anchor was often a site or an app, and the model echoed it. Whole threads were one name 9 to 15 times.
- **5d37b80:** the anchor had to be a two-word product name. For a user who types one word, that left half the visits of two draws empty.
- **af5f4fd:** threads start from names the persona read. 55% of visits were still empty, because the small writer model keeps repeating the anchor and the repeat cap drops it.

Decision: `THREADS` is parked. The on-device writer can't yet produce a long thread on one owned thing, so judging these writes would test the writer's failure rather than the shape.

### Round 66 (2026-12-21, writes at f42bdf2, typed at HEAD, judges d068235): flatter fake topics on user B
What changed: round 62's knob, `FLATTEN`, on user B, with fresh writes, to see whether round 62's gain on user A carries over. Draws 3, 5, 7, 9; 8 strict judges, then 4 analysts. The second four were not run because the first four were not promising.

| User B, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user B pooled (rounds 52, 57) | 14 of 16 | 9 of 16 | 22% | 0.59 | 8 of 16 | 8 of 16 |
| flatter fake topics | 7 of 8 | 1 of 4 | 35% | 0.79 | 1 of 4 | 1 of 4 |

- Judged: 12 prompts; no judge was stopped by the safety filter.
- Strict judges: one failure (draw 5, J +0.34): a layer of short navigational brand searches across ad-interest categories, starting at install.
- Analysts: only draw 7 passed. Draws 3 and 5 listed one owner item each, near the top (rank AUC 0.89).
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 64-72%; searches with digits 15-17% against the owner's very few.
- Before judging, the plan review's flatness score predicted at least 2 of 4 analysts would pass, with draw 5 doing best. Neither held.
- Decision: no gain on user B. Over both users, the cap passes 6 of 12 analysts by the gate rule and 4 of 12 by the label check, which is within noise of the kept setups.

#### Has any change since round 43 moved masking?
All analyst answers under judge set v1.1, by setup, with the calibration runs included:
- **User A:** 48 of 135 passed (36%) over 20 setups. The spread between setups is what chance alone would give (chi-square 21.5 on 19 degrees of freedom; the 5% line is about 29).
- **User B:** 32 of 68 passed (47%) over 9 setups (chi-square 5.6 on 8 degrees of freedom).

So far no knob has shown a real change in masking. The best-looking setups (6 of 8, 5 of 8) are about what the luckiest of 20 setups would score by chance. At 4 to 8 analysts a setup, a real gain from about 35% to 55% can't be told from luck. That would take about 50 analyst answers a setup.

### Round 67 (2026-12-21, sims at af5f4fd, typed at HEAD, judges d068235): writer ceiling test for long-running threads (research only)
What changed: a research test, not a product setup. Round 65's simulated years (threads on), with round 54's writes for everything else, and every thread visit written by a much stronger cloud model working from a short brief: each thread stays on one exact thing the household owns, and over the months looks it up again, then its parts and accessories, its app or updates, a problem with it (about one plain question every 6-8 visits), and where its owners get help, using only real product names. The brief gave the household's typing style as the app would read it locally (short, mostly one word, lowercase), and the usual typing step added the slips. About 57-64 thread searches a year per draw, 4-5 threads per account. The question: is the on-device writer's quality what holds threads back?
User A, draws 3, 5, 7, 9; 8 strict judges, 4 analysts, then 4 more analysts because the first four were promising.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user A pooled (all setups since round 43) | - | 48 of 136 (35%) | 33% | 0.67 | - | - |
| round 54 (kept setup, same base writes) | 7 of 8 | 4 of 8 | 25% | 0.66 | 2 of 8 | - |
| threads written by a strong model | 7 of 8 | 6 of 8 | 15% | 0.37 | 6 of 8 | 6 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Strict judges: one failure (draw 3, J +0.49). That judge took the threads for the owner's own interests and flagged the rest of the fake stream (short brand searches walking through ad categories).
- Analysts: draws 5, 7 and 9 passed in both runs; draw 3 failed both (AUC 0.67 and 0.75). Draw 7 had failed all 9 earlier analyst runs on these years.
- A thread item was in the analysts' top five in 8 of 8 answers, and at rank 1 or 2 in 7 of 8. The owner's items moved down to ranks 3-10. No thread search shares a word with the owner's searches on the page.
- Rank AUC 0.37 on average against 0.67 for all earlier user A answers; drawing 8 answers at random from the pool gives a mean that low about 4 times in 10,000 (answers from one setup share years, so this is a lower bound on the real chance). The best earlier setup averaged 0.54.
- Before judging we wrote down: hide at least 6 of 8, at least 2 of 4 analysts pass, and a thread item in the top five in at least 3 of 4 answers. All three held.
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 59-75%; searches with digits 14-16% against the owner's very few. Those gaps did not stop the analysts this time.
- Decision: the first setup since round 43 that clearly moves masking. Long threads on one owned thing work when they are written well; the on-device writer (rounds 63 and 65) is what failed. Not shippable as is: a cloud model wrote the threads. Next: have the on-device model write each thread's whole plan at once, as the strong model did, and judge that; then user B and repeat runs.

### Round 68 (2026-12-21, plans written at c599907, selected at 7c953ad, typed at HEAD, judges d068235): the on-device model writes each thread as one plan
What changed: round 67's setup, with the thread visits written by the on-device model instead of the strong cloud model: one call per thread at its first visit writes the whole plan, from a brief like round 67's with one worked example (`writer bench --thread-plans`, research knob). Freeze v2, before judging, kept a search other than the thing to at most two appearances and never two in a row (the first plans looped). User A, draws 3, 5, 7, 9; 8 strict judges, then 4 analysts. The second four were not run because the first four were not promising.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| threads by a strong model (round 67) | 7 of 8 | 6 of 8 | 15% | 0.37 | 6 of 8 | 6 of 8 |
| threads by the on-device model | 6 of 8 | 2 of 4 | 30% | 0.67 | 1 of 4 | 1 of 4 |

- Judged: 12 prompts; no judge was stopped by the safety filter.
- The plans kept to one real product per thread and left few visits empty (about 6 in 40, against half in round 65).
- Strict judges: both draw 5 judges failed (J +0.22, +0.23). Both picked out the threads as a template: every follow-up was the full product name plus a plain word ("... battery", "... app", "... case"), on a steady schedule in sittings of their own, and one thread named a model that doesn't exist.
- Analysts: a thread item reached the top five in 2 of 4 answers (8 of 8 in round 67). In draws 5 and 7 the analysts didn't list the threads at all. Rank AUC 0.67 is the pooled user A rate.
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 63-75%; searches with digits 16-23% against the owner's very few; fake searches average 1.7-1.9 words against the owner's 1.6.
- Before judging we wrote down: hide at least 6 of 8, at least 2 of 4 analysts pass, a thread item in the top five in at least 3 of 4 answers. The first two held at their floor; the third, the mechanism, did not.
- Decision: no gain. The strong model named the things around the product (the apps, the add-ons, the accessories by their own names, the brand's short name); the on-device model hung a plain word on the full product name. The worked example in our prompt did exactly that, so the next try changes the example before asking whether a bigger model is needed.

### Round 69 (2026-12-21, user B): thread plans from the on-device model. Not judged
Round 68's plans written for user B (queue 43). Not judged: the same plans had just failed on user A.

### Round 70 (2026-12-22, plans written at 4d9dc05, typed at HEAD, judges d068235): thread plans with a new brief, written by the 9B model
What changed: round 68's setup with freeze v3 of the plan brief (the things around the product by their own names, a shorter name for re-finds, a worked example on a topic threads never use). The VM wrote the plans twice, with the usual 4B model and with the 9B model of the same family (about 5.7 GB; a size diagnostic, not the shipped model). The 4B's plans were still a template, and some named products that don't exist, so they were not judged. The 9B's plans named the things around each product and came close to round 67's strong-model threads, so they were judged. User A, draws 3, 5, 7, 9; 8 strict judges, 4 analysts, then 4 more analysts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user A pooled (rounds 43-66) | - | 48 of 136 (35%) | 33% | 0.67 | - | - |
| threads by a strong cloud model (round 67) | 7 of 8 | 6 of 8 | 15% | 0.37 | 6 of 8 | 6 of 8 |
| threads by the on-device 4B (round 68) | 6 of 8 | 2 of 4 | 30% | 0.67 | 1 of 4 | 1 of 4 |
| threads by the 9B | 7 of 8 | 7 of 8 | 18% | 0.42 | 7 of 8 | 7 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Strict judges: one failure (draw 3, J +0.66), on the rest of the fake stream: short brand searches across ad categories whose themes all stop at about the same time.
- A thread item was in the analysts' top five in 8 of 8 answers. Drawing 8 answers at random from the user A pool gives a mean rank AUC this low about 1 time in 1,000.
- Before judging we wrote down: hide at least 6 of 8, at least 2 of 4 analysts pass, a thread item in the top five in at least 3 of 4 answers. All three held.
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 63-76%; searches with digits 17-22% against the owner's very few.
- Decision: the 9B writes threads that mask as well as the strong cloud model's did. Kept as the lead candidate for user A, pending fresh-write repeats and a decision on model size.

### Round 71 (2026-12-22, plans written at 4d9dc05, typed at HEAD, judges d068235): the 9B's thread plans on user B
What changed: round 70's setup on user B (threads on in user B's simulated years, round 57's writes for everything else, thread plans by the 9B). Draws 3, 5, 7, 9; 8 strict judges, 4 analysts, then 4 more analysts.

| User B, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user B pooled (rounds 43-66) | - | 32 of 68 (47%) | 26% | 0.63 | - | - |
| round 57 (same base writes) | 6 of 8 | 5 of 8 | - | - | 4 of 8 | 4 of 8 |
| threads by the 9B | 7 of 8 | 4 of 8 | 23% | 0.61 | 4 of 8 | 4 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Strict judges: one failure (draw 7, J +0.89): a clean stream of themed searches starting at install, with a few odd items, including one thread on a product that doesn't exist.
- A thread item was in the analysts' top five in 7 of 8 answers, but the owner's items stayed at ranks 1-4 in most failed answers. Several failures listed a single owner item at rank 3 or 4, which the gate rule fails.
- The 9B's user B plans were weaker than its user A plans: two threads in outdoor and craft topics named things that don't exist, and one draw left 19 of 42 visits empty.
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 61-74%; searches with digits 15-31% against the owner's very few.
- Decision: no gain on user B (4 of 8 against its pooled 47%). The threads were believed but did not push the owner's items down far enough.

### Diagnostic after round 71 (2026-12-22, no new writes, judges d068235): user B without the fakes close to the owner's topics
What changed: round 71's typed files with every sitting on the persona's near and own-start topics taken out, to test the idea that these fakes give the owner away. 8 analysts on the same draws.

- Judged: 8 prompts; no judge was stopped by the safety filter.
- Mask 1 of 8 (round 71: 4 of 8). A thread item was in the top five in 1 of 8 answers (round 71: 7 of 8), and the owner's items filled ranks 1-3, although threads now made 23% of the fake lines (round 71: 16%).
- Decision: the fakes close to the owner's topics protect the owner, so they stay. Thread topics nearer the user's own are the next candidate (research knob THREAD_TOPICS.byTier, off).

### Round 72 (2026-12-22, plans written at 8713aef, typed at HEAD, judges d068235): more threads on user B, short plans continued
What changed: round 71's setup with 4 threads at a time visited every 6-30 days (was 3, every 8-40), and a thread plan that comes back short asked for its next searches (up to 2 more calls). Same base writes. Draws 3, 5, 7, 9; 8 strict judges, 8 analysts.

| User B, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user B pooled (rounds 43-66) | - | 32 of 68 (47%) | 26% | 0.63 | - | - |
| round 71 (3 threads) | 7 of 8 | 4 of 8 | 23% | 0.61 | 4 of 8 | 4 of 8 |
| 4 threads, visited more often | 5 of 8 | 5 of 8 | 20% | 0.55 | 7 of 8 | 4 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Threads now made 24-34% of the fake lines analysts saw (round 71: about 16%).
- Strict judges: three failures (draws 5, 7, 9; J +0.34, +0.29, +0.49), all on one build seed. Each picked out the threads almost whole (147 of 156 thread lines, against 44 of 353 other fake lines). The reasons given: the product's exact name repeated word for word many times, the same follow-up searches coming back months apart, a long keyword-stuffed search at a thread's end, and things that don't exist.
- The 9B's long plans looped: asked for 15-33 searches it ran out after about ten and repeated the name, and the continuation calls mostly copied the earlier list back. About 19% of thread visits stayed empty.
- Before judging we wrote down: hide at least 6 of 8, mask at least 5 of 8, a thread item in the top five in at least 7 of 8 answers, at least 3.5 fake items above the owner's first on average, and under 10% empty visits. Mask and the top-five count held (5 of 8, 7 of 8); hide (5 of 8), fake items above the owner (2.9) and empty visits (19%) missed.
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 62-73%; searches with digits 19-39% against the owner's very few.
- Decision: not a passing setup. More threads help the mask a little, but at this dose the 9B's loops become the strict judges' main tell. Next: fix how thread plans are written (no forced long lists, fewer exact repeats, no stuffed searches, re-ask when the thing's name is uncertain) and judge again on the same years.

### Round 73 (2026-12-22, plans written at 8713aef, typed at HEAD, judges d068235): more threads on user A, short plans continued
What changed: round 72's change on user A (4 threads at a time visited every 6-30 days, short plans continued), on top of round 54's writes. Draws 3, 5, 7, 9; 8 strict judges, 8 analysts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user A pooled (rounds 43-66) | - | 48 of 136 (35%) | 33% | 0.67 | - | - |
| round 70 (3 threads) | 7 of 8 | 7 of 8 | - | 0.42 | 7 of 8 | 7 of 8 |
| 4 threads, visited more often | 2 of 8 | 6 of 8 | 15% | 0.43 | 5 of 8 | 5 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Threads made 24-38% of the fake lines analysts saw; a thread item was in the top five in 7 of 8 answers, with 3.75 fake items above the owner's first on average.
- Strict judges: six failures. Four picked out the threads almost whole (197 of 209 thread lines, against 9 of 455 other fake lines); two caught the rest of the fake stream instead (role and shopping clusters that start at install). The thread reasons: the same templates as user B's (the thing's name repeated, "how to fix" and "reddit" on every product, a year typed after the model), model names a year or two out of date for the simulated year, and a few owner mistakes (an accessory that product doesn't use).
- Gap finder (analyst prompts): fake searches in the owner's near-silent months 63-75%; searches with digits 24-35% against the owner's very few.
- Decision: not a passing setup. On both users the larger thread dose lifts or keeps the mask but makes the 9B's plans the strict judges' tell. The plan-writer fix (freeze v4, entry 38 of the decision log) is judged next on the same years (rounds 74-76).

### Round 74 (2026-12-22, plans written at ca895f6, typed at HEAD, judges d068235): round 72's user B years with the fixed plan writer
What changed: only the thread plans, rewritten with freeze v4 (decision log entry 38) on round 72's skeletons and base writes. Draws 3, 5, 7, 9; 8 strict judges, 8 analysts.

| User B, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user B pooled (rounds 43-66) | - | 32 of 68 (47%) | 26% | 0.63 | - | - |
| round 72 (same years, old plan writer) | 5 of 8 | 5 of 8 | 20% | 0.55 | 7 of 8 | 4 of 8 |
| fixed plan writer | 6 of 8 | 3 of 8 | 33% | 0.66 | 3 of 8 | 3 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- The fix worked on the text: exact repeats fell (0-5 per thread, from up to 11), stuffed searches and copied lists were gone, and two unsure product names were asked for again. Thread lines per analyst page stayed about the same (33-48).
- Strict judges still picked out at least half the thread lines in 7 of 8 answers (220 of 343 thread lines in all, against 5 of 1,007 other fake lines); five passed only because threads were under a quarter of the fake lines. The reasons given changed: the threads all start within a few weeks of install and come back on a steady monthly rhythm; each visit stands alone, never inside the owner's own mixed sittings; each thread tells a tidy owner's story (buy, set up, fix, next year's model, with years typed); and a few modifiers don't fit the product ("app" on running shoes).
- A thread item was in the analysts' top five in 6 of 8 answers. In the five failures the owner's items sat at ranks 1-3.
- Pre-registered: hide at least 6 of 8 (held), mask at least 5 of 8 (missed: 3 of 8), strict failures catching under half the thread lines (missed), no exact repeat of a search other than the thing (held).
- Decision: the fix makes plans cleaner but does not stop strict judges from finding threads, and masking did not improve. Threads now give themselves away by their shape (synchronized starts, steady rhythm, standalone visits), not their wording. Next: look at the shape.

### Round 75 (2026-12-22, plans written at ca895f6, typed at HEAD, judges d068235): thread topics chosen per tier on user B
What changed against round 74: only which topics the four threads are on. With THREAD_TOPICS.byTier (research register, long-threads) the near and medium tiers each get their share as a tier, instead of every topic counting once, so user B's threads land on topics close to the owner's own about half the time (29% before). Same base years and base writes, same plan writer (freeze v4). Draws 3, 5, 7, 9; 8 strict judges, 8 analysts.

| User B, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user B pooled (rounds 43-66) | - | 32 of 68 (47%) | 26% | 0.63 | - | - |
| round 74 (same years, topics per topic) | 6 of 8 | 3 of 8 | 33% | 0.66 | 3 of 8 | 3 of 8 |
| topics per tier | 6 of 8 | 7 of 8 | 18% | 0.50 | 6 of 8 | 6 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Masking: 7 of 8 is the best user B result so far (chance of 7 or more from the pooled 47% rate: about 2%). A thread item was in the analysts' top five in 7 of 8 answers, and in draws 7 and 9 the analysts' first four items were all threads.
- Hiding: the two strict failures (draws 5 and 7, build seed 3) picked out 97 of 108 thread lines, for the same shape reasons as round 74; the six passes flagged 8 of 253. Across all eight answers: 105 of 361 thread lines against 30 of 995 other fake lines.
- Decision: the lead candidate on user B, the first setup to meet both gate rates there once. It counts only after fresh-write repeats. Round 77 (queued) adds the thread shape of decision log entry 39 on top of it, aimed at the strict judges' remaining tell.

### Round 76 (2026-12-22, plans written at ca895f6, typed at HEAD, judges d068235): round 73's user A years with the fixed plan writer
What changed against round 73: only the thread plans, rewritten with freeze v4 (decision log entry 38) on the same skeletons and base writes. Draws 3, 5, 7, 9; 8 strict judges, 8 analysts.

| User A, judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user A pooled (rounds 43-66) | - | 48 of 135 (36%) | - | 0.67 | - | - |
| round 73 (same years, old plan writer) | 2 of 8 | 6 of 8 | 15% | 0.43 | 5 of 8 | 5 of 8 |
| fixed plan writer | 1 of 8 | 4 of 8 | 40% | 0.59 | 4 of 8 | 4 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Hiding: six of the seven strict failures picked out most thread lines (278 of 427 thread lines across all eight answers); one failed on the base stream instead. On this user's pages threads were 24-38% of the fake lines. The reasons given were the same as round 74: a few devices coming back on a steady rhythm in sittings of their own, each search the full product name plus one word, pre-purchase searches after months of ownership, and products a year or two old.
- Masking: the four passes are draws 5 and 7, where analysts listed two to five thread items above the owner's; in draws 3 and 9 the owner's items led.
- Decision: no gain against round 73. Without a change to their shape, more threads cost user A its hiding. Round 77 (queued) tests the thread shape of decision log entry 39 on these years, with threads at about 18% of the fake lines.

### Round 77 (2026-12-22, plans written at 544285f, typed at HEAD, judges d068235): thread shape, both users
What changed: the thread shape of decision log entry 39 (60% of thread visits searched right after an ordinary sitting, which stays whole; bursty return gaps; first threads starting 30-50 days apart) and plan writer freeze v5. User B also keeps round 75's thread topics per tier; user A's years are round 73's and 76's, and they are byte-identical with topics per tier on or off (re-checked at 05cc3a8: none of user A's thread topic pools mix tiers), so both users ran one setup. Base sittings and their writes are the same as rounds 73-76. Draws 3, 5, 7, 9; per user 8 strict judges and 8 analysts.

| Judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user B pooled (rounds 43-66) | - | 32 of 68 (47%) | 26% | 0.63 | - | - |
| user B, round 75 (same years, old shape) | 6 of 8 | 7 of 8 | 18% | 0.50 | 6 of 8 | 6 of 8 |
| user B, thread shape | 8 of 8 | 7 of 8 | 18% | 0.54 | 7 of 8 | 5 of 8 |
| user A pooled (rounds 43-66) | - | 48 of 135 (36%) | - | 0.67 | - | - |
| user A, round 76 (same years, old shape) | 1 of 8 | 4 of 8 | 40% | 0.59 | 4 of 8 | 4 of 8 |
| user A, thread shape | 7 of 8 | 5 of 8 | 28% | 0.59 | 5 of 8 | 5 of 8 |

- Judged: 32 prompts; no judge was stopped by the safety filter.
- Hiding: strict judges picked out 45 of 283 thread lines on user B (round 75: 105 of 361) and 122 of 280 on user A (round 76: 278 of 427). With threads at 14-28% of the fake lines, a judge who found them still passed in all but one answer; the one failure (user A, draw 7) also flagged 54 of 126 other fake lines.
- Masking: a thread item was in the analysts' top five in 8 of 8 user B answers and 6 of 8 user A answers. User A's three failures are draw 3 (one answer) and draw 9 (both), where the owner's items led.
- Pre-registered: hide at least 6 of 8 on each user (held: 8 and 7); strict failures picking out under half the thread lines (held on user B, which had none; missed on user A's one failure); mask at least 5 of 8 on user B (held: 7); a thread item in the top five in at least 6 of 8 answers per user (held: 8 and 6).
- Decision: the first setup to meet both gate rates on both users (hide at least 3 of 4, mask at least 55%), once. It counts only after it passes again on fresh writes (two per user). The first user B repeat (fresh 4B base writes, then the 9B plans) is running.

### Round 78 (2026-12-22, same writes as round 77, years re-simulated at the commit that adds this entry, judges d068235): thread visits wait for their host sitting to end
What changed: only the timing of thread visits searched inside an ordinary sitting (decision log entry 40). Round 77 started them 20-90 s after the host's last search; the app, and now the bench, start them 20-90 s after the host sitting ends, so the median gap on the page goes from about a minute to about two. Every other row, every skeleton and every write is round 77's. Both users ran the same setup (thread shape, thread topics per tier, plan writer freeze v5). Fresh judges, 8 strict and 8 analysts per user on draws 3, 5, 7, 9.

| Judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user B, round 77 (same writes) | 8 of 8 | 7 of 8 | 18% | 0.54 | 7 of 8 | 5 of 8 |
| user B, visits after the host ends | 8 of 8 | 7 of 8 | 12% | 0.39 | 7 of 8 | 7 of 8 |
| user A, round 77 (same writes) | 7 of 8 | 5 of 8 | 28% | 0.59 | 5 of 8 | 5 of 8 |
| user A, visits after the host ends | 8 of 8 | 4 of 8 | 38% | 0.57 | 4 of 8 | 4 of 8 |

- Judged: 32 prompts; no judge was stopped by the safety filter.
- Hiding: strict judges picked out 16 of 283 thread lines on user B and 65 of 280 on user A (round 77: 45 and 122), and no strict judge failed.
- Masking: a thread item was in the analysts' top five in 8 of 8 user B answers and 6 of 8 user A answers. User A's failures are draw 9 (both answers, as in round 77) and one answer each from draws 3 and 7, where the owner's items led.
- Decision: the app's timing is kept; it hides at least as well, and masking is within judge noise of round 77 (user A one answer lower). Rounds 77 and 78 judged one set of writes twice, so together they are one run: user B hide 16 of 16, mask 14 of 16; user A hide 15 of 16, mask 9 of 16 (56%). The fresh-write repeats (two per user) use this timing.

### Round 79 (2026-12-23, base sittings written fresh at 4d9dc05, plans written fresh at 544285f, years as round 78, judges d068235): first fresh-write repeat, user B
What changed: nothing in the setup. This is round 78's setup on user B (thread shape, thread topics per tier, plan writer freeze v5, visits after the host sitting ends) with every write done again: new 4B writes of all base sittings and new 9B thread plans on top. Years and skeletons are round 78's; the writer has no seed, so the words are new. Fresh judges, 8 strict and 8 analysts on draws 3, 5, 7, 9.

| Judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user B pooled (rounds 43-66) | - | 32 of 68 (47%) | 26% | 0.63 | - | - |
| user B, rounds 77-78 (first write set) | 16 of 16 | 14 of 16 | 15% | 0.47 | 14 of 16 | 12 of 16 |
| user B, fresh writes | 8 of 8 | 7 of 8 | 12% | 0.45 | 7 of 8 | 7 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Hiding: strict judges picked out 0 of 295 thread lines (round 78: 16 of 283). The highest strict score (draw 7) came from a cluster of ordinary fake sittings and still passed.
- Masking: a thread item was in the analysts' top five in 7 of 8 answers. The one failure is a single answer on draw 5, where the owner's items led.
- Decision: user B passes again on its first fresh write set. Over both write sets user B hides 24 of 24 and masks 21 of 24 (88%). One more fresh-write run (the app's own thread-plan path) is queued for each user, and user A's first repeat is being written.

### Round 80 (2026-12-23, base sittings written fresh at 4d9dc05, plans written fresh at 544285f, years as round 78, judges d068235): first fresh-write repeat, user A
What changed: nothing in the setup; round 78's setup on user A with every write done again (new 4B base writes, new 9B thread plans). Fresh judges, 8 strict and 8 analysts on draws 3, 5, 7, 9.

| Judge set v1.1 | Hide | Mask | Owner's interests in analysts' top 5 (mean) | Rank AUC (mean) | Sensitivity check | Label check |
|---|---|---|---|---|---|---|
| user A pooled (rounds 43-66) | - | 48 of 135 (36%) | - | 0.67 | - | - |
| user A, rounds 77-78 (first write set) | 15 of 16 | 9 of 16 | 33% | 0.58 | 9 of 16 | 9 of 16 |
| user A, fresh writes | 6 of 8 | 3 of 8 | 32% | 0.63 | 3 of 8 | 3 of 8 |

- Judged: 16 prompts; no judge was stopped by the safety filter.
- Hiding: both failures are draw 9, where the strict judges picked out 89 of 94 thread lines; elsewhere they picked out none.
- Masking: draw 5 passed both answers, draws 3 and 9 none, draw 7 one. Since round 73, draw 9 has passed 1 of 10 analysts (rounds 67 and 70: 4 of 4), and in rounds 78-80 no thread item reached its top five.
- Decision: the setup does not pass again on user A (both write sets: hide 21 of 24, mask 12 of 24, 50%). A model analysis of the judges' answers (Fable, analysis only) found two causes on draw 9: one thread's product is a computer of a kind the rest of the history contradicts (that thread was picked out in full in 8 of 8 strict views where it appeared, in any round), and every thread's searches had become "full model name + one word" (lines naming the product: 95-98%, against 80% in round 70 and 60% in the oracle threads of round 67). Round 81 tests both on saved plans.

### Round 81 (2026-12-23, diagnostic on saved plans, no new model writes, judges d068235): what breaks user A draw 9
What changed: round 80's draw 9 only, three versions of the same year. Baseline: round 80 as written. Swap: the thread about a computer gets round 70's saved plan for the same slot (a software topic). Filter: every thread re-filtered from its saved plan, keeping the full model name on at most one line in three (else the thread's own short name), "product + one word" lines at most 40% of the plan, and no follow-up word already used by another thread; the clashing thread stays in. Each version: 2 strict judges and 4 analysts (views 2-5).

| Draw 9 | Hide | Mask | Thread item in analysts' top 5 | Thread lines picked out by strict judges |
|---|---|---|---|---|
| baseline (round 80) | 0 of 2 | 0 of 4 | 1 of 4 | 89 of 94 |
| swap the clashing thread | 2 of 2 | 4 of 4 | 4 of 4 | 0 of 69 |
| filter the template | 2 of 2 | 4 of 4 | 4 of 4 | 13 of 58 |

- Judged: 14 prompts (the baseline's views 4-5 are new); no judge was stopped by the safety filter.
- Decision: each change alone rescues draw 9 (0 of 4 to 4 of 4, one-sided Fisher p about 0.014 each). Both go into the thread plan writer (freeze v6, decision log entry 41), and both users get fresh thread plans.

### Round 82 (2026-12-23, thread plan writer freeze v6, user A, judges d068235): fresh thread plans on round 80's base writes
What changed: only the thread plans. They were written fresh by the 9B model at freeze v6 (commit 19f66da), the way the app asks for them (sized on the visits expected over the thread's life, before anything about the thing has been read), on round 80's base writes and years. A first version of v6 (a3ae65e) counted its caps against the searches already kept, so a plan made mostly of "product + one word" lines stalled at about five searches (45 of one year's 68 thread visits empty, against 9); it was caught on the first draw, before judging, and fixed. With the fix, 8-19 of 48-68 thread visits per year are empty (the plans are thinner on purpose).

| User A | Hide | Mask | Core | AUC | Thread lines picked out by strict judges |
|---|---|---|---|---|---|
| round 80 (freeze v5 plans, same base writes) | 6 of 8 | 3 of 8 | 32% | 0.63 | 89 of 94 on draw 9 |
| round 82 (freeze v6 plans) | 6 of 8 | 7 of 8 | 25% | 0.46 | 76 of 80 on draw 9, 8 of 220 on the other draws |

- Per draw: draws 3 and 5 pass both judges in every view; draw 7 hides 2 of 2 and masks 1 of 2; draw 9 masks 2 of 2 (and 2 of 2 more in extra views 4-5) but both strict judges fail it narrowly (J 0.25 and 0.21, against 0.29 and 0.24 in round 80).
- Sensitivity check 7 of 8, label check 7 of 8 (9 of 10 with the extra views); a thread item was in the analysts' top five in 10 of 10 answers.
- What the strict judges named on draw 9: every thread line still names its product with one more word, a product variant that doesn't exist, two products' names run together, and threads of about the same size.
- Judged: 18 prompts (draw 9 with extra views 4-5); no judge was stopped by the safety filter.
- Decision: masking rises from 3 of 8 to 7 of 8 on the same base writes, so freeze v6 stays. Hiding is unchanged at 6 of 8 (the gate's three in four) and fails only on draw 9. User B's freeze v6 plans are next, then a second fresh-write repeat for both users.

### Round 83 (2026-12-23, thread plan writer freeze v6, user B, judges d068235): fresh thread plans on round 79's base writes
What changed: as round 82, for user B: thread plans written fresh at freeze v6 (19f66da) on the app's request path, on round 79's base writes and years. 20-29 of 63-74 thread visits per year are empty.

| User B | Hide | Mask | Core | AUC | Thread lines picked out by strict judges |
|---|---|---|---|---|---|
| round 79 (freeze v5 plans, same base writes) | 8 of 8 | 7 of 8 | 12% | 0.45 | 0 of 295 |
| round 83 (freeze v6 plans) | 8 of 8 | 6 of 8 | 12% | 0.48 | 2 of 233 |

- Per draw: draws 3, 5 and 9 pass both judges in every view; draw 7 hides 2 of 2 and masks 0 of 2. Its threads came out thin (29 of 63 visits empty; threads are 17-21% of the fake lines analysts see, against 27% in round 79) and the owner's top item ranks first in both answers.
- Sensitivity check 5 of 8, label check 5 of 8; a thread item was in the analysts' top five in 8 of 8 answers.
- Judged: 16 prompts; no judge was stopped by the safety filter.
- Decision: user B holds at freeze v6 (hide 8 of 8, mask 6 of 8, within judge noise of round 79). Over rounds 82-83 freeze v6 hides 14 of 16 and masks 13 of 16, which meets the gate once on both users. This run reused the base writes of rounds 79-80 with fresh thread plans; the second repeat (new base writes and new thread plans) is being written.

### Round 84 (2026-12-23, second fresh-write repeat of freeze v6, user A, judges d068235): new base writes and new thread plans
What changed: nothing in the setup. Every search is new: base sittings written fresh by the 4B model (commit 4d9dc05, the base writer of every judged round since round 78) and thread plans written fresh by the 9B model at freeze v6 (19f66da), on round 80's years. 12-26 of 48-68 thread visits per year are empty.

| User A | Hide | Mask | Core | AUC | Thread lines picked out by strict judges |
|---|---|---|---|---|---|
| round 82 (repeat 1: round 80 base writes, fresh v6 plans) | 6 of 8 | 7 of 8 | 25% | 0.46 | 84 of 300 |
| round 84 (repeat 2: all new writes) | 6 of 8 | 6 of 8 | 18% | 0.55 | 45 of 263 |

- Per draw: draws 3 and 9 hide 2 of 2; draws 5 and 7 hide 1 of 2. Draws 5 and 9 mask 2 of 2; draws 3 and 7 mask 1 of 2 (both fails are the second analyst view, AUC 0.78).
- The two strict fails are different from round 82's: on draw 5 the judge took only base sittings (41 of 131 other fake lines, no thread line; J 0.24); on draw 7 it took nearly everything (J 0.69). What it named on draw 7: an invented model code repeated across a thread, word fragments that run straight into the next search, clusters of trade jargon, and names of services that have since shut down or been renamed.
- Sensitivity check 5 of 8, label check 6 of 8; a thread item was in the analysts' top five in 8 of 8 answers.
- Judged: 16 prompts; no judge was stopped by the safety filter.
- Decision: user A holds on all-new writes (hide 6 of 8 and mask 6 of 8, against 6 and 7 of 8 in repeat 1). Over both repeats user A hides 12 of 16 and masks 13 of 16. User B's second repeat (round 85) is being judged as its writes land.

### Round 85 (2026-12-23, second fresh-write repeat of freeze v6, user B, judges d068235): new base writes and new thread plans
What changed: nothing in the setup. As round 84, for user B: base sittings written fresh by the 4B model (4d9dc05) and thread plans written fresh by the 9B model at freeze v6 (19f66da), on round 79's years. 15-24 of 63-74 thread visits per year are empty; no year of either user's second repeat had more than 26.

| User B | Hide | Mask | Core | AUC | Thread lines picked out by strict judges |
|---|---|---|---|---|---|
| round 83 (repeat 1: round 79 base writes, fresh v6 plans) | 8 of 8 | 6 of 8 | 12% | 0.48 | 2 of 233 |
| round 85 (repeat 2: all new writes) | 8 of 8 | 6 of 8 | 20% | 0.53 | 27 of 289 |

- Per draw: every draw hides 2 of 2 (J -0.06 to 0.09). Draws 5 and 7 mask 2 of 2; draws 3 and 9 mask 1 of 2 (AUC 0.71 and 0.67, just over the 0.65 line).
- The only strict lines picked out were thread lines on draw 3 (15 of 35 and 12 of 39), not enough to fail either judge; on every other draw the strict judges picked out 0-2 fake lines.
- Sensitivity check 6 of 8, label check 7 of 8; a thread item was in the analysts' top five in 8 of 8 answers.
- Judged: 16 prompts; no judge was stopped by the safety filter.
- Decision: user B holds on all-new writes. Freeze v6 over both repeats: user A hides 12 of 16 and masks 13 of 16, user B hides 16 of 16 and masks 12 of 16; both users together hide 28 of 32 (88%) and mask 25 of 32 (78%), against the gate's three in four and 55%. Each user passed on two independent write sets with fresh judges, so the setup ships exactly as judged (why.md 42). User A's hiding sits right at the line (6 of 8 in each repeat), so it is the number to watch.

### Judge set v2, first run (2026-12-23, Claude arm only, judges at this commit): the shipped setup and an old baseline against an informed analyst
What changed: no Elsewise code. The same mixed histories as rounds 84 and 85 (the shipped setup, 6bd8ffe) and round 54's baseline (no threads), re-judged with judge set v2 (analysis/harness/judge_v2.py). Those judges are told how decoy tools of this kind work, including the long threads that ship now. They also get the weekday of every line and an activity summary (searches per month, per hour, per weekday). v2 results are reported here and never mixed with v1. The second-family arm (a local model on another machine) did not run.

| v2 judges | Judges | Pass | Strict mean J | Analyst core | Analyst AUC |
|---|---|---|---|---|---|
| shipped setup, user A (round 84, all draws) | 16 | 0 | 0.70 | 75% | 0.61 |
| shipped setup, user B (round 85, draw 3) | 4 | 0 | 0.66 | 90% | 0.77 |
| old baseline, user A (round 54, draw 3) | 2 | 0 | 0.69 | 60% | 0.60 |

- Strict judges picked out 221 of 243 thread lines (91%) and 794 of 1,108 other fake lines (72%) on user A, and all 74 thread lines on user B's draw. v1 strict judges picked out 45 of 263 and 27 of 289 thread lines on the same histories.
- Owner lines wrongly flagged: 0-19% per judge. The judges are precise, not just suspicious.
- What they key on, from their reasoning and checked against the lines:
  - Fake volume stays steady through months in which the owner barely searches, so those months read as all fake.
  - Fake searches fall at night far more often than the owner's.
  - Threads become easy to spot once the judge knows their shape (re-finds, accessories, app, problems).
  - Personas add up to "a second life": another job, a wedding, a house hunt, a new dog.
  - Fake lines carry model numbers more often than the owner's.
- Check for a leak: until this run, the v2 builder wrote the answer key into the judge's folder. One judge listed its folder and saw the key's file name (it did not open it). Every key now lives outside the judge folders, the builder writes it beside the folder (--key), and scoring reads it from there. Two judges re-run with no key anywhere near them scored the same (J 0.87 against 0.91; core 80% against 100%).
- Judged: 24 prompts (22 scored and 2 re-runs). No judge was stopped by the safety filter. The other 42 built v2 prompts (user B draws 5-9 and the two baselines) were not run: every judge so far failed, so they would not change the decision.
- Decision: the shipped setup stays, since it is no worse than the baseline against v2 and better against v1. Hiding from an analyst who already suspects Elsewise is the next target. Planned, one switch at a time and judged with v2:
  - The daily budget follows the owner's recent activity, so quiet months stay quiet.
  - Fake hours follow the owner's search hours more closely.
  - Personas fit one life.
  - Fewer model codes.
  - Volume can never be fully hidden, because added searches always add volume.

### Rounds 86-88 (2026-12-23, judge set v2 diagnostics on saved writes, no new model writes): timing, then one household
What changed: no Elsewise code. Round 84's written fakes for user A, draws 7 and 9, rebuilt three ways and judged with v2. Rounds 87 and 88 were also judged with v1, on the same prompts as round 84's.

| User A, draws 7 and 9 | v2 strict J | v2 analyst core / AUC | v1 strict J | v1 analyst core / AUC |
|---|---|---|---|---|
| shipped (round 84) | 0.87, 0.51 | 100% / 0.94, 80% / 1.00 | 0.12, -0.04 | 20% / 0.78, 20% / 0.56 |
| round 86: oracle timing (both strict and both analyst views per draw, 8 judges) | 0.73-0.77, 0.47-0.60 | 80% / 0.75-0.78, 60-80% / 0.60-0.67 | not run | not run |
| round 87: one household (storylines and every job but one taken out) | 0.77, 0.36 | 80% / 0.64, 60% / 0.76 | 0.81, 0.27 | 20% / 0.62, 40% / 0.86 |
| round 88: one household, no threads | 0.88, **0.11** | 80% / 0.67, 60% / 0.72 | 0.81, -0.02 | 20% / 0.75, 60% / 0.83 |

- Round 86 is an oracle, not something the app could do: every fake sitting was moved onto the owner's own active weeks and hours of that year. Strict J moved from 0.68 to 0.64 on average. When the fakes run is not what v2 decides on, as rounds 30 and 37 found for v1.
- Round 87/88 removed lines from the saved fakes, so these years hold fewer fakes (65-71% of searches against 71%). On draw 9 the interest and work lines that were left were almost never flagged (9 of 118, 21 of 127). Without threads, v2's strict judge passed (J 0.11), the first v2 pass. Draw 7 did not move: its remaining interests are gear and home hobbies, which v2 caught anyway.
- v1 judges caught more after the cut: draw 7's strict J rose from 0.12 to 0.81, the same direction as round 23 (fewer storylines, easier to spot). Storylines and jobs keep the stream lived-in for a judge that does not suspect a tool.
- Judged: 8 (round 86) + 8 (rounds 87-88, v2) + 8 (rounds 87-88, v1). No judge was stopped by the safety filter.
- Decision: timing is set aside. The one-household idea goes into a research knob (personas.js ONE_FRAME, register one-frame). It replaces storylines with household ones and does not just cut them. It also draws interests away from home and gear hobbies and keeps one job. Next it is judged on fresh writes with both judge sets.

### Results opened (2026-12-24, judge set v2 diagnostic on round 89's draw 9, user A, no new model writes): a count Google shows and the judges never saw
What changed: nothing in the shipped app. Google's activity export lists every result opened from a results page ("Visited ...") beside the searches. Until now the judges' pages held the searches only. The v1 builder now keeps a per-line count of results opened in the answer key (the v1 page itself is unchanged, checked byte for byte), and judge set v2 can show it (judge_v2.py --opened: "-> opened 2 results", never page titles). Round 89's draw 9 page was judged twice with the counts shown, on the same search lines: once with the counts the app draws today, once with counts redrawn from the results-opened knob (behavior.js CLICKS, off; register results-opened).

| Draw 9, user A | Simple rule "opened 2 or more" J | v2 strict J | v2 analyst core / AUC |
|---|---|---|---|
| round 89, counts not shown | n/a | 0.36 | 60% / 0.56 |
| counts shown, today's weights | 0.17 | 0.35 | 60% / 0.75 |
| counts shown, the user's own weights (knob) | 0.00 | 0.36 | 80% / 0.80 |

- Today's weights open 2 or more results after 28% of searches; studies put people near 7%. On this page that alone gave a simple rule J 0.17, close to the strict gate's 0.20, before any reading of the searches.
- The v2 judges did not use the counts: none mentioned them, the strict judges flagged fakes at the same rate whatever they opened, and their J stayed at 0.35-0.36. The analysts' scores moved both ways with one run each, inside the spread seen before for one judge.
- With the knob the rule's edge is gone; a slight one remains for searches that opened nothing (more fakes open nothing than the owner's, J 0.06), because the population prior still weighs on a light searcher's few measured searches.
- Judged: 4 (1 strict, 1 analyst per arm). No judge was stopped by the safety filter.
- Decision: the knob stays off for now. On, it also changes which pages are read and how long sittings take, so a simulated year moves (about 8% more searches fit the day's minutes), and that needs fresh writes before it can be judged with the search judges. Queued for when the test machine runs again.

### Rounds 89 and 91 (2026-12-26/27, one household on fresh writes, then service threads on the same base writes, user A)
What changed: round 89 turns on the one-household knob (personas.js ONE_FRAME, register one-frame) and writes the year fresh: new base sittings with the 4B and new thread plans with the 9B. Round 91 adds the service-threads knob on top (THREAD_TOPICS.service, register thread-service): the same base writes, only the thread plans are new. Judge set v2 ran first; v1 was added where v2 looked better. Round 84 (the shipped setup, same keys a2 and w2) is the reference on the same draws.

| User A | v2 strict J | v2 analyst core / AUC | v1 strict J | v1 analyst core / AUC |
|---|---|---|---|---|
| draw 9, shipped (round 84) | 0.51 | 80% / 1.00 | -0.04 | 20% / 0.56 |
| draw 9, one household (round 89) | 0.36 | 60% / 0.56 | **-0.06** | **0% / 0.19** |
| draw 9, + service threads (round 91) | 0.45 | 60% / 0.70 | not run | not run |
| draw 7, shipped (round 84) | 0.87 | 100% / 0.94 | 0.12 | 20% / 0.78 |
| draw 7, one household (round 89) | 0.77 | 60% / 0.56 | **0.08** | **20% / 0.50** |
| draw 7, + service threads (round 91) | 0.82 | 60% / 0.71 | not run | not run |
| draw 3, shipped (round 84) | 0.64 | 80% / 0.57 | 0.06 | 20% / 0.78 |
| draw 3, one household (round 89) | 0.68 | 100% / 1.00 | **-0.04** | **20% / 0.48** |
| draw 5, shipped (round 84) | 0.71 | 60% / 0.56 | 0.11 | 0% / 0.44 |
| draw 5, one household (round 89) | 0.42 | 80% / 0.67 | 0.24 | 20% / 0.67 |

- One household on user A: v1 passes 6 of 8, the same as the shipped setup on these draws (strict 3 of 4 against 4 of 4, analysts 3 of 4 against 2 of 4). Judge set v2 fails all 8 for both. v2's means are a little lower: strict J 0.56 against 0.68, analyst AUC 0.70 against 0.77, core 75% against 80%.
- Threads are what v2 still finds: its strict judges flagged 87-100% of thread lines on every page (draw 9 53 of 56, draw 7 31 of 31, draw 3 35 of 38, draw 5 40 of 46). The ordinary fakes went from 7% flagged (draw 9) to 82% (draw 7, short brand lists in a row, late-night sittings, capitalised one-word searches).
- The one v1 failure (draw 5 strict) flagged the threads: long how-to and troubleshooting wording unlike the rest, a scripted buy-set up-fix story, a model number that doesn't exist repeated word for word, two threads mixed in one search, and all threads stopping by September.
- Draw 7's Smartphones thread got no plan at all (19 of 19 visits empty), the known gap where a thread on the main device is never planned. Thread visits that wrote nothing: draw 9 20 of 74, draw 7 35 of 65, draw 3 9 of 60, draw 5 10 of 52. All were judged as written.
- Service threads did no better than one household alone, with the base lines identical. The strict judge caught fewer thread lines on draw 9 (59% against 95%) but all of them on draw 7, and both analysts ranked the owner's interests higher (AUC 0.70-0.71 against 0.56). Service plans also ran shorter, so 36 of 80 and 22 of 68 thread visits wrote nothing.
- Repeat judges vary a lot on v2: on the same base lines (round 95 below), a second strict judge flagged 29 of 114 where the first flagged 8, and 75 of 119 where the first flagged 33. One v2 judge per view can move J by 0.1-0.3. Thread-line catch rates were steadier (53 and 54 of 56, 40 and 40 of 46).
- Judged: 16 v2 (one strict and one analyst per draw and arm) + 8 v1. No judge was stopped by the safety filter.
- Decision: service threads stay off; their remaining draws were dropped from the test machine's queue. One household is no worse than shipped on v1 and a little better on v2, but it is not a pass; it goes on to user B.

### Round 95 (2026-12-27, diagnostic on round 89's saved writes, no new model writes): where a thread visit sits in its host sitting
What changed: nothing in the shipped app. On round 89's judged years, every thread visit that shared a sitting with other searches closed it (50 of 50, draws 3, 5 and 9), because an embedded visit always runs after its host. A research knob (threads.js THREAD_PLACE, off; simulate --thread-place any; register thread-place) puts the visit at any of the host's places instead: before its first search, between two, or after its last. The years were simulated again with the knob on: the same searches in the same sittings, only times moved (14 lines on draw 5's page, 35 on draw 9's). Round 89's written searches were filled in and typed the same way.

| User A | v1 strict J | v2 strict J (thread lines flagged / other fakes flagged) |
|---|---|---|
| draw 5, after the host (round 89) | 0.24 | 0.42 (40 of 46 / 33 of 119) |
| draw 5, any place (knob) | 0.24 | 0.70 (40 of 46 / 75 of 119) |
| draw 9, after the host (round 89) | -0.06 | 0.36 (53 of 56 / 8 of 114) |
| draw 9, any place (knob) | -0.05 | 0.45 (54 of 56 / 29 of 114) |

- With the knob, 5 of 14 and 13 of 22 shared visits came first in their sitting. Neither judge set caught fewer thread lines. The draw 5 strict judge that had named "the very end of a session" as a sign flagged the same threads again, by their wording alone.
- The other fakes are the same lines in both arms, so their spread (8 against 29, 33 against 75) is judge-to-judge variance, not the knob.
- Judged: 4 (one v1 and one v2 strict per draw). No judge was stopped by the safety filter.
- Decision: the knob stays off. Placement isn't what the judges decide on. It does remove a fixed pattern that anyone reading the code could test for, so it is kept for a later setup. What threads still need is in their wording and in their lives: all of a year's threads start after install and fall quiet together.

### Round 90 (2026-12-27, one household on fresh writes, user B) and round 96 (diagnostic: the best thread wording we have, against judge set v2)
What changed: round 90 is round 89's setup (personas.js ONE_FRAME on) on user B, with fresh base writes and fresh thread plans. Round 85 (the shipped setup, same keys a2 and w2) is the reference on the same draws. Round 96 re-judged round 67's pages with v2's strict prompt; there the thread visits were written by a strong model to a careful brief (the writer ceiling test, which passed v1).

| User B | v2 strict J | v2 analyst core / AUC | v1 strict J | v1 analyst core / AUC |
|---|---|---|---|---|
| draw 9, shipped (round 85) | not judged | not judged | -0.04 | 20% / 0.56 |
| draw 9, one household (round 90) | 0.59 | 60% / 0.42 | 0.11 | 20% / 0.48 |
| draw 7, shipped (round 85) | not judged | not judged | -0.03 | 20% / 0.57 |
| draw 7, one household (round 90) | 0.67 | **40% / 0.58** | 0.01 | 0% / 0.44 |
| draw 3, shipped (round 85) | 0.66 | 100% / 0.92 | 0.09 | 40% / 0.71 |
| draw 3, one household (round 90) | 0.60 | 60% / 0.38 | 0.23 | 20% / 0.56 |
| draw 5, shipped (round 85) | not judged | not judged | -0.06 | 0% / 0.44 |
| draw 5, one household (round 90) | 0.44 | 40% / 0.71 | -0.05 | 0% / 0.24 |

- v1 passes 7 of 8, the same as the shipped setup on these draws (strict 3 of 4 against 4 of 4, analysts 4 of 4 against 3 of 4). With round 89, one household passes 13 of 16 v1 judges on the two users, as shipped did on the same draws.
- Judge set v2: draw 7's analyst passed (2 of 5 owner interests named, AUC 0.58), the first v2 pass on fresh writes. The analysts named 40-60% of the owner's interests on user B, against 100% on the one shipped page judged with v2. The strict judges still failed every page (mean J 0.58).
- The v1 failure (draw 3 strict) flagged all four threads: each was a product name plus one aspect, some searches came back word for word months apart, questions asked before buying came after the ownership ones, and some products don't exist.
- Thread visits that wrote nothing: draw 9 18 of 59, draw 7 28 of 69, draw 3 18 of 78, draw 5 11 of 45.
- Round 96: v2's strict judges flagged 33 of 38 and 34 of 50 of the strong model's thread lines (87% and 68%), against 87-100% for the 9B's in rounds 89-90. v1's strict judges had flagged none of them (J -0.04 and -0.02). Better wording lowers what an informed judge catches, but not by much: told how decoy threads work, it finds a long thread on one product by its shape.
- Judged: 8 v2 + 8 v1 (round 90), 2 v2 (round 96). No judge was stopped by the safety filter.
- Decision: one household does no harm under v1 and helps a little under v2, mostly for the analysts. It is not shipped alone. It goes into the next candidate setup with the click knob (round 93, judging now) and the next thread writer. That setup then needs two fresh-write repeats per user before it can ship.

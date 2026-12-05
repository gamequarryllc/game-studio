# Research register

<!-- Generated from research/register.json by `node research/render.mjs`. Edit the JSON, not this page. -->

Every behaviour number Elsewise uses, where it comes from and how strong the evidence is. The data lives in [`research/register.json`](../research/register.json); change it in the same commit as any behaviour number.

**42 entries:** 11 study, 5 derived, 17 tuning, 7 assumption, 2 proposal.

**Kinds:** *study*: Number taken directly from a published study. *derived*: Computed from study numbers (interpolated, rescaled or combined). The method is in 'ourValue'. *tuning*: Our own starting value, informed by a study's direction but not its numbers. To be tuned against M4 and the adversary harness. *assumption*: A modelling choice with no direct data. Highest priority to test. *proposal*: A target or threshold we set for ourselves (metrics, gates). Pending sign-off or pre-registration.

**Verified:** 'checked' means the number was read in the paper itself on that date. 'cited' means it was cited from a secondary summary or earlier research and has not yet been re-read in the original.

## Search behaviour

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **queries-per-session** | About 72% of search sessions have one query, 16% two, 12% three or more. | Queries per session drawn 1 (72%), 2 (16%), 3+ (12%, geometric, max 6). | study | Jansen, Booth & Spink (2009), "Patterns of query reformulation during Web searching", JASIST 60(7) | cited | `extension/engine/behavior.js` |
| **query-length**<br>Our mean was 3.6 (above 2.8) because of per-install restyling; one-word searches (round 3) bring it down. Open item. | Mean query length of about 2.8 words. | Generated queries average about 3.6 words; a test keeps the mean between 2.3 and 4. | study | Jansen, Booth & Spink (2009), JASIST 60(7) | cited | `extension/engine/behavior.js` |
| **reformulation-moves** | Follow-up queries: reformulation 23%, specialisation 16%, generalisation 7%, content change 12%. | Next query is one of the four moves at these relative rates. | study | Jansen, Booth & Spink (2009), JASIST 60(7); Ahmad, Rahman & Wang (2018), "Intent-aware query obfuscation", SIGIR | cited | `extension/engine/behavior.js` |
| **session-gap** | Search sessions are separated by inactivity gaps. | At least 30 minutes between two sessions of the same persona. | tuning | Jansen, Spink, Blakely & Koshman (2007), "Defining a session on Web search engines", JASIST 58(6) | cited | `extension/engine/behavior.js` |
| **rank-bias** | Result clicks fall steeply with rank (position bias). | Rank weights 0.34, 0.20, 0.13, 0.09, 0.07, ... for ranks 1-10. | tuning | Joachims et al. (2005), "Accurately interpreting clickthrough data as implicit feedback", SIGIR | cited | `extension/engine/behavior.js` |
| **serp-clicks**<br>Needs a published no-click rate to replace the 20%. | Some searches end with no click. | Results opened per results page: 0 (20%), 1 (52%), 2 (20%), 3 (8%). | tuning | _none_ | n/a | `extension/engine/behavior.js` |
| **back-to-results**<br>Red team round 1, finding 6. | Returning to the results is done with Back, which restores the page from history. | Personas go back with history.go(-n); if that lands elsewhere or nothing loads within 8 s, the results address is loaded instead. | tuning | _none_ | n/a | `extension/runtime/engine.js` |
| **refine-in-results-box**<br>Red team finding 5. Not yet exercised by the browser test. | Follow-up queries in a session are reformulations of the previous one, made from the results page. | When the next query starts while still on the results page, the persona scrolls back to the results box, selects all (Ctrl+A) and types the new query. From an article it still starts at the home page (round 2 open item: go Back first). | tuning | Jansen, Booth & Spink (2009), JASIST 60(7) | cited | `extension/runtime/engine.js`, `extension/runtime/trustedInput.js` |
| **regular-sites**<br>Red team finding 3. Tauscher & Greenberg report a high recurrence rate (about 58% of visits are revisits); our 30% and 8 sites are ours. | Most page visits are revisits: people return to a small set of sites again and again. | Each persona remembers up to 8 sites it read (origins, not search engines), weighted by visits. 30% of sessions start by going straight back to one; half of those then search, half end after reading. | tuning | Tauscher & Greenberg (1997), "How people revisit web pages: empirical findings and implications for the design of history systems", International Journal of Human-Computer Studies 47(1) | cited | `extension/runtime/engine.js` |
| **one-word-searches**<br>Red team round 3: personas had no one-word searches at all, a strong tell against a real history. | About one in three queries had a single term (15,854 of 51,473 Excite queries, 31%); mean 2.21 terms. | Population default: about 31% of persona searches shrink to their most specific word, scaled per persona (0.6-1.4x), then pulled toward the user's own share. | study | [Jansen, Spink & Saracevic (2000), Real life, real users, and real needs, IP&M 36(2), Table 6](https://faculty.ist.psu.edu/jjansen/academic/pubs/ipm98/ipm98.html) | checked 2026-12-05 | `extension/engine/userStyle.js`, `extension/engine/userStyle.js` |
| **question-searches**<br>Individuals differ a lot from this average, which is why the user's own share wins when there is enough history. | 3.2% of queries are plainly questions (question word first or ending in '?'), up from 2.3% a year earlier. | Population default 3.2% question forms, scaled per persona (0.5-1.5x), then pulled toward the user's own share. | study | [White, Richardson & Yih (2015), Questions vs. queries in informational search tasks, WWW Companion, Table 1](https://scottyih.org/files/QvQ_MSRTR.pdf) | checked 2026-12-05 | `extension/engine/userStyle.js`, `extension/engine/planner.js` |
| **lowercase-searches**<br>Red team round 3: persona searches had more capitals than a real user's (place names in templates). | No published share found; most people type searches without capitals. | Population default 85% all-lowercase, then pulled toward the user's own share. | assumption | _none_ | n/a | `extension/engine/userStyle.js`, `extension/engine/planner.js` |
| **search-suggestions**<br>Red team finding 19: suggestions bring in wording real people use that is not in the public topic list. Read generically from ARIA listbox options, no site code. | Auto-completion use peaks after slightly more than half the query is typed; ~38% of uses come right after a word's last letter and ~15% after the following space; within a word, after its first 3 characters. The second suggestion gets under 40% of the first's use; ~75% of clicks are in the top two. | When a persona looks for a suggestion it types 40-75% of the search (snapped to a word end 38% of the time, after the space 15%, else at least 3 letters into a word), looks 0.5-1.5 s, then picks a suggestion that continues what it typed, weighted 1, 0.38, 0.2, 0.12 ... by rank. Blocked words are never picked; option links to other pages are skipped. | study | [Mitra, Shokouhi, Radlinski & Hofmann (2014), On user interactions with query auto-completion, SIGIR, Figs 1, 3, 5](https://microsoft.com/en-us/research/wp-content/uploads/2014/07/sigirsp190-mitra.pdf); [Li, Dong, Wang, Deng, Chang & Zhai (2014), A two-dimensional click model for query auto-completion, SIGIR, Sec. 3.2](https://www.cs.virginia.edu/~hw5x/paper/Li_fp084.pdf) | checked 2026-12-05 | `extension/engine/suggest.js`, `extension/engine/suggest.js`, `extension/engine/suggest.js`, `extension/runtime/engine.js` |
| **suggestion-rate**<br>Measure: can't be simulated offline (needs real suggestion lists); check in the activity log and the next real-data harness run. | No published share of searches submitted by picking a suggestion was found (Mitra et al. 2014 withhold absolute rates). | A persona looks for a suggestion on 25% of typed searches; if none fits, it finishes typing. | assumption | _none_ | n/a | `extension/engine/suggest.js` |

## Reading

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **dwell-time**<br>Distribution family from the study; exact shape and scale are ours. | Dwell time follows a Weibull distribution with negative aging (shape < 1) on 99% of pages; most leaves in the first 10-20 s. | Weibull shape 0.75, scale 40 s (median ~25 s), clamped 4-600 s; results pages at ~35% of that. | tuning | Liu, White & Dumais (2010), "Understanding web browsing behaviors through Weibull analysis of dwell time", SIGIR | cited | `extension/engine/behavior.js` |
| **scroll-attention** | 57% of viewing time is in the first screen, 74% within the first two. | Time on a page is spread over screens with that falloff. | study | Nielsen Norman Group (2018), "Scrolling and attention" | cited | `extension/engine/behavior.js` |

## Volume

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **pacing** | Spec starting pacing. | 2-6 sessions per persona per day; 2-15 pages per session; 30% chance of following one more link, at most 2 deep; caps of 15 searches per persona and 60 total per day. | tuning | _none_ | n/a | `extension/engine/behavior.js`, `extension/engine/behavior.js` |

## Timing

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **time-of-day** | Reading has strong time-of-day rhythms that differ by topic. | Each persona has wake, sleep and work hours; topics carry a part of the day and are favoured then. | tuning | Piccardi et al. (2024), "Curious Rhythms", ICWSM | cited | `extension/engine/personas.js` |
| **no-fixed-timers** | Periodic timing marks automated search traffic. | Session times drawn per day; each start delayed a random 0-20 s after the once-a-minute check. | tuning | Buehrer, Stokes & Chellapilla (2008), "A large-scale study of automated web search traffic", AIRWeb | cited | `extension/runtime/engine.js` |

## Storylines

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **storyline-loops**<br>The study gives the loop structure, not rates. Rates are ours. | People loop between exploring and evaluating, go back after second thoughts, and often drop a plan (the messy middle). | Stage transitions: broad -> narrow .55 / repeat .25 / abandon .20; narrow -> decision .35 / broad .30 / repeat .20 / abandon .15; decision -> finish .60 / narrow .30 / abandon .10; storylines capped at 120 days. | tuning | Rennie, Protheroe, Charron & Breatnach (2020), "Decoding Decisions: Making sense of the messy middle", Think with Google / The Behavioural Architects | cited | `extension/data/arcs.json` |

## Detection resistance

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **wording-per-install**<br>Rule C5. Currently above target. | Detectors that knew TrackMeNot's query sources raised precision from 62% to 87%; a fixed URL list was trivially detected. | Per-install wording style (synonyms, dropped words, shorter forms, questions, place names). Two installs share 9-14% of exact queries over 30 days; target under 5%. | derived | Petit et al. (2016), SimAttack; Zhang et al. (2022), Harpo, NDSS | cited | `extension/engine/personas.js`, `extension/engine/planner.js` |
| **gradual-onset** | A profile that changes overnight stands out. | Noise starts at 25% of the chosen volume and ramps to 100% over 14-28 days, drawn per install. | assumption | Elsewise detection research review, rule P3 | n/a | `extension/runtime/engine.js` |
| **visible-only-input**<br>Red team round 1, finding 7. A logical constraint, not a study. | A person cannot type into or click a page that is hidden (minimized window or background tab). | Real input is used only when the page reports document.visibilityState 'visible'; otherwise the normal method. | tuning | _none_ | n/a | `extension/content/page.js` |
| **history-cleaning-off**<br>Red team round 1, finding 1. Pending Alex's choice on the decision card. | Chrome history deletions made through the extension API apply to synced data as well as local data. | History cleaning is off by default; installs from before are switched off once, with a log entry. | derived | [Chromium extensions group, "Upcoming changes to the chrome.history API" (Chrome DevRel answer: removals affect on-device and remote copies)](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/lBpRw_Te4tw/m/jwRxMBBaAAAJ) | checked 2026-12-05 | `extension/runtime/store.js` |
| **quiet-before-typing**<br>Red team finding 9; Alex agreed 2026-12-05. Only typing waits; sessions keep their pace. Idle time via X11 XScreenSaver, GNOME Mutter IdleMonitor, or Windows GetLastInputInfo. | One person can't type in two places at once; overlapping keystroke streams on one account mark one of them as not the user. | Before a persona types a search, it waits until the user has not touched keyboard or mouse for 3 s (checked again after each wait, up to 60 s). Unknown idle time (no background app, or a desktop that doesn't report it) means no wait. | tuning | _none_ | n/a | `extension/runtime/engine.js`, `app/elsewise_app/idle.py` |
| **user-style-matching**<br>Only history from before installedAt is read, so Elsewise's own searches are never counted. Chrome keeps about 90 days of local history, so the blend leans on the population for light searchers. | An attacker with years of the user's own searches can train on them. In red team round 3 a detector trained on one real user's history separated persona searches by length, one-word share, capitals and question forms. | The extension measures four averages (one-word, lowercase, question share, mean words) from the user's own search URLs in local history from before install, never stored or sent, and blends them with the population (weight n/(n+60)). Refreshed every 30 days. | derived | [Elsewise red team round 3 (adversary harness vs one real Takeout history)](https://claude.ai/artifact/PFFbjwZfufrrF7KKAiyD2g) | n/a | `extension/engine/userStyle.js`, `extension/runtime/history.js` |

## Personas

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **population** | US adult age distribution and metro populations. | Persona ages and cities drawn from rounded Census figures. | study | US Census Bureau, American Community Survey 1-year, Table S0101 | cited | `extension/data/population.json` |

## Typing

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **typing-speed**<br>The study measured transcription typing of sentences, not search queries. | 168,960 typists: mean 51.56 WPM (SD 20.20); mean inter-key interval 238.66 ms (SD 111.60), floor ~60 ms. | Each persona's WPM drawn Normal(51.56, 20.2) within 20-120. Keydown-to-keydown intervals log-normal (sigma 0.45), mean 12000/WPM ms, floor 60 ms. | study | [Dhakal, Feit, Kristensson & Oulasvirta (2018), "Observations on Typing from 136 Million Keystrokes", CHI](https://www.pokristensson.com/pubs/DhakalEtAlCHI2018.pdf) | checked 2026-12-05 | `extension/engine/humanInput.js`, `extension/engine/humanInput.js` |
| **typing-errors-rollover**<br>Notice delay (250-700 ms) is a tuning default. | Slowest 10% (< ~26 WPM): 9.05% corrections, 1.78% uncorrected, 7.6% rollover. Fastest 10% (> ~78 WPM): 3.40%, 0.71%, 49.9%. Linear WPM-KSPC relation above ~30 WPM. | Slip, uncorrected and rollover rates interpolated linearly between the two groups by the persona's WPM. Slips are neighbouring keys, noticed after 250-700 ms and fixed with Backspace. | derived | [Dhakal et al. (2018), CHI](https://www.pokristensson.com/pubs/DhakalEtAlCHI2018.pdf) | checked 2026-12-05 | `extension/engine/humanInput.js` |
| **typing-pace-variation** | No within-person data in Dhakal et al. (between-person only). | Each typed query's pace varies log-normally (sigma 0.15) around the persona's usual speed. | assumption | _none_ | n/a | `extension/engine/humanInput.js` |
| **rushing-slips**<br>Direction from the literature; the exponent 2 is ours. Alex asked for faster typing to bring more mistakes (2026-12-05). | Speed-accuracy trade-off: going faster costs accuracy. | Slip rate multiplied by pace squared. | assumption | Wickelgren (1977), "Speed-accuracy tradeoff and information processing dynamics", Acta Psychologica 41 | cited | `extension/engine/humanInput.js` |
| **typos-left-in** | Roughly 10-15% of queries sent to search engines contain errors. | Share of a persona's searches sent with one typo left in: 12.5% average, scaled by its uncorrected-error rate relative to the average typist (1.167%), kept within 3-30%. Never on the first letter, never if it spells a blocked word. | derived | [Cucerzan & Brill (2004), "Spelling correction as an iterative process that exploits the collective knowledge of web users", EMNLP](https://microsoft.com/en-us/research/uploads/prod/2004/07/Cucerzan.pdf) | checked 2026-12-05 | `extension/engine/personas.js` |
| **typo-kinds**<br>The four kinds are from the study; the shares are ours (substitutions first, as the most common error in Dhakal et al.). | About 80% of misspellings are one of four single edits: wrong letter, missing letter, extra letter, two letters swapped. | Kinds: neighbouring key 40%, letter left out 25%, swapped 20%, doubled 15%. | tuning | Damerau (1964), "A technique for computer detection and correction of spelling errors", CACM 7(3) | cited | `extension/engine/behavior.js` |
| **key-hold** | Key hold times in keystroke-dynamics benchmark data. | Log-normal, median 95 ms (sigma 0.25), capped at 250 ms; with rollover the hold extends past the next keydown. | tuning | Killourhy & Maxion (2009), "Comparing anomaly-detection algorithms for keystroke dynamics", DSN | cited | `extension/engine/humanInput.js` |

## Pointer

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **pointer-time** | Fitts' law for mouse pointing: MT = a + b log2(D/W + 1), a = 230 ms, b = 166 ms/bit. | Same, with +/-15% jitter. | study | MacKenzie (1992), "Fitts' law as a research and design tool in human-computer interaction", Human-Computer Interaction 7(1) | cited | `extension/engine/humanInput.js` |
| **pointer-path**<br>Curvature (0.12) and tremor size are tuning defaults. | Arm movements follow a minimum-jerk (bell-shaped) speed profile. | Minimum-jerk profile on a gently curved path, ~60 Hz samples, sub-pixel tremor. | study | Flash & Hogan (1985), "The coordination of arm movements", J. Neuroscience 5(7) | cited | `extension/engine/humanInput.js` |
| **pointer-correction** | Aimed movements end with a corrective sub-movement after a primary movement that lands short or long. | Primary movement off by ~7%, then a correction in 70% of moves. | tuning | Meyer et al. (1988), "Optimality in human motor performance", Psychological Review 95(3) | cited | `extension/engine/humanInput.js` |
| **wheel**<br>Needs a published source or our own recordings. | Typical mouse-wheel behaviour. | 100 px notches in flicks of 2-5, 35-110 ms apart, with rests between flicks. | assumption | _none_ | n/a | `extension/engine/humanInput.js` |
| **reading-pointer**<br>Red team round 1, finding 8. The rates are ours; the study shows the pointer often follows reading. | People often move and rest the pointer near the text they are reading; it is not still for a whole page. | While reading in real-input mode: rest 1.5-7.5 s, then 45% of the time drift the pointer to a visible block of text. | assumption | Rodden, Fu, Aula & Spiro (2008), "Eye-mouse coordination patterns on web search results pages", CHI EA | cited | `extension/content/page.js` |

## Measurement

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **metric-m1-target** | Headline success metric. | Real-interest share (M1) at 30% or less, or half of day 0, by day 60. | proposal | Elsewise design spec v0.1, accepted by Alex 2026-12-05 | n/a | `docs/measurement.md` |
| **adversary-gate**<br>First-guess thresholds. Harness built 2026-12-05 (docs/adversary-harness.md); sanity checks pass, real-data runs need Alex's Takeout. A5 target (<5%) needs re-basing on the real cross-user share: 39% of persona searches appear in another install. | Published attacks caught obfuscation noise through incoherent fakes, copyable pools, unusual wording and machine timing. | Gate: detector AUC <= 0.60; <= 10% of persona activity caught at 1% false positives; real-cluster purity <= 0.60. Sanity: TrackMeNot-style fakes AUC > 0.90; real vs real 0.45-0.55. | proposal | Elsewise detection research review (Petit et al. 2016; Zhang et al. 2022; Peddinti & Saxena 2010) | n/a | `analysis/harness/harness.py` |

## Resource use

| What | Finding | Elsewise uses | Kind | Source | Verified | Code |
|---|---|---|---|---|---|---|
| **low-battery-rest**<br>Alex asked 2026-12-05 to use the portable laptop on battery; earlier it rested on any battery use. | Noise should not drain a laptop that is running low, but resting on any battery use stops it on portable laptops. | Rests only when unplugged and the battery is at or below 20% (Linux sysfs capacity, Windows BatteryLifePercent, macOS pmset). Unknown level means keep running. | tuning | _none_ | n/a | `app/elsewise_app/conditions.py` |

## To do

- Assumptions to test first: gradual-onset, typing-pace-variation, rushing-slips, wheel, reading-pointer, lowercase-searches, suggestion-rate.
- Cited but not yet re-read in the original: 21 of 42.

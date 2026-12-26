# Why Elsewise works the way it does

A running log of the big design choices, the problem behind each one, and the evidence, written so anyone (including whoever writes the website or store listing) can explain why Elsewise works this way.

**Adding an entry:** whenever a test result changes how Elsewise works, add a section in the same commit: the date, the problem, the evidence (numbers, not adjectives), the choice, and what's still unproven. Where it helps marketing, add a "safe to say today" line that only claims what a number backs.

Scores below come from the [adversary harness](adversary-harness.md): an AI judge reads a real person's search history with persona searches mixed in and tries to pick out the fakes. Youden's J is the share of fakes it catches minus the share of real searches it wrongly flags. 1.0 means every fake is caught, 0 means it is guessing. Our pass mark is 0.20 or lower. These are tests against our own judges, never against Google's or Meta's systems, so they show progress, not a guarantee. Elsewise never claims to be undetectable.

Every judged test, including the failures, is logged with its setting, code version, judge counts and the tells found in [test-results.md](test-results.md).

## 1. Persona searches are written by a small AI on your own computer (2026-12-05, in testing)

**Problem.** Template searches give themselves away. Each red-team round found another tell (no one-word searches, too many capitals, "best X for beginners", a year tacked on, cities the user doesn't live in), we fixed it, and the next judge found another. Templates follow a pattern, and a pattern can be learned and filtered out. If fake searches can be told apart, they can be thrown away and your real profile is untouched.

**Evidence.** Same simulated 90 days, same personas, sessions, timing and pages read. Only the search text changed (rounds 8 and 8b, [writer prototype](../analysis/harness/writer/README.md)):

| Who wrote the searches | Judge 1 (spot the fakes) | Judge 2, never used for tuning (build an ad profile) | Share of the ad profile from personas |
|---|---|---|---|
| Templates (best version) | J 0.95 | J 0.93 | 6% |
| A language model, from the same session outline (round 8 set) | J -0.06 (flagged 5 real searches, 0 fake); -0.06 and -0.05 when re-judged | J 0.00 | 62% |
| The same large model, a fresh set written the same way (round 15) | J 0.95 and 0.97 | J 0.93 | 0% |
| The small on-device model (Qwen 3.5 4B, rounds 10-14) | J 0.86 to 0.97 | J -0.12, -0.02, 0.10 (passes every time) | 45 to 61% |

Across rounds 5 to 8, templates scored 0.90 to 0.98 whatever we changed: topics, wording rules, names, even using the user's own topics.

**Why on your computer, not a cloud AI.**
- Your searches never leave your computer. The writer sees the persona (age and stage of life, never a name), the interest, names read on earlier pages, the persona's own earlier searches and five averages about your style. Never your searches.
- A cloud service would defeat the purpose: the company running it would hold an exact list of which searches in your history are fake, tied to your account or address. That list must not exist anywhere.
- No account, no subscription, no per-search cost. The model is free and open (Apache-2.0), works offline, and keeps working if we disappear.
- Nothing else to install: no Ollama. Elsewise downloads the model and llama.cpp once from pinned addresses, checks each against a fixed SHA-256 checksum, runs them at the lowest priority on at most half the cores, only on 127.0.0.1, and stops them after each batch.

**Cost on a normal laptop** (first benchmark, 2026-12-06: a 4-core 2020 Intel laptop, 16 GB, integrated graphics, CPU only, 31 sessions written twice per model):

| Model | Download (once) | Per session | Memory while writing | 31 sessions |
|---|---|---|---|---|
| Qwen 3.5 0.8B | 0.5 GB | 1.2-1.3 s | about 1.1 GB | about 40 s |
| Qwen 3.5 2B | 1.3 GB | 2.1-2.2 s | about 2.0 GB | 65-70 s |
| Qwen 3.5 4B (laptop run 4) | 3.0 GB | about 10 s | about 4.9 GB | about 5 min |

**Still unproven.** The judged writer was a large model. In the first benchmark the small models made visible mistakes (the 0.8B wrote URLs, the 2B put the persona's name in searches or wrote "best X for beginners", both sometimes returned nothing), so the prompt now hides names, shows the style once, rules out URL characters and filters what slips through. In the next test (round 9) the small models still failed the judge (J 0.97): they wrote 3.6 to 3.9 words of shopping phrases ("best road bike under 500") for an owner who types 1.4 words, mostly names, while the large model wrote 1.5 words, mostly names. Forcing a word limit made the model glue words together, so for people who type short searches the writer now asks the model for the names of the things looked up, which small models know well. In round 10 the 4B with that prompt passed the held-out ad-profile judge for the first time (J -0.12; 59% of the profile it built came from personas, up from 0%), but the stricter judge, told that searches had been added, still caught about 90% (J 0.86 and 0.92). Its tells: a generic word for the hobby followed by brand names, products a year or two old, a few made-up names, and typing with no typos. So the writer now drops searches made only of the interest's own words, offers the names the persona read on pages as current ones and tops up short answers with them, and written searches get the same kept typos and quick retypes as template ones. Round 11 with those changes: the held-out judge passed again (J -0.02, 61% of the profile from personas), the strict judge did not improve (0.87 and 0.97). To check that the strict judge can be beaten at all, we re-ran it on the round 8 large-model searches: it passed again (J -0.06) with the same topics, timing and volume, so the gap is only in the wording: the small model writes the same stock list for every persona that shares an interest, lists rival brands in a row, and invents some names. Next: the writer sees what other personas already searched on the interest and picks different things, and a bigger model and another model family are being tried. Rounds 12 to 14: a bigger model of the same family (9B, too heavy for a normal laptop anyway) scored no better (0.95); dropping names the model itself was unsure of and gluings like "prusaforge" helped a little (0.93); letting a persona switch mid-session to a name it just read on a page helped most (0.86 to 0.88), because real pages carry real, current names. Still well short of the 0.20 pass mark. One simulated install, one run per judge, and writer and judges from the same model family so far. The shipped app has no model pinned, so it uses templates until a small model passes.

**Correction (round 15, 2026-12-06).** The round 8 pass did not reproduce. A fresh set written by the same large model from the same outline and instructions failed both judges (strict 0.95 and 0.97, ad profile 0.93 with none of the profile from personas). The round 8 set still passes when re-judged, so it was one lucky sample, not a property of large models. The judges also behave in an all-or-nothing way: once a judge decides the hobbies are someone else's it flags nearly all of them, and once it decides they are the owner's it flags almost none, so one run per condition is not enough. On these tests the small on-device writer is now level with or better than a fresh large-model set, and it is the only writer that passes the ad-profile judge every time. What still gives the fakes away to the strict judge is what they are about and when they start (hobbies with no trace in the owner's earlier history, a jump in daily activity), not who writes them. The next work is persona interests and pacing, not a bigger model.

**Round 16 (2026-12-06): typos are not the answer, and single passes mislead.** One laptop run of the newest writer passed the strict judge three times (J 0.17, 0.19, 0.07) while the other failed (0.56, 0.65), and swapping only the random typo draws seemed to flip them. Fair re-tests did not hold that up: with typos stripped from both the owner's searches and the fakes, 0 of 4 judges passed (0.20 to 0.79); with fake typos capped at the owner's own rate, 0 of 4 passed (0.22 to 0.94); five more typing draws passed 1 of 5. Written searches now get typos at most at the user's own rate, measured on their device (never above it), only so they are no tidier or messier than the user. What the strict judge keys on, every time: hobbies with no root in the owner's past, a jump in volume at install, sessions that run through brand after brand like a buyer's guide, round start times, and nothing late at night. Style comes only from what the app itself reads (the browser's own recent history); a light browser history means the app falls back to population defaults, and tests now cover that case.

**Round 17 (2026-12-06): starting as you works; a year of history still shows you.** Personas that begin on the user's own interests and drift away cut the strict judge's score from 0.81-0.87 (caught nearly every time) to 0.18-0.28, with 2 of 4 judges passing, the first passes on fair tests. A new analyst judge plays the person who buys the data and asks for the person's true interests. Over the 90 days Elsewise ran, the real interests did not stand out in 6 of 6 tries (at most 2 of the analyst's top 5 were real). Given a full year of the owner's own history against those 90 days, it found the owner every time: a year of you outweighs three months of noise, which is why interests drift slowly over months rather than everything happening at once. A brand-new user with almost no history is still easy to spot, and that is the next thing to fix.

**Round 18 (2026-12-06): how much should be fake? Not less.** The fake share is the dial between hiding fakes and masking the real interests, so we swept it instead of guessing (fake share = persona searches over all searches in the 90 days; 4 to 8 fresh judges per point; the strict judge saw a full year of history, the analyst the 90 days):

| Fake share | Fakes hidden from the strict judge | Real interests masked from the analyst |
|---|---|---|
| 15% | 3 of 6 | 0 of 6 |
| 30% | 4 of 6 | 1 of 6 |
| 40-50% | 8 of 8 | 2 of 6 |
| 57-67% | 6 of 8 | 4 of 6 |
| 73% | 2 of 4 | 2 of 2 |

A few fake searches stand out more, not less, and can't hide anything: with 15% fake the analyst read the real interests every time. Masking starts at about half fake. The round 17 "6 of 6" was at 73% and scored kindly; the analyst is now scored as the attacker would want (an interest counts as found when the owner's searches are a real part of its evidence, even if fakes outnumber them). At every share the strict judges caught the same slip: one- or two-word searches made of everyday words ("backpack", "campsite", "racing") where a person who types short searches types names. The writer now drops those (a word list from the en_US spelling dictionary, names excluded), keeps repeats at the user's own rate, drops names glued together ("modely") and reads only the model's first answer. The sweep also turned up a gap between the simulator and the product: the product dropped any persona interest that showed in the day-0 ad profile, which quietly removed the start-as-you step for exactly the interests that matter (the simulator has no ad profile, so tests never saw it). Own-start interests are now kept and fade out on their own. No setting passes both tests yet; 50 to 67% fake is the band to beat.

**Safe to say today:** "In our tests, when an AI built an ad profile from a search history with Elsewise's searches mixed in, about half of the interests it inferred came from Elsewise's personas (45 to 61%, against 6% for template-generated searches). Elsewise writes them with a small AI that runs entirely on your computer, so your searches never leave it and nobody else holds the list of fake ones."

**Not yet safe to say:** that a careful reviewer who knows fake searches were added can't find them (the strict judge still can), that the shipped product passes, or anything based on the round 8 result alone.

## 2. Noise lives inside your real browser, not a separate one

**Problem.** Noise from a separate browser or device builds a separate profile. Your real profile stays clean and readable.

**Choice.** Elsewise runs in your own browser profile and signed-in identity, so persona activity lands in the same profile that ad companies keep on you.

## 3. Personas are other versions of you, not strangers

**Problem.** A general AI chat, given nothing but a history file, spotted all five day-one persona searches and said "someone else is using your account" (round 5). Random people with random lives don't fit one account.

**Choice.** Personas share your region and life stage, with interests near, a bit further from, and now and then far from your own. They're plausible alternative selves (see [research register](research-register.md), "alternative-selves").

**Then they start as you and drift (round 16).** The fair judges kept naming the same tell: persona hobbies with no root in the owner's past. So each new persona now begins on one or two of your own interests, read on your computer, and lets them fade over three to eight weeks while its own interests grow in. Your real profile is already established, so reinforcing it at first costs little; the goal is to move it slowly toward smeared data, not to jump. Installs made before this get their personas replaced once.

**A wider interest list, from a public standard (round 17).** With only 50 hand-picked topics, many people's interests had nothing nearby to start from; there was nothing for security or privacy at all, for example. The list now has 125 topics, each tagged with its nearest category in the IAB Tech Lab Content Taxonomy 3.1, the public list ad platforms use to label content. Topics were picked to cover the taxonomy's everyday branches, not to fit any one person, and broad words like "software" or "tickets" no longer count as a sign of your interest.

## 4. Interests grow from each other and develop over weeks

**Problem.** A new unrelated topic every session reads as noise. Real people go deep on a few things, and new interests grow out of old ones.

**Choice.** Each new interest grows from an existing one along a chain of plausible steps, persists with depth for weeks, and ramps in gradually.

## 5. Personas search for names they just read

**Problem.** Generic searches ("running shoes") stay generic. Real people search for the specific product, place or person they just read about.

**Evidence.** In search logs, 43% of the words people add to a search appeared earlier on a page or results page (Eickhoff, Dungs & Tran, SIGIR 2015).

**Choice.** Personas remember names from the pages they read and use them in later searches.

## 6. Volume starts at your own rate and grows slowly

**Problem.** Jumping to 20 searches a day on install day let the judge simply cut the history at that date (J 0.98, round 5).

**Choice.** "Natural" volume starts at your own search rate and grows to about 3 times it over 3 months, with bursty days like a real person's.

## 7. Noise stays in your browser history

**Problem.** Deleting noise from history sounds tidy, but with Chrome Sync on, the deletions reach your Google account and mark exactly which visits were noise (red team round 1).

**Choice.** History cleaning is off by default.

## 8. Personas keep their own schedule

**Choice.** Personas run at their own pace whatever you're doing. If they slowed down while you were active, their timing would depend on yours, which is a pattern in itself.

## 9. Lines Elsewise won't cross

No ad clicks (that's ad fraud), no purchases, sign-ups or form filling, no solving CAPTCHAs (it stops instead), no IP or fingerprint spoofing, and no tuning against Google's, Meta's or anyone's live detection systems. See [legal and safety](guardrails.md).

## 10. It measures itself, automatically

**Choice.** The extension reads your Google and Meta ad-profile pages on day 0 and then weekly, and reports how much of your profile still reflects your real interests. You never collect data by hand.

## 11. Every behaviour number has a source

**Choice.** Every timing, rate and probability is logged with its study, or marked as our own assumption, in the [research register](research-register.md). The tests fail if a number in the code has no entry.

## 12. The judges get harder every time we pass

**Problem.** Ad companies keep looking for new patterns, so passing one test once means little.

**Choice.** A ladder of judges, each seeing more: search text and times, then clicks, dwell time and sites, then months-long patterns, then a classifier trained on many installs. One or two judges are held out and never used for tuning, so we can't overfit the test (round 8b).

## 13. About half of your searches are fake, not 15%

**Problem.** It feels safer to add only a little noise. But a few fake searches among many real ones are easy to spot and do nothing to hide what you care about.

**Evidence.** Round 18 sweep (section 1): at 15% fake, judges still caught the fakes half the time and an analyst read the real interests every time. Masking only starts at about half fake, and at three quarters the fakes get easier to spot again.

**Choice.** Aim for roughly half to two thirds of searches being persona searches once the ramp is done, inside one daily activity budget sized from your own browsing (so total use stays close to a normal person's). The exact point is set by the ship gate: the share where both the strict judge and the analyst pass on repeat runs.

## 14. The writer only runs while it writes

**Problem.** A 4B-parameter model needs about 5 GB of memory while it writes, far above the 600 MB the first spec allowed for Elsewise as a whole.

**Choice.** Alex accepted a model of about 3 GB on disk (2026-12-06). The model server starts for one batch of sessions, at the lowest priority on at most 4 cores, and stops when the batch is done, so the memory is used for a few minutes at a time, not all day. The resource target (M7) is now: the background app and extension under 600 MB while idle; up to about 5 GB for the minutes a batch is being written; data under 1 GB a day.

## 15. Personas can search anything believable, with four exceptions

**Problem.** The first blocklist kept personas away from health, religion, politics, dating, money trouble, legal topics, gambling and hunting. Real people search all of these, so a profile that never touches them looks curated, and an analyst learns that whatever sensitive topics appear must be yours.

**Choice.** Alex decided (2026-12-06) that anything believable is on the table and realism is the only filter. The list now keeps only what could be illegal (piracy, counterfeits, hard drugs), what could put the account into a keyword warrant or a crisis flag (explosives, extremism, self-harm), and adult content (the noise window is visible by default and the history syncs to the account). Street addresses are always blocked, so a persona never searches where a real person lives (threat map round 2). Your own extra words in Settings still apply.

## 16. A persona looks at one thing per sitting, perhaps with one rival

**Problem.** The small writer model tends to answer with a list of competing brands (four fitness watches, four course sites, three travel sites), and those got typed one after another in one sitting.

**Evidence.** Round 19, fresh personas and a 12-month run at two-thirds fake share: strict judges named these rival lists as the clearest sign of a generator, and analyst judges took narrowing chains (a car model, then the same model's new year, then a review of it) as a real person researching. The same judges also caught bare dictionary words that slipped past a word list holding only word stems, and answers where the model got stuck repeating itself.

**Choice.** A written sitting keeps one thing and at most one rival; a search joins a thing when it shares a name word with it, and anything further is left out, so the sitting is shorter. The everyday-word list now has every word form, and a stuck answer is thrown away and written again.

## 17. Two personas, not four (2026-12-06, round 21)

**Problem.** The first spec ran 3 to 6 personas (default 4) on the idea that more storylines make more confusion. All personas share one daily budget, so every extra persona means fewer searches for each one. Alex asked for every mixing variable to be measured instead of guessed.

**Evidence.** Round 21 sweep: two-thirds fake share, 90 days, searches written by the on-device model, a strict judge (spot the fakes) and an analyst judge (name the real interests), volunteer-style and new-user styles, several persona draws each:

| Personas | Hide (strict judge passes) | Mask (analyst misses the real interests) |
|---|---|---|
| 8 to 10 | 7 of 8 | 2 of 8 |
| 3 to 6 (old default) | 7 of 8 | 3 of 8 |
| exactly 1 | 9 of 12 | 7 of 12 |
| exactly 2 | 12 of 12 | 9 of 12 |

Hiding holds at every count. Masking gets worse with each persona added: each fake interest gets a few searches and then stops, and the analyst sets thin interests aside as decoys while the real ones keep coming back. With 2, each persona searches at about your own rate and its interests come back over weeks. A single persona can't fill the budget (about a quarter fewer searches), runs out of new things to search on a narrow theme, and once had its new themes flagged for "all showing up at once".

**Choice.** 2 personas by default. Settings still offers 1 to 6, with a note that 2 tested best. Installs on the old default of 4 move to 2 once. Drift speed and persona lifetime are tested next, at 2.

**Still unproven.** Mask is 9 of 12, just short of the ship gate's 4 of 5. Two-persona runs on a 12-month view come with the lifetime test.

**Safe to say today:** "In our tests, two well-developed alternative selves hid real interests better than four or more thin ones."

## 18. Normal drift and 2 to 9 month lifetimes (2026-12-06, round 22)

**Problem.** Two settings shape how personas change over a year: how fast their interests drift, and how long each persona lives before a new one takes over. Both were first guesses. Alex asked for each to be tested on a 12-month view, one at a time, so the results can't get tangled.

**Evidence.** Round 22 froze the code, reran the current settings as a baseline, and changed one thing per arm. 2 personas, two-thirds fake share, a full year, volunteer-style and new-user styles, two persona draws each, 16 judges per arm:

| Setting | Hide (strict judge passes) | Mask (analyst misses the real interests) |
|---|---|---|
| Normal drift, lifetime 60-270 days (current) | 6 of 8 | 4 of 8 |
| Half-speed drift | 4 of 8 | 2 of 8 |
| Lifetime 30-90 days | 5 of 8 | 1 of 8 |
| Lifetime 400-600 days | 4 of 8 | 0 of 8 |

At 90 days drift speed made no clear difference (round 21). Over a year, personas that never retire did worst: their interests settle into a fixed set, and the analyst sets that set aside and finds the owner. Personas that retire every one to three months did badly too, because their themes come and go too quickly to look like anyone's real interests.

**Choice.** Keep normal drift and a lifetime of 60 to 270 days. Both are unchanged from before; now they're backed by a test.

**Still unproven.** Over a year, mask is 4 of 8, short of the ship gate's 4 of 5. Judges still recognise stock life events (weddings, remodels, home buying) as decoy material, and spot themes that stop dead while real interests keep coming back. Those are the next fixes.

**Safe to say today:** "We tested how fast fake interests should change and how long each alternative self should last over a full year, and kept the settings that hid real interests best."

## 19. Life events stay (2026-12-06, round 23)

**Problem.** Over a year, each account's personas lived through about ten life events (moving, a wedding, buying a home, a new dog, going back to school). Round 22's judges named these stock storylines as decoy material in almost every explanation, so they looked like the next thing to cut.

**Evidence.** Round 23 changed only that, on a frozen commit, against the same baseline: no cap hid 6 of 8 and masked 4 of 8; at most 2 a year hid 4 of 8 and masked 4 of 8; none hid only 2 of 8 and masked 3 of 8. Without storylines the strict judges caught the fakes almost every time.

**Choice.** No cap. Storylines give fake interests the depth of a person doing something (looking, narrowing down, deciding), and that matters more than the judges' complaint about which storylines they were.

**Lesson.** What a judge names as suspicious is a lead, not a fix: we test each change before it ships, because the obvious fix can make things worse.

## 20. Moving stays local (2026-12-07, round 25)

**Problem.** One of the storylines a persona can live is a move. As first built, it named a city anywhere in the US: "living in Denver", "Dallas apartments". Elsewise doesn't know where you live, so the destination often sat far from where the rest of your history places you. In round 24 about a third of the judges (10 of 32) said a far-off move, or homes and schools in another state, clashed with the owner's life.

**Evidence.** Round 25 changed only that, on a frozen commit, against the same baseline (12-month view, two-thirds fake share, 4 persona draws for each of two user styles, 32 judges per setting):

| Moving storyline | Hide (strict judge passes) | Mask (analyst misses the real interests) |
|---|---|---|
| A named city anywhere (before) | 10 of 16 | 4 of 16 |
| A bigger place nearby, no place named (now) | 13 of 16 | 6 of 16 |

Judges who named a place clash dropped from about 8 to 1.

**Choice.** A persona who moves now looks for a bigger place nearby: apartment and moving sites, local movers, a change of address. It names no city, and the search engine fills in local results from your own connection, the same way it would for you.

**Safe to say today:** "Fake moves stay local, so they never point to a city you've never lived near."

## 21. No re-finds for now (2026-12-07, round 26)

**Problem.** Real people search for the same few things again: a site they use, a product they're still thinking about. Since round 20 personas did the same now and then, at no more than your own repeat rate. But the year-long tests from round 21 on had re-finds switched off, so the shipped setting hadn't been tested on a full year.

**Evidence.** Round 26 compared the two with everything else identical, the same simulated year and the same written searches (32 judges each). Hiding was the same (13 of 16 both). Masking was no better with re-finds (5 of 16 against 6 of 16) and worse on the stricter rule (4 of 16 against 8 of 16).

**Choice.** Re-finds are off. The shipped settings are the ones the year-long tests passed with. The code stays, so a later round can try it again in a different form.

**Lesson.** A behaviour from a study can be right about people and still not help the disguise. We keep only what the judges show helps.

## 22. Your style is read once (2026-12-07, round 29)

**Problem.** Elsewise reads how you search (wording, pace, hours, topics) from your own history and re-read it every 30 days. Chrome keeps about 90 days, so after three months the re-read saw only your searches since install, and a quiet spell made it fall back to defaults: three fake searches a day while you were silent, and a stranger's wording. Every year-long test so far had used the style read on day one.

**Evidence.** Round 29 tested the re-read as the app did it (with the quiet-spell flaw fixed and pace held). For the light-searching test user, the strict judges caught the fakes 8 times out of 8, against 9 out of 16 for the day-one style, and the analyst found the real interests every time. The day-one style's prompts were judged twice to measure judge noise: 5 of 8 passed the first time, 2 of 8 the second.

**Choice.** A style value, once measured, is kept. A re-read only fills in what was never measured, such as the pace for a fresh browser with no history yet. Personas keep their own pace whatever you do.

**Lesson.** Matching the user more closely month by month did not help the disguise. A steady, consistent set of alternative selves did better than personas that chase the user's latest habits.

## 23. Personas keep their own pace (2026-12-07, round 30)

**Problem.** The real person in our tests searched in bursts and went quiet for months, while the personas kept a steady pace. Our gap finder ranked this the biggest difference between real and fake: over half the fake searches fell in months the person was nearly silent.

**Evidence.** Round 30 let the fake amount follow the user's own last two weeks. That closed the gap (fakes in quiet months fell from 57% to 33% and 18%, and the monthly pattern matched almost exactly), but the judges did no better: the light-searching test user hid 0 of 8 times, against 7 of 16 at the personas' own pace, and the new-user test masked 0 of 4 times, against 3 of 4.

**Choice.** Personas keep their own pace, whatever you do. That was Alex's rule from the start, and now it has evidence behind it.

**Lesson.** The biggest measurable gap isn't always the one judges use. Packing the fakes into the same weeks as the real searches put them side by side, where their different texture was easier to see.

## 24. Personas leave half-typed searches too (2026-12-07, round 31)

**Problem.** Real search histories hold a few searches that are just the first letters of a site, sent before autocomplete finished. Judges kept pointing to them as proof that a line was the real person's, and our fakes had none.

**Evidence.** Round 31 let personas leave such a search now and then, at the user's own measured share (about 9% for our light-searching test user). The strict judges then failed to find the fakes in 8 of 8 tries, against 7 of 16 without, and several of them called a persona topic real because it had half-typed starts in it. Analyst judges missed the person's true interests 4 of 8 times, against 1 of 8.

**Choice.** Elsewise measures your own share of half-typed searches on your computer and copies it, cut from sites and names each persona actually uses. If it can't measure yours, personas leave none.

**Lesson.** Small human slips weigh more with a reader than big statistics. The fakes became believable when they made the same small mistakes the real person makes, at the same rate.


## 25. The writer copies your own numbers, not a blend (2026-12-07, round 35)

**Problem.** When it has only a little of your history, Elsewise blends your typing habits with population averages before it types. The app was also handing that blend to the on-device writer. Every writer run we had judged used your own numbers instead, so the app wasn't quite doing what had passed.

**Evidence.** Round 35 gave the writer the blend, as the app had been doing. For a light, mostly lowercase searcher, the only real change was capitals: 8% of persona searches started with a capital letter instead of 3%. Strict judges then found the fakes in 3 of 8 tries, against 0 of 8 with the user's own numbers. One judge pointed to lone, capitalised everyday words as fakes.

**Choice.** The writer gets the habits Elsewise measured on your computer, as measured. Population averages fill in only what it couldn't measure. Typing still uses the blend, which was part of every judged run.

**Lesson.** Test what ships, byte for byte. A small difference between the test bench and the app can decide a result.

## 26. Personas have a job (2026-12-14, round 40)

**Problem.** People who study a search history to find the real person behind it kept finding our test user through their work searches, in weekday bursts. Elsewise's personas had hobbies and shopping but no working life, and they even searched less during work hours. Eight small changes to timing, wording and recurrence (rounds 31-39) never moved this.

**Evidence.** Round 40 gave each employed persona one steady job, picked in proportion to how many Americans work in each field, with some of its weekday sittings in work hours about that job. Analyst judges then missed the person's true interests 6 of 8 times, against 4 of 8 before. On average only 1 of their top 5 "true interests" was real, against 2.5, and in several runs a persona's work was ranked as the person's real work. Strict judges still missed the fakes in 5 of 7 tries, against 23 of 24; the misses came from one persona draw.

**Choice.** Personas have jobs. A persona keeps its job for life and hands it to the persona that replaces it, so a history shows a couple of plausible working lives, not one.

**Lesson.** Masking a person means giving the reader more than one believable version of the part of life they look at first. For an analyst that's work, not hobbies.

## 27. Fake searches start where yours do (2026-12-15, threat map)

**Problem.** Elsewise keeps one browser window open for its personas. Google can't see that window, but it can see how each search arrives. Every fake search started either on the engine's home page, typed into its box, or as a bare results address. Most people start searches in the address bar, which marks the results address as coming from the browser itself. The window was also always 1180 by 820 pixels, a size results pages can read, the same in every sitting and unlike the owner's own window. A search engine that noticed could treat the fake searches as a second person on the account and keep them out of the owner's profile, which defeats the point.

**Evidence.** Chrome gives extensions a search call that uses the browser's default engine, but it can't copy a search typed into the address bar. Chrome adds its own typing stats to those addresses and asks for suggestions as each key is typed. Extensions can't type there, and the call gives the address of a right-click or pasted search instead (tried on 2026-12-15). Few people start on the engine's own site: in the US antitrust case, Google got under 5% of its searches on iPhones and about 10% on Android from people who went to google.com directly. Each person's own search history shows which way they usually start, because the results addresses carry these marks. No judge sees this (they read searches and times), so this is a design choice, not a test result.

**Choice.** A persona's search starts the closest way Elsewise can copy. It counts, on your computer, your own right-click and pasted searches, your searches typed in the address bar, and your searches on the engine's home page. It copies the right-click and pasted ones with the browser's search call. The rest it types on the engine's home page, which at least sends real keystrokes and suggestion requests the way the address bar does. With little history it assumes right-click and pasted searches are few. With no way to type, it always uses the browser's call instead of a bare results address. Only personas whose engine is your browser's default start this way; the others search their own engine directly. A search typed into Chrome's address bar can't be copied by any extension, so someone with the full search addresses could still tell most fake searches from yours. The window opens at the size of your own browser window and follows it when a sitting starts. It stays visible by default, behind your other windows: a minimized window's pages tell sites nobody can see them. You can still hide it, with a warning that this slightly weakens your cover; while hidden, personas keep searching and opening pages but don't type, scroll or click.

**Lesson.** Hiding a person also means hiding the machinery. A detail no analyst reads, like how a search arrives or a window's size, can still mark every fake search the same way.

## 28. Personas keep everyday accounts, but only believable ones (2026-12-17, round 44 and threat map round 12)

**Problem.** Analyst judges kept picking out our test user by signs of a lived-in life. One of them was a sitting that went to several of the person's own account sites in a row: bank, card, phone bill. Personas had hobbies, storylines and jobs, but no bank and no bills.

**Evidence.** Round 44 gave each persona a few everyday accounts, owned at US adult rates (a bank for 96% of households, a credit card for 82% of adults, streaming and payment apps at their surveyed shares), and had about a tenth of its searches go to them, the way people search a site's name to get there. Analysts then missed the person's true interests 3 of 7 times, against 1 of 8 before, and strict judges still missed the fakes 7 of 7 times. The threat map then found three ways this could give the noise away to someone who holds more than the search history: a persona's home internet provider can only contradict the provider of the address every search comes from; a regional bank with no branches where you live doesn't fit; and a search for a site's name that never opens the site isn't how people use those searches.

**Choice.** Account checks stay off in the app until they pass a re-check. Home internet is gone. A regional bank is picked only by a persona who lives where it has branches, and since we have no sourced branch maps yet, personas use national and online banks only. In the app a check opens the site it searched for from the results and leaves after a look, without following any link or touching anything. It never opens a sign-in address: the guardrails that keep the noise away from your accounts refuse any link with "login" or "sign-in" in it, so a check picks the site's first other result or none. And it never goes to a site you use yourself: once a day the app reads which of the listed sites are in your own browser history, leaving out the visits the noise tab made, and personas never pick those, so your saved passwords are never filled in for a persona. A retiring persona hands its accounts to the persona that replaces it.

**Lesson.** Account checks blur the search history, not your accounts. What really ties you to a bank is your transactions and your credit file, which no amount of searching changes.

## 29. Re-finds are back (2026-12-17, round 46)

**Problem.** Real people look up the same few things again: a site they use, a product they're still weighing. In the year-long view the judges read, our test user repeated an earlier search about one time in six, the personas about one in twenty. Analysts read repeats like that as a sign of a real, ongoing interest. Re-finds had been off since round 26 (entry 21), when they didn't help.

**Evidence.** Round 46 turned them back on, with everything else frozen and the same written searches as round 44. Strict judges still missed the fakes 7 of 7 times. Analysts missed the person's true interests 6 of 8 times, against 3 of 8 before, and ranked the real interests lower on average (rank score 0.54 against 0.63, where 0.5 is a coin toss). The gain was uneven: clear on two of the four simulated years, slightly worse on the other two.

**Choice.** Re-finds are on again: now and then a persona's sitting is one search it made days or weeks earlier, mostly a short name, never more often than you repeat your own searches.

**Lesson.** A setting that didn't help in one setup can help in another. Round 26's personas had no jobs or everyday accounts; with those, a persona that also comes back to its own searches looks more like one person's life.


## 30. You can pause one persona or turn a topic off, and neither went through the judges (2026-12-18, UI round 6)

**Problem.** People who have run Elsewise for a month or two asked for small controls, not just an on/off switch. Two kept coming up: "this persona's storyline is awkward right now, give it a break" and "I don't want anything about this topic in my history".

**Evidence.** None needed for the defaults: with no persona paused and no topic turned off, the engine takes the same paths and the same random draws as before. The year-long simulator run (seed 3, 25-34, 365 days, two personas) gives a byte-identical file before and after the change.

**Choice.** Pause one persona: it plans no sessions until you resume it, and still retires on schedule. The day's budget is shared, so the others pick up its share and each searches a little more. The Personas page says so, and you can't pause the last running persona (pause Elsewise instead). Not this topic: the topic and its ad labels join your real interests in the list personas stay away from, so no new interest or storyline picks it up and personas that already hold it drop it. It only steers away from a topic. There's no "more of this topic", because decoys the user picks would follow the user's own tastes.

**Lesson.** These are your choices, outside the defaults the judges test. Using them changes what the noise looks like in ways nobody has measured, so neither one went through a judge round.

## 31. Personas avoid a whole year of each other's searches (2026-12-19, round 61)

**Problem.** The test bench and the app remembered past fake searches differently. The bench made the writer drop any search a persona had already made on an interest that year, and any search another persona had made on it, retired personas included. The app avoided only the persona's own last 12 and the last 12 of the personas running at the time. All the judged rounds used the bench's rule, so the app was not the thing that passed them. The bench's rule also left a third of its sittings with nothing to search, which is why we tried the app's rule in the bench.

**Evidence.** We replayed round 54's saved writer answers without the model. Under the bench's old rule, the replay rebuilt all four write files byte for byte. Under the app's rule, empty sittings fell from 33% to 13%. But searches repeating another persona's earlier search rose from 2% to 21%: mostly short brand and product names that a retired persona had already looked up. Analysts found the person's true interests 8 times out of 8, against 4 of 8 for the same answers under the year-long rule.

**Choice.** The app now remembers every persona's searches per interest for a year, retired personas included (written.js `rememberYear`, at most 400 per persona and interest). The writer avoids all of them. The model is still shown only the last 12, and the bench keeps the year-long rule as its default. The searches stay on your device and drop off after a year (32 says what that means if someone copies your browser).

**Lesson.** The bench has to do what the app does, and the app has to do what passed the judges. When the two disagree, replay the saved answers both ways before deciding which one to change.

## 32. A week of detail, then totals (2026-12-19, threat map)

**Problem.** Elsewise kept a running record of what the personas did: every search with its words, address and exact time, every page read, pictures of pages, the ads they saw, and the address of every bot-check page (up to 3,000 log lines, 200 pictures and 5,000 ads, with no time limit). Infostealer malware copies whole browser profiles, history included, and stolen profiles end up in large breach compilations. Whoever holds such a copy could lay that record over your history and strip out every fake search: an answer key.

**Evidence.** The threat map (rounds 5 and 16). No judge round is needed: what the personas do doesn't change, only what Elsewise keeps about it afterwards. None of the views needs older detail: the Sessions view shows about the last 25 sessions, and the measurement reads 7 days of ads.

**Choice.** The activity log, page pictures, ads seen and bot-check pages keep their detail for 7 days (runtime/forget.js, checked at most once an hour). After that, search, page and session lines go, and the day's totals stay (sessions, searches, pages, minutes, bot checks). Persona changes, measurement notes and safety notes stay, without addresses and with the day only. Bot checks stay as a count for the safety record.

**What still stays longer, and why.** Three things still hold past searches word for word, because the personas need them to behave like people:

- each persona's searches of the last 90 days, so Elsewise never mistakes them for yours when it learns your style from your history, and so re-finds and repeats stay at a person's pace;
- the year of searches per interest that the writer avoids (31). Round 61 showed what a short memory does: the writer repeated other personas' searches, and analysts found the real interests 8 times out of 8;
- the personas themselves (interests, storylines, ages), and the day-0 picture of your ad profiles that every measurement compares against.

Hashing these lists wouldn't help: someone who also has your history can hash each of your searches and check it against them. So this change shrinks the answer key a stolen profile holds; it doesn't remove it. Full-disk encryption and a screen lock protect the rest (README, "Not covered"). The browser also keeps extension data in a small database that tidies itself over time, so a deleted line can stay on disk for a while.

**Lesson.** Keep only what a feature needs, for as long as it needs it, and say plainly what stays.


## 33. From one knob a round to a planned search, and long threads first (2026-12-20, plan B)

**Problem.** Rounds 59, 60 and 62 each changed one knob and waited about nine hours of writing and a day's judge budget for an answer. Masking stayed near a third of analyst runs, and each round could only say yes or no about one guess. That is slow, and with 4 analysts a round it can't tell a small gain from noise.

**Method.** We now follow a standard Design of Experiments sequence (screening, then a response surface, then confirmation). First, screen many planner knobs at once in simulation only: a 12-run Plackett-Burman design over 11 knobs, every run on the same 24 seeds, so the year-to-year noise cancels out of each comparison. The response is a judge-free score of the simulated year, fitted on 159 saved analyst answers: masking is better when the 5 biggest fake topics hold a small share of the fake searches, when many fake topics reach 8 searches, and when no single job dominates. Second, tune the knobs that matter around their best values in simulation. Third, spend real judge rounds only to confirm the best candidates against the pooled results of earlier rounds. Every judge round also checks the score, and if the score stops tracking the analysts we stop screening on it.

**First screen (simulation only, user A).** Flattening (round 62) moved the score far more than any other knob. One job per account, longer persona lives, fewer interests per persona, handing interests on at retirement and interests coming back all made it slightly worse; more storyline sittings made it slightly better. Other knobs barely moved it.

**What the score can't see.** The same review found that in 81% of failed answers, the analyst's top owner item was one long-running, low-key thread of the owner's: the same specific thing looked up again every so often across most of the year. Fake topics almost never look like that. So the next candidate gives the fakes that shape directly, and the score can't screen it: only judges can tell.

**Choice (research, off in the app).** Long threads (planner.js `THREADS`): the account keeps 3 threads on interests near the user's (never their own, none a living persona holds). Every 8-40 days a thread takes the place of one of the day's sittings, whichever persona sits then, and a thread lasts 240-480 days. The writer is told the person keeps coming back to the same exact things for a new detail, never something new to buy. In simulation the volume stays the same and the threads spread over 9-11 months. The bench keeps the replaced sittings' rows, marked, and drops them when it fills in the written searches, so every other sitting keeps its earlier written searches and only the visits need writing. All numbers are ours (research register, long-threads).

**Lesson.** A score fitted to past results can rank candidates, but it can only see what it was fitted on. When the judges keep pointing at a shape the score doesn't measure, build that shape and let the judges answer.

## 34. A thread sticks to one thing the person owns (2026-12-20, after rounds 63-64)

**Problem.** Long threads alone (round 63) masked no better than the kept setup, and with the 7% cap (round 64) they did worse. Reading the analysts' answers showed why the threads never had a fair test. The writer left a third of the visits empty: the model kept looking the same thing up again, which is what a thread is, and the no-repeat rule dropped it. The visits that were written wandered across rival products, named models that don't exist, and asked no questions. Threads on shows and books never reached an analyst's top five. Threads that stayed on one named product reached the top four.

**Choice (research, only with `THREADS` on).** A thread's topic is now one where people own a thing (gear, a car, a tool, a device, a pet), not a show, a book or a team. Its first visit picks one exact thing and looks it up by name; that becomes its anchor. Each later visit has one need: look the anchor up again, find one thing that goes with it (an update, a part, its app), ask how to do something with it, or find where its owners talk. A later search must name the anchor and may not invent a model number, and a visit with nothing usable looks the anchor up again instead of coming back empty. The split between needs is ours (research register, thread-anchor).

**Freeze v4 (before judging).** The first writes of round 65 showed the next failure: the anchor was often a site or an app ("reddit", an exercise app, an owners' club), and the small model echoed it, so whole threads were one name 9 to 15 times. The anchor must now be a product (brand and model), one name comes back only until it is a third of the thread's searches, and a visit with nothing new stays empty rather than repeat. Those writes were not judged. A second set at v4 showed two more gaps before judging: for a user who types one word, the two-word rule left half the visits of two draws empty, and the model's own product names were sometimes made up. So (v5, v6) a one-word name may start a thread when no two-word name comes, and a thread now starts from names the person already read about the thing they own, as real owners have, instead of a name the model invents.

**Why a repeat is fine here.** Elsewhere the writer avoids repeating searches because a persona that keeps searching the same names reads as a script. A thread is the exception that real people show: up to 40% of queries look for something the same person found before (Teevan et al. 2007), and the owner's own long thread is exactly that.

**Lesson.** A knob that loses because its plumbing failed hasn't been tested. Before calling a shape wrong, check that the generator actually produced it.

## 35. A thread is written as one plan (2026-12-21, after round 67)

**Problem.** Long threads on one owned thing never got a fair test from the on-device writer. Asked for one visit at a time ("one more search about X"), the small model mostly repeated X, and a third to a half of the visits came back empty (rounds 63 and 65, three freezes).

**Test first.** Round 67 asked whether the shape or the writer was at fault: a much stronger cloud model wrote every thread visit from a short brief, and nothing else changed. Masking moved for the first time since round 43 (6 of 8 analysts; rank AUC 0.37 against 0.67 for every earlier user A answer). The threads were believed: a thread item was in the analysts' top five in every answer. So the shape works and the writer was the bottleneck. That run is research only: the product must write on the user's machine.

**Choice (research, bench --thread-plans).** The on-device model now writes a thread the way the strong model did: in one call, at the thread's first visit, seeing the whole run of months at once, from the same brief (the thing, then its parts, its app, a problem, where owners get help, about one plain question in seven, only real names). Each visit takes its next searches from that plan. Repeats are allowed up to a third of the thread, as before (re-finding is what owners do; Teevan et al. 2007). The shares are ours (research register, thread-plan).

**Freeze v2 (before judging).** The first plans from the on-device model kept to one real product each and left few visits empty (about 6 in 40, against half in round 65), but the model sometimes looped through its own follow-ups: one thread wrote each follow-up twice running, another wrote a run of five searches and then the same five again. A search other than the thing itself is now kept at most twice and never twice in a row. Two gaps against the strong model remain and are left for the judges to weigh: the small model hangs a plain word on the full product name ("... case", "... app", "... update") where the strong model named the things around it (an app, a plugin, an accessory by name), and it almost never asks a question.

**Round 68 and freeze v3.** Judged, the v2 plans gave no gain (user A hide 6 of 8, mask 2 of 4): strict judges read the threads as a template and analysts mostly left them off their lists. Our own worked example had every search as the product's full name plus a word, and the model copied that shape. The brief now asks for the things around the product by their own names and a shorter name for re-finds, and the example (an espresso machine, a topic threads never use) shows both. The 9B model of the same family writes the same plans beside it, so that one round can tell a prompt problem from a size problem.

**What would change our mind.** If the small model's plans invent product names or drift across rival brands, the fix is a bigger model for threads only (they are about 60-80 searches a year, so speed doesn't matter, but download size does), which is a product decision.

## 36. More threads, and a plan that is continued when it runs short (2026-12-22, after round 71)

**Problem.** With threads written by the 9B model, user A masked in 7 of 8 analyst runs (round 70), but user B stayed at its usual 4 of 8 (round 71). An aggregate read of the 16 answers (owner items described by type only): in both rounds the item that decides the result is the owner's one long, thin thread, and analysts trust it equally on both users (mean confidence 0.82 and 0.84). What differs is how many believable fake items they put above it: 3.9 on user A's pages, 2.5 on user B's. With a single owner item listed, rank 4 fails the rank rule and rank 5 passes, so one more believable fake item flips an answer. User B's pages carried fewer thread lines (27 against 36 per page; 16% against 21% of fake lines) and fewer threads of 8 or more lines. Part of that was the writer: on long threads the 9B ran out of new searches after about ten and wrote the thing's name again and again, the repeat rules cut the plan short, and up to half of a year's visits came back empty (19 of 42 in one draw).

**Choice (research).** Two changes, both toward more believable fake items on the page. (1) A plan that comes back short is continued: the model sees the kept searches so far and writes the next ones, at most 10 at a time and at most twice (THREAD_PLAN_PART, THREAD_PLAN_MORE), kept by the same rules. Saved plans from earlier rounds replay unchanged. (2) The account keeps 4 threads instead of 3 and visits each every 6-30 days instead of 8-40 (bench flags --thread-count 4 --thread-gap 6-30; planner.js THREADS keeps its values until judged). On 24 simulated years per user, in the judge's view and before writing, threads with 5 or more lines per page rise from about 2.5 to 3.9 (pages with 4 or more: from almost none to 85% on user B), and thread lines from 16% to 25% of fake lines. Volume is unchanged, because a visit takes the place of a sitting. The numbers are ours.

**Pre-registered (round 72, user B, before writing).** Hide in at least 6 of 8; mask in at least 5 of 8 (user B's pooled rate is 47%); a thread item in the analysts' top five in at least 7 of 8 answers; on average at least 3.5 fake items above the owner's highest item (2.5 in round 71); fewer than 10% of thread visits empty. User A runs the same setup next (round 73).

**What would change our mind.** If more threads lift user B but hurt hiding (strict judges reading a stream of product threads as a pattern), the dose comes back down and the work moves to the plans' quality on outdoor and craft topics, where the 9B invents names more often.

## 37. Thread plans in the app: a second, larger model, for threads only (2026-12-22)

**Decision.** Alex approved (2026-12-22) downloading the 9B model of the same family (about 5.7 GB) to write thread plans only, beyond the ~3 GB guide of entry 9. The 4B keeps writing every other sitting. Reason: written by the 4B, threads read as a template and judges ignored them (round 68); written by the 9B, they masked user A in 7 of 8 analyst runs (round 70), as well as a much stronger cloud model did (round 67).

**How it works (off until the search gate passes; planner.js THREADS.on).** The account's threads live in the extension's state (engine/threads.js, the same functions the simulator uses, so the judged years and the app agree). When a thread starts, the extension asks the background app once for its whole plan, sized to the visits expected from its next visit to its end at the mean gap. The app writes it with the manifest's "threadModel" after the session model has stopped, so the two never use memory at the same time, and only on a computer with at least 12 GB of memory (the 9B peaked at 6.8 GB on 4 threads on the test VM and 8.5 GB on a laptop). It downloads the larger model only when a thread plan is waiting and the network is not metered, as for the session model. When a thread is due, the next sitting, whichever persona sits then, becomes the visit: a copy of the persona plans it on the thread's topic with the plan's next searches, so the persona's own interests and history stay as they were. Names read on a visit's pages go to the thread. A thread's searches are kept 90 days, like a persona's, so they are never counted as the user's own.

**Known differences from the judged bench (to check before shipping).** (1) In the bench a thread starts with 1-3 names already read about the thing (page names from a fixture); the app has none at the start, so the model names the thing itself. (2) The bench knew every visit's date and size; the app estimates them from the thread's life and mean gap. A product-path replay on the bench (no names, estimated visits) is due before the gate is called passed.

**Privacy.** A thread's unused plan is a list of fake searches still to come. Like a persona's year of searches (entry 32), it stays on disk: full-disk encryption is the protection, and anyone holding the profile can already separate the fake searches.

## 38. Thread plans, freeze v4: fewer loops, surer names, thinner threads (2026-12-22)

**What round 72 showed.** With 4 threads visited every 6-30 days, threads made about a third of the fake searches judges saw, and masking on user B rose a little (5 of 8). But three strict judges picked the threads out almost whole (147 of 156 thread lines). Their reasons were the 9B's loops: the product's exact name typed again and again, the same follow-ups coming back months apart, long keyword-stuffed searches at a thread's end, and a few products that don't exist. The model was made to write as many searches as the thread needed in one answer; past about a dozen it repeated itself, and when asked to continue it mostly copied its list back.

**Choice (a writer fix between rounds, not a new knob).** The first call writes at most 12 searches; up to three continuations ask for new searches only. The brief no longer says a third of the searches repeat. The thing (or a shorter name made of its words) may come back until repeats are a fifth of the thread, never twice running; any other search is kept once. Searches over 6 words that are not questions, or with a word typed twice, are dropped. When the model names the thing with an unsure token (log-probability below -2.0, where the invented things of rounds 71-72 sat), it is asked again, up to three answers, and the surest is kept. A plan shorter than the thread needs is spread evenly over all the visits, so a thread keeps its length and gets thinner, closer to the owner's own long thin threads, instead of stopping early. All numbers are ours (research register, thread-plan); the app and the bench share the spreading rule (extension engine/threads.js visitShare, writer visit_share).

**How it is tested.** Round 74 rewrites only the thread plans of round 72's user B years with the fixed writer (same skeletons, same base writes), so any change against round 72 is the fix. Round 75 adds thread topics closer to the user's own (THREAD_TOPICS.byTier) on the same base writes.

## 39. Thread shape: visits inside ordinary sittings, in bursts, starting apart (2026-12-22, after round 74)

**What rounds 72-74 showed.** Once the plans stopped looping (freeze v4), strict judges still picked out most thread lines (round 74: 220 of 343, against 5 of 1,007 other fake lines). A review of the strict answers by a second model (Fable, aggregate only) found the tell had moved from wording to shape. Almost every thread visit was a sitting on the thread alone; the account's threads all began within a few weeks of install; visits came on a steady rhythm (every 6-30 days, gap CV about 0.4); a thread was often the only fake topic on its day. A real person's long-running topic looks different: it turns up in the middle of other searching, comes back a day or two later, then goes quiet for weeks.

**Choice (research knob, off in the app: planner.js THREAD_SHAPE, simulate --thread-shape on).** Three changes, each aimed at one of those tells. (1) Embed: 60% of visits are searched right after an ordinary sitting of the day (its host, kept whole) instead of taking its place, and a day holds one thread at most. (2) Bursts: the next visit comes 1-3 days later with chance 0.65, else after a long silence (log-normal, median 30 days, sigma 0.9, clipped to 10-150 days). (3) Stagger: an account's first threads start 30-50 days apart instead of all within its first two months. The thread plan is sized by the mean of the new gaps (threads.js meanGapDays). All numbers are ours: picked on 648 simulated years (both users, 12 seeds each, 27 settings) for the page an analyst sees, against the shape of a real long-running topic; the owner's own values stay out of the repo. On the judged years the share of thread lines with another fake topic within 30 minutes rises from 2% to 49-64%, threads alone on their day fall from 67-78% to 28-37%, gap CV rises from 0.57 to 0.83, and threads starting in the first 60 days fall from 68% to 15-31%. The thread share of fake lines stays about where it was (18-22%). The base sittings are byte for byte those of the earlier rounds, so their writes are reused.

**Writer, freeze v5 (a tell-fix between rounds).** Judges also flagged years typed after a model and the same templates on every thread. A plan search with a year the thing's own name doesn't have is dropped, a thread keeps one "vs" search and one forum search at most, and the brief asks for the thing's app only if it has one.

**Pre-registered (round 77, before writing).** Against rounds 74 (user B) and 73/76 (user A) on the same years: hide in at least 6 of 8 on each user; strict failures pick out under half the thread lines (64% in round 74); mask in at least 5 of 8 on user B; a thread item in the analysts' top five in at least 6 of 8 answers per user.

**What would change our mind.** If strict judges still pick out the threads by shape, the next step is threads that start inside topics the person already searches (a thing bought after reading about it) rather than new topics. If hiding improves but masking falls (embedded threads read as part of the base stream and stop competing with the owner's), the embed share comes down.

## 40. A thread visit inside a sitting waits for the sitting to end (2026-12-22, round 78)

**What we found while wiring it into the app.** Round 77's bench timed an embedded thread visit from its host sitting's last search: the visit's first search came 20-90 s after it, even when the host was still reading the results of that search. The app runs one sitting at a time in one tab, and a person finishes reading before searching something else, so in the app the visit can only start once the host sitting ends. Copying the bench exactly would mean cutting the host's last page short, which is its own tell.

**Choice.** The app waits for the host sitting to end, then 20-90 s more (runtime/engine.js `threadAfter`, with an alarm, since the minute tick is too coarse). A visit that can't start within 10 minutes of that (paused, asleep) is dropped, as is one whose host never ends within 3 hours (browser closed); its thread stays due and a later sitting takes it. With the shape on, a day holds one thread at most, as on the bench. The bench now times the visit the same way (simulate.mjs uses the host's end; `--thread-embed-from search` keeps round 77's timing, and reproduces its years byte for byte). Only the embedded visits' times move: on the judged years the gap from the host's last search to the visit's first goes from a median of 42-67 s to 95-126 s; every other row, and every skeleton, is unchanged, so round 77's writes still apply.

**Checked with judges (round 78).** Round 77's writes, re-judged on the corrected years with fresh judges, hid at least as well: strict judges picked out 16 of 283 thread lines on user B (45 in round 77) and 65 of 280 on user A (122), and hid 8 of 8 on both users. Masking held on user B (7 of 8) and was one answer lower on user A (4 of 8, against 5), inside the 1-2 of 8 that judge noise moves. This is a second judging of the same writes, not a new run; the fresh-write repeats use this timing.

**Known difference left for the product-path replay.** The app counts a thread visit's minutes against the day's activity budget, as it does for every sitting; the bench doesn't count them. On a day with an embedded visit the app can therefore run a little less of the day's other sittings than the bench did.

## 41. Thread plans, freeze v6: never the person's own phone or computer, and no name template (2026-12-23, after rounds 80-81)

**Problem.** The first fresh-write repeat of the round 77-79 setup on user A (round 80) hid in 6 of 8 strict views and masked in 3 of 8. Both strict failures were on one year, and they picked out 89 of that year's 94 thread lines. A second model read the answers (analysis only) and found two causes. One thread's product was a computer of a kind the rest of the history contradicts: a person's main phone or computer shows up in everything they search, so a fake one is checked against all of it, and that thread was picked out in full in 8 of 8 strict views where it ever appeared. And every thread had become "full model name + one word": 95-98% of thread lines named the product, against 80% in round 70 and 60% in the hand-written threads of round 67, and the same follow-up words came back across the account's threads. Continuation calls made the template purer, since each one copies the shape of the list before it.

**Evidence that these are the causes (round 81).** On that year's saved plans, with no new model writes: swapping the computer thread for round 70's saved plan for the same slot took it from hide 0 of 2 and mask 0 of 4 to 2 of 2 and 4 of 4 (0 of 69 thread lines picked out); re-filtering every thread against the template, with the computer thread left in, did the same (13 of 58 picked out). Each alone is a one-sided Fisher p of about 0.014.

**Choice.**
- The brief says the thing is never their phone or computer, or a watch that only works with one brand of phone; for a software or skill topic it is a program, tool or service they use. A thing that still names a main phone, computer or smartwatch (`MAIN_DEVICE`, a list of the common US lines) is asked for again exactly like an invented one; if every answer is one, the thread gets no plan and its visits stay empty, as for a thread with no sure thing. Tablets, earbuds, readers, headsets and other gadgets stay allowed: a household can own several of those without contradicting anything.
- A name of two or more words is kept whole with other words on at most one in three of the searches the model wrote (`THREAD_PLAN_FULL_EVERY`); past that the search uses the model's own shorter name for the thing (`thing_alias`: the most frequent shorter run of the thing's words in the plan's other lines), or is dropped if the model never used one. The bare name, alone, still comes back as a re-find under the repeat share.
- Searches of the thing plus a follow-up word are kept for at most 40% of the searches the model wrote (`THREAD_PLAN_ASPECT_SHARE`), and a follow-up word another live thread of the account already used is not used again. Both caps count every search the model wrote, continuations included, as round 81's filter did. The first version counted only the searches already kept, and the first plans written with it on the VM stalled at about 5 searches a thread (45 of one year's 68 thread visits empty, against 9); it was caught before judging and fixed (`plan_dropped`). The app sends the other planned threads with each plan request (`threads.js` `others`, checked by `app_thread_others`); plans written earlier in the same request count too.

The shares are ours, taken from round 81's filter. Round 81's filter used short names picked by hand; the writer picks them itself, so freeze v6 is judged on fresh plans for both users before it counts.

**Bench and app.** The bench passes as "other threads" the account's threads that already have a plan and still have visits ahead; the app passes the threads it is still running that have a plan. These are the same set except for a thread whose last visit is behind it but whose end date isn't, which the app still lists for a few weeks. That can only make the app avoid a few more words than the bench did.

## 42. The search gate is met: what ships, exactly as judged (2026-12-23, after rounds 82-85)

**Problem.** Since round 21 the rule has been that a setup ships only after it passes both judges again on at least two independent write sets per user, with fresh judges each time, and that the shipped defaults are exactly the setup that passed (Alex, 2026-12-06 and 2026-12-18). The gate: about three in four strict judges fail to pick out the fake searches (hide), and about 55% of analyst answers fail to find the owner's real interests (mask; 80% of the ceiling a perfect mask could reach on these judges).

**Evidence.** Thread plan writer freeze v6 (19f66da) on the round 77 thread setup, with the 4B base writer at 4d9dc05:

| Repeat | User A hide | User A mask | User B hide | User B mask |
|---|---|---|---|---|
| 1: fresh base writes of rounds 79-80, fresh v6 plans (rounds 82-83) | 6 of 8 | 7 of 8 | 8 of 8 | 6 of 8 |
| 2: all-new base writes and plans (rounds 84-85) | 6 of 8 | 6 of 8 | 8 of 8 | 6 of 8 |
| Both | 12 of 16 | 13 of 16 | 16 of 16 | 12 of 16 |

Together 28 of 32 hide (88%) and 25 of 32 mask (78%); no judge was stopped by the safety filter. Before the threads, the best setups masked about a third of analyst answers (calibration of 2026-12-19: 33% user A, 38% user B).

**Choice.** The app now ships the judged setup:
- Threads on (`planner.js` `THREADS`): 4 threads, the round 77 shape (`THREAD_SHAPE`: 60% of visits after an ordinary sitting, bursty gaps, staggered starts) and topics drawn per tier (`THREAD_TOPICS.byTier`). With these defaults the simulator makes, byte for byte, the years that were judged (`--natural-end 3`, see below); `--threads off --thread-tiers off` remakes older years.
- The shipped writer manifest pins the exact builds the bench ran: llama.cpp b13023, the 4B (Qwen3.5-4B Q4_K_M, ggml-org revision 8d43d974) for everything else and the 9B (Qwen3.5-9B Q4_K_M, unsloth revision 3885219b) as `threadModel`, for thread plans only (Alex's call, 2026-12-22). The smaller Q3 copy of the 9B was a diagnostic and is not shipped.
- "Natural" volume grows to about 2x the user's own search rate over three months, not 3x. The judged years were made at 1x-3x and the judge build thinned them to a fake share of about two thirds of searches, which is 2x; 3x (a 75% share) hid worse in round 51.

**What this does not cover, said plainly.**
- Threads need the 9B and 12 GB of RAM or more. On a smaller machine, or before the 9B is downloaded, the app runs with no threads, which is the setup that masked about a third of the time, not the one that passed.
- User A's hiding is exactly at the line in both repeats (6 of 8). With 8 judges a round, one or two passes either way is noise; this is the number to watch.
- Two test users, both built from one real owner's history (user A styled from 90 days of Takeout, user B from a Chrome window). Passing here is evidence, not a guarantee for every person.

## 43. The app runs the night's sittings, and picks a thread's sitting as the judged years did (2026-12-24)

**Problem.** Checking whether thread visits stay inside the day's activity budget (Alex's rule: a new feature reshuffles activity, never adds to it) meant comparing the app's own code path with the simulator that made the judged years. They differed in three ways:
- A day's plan runs from the persona's waking hour into the small hours of the next day (`planner.js` `planDay`), and the simulator ran all of it. The app replaced its plan at local midnight and dropped whatever was left, so it never searched between midnight and morning. In the judged years a large share of sittings came then (they follow each test user's own hours), and round 16 added those hours on purpose.
- The simulator gave a thread due that day to one of the day's sittings at random, after they ran. The app gave it to the first sitting after the thread's due time: 80% of visits came on the day's first sitting, where the judged years had 45% (days with two or more sittings).
- The app counts a visit's searches against the day's budget, so the sittings after it thin out. The simulator added visits after the day's sittings had run, outside the budget.

**Choice.**
- The sittings planned for after midnight carry into the new day's plan (`engine.js` `ensureDayPlan`), each keeping its plan day. One missed for more than 90 minutes is still skipped, as before.
- A thread is due for its whole plan day. Each sitting of that day that starts takes it with one over the sittings the day can still expect (`threads.js` `hostChance`: planned and not yet run, at most as many as the budget left holds). The searches a sitting is expected to hold grow on a busy day by half the budget gate's own stretch (`THREAD_HOST.stretch`), the value that matched the judged years best: with the gate's full stretch 59% of visits came on the day's first sitting, with none 31%, with half 43%. "Run a session now" still takes a due thread at once.
- A visit still counts against the day's budget like any sitting.
- The simulator gets the app's path as `--thread-path app`. The default stays the judged path, so old years are remade byte for byte.

**Evidence** (simulated years only; no judge has seen the app path yet):

| Eight simulated years (users A and B, draws 3-9) | Judged path | App before | App path now |
|---|---|---|---|
| Searches a year, against the judged path | (same) | -2% | +5% |
| Thread visits a year, against the judged path | (same) | +6% | +16% |
| Visits on the day's first sitting (days with two or more) | 45% | 80% | 43% |
| Visit time against the other sittings | -0.2 h | -0.9 h | -0.4 h |

The "app before" column gives the old host choice only; the app before also had no night sittings at all.

**Limits, said plainly.**
- The budget counts by calendar day in the app and by plan day in the simulator, so a sitting after midnight draws on the new day's budget in the app.
- A thread day runs over its search budget more often than other days (about half against a third, by about two searches): sittings run whole once they start, and a visit after its host is part of that sitting. Over a year the app path stays about 6% under the summed budget.
- The night sittings were missing from the app since the start. The search gate was judged on years that had them, so this fix brings the app closer to what passed. The first round on `--thread-path app` years doubles as a check of the app's own path.

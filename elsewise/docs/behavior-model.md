# Behaviour model

Noise only works if a tracker can't filter it out, so personas behave like people measured in published studies. Each parameter lives in [`extension/engine/behavior.js`](../extension/engine/behavior.js) next to its source, and the engine tests check the generated behaviour against these numbers. The full list of every number, its evidence level and verification status is the [research register](research-register.md).

| Behaviour | Research finding | How Elsewise uses it | Source |
|---|---|---|---|
| Typos left in searches | Roughly 10–15% of queries sent to search engines contain errors | Each persona sends a share of its searches with one typo left in: 12.5% on average, more for slow typists and fewer for fast ones (scaled by Dhakal et al.'s uncorrected-error rates, 1.78% slowest vs 0.71% fastest), kept within 3–30%. A typo is one of the four single-edit kinds (neighbouring key, letter left out, two letters swapped, letter doubled), never on the first letter, and never if it would spell a blocked word | Cucerzan & Brill (2004), "Spelling correction as an iterative process that exploits the collective knowledge of web users", *EMNLP*; Damerau (1964), *CACM* 7(3); Dhakal et al. (2018), CHI |
| Queries per session | About 72% of search sessions have one query, 16% have two, 12% three or more | Most sessions are short; a storyline is researched in many short sessions over days | Jansen, Booth & Spink (2009), "Patterns of query reformulation during Web searching", *JASIST* 60(7) |
| Query length | Mean of about 2.8 words | Query phrasing in the data files is kept short; a test checks the generated mean stays between 2.3 and 4 | Same |
| Follow-up queries | Reformulation 23%, specialisation 16%, generalisation 7%, content change 12% | The next query in a session is one of these four types at these relative rates; specialisation moves a storyline toward its next stage | Same |
| Session boundaries | Sessions are separated by inactivity gaps | At least 30 minutes between two sessions of the same persona | Jansen, Spink, Blakely & Koshman (2007), "Defining a session on Web search engines", *JASIST* 58(6) |
| Dwell time | Weibull distribution with "negative aging" on 99% of pages: most leaves happen in the first 10 to 20 seconds; readers past 30 seconds often stay minutes | Dwell drawn from a Weibull (shape 0.75, scale 40 s, so a median near 25 s). Results pages are scanned at about a third of that | Liu, White & Dumais (2010), "Understanding web browsing behaviors through Weibull analysis of dwell time", *SIGIR* |
| Scrolling | 57% of viewing time is in the first screen, 74% in the first two | Time on a page is spread over screens with that falloff; short visits rarely scroll far | Nielsen Norman Group (2018), "Scrolling and attention" |
| Result clicks | Clicks fall steeply with rank (position bias) | Results are picked with weights that fall with rank | Joachims et al. (2005), "Accurately interpreting clickthrough data as implicit feedback", *SIGIR* |
| Time of day | Reading has strong time-of-day patterns that differ by topic | Each persona has wake, sleep and work hours; topics carry a part of the day and are favoured then | Piccardi et al. (2024), "Curious Rhythms", *ICWSM* |
| Storyline stages | People don't move straight from exploring to deciding. They loop between exploring and evaluating, go back after second thoughts, and often drop a plan | When a stage's time is up, the next stage is drawn: broad goes to narrow 55%, repeats 25%, or is abandoned 20%. Narrow goes to decision 35%, back to broad 30%, repeats 20%, or is abandoned 15%. Decision finishes 60%, goes back to narrow 30%, or is abandoned 10%. Storylines are capped at 120 days. Google publishes no rates, so the numbers are ours (in `arcs.json`) | Rennie, Protheroe, Charron & Breatnach (2020), "Decoding Decisions: Making sense of the messy middle", Think with Google / The Behavioural Architects |
| Within-session moves | Stay, narrow, broaden or switch, at the reformulation rates above | Each follow-up query is one of those moves. A narrowing move can pull from the storyline's next stage, and a broadening move from its previous stage | Jansen, Booth & Spink (2009); Ahmad, Rahman & Wang (2018), "Intent-aware query obfuscation", *SIGIR* |
| Wording (no copyable pool) | Detectors that knew TrackMeNot's query sources raised precision from 62% to 87%, and a fixed URL list was "trivially detected" | Template queries are only starting points. Each persona gets its own wording style per install: favourite words, synonyms, dropped words, shorter forms, question forms and place names. Two installs running the same storyline for 30 days currently share about 9 to 14% of exact queries (research target: under 5%), with a mean of about 3.6 words | Petit et al. (2016), SimAttack; Zhang et al. (2022), Harpo, *NDSS* |
| Gradual onset | A profile that changes overnight stands out | Noise starts at 25% of the chosen volume and ramps to 100% over 14 to 28 days (drawn per install). "Run a session now" is not limited | Research review, rule P3 |
| Volume from your own rate | A jump from a few searches a week to 20 a day stands out (red team round 5) | Default "Natural": persona searches start at your own daily search rate and grow to about 3 times it over 3 months. "More" and "Maximum" in Settings raise it; more noise is easier to spot | Red team round 5, register `noise-volume` |
| Alternative selves | Unrelated one-off topics and a home city across the country gave the noise away | Personas live in your region, start next to your own topics, add medium and far interests over weeks, and every new interest grows out of one they already have. The Personas page shows this as a tree | Red team round 5, register `alternative-selves` |
| No fixed timers | Periodic timing marks automation | Session times are drawn per day, and each start is delayed a random 0 to 20 seconds after the once-a-minute check | Buehrer, Stokes & Chellapilla (2008), "A large-scale study of automated web search traffic", *AIRWeb* |
| Population mix | Age and city distributions | New personas are drawn from rounded US Census figures, so the mix looks typical | US Census Bureau, ACS 1-year, Table S0101 |

## Tuning defaults (not from a study)

These come from the spec's starting pacing and are tuned against the detectability metric (M4):

- 2 to 6 sessions per persona per day, inside waking hours, fewer during work hours.
- 2 to 15 pages per session; 0 to 3 results opened per results page (20% / 52% / 20% / 8%).
- 30% chance of following one more link from an article, at most 2 deep.
- At most 15 searches per persona and 60 in total per day.
- The four typo kinds' shares (40% neighbouring key, 25% left out, 20% swapped, 15% doubled).
- The exact rank weights and the Weibull shape and scale.

## A known gap: mouse movement

The spec planned human-like cursor paths. A browser extension cannot produce trusted mouse events, and fake (untrusted) ones are easy to detect, so v1 moves no cursor at all. It scrolls (which produces normal scroll events) and opens links with ordinary navigations, which keep a natural referrer. Whether the missing cursor movement is a giveaway is exactly what M4 is for.

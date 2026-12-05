# Behaviour model

Noise only works if a tracker can't filter it out, so personas behave like people measured in published studies. Each parameter lives in [`extension/engine/behavior.js`](../extension/engine/behavior.js) next to its source, and the engine tests check the generated behaviour against these numbers.

| Behaviour | Research finding | How Elsewise uses it | Source |
|---|---|---|---|
| Queries per session | About 72% of search sessions have one query, 16% have two, 12% three or more | Most sessions are short; a storyline is researched in many short sessions over days | Jansen, Booth & Spink (2009), "Patterns of query reformulation during Web searching", *JASIST* 60(7) |
| Query length | Mean of about 2.8 words | Query phrasing in the data files is kept short; a test checks the generated mean stays between 2.3 and 4 | Same |
| Follow-up queries | Reformulation 23%, specialisation 16%, generalisation 7%, content change 12% | The next query in a session is one of these four types at these relative rates; specialisation moves a storyline toward its next stage | Same |
| Session boundaries | Sessions are separated by inactivity gaps | At least 30 minutes between two sessions of the same persona | Jansen, Spink, Blakely & Koshman (2007), "Defining a session on Web search engines", *JASIST* 58(6) |
| Dwell time | Weibull distribution with "negative aging" on 99% of pages: most leaves happen in the first 10 to 20 seconds; readers past 30 seconds often stay minutes | Dwell drawn from a Weibull (shape 0.75, scale 40 s, so a median near 25 s). Results pages are scanned at about a third of that | Liu, White & Dumais (2010), "Understanding web browsing behaviors through Weibull analysis of dwell time", *SIGIR* |
| Scrolling | 57% of viewing time is in the first screen, 74% in the first two | Time on a page is spread over screens with that falloff; short visits rarely scroll far | Nielsen Norman Group (2018), "Scrolling and attention" |
| Result clicks | Clicks fall steeply with rank (position bias) | Results are picked with weights that fall with rank | Joachims et al. (2005), "Accurately interpreting clickthrough data as implicit feedback", *SIGIR* |
| Time of day | Reading has strong time-of-day patterns that differ by topic | Each persona has wake, sleep and work hours; topics carry a part of the day and are favoured then | Piccardi et al. (2024), "Curious Rhythms", *ICWSM* |
| Population mix | Age and city distributions | New personas are drawn from rounded US Census figures, so the mix looks typical | US Census Bureau, ACS 1-year, Table S0101 |

## Tuning defaults (not from a study)

These come from the spec's starting pacing and are tuned against the detectability metric (M4):

- 2 to 6 sessions per persona per day, inside waking hours, fewer during work hours.
- 2 to 15 pages per session; 0 to 3 results opened per results page (20% / 52% / 20% / 8%).
- 30% chance of following one more link from an article, at most 2 deep.
- At most 15 searches per persona and 60 in total per day.
- A small typo rate per persona (0 to 4% of queries).
- The exact rank weights and the Weibull shape and scale.

## A known gap: mouse movement

The spec planned human-like cursor paths. A browser extension cannot produce trusted mouse events, and fake (untrusted) ones are easy to detect, so v1 moves no cursor at all. It scrolls (which produces normal scroll events) and opens links with ordinary navigations, which keep a natural referrer. Whether the missing cursor movement is a giveaway is exactly what M4 is for.

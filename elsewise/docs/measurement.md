# Measurement

Elsewise measures itself automatically. You never collect anything by hand.

## How ground truth works

1. **Day 0.** Right after install, before any persona exists or any noise runs, the extension reads your Google My Ad Center and Meta ad-preferences pages in its own window. Those topics are your real profile.
2. **Personas start there and drift away.** Since round 16 each new persona opens on one or two of your own interests (read on your device) and drifts away from them over 3 to 8 weeks, so the noise grows out of you instead of appearing from nowhere. Day-0 topics always stay labelled yours, even when a persona also searched them.
3. **Weekly reads.** The same pages are read every 7 days. Each topic is labelled:
   - in the day-0 snapshot → **yours**
   - matches something a persona searched (current or retired) → **noise**
   - anything else → **probably yours**
4. You can correct any label in the dashboard. You never have to.

If you are not signed in to Google or Meta, that reader shows "Not signed in" and its metrics stay hidden. Ad sampling (M3) still works.

## Metrics in v1

| ID | Metric | Definition | Target | v1 |
|---|---|---|---|---|
| M1 | Real-interest share | Topics labelled yours or probably yours ÷ all topics, per platform | 30% or less, or half of day 0, by day 60 | Built |
| M2 | Profile drift | Jaccard distance between the day-0 and current topic sets (0 same, 1 nothing shared) | 0.5 by day 30, 0.7 by day 60 | Built |
| M3 | Ad relevance to you | Share of ads seen whose category matches your day-0 categories, plus Jensen-Shannon divergence. Ads are sampled from the pages personas read, without clicking | Down 50% versus control | Built (7-day window) |
| M4 | Detectability | Bot checks per 100 searches, logged automatically | No higher than your own browsing | Partly: bot-check rate is built. The classifier and reCAPTCHA/Cloudflare score checks run only on test pages we host ourselves, in the controlled test |
| M5 | Fingerprint plausibility | Automation flags on Cover Your Tracks / CreepJS | Zero flags | Manual check for now (Elsewise runs in your real browser, so it adds no automation flags) |
| M6 | Household view | Ads a logged-out probe on your IP sees | Persona ads exceed yours by day 30 | Later (needs a probe browser) |
| M7 | Resource cost | Data used per day by the noise window; memory of the app and of the search writer | Data under 1 GB/day. Memory: app and extension under 600 MB idle; the writer up to about 5 GB only while a batch is written (it stops after each batch; a ~3 GB model was accepted on 2026-12-06, see [why.md](why.md) section 14) | Built (data); writer memory measured by `writer bench` (peak_mb); idle memory not yet logged |
| M8 | Safety incidents | Any navigation outside the noise tab, ad click, purchase, post, settings change | Zero, always | Built: every navigation is checked and counted; ad and risky links refused are counted separately |

Definitions are implemented in [`extension/measure/metrics.js`](../extension/measure/metrics.js) and unit tested.

## Readers fail safely

The readers are the only site-specific part of Elsewise, and they are data ([`extension/data/readers.json`](../extension/data/readers.json)), not code. Each read checks three things before trusting the page: it landed on the expected site, it is signed in, and the page still contains the words that mark the right page. It also needs at least 3 topics. If any check fails, that metric is hidden with a note on the dashboard, and the noise keeps running. A broken reader never shows a false number.

The readers read the page as plain text, line by line, and drop known interface words. This is deliberately simple so it survives redesigns, but it means the first live run on a real account should be checked by eye (see [maintaining.md](maintaining.md)).

## What counts as proof

Your own before-and-after is supporting evidence. Proof comes from the controlled test in [preregistration.md](preregistration.md): two matched test accounts, one with noise and one without, compared with confidence intervals and a permutation test. [`analysis/compare.py`](../analysis/compare.py) runs that comparison on two dashboard exports.

## The known gap

None of this sees inside a data broker's database. M1, M2 and M6 are the closest stand-ins, because brokers buy and sell the same ad-tech segments that drive these profiles.

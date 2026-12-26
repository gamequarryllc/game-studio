# 60-day controlled test: pre-registration

**Status: draft.** This plan is committed before the test starts, so results cannot be cherry-picked. Results are published whether they are good or bad. Change this file only before day 0, and record any change in git.

## Question

Does running Elsewise for 60 days make a person's Google and Meta ad profiles reflect their real interests less, without the noise being detected as automated?

## Design

1. **Two matched test users.** Two fresh Google accounts and two fresh Meta accounts, each pair on its own computer or browser profile.
2. **Scripted "real" behaviour.** Both run the same scripted browsing of a fixed interest list (about 30 minutes a day). That list is their ground truth.
3. **Warm-up, 14 days.** Scripted behaviour only, until the ad profiles stabilise. Day 0 is the end of warm-up.
4. **Treatment.** Elsewise runs on the treatment user only, default settings (4 personas, medium volume). The control keeps the scripted behaviour alone.
5. **Separate networks.** Control and treatment use different IP addresses, or noise reaching a shared IP leaks into the control.
6. **Run 60 days.** Weekly profile reads (M1, M2), continuous ad sampling (M3), bot-check log (M4), daily data use (M7), safety audit (M8).
7. If time allows, repeat with roles swapped.

## Primary outcome

M1 (real-interest share) on Google at day 60, treatment minus control.

**Success:** treatment M1 at day 60 is 30% or less, or half its day-0 value or less, **and** lower than control by a margin whose 95% confidence interval excludes zero.

## Secondary outcomes

| Metric | Success |
|---|---|
| M1 on Meta | Same rule as Google |
| M2 profile drift | ≥ 0.5 by day 30, ≥ 0.7 by day 60, and above control |
| M3 ads matching real interests | Down 50% or more versus control |
| M4 bot checks | Rate no higher than the control's scripted browsing |
| M8 safety incidents | Zero |

## Analysis

- For each metric: treatment minus control at day 30 and day 60, with a 95% bootstrap confidence interval and a two-sided permutation test (10,000 permutations). Significance threshold p < 0.05.
- Dose-response: repeat at low, medium and high volume; the effect should grow with volume.
- Script: `python3 analysis/compare.py control-export.json treatment-export.json`.

## Not decided yet (fill in before day 0)

- The fixed interest list for the scripted users.
- Who runs the scripted browsing and how (a person, or a script on the test machines).
- Test start date.

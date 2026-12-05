// How much noise: grow slowly from the user's own search rate (red team
// round 5: a jump from a few searches a week to 20 a day gave the noise away
// to an AI judge at once). Alex chose 2026-12-05: "Natural" by default, with
// a setting to raise it; more noise is easier to spot.
// SPDX-License-Identifier: GPL-3.0-or-later

export const VOLUME = {
  // assumption: used until the user's own rate is known (no history yet)
  fallbackPerDay: 3,
  levels: {
    natural: { start: 1, end: 3, days: 90 }, // your own rate at first, about 3x after three months
    more: { start: 3, end: 10, days: 60 },
    max: null, // only the fixed daily caps, from day one
  },
  meanSearchesPerSession: 1.5, // Jansen et al.: 72% one query, 16% two, 12% three or more
};

/** Expected persona searches per day for this level, user rate and day since install. */
export function dailyBudget(level, userPerDay, installedAt, now, cap) {
  const L = level in VOLUME.levels ? VOLUME.levels[level] : VOLUME.levels.natural;
  if (!L) return cap;
  const rate = userPerDay > 0 ? userPerDay : VOLUME.fallbackPerDay;
  const t = Math.min(1, Math.max(0, (now - installedAt) / (L.days * 864e5)));
  return Math.min(cap, rate * (L.start + (L.end - L.start) * t));
}

/** Whole searches for one day around a mean (Poisson), so low rates still happen some days. */
export function drawDay(rng, mean) {
  const L = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng.next();
  } while (p > L && k < 500);
  return k - 1;
}

/** Chance to run the next planned session, so a small budget spreads over the day. */
export function sessionChance(budgetLeft, sessionsLeft) {
  if (budgetLeft <= 0) return 0;
  return Math.min(1, budgetLeft / Math.max(1, sessionsLeft * VOLUME.meanSearchesPerSession));
}

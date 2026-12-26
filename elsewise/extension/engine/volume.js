// How much noise: grow slowly from the user's own search rate (red team
// round 5: a jump from a few searches a week to 20 a day gave the noise away
// to an AI judge at once). Alex chose 2026-12-05: "Natural" by default, with
// a setting to raise it; more noise is easier to spot.
// SPDX-License-Identifier: GPL-3.0-or-later

export const VOLUME = {
  // assumption: used until the user's own rate is known (no history yet)
  fallbackPerDay: 3,
  levels: {
    // Your own rate at first, about 2x after three months. The search gate's
    // judged years were made at 1x-3x and thinned to a fake share of about
    // two thirds of the searches (2x the user's own), the one share that
    // passed both judges (round 51: 3x, 75%, hid worse); 2x is that share.
    natural: { start: 1, end: 2, days: 90 },
    more: { start: 3, end: 10, days: 60 },
    max: null, // only the fixed daily caps, from day one
  },
  // Variance-to-mean ratio of searches per day when there is no history to
  // measure (assumption; one volunteer measured several times Poisson's over
  // 90 days, more over a year). Capped so a few huge days in someone's
  // history can't make the noise all-or-nothing.
  dispersion: 3,
  maxDispersion: 8,
  meanSearchesPerSession: 1.5, // Jansen et al.: 72% one query, 16% two, 12% three or more
  // Round 30 knob (research, off; would need Alex's OK: personas keep their
  // own pace). The gap finder's biggest gap on round 25's baseline: over half
  // the fake searches fell in months the owner was near silent (owner 2%).
  // With 'on', a day's budget scales with the user's own searches over the
  // last `days` days against their usual rate, between `floor` and `cap`.
  // The numbers are our assumption.
  follow: { on: false, days: 14, floor: 0.1, cap: 2 },
  // Round 37 knob (research, off until judged). Judges keep naming a steady
  // fake stream that runs at the same rate in every window; in round 31's
  // judge views most weeks held none of the owner's searches against
  // 2-4% for the fakes. With 'on', the noise has its own active and quiet
  // weeks: a two-state chain over weeks since install, at the user's own
  // share of active weeks and run length, measured locally before install
  // (userStyle.js activeWeeks). It never looks at what the user is doing now
  // (Alex: personas keep their own pace). Active weeks run at 1/share of the
  // usual mean so the year's total stays the same. Without a measurement
  // nothing changes. minShare is our assumption.
  weeks: { on: false, minShare: 0.25 },
};

/**
 * Round 37 knob: this week's state for the noise ({ week, on, factor }),
 * from the last one. week: whole weeks since install. The chain starts
 * active at install and moves one step per week: an active run ends with
 * chance 1/run, a quiet one with the chance that keeps the user's share.
 * factor scales the day's mean (0 on a quiet week).
 */
export function noiseWeek(rng, prev, week, measured) {
  const W = VOLUME.weeks;
  if (!W.on || !measured || !(measured.share > 0) || measured.share >= 1) return { week, on: true, factor: 1 };
  const share = Math.max(W.minShare, measured.share);
  const leave = 1 / Math.max(1, measured.run || 1);
  const enter = Math.min(1, (leave * share) / (1 - share));
  if (prev && prev.week === week && prev.factor != null) return prev;
  let on = prev && prev.week <= week ? prev.on : true;
  for (let w = prev && prev.week <= week ? prev.week : 0; w < week; w++) on = on ? !rng.chance(leave) : rng.chance(enter);
  return { week, on, factor: on ? 1 / share : 0 };
}

/**
 * Round 30 knob: how much of the day's budget to use, from the user's own
 * searches in the last VOLUME.follow.days days (persona searches never count)
 * against their usual rate. 1 when off or the usual rate is unknown.
 */
export function followFactor(ownRecent, userPerDay) {
  const F = VOLUME.follow;
  if (!F.on || !(userPerDay > 0) || ownRecent == null) return 1;
  return Math.min(F.cap, Math.max(F.floor, ownRecent / (userPerDay * F.days)));
}

/** Expected persona searches per day for this level, user rate and day since install. */
export function dailyBudget(level, userPerDay, installedAt, now, cap) {
  const L = level in VOLUME.levels ? VOLUME.levels[level] : VOLUME.levels.natural;
  if (!L) return cap;
  const rate = userPerDay > 0 ? userPerDay : VOLUME.fallbackPerDay;
  const t = Math.min(1, Math.max(0, (now - installedAt) / (L.days * 864e5)));
  return Math.min(cap, rate * (L.start + (L.end - L.start) * t));
}

/**
 * Whole searches for one day around a mean. People search in bursts: some
 * days a lot, many days nothing (round 7: an AI judge spotted a steady drip
 * of one search a day next to the owner's bursts and gaps). So the day's
 * count is Poisson around a gamma-distributed rate whose spread matches the
 * user's own variance-to-mean ratio of searches per day (userStyle.js), or
 * VOLUME.dispersion without history. dispersion 1 is plain Poisson.
 */
export function drawDay(rng, mean, dispersion = VOLUME.dispersion) {
  const d = Math.max(1, Math.min(VOLUME.maxDispersion, Number.isFinite(dispersion) ? dispersion : VOLUME.dispersion));
  const lambda = d > 1 && mean > 0 ? gamma(rng, mean / (d - 1)) * (d - 1) : mean;
  const L = Math.exp(-lambda);
  if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * rng.normal()));
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng.next();
  } while (p > L && k < 500);
  return k - 1;
}

/** Gamma(shape, 1) by Marsaglia & Tsang (2000), with the shape < 1 boost. */
export function gamma(rng, shape) {
  if (shape < 1) return gamma(rng, shape + 1) * Math.pow(Math.max(rng.next(), 1e-12), 1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x;
    let v;
    do {
      x = rng.normal();
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng.next();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/** Chance to run the next planned session, so a small budget spreads over the day. */
export function sessionChance(budgetLeft, sessionsLeft, burst = 1) {
  if (budgetLeft <= 0) return 0;
  // On a busy day sessions run longer (planner burst), so fewer of them start.
  const perSession = VOLUME.meanSearchesPerSession * (1 + Math.max(0, Math.min(3, burst) - 1) / 2);
  return Math.min(1, budgetLeft / Math.max(1, sessionsLeft * perSession));
}

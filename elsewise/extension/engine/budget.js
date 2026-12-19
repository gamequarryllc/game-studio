// One daily activity budget for everything personas do (Alex, 2026-12-06).
// Searches and page reading today, and videos and AI chat later, all come out
// of the same minutes, sized against how much you use this browser yourself.
// A new feature reshuffles the day instead of adding to it, so the noise
// never suddenly multiplies your computer use.
// SPDX-License-Identifier: GPL-3.0-or-later

import { VOLUME } from './volume.js';

export const BUDGET = {
  gapMs: 30 * 60000, // a pause this long starts a new session (same as userStyle.SESSION_GAP_MS)
  tailMin: 1, // time spent on the last page of a session, which history has no end time for
  minSessions: 10, // fewer of your own sessions than this: too little to size a budget from
  // Without enough history of your own: about 2 hours of active desktop
  // browsing a day (Lut et al. 2021: mean 146 min, 30-minute inactivity cut;
  // Lazer et al. 2026: 1.8 h a day for 18-29s, more for older people).
  fallbackMinutes: 120,
};

/**
 * Your own active browsing minutes per day, from the times of pages you
 * visited (on this computer, before install). Visits are grouped into
 * sessions split by 30-minute pauses; a session lasts from its first visit to
 * its last plus a minute for the last page. Chrome keeps one time per address
 * (the last visit), so revisits are undercounted and this reads a little low,
 * which errs on the side of less noise. Returns null with too little history.
 */
export function ownActivity(times, spanDays) {
  const t = times.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!t.length || !(spanDays > 0)) return null;
  let sessions = 0;
  let ms = 0;
  let first = t[0];
  let last = t[0];
  for (let i = 1; i <= t.length; i++) {
    if (i === t.length || t[i] - last > BUDGET.gapMs) {
      sessions++;
      ms += last - first + BUDGET.tailMin * 60000;
      if (i < t.length) first = t[i];
    }
    if (i < t.length) last = t[i];
  }
  if (sessions < BUDGET.minSessions) return null;
  return { minutesPerDay: ms / 60000 / spanDays, sessionsPerDay: sessions / spanDays };
}

/**
 * Expected persona minutes for today: your own active minutes times the same
 * growth the volume setting gives searches (Natural: 1x at first, about 3x
 * after three months). Without your own history it starts from a population
 * figure. Null only for Maximum, where the fixed daily caps alone apply.
 */
export function dailyMinutes(level, ownMinutesPerDay, installedAt, now) {
  const own = ownMinutesPerDay > 0 ? ownMinutesPerDay : BUDGET.fallbackMinutes;
  const L = level in VOLUME.levels ? VOLUME.levels[level] : VOLUME.levels.natural;
  if (!L) return null; // Maximum: only the fixed caps
  const t = Math.min(1, Math.max(0, (now - installedAt) / (L.days * 864e5)));
  return own * (L.start + (L.end - L.start) * t);
}

/**
 * Today's minutes: busy days are busy in time too, so the day's minutes move
 * with the day's search draw (volume.drawDay) around their mean.
 */
export function dayMinutes(meanMinutes, dayBudget, dayMean) {
  if (meanMinutes == null) return null;
  const ratio = dayMean > 0 ? dayBudget / dayMean : 1;
  return meanMinutes * Math.max(0, ratio);
}

/** Whether a new session may start: no budget (unknown) never blocks. */
export function minutesAllowStart(usedMinutes, todayMinutes) {
  return todayMinutes == null || (usedMinutes || 0) < todayMinutes;
}

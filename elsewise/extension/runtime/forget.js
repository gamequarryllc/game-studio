// A week of detail, then only totals (2026-12-19; threat map rounds 5 and 16).
// What Elsewise shows about the personas' browsing (the activity log, page
// pictures, ads they saw, bot-check pages) keeps its detail for a week:
// search words, addresses, page titles, pictures and exact times. After that
// only the day's totals in state.daily stay, plus log entries that say
// nothing about one search (persona changes, measurement, safety notes),
// without their address and at day precision. A stolen copy of the browser
// profile then can't use these lists to tell which searches in your history
// were fake, beyond the last week. What still stays longer, and why:
// docs/why.md 32.
// SPDX-License-Identifier: GPL-3.0-or-later

export const DETAIL_DAYS = 7;
const DAY = 86400000;

// One persona action each: dropped after a week (the counts stay in state.daily).
const ACTIONS = new Set(['search', 'page', 'session']);
// Fields that point at one search, page or session.
const DETAIL = ['url', 'query', 'title', 'sessionId', 'label'];

/** Local noon of the day `ts` falls on: a day, not a moment. */
export function dayOf(ts) {
  const d = new Date(ts);
  d.setHours(12, 0, 0, 0);
  return d.getTime();
}

const cutoff = (now) => now - DETAIL_DAYS * DAY;
// The same array when nothing changed, so callers can skip a write.
const same = (list, out) => (out.length === list.length && out.every((x, i) => x === list[i]) ? list : out);

/** Activity log: actions older than a week go; other entries lose their detail. */
export function forgetLog(list, now) {
  if (!Array.isArray(list)) return list;
  const cut = cutoff(now);
  const out = [];
  for (const e of list) {
    if (e.day || !(e.at < cut)) out.push(e);
    else if (!ACTIONS.has(e.type)) {
      const kept = { ...e, at: dayOf(e.at), day: true };
      for (const k of DETAIL) delete kept[k];
      out.push(kept);
    }
  }
  return same(list, out);
}

/** Page pictures, ads the personas saw: a week, then gone. */
export function forgetRecent(list, now) {
  if (!Array.isArray(list)) return list;
  const cut = cutoff(now);
  return same(list, list.filter((x) => !(x.at < cut)));
}

/** Bot checks: the count stays (safety record); the page address and time go. */
export function forgetCaptchas(list, now) {
  if (!Array.isArray(list)) return list;
  const cut = cutoff(now);
  return same(list, list.map((c) => (c.day || !(c.at < cut) ? c : { at: dayOf(c.at), engine: c.engine, day: true })));
}

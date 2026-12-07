// Removes noise visits from your local browser history, so your own history
// stays clean. It never removes a page you had visited yourself before, and
// it deletes nothing on any server.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { queryFromUrl, measureStyle, matchTopics, dayDispersion, fixShare, hourProfile, singleShare, SEARCH_HOURS_MIN, titleMin } from '../engine/userStyle.js';
import { ownActivity } from '../engine/budget.js';

export async function cleanHistory(urls, sessionStartedAt) {
  if (!api.history) return 0;
  let removed = 0;
  for (const url of new Set(urls)) {
    try {
      const visits = await api.history.getVisits({ url });
      const yours = visits.some((v) => v.visitTime < sessionStartedAt - 5000);
      if (!yours) {
        await api.history.deleteUrl({ url });
        removed++;
      }
    } catch {
      // URL not in history or API refused: nothing to clean.
    }
  }
  return removed;
}

const STYLE_REFRESH_MS = 30 * 864e5;
const MAX_OWN_TOPICS = 8;

/**
 * Measure how you word searches (userStyle.js) from your own history from
 * before Elsewise was installed, so none of its noise is counted. Keeps only
 * five averages and the ids of catalogue topics your searches touch; the
 * searches themselves are not stored.
 *
 * With little history from before install (a fresh browser, history cleared),
 * it also counts your own searches since install, once a week has passed:
 * every search a persona made is skipped (noise: the lowercased searches the
 * personas made, which Elsewise remembers for 90 days), and only search pages
 * count, so pages the personas read never do.
 */
export const OWN_MIN = 50; // searches from before install needed to skip the after-install pass

/**
 * What a monthly re-read may change (round 29). Chrome keeps about 90 days of
 * history, so the history from before install runs out, and a light searcher
 * may have no searches of their own in the window, or too few for an hour
 * profile. Before this, a quiet spell reset pace to the 3-a-day default (a
 * burst of fake searches while the user is silent), and wording, hours and
 * topics to the population's.
 * - Pace (searches a day, burstiness) is held once measured: personas keep
 *   their own pace whatever the user does (Alex, 2026-12-05), and a 90-day
 *   window lags the user, so a re-read put fake searches in the months right
 *   after the user's own bursts. Every judged round used a held pace. A pace
 *   never measured (no searches at install) is measured at the next re-read.
 * - Shares (wording, retypes, one-search sessions) need 10 distinct searches
 *   to replace ones that rest on more (shares from 2 searches are 0, 0.5 or 1).
 * - Hour profiles under their minimums, no matching topics, and the activity
 *   budget (not measured after install) keep the last value.
 */
export const WORDING_MIN = 10; // distinct searches below which a re-read keeps the last shares, if those rest on more
export function keepUnmeasured(previous, fresh) {
  if (!previous || previous.v !== fresh.v) return fresh;
  const out = { ...fresh };
  if ((fresh.n || 0) < WORDING_MIN && (previous.n || 0) > (fresh.n || 0)) for (const k of ['n', 'oneWord', 'lower', 'capFirst', 'question', 'meanWords', 'repeat', 'fix', 'single']) if (k in previous) out[k] = previous[k];
  if (previous.perDay > 0) for (const k of ['perDay', 'dispersion']) if (k in previous) out[k] = previous[k];
  if (!fresh.hours && previous.hours) out.hours = previous.hours;
  if (!fresh.searchHours && previous.searchHours) out.searchHours = previous.searchHours;
  if (!fresh.topics?.length && previous.topics?.length) out.topics = previous.topics;
  if (fresh.activity == null && previous.activity) out.activity = previous.activity;
  return out;
}

export async function measureUserStyle(installedAt, previous, now = Date.now(), topics = [], noise = null) {
  if (previous && previous.topics && previous.perDay != null && 'dispersion' in previous && previous.v === 9 && now - previous.at < STYLE_REFRESH_MS) return previous;
  if (!api.history) return previous || null;
  try {
    const items = await api.history.search({ text: '', startTime: 0, endTime: installedAt, maxResults: 20000 });
    let searches = items.filter((i) => queryFromUrl(i.url));
    let end = installedAt;
    let afterInstall = false;
    if (searches.length < OWN_MIN && noise && now - installedAt > 7 * 864e5) {
      const later = await api.history.search({ text: '', startTime: installedAt, endTime: now, maxResults: 20000 });
      const mine = later.filter((i) => {
        const q = queryFromUrl(i.url);
        return q && !noise.has(q.toLowerCase());
      });
      searches = searches.concat(mine);
      end = now;
      afterInstall = mine.length > 0;
    }
    const queries = searches.map((i) => queryFromUrl(i.url));
    // Your own searches per day over the history Chrome keeps (about 90 days).
    const times = searches.map((i) => i.lastVisitTime || 0).filter(Boolean);
    const spanDays = times.length ? Math.max(7, Math.min(90, (end - Math.min(...times)) / 864e5)) : 0;
    const visits = searches.reduce((n, i) => n + Math.max(1, i.visitCount || 1), 0);
    // Topics: your searches plus the titles of pages you visited before
    // install (round 7: light searchers have too few searches to show any
    // interest). Only the matched topic ids are kept; titles are not stored.
    const titles = items.filter((i) => !queryFromUrl(i.url) && i.title).map((i) => i.title);
    const fromQueries = matchTopics(queries, topics);
    const fromTitles = matchTopics(titles, topics, titleMin(titles.length)); // 3 titles, fewer for a thin history under the round 28 knob
    const ids = [...new Set([...fromQueries, ...fromTitles].sort((a, b) => b.n - a.n).map((t) => t.id))].slice(0, MAX_OWN_TOPICS);
    // Hours from every page you visited before install; after install only
    // from your own search pages (persona pages are not told apart otherwise).
    const hourTimes = afterInstall ? times : items.map((i) => i.lastVisitTime);
    // Your own active minutes a day (engine/budget.js), from every page you
    // visited before install. Not measured after install: persona pages
    // can't be told apart from yours there, so the budget stays unknown.
    const pageTimes = items.map((i) => i.lastVisitTime || 0).filter(Boolean);
    const pageSpan = pageTimes.length ? Math.max(7, Math.min(90, (installedAt - Math.min(...pageTimes)) / 864e5)) : 0;
    const activity = afterInstall ? null : ownActivity(pageTimes, pageSpan);
    const fresh = { ...measureStyle(queries), perDay: spanDays ? visits / spanDays : 0, dispersion: dayDispersion(times, spanDays), fix: fixShare(searches.map((i) => ({ q: queryFromUrl(i.url), t: i.lastVisitTime }))), hours: hourProfile(hourTimes), searchHours: hourProfile(times, undefined, SEARCH_HOURS_MIN), single: singleShare(times), topics: ids, activity, afterInstall, v: 9, at: now };
    return keepUnmeasured(previous, fresh);
  } catch {
    return previous || null;
  }
}

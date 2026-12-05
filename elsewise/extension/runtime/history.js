// Removes noise visits from your local browser history, so your own history
// stays clean. It never removes a page you had visited yourself before, and
// it deletes nothing on any server.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { queryFromUrl, measureStyle, matchTopics, dayDispersion, fixShare, hourProfile } from '../engine/userStyle.js';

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
const TITLE_MIN = 3; // distinct page titles that must mention a topic
const MAX_OWN_TOPICS = 8;

/**
 * Measure how you word searches (userStyle.js) from your own history from
 * before Elsewise was installed, so none of its noise is counted. Keeps only
 * five averages and the ids of catalogue topics your searches touch; the
 * searches themselves are not stored.
 */
export async function measureUserStyle(installedAt, previous, now = Date.now(), topics = []) {
  if (previous && previous.topics && previous.perDay != null && 'dispersion' in previous && previous.v === 7 && now - previous.at < STYLE_REFRESH_MS) return previous;
  if (!api.history) return previous || null;
  try {
    const items = await api.history.search({ text: '', startTime: 0, endTime: installedAt, maxResults: 20000 });
    const queries = items.map((i) => queryFromUrl(i.url)).filter(Boolean);
    // Topic ids only (which catalogue topics your searches touch), no searches.
    // Your own searches per day over the history Chrome keeps (about 90 days).
    const times = items.filter((i) => queryFromUrl(i.url)).map((i) => i.lastVisitTime || 0).filter(Boolean);
    const spanDays = times.length ? Math.max(7, Math.min(90, (installedAt - Math.min(...times)) / 864e5)) : 0;
    const visits = items.filter((i) => queryFromUrl(i.url)).reduce((n, i) => n + Math.max(1, i.visitCount || 1), 0);
    // Topics: your searches plus the titles of pages you visited (round 7:
    // light searchers have too few searches to show any interest). Only the
    // matched topic ids are kept; titles are not stored.
    const titles = items.filter((i) => !queryFromUrl(i.url) && i.title).map((i) => i.title);
    const fromQueries = matchTopics(queries, topics);
    const fromTitles = matchTopics(titles, topics, TITLE_MIN);
    const ids = [...new Set([...fromQueries, ...fromTitles].sort((a, b) => b.n - a.n).map((t) => t.id))].slice(0, MAX_OWN_TOPICS);
    return { ...measureStyle(queries), perDay: spanDays ? visits / spanDays : 0, dispersion: dayDispersion(times, spanDays), fix: fixShare(items.map((i) => ({ q: queryFromUrl(i.url), t: i.lastVisitTime }))), hours: hourProfile(items.map((i) => i.lastVisitTime)), topics: ids, v: 7, at: now };
  } catch {
    return previous || null;
  }
}

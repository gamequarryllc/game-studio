// Removes noise visits from your local browser history, so your own history
// stays clean. It never removes a page you had visited yourself before, and
// it deletes nothing on any server.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { queryFromUrl, measureStyle, matchTopics } from '../engine/userStyle.js';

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

/**
 * Measure how you word searches (userStyle.js) from your own history from
 * before Elsewise was installed, so none of its noise is counted. Keeps only
 * four averages and the ids of catalogue topics your searches touch; the
 * searches themselves are not stored.
 */
export async function measureUserStyle(installedAt, previous, now = Date.now(), topics = []) {
  if (previous && previous.topics && now - previous.at < STYLE_REFRESH_MS) return previous;
  if (!api.history) return previous || null;
  try {
    const items = await api.history.search({ text: '', startTime: 0, endTime: installedAt, maxResults: 20000 });
    const queries = items.map((i) => queryFromUrl(i.url)).filter(Boolean);
    // Topic ids only (which catalogue topics your searches touch), no searches.
    return { ...measureStyle(queries), topics: matchTopics(queries, topics).map((t) => t.id), at: now };
  } catch {
    return previous || null;
  }
}

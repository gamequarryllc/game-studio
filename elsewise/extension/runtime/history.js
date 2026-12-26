// Removes noise visits from your local browser history, so your own history
// stays clean. It never removes a page you had visited yourself before, and
// it deletes nothing on any server.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { queryFromUrl, measureStyle, matchTopics, dayDispersion, fixShare, hourProfile, singleShare, SEARCH_HOURS_MIN, titleMin, fragmentShare, hostLabels, searchGaps, activeWeeks, clickShares, onSearchHost } from '../engine/userStyle.js';
import { ownActivity } from '../engine/budget.js';
import { entryShare } from '../engine/entry.js';
import { accountHostOf } from '../engine/personas.js';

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
 * What a monthly re-read may change (round 29): only what was never measured.
 * Chrome keeps about 90 days of history, so the history from before install
 * runs out, and a light searcher may have no searches of their own in the
 * window. Before this, a quiet spell reset pace to the 3-a-day default (a
 * burst of fake searches while the user was silent) and wording, hours and
 * topics to the population's. Round 29 then tested re-reading wording and
 * topics from the user's own later searches (pace held): user A hid worse
 * (0 of 8 strict judges against 7 of 16 for the install-day style) and masked
 * no better (0 of 8 against 1 of 8). So a value measured once is kept, as in
 * every judged round, and personas keep their own pace (Alex, 2026-12-05).
 * A re-read fills in only what is missing: no searches before install (pace,
 * wording), no hour profile, no topics, no activity budget.
 */
export function keepUnmeasured(previous, fresh) {
  if (!previous || previous.v !== fresh.v) return fresh;
  const out = { ...fresh };
  if (previous.n > 0) for (const k of ['n', 'oneWord', 'lower', 'capFirst', 'question', 'meanWords', 'repeat', 'fix', 'single', 'fragment']) if (k in previous) out[k] = previous[k];
  if (previous.perDay > 0) for (const k of ['perDay', 'dispersion']) if (k in previous) out[k] = previous[k];
  if (previous.hours) out.hours = previous.hours;
  if (previous.gaps) out.gaps = previous.gaps;
  if (previous.weeks) out.weeks = previous.weeks;
  if (previous.searchHours) out.searchHours = previous.searchHours;
  if (previous.topics?.length) out.topics = previous.topics;
  if (previous.activity) out.activity = previous.activity;
  if (previous.entry?.share != null) out.entry = previous.entry;
  if (previous.clicks) out.clicks = previous.clicks;
  return out;
}

export async function measureUserStyle(installedAt, previous, now = Date.now(), topics = [], noise = null) {
  if (previous && previous.topics && previous.perDay != null && 'dispersion' in previous && previous.v === 9 && 'clicks' in previous && now - previous.at < STYLE_REFRESH_MS) return previous;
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
    // Round 31: half-typed site names, against the sites in your history.
    const fragment = fragmentShare(queries, items.filter((i) => !queryFromUrl(i.url)).flatMap((i) => hostLabels(i.url)));
    // Where your searches start: the address bar, or an engine's home page.
    const entry = entryShare(searches.map((i) => i.url));
    // How many results you open from one results page (CLICKS): the other
    // sites you went to before your next search. Not after install, where
    // persona pages can't be told apart from yours.
    const clicks = afterInstall ? null : clickShares(searches.map((i) => ({ q: queryFromUrl(i.url), t: i.lastVisitTime || 0 })), items.filter((i) => !queryFromUrl(i.url) && !onSearchHost(i.url) && !(i.typedCount > 0)).map((i) => ({ t: i.lastVisitTime || 0, host: siteOf(i.url) })));
    const fresh = { ...measureStyle(queries), fragment, entry, perDay: spanDays ? visits / spanDays : 0, dispersion: dayDispersion(times, spanDays), fix: fixShare(searches.map((i) => ({ q: queryFromUrl(i.url), t: i.lastVisitTime }))), hours: hourProfile(hourTimes), searchHours: hourProfile(times, undefined, SEARCH_HOURS_MIN), single: singleShare(times), gaps: searchGaps(times), weeks: activeWeeks(times, spanDays), topics: ids, activity, clicks, afterInstall, v: 9, at: now };
    return keepUnmeasured(previous, fresh);
  } catch {
    return previous || null;
  }
}

/**
 * ACCOUNTS: times of your visits in the last 90 days to the given provider
 * sites (accounts.json), from the browser history: { host: [times] }. The
 * noise tab's own loads are told apart afterwards (personas.js
 * ownAccountHosts). Nothing else of the history is read or kept. Null if
 * the history can't be read.
 */
export async function accountSiteVisits(hosts, now = Date.now()) {
  if (!api.history) return null;
  const since = now - 90 * 864e5;
  const out = {};
  try {
    for (const host of hosts) {
      const items = await api.history.search({ text: host, startTime: since, maxResults: 50 });
      const times = [];
      for (const it of items) {
        if (accountHostOf(it.url, [host]) !== host) continue;
        for (const v of await api.history.getVisits({ url: it.url })) if (v.visitTime >= since) times.push(v.visitTime);
      }
      if (times.length) out[host] = times;
    }
  } catch {
    return null;
  }
  return out;
}

function siteOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// Behaviour model. Every number that comes from research says where it came
// from; numbers that are our own tuning defaults say so too.
// Full table with links: docs/behavior-model.md
// SPDX-License-Identifier: GPL-3.0-or-later

import { editDistance } from './userStyle.js';

export const MODEL = {
  // Jansen, Booth & Spink (2009), "Patterns of query reformulation during Web
  // searching", JASIST 60(7). About 72% of sessions have one query, 16% two,
  // and the rest three or more.
  queriesPerSession: { one: 0.72, two: 0.16, threePlus: 0.12, maxQueries: 6 },

  // Same study: mean query length of about 2.8 words. Used to check the
  // generated phrasing, not to cut queries.
  meanQueryWords: 2.8,

  // Same study: shares of follow-up queries by type. Reformulation 23%,
  // specialisation 16%, generalisation 7%, content change 12%. We normalise
  // over these four (the rest of their categories are new sessions/repeats).
  transitions: { reformulate: 0.23, specialize: 0.16, generalize: 0.07, switchTopic: 0.12 },

  // Jansen, Spink, Blakely & Koshman (2007), "Defining a session on Web search
  // engines", JASIST 58(6). Session boundaries come from inactivity gaps; we
  // keep at least 30 minutes between two sessions of the same persona so each
  // one reads as a separate session.
  minSessionGapMinutes: 30,

  // Liu, White & Dumais (2010), "Understanding web browsing behaviors through
  // Weibull analysis of dwell time", SIGIR. Dwell time follows a Weibull
  // distribution with shape < 1 ("negative aging") on 99% of pages: most
  // leaves happen in the first 10-20 s, survivors past 30 s often stay
  // minutes. Shape 0.75 and scale 40 s give a median of about 25 s and a mean
  // of about 48 s; the exact fit is a tuning default checked against M4.
  dwell: { shape: 0.75, scaleSeconds: 40, minSeconds: 4, maxSeconds: 600 },

  // Nielsen Norman Group (2018), "Scrolling and attention": 57% of viewing
  // time is above the fold, 74% within the first two screenfuls.
  attentionByScreen: [0.57, 0.17],

  // Article pages. Chartbeat publisher data (Haile, Time 2014, about 2 billion
  // visits; Manjoo, Slate 2013): 71% of visitors scroll at all on a normal
  // article, about half of Slate readers reached the middle of a story, and
  // 66% of engaged time on media pages is below the fold (86% on Slate); 55%
  // of visitors spend under 15 s actively on a page. A visit shorter than 10 s
  // stays on the first screen (about 29% of visits under the dwell model
  // above); the rest stop at a depth that half of all visits pass the middle
  // of; a quarter of a scroller's time goes to the first screen. Starting
  // shapes from 2013-14 averages.
  articleScroll: { noScrollUnderSeconds: 10, scrollShare: 0.71, middleShare: 0.5, firstScreenShare: 0.25 },

  // Tuning defaults from the spec's starting pacing (to be tuned against M4):
  sessionsPerPersonaPerDay: [2, 6],
  pagesPerSession: [2, 15],
  // Probability of opening 0..3 results from one results page. Tuning default.
  serpClicks: [[0, 0.2], [1, 0.52], [2, 0.2], [3, 0.08]],
  // Click probability falls steeply with result rank (strong position bias;
  // Joachims et al. 2005, "Accurately interpreting clickthrough data as
  // implicit feedback", SIGIR). The exact weights are a tuning default.
  rankWeights: [0.34, 0.2, 0.13, 0.09, 0.07, 0.05, 0.04, 0.03, 0.03, 0.02],
  // Chance of following one more in-page link from an article. Tuning default.
  followLinkChance: 0.3,
  maxLinkDepth: 2,
};

/** Number of queries in a session: 1 (72%), 2 (16%), 3+ (12%, geometric). */
export function sampleQueryCount(rng, single = null) {
  const q = MODEL.queriesPerSession;
  // single: the user's own share of one-search sessions (userStyle), if known;
  // two and three-plus keep the study's proportions between them.
  const one = Number.isFinite(single) ? Math.min(0.95, Math.max(0.2, single)) : q.one;
  const two = (1 - one) * (q.two / (q.two + q.threePlus));
  const r = rng.next();
  if (r < one) return 1;
  if (r < one + two) return 2;
  let n = 3;
  while (n < q.maxQueries && rng.chance(0.4)) n++;
  return n;
}

/** Mean of sampleQueryCount for a share of one-search sessions. */
export function meanQueryCount(single = null) {
  const q = MODEL.queriesPerSession;
  const one = Number.isFinite(single) ? Math.min(0.95, Math.max(0.2, single)) : q.one;
  const two = (1 - one) * (q.two / (q.two + q.threePlus));
  let more = 0;
  let p = 1;
  for (let n = 3; n <= q.maxQueries; n++) {
    more += n * p * (n < q.maxQueries ? 0.6 : 1);
    p *= 0.4;
  }
  return one + 2 * two + (1 - one - two) * more;
}

/** Type of the next query within a session. */
export function sampleTransition(rng) {
  const t = MODEL.transitions;
  return rng.weighted([
    ['reformulate', t.reformulate],
    ['specialize', t.specialize],
    ['generalize', t.generalize],
    ['switchTopic', t.switchTopic],
  ]);
}

/** Weibull sample via inverse transform. */
export function weibull(rng, shape, scale) {
  const u = Math.min(rng.next(), 1 - 1e-12);
  return scale * Math.pow(-Math.log(1 - u), 1 / shape);
}

/**
 * Seconds to stay on a page. `speed` > 1 reads faster (persona habit),
 */
export function sampleDwellSeconds(rng, { speed = 1 } = {}) {
  const d = MODEL.dwell;
  const s = weibull(rng, d.shape, d.scaleSeconds) / speed;
  return Math.round(Math.min(d.maxSeconds, Math.max(d.minSeconds, s)));
}

/**
 * How the dwell time is spread over the page, by screenful. Returns a list of
 * { screen, seconds } in reading order. Follows the NN/g attention falloff:
 * the first screen gets ~57%, the second ~17%, the rest decays.
 */
export function scrollPlan(rng, dwellSeconds, screens, kind = 'serp') {
  const n = Math.max(1, Math.floor(screens));
  if (kind === 'read') return articleScrollPlan(rng, dwellSeconds, n);
  // Short visits rarely scroll far: depth grows with dwell.
  const reach = Math.max(1, Math.min(n, Math.round(1 + Math.log2(1 + dwellSeconds / 15) * rng.range(0.6, 1.4))));
  const [a0, a1] = MODEL.attentionByScreen;
  const weights = [];
  for (let i = 0; i < reach; i++) {
    if (i === 0) weights.push(a0);
    else if (i === 1) weights.push(a1);
    else weights.push((1 - a0 - a1) * Math.pow(0.6, i - 2) * 0.4);
  }
  const total = weights.reduce((s, w) => s + w, 0);
  return weights.map((w, i) => ({
    screen: i,
    seconds: Math.max(1, Math.round((dwellSeconds * w * rng.range(0.8, 1.2)) / total)),
  }));
}

/**
 * An article read (MODEL.articleScroll): short visits stay on the first
 * screen; the rest scroll to a depth x of the page drawn as P(x <= q) = q^a,
 * with a set so that half of all visits pass the middle; a quarter of the time
 * on the first screen, the rest over the screens below, a little less each.
 */
export function articleScrollPlan(rng, dwellSeconds, screens) {
  const m = MODEL.articleScroll;
  if (dwellSeconds < m.noScrollUnderSeconds || screens < 2) return [{ screen: 0, seconds: Math.max(1, Math.round(dwellSeconds)) }];
  const a = Math.log(1 - m.middleShare / m.scrollShare) / Math.log(0.5);
  const depth = Math.pow(rng.next(), 1 / a);
  const reach = Math.max(1, Math.round(depth * (screens - 1)));
  const below = Array.from({ length: reach }, (_, i) => Math.pow(0.85, i) * rng.range(0.8, 1.2));
  const sum = below.reduce((x, y) => x + y, 0);
  const first = Math.max(1, Math.round(dwellSeconds * m.firstScreenShare));
  return [{ screen: 0, seconds: first }, ...below.map((w, i) => ({ screen: i + 1, seconds: Math.max(1, Math.round(((dwellSeconds - first) * w) / sum)) }))];
}

// Research knob (off until judged): how many results one results page
// opens, from the user's own history (userStyle clickShares), shrunk toward
// the population. Google's activity export lists every result opened from
// its results pages ("Visited ..."), so an analyst sees this count beside
// each search. MODEL.serpClicks opens 2 or more results after 28% of
// searches; people rarely do: 92.9% of query sessions have no more than one
// click (Kravi et al. 2016, US Yahoo logs, May 2015) and 58.5% of US Google
// searches end without one (SparkToro/Datos 2024, desktop and mobile
// together). Two against three or more keep MODEL.serpClicks' proportions
// (ours). priorN: the population counts as 20 searches, as entry.js's
// address-bar prior does (ours).
export const CLICKS = {
  own: false,
  prior: [[0, 0.585], [1, 0.344], [2, 0.051], [3, 0.02]],
  priorN: 20,
};

/** Weights for 0..3 results opened from one results page. */
export function clickWeights(style) {
  if (!CLICKS.own) return MODEL.serpClicks;
  const own = style?.clicks;
  const n = Number.isFinite(own?.n) && Array.isArray(own?.shares) ? own.n : 0;
  const shares = n ? own.shares : [];
  return CLICKS.prior.map(([k, p], i) => [k, (CLICKS.priorN * p + n * (shares[i] || 0)) / (CLICKS.priorN + n)]);
}

export function sampleSerpClicks(rng, weights = MODEL.serpClicks) {
  return rng.weighted(weights);
}

/**
 * With CLICKS.own: a typo that the persona retypes right away opens nothing
 * (people retype instead of reading its results). q is this search, next the
 * session's next one, clean the session's searches spelled right (lowercase,
 * planner.js finish), fragment its half-typed start, if any.
 */
export function retypedTypo(q, next, clean, fragment = null) {
  if (!CLICKS.own || next == null || !Array.isArray(clean) || q === fragment) return false;
  const a = String(q).toLowerCase();
  const b = String(next).toLowerCase();
  return a !== b && !clean.includes(a) && clean.includes(b) && editDistance(a, b, 2) <= 2;
}

/** Index into a list of n results, biased toward the top. */
export function pickRank(rng, n) {
  if (n <= 0) return -1;
  const w = MODEL.rankWeights.slice(0, n);
  while (w.length < n) w.push(0.01);
  return rng.weighted(w.map((x, i) => [i, x]));
}

// One uncorrected typo, of the four single-edit kinds that make up about
// 80% of misspellings (Damerau 1964, CACM 7(3)): a neighbouring key instead
// of the right one, two letters swapped, a letter left out, a letter typed
// twice. Shares are a tuning default; substitutions come first because they
// are the most common error in Dhakal et al. (2018).
export const TYPO_KINDS = [['neighbour', 0.4], ['omit', 0.25], ['swap', 0.2], ['double', 0.15]];
const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

function nextKey(rng, ch) {
  for (const row of ROWS) {
    const i = row.indexOf(ch.toLowerCase());
    if (i >= 0) return rng.pick([row[i - 1], row[i + 1]].filter(Boolean));
  }
  return null;
}

/** Introduce one realistic typo; returns the text unchanged if none fits. */
export function addTypo(rng, text, kind = rng.weighted(TYPO_KINDS)) {
  const idx = [];
  // Not the first letter of the query: people rarely miss that one.
  for (let i = 1; i < text.length - 1; i++) {
    if (/[a-z]/i.test(text[i]) && /[a-z]/i.test(text[i + 1])) idx.push(i);
  }
  // A key pressed twice next to the same letter makes a triple ("babbbel",
  // "staggg", "50mmm"): round 22 year-long judges read those as made up.
  const ok = kind === 'double' ? idx.filter((j) => text[j] !== text[j + 1] && text[j] !== text[j - 1]) : idx;
  if (!ok.length) return text;
  const i = rng.pick(ok);
  if (kind === 'swap') return text.slice(0, i) + text[i + 1] + text[i] + text.slice(i + 2);
  if (kind === 'omit') return text.slice(0, i) + text.slice(i + 1);
  if (kind === 'double') return text.slice(0, i + 1) + text[i] + text.slice(i + 1);
  const k = nextKey(rng, text[i]);
  return k ? text.slice(0, i) + k + text.slice(i + 1) : text.slice(0, i) + text.slice(i + 1);
}

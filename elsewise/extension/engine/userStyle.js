// How the user words searches, measured on this computer from their own
// browser history from before Elsewise was installed, so persona searches
// look like the same person typed them (red team round 3: persona searches
// were easy to tell apart from a real user's by length, one-word searches,
// capitals and question forms). Only six averages are kept; the searches
// themselves are never stored or sent anywhere.
// SPDX-License-Identifier: GPL-3.0-or-later

const QUESTION = /^(how|what|why|when|where|which|who|is|are|can|do|does|should)\b/i;

/** Population defaults, used until the user's own history says otherwise. */
export const POPULATION_STYLE = {
  oneWord: 0.31, // Jansen, Spink & Saracevic 2000: about one in three queries had one term
  lower: 0.85, // assumption: most people don't capitalise searches; replaced by the user's own share
  capFirst: 0.1, // assumption: a capital first letter and nothing else (a phone keyboard's habit); replaced by the user's own share
  question: 0.032, // White, Richardson & Yih 2015: 3.2% of queries are plainly questions
  fix: 0.075, // assumption: 12.5% of searches carry a typo (Cucerzan & Brill 2004) x 60% retried (planner TYPO_RETRY)
  repeat: 0.25, // assumption under Teevan et al. 2007 ("as many as 40%" of queries re-find); replaced by the user's own share
  single: 0.72, // Jansen, Booth & Spink 2009: about 72% of sessions have one query (behavior.js queriesPerSession)
};

/** Shrink the user's numbers toward the population when there are few searches. */
const PRIOR_N = 60;

const SEARCH_HOSTS = [/(^|\.)google\.[a-z.]+$/, /(^|\.)bing\.com$/, /(^|\.)duckduckgo\.com$/, /(^|\.)search\.brave\.com$/];

/** The search text in a results-page URL, or null. */
export function queryFromUrl(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!SEARCH_HOSTS.some((re) => re.test(u.hostname))) return null;
  if (!/^\/(search)?$/.test(u.pathname) && u.pathname !== '/html/') return null;
  const q = u.searchParams.get('q');
  return q && q.trim() ? q.trim() : null;
}

const words = (q) => q.split(/\s+/).filter(Boolean);

/**
 * Averages over a list of search strings. Repeats count once, except in
 * `repeat`: the share of searches that repeat an earlier one (each list entry
 * is one search on one occasion).
 */
export function measureStyle(queries) {
  const all = queries.map((q) => q.trim()).filter(Boolean);
  const uniq = [...new Set(all)];
  const n = uniq.length;
  if (!n) return { n: 0 };
  const share = (f) => uniq.filter(f).length / n;
  return {
    n,
    oneWord: share((q) => words(q).length === 1),
    lower: share((q) => q === q.toLowerCase()),
    // Round 22: a capital that is only the first letter ("Etf", "Schwab") is a
    // phone keyboard's mark; a judge caught personas doing it for a user whose
    // few capitals were of another kind (pasted, brand-cased text).
    capFirst: share((q) => /^\p{Lu}[^\p{Lu}]*$/u.test(q)),
    question: share((q) => QUESTION.test(q) || q.endsWith('?')),
    meanWords: uniq.reduce((s, q) => s + words(q).length, 0) / n,
    repeat: 1 - new Set(all.map((q) => q.toLowerCase())).size / all.length,
  };
}

/**
 * Share of activity in each local hour of the day (24 numbers summing to 1),
 * from visit times in history before install. Null with under `min` times
 * (50 visits by default). Only the 24 shares are kept.
 */
/**
 * Round 31 (style learner): half-typed site names. Share of searches that are
 * 1 to 4 letters, no space, and the start of a site the user visits ("y" for
 * youtube, "lin" for linkedin): the address bar sent before autocomplete
 * finished. Judges named these as the owner's mark in nearly every round, and
 * personas made none. hosts: the site-name labels from the user's history.
 * Null without searches.
 */
export function fragmentShare(queries, hosts) {
  const all = queries.map((q) => String(q).trim()).filter(Boolean);
  if (!all.length) return null;
  const labels = [...new Set(hosts)].filter((h) => h.length >= 2);
  const isFragment = (q) => /^[a-z]{1,4}$/i.test(q) && labels.some((h) => h.length > q.length && h.startsWith(q.toLowerCase()));
  return all.filter(isFragment).length / all.length;
}

const NOT_A_NAME = new Set(['www', 'com', 'org', 'net', 'io', 'co', 'gov', 'edu', 'us', 'uk', 'ai', 'app', 'm', 'en']);
/** Site-name labels of a URL's host: https://www.linkedin.com/feed -> ["linkedin"]. */
export function hostLabels(url) {
  try {
    return new URL(url).hostname.toLowerCase().split('.').filter((l) => l && !NOT_A_NAME.has(l) && !/^\d+$/.test(l));
  } catch {
    return [];
  }
}

export function hourProfile(times, hourOf = (t) => new Date(t).getHours(), min = 50) {
  const list = (times || []).filter(Boolean);
  if (list.length < min) return null;
  const c = new Array(24).fill(0);
  for (const t of list) c[hourOf(t)]++;
  return c.map((x) => Math.round((x / list.length) * 1000) / 1000);
}

/** Levenshtein distance, stopping early above `max`. */
export function editDistance(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Share of the user's search sessions with a single search (a gap of 30
 * minutes or more starts a new session). Round 16: personas ran 2-8 searches
 * in a row far more often than the owner (35% single vs 65%), which an AI
 * judge read as "a buyer's guide". times: ms of each search; null under 20.
 */
export const SESSION_GAP_MS = 30 * 60000;
export function singleShare(times) {
  const list = (times || []).filter(Boolean).sort((a, b) => a - b);
  if (list.length < 20) return null;
  let sessions = 0;
  let single = 0;
  let run = 1;
  for (let i = 1; i <= list.length; i++) {
    if (i < list.length && list[i] - list[i - 1] < SESSION_GAP_MS) { run++; continue; }
    sessions++;
    if (run === 1) single++;
    run = 1;
  }
  return single / sessions;
}

/**
 * How many results the user opens from one results page (CLICKS,
 * behavior.js): for each search, the other sites they went to before their
 * next search, at most CLICK_WINDOW_MS later, counted by site, 3 at most.
 * pages: [{ t, host }] of pages that are not search pages and were not
 * reached by typing their address. Chrome keeps one last visit time per
 * address, so a page visited again later is missed (counts lean low).
 * -> { n, shares: [none, one, two, three or more] }, null under 20 searches.
 */
export const CLICK_WINDOW_MS = 10 * 60000;
export function clickShares(searches, pages) {
  // searches: [{ q, t }] (or bare times). A typo retyped within 3 minutes
  // (the fixShare rule) is left out: personas' retyped typos open nothing
  // already (behavior.js retypedTypo), so counting the user's would count
  // those twice.
  const list = (searches || []).map((x) => (typeof x === 'number' ? { t: x } : x)).filter((x) => x && x.t).sort((a, b) => a.t - b.t);
  const near = (a, b) => a.q && b.q && b.t - a.t < 3 * 60000 && a.q.length >= 4 && a.q.toLowerCase() !== b.q.toLowerCase() && editDistance(a.q.toLowerCase(), b.q.toLowerCase(), 2) <= 2;
  const kept = list.filter((x, i) => !(i + 1 < list.length && near(x, list[i + 1])));
  if (kept.length < 20) return null;
  const ps = (pages || []).filter((p) => p && p.t && p.host).sort((a, b) => a.t - b.t);
  const counts = [0, 0, 0, 0];
  let j = 0;
  for (let i = 0, li = 0; i < kept.length; i++) {
    const t = kept[i].t;
    while (li < list.length && list[li].t <= t) li++;
    const end = Math.min(li < list.length ? list[li].t : Infinity, t + CLICK_WINDOW_MS);
    while (j < ps.length && ps[j].t <= t) j++;
    const hosts = new Set();
    for (let k = j; k < ps.length && ps[k].t < end; k++) hosts.add(ps[k].host);
    counts[Math.min(3, hosts.size)]++;
  }
  return { n: kept.length, shares: counts.map((c) => c / kept.length) };
}

/** True for a search engine's own address (its results or home page). */
export function onSearchHost(url) {
  try { return SEARCH_HOSTS.some((re) => re.test(new URL(url).hostname)); } catch { return false; }
}

/**
 * How long the user takes between searches in one sitting (round 32): the
 * median minutes between back-to-back searches under 30 minutes apart, and
 * the spread of their logarithm. Null with fewer than 5 such gaps.
 */
export function searchGaps(times) {
  const list = (times || []).filter(Boolean).sort((a, b) => a - b);
  const mins = [];
  for (let i = 1; i < list.length; i++) {
    const g = (list[i] - list[i - 1]) / 60000;
    if (g > 0 && g < SESSION_GAP_MS / 60000) mins.push(g);
  }
  if (mins.length < 5) return null;
  mins.sort((a, b) => a - b);
  const logs = mins.map((g) => Math.log(g));
  const mean = logs.reduce((a, b) => a + b, 0) / logs.length;
  const sd = Math.sqrt(logs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, logs.length - 1));
  return { med: mins[Math.floor(mins.length / 2)], sd, n: mins.length };
}

/**
 * Share of the user's searches that were retyped within 3 minutes with a
 * small spelling change (a typo fixed by searching again). timed: [{ q, t }].
 * Round 7: persona typos looked "planted" next to the owner's.
 */
export function fixShare(timed) {
  const list = (timed || []).filter((x) => x.q && x.t).sort((a, b) => a.t - b.t);
  if (list.length < 20) return null;
  let fixes = 0;
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1].q.toLowerCase();
    const b = list[i].q.toLowerCase();
    if (a !== b && list[i].t - list[i - 1].t < 3 * 60000 && a.length >= 4 && editDistance(a, b, 2) <= 2) fixes++;
  }
  return fixes / list.length;
}

/**
 * How bursty the user's searching is: variance over mean of searches per
 * calendar day across the span (1 = steady Poisson; real people are higher).
 * times: ms of each search. Null with fewer than 20 searches.
 */
export function dayDispersion(times, spanDays) {
  if (!times?.length || times.length < 20 || !(spanDays >= 7)) return null;
  const end = Math.max(...times);
  const counts = new Array(Math.ceil(spanDays)).fill(0);
  for (const t of times) {
    const d = Math.floor((end - t) / 864e5);
    if (d < counts.length) counts[d]++;
  }
  const m = counts.reduce((a, b) => a + b, 0) / counts.length;
  const v = counts.reduce((a, c) => a + (c - m) ** 2, 0) / counts.length;
  return m > 0 ? v / m : null;
}

/**
 * How the user's searching comes and goes from week to week (round 37): the
 * share of whole 7-day weeks in the span with at least one search, and the
 * mean length in weeks of a run of active weeks. times: ms of each search.
 * Null with fewer than 10 searches or under 4 whole weeks.
 */
export function activeWeeks(times, spanDays) {
  if (!times?.length || times.length < 10 || !(spanDays >= 28)) return null;
  const end = Math.max(...times);
  const n = Math.floor(spanDays / 7);
  const on = new Array(n).fill(false);
  for (const t of times) {
    const w = Math.floor((end - t) / (7 * 864e5));
    if (w < n) on[w] = true;
  }
  const active = on.filter(Boolean).length;
  let runs = 0;
  for (let i = 0; i < n; i++) if (on[i] && (i === 0 || !on[i - 1])) runs++;
  return { share: active / n, run: runs ? active / runs : n, weeks: n };
}

/** Blend the user's measured style with the population defaults. */
export function targetStyle(user) {
  const w = user?.n ? user.n / (user.n + PRIOR_N) : 0;
  const mix = (k) => (w ? w * user[k] + (1 - w) * POPULATION_STYLE[k] : POPULATION_STYLE[k]);
  const repeat = user?.repeat != null ? mix('repeat') : POPULATION_STYLE.repeat;
  const fix = user?.fix != null ? mix('fix') : POPULATION_STYLE.fix;
  const single = user?.single != null ? mix('single') : POPULATION_STYLE.single;
  const capFirst = user?.capFirst != null ? mix('capFirst') : POPULATION_STYLE.capFirst;
  return { oneWord: mix('oneWord'), lower: mix('lower'), question: mix('question'), capFirst, repeat, fix, single, basedOn: user?.n || 0 };
}

/**
 * The style numbers the on-device writer gets: the user's own measured
 * numbers where the app has them, population defaults where it has none.
 * Round 35: the blended numbers above pulled a terse user's capital first
 * letters from 3% to 8%, and strict judges caught the personas more often
 * (hide 5 of 8 against 8 of 8); every judged writer run used the measured
 * numbers. Typing (planner.js) still uses targetStyle.
 * questionTarget (round 55, ASK, read by the writer only with that knob on):
 * the blended question share, so a terse user with few searches and no
 * questions yet still asks one now and then, as people do (3.2%).
 */
export function writerStyle(user) {
  const target = targetStyle(user);
  const own = user?.n ? user : null;
  const pick = (k) => (own && own[k] != null ? own[k] : target[k]);
  return { oneWord: pick('oneWord'), lower: pick('lower'), question: pick('question'), capFirst: pick('capFirst'), ...(own && own.meanWords != null ? { meanWords: own.meanWords } : {}), questionTarget: target.question };
}

const FILLER = new Set(['best', 'cheap', 'top', 'good', 'affordable', 'budget', 'easy', 'new', 'used', 'review', 'reviews', 'price', 'cost', 'near', 'me', 'for', 'in', 'the', 'a', 'to', 'of', 'and', 'vs', 'how', 'what', 'is', 'are', 'tips', 'ideas', 'guide', 'worth', 'it', 'options', 'deals', 'list', 'reddit']);

/** The one word a person would type for this search: the most specific one. */
export function headWord(q, places = []) {
  // Round 5: one-word searches must be a thing, never a place name, a number
  // or a stray adjective ("Philadelphia", "4 person", "temperament").
  const placeWords = new Set(places.flatMap((p) => String(p || '').toLowerCase().split(/\s+/)));
  const ws = words(q).filter((w) => w.length >= 4 && !FILLER.has(w.toLowerCase()) && !/\d/.test(w) && !placeWords.has(w.toLowerCase()));
  if (!ws.length) return null;
  // The head noun comes last in English noun phrases.
  return ws[ws.length - 1];
}

// Label and ad-label words too broad to say a search belongs to one topic.
// Round 17: the catalogue grew to 125 topics, and words like "software",
// "tickets" or "supplies" would have marked unrelated searches as an interest.
const GENERIC = new Set(['music', 'food', 'outdoors', 'home', 'garden', 'plants', 'kitchen', 'recipes', 'travel', 'sports', 'games', 'tech', 'news', 'shopping', 'health', 'beauty', 'fashion', 'cooking',
  'activities', 'apps', 'arts', 'athletic', 'audio', 'auto', 'baby', 'back', 'body', 'budget', 'business', 'care', 'card', 'cards', 'cash', 'casual', 'classes', 'clothing', 'collectibles', 'college', 'computer', 'computers', 'concerts', 'console', 'control', 'country', 'craft', 'culture', 'delivery', 'digital', 'dining', 'education', 'electric', 'electronics', 'energy', 'entertainment', 'equipment', 'family', 'fitness', 'footwear', 'from', 'furniture', 'gadgets', 'game', 'gaming', 'graphic', 'green', 'hardware', 'healthy', 'hobby', 'insurance', 'international', 'kids', 'kits', 'language', 'learning', 'living', 'making', 'meal', 'metals', 'mobile', 'national', 'nutrition', 'office', 'online', 'outdoor', 'parts', 'password', 'personal', 'power', 'precious', 'privacy', 'production', 'products', 'radio', 'reality', 'records', 'rentals', 'repair', 'science', 'security', 'services', 'shows', 'skin', 'small', 'software', 'space', 'storage', 'street', 'streaming', 'style', 'supplies', 'systems', 'technology', 'tickets', 'tools', 'trading', 'vehicles', 'video', 'virtual', 'water', 'working', 'world', 'your',
  'american', 'combat', 'accessories', 'automation', 'basics', 'board', 'books', 'classic', 'content', 'creation', 'credit', 'gear', 'history', 'hobbies', 'lessons', 'machines', 'managers', 'nature', 'notebook', 'phones', 'productivity', 'professional', 'recreation', 'remote', 'road', 'sales', 'series', 'smart', 'specialty', 'subscriptions', 'theme', 'toys', 'true', 'women']);

/**
 * Which catalogue topics the user's own searches touch: a topic counts when
 * at least `min` distinct searches contain one of its specific words (label
 * and ad-label words, generic ones left out). Kept on the computer only;
 * personas use it to start next to the user's interests without copying them.
 */
export function matchTopics(queries, topics, min = 2) {
  const uniq = [...new Set(queries.map((q) => q.toLowerCase()))];
  const out = [];
  for (const t of topics) {
    const words = [...new Set([t.label, ...(t.adLabels || [])].join(' ').toLowerCase().split(/[^a-z0-9-]+/))].filter((w) => w.length >= 4 && !GENERIC.has(w));
    // Round 7: 'keywords' are the words people actually type for the interest
    // ("router", "nas"), whole words only, so short ones are safe.
    const kw = (t.keywords || []).map((k) => k.toLowerCase());
    const esc = (k) => k.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
    const parts = [...words.map((w) => `\\b${esc(w)}`), ...kw.map((k) => `\\b${esc(k)}\\b`)];
    if (!parts.length) continue;
    const re = new RegExp(`(${parts.join('|')})`, 'i');
    const n = uniq.filter((q) => re.test(q)).length;
    if (n >= min) out.push({ id: t.id, n });
  }
  return out.sort((a, b) => b.n - a.n);
}

/**
 * Round 27: the hours of your own searches only, kept beside the all-visits
 * profile. Fewer searches than this and there is no search profile.
 * Assumption (round 27 knob, see planner.js HOUR_FIT.source).
 */
export const SEARCH_HOURS_MIN = 20;

/**
 * Round 28 knob: how many distinct page titles must mention a topic before it
 * counts as one of yours. The fixed rule is 3. With 'adaptive', a thin history
 * (few titles) needs fewer: 1 under 50 titles, 2 under 150, else 3. Round 27:
 * a volunteer's thin 90-day window had few titles, so only one topic (outside
 * their core) passed, the personas drifted into consumer themes, and analysts
 * found the volunteer's core alone; with a desktop-style history whose one
 * topic was one of the owner's core topics, the personas sat next to that
 * core and masking passed (7 of 8, stricter rule). Round 28 rejected
 * 'adaptive' (user A hide 1 of 8 against 5 of 8, mask 0 of 8 against 1 of
 * 8): analysts credited the personas' new near-core searches to the owner.
 * It stays off, for research.
 */
export const TOPIC_MATCH = { titleMin: 3, adaptive: false, thin: [[50, 1], [150, 2]] };
export function titleMin(nTitles) {
  if (TOPIC_MATCH.adaptive) for (const [under, min] of TOPIC_MATCH.thin) if (nTitles < under) return min;
  return TOPIC_MATCH.titleMin;
}

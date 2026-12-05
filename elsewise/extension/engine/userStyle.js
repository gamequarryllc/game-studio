// How the user words searches, measured on this computer from their own
// browser history from before Elsewise was installed, so persona searches
// look like the same person typed them (red team round 3: persona searches
// were easy to tell apart from a real user's by length, one-word searches,
// capitals and question forms). Only five averages are kept; the searches
// themselves are never stored or sent anywhere.
// SPDX-License-Identifier: GPL-3.0-or-later

const QUESTION = /^(how|what|why|when|where|which|who|is|are|can|do|does|should)\b/i;

/** Population defaults, used until the user's own history says otherwise. */
export const POPULATION_STYLE = {
  oneWord: 0.31, // Jansen, Spink & Saracevic 2000: about one in three queries had one term
  lower: 0.85, // assumption: most people don't capitalise searches; replaced by the user's own share
  question: 0.032, // White, Richardson & Yih 2015: 3.2% of queries are plainly questions
  repeat: 0.25, // assumption under Teevan et al. 2007 ("as many as 40%" of queries re-find); replaced by the user's own share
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
    question: share((q) => QUESTION.test(q) || q.endsWith('?')),
    meanWords: uniq.reduce((s, q) => s + words(q).length, 0) / n,
    repeat: 1 - new Set(all.map((q) => q.toLowerCase())).size / all.length,
  };
}

/** Blend the user's measured style with the population defaults. */
export function targetStyle(user) {
  const w = user?.n ? user.n / (user.n + PRIOR_N) : 0;
  const mix = (k) => (w ? w * user[k] + (1 - w) * POPULATION_STYLE[k] : POPULATION_STYLE[k]);
  const repeat = user?.repeat != null ? mix('repeat') : POPULATION_STYLE.repeat;
  return { oneWord: mix('oneWord'), lower: mix('lower'), question: mix('question'), repeat, basedOn: user?.n || 0 };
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

const GENERIC = new Set(['music', 'food', 'outdoors', 'home', 'garden', 'plants', 'kitchen', 'recipes', 'travel', 'sports', 'games', 'tech', 'news', 'shopping', 'health', 'beauty', 'fashion', 'cooking']);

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
    const keys = [...new Set([t.label, ...(t.adLabels || [])].join(' ').toLowerCase().split(/[^a-z0-9-]+/))].filter((w) => w.length >= 4 && !GENERIC.has(w));
    if (!keys.length) continue;
    const re = new RegExp(`\\b(${keys.map((k) => k.replace(/[-]/g, '\\-')).join('|')})`, 'i');
    const n = uniq.filter((q) => re.test(q)).length;
    if (n >= min) out.push({ id: t.id, n });
  }
  return out.sort((a, b) => b.n - a.n);
}

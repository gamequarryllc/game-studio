// Turns personas into a day plan (when sessions happen) and a session plan
// (what gets searched). Pure functions.
// SPDX-License-Identifier: GPL-3.0-or-later

import { MODEL, sampleQueryCount, sampleTransition, addTypo } from './behavior.js';
import { typingHabits, interestRamp, ALT_SELF } from './personas.js';
import { fillTemplate, isBlocked } from './text.js';
import { targetStyle } from './userStyle.js';
import { LEARN, namedQuery } from './learn.js';

const MIN = 60 * 1000;
const HOUR_BUCKETS = { morning: [5, 12], afternoon: [12, 17], evening: [17, 22], night: [21, 27] };

/**
 * Session start times for one persona on one local day.
 * dayStart: local midnight in ms. intensity: 0.5 (low) .. 1.5 (high).
 */
export function planDay(persona, dayStart, rng, { intensity = 1, isWeekend = false } = {}) {
  const [lo, hi] = MODEL.sessionsPerPersonaPerDay;
  let count = rng.int(lo, hi) * intensity * (isWeekend ? persona.rhythm.weekendFactor : 1);
  count = Math.max(1, Math.min(8, Math.round(count)));

  const { wake, sleep, workStart, workEnd } = persona.rhythm;
  const slots = [];
  for (let h = wake; h < sleep; h += 0.25) {
    let w = 1;
    if (!isWeekend && workStart != null && h >= workStart && h < workEnd) w = 0.4; // fewer at work
    if (h >= 12 && h < 13) w *= 1.3; // lunch break bump
    if (h >= 19 && h < 22.5) w *= 1.4; // evening peak
    slots.push([h, w]);
  }
  const gap = MODEL.minSessionGapMinutes / 60;
  const picked = [];
  let guard = 0;
  while (picked.length < count && guard++ < 200) {
    const h = rng.weighted(slots) + rng.range(0, 0.25);
    if (picked.every((p) => Math.abs(p - h) >= gap)) picked.push(h);
  }
  return picked.sort((a, b) => a - b).map((h) => Math.round(dayStart + h * 60 * MIN));
}

function hourBucketBoost(topic, hour) {
  const b = HOUR_BUCKETS[topic.hours];
  if (!b) return 1;
  const h = hour < 5 ? hour + 24 : hour;
  return h >= b[0] && h < b[1] ? 1.6 : 1;
}

function topicPool(topic, slots) {
  return topic.queries.map((q) => fillTemplate(q, slots));
}

const MODIFIERS = ['review', 'price', 'reddit', 'near me', 'for beginners', '{thisYear}', 'cheap'];
const SUFFIXES = ['review', 'reviews', 'price', 'cost', 'reddit', 'near me', 'for beginners', '{thisYear}', 'cheap', 'ideas', 'tips', 'guide', 'worth it', 'pros and cons', 'deals', 'options', 'list'];
const PREFIXES = ['best', 'cheap', 'top', 'good', 'affordable', 'budget', 'easy', 'new', 'used'];
const SYNONYMS = [['cheap', 'affordable', 'budget', 'inexpensive'], ['best', 'top', 'good', 'top rated'], ['reviews', 'ratings', 'review'], ['guide', 'tips', 'advice'], ['price', 'cost', 'prices'], ['near me', 'nearby', 'local'], ['ideas', 'inspiration'], ['vs', 'or', 'versus']];
const HEAD_STOP = new Set(['best', 'cheap', 'good', 'near', 'with', 'from', 'what', 'worth', 'review', 'reviews', 'price', 'cost', 'ideas', 'tips', 'guide', 'beginner', 'beginners', 'easy', 'vs', 'versus', 'list', 'options', 'deals', 'sale', 'free', 'online', 'local', 'nearby', 'reddit', 'this', 'that', 'your', 'when', 'where', 'much', 'basics', 'series', 'season', 'today', 'schedule', 'ranking', 'setup', 'plans', 'comparison', 'problems', 'size', 'limits', 'records', 'search', 'home', 'history', 'basics', 'checklist', 'recipe', 'interview', 'business', 'template', 'software', 'account', 'questions', 'app', 'cooking', 'gaming', 'games']);
// The label's last word counts as a noun only if the topic's own searches
// use it too ("fishing" yes; "basics" from "Investing basics" no).
const labelHead = (t) => {
  const w = String(t?.label || '').split(' ').pop().toLowerCase();
  return w && !HEAD_STOP.has(w) && (t.queries || []).some((q) => q.toLowerCase().split(/\s+/).includes(w)) ? w : null;
};
const SAFE_SUFFIXES = ['reddit', 'reddit', '{thisYear}'];
const QUESTIONS = ['is {q} worth it', 'how much is {q}', 'what is the best {q}', '{q} worth it?', 'how to choose {q}'];

/**
 * Reword a template query the way this persona types (rule C5). Shipped
 * templates are only starting points: per-install style, favourite words,
 * dropped words and question forms make the actual searches differ between
 * installs. The words come from common real query shapes, not headlines (C3).
 */
export function restyle(rng, q, style, slots) {
  const st = { restyle: 0.75, shorten: 0.3, question: 0.1, dropWord: 0.1, local: 0.15, both: 0.1, favorites: [], ...(style || {}) };
  // Round 5: an AI judge spotted reworded searches that no person would type
  // ("living in tips", "mortgage rates today tips"). Reword less often, and
  // keep a rewording only if it still reads like a real search.
  if (!rng.chance(st.restyle * RESTYLE_DAMP)) return q;
  let words = q.split(' ');
  if (words.length > 3 && rng.chance(st.dropWord)) words.splice(rng.int(1, words.length - 1), 1);
  // Shorter is common (mean query ~2.8 words). People drop modifiers and keep
  // the head noun, which comes last in English: keep the last two words.
  const short = words.length >= 3 && rng.chance(st.shorten);
  if (short) words = words.slice(-2);
  // Swap a word for a synonym people also use.
  words = words.map((w) => {
    const set = SYNONYMS.find((s) => s.includes(w.toLowerCase()));
    return set && rng.chance(0.5) ? rng.pick(set) : w;
  });
  let out = words.join(' ');
  const place = slots.city2 || slots.city;
  const hasPlace = (x) => place && x.toLowerCase().includes(String(place).toLowerCase());
  const keep = (x) => (natural(x, slots) ? x.replace(/\s+/g, ' ').trim() : q);
  if (short && rng.chance(0.5)) return keep(out);
  // Round 5: generic place names, prefixes and suffixes glued onto any search
  // produced things no one types ("cheap like succession in philadelphia",
  // "anime this season ideas"). Only add-ons that fit nearly any search stay.
  if (rng.chance(st.both)) out = `${out} ${fillTemplate(rng.pick(SAFE_SUFFIXES), slots)}`;
  return keep(out);
}

/** Reword at most this share of the persona's own rate (round 5). */
const RESTYLE_DAMP = 0.6;
const DANGLING = new Set(['in', 'for', 'to', 'of', 'the', 'a', 'an', 'vs', 'or', 'with', 'near', 'and', 'on', 'at', 'is', 'how', 'what', 'best', 'top', 'cheap', 'good']);
const STARTS_BAD = new Set(['this', 'that', 'these', 'those', 'in', 'for', 'to', 'of', 'vs', 'versus', 'or', 'with', 'and', 'on', 'at', 'tips', 'ideas', 'guide', 'list', 'options', 'review', 'reviews', 'price', 'cost']);

/**
 * Does a reworded search still read like something a person types? Rejects
 * fragments that end on a function word, start with one, repeat a word,
 * stack two modifiers on a bare number, or ask a question about a fragment.
 */
export function natural(q, slots = {}) {
  const w = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!w.length) return false;
  if (DANGLING.has(w[w.length - 1]) || STARTS_BAD.has(w[0])) return false;
  if (/^\d+$/.test(w[0]) && w.length <= 2) return false;
  if (new Set(w).size < w.length) return false;
  // Only a place left ("new york" after shortening).
  const places = [slots.city, slots.city2, slots.state].filter(Boolean).map((x) => String(x).toLowerCase());
  if (places.includes(w.join(' '))) return false;
  // Two add-ons stacked ("meal prep ideas review", "near me price").
  const ADDON = new Set([...STARTS_BAD, 'cheap', 'reddit', 'me', 'deals', 'sale', 'beginners']);
  if (w.length >= 3 && ADDON.has(w[w.length - 1]) && ADDON.has(w[w.length - 2])) return false;
  if (w.includes('me') && w[w.length - 1] !== 'me') return false; // "near me" goes last
  // "living in tips": a preposition with only a generic add-on after it.
  if (w.length >= 2 && ['in', 'for', 'to', 'of', 'with', 'near'].includes(w[w.length - 2]) && STARTS_BAD.has(w[w.length - 1])) return false;
  if (/^(is|how much is|what is the best|where to find|how to choose)\b/.test(w.join(' ')) && w.length > 7) return false;
  return true;
}

/**
 * Plan one session for a persona.
 * opts: { now, blocked, searchesLeft, hour }
 */
export function planSession(persona, data, rng, opts = {}) {
  const now = opts.now ?? Date.now();
  const hour = opts.hour ?? new Date(now).getHours();
  const blocked = opts.blocked || [];
  const year = new Date(now).getFullYear();
  const baseSlots = { city: persona.city, state: persona.arc?.slots?.state, thisYear: String(year), nextYear: String(year + 1) };
  // Mostly the persona's own (the user's) region; now and then a trip elsewhere.
  if (data.population?.cities && rng.chance(ALT_SELF.travelChance)) baseSlots.city = rng.pick(data.population.cities.map((c) => c[0]).filter((c) => c !== persona.city));

  const topics = persona.interests
    .map((i) => ({ i, t: data.topics.find((t) => t.id === i.topicId) }))
    .filter((x) => x.t);

  const arcDef = persona.arc && data.arcs.find((a) => a.id === persona.arc.arcId);
  const useArc = arcDef && rng.chance(0.6);

  let label;
  let kind;
  let learnKey;
  let pools; // { current, narrower, broader }
  let switchPool;
  if (useArc) {
    kind = 'arc';
    label = persona.arc.label;
    learnKey = `arc:${persona.arc.arcId}`;
    const slots = { ...persona.arc.slots, ...baseSlots, city: persona.city };
    const st = ['broad', 'narrow', 'decision'];
    const i = st.indexOf(persona.arc.stage);
    const poolFor = (k) => (arcDef.stages[k] ? arcDef.stages[k].queries.map((q) => fillTemplate(q, slots)) : null);
    pools = { current: poolFor(st[i]), narrower: poolFor(st[i + 1]) || poolFor(st[i]), broader: poolFor(st[i - 1]) || poolFor(st[i]) };
  } else {
    kind = 'interest';
    const choice = rng.weighted(topics, (x) => x.i.weight * interestRamp(x.i, now) * hourBucketBoost(x.t, hour));
    if (!choice) return null;
    label = choice.t.label;
    learnKey = `topic:${choice.t.id}`;
    pools = { current: topicPool(choice.t, baseSlots) };
    pools.narrower = pools.current;
    pools.broader = pools.current;
  }
  const nouns = (list) => (list || []).filter(Boolean).map((x) => String(x).toLowerCase()).filter((x) => x && !/[&/]/.test(x) && x.split(' ').length <= 2 && !isBlocked(x, blocked));
  // Words a topic keeps coming back to (in two or more of its searches) are
  // its nouns: "bike", "sourdough", "tent". Not ad-category words
  // ("entertainment", "wellness"): nobody searches those.
  const recurring = (qs) => {
    const c = new Map();
    for (const q of qs || []) for (const w of new Set(q.toLowerCase().split(/\s+/))) if (w.length >= 4 && !/[\d{}]/.test(w) && !HEAD_STOP.has(w)) c.set(w, (c.get(w) || 0) + 1);
    const lastWords = new Set((qs || []).map((q) => q.toLowerCase().split(/\s+/).pop()));
    return [...c].filter(([w, n]) => n >= 2 && lastWords.has(w)).map(([w]) => w);
  };
  const topicDef = kind === 'interest' ? data.topics.find((t) => t.label === label) : null;
  const heads = kind === 'arc'
    ? nouns([...['car_model', 'dog_breed', 'destination'].map((k) => persona.arc.slots?.[k]).filter((v) => v && label.includes(v)), ...recurring(Object.values(arcDef.stages).flatMap((st) => st.queries))])
    : nouns([labelHead(topicDef), ...recurring(topicDef?.queries)]);
  const others = topics.filter((x) => x.t.label !== label && interestRamp(x.i, now) > 0);
  switchPool = others.length ? topicPool(rng.weighted(others, (x) => x.i.weight * interestRamp(x.i, now)).t, baseSlots) : pools.current;

  const clean = (list) => (list || []).filter((q) => q && !isBlocked(q, blocked));
  pools.current = clean(pools.current);
  pools.narrower = clean(pools.narrower);
  pools.broader = clean(pools.broader);
  switchPool = clean(switchPool);
  if (!pools.current.length) return null;

  const max = Math.max(0, opts.searchesLeft ?? Infinity);
  const n = Math.min(sampleQueryCount(rng), max);
  if (n <= 0) return null;

  // Names this persona read about on earlier pages of this interest (round 6).
  const terms = (persona.learned?.[learnKey] || []).filter((x) => !isBlocked(x.term, blocked));
  // Repeats: people search the same thing again only so often (the user's own
  // share, userStyle.js). Without this a persona typed "kingsford" 49 times
  // in 90 days (round 6). persona.recent holds what it searched lately.
  const target = targetStyle(opts.userStyle);
  const recent = persona.recent || {};
  const seen = (q) => recent[String(q).toLowerCase()] != null;
  const again = () => rng.chance(target.repeat);
  const named = new Set(); // indexes of searches for a name: typed as read
  const queries = [];
  const used = new Set();
  const borrow = () => {
    const ok = again();
    let q = null;
    for (let k = 0; k < 6; k++) {
      q = namedQuery(rng, terms);
      if (ok || !seen(q)) break;
    }
    if (q) named.add(queries.length);
    return q;
  };
  const take = (pool) => {
    const ok = again();
    const fresh = pool.filter((q) => !used.has(q) && (ok || !seen(q)));
    const q = rng.pick(fresh.length ? fresh : pool.filter((x) => !used.has(x)).length ? pool.filter((x) => !used.has(x)) : pool);
    used.add(q);
    return q;
  };
  queries.push((terms.length && rng.chance(LEARN.openWith) && borrow()) || take(pools.current));
  while (queries.length < n) {
    const prev = queries[queries.length - 1];
    const t = sampleTransition(rng);
    let q;
    if (terms.length && t !== 'switchTopic' && rng.chance(LEARN.borrow)) q = borrow();
    else if (t === 'reformulate') q = take(pools.current);
    else if (t === 'specialize') {
      const more = `${prev} ${fillTemplate(rng.pick(MODIFIERS), baseSlots)}`;
      q = (kind === 'arc' && rng.chance(0.5)) || !natural(more, baseSlots) ? take(pools.narrower) : more;
    } else if (t === 'generalize') {
      const words = prev.split(' ');
      q = words.length > 2 && rng.chance(0.6) ? words.slice(0, -1).join(' ') : take(pools.broader);
    } else q = take(switchPool);
    if (!q || isBlocked(q, blocked)) q = take(pools.current);
    queries.push(q);
  }
  // Question forms, one-word searches and capitals follow how the user
  // types (userStyle.js), with each persona a little above or below.
  const style = persona.habits.style || {};
  const oneWordRate = Math.min(0.7, target.oneWord * (0.6 + Math.max(0, (style.shorten ?? 0.42) - 0.3) * 3.2));
  const lowerRate = Math.min(1, Math.max(0, target.lower + ((style.dropWord ?? 0.1) - 0.1) * 0.5));
  const worded = queries.map((q, i) => {
    if (named.has(i)) return rng.chance(lowerRate) ? q.toLowerCase() : q;
    let r = restyle(rng, q, { ...style, question: 0 }, baseSlots);
    // One-word searches are names of things (round 5: last words of
    // templates gave "thick", "care", "beginners"): the topic's own nouns.
    // Round 6: a real person's shortest searches are mostly names (a show, a
    // product, a site), so they come from names read on pages when there are any.
    if (rng.chance(oneWordRate)) {
      const ok = again();
      const short = terms.filter((x) => x.term.split(' ').length <= 2 && (ok || !seen(x.term)));
      const hs = heads.filter((x) => ok || !seen(x));
      if (short.length && rng.chance(LEARN.shortFromNames)) {
        const t = rng.weighted(short, (x) => x.n + 1).term;
        return rng.chance(lowerRate) ? t.toLowerCase() : t;
      }
      if (hs.length) r = rng.pick(hs);
      else if (heads.length && ok) r = rng.pick(heads);
    }
    if (rng.chance(lowerRate)) r = r.toLowerCase();
    if (!natural(r, { ...baseSlots, city2: persona.arc?.slots?.city2 })) r = natural(q, baseSlots) ? q : r;
    return isBlocked(r, blocked) ? q : r;
  });
  const { typoRate } = typingHabits(persona);
  const typed = worded.map((q) => {
    if (!q.includes(' ') || !rng.chance(typoRate)) return q; // a one-word typo gets fixed before Enter
    const t = addTypo(rng, q);
    return isBlocked(t, blocked) ? q : t;
  });

  const [pmin, pmax] = MODEL.pagesPerSession;
  return {
    personaId: persona.id,
    personaName: persona.name,
    kind,
    label,
    learnKey,
    searched: [...new Set([...queries, ...typed].map((q) => q.toLowerCase()))],
    stage: kind === 'arc' ? persona.arc.stage : null,
    engineId: persona.habits.engine,
    queries: typed,
    maxPages: rng.int(pmin, pmax),
  };
}

export function searchUrl(engines, engineId, query) {
  const e = engines.find((x) => x.id === engineId) || engines[0];
  return e.url.replace('{q}', encodeURIComponent(query).replace(/%20/g, '+'));
}

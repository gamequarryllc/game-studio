// Turns personas into a day plan (when sessions happen) and a session plan
// (what gets searched). Pure functions.
// SPDX-License-Identifier: GPL-3.0-or-later

import { MODEL, sampleQueryCount, sampleTransition, addTypo } from './behavior.js';
import { typingHabits } from './personas.js';
import { fillTemplate, isBlocked } from './text.js';
import { targetStyle, headWord } from './userStyle.js';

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

const MODIFIERS = ['review', 'price', 'reddit', 'near me', 'for beginners', '{thisYear}', 'cheap', 'options'];
const SUFFIXES = ['review', 'reviews', 'price', 'cost', 'reddit', 'near me', 'for beginners', '{thisYear}', 'cheap', 'ideas', 'tips', 'guide', 'worth it', 'pros and cons', 'deals', 'options', 'list'];
const PREFIXES = ['best', 'cheap', 'top', 'good', 'affordable', 'budget', 'easy', 'new', 'used'];
const SYNONYMS = [['cheap', 'affordable', 'budget', 'inexpensive'], ['best', 'top', 'good', 'top rated'], ['reviews', 'ratings', 'review'], ['guide', 'tips', 'advice'], ['price', 'cost', 'prices'], ['near me', 'nearby', 'local'], ['ideas', 'inspiration'], ['vs', 'or', 'versus']];
const QUESTIONS = ['is {q} worth it', 'how much is {q}', 'what is the best {q}', 'where to find {q}', '{q} worth it?', 'how to choose {q}'];

/**
 * Reword a template query the way this persona types (rule C5). Shipped
 * templates are only starting points: per-install style, favourite words,
 * dropped words and question forms make the actual searches differ between
 * installs. The words come from common real query shapes, not headlines (C3).
 */
export function restyle(rng, q, style, slots) {
  const st = { restyle: 0.75, shorten: 0.3, question: 0.1, dropWord: 0.1, local: 0.15, both: 0.1, favorites: [], ...(style || {}) };
  if (!rng.chance(st.restyle)) return q;
  let words = q.split(' ');
  if (words.length > 3 && rng.chance(st.dropWord)) words.splice(rng.int(1, words.length - 1), 1);
  // Shorter is common (mean query ~2.8 words): keep the core, sometimes add one word.
  const short = words.length >= 3 && rng.chance(st.shorten);
  if (short) words = words.slice(0, 2);
  // Swap a word for a synonym people also use.
  words = words.map((w) => {
    const set = SYNONYMS.find((s) => s.includes(w.toLowerCase()));
    return set && rng.chance(0.5) ? rng.pick(set) : w;
  });
  let out = words.join(' ');
  if (short && rng.chance(0.5)) return out;
  if (rng.chance(st.question) && words.length <= 4) return fillTemplate(rng.pick(QUESTIONS), { ...slots, q: out });
  const place = slots.city2 || slots.city;
  if (place && rng.chance(st.local) && !out.toLowerCase().includes(String(place).toLowerCase())) out = rng.chance(0.5) ? `${out} ${place}` : `${out} in ${place}`;
  const fav = st.favorites?.length && rng.chance(0.5) ? fillTemplate(rng.pick(st.favorites), slots) : null;
  const addPrefix = fav ? PREFIXES.includes(fav) || fav === 'best' : rng.chance(0.3);
  if (addPrefix) out = `${fav || rng.pick(PREFIXES)} ${out}`;
  if (!addPrefix || rng.chance(st.both)) out = `${out} ${fillTemplate(!addPrefix && fav ? fav : rng.pick(SUFFIXES), slots)}`;
  return out.replace(/\s+/g, ' ').trim();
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

  const topics = persona.interests
    .map((i) => ({ i, t: data.topics.find((t) => t.id === i.topicId) }))
    .filter((x) => x.t);

  const arcDef = persona.arc && data.arcs.find((a) => a.id === persona.arc.arcId);
  const useArc = arcDef && rng.chance(0.6);

  let label;
  let kind;
  let pools; // { current, narrower, broader }
  let switchPool;
  if (useArc) {
    kind = 'arc';
    label = persona.arc.label;
    const slots = { ...persona.arc.slots, ...baseSlots, city: persona.city };
    const st = ['broad', 'narrow', 'decision'];
    const i = st.indexOf(persona.arc.stage);
    const poolFor = (k) => (arcDef.stages[k] ? arcDef.stages[k].queries.map((q) => fillTemplate(q, slots)) : null);
    pools = { current: poolFor(st[i]), narrower: poolFor(st[i + 1]) || poolFor(st[i]), broader: poolFor(st[i - 1]) || poolFor(st[i]) };
  } else {
    kind = 'interest';
    const choice = rng.weighted(topics, (x) => x.i.weight * hourBucketBoost(x.t, hour));
    if (!choice) return null;
    label = choice.t.label;
    pools = { current: topicPool(choice.t, baseSlots) };
    pools.narrower = pools.current;
    pools.broader = pools.current;
  }
  const others = topics.filter((x) => x.t.label !== label);
  switchPool = others.length ? topicPool(rng.pick(others).t, baseSlots) : pools.current;

  const clean = (list) => (list || []).filter((q) => q && !isBlocked(q, blocked));
  pools.current = clean(pools.current);
  pools.narrower = clean(pools.narrower);
  pools.broader = clean(pools.broader);
  switchPool = clean(switchPool);
  if (!pools.current.length) return null;

  const max = Math.max(0, opts.searchesLeft ?? Infinity);
  const n = Math.min(sampleQueryCount(rng), max);
  if (n <= 0) return null;

  const queries = [];
  const used = new Set();
  const take = (pool) => {
    const fresh = pool.filter((q) => !used.has(q));
    const q = rng.pick(fresh.length ? fresh : pool);
    used.add(q);
    return q;
  };
  queries.push(take(pools.current));
  while (queries.length < n) {
    const prev = queries[queries.length - 1];
    const t = sampleTransition(rng);
    let q;
    if (t === 'reformulate') q = take(pools.current);
    else if (t === 'specialize') {
      q = kind === 'arc' && rng.chance(0.5) ? take(pools.narrower) : `${prev} ${fillTemplate(rng.pick(MODIFIERS), baseSlots)}`;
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
  const target = targetStyle(opts.userStyle);
  const askRate = Math.min(0.5, target.question * (0.5 + (style.question ?? 0.15) / 0.3));
  const oneWordRate = Math.min(0.7, target.oneWord * (0.6 + Math.max(0, (style.shorten ?? 0.42) - 0.3) * 3.2));
  const lowerRate = Math.min(1, Math.max(0, target.lower + ((style.dropWord ?? 0.1) - 0.1) * 0.5));
  const worded = queries.map((q) => {
    let r = restyle(rng, q, { ...style, question: 0 }, baseSlots);
    const head = rng.chance(oneWordRate) ? headWord(r) : null;
    if (head) r = head;
    else if (rng.chance(askRate) && r.split(' ').length <= 4) r = fillTemplate(rng.pick(QUESTIONS), { ...baseSlots, q: r });
    if (rng.chance(lowerRate)) r = r.toLowerCase();
    return isBlocked(r, blocked) ? q : r;
  });
  const { typoRate } = typingHabits(persona);
  const typed = worded.map((q) => {
    if (!rng.chance(typoRate)) return q;
    const t = addTypo(rng, q);
    return isBlocked(t, blocked) ? q : t;
  });

  const [pmin, pmax] = MODEL.pagesPerSession;
  return {
    personaId: persona.id,
    personaName: persona.name,
    kind,
    label,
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

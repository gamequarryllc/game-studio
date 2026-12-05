// Persona generation and evolution. Personas are storylines layered on the
// one real identity, not separate users. Pure functions: callers persist.
// SPDX-License-Identifier: GPL-3.0-or-later

import { makeRng, randomSeed } from './rng.js';
import { isBlocked, labelMatches, fillTemplate } from './text.js';
import { sampleTypist, TYPIST } from './humanInput.js';

const DAY = 24 * 60 * 60 * 1000;

/**
 * How this persona types: words per minute, slips, rollover (Dhakal et al.
 * 2018) and the share of searches sent with a typo left in. Derived from the
 * persona's seed on its own random stream, so older personas get one too and
 * it never shifts the rest of persona generation.
 *
 * Share of searches with an uncorrected typo: about 10-15% of web queries
 * contain a spelling error (Cucerzan & Brill 2004, EMNLP). We centre on
 * 12.5% and scale by the persona's uncorrected-error rate relative to the
 * average typist, so slow typists leave more typos in.
 */
export function typingHabits(persona) {
  const rng = makeRng((persona.seed ^ 0x7e57) >>> 0);
  const typist = sampleTypist(rng);
  const typoRate = Math.min(0.3, Math.max(0.03, 0.125 * (typist.uncorrected / TYPIST.meanUncorrected)));
  return { typist, typoRate };
}

/** Bundle of data files the engine needs. */
/**
 * How this persona phrases searches. Drawn per install, so two installs
 * running the same storyline word their searches differently (rule C5: no
 * copyable query pool).
 */
export function makeStyle(rng) {
  return {
    restyle: rng.range(0.5, 0.8), // share of searches reworded at all
    shorten: rng.range(0.3, 0.55), // people often type fewer words than a template has
    local: rng.range(0.05, 0.3), // adds a place name
    both: rng.range(0, 0.12), // prefix and suffix together
    question: rng.range(0, 0.3), // asks as a question now and then
    dropWord: rng.range(0, 0.2),
    favorites: rng.shuffle(['reddit', 'review', 'best', 'near me', 'cost', 'vs', 'tips', 'worth it', 'ideas', 'cheap', 'guide', '{thisYear}']).slice(0, 4),
  };
}

export function makeData({ population, topics, arcs, slots, guardrails, engines }) {
  return { population, topics: topics.topics, arcs: arcs.arcs, arcTransitions: arcs.transitions, maxArcDays: arcs.maxArcDays || 120, slots, guardrails, engines: engines.engines };
}

function eligible(item, ageBand) {
  return !item.ages || item.ages.length === 0 || item.ages.includes(ageBand);
}

/** Something whose ad labels overlap the user's real interests is avoided. */
function overlapsReal(item, avoidLabels) {
  if (!avoidLabels?.length) return false;
  return avoidLabels.some((real) => labelMatches(real, item.adLabels || []));
}

function itemBlocked(item, blocked) {
  return isBlocked([item.label, ...(item.adLabels || [])].join(' '), blocked);
}

/**
 * Create a new persona.
 * opts: { now, seed, avoidLabels, blocked, takenNames, takenArcIds }
 */
export function generatePersona(data, opts = {}) {
  const now = opts.now ?? Date.now();
  const seed = opts.seed ?? randomSeed();
  const rng = makeRng(seed);
  const pop = data.population;

  const band = rng.weighted(pop.ageBands);
  const age = rng.int(band.min, band.max);
  const lifeStage = rng.weighted(pop.lifeStages[band.id]);
  const employed = pop.employedStages.includes(lifeStage);
  const city = rng.weighted(pop.cities);
  const names = pop.firstNames.filter((n) => !(opts.takenNames || []).includes(n));
  const name = rng.pick(names.length ? names : pop.firstNames);

  const wake = clamp(Math.round(rng.normal(employed ? 6.8 : 7.8, 0.8) * 4) / 4, 5, 10);
  const sleep = clamp(Math.round(rng.normal(band.min < 35 ? 23.6 : 22.6, 0.8) * 4) / 4, 21, 25.5);
  const rhythm = {
    wake,
    sleep,
    workStart: employed ? clamp(Math.round(rng.normal(8.8, 0.6)), 7, 11) : null,
    workEnd: employed ? clamp(Math.round(rng.normal(17.2, 0.6)), 15, 19) : null,
    weekendFactor: rng.range(0.9, 1.5),
  };

  const engine = rng.weighted(data.engines).id;
  const habits = {
    engine,
    readSpeed: Math.exp(rng.normal(0, 0.25)),
    followChance: clamp(rng.normal(0.3, 0.08), 0.1, 0.5),
    style: makeStyle(rng),
  };

  const blocked = opts.blocked || [];
  const pool = data.topics.filter((t) => eligible(t, band.id) && !overlapsReal(t, opts.avoidLabels) && !itemBlocked(t, blocked));
  const nInterests = Math.min(pool.length, rng.int(5, 12));
  const interests = rng
    .shuffle(pool)
    .slice(0, nInterests)
    .map((t) => ({ topicId: t.id, weight: rng.range(0.2, 1) }));
  normalizeWeights(interests);

  const persona = {
    id: `p_${seed.toString(36)}_${now.toString(36)}`,
    seed,
    name,
    age,
    ageBand: band.id,
    lifeStage,
    employed,
    city,
    createdAt: now,
    // Spec: every persona retires after 2 to 9 months.
    retireAt: now + rng.int(60, 270) * DAY,
    rhythm,
    habits,
    interests,
    lastDriftAt: now,
    lastMonthlyAt: now,
    arc: null,
    nextArcAt: now + rng.int(0, 3) * DAY,
    pastArcs: [],
    injectedLabels: [],
  };
  maybeStartArc(persona, data, { now, rng, blocked, avoidLabels: opts.avoidLabels, takenArcIds: opts.takenArcIds, force: true });
  recordLabels(persona, data);
  return persona;
}

export function describePersona(persona, data) {
  const story = persona.arc ? persona.arc.label.toLowerCase() : topInterestLabel(persona, data);
  return `${persona.name}, ${persona.age}, ${persona.lifeStage}, ${story}`;
}

function topInterestLabel(persona, data) {
  const top = [...persona.interests].sort((a, b) => b.weight - a.weight)[0];
  const t = top && data.topics.find((x) => x.id === top.topicId);
  return t ? `into ${t.label.toLowerCase()}` : 'browsing';
}

export function maybeStartArc(persona, data, { now, rng, blocked = [], avoidLabels = [], takenArcIds = [], force = false }) {
  if (persona.arc || (!force && now < persona.nextArcAt)) return false;
  // Not everyone is always in the middle of a life event.
  if (!force && !rng.chance(0.7)) {
    persona.nextArcAt = now + rng.int(3, 10) * DAY;
    return false;
  }
  const pool = data.arcs.filter(
    (a) =>
      eligible(a, persona.ageBand) &&
      !takenArcIds.includes(a.id) &&
      !persona.pastArcs.includes(a.id) &&
      !overlapsReal(a, avoidLabels) &&
      !itemBlocked(a, blocked),
  );
  if (!pool.length) return false;
  const arc = rng.weighted(pool);
  const slots = arcSlots(persona, data, rng, now);
  const stage = 'broad';
  persona.arc = {
    arcId: arc.id,
    label: fillTemplate(arc.label, slots),
    slots,
    stage,
    startedAt: now,
    stageEndsAt: now + rng.int(...arc.stages[stage].days) * DAY,
  };
  return true;
}

function arcSlots(persona, data, rng, now) {
  const s = data.slots;
  const year = new Date(now).getFullYear();
  const pickOther = (list, not) => rng.pick(list.filter((x) => x !== not));
  const carModel = rng.pick(s.car_model);
  return {
    city: persona.city,
    city2: pickOther(data.population.cities.map((c) => c[0]), persona.city),
    car_model: carModel,
    car_model2: pickOther(s.car_model, carModel),
    dog_breed: rng.pick(s.dog_breed),
    destination: rng.pick(s.destination),
    job_title: rng.pick(s.job_title),
    degree: rng.pick(s.degree),
    state: rng.pick(s.state),
    thisYear: String(year),
    nextYear: String(year + 1),
  };
}

const STAGES = ['broad', 'narrow', 'decision'];

const DEFAULT_TRANSITIONS = {
  broad: { narrow: 0.55, repeat: 0.25, abandon: 0.2 },
  narrow: { decision: 0.35, broad: 0.3, repeat: 0.2, abandon: 0.15 },
  decision: { finish: 0.6, narrow: 0.3, abandon: 0.1 },
};

/** Where a storyline goes when a stage's time is up (see arcs.json _transitions). */
export function nextArcStage(stage, transitions, rng) {
  const row = (transitions || DEFAULT_TRANSITIONS)[stage] || DEFAULT_TRANSITIONS[stage] || { finish: 1 };
  return rng.weighted(Object.entries(row), ([, p]) => p);
}

/**
 * Move the persona forward in time: arc stages, weekly interest drift,
 * monthly topic swap. Returns a list of human-readable events for the log.
 */
export function evolvePersona(persona, data, { now, rng, blocked = [], avoidLabels = [], takenArcIds = [] }) {
  const events = [];
  // A real interest learned later (for example a late day-0 snapshot) is
  // dropped from personas, so noise never doubles up on what is really yours.
  const clash = persona.interests.filter((i) => {
    const t = data.topics.find((x) => x.id === i.topicId);
    return t && overlapsReal(t, avoidLabels);
  });
  if (clash.length && persona.interests.length - clash.length >= 3) {
    persona.interests = persona.interests.filter((i) => !clash.includes(i));
    normalizeWeights(persona.interests);
    events.push(`${persona.name} dropped ${clash.length} interest(s) that match your real profile`);
  }
  if (persona.arc && now >= persona.arc.stageEndsAt) {
    const def = data.arcs.find((a) => a.id === persona.arc.arcId);
    const tooLong = now - (persona.arc.startedAt ?? now) > data.maxArcDays * DAY;
    const next = !def ? 'finish' : tooLong ? 'abandon' : nextArcStage(persona.arc.stage, data.arcTransitions, rng);
    const endArc = (verb) => {
      events.push(`${persona.name} ${verb} "${persona.arc.label}"`);
      persona.pastArcs.push(persona.arc.arcId);
      persona.arc = null;
      persona.nextArcAt = now + rng.int(3, 21) * DAY;
    };
    if (next === 'finish') endArc('finished');
    else if (next === 'abandon') endArc('gave up on');
    else {
      const stage = next === 'repeat' ? persona.arc.stage : next;
      const [lo, hi] = def.stages[stage].days;
      const days = next === 'repeat' ? rng.int(Math.max(2, Math.round(lo / 2)), Math.max(3, Math.round(hi / 2))) : rng.int(lo, hi);
      const back = STAGES.indexOf(stage) < STAGES.indexOf(persona.arc.stage);
      persona.arc.stage = stage;
      persona.arc.stageEndsAt = now + days * DAY;
      persona.arc.loops = (persona.arc.loops || 0) + (back ? 1 : 0);
      if (next !== 'repeat') events.push(`${persona.name}'s storyline ${back ? 'went back to' : 'moved to'} the ${stage} stage`);
    }
  }
  if (!persona.arc && maybeStartArc(persona, data, { now, rng, blocked, avoidLabels, takenArcIds })) {
    events.push(`${persona.name} started a new storyline: "${persona.arc.label}"`);
  }
  // Interest weights drift weekly.
  if (now - persona.lastDriftAt >= 7 * DAY) {
    for (const it of persona.interests) it.weight = Math.max(0.05, it.weight * Math.exp(rng.normal(0, 0.25)));
    normalizeWeights(persona.interests);
    persona.lastDriftAt = now;
  }
  // One topic may be added or dropped per month.
  if (now - persona.lastMonthlyAt >= 30 * DAY) {
    persona.lastMonthlyAt = now;
    const have = new Set(persona.interests.map((i) => i.topicId));
    const pool = data.topics.filter(
      (t) => !have.has(t.id) && eligible(t, persona.ageBand) && !overlapsReal(t, avoidLabels) && !itemBlocked(t, blocked),
    );
    if (persona.interests.length > 5 && rng.chance(0.5)) {
      const lowest = [...persona.interests].sort((a, b) => a.weight - b.weight)[0];
      persona.interests = persona.interests.filter((i) => i !== lowest);
      events.push(`${persona.name} lost interest in ${labelOf(data, lowest.topicId)}`);
    } else if (pool.length && persona.interests.length < 12) {
      const t = rng.pick(pool);
      persona.interests.push({ topicId: t.id, weight: 0.08 });
      events.push(`${persona.name} picked up a new interest: ${t.label.toLowerCase()}`);
    }
    normalizeWeights(persona.interests);
  }
  recordLabels(persona, data);
  return events;
}

/** Remember every ad label this persona has ever injected, for measurement. */
export function recordLabels(persona, data) {
  const set = new Set(persona.injectedLabels || []);
  for (const it of persona.interests) {
    const t = data.topics.find((x) => x.id === it.topicId);
    t?.adLabels.forEach((l) => set.add(l));
  }
  if (persona.arc) {
    const a = data.arcs.find((x) => x.id === persona.arc.arcId);
    a?.adLabels.forEach((l) => set.add(l));
  }
  persona.injectedLabels = [...set];
}

export function isRetired(persona, now) {
  return now >= persona.retireAt;
}

function labelOf(data, topicId) {
  return data.topics.find((t) => t.id === topicId)?.label.toLowerCase() ?? topicId;
}

function normalizeWeights(list) {
  const s = list.reduce((a, b) => a + b.weight, 0) || 1;
  for (const it of list) it.weight = it.weight / s;
}

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

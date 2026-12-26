// Persona generation and evolution. Personas are storylines layered on the
// one real identity, not separate users. Pure functions: callers persist.
// SPDX-License-Identifier: GPL-3.0-or-later

import { makeRng, randomSeed, hashString, weightedPick } from './rng.js';
import { isBlocked, labelMatches, fillTemplate } from './text.js';
import { sampleTypist, TYPIST } from './humanInput.js';

const DAY = 24 * 60 * 60 * 1000;

/**
 * "Plausible alternative selves" (red team round 5). An AI given one real
 * history plus a day of noise picked out every persona search: unrelated
 * one-off topics, a home city on the other coast. So personas now live in
 * the user's own region, start next to the user's own topics, take on
 * medium and far interests only later and gradually, and every new
 * interest grows out of one the persona already has.
 */
export const ALT_SELF = {
  tierShare: { near: 0.4, medium: 0.4, far: 0.2 },
  maxActiveArcs: 2, // storylines running at once across all personas (round 7, tuning)
  // Days after creation an interest of each tier starts.
  startDays: { near: [0, 4], medium: [4, 21], far: [14, 45] },
  // The project decided 2026-12-06: personas start on the user's own
  // interests (as read on the device) and drift away from them. Round 16's
  // judges kept flagging hobbies "with no link to anything the owner
  // searched before".
  // Each persona opens with 1-2 of the user's topics at full weight, which
  // fade to nothing over 3-8 weeks while near, then medium and far interests
  // ramp in and new ones grow out of them. Early on this adds weight to the
  // real profile (accepted: it is already there); later the profile smears.
  ownStart: { perPersona: [1, 2], fadeDays: [21, 56] },
  rampDays: 14, // an interest grows from a trickle to full weight over two weeks
  rampFloor: 0.15,
  firstArcDays: [10, 25], // no life event on day one
  travelChance: 0.05, // local searches sometimes name another city
  interests: [5, 12], // interests a persona starts with (assumption; --interests sweeps it)
  // Days a persona lives before it retires and a new one takes its place the
  // same day (spec: 2 to 9 months). Assumption; simulate --lifetime sweeps it.
  lifetimeDays: [60, 270],
  // A life-event storyline (moving, wedding, back to school...) happens at
  // most once per account in this many days, whichever persona lives it.
  // Round 22: year-long judges caught two moves to two cities and two "going
  // back to school" runs in one account, after a retired persona's storyline
  // was picked again by its replacement. Assumption.
  arcRepeatDays: 365,
  // Round 23 knob: life-event storylines started per account in any 365 days,
  // whichever persona lives them (Infinity = no cap). Round 22's year-long
  // judges named stock life events (wedding, home buying, remodel, a new
  // dog) as decoy material in almost every explanation; a year of sims had
  // about 10 of them per account. Round 23 swept it (no cap, 2, none): fewer
  // storylines made the fakes easier to spot (hide 6/8, 4/8, 2/8), mask flat. Kept.
  arcsPerYear: Infinity,
  // Round 25 knob: where the moving storyline goes. 'far' = "Moving to
  // {city2}", any US city (the storyline as first built); 'nearby' = a bigger
  // place in the home area, naming no city. The app can't know the user's
  // city, and about 10 of round 24's 32 judges caught a move to a city far
  // from where the rest of the history places the owner. Round 25 (32 judges
  // per arm): nearby hid 13/16 vs 10/16 and masked 6/16 vs 4/16 (stricter
  // rule 8/16 vs 4/16). Nearby is the default since round 25.
  moveRange: 'nearby',
  // Storyline groups that can't both happen to one person within
  // arcRepeatDays (arcs.json "group"). Round 37's strict judge caught a
  // house purchase beside a move to a bigger rental ("contradict each other
  // on life stage"); a year of sims held 2 to 4 housing storylines per
  // account. Owning (buying, remodeling, solar) and moving don't mix; the
  // owning ones may follow each other (round 38's analysts took "home buying,
  // then a kitchen remodel" as one real story).
  exclusiveGroups: [['housing-move', 'housing-own']],
};

/**
 * Judge set v2 knob (research, off in the app): one household frame. v2's
 * judges know how decoy tools work; they rebuild one life from the owner's
 * searches and set aside whole clusters that need a second one (Fable
 * post-mortem 7, 2026-12-23, user A and B, 30 answers): life-event
 * storylines 91% flagged, two unrelated professions 94% (3% where only one
 * profession showed), home-, yard- and pet-bound interests 92%, gear hobbies
 * 71-100%, while interests that live on sites, titles, software and services
 * were rarely caught. Cutting storylines and spare jobs from saved fakes let
 * one draw pass v2 but made v1 judges catch more (round 23 found the same:
 * fewer storylines, easier to spot), so with 'on' the storylines are replaced,
 * not cut: the account holds one job (as WORK.oneJob), storylines come only
 * from `arcs` (ones any household lives: a car, a trip, retirement, gifts for
 * family, a friend's wedding; arcs.json marks the gift and wedding ones
 * oneFrame, so they exist only here), at most `arcsPerYear` a year, and
 * interests are drawn by topics.json `needs` (`needs` weights; a topic with
 * no `needs` weighs 1). The numbers are our assumption.
 */
export const ONE_FRAME = {
  on: false,
  arcs: ['car-buying', 'big-trip', 'retirement', 'gift-holidays', 'gift-birthday', 'friend-wedding'],
  arcsPerYear: 3,
  needs: { gear: 0.35, home: 0 },
};

/** A topic's draw weight under ONE_FRAME (1 when off). */
export function frameWeight(t) {
  if (!ONE_FRAME.on) return 1;
  const w = ONE_FRAME.needs[t?.needs];
  return w == null ? 1 : w;
}

// Weighted order without replacement (Efraimidis & Spirakis 2006): each item
// draws u^(1/w) and the largest go first.
function frameOrder(rng, list) {
  return list
    .map((t) => ({ t, k: Math.pow(Math.max(rng.next(), 1e-12), 1 / frameWeight(t)) }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.t);
}

// Storylines an account may live: all but the oneFrame ones, or ONE_FRAME's.
function arcAllowed(a, now) {
  if (ONE_FRAME.on) return ONE_FRAME.arcs.includes(a.id) && (!a.months || a.months.includes(new Date(now).getMonth() + 1));
  return !a.oneFrame;
}

/** Groups an account's storylines rule out (ALT_SELF.exclusiveGroups). */
export function ruledOutGroups(data, arcIds) {
  const have = new Set(arcIds.map((id) => data.arcs.find((a) => a.id === id)?.group).filter(Boolean));
  const out = new Set();
  for (const pair of ALT_SELF.exclusiveGroups) for (const g of pair) if (have.has(g)) for (const h of pair) if (h !== g) out.add(h);
  return out;
}

/**
 * Personas have a job (round 40, kept). Every analyst since
 * round 25 found the owner through their work searches (in weekday
 * bursts), while the personas' catalogue is hobbies and shopping and
 * planDay even made them search less at work. With the knob on, an
 * employed persona holds one job (work.json, weighted by US employment)
 * and on some workdays a burst of its
 * sittings falls in its work hours; a sitting in work hours on a weekday is
 * mostly about the job. days, perDay and atWork are our assumptions.
 * Round 40, user A (12-month view, written on the VM): mask 6 of 8 against
 * the round 31 baseline's 4 of 8 (owner's share of analysts' top 5 25%
 * against 50%, rank AUC 0.56 against 0.68), hide 5 of 7 against 23 of 24;
 * one draw failed both strict judges.
 */
export const WORK = { on: true, days: 0.6, perDay: [1, 3], atWork: 0.85, oneJob: false };

/**
 * Round 58 knob (research, off in the app): one job per account. With two
 * personas each holding a job drawn on its own, every simulated year showed
 * two unrelated professions (nurse and paralegal, carpenter and customer
 * service), and round 56's judges set work clusters aside as decoys because
 * one person is unlikely to work in two fields. With WORK.oneJob every
 * employed persona of an install holds the install's one job (the first
 * employed persona's draw), so the work searches read as one career. held:
 * the install's job id so far (null at first); returns it.
 */
export function oneJobFor(persona, data, held) {
  if (!WORK.on || !(WORK.oneJob || ONE_FRAME.on) || persona?.rhythm?.workStart == null) return held;
  const id = held || jobFor(persona, data)?.id || null;
  if (id) persona.jobId = id;
  return id;
}

/** The persona's job: steady per persona, none without work hours. */
export function jobFor(persona, data) {
  if (!data?.jobs?.length || persona?.rhythm?.workStart == null) return null;
  if (persona.jobId) return data.jobs.find((j) => j.id === persona.jobId) || null;
  return makeRng(hashString(`${persona.id}|job`)).weighted(data.jobs, (j) => j.weight) || null;
}

/**
 * Round 41 (planner.js FRAGMENTS.from 'everyday'): the few everyday sites a
 * persona uses (everyday.json, weighted by how often people search for
 * them), steady per persona. 3 is ours.
 */
export function everydayFor(persona, data, n = 3) {
  const pool = [...(data?.everyday || [])];
  if (!pool.length || !persona?.id) return [];
  const rng = makeRng(hashString(`${persona.id}|everyday`));
  const out = [];
  while (out.length < n && pool.length) {
    const s = rng.weighted(pool, (x) => x.searchesM);
    out.push(s.name);
    pool.splice(pool.indexOf(s), 1);
  }
  return out;
}

/**
 * Round 44 (research, off in the app): everyday accounts. Round 43's
 * analysts ranked the owner's interests first on signs of a lived-in life,
 * one being a sitting that visited several of the owner's own account sites
 * in a row; personas had no accounts of their own. With the knob on, a
 * persona keeps a few everyday accounts (accounts.json: a bank, a card, a
 * phone carrier, streaming and payment apps, investing, a pay site with a
 * job; owned at US adult rates, providers weighted by size) and
 * a share of its sittings checks one or a few of them by search. People
 * re-find a site with the same search (habit: one form per account, the
 * rest now and then). share, size, habit, second and the check weights are
 * ours: navigational searches are about 20% of all (Broder 2002), and we
 * take about half of them to be account sites, so checks should be about a
 * tenth of the persona searches that run. share is per planned sitting:
 * about a third of planned searches never run (no written searches ready;
 * round 43's bench writes), and a check needs none, so 0.065 of planned
 * sittings comes to about a tenth of the searches that run.
 */
export const ACCOUNTS = { on: false, share: 0.065, size: [[1, 0.55], [2, 0.25], [3, 0.12], [4, 0.08]], habit: 0.8, label: 'Everyday accounts' };

function ownShare(own, age) {
  if (typeof own === 'number') return own;
  if (!own) return 0;
  return age < 30 ? own.under30 : age < 50 ? own['30to49'] : own.other;
}

/**
 * The persona's accounts, steady per persona (and passed on to the persona
 * that replaces it, like a job). ownHosts: sites the user uses themselves;
 * a provider there is never picked (the same draw picks among the rest), so
 * a persona never lands in the user's own signed-in account.
 */
export function accountsFor(persona, data, ownHosts = null) {
  const cats = data?.accounts || [];
  if (!cats.length || !persona?.id) return [];
  const rng = makeRng(hashString(`${persona.accountsKey || persona.id}|accounts`));
  // A regional provider only for a persona living where it serves (metros).
  const free = (x) => (!ownHosts || !ownHosts.has(x.host)) && (!x.metros || x.metros.includes(persona.city));
  const out = [];
  for (const cat of cats) {
    const listed = cat.providers || [];
    if (cat.pick === 'each') {
      for (const x of listed) if (rng.chance(x.own) && free(x)) out.push({ ...x, category: cat.id, check: cat.check });
      continue;
    }
    const has = rng.chance(ownShare(cat.own, persona.age));
    const second = rng.chance(cat.second || 0);
    const r1 = rng.next();
    const r2 = rng.next();
    if (!has || (cat.needsJob && persona?.rhythm?.workStart == null)) continue;
    const pool = listed.filter(free);
    const first = weightedPick(() => r1, pool, (x) => x.weight);
    if (!first) continue;
    out.push({ ...first, category: cat.id, check: cat.check });
    const rest = pool.filter((x) => x !== first);
    const next = second ? weightedPick(() => r2, rest, (x) => x.weight) : null;
    if (next) out.push({ ...next, category: cat.id, check: cat.check });
  }
  // A category's checking is shared among its accounts (three streaming
  // services are checked about as often as one bank).
  const per = {};
  for (const a of out) per[a.category] = (per[a.category] || 0) + 1;
  return out.map((a) => ({ ...a, check: a.check / per[a.category] }));
}

/** A retiring persona's accounts go to the persona that replaces it. */
export function leaveAccounts(persona, freed) {
  if (persona?.id) freed.push(persona.accountsKey || persona.id);
}
export function takeAccounts(persona, freed) {
  if (freed.length) persona.accountsKey = freed.shift();
}

/** Every provider site in accounts.json. */
export function accountHosts(data) {
  return [...new Set((data?.accounts || []).flatMap((c) => (c.providers || []).map((p) => p.host)).filter(Boolean))];
}

/** The provider site a URL is on (the host itself or one of its subdomains), or null. */
export function accountHostOf(url, hosts) {
  let h;
  try {
    h = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  return hosts.find((x) => h === x || h.endsWith(`.${x}`)) || null;
}

/**
 * Which provider sites the user goes to themselves, so personas never pick
 * them (accountsFor ownHosts): a site with a visit in the browser history
 * that no persona made. visits: { host: [visit times] } from the history;
 * noise: { host: [times] } noted when the noise tab loaded a page there. A
 * visit within ACCOUNT_SLACK_MS of a noted load counts as the persona's.
 */
export const ACCOUNT_SLACK_MS = 3 * 60 * 1000;
export function ownAccountHosts(visits, noise = {}) {
  const out = new Set();
  for (const [host, times] of Object.entries(visits || {})) {
    const ours = noise?.[host] || [];
    if (times.some((t) => !ours.some((n) => Math.abs(n - t) <= ACCOUNT_SLACK_MS))) out.add(host);
  }
  return out;
}

/** Note a noise-tab load on a provider site (kept 100 days, at most 300 per site). */
export function noteAccountVisit(noted, host, now) {
  const out = noted || {};
  out[host] = [...(out[host] || []).filter((t) => now - t < 100 * 864e5), now].slice(-300);
  return out;
}

/**
 * A persona that retires leaves its job to the next employed persona, so an
 * account shows a few steady jobs over a year, not a new one every few
 * months. freed: job ids left by retired personas (oldest first).
 */
export function leaveJob(persona, data, freed) {
  const j = WORK.on ? jobFor(persona, data) : null;
  if (j) freed.push(j.id);
}
export function takeJob(persona, freed) {
  if (WORK.on && persona?.rhythm?.workStart != null && freed.length) persona.jobId = freed.shift();
}

/**
 * Round 45 knob (research, off in the app): an interest outlives its persona.
 * Rounds 43-44's analysts ranked the owner's topics first because they run
 * through the whole year, coming back month after month, while every persona
 * interest ends when its persona retires (2 to 9 months, ALT_SELF.lifetimeDays).
 * People keep hobbies for years: in a 34-year Swedish panel, taking part in a
 * leisure activity 10 and 34 years earlier predicted taking part later
 * (Agahi, Ahacic & Parker 2006). With the knob on, a retiring persona hands
 * the interest it sat on most, with the names it read and its earlier
 * searches, to the persona that replaces it, which keeps it at the weight of
 * its own strongest interest, already grown in. Handed on again at the next
 * retirement, a few fake interests span the year. carry: interests handed on
 * per retirement (ours).
 */
export const LASTING = { on: false, carry: 1 };

/** freed: interests left by retired personas (oldest first). */
export function leaveInterest(persona, freed) {
  if (!LASTING.on || !persona?.interests) return;
  const been = (i) => persona.sittings?.[`topic:${i.topicId}`] || 0;
  const list = persona.interests
    .filter((i) => i.tier !== 'own' && i.fadeEndAt == null && been(i) > 0)
    .sort((a, b) => been(b) - been(a) || b.weight - a.weight);
  for (const i of list.slice(0, LASTING.carry)) {
    const key = `topic:${i.topicId}`;
    freed.push({
      topicId: i.topicId,
      tier: i.tier,
      root: persona.carried?.[key] || persona.id, // the persona that first had it
      sittings: been(i),
      learned: (persona.learned?.[key] || []).map((x) => ({ ...x })),
      earlier: [...(persona.byKey?.[key] || [])],
    });
  }
}

/**
 * The next new persona takes the oldest interest left behind, unless it
 * can't have it (age band, blocked, the user's own or real interests); then
 * the interest ends there. opts: { now, blocked, avoidLabels, userTopics }.
 */
export function takeInterest(persona, data, freed, { now = persona.createdAt, blocked = [], avoidLabels = [], userTopics = [] } = {}) {
  if (!LASTING.on || !freed.length) return null;
  const h = freed.shift();
  const t = data.topics.find((x) => x.id === h.topicId);
  if (!t || !eligible(t, persona.ageBand) || itemBlocked(t, blocked) || overlapsReal(t, avoidLabels) || userTopics.includes(t.id)) return null;
  const key = `topic:${t.id}`;
  const top = Math.max(0, ...persona.interests.filter((i) => i.tier !== 'own').map((i) => i.weight));
  let it = persona.interests.find((i) => i.topicId === t.id);
  if (!it) persona.interests.push((it = { topicId: t.id, weight: 0, tier: h.tier || 'medium' }));
  it.weight = Math.max(it.weight, top || 0.1);
  it.startAt = Math.min(it.startAt ?? now, now - ALT_SELF.rampDays * DAY); // already grown in
  it.carried = true;
  normalizeWeights(persona.interests);
  persona.carried = { ...(persona.carried || {}), [key]: h.root };
  persona.sittings = { ...(persona.sittings || {}), [key]: (persona.sittings?.[key] || 0) + h.sittings };
  if (h.learned?.length) persona.learned = { ...(persona.learned || {}), [key]: h.learned };
  if (h.earlier?.length) persona.byKey = { ...(persona.byKey || {}), [key]: [...h.earlier, ...(persona.byKey?.[key] || [])] };
  recordLabels(persona, data);
  return t.id;
}

/**
 * Round 40 knob (off by default): a finished storyline leaves a tail. Rounds
 * 22-38: judges named stock life events (a car, a dog, a remodel) as decoy
 * material, and round 38's analysts set aside persona topics that came in
 * "bursts that never came back" while trusting ones that came back over
 * months. A storyline that ends with a decision (bought the car, got the dog)
 * is never searched again, yet after a purchase people keep looking up the
 * thing they own (Court et al. 2009, the "enjoy" phase) and return to a task
 * across many sessions (Kotov et al. 2011). With the knob on, a finished
 * storyline that has an "after" label (arcs.json) becomes something the
 * persona owns: now and then a sitting goes back to it, less often as it
 * ages. share and halfLifeDays are our assumptions.
 */
export const AFTER = { on: false, share: 0.3, halfLifeDays: 90 };

/**
 * Round 59 knob (research, off until judged): fewer, deeper fake themes.
 * The masking post-mortem of rounds 44-57 (99 analyst answers) found the
 * analysts' order decided by depth: against a listed fake theme with 8 or more
 * sittings the owner's theme ranked higher 48% of the time, against 4-7
 * sittings 74%, against 1-3 sittings 89%, and only 6% of fake topics reached 8
 * sittings (about 43 topics a year at about 4 searches each). With the knob on
 * a persona starts with 2-3 interests instead of 5-12, takes up no new ones
 * month by month, and a third of its interest sittings go back to interests it
 * already sat on (RETURNS, round 39). The own start keeps its share of a new
 * persona's attention (its seed weighs less). In simulation (user A, draws 3, 5, 7, 9,
 * judges' sampled view) fake topics fall from about 41 to 29 and topics with
 * 3 or fewer sittings from 74% to 55%. The numbers are ours.
 */
export const CONCENTRATE = { on: false, interests: [2, 3], returnsStray: 0.3 };

/**
 * Round 60 knob (research, off until judged): the own start only at install.
 * Every persona opens on one or two of the user's own topics (ALT_SELF.ownStart),
 * including each persona that replaces a retired one months later. A check of
 * user A's simulated years with every search tagged by tier found the own
 * start makes 5% of fake searches but 23% of the fake searches that land
 * inside the user's real themes, most of them (60-100% per year) from
 * replacement personas; in 26 of 67 analyst answers an item led by such
 * searches was listed, mostly in the top five. A real theme that comes back
 * at full strength each time a persona is replaced reads as the owner's,
 * which is the opposite of masking. With the knob on, only the personas made
 * when the account starts open on the user's topics; a replacement starts on
 * its near interests (ALT_SELF.startDays.near), so the account as a whole
 * still starts on the user and drifts away. The numbers are ours.
 */
export const OWN_ONCE = { on: false };

/**
 * Storylines this account has lived recently: any live persona's current or
 * past storyline, and those of personas retired within ALT_SELF.arcRepeatDays.
 * retired: [{ retiredAt, pastArcs }] (engine.js slim()).
 */
export function accountArcIds(personas, retired, now) {
  const ids = new Set();
  for (const x of personas || []) {
    if (x.arc) ids.add(x.arc.arcId);
    for (const a of x.pastArcs || []) ids.add(a);
  }
  for (const r of retired || []) {
    if (now - (r.retiredAt ?? 0) >= ALT_SELF.arcRepeatDays * DAY) continue;
    for (const a of r.pastArcs || []) ids.add(a);
  }
  return [...ids];
}

/**
 * How fast a persona's interests move once it runs (Alex 2026-12-06: define
 * every mix variable and test it). Weights wobble weekly (log-normal step)
 * and one interest is added or dropped per month, a new one growing out of
 * an interest the persona already has. Assumption, swept by the simulator's
 * --drift flag before the ship gate fixes it.
 */
export const DRIFT = { weeklySigma: 0.25, monthlyDays: 30 };

/** Cities in the user's region (same IANA time zone), else the whole list. */
export function regionCities(pop, timeZone) {
  const m = pop.cityTimeZones || {};
  const own = timeZone ? pop.cities.filter(([n]) => m[n] === timeZone) : [];
  return own.length ? own : pop.cities;
}

const shares = (a, b) => (a.areas || []).some((x) => (b.areas || []).includes(x));
const closeTo = (a, b) => (a.areas?.[0] && a.areas[0] === b.areas?.[0]) || (a.areas || []).filter((x) => (b.areas || []).includes(x)).length >= 2;

/**
 * Tier of every topic relative to the user's own topics: 'own' (a persona
 * starts on one or two and drifts away, ALT_SELF.ownStart), 'near' (shares an
 * area with an own topic), 'medium' (shares an area with a near one), 'far'.
 * With no known user topics everything is 'medium'.
 */
export function topicTiers(topics, ownIds = []) {
  const tiers = new Map();
  const own = topics.filter((t) => ownIds.includes(t.id));
  if (!own.length) {
    for (const t of topics) tiers.set(t.id, 'medium');
    return tiers;
  }
  // Round 7: "near" was any shared area, so a tech user's near tier held
  // guitar, books and cooking via broad areas like "making" or "media". Near
  // now means the same main (first) area, or two areas in common.
  // ALT_SELF.camouflage (research only, simulator flag): the user's own topics count as near.
  for (const t of topics) tiers.set(t.id, ownIds.includes(t.id) ? (ALT_SELF.camouflage ? 'near' : 'own') : own.some((o) => closeTo(o, t)) ? 'near' : null);
  const near = topics.filter((t) => tiers.get(t.id) === 'near');
  for (const t of topics) if (!tiers.get(t.id)) tiers.set(t.id, near.some((n) => shares(n, t)) ? 'medium' : 'far');
  return tiers;
}

/**
 * THREADS (planner.js, round 63): a topic for a new account thread. Near or
 * medium to the user's own topics at the tier shares personas use, never one
 * of their own, and none in `avoid` (the other threads, the living personas'
 * interests), so a thread reads as its own long-running interest.
 */
export function threadTopic(data, rng, { userTopics = [], blocked = [], ageBand, avoid = [] } = {}) {
  const tiers = topicTiers(data.topics, userTopics);
  // ONE_FRAME: no thread on a home-, yard- or pet-bound thing either (a mower
  // says the account has a lawn); gear threads stay, threads are owned things.
  const pool = data.topics.filter((t) => ['near', 'medium'].includes(tiers.get(t.id)) && eligible(t, ageBand) && !itemBlocked(t, blocked) && !avoid.includes(t.id) && (!ONE_FRAME.on || t.needs !== 'home'));
  const owned = pool.filter(THREAD_TOPICS.service ? (t) => THREAD_TOPICS.services.includes(t.id) : ownedThing);
  const from = owned.length ? owned : pool;
  // THREAD_TOPICS.byTier (round 74 knob, research): the tier shares apply to
  // the tiers, as for personas' interests, not to each topic, so a tier with
  // many topics no longer wins by its size.
  const size = (tier) => from.filter((t) => tiers.get(t.id) === tier).length;
  return rng.weighted(from, (t) => ALT_SELF.tierShare[tiers.get(t.id)] / (THREAD_TOPICS.byTier ? size(tiers.get(t.id)) : 1)) || null;
}

/**
 * Round 65 (THREADS v2): a thread follows one exact thing the person owns or
 * uses, so its topic is one where people own a thing: an area in `areas`,
 * and a topic in a media or music area only if it is also hands-on (tech or
 * making: e-readers, video editing, guitar). Why: in rounds 63-64, threads
 * that stayed on one named product (drones, e-readers) reached analysts'
 * ranks 1-4, and threads on shows, books or headsets reached the top five in
 * 0 of 11 appearances. After a purchase people look up the thing they own
 * (Court et al. 2009, the "enjoy" phase); the area list is ours.
 */
// `not`: topics in those areas that are a task, a phase of life or a
// following rather than a thing (our list).
export const THREAD_TOPICS = {
  areas: ['tech', 'cars', 'making', 'home', 'outdoors', 'pets', 'crafts'], mediaAreas: ['media', 'music'], handsOn: ['tech', 'making'],
  not: ['apartment-hunting', 'tech-careers', 'startups', 'online-courses', 'remote-work', 'parenting', 'hosting', 'interior-design', 'road-trips', 'formula-1', 'car-culture'],
  byTier: true, // round 74 knob, shipped with the threads (planner.js THREADS)
  // Research knob, off (simulate --thread-service on): threads only on a
  // program, app, game or service the person uses, never a device. Judge
  // set v2's strict judges, told how decoy threads work, caught 99% of the
  // lines of threads on a device and 77% on software or a service (55% leaving
  // out one AI coding editor; Fable post-mortem 7). The list is ours.
  service: false,
  services: ['programming', 'ai-tools', 'video-editing', 'cybersecurity', 'pc-gaming', 'console-games', 'mobile-games', 'personal-finance', 'travel-points', 'languages', 'taxes', 'chess', 'podcasting', 'online-courses'],
};
export function ownedThing(t) {
  const a = t.areas || [];
  if (THREAD_TOPICS.not.includes(t.id)) return false;
  if (!a.some((x) => THREAD_TOPICS.areas.includes(x))) return false;
  return !a.some((x) => THREAD_TOPICS.mediaAreas.includes(x)) || a.some((x) => THREAD_TOPICS.handsOn.includes(x));
}

/** How much of its weight an interest has right now (0 before it starts). */
export function interestRamp(it, now) {
  if (it.startAt == null) return 1; // interests from before round 5
  if (now < it.startAt) return 0;
  // A starting interest taken from the user's own fades out instead of in.
  if (it.fadeEndAt != null) return now >= it.fadeEndAt ? 0 : 1 - (now - it.startAt) / Math.max(DAY, it.fadeEndAt - it.startAt);
  return Math.min(1, Math.max(ALT_SELF.rampFloor, (now - it.startAt) / (ALT_SELF.rampDays * DAY)));
}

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
export const TYPO_BASE = 0.125;
export function typingHabits(persona) {
  const rng = makeRng((persona.seed ^ 0x7e57) >>> 0);
  const typist = sampleTypist(rng);
  const typoRate = Math.min(0.3, Math.max(0.03, TYPO_BASE * (typist.uncorrected / TYPIST.meanUncorrected)));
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

export function makeData({ population, topics, arcs, slots, guardrails, engines, work, everyday, accounts }) {
  return { population, jobs: work?.jobs || [], everyday: everyday?.sites || [], accounts: accounts?.categories || [], topics: topics.topics, arcs: arcs.arcs, arcTransitions: arcs.transitions, maxArcDays: arcs.maxArcDays || 120, slots, guardrails, engines: engines.engines };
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
 * Round 7: personas are alternative selves at the user's own stage of life.
 * An AI judge flagged retirement planning and puppy shopping as a poor fit
 * for a working-age owner. With the user's age range (optional setting) a
 * persona is in the same band (weight 1) or a neighbouring one (0.35), never
 * further away. Without it, the population mix.
 */
export const LIFE_STAGE = { sameBand: 1, nextBand: 0.35 };
export function lifeStageFit(bands, id, userBand) {
  if (!userBand) return 1;
  const i = bands.findIndex((b) => b.id === id);
  const u = bands.findIndex((b) => b.id === userBand);
  if (u < 0) return 1;
  const d = Math.abs(i - u);
  return d === 0 ? LIFE_STAGE.sameBand : d === 1 ? LIFE_STAGE.nextBand : 0;
}

/**
 * Create a new persona.
 * opts: { now, seed, avoidLabels, blocked, takenNames, takenArcIds, timeZone, userTopics, userAgeBand }
 */
export function generatePersona(data, opts = {}) {
  const now = opts.now ?? Date.now();
  const seed = opts.seed ?? randomSeed();
  const rng = makeRng(seed);
  const pop = data.population;

  const band = rng.weighted(pop.ageBands, (b) => b.weight * lifeStageFit(pop.ageBands, b.id, opts.userAgeBand));
  const age = rng.int(band.min, band.max);
  const lifeStage = rng.weighted(pop.lifeStages[band.id]);
  const employed = pop.employedStages.includes(lifeStage);
  const regionPick = rng.weighted(regionCities(pop, opts.timeZone)); // drawn either way, so seeds stay stable
  const city = opts.homeCity || regionPick;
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
  const pool = data.topics.filter((t) => eligible(t, band.id) && !overlapsReal(t, opts.avoidLabels) && !itemBlocked(t, blocked) && frameWeight(t) > 0);
  const tiers = topicTiers(data.topics, opts.userTopics || []);
  const byTier = { near: [], medium: [], far: [] };
  for (const t of ONE_FRAME.on ? frameOrder(rng, pool) : rng.shuffle(pool)) byTier[tiers.get(t.id)]?.push(t);
  const nInterests = Math.min(pool.length - (pool.filter((t) => tiers.get(t.id) === 'own').length), rng.int(...(CONCENTRATE.on ? CONCENTRATE.interests : ALT_SELF.interests)));
  const want = { near: Math.round(nInterests * ALT_SELF.tierShare.near), far: nInterests >= 6 ? Math.max(1, Math.round(nInterests * ALT_SELF.tierShare.far)) : 0 };
  want.medium = nInterests - want.near - want.far;
  const chosen = [];
  for (const tier of ['near', 'medium', 'far']) {
    for (const t of byTier[tier].slice(0, want[tier])) chosen.push({ t, tier });
  }
  // Top up from any tier if one ran short (small catalogue, few eligible topics).
  for (const tier of ['medium', 'near', 'far']) {
    for (const t of byTier[tier]) if (chosen.length < nInterests && !chosen.some((c) => c.t === t)) chosen.push({ t, tier });
  }
  const interests = chosen.map(({ t, tier }) => ({ topicId: t.id, weight: rng.range(0.2, 1), tier, startAt: now + rng.int(...ALT_SELF.startDays[tier]) * DAY }));
  // Start on the user's own interests, fading out (ALT_SELF.ownStart).
  // Own topics are taken even when they also show in the day-0 ad profile
  // (they usually do: that profile is the user's real interests). Round 18:
  // the day-0 avoidance had quietly removed the own start in the product
  // while the simulator, which has no ad profile, kept it.
  const ownPool = rng.shuffle(data.topics.filter((t) => tiers.get(t.id) === 'own' && eligible(t, band.id) && !itemBlocked(t, blocked)));
  const nOwn = Math.min(ownPool.length, rng.int(...ALT_SELF.ownStart.perPersona));
  // CONCENTRATE (round 59) leaves the own start's share of a new persona's
  // attention as it was: with fewer other interests the seed weighs less.
  const ownWeight = CONCENTRATE.on ? nInterests / ((ALT_SELF.interests[0] + ALT_SELF.interests[1]) / 2) : 1;
  let seeds = ownPool.slice(0, nOwn).map((t) => ({ topicId: t.id, weight: ownWeight, tier: 'own', startAt: now, fadeEndAt: now + rng.int(...ALT_SELF.ownStart.fadeDays) * DAY }));
  // OWN_ONCE (round 60): a persona that replaces a retired one skips the own
  // start (drawn anyway, so the rest of the persona is the same).
  if (OWN_ONCE.on && opts.replacement) seeds = [];
  // Something to search on day one: the earliest interest starts now.
  const first = interests.reduce((a, b) => (b.startAt < a.startAt ? b : a), interests[0]);
  if (first && !seeds.length) first.startAt = now;
  interests.unshift(...seeds);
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
    // Spec: every persona retires after 2 to 9 months (ALT_SELF.lifetimeDays).
    retireAt: now + rng.int(...ALT_SELF.lifetimeDays) * DAY,
    rhythm,
    habits,
    interests,
    lastDriftAt: now,
    lastMonthlyAt: now,
    arc: null,
    nextArcAt: now + rng.int(...ALT_SELF.firstArcDays) * DAY,
    pastArcs: [],
    injectedLabels: [],
  };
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

export function maybeStartArc(persona, data, { now, rng, blocked = [], avoidLabels = [], takenArcIds = [], usedArcIds = [], force = false }) {
  if (persona.arc || (!force && now < persona.nextArcAt)) return false;
  // Round 7: one account rarely lives through more than a couple of big life
  // events at once; five personas each buying a house, adopting a dog and
  // training for a marathon read as a stock young adult, not the owner.
  if (!force && takenArcIds.length >= ALT_SELF.maxActiveArcs) {
    persona.nextArcAt = now + rng.int(7, 21) * DAY;
    return false;
  }
  if (!force && usedArcIds.length >= (ONE_FRAME.on ? ONE_FRAME.arcsPerYear : ALT_SELF.arcsPerYear)) {
    persona.nextArcAt = now + rng.int(14, 45) * DAY;
    return false;
  }
  // Not everyone is always in the middle of a life event.
  if (!force && !rng.chance(0.7)) {
    persona.nextArcAt = now + rng.int(3, 10) * DAY;
    return false;
  }
  const ruled = ruledOutGroups(data, [...takenArcIds, ...usedArcIds, ...persona.pastArcs]);
  const pool = data.arcs.filter(
    (a) =>
      eligible(a, persona.ageBand) &&
      !(a.group && ruled.has(a.group)) &&
      !takenArcIds.includes(a.id) &&
      !usedArcIds.includes(a.id) &&
      !persona.pastArcs.includes(a.id) &&
      !overlapsReal(a, avoidLabels) &&
      !itemBlocked(a, blocked) &&
      (!a.moveRange || a.moveRange === ALT_SELF.moveRange) &&
      arcAllowed(a, now),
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
    ...(ONE_FRAME.on && s.gift_for ? { gift_for: rng.pick(s.gift_for) } : {}),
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
export function evolvePersona(persona, data, { now, rng, blocked = [], avoidLabels = [], takenArcIds = [], usedArcIds = [], userTopics = [] }) {
  const events = [];
  // A real interest learned later (for example a late day-0 snapshot) is
  // dropped from personas, so noise never doubles up on what is really yours.
  const clash = persona.interests.filter((i) => {
    const t = data.topics.find((x) => x.id === i.topicId);
    return t && i.tier !== 'own' && overlapsReal(t, avoidLabels); // the own start fades out by itself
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
      // AFTER (round 40): a storyline that got past browsing doesn't vanish.
      // Decided: it becomes something the persona has (its "after" label).
      // Given up while comparing or deciding: shelved, looked at again now
      // and then at the stage it stopped.
      const shelved = verb !== 'finished' && STAGES.indexOf(persona.arc.stage) >= 1;
      if (AFTER.on && ((verb === 'finished' && def?.after?.label) || shelved)) {
        const own = !shelved;
        persona.owned = [...(persona.owned || []), {
          arcId: persona.arc.arcId,
          label: own ? fillTemplate(def.after.label, persona.arc.slots || {}) : persona.arc.label,
          stage: own ? 'after' : persona.arc.stage,
          from: persona.arc.label,
          slots: persona.arc.slots || {},
          since: now,
        }];
      }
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
  if (!persona.arc && maybeStartArc(persona, data, { now, rng, blocked, avoidLabels, takenArcIds, usedArcIds })) {
    events.push(`${persona.name} started a new storyline: "${persona.arc.label}"`);
  }
  // Starting interests taken from the user's own leave once faded out.
  const faded = persona.interests.filter((i) => i.fadeEndAt != null && now >= i.fadeEndAt);
  if (faded.length) {
    persona.interests = persona.interests.filter((i) => !faded.includes(i));
    for (const i of faded) events.push(`${persona.name} drifted away from ${labelOf(data, i.topicId)}`);
    normalizeWeights(persona.interests);
  }
  // Interest weights drift weekly.
  if (now - persona.lastDriftAt >= 7 * DAY) {
    for (const it of persona.interests) it.weight = Math.max(0.05, it.weight * Math.exp(rng.normal(0, DRIFT.weeklySigma)));
    normalizeWeights(persona.interests);
    persona.lastDriftAt = now;
  }
  // One topic may be added or dropped per month (DRIFT.monthlyDays); never
  // with CONCENTRATE on (round 59), so a persona keeps its few interests.
  if (!CONCENTRATE.on && now - persona.lastMonthlyAt >= DRIFT.monthlyDays * DAY) {
    persona.lastMonthlyAt = now;
    const have = new Set(persona.interests.map((i) => i.topicId));
    const pool = data.topics.filter(
      (t) => !have.has(t.id) && eligible(t, persona.ageBand) && !overlapsReal(t, avoidLabels) && !itemBlocked(t, blocked) && frameWeight(t) > 0,
    );
    if (persona.interests.length > 5 && rng.chance(0.5)) {
      const lowest = [...persona.interests].sort((a, b) => a.weight - b.weight)[0];
      persona.interests = persona.interests.filter((i) => i !== lowest);
      events.push(`${persona.name} lost interest in ${labelOf(data, lowest.topicId)}`);
    } else if (pool.length && persona.interests.length < 12) {
      // A new interest grows out of one the persona already has (a chain of
      // plausible steps), so coverage spreads over months but each step makes sense.
      const parents = persona.interests.map((i) => data.topics.find((t) => t.id === i.topicId)).filter(Boolean);
      const own = userTopics;
      const linked = pool.filter((t) => !own.includes(t.id) && parents.some((p) => shares(p, t)));
      const from = linked.length ? linked : pool.filter((x) => !own.includes(x.id)).length ? pool.filter((x) => !own.includes(x.id)) : pool;
      const t = ONE_FRAME.on ? rng.weighted(from, frameWeight) : rng.pick(from);
      const parent = parents.find((p) => shares(p, t));
      persona.interests.push({ topicId: t.id, weight: 0.08, tier: 'grown', startAt: now, from: parent?.id || null });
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

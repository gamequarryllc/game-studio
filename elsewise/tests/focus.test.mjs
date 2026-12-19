import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers.mjs';
import { generatePersona } from '../extension/engine/personas.js';
import { planSession, pickRefind, pickRound, REFIND, FOCUS, currentFocus } from '../extension/engine/planner.js';
import { meanQueryCount } from '../extension/engine/behavior.js';
import { makeRng } from '../extension/engine/rng.js';
import { blockedTermList } from '../extension/engine/text.js';
import { wantedTasks, refindHistory, refindAllHistory, rememberByKey } from '../extension/engine/written.js';

const data = loadData();
const blocked = blockedTermList(data.guardrails);
const now = Date.UTC(2026, 11, 5, 18);
const DAY = 86400000;

test('mean searches per session follows the one-search share', () => {
  assert.ok(meanQueryCount(1) > 1 && meanQueryCount(1) < 1.2); // one-search share is capped at 95%
  assert.ok(meanQueryCount(0.72) > 1.3 && meanQueryCount(0.72) < 1.7);
  assert.ok(meanQueryCount(0.3) > meanQueryCount(0.72));
});

test('a re-find is an earlier search on the interest, days old, short ones first, at the asked share', () => {
  const rng = makeRng(5);
  assert.equal(pickRefind(rng, [], now, 0.5, 0.72), null);
  assert.equal(pickRefind(rng, [['yesterday', now - DAY]], now, 0.9, 0.72), null); // too recent
  const hist = [['strava', now - 20 * DAY], ['best trail shoes for wide feet', now - 9 * DAY], ['hoka', now - 1 * DAY]];
  let n = 0;
  const got = {};
  for (let s = 0; s < 4000; s++) {
    const q = pickRefind(makeRng(s), hist, now, 0.1, 0.72);
    if (q) { n++; got[q] = (got[q] || 0) + 1; }
  }
  assert.equal(got.hoka, undefined);
  assert.ok(got.strava > got['best trail shoes for wide feet'] * 2, JSON.stringify(got));
  // Sessions turned into a re-find, so that re-finds make up ~10% of searches.
  const m = meanQueryCount(0.72);
  const f = n / 4000;
  const share = f / (f + (1 - f) * m);
  assert.ok(share > 0.07 && share < 0.13, `share ${share}`);
  assert.equal(REFIND.minGapDays, 2);
  assert.equal(REFIND.on, true, 'round 46: re-finds on in the app again');
});

test('a planned re-find is one search, never above the user\'s own repeat share, and leaves the written session queued', () => {
  const was = REFIND.on;
  REFIND.on = true; // on in the app since round 46
  try {
    const p = generatePersona(data, { now: now - 40 * DAY, seed: 31, blocked });
    const session = { queries: ['fresh pick'], at: now };
    const history = () => [['old favourite', now - 15 * DAY]];
    let refinds = 0;
    let written = 0;
    for (let s = 0; s < 300; s++) {
      const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15, userStyle: { n: 200, repeat: 0.2, fix: 0 }, writtenFor: () => session, refindFrom: history });
      if (plan?.refind) {
        refinds++;
        assert.equal(plan.written, undefined);
        assert.deepEqual(plan.queries, ['old favourite']);
        assert.deepEqual(plan.clean, ['old favourite']);
      } else if (plan?.written) written++;
    }
    assert.ok(refinds > 20 && written > 150, `${refinds} ${written}`);
    for (let s = 0; s < 200; s++) {
      const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15, userStyle: { n: 200, repeat: 0, fix: 0 }, writtenFor: () => session, refindFrom: history });
      assert.ok(!plan?.refind);
    }
  } finally {
    REFIND.on = was;
  }
});

test('re-find history pairs the persona\'s searches on the interest with when they were last made', () => {
  const p = { byKey: rememberByKey({}, 'topic:x', ['a', 'b']), recent: { a: now - 3 * DAY } };
  assert.deepEqual(refindHistory(p, 'topic:x'), [['a', now - 3 * DAY]]);
  assert.deepEqual(refindHistory(p, 'topic:none'), []);
});

test('focus: most interest sessions go to two interests, each kept for a few sessions before another', () => {
  const p = generatePersona(data, { now: now - 60 * DAY, seed: 44, blocked });
  const counts = new Map();
  let inFocus = 0;
  let interest = 0;
  const runs = new Map(); // topic -> sessions while in focus
  for (let s = 0; s < 400; s++) {
    const plan = planSession(p, data, makeRng(1000 + s), { now: now + s * 3600e3, blocked, searchesLeft: 15 });
    if (!plan) continue;
    if (plan.kind === 'interest') {
      interest++;
      const id = plan.learnKey.slice('topic:'.length);
      counts.set(id, (counts.get(id) || 0) + 1);
      if ((p.focus || []).some((f) => f.topicId === id)) inFocus++;
    }
    assert.ok(Array.isArray(plan.focus) && plan.focus.length <= FOCUS.size);
    for (const f of plan.focus) {
      assert.ok(f.left >= 0 && f.left <= FOCUS.sessions[1]);
      runs.set(f.topicId, (runs.get(f.topicId) || 0) + 1);
    }
    p.focus = plan.focus;
  }
  assert.ok(interest > 100);
  const share = inFocus / interest;
  assert.ok(share > 1 - FOCUS.stray - 0.08 && share < 1 - FOCUS.stray + 0.08, `in focus ${share}`);
  // Over many sessions focus moves on: more than two interests had their turn.
  assert.ok([...counts.values()].filter((c) => c >= FOCUS.sessions[0]).length > FOCUS.size);
});

test('focus keeps only started interests and tops up to its size', () => {
  const p = generatePersona(data, { now: now - 60 * DAY, seed: 45, blocked });
  const topics = p.interests.map((i) => ({ i, t: data.topics.find((t) => t.id === i.topicId) })).filter((x) => x.t);
  const f = currentFocus({ ...p, focus: [{ topicId: 'gone', left: 3 }, { topicId: topics[0].i.topicId, left: 0 }] }, topics, now, makeRng(1));
  assert.equal(f.length, Math.min(FOCUS.size, topics.length));
  assert.ok(!f.some((x) => x.topicId === 'gone'));
  for (const x of f) assert.ok(x.left >= FOCUS.sessions[0] && x.left <= FOCUS.sessions[1]);
});

test('the writer is asked for the interests in focus first', () => {
  const p = generatePersona(data, { now: now - 60 * DAY, seed: 46, blocked });
  const live = p.interests.filter((i) => (i.startAt ?? 0) <= now - 14 * DAY);
  const low = [...live].sort((a, b) => a.weight - b.weight)[0];
  p.focus = [{ topicId: low.topicId, left: 3 }];
  const tasks = wantedTasks([p], data, makeRng(2), now, {});
  assert.ok(tasks.some((t) => t.key === `${p.id}|topic:${low.topicId}`));
});

test('a round of familiar sites: short earlier searches, days old, one per other interest', () => {
  const all = [
    ['strava', now - 9 * DAY, 'topic:running'],
    ['garmin', now - 9 * DAY, 'topic:running'],
    ['shopify', now - 30 * DAY, 'topic:business'],
    ['how to register an llc in ohio', now - 30 * DAY, 'topic:business'],
    ['glassdoor', now - DAY, 'topic:jobs'],
    ['crunchyroll', now - 5 * DAY, 'topic:anime'],
  ];
  for (let s = 0; s < 50; s++) {
    const got = pickRound(makeRng(s), all, now, 5, ['strava'], ['topic:running']);
    assert.ok(!got.includes('strava') && !got.includes('garmin')); // same interest as the opener
    assert.ok(!got.includes('glassdoor')); // too recent
    assert.ok(!got.some((q) => q.split(' ').length > REFIND.shortWords));
    assert.deepEqual([...got].sort(), ['crunchyroll', 'shopify']);
  }
  const p = { byKey: { 'topic:a': ['x', 'y'], 'topic:b': ['z'] }, recent: { x: 1, z: 2 } };
  assert.deepEqual(refindAllHistory(p), [['x', 1, 'topic:a'], ['z', 2, 'topic:b']]);
});

test('with rounds the re-find share of searches still follows the user\'s own', () => {
  const was = REFIND.on;
  REFIND.on = true; // on in the app since round 46
  try {
    const p = generatePersona(data, { now: now - 40 * DAY, seed: 32, blocked });
    const hist = () => [['old favourite', now - 15 * DAY]];
    const all = () => ['aa', 'bb', 'cc', 'dd', 'ee', 'ff'].map((q, i) => [q, now - 10 * DAY, `topic:k${i}`]);
    let searches = 0;
    let refound = 0;
    for (let s = 0; s < 3000; s++) {
      const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15, userStyle: { n: 400, repeat: 0.1, fix: 0, single: 0.6 }, refindFrom: hist, refindAll: all });
      if (!plan) continue;
      searches += plan.queries.length;
      if (plan.refind) refound += plan.queries.length;
    }
    assert.ok(Math.abs(refound / searches - 0.1) < 0.03, `${refound} of ${searches}`);
  } finally {
    REFIND.on = was;
  }
});

test('with the writer on, a session runs only where a written session is ready', () => {
  const p = generatePersona(data, { now: now - 60 * DAY, seed: 47, blocked });
  for (let s = 0; s < 40; s++) {
    const none = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15, writtenOnly: true, writtenFor: () => null });
    assert.equal(none, null);
  }
  const live = p.interests.filter((i) => (i.startAt ?? 0) <= now - 14 * DAY);
  const key = `topic:${live[live.length - 1].topicId}`;
  const session = { queries: ['written one'], at: now };
  let ran = 0;
  for (let s = 0; s < 80; s++) {
    const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15, writtenOnly: true, writtenFor: (k) => (k === key ? session : null) });
    if (!plan) continue;
    ran++;
    assert.equal(plan.learnKey, key);
    assert.ok(plan.written);
  }
  assert.ok(ran > 0);
});

test('returns (round 39 knob): off changes nothing; on, a stray sitting goes back to an interest already sat on', async () => {
  const { RETURNS } = await import('../extension/engine/planner.js');
  assert.equal(RETURNS.on, false, 'off in the app until judged');
  const p = generatePersona(data, { now: now - 60 * DAY, seed: 44, blocked });
  const plans = (persona) => Array.from({ length: 300 }, (_, s) => planSession(structuredClone(persona), data, makeRng(s), { now, blocked, searchesLeft: 15 })?.learnKey);
  const visited = { ...p, sittings: { [`topic:${p.interests[0].topicId}`]: 3, [`topic:${p.interests[1].topicId}`]: 1 }, focus: [] };
  assert.deepEqual(plans(visited), plans({ ...visited, sittings: {} }), 'knob off: earlier sittings change nothing');
  RETURNS.on = true;
  try {
    // Focus on two other interests, so every stray has a choice.
    const focus = p.interests.slice(2, 4).map((i) => ({ topicId: i.topicId, left: 99 }));
    const back = new Set(Object.keys(visited.sittings));
    const live = p.interests.filter((i) => i.startAt == null || i.startAt <= now).length;
    if (live < 4) return; // nothing to tell apart for this seed
    const keys = plans({ ...visited, focus });
    const inFocus = new Set(focus.map((f) => `topic:${f.topicId}`));
    const strays = keys.filter((k) => k && k.startsWith('topic:') && !inFocus.has(k));
    assert.ok(strays.length > 40, `strays ${strays.length}`); // about 35% of interest sittings
    assert.ok(strays.every((k) => back.has(k)), 'strays only go back to interests already sat on');
  } finally {
    RETURNS.on = false;
  }
});

test('work (round 40, kept): an employed persona has a steady job it searches for at work; off changes nothing', async () => {
  const { WORK, jobFor, leaveJob, takeJob } = await import('../extension/engine/personas.js');
  const { planDay } = await import('../extension/engine/planner.js');
  assert.equal(WORK.on, true, 'on in the app since round 40');
  WORK.on = false;
  let p = null;
  for (let seed = 1; seed < 200 && !p; seed++) {
    const x = generatePersona(data, { now: now - 60 * DAY, seed, blocked });
    if (x.rhythm.workStart != null) p = x;
  }
  assert.ok(p, 'an employed persona');
  const job = jobFor(p, data);
  assert.ok(job && job.label.startsWith('Work as ') && job.queries.length >= 6);
  assert.equal(jobFor(structuredClone(p), data).id, job.id, 'steady per persona');
  assert.equal(jobFor({ ...p, rhythm: { ...p.rhythm, workStart: null } }, data), null, 'no work hours, no job');
  // A weekday at 10:30 local (TZ of this process), inside the work hours.
  const d = new Date(now);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  d.setHours(Math.max(10, p.rhythm.workStart), 30, 0, 0);
  const atWork = d.getTime();
  const sat = new Date(d); while (sat.getDay() !== 6) sat.setDate(sat.getDate() + 1);
  const plans = (when) => Array.from({ length: 200 }, (_, s) => planSession(structuredClone(p), data, makeRng(s), { now: when, blocked, searchesLeft: 15 })).filter(Boolean);
  assert.ok(plans(atWork).every((x) => x.kind !== 'work' && x.stage !== 'work'), 'knob off: no work sittings');
  const dayStart = new Date(d); dayStart.setHours(0, 0, 0, 0);
  const days = (n) => Array.from({ length: n }, (_, s) => planDay(p, dayStart.getTime(), makeRng(s), {})).flat();
  const inWork = (ts) => { const h = new Date(ts).getHours() + new Date(ts).getMinutes() / 60; return h >= p.rhythm.workStart && h < p.rhythm.workEnd; };
  const offShare = days(300).filter(inWork).length;
  WORK.on = true;
  try {
    const on = plans(atWork);
    const work = on.filter((x) => x.kind === 'work');
    assert.ok(work.length > on.length * 0.7, `work sittings ${work.length} of ${on.length}`); // atWork 0.85
    assert.ok(work.every((x) => x.stage === 'work' && x.label === job.label && x.learnKey === `work:${job.id}`));
    assert.ok(plans(sat.getTime()).every((x) => x.kind !== 'work'), 'not on a weekend');
    assert.ok(days(300).filter(inWork).length > offShare * 1.3, 'more of the day in work hours');
    // The app asks the writer for work sessions.
    assert.ok(wantedTasks([p], data, makeRng(1), now, {}, {}).some((t) => t.stage === 'work' && t.interest === job.label));
    // A replacement takes over the job of the persona it replaces.
    const freed = [];
    leaveJob(p, data, freed);
    assert.deepEqual(freed, [job.id]);
    const next = { ...structuredClone(p), id: 'p_next' };
    takeJob(next, freed);
    assert.equal(jobFor(next, data).id, job.id);
    assert.equal(freed.length, 0);
  } finally {
    WORK.on = false;
  }
  assert.ok(wantedTasks([p], data, makeRng(1), now, {}, {}).every((t) => t.stage !== 'work'), 'knob off: no work tasks');
  WORK.on = true;
});

test('after (round 56 knob, built for round 40): off changes nothing; on, a storyline past browsing leaves a tail', async () => {
  const { AFTER, evolvePersona } = await import('../extension/engine/personas.js');
  assert.equal(AFTER.on, false, 'off in the app until judged');
  const car = data.arcs.find((a) => a.id === 'car-buying');
  const withArc = (stage) => {
    const p = generatePersona(data, { now: now - 60 * DAY, seed: 45, blocked });
    p.arc = { arcId: car.id, label: 'Buying a Honda CR-V', slots: { car_model: 'Honda CR-V' }, stage, startedAt: now - 30 * DAY, stageEndsAt: now - 1 };
    return p;
  };
  // Run the stage end until the storyline ends one way or the other.
  const end = (stage, seed) => {
    for (let s = seed; s < seed + 200; s++) {
      const p = withArc(stage);
      const ev = evolvePersona(p, data, { now, rng: makeRng(s), blocked, userTopics: [], takenArcIds: [], usedArcIds: [] });
      if (!p.arc) return { p, ev: ev.join(' | ') };
    }
    return null;
  };
  const off = end('decision', 1);
  assert.ok(off && !off.p.owned, 'knob off: nothing is kept');
  AFTER.on = true;
  try {
    let own = null;
    let shelved = null;
    let browsed = null;
    for (let s = 1; s < 400 && !(own && shelved && browsed); s += 7) {
      const d = end('decision', s);
      if (d && /finished/.test(d.ev)) own = own || d.p;
      if (d && /gave up/.test(d.ev)) shelved = shelved || d.p;
      const b = end('broad', s);
      if (b && /gave up/.test(b.ev)) browsed = browsed || b.p;
    }
    assert.ok(own && shelved && browsed, 'each ending happened');
    assert.deepEqual(own.owned.map((o) => [o.label, o.stage, o.from]), [['Owning a Honda CR-V', 'after', 'Buying a Honda CR-V']]);
    assert.deepEqual(shelved.owned.map((o) => [o.label, o.stage]), [['Buying a Honda CR-V', 'decision']]);
    assert.ok(!browsed.owned, 'given up while still browsing: no tail');
    // The planner goes back to it now and then: a share of sittings, on the
    // storyline's names (arc:<id>), queued apart (after:<id>).
    const p = { ...own, focus: [] };
    const plans = Array.from({ length: 400 }, (_, s) => planSession(structuredClone(p), data, makeRng(s), { now: now + DAY, blocked, searchesLeft: 15 })).filter(Boolean);
    const tails = plans.filter((x) => x.stage === 'after');
    assert.ok(tails.length > 60 && tails.length < 180, `tail sittings ${tails.length} of ${plans.length}`); // about 30% when fresh
    assert.ok(tails.every((x) => x.label === 'Owning a Honda CR-V' && x.learnKey === 'arc:car-buying' && x.writtenAs === 'after:car-buying' && x.afterOf === 'Buying a Honda CR-V'));
    // The simulator draws tails on a stream of their own: tails false keeps
    // them out of an ordinary sitting, kind 'after' asks for one.
    const plain = Array.from({ length: 100 }, (_, s) => planSession(structuredClone(p), data, makeRng(s), { now: now + DAY, blocked, searchesLeft: 15, tails: false })).filter(Boolean);
    assert.ok(plain.length > 50 && plain.every((x) => !x.afterOf));
    const forced = planSession(structuredClone(p), data, makeRng(3), { now: now + DAY, blocked, searchesLeft: 15, kind: 'after' });
    assert.equal(forced.stage, 'after');
    assert.equal(planSession(structuredClone(off.p), data, makeRng(3), { now: now + DAY, blocked, searchesLeft: 15, kind: 'after' }), null, 'nothing kept: no tail sitting');
    // A year on, much less often (half-life 90 days).
    const later = Array.from({ length: 400 }, (_, s) => planSession(structuredClone(p), data, makeRng(s), { now: now + 365 * DAY, blocked, searchesLeft: 15 })).filter(Boolean);
    assert.ok(later.filter((x) => x.stage === 'after').length < tails.length / 4);
    // The app asks the writer for the tail's sessions, with the storyline's history.
    const own2 = { ...own, byKey: { 'arc:car-buying': ['honda cr-v hybrid'] } };
    const tasks = wantedTasks([own2], data, makeRng(1), now + DAY, {}, {});
    const t = tasks.find((x) => x.stage === 'after');
    assert.ok(t && t.interest === 'Owning a Honda CR-V' && t.earlier.includes('honda cr-v hybrid') && t.key.endsWith('after:car-buying'));
  } finally {
    AFTER.on = false;
  }
  const none = wantedTasks([off.p], data, makeRng(1), now, {}, {});
  assert.ok(none.every((x) => x.stage !== 'after'), 'knob off: no tail tasks');
});

test('one job per account (round 58 knob): off changes nothing; on, every employed persona holds the first one\'s job', async () => {
  const { WORK, jobFor, oneJobFor } = await import('../extension/engine/personas.js');
  const employed = [];
  for (let seed = 1; employed.length < 4 && seed < 400; seed++) {
    const p = generatePersona(data, { now, seed, blocked });
    if (p.rhythm.workStart != null) employed.push(p);
  }
  assert.equal(WORK.oneJob, false, 'off in the app until judged');
  assert.equal(oneJobFor(employed[0], data, null), null, 'knob off: nothing set');
  assert.ok(!employed[0].jobId);
  WORK.oneJob = true;
  try {
    let held = null;
    for (const p of employed) held = oneJobFor(p, data, held);
    assert.ok(held);
    assert.ok(employed.every((p) => jobFor(p, data).id === held), 'one job for all');
    const idle = { ...structuredClone(employed[0]), id: 'p_idle', jobId: undefined, rhythm: { ...employed[0].rhythm, workStart: null } };
    assert.equal(oneJobFor(idle, data, held), held);
    assert.equal(jobFor(idle, data), null, 'no work hours: no job');
  } finally {
    WORK.oneJob = false;
  }
});

test('concentrate (round 59 knob): off changes nothing; on, a persona keeps 2-3 interests and takes up no new ones', async () => {
  const { CONCENTRATE, ALT_SELF, evolvePersona } = await import('../extension/engine/personas.js');
  assert.equal(CONCENTRATE.on, false, 'off in the app until judged');
  const own = (p) => p.interests.filter((i) => i.tier !== 'own');
  const before = generatePersona(data, { now, seed: 7, blocked });
  assert.ok(own(before).length >= ALT_SELF.interests[0], 'knob off: the usual 5-12');
  CONCENTRATE.on = true;
  try {
    for (let seed = 1; seed <= 20; seed++) {
      const p = generatePersona(data, { now, seed, blocked });
      const n = own(p).length;
      assert.ok(n >= 2 && n <= 3, `seed ${seed}: ${n} interests`);
      const rng = makeRng(seed);
      for (let d = 1; d <= 120; d++) evolvePersona(p, data, { now: now + d * DAY, rng, blocked });
      assert.ok(own(p).length <= 3, `seed ${seed}: took up new interests`);
    }
  } finally {
    CONCENTRATE.on = false;
  }
  assert.deepEqual(generatePersona(data, { now, seed: 7, blocked }), before, 'knob off again: same persona');
});

test('own once (round 60 knob): off changes nothing; on, only install-time personas open on the user\'s topics', async () => {
  const { OWN_ONCE } = await import('../extension/engine/personas.js');
  assert.equal(OWN_ONCE.on, false, 'off in the app until judged');
  const userTopics = ['home-diy'];
  const owns = (p) => p.interests.filter((i) => i.tier === 'own').length;
  const before = [];
  let seeded = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const p = generatePersona(data, { now, seed, blocked, userTopics, replacement: true });
    assert.deepEqual(p, generatePersona(data, { now, seed, blocked, userTopics }), 'knob off: the replacement flag changes nothing');
    before.push(p);
    if (owns(p)) seeded++;
  }
  assert.ok(seeded >= 5, 'knob off: replacements open on the user\'s topic too');
  OWN_ONCE.on = true;
  try {
    for (let seed = 1; seed <= 20; seed++) {
      const install = generatePersona(data, { now, seed, blocked, userTopics });
      const repl = generatePersona(data, { now, seed, blocked, userTopics, replacement: true });
      assert.equal(owns(install), owns(before[seed - 1]), `seed ${seed}: install persona keeps the own start`);
      assert.equal(owns(repl), 0, `seed ${seed}: replacement opens on the user's topic`);
      assert.equal(repl.retireAt, install.retireAt, `seed ${seed}: the rest of the persona is the same`);
      assert.ok(repl.interests.some((i) => i.startAt === now), `seed ${seed}: something to search on day one`);
    }
  } finally {
    OWN_ONCE.on = false;
  }
  assert.deepEqual(generatePersona(data, { now, seed: 7, blocked, userTopics, replacement: true }), before[6], 'knob off again: same persona');
});

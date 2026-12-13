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
  assert.equal(REFIND.on, false, 'round 26: re-finds off in the app');
});

test('a planned re-find is one search, never above the user\'s own repeat share, and leaves the written session queued', () => {
  const was = REFIND.on;
  REFIND.on = true; // research setting (off in the app since round 26)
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
  REFIND.on = true; // research setting (off in the app since round 26)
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

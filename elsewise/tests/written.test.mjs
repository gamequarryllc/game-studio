import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers.mjs';
import { generatePersona } from '../extension/engine/personas.js';
import { planSession } from '../extension/engine/planner.js';
import { makeRng } from '../extension/engine/rng.js';
import { blockedTermList } from '../extension/engine/text.js';
import { WRITTEN, writtenKey, wantedTasks, markPending, addWritten, peekWritten, dropWritten, pruneWritten, rememberByKey, countSitting, cleanQueries, personaLine } from '../extension/engine/written.js';

const data = loadData();
const blocked = blockedTermList(data.guardrails);
const now = Date.UTC(2026, 11, 5, 18);
const DAY = 86400000;

test('tasks carry how many sittings came before them on the interest (round 36)', () => {
  const p = generatePersona(data, { now: now - 40 * DAY, seed: 905, blocked });
  const all = wantedTasks([p], data, makeRng(1), now, {});
  for (const t of all) assert.equal('sittings' in t, t.stage == null && !t.key.includes('|arc:'));
  const first = all.filter((t) => t.key.includes('|topic:'));
  const key = first[0].key.split('|').slice(1).join('|');
  assert.deepEqual(first.filter((t) => t.key === first[0].key).map((t) => t.sittings), [...Array(WRITTEN.perKey).keys()]);
  let s = countSitting(undefined, key);
  s = countSitting(s, key);
  assert.equal(s[key], 2);
  const later = wantedTasks([{ ...p, sittings: s }], data, makeRng(1), now, {});
  assert.equal(later.find((t) => t.key === first[0].key).sittings, 2);
});

test('asks for a few sessions per persona interest, and not twice while waiting', () => {
  const personas = [1, 2, 3].map((s) => generatePersona(data, { now: now - 40 * DAY, seed: 900 + s, blocked }));
  const tasks = wantedTasks(personas, data, makeRng(1), now, {});
  assert.ok(tasks.length > 0);
  for (const p of personas) {
    const mine = tasks.filter((t) => t.key.startsWith(`${p.id}|`));
    const keys = new Set(mine.map((t) => t.key));
    assert.ok(keys.size <= WRITTEN.keysPerPersona);
    for (const k of keys) assert.equal(mine.filter((t) => t.key === k).length, WRITTEN.perKey);
    for (const t of mine) {
      assert.equal(t.persona, personaLine(p));
      assert.ok(t.n >= 1 && t.n <= 8);
      assert.ok(typeof t.interest === 'string' && t.interest.length);
    }
  }
  const pending = markPending({}, tasks, now);
  assert.equal(wantedTasks(personas, data, makeRng(2), now + 60000, pending).length, 0);
  // Unanswered requests are asked again later.
  assert.equal(wantedTasks(personas, data, makeRng(3), now + (WRITTEN.pendingHours + 1) * 3600e3, pending).length, tasks.length);
});

// A typed search is the written one, or that one with a single slip in it.
const nearMiss = (a, b) => {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const rest = (x, k) => x.slice(i + k);
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
};

test('answers fill the queue; a planned session uses them as written, with the persona\'s typos', () => {
  const p = generatePersona(data, { now: now - 40 * DAY, seed: 77, blocked });
  const t = wantedTasks([p], data, makeRng(1), now, {});
  let written = markPending({}, t, now);
  written = addWritten(written, t.map((x, i) => ({ id: x.id, queries: [`written ${i} a`, `written ${i} b`, `Written ${i} A`] })), now);
  assert.equal(Object.keys(written.pending).length, 0);
  for (const list of Object.values(written.queue)) for (const s of list) assert.equal(s.queries.length, 2); // case-insensitive duplicate dropped
  let used = 0;
  for (let s = 0; s < 40; s++) {
    const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15, writtenFor: (lk) => peekWritten(written, writtenKey(p.id, lk), now) });
    if (!plan) continue;
    if (plan.written) {
      used++;
      assert.ok(plan.queries.length <= plan.written.queries.length + 1); // a typo's retry may add one
      assert.ok(plan.queries.every((q) => plan.written.queries.some((w) => nearMiss(q, w))), plan.queries.join(' | '));
    } else assert.ok(!plan.queries.some((q) => q.startsWith('written')));
  }
  assert.ok(used > 0, 'some sessions land on a written interest');
});

test('a task lists what other personas searched or queued on the same interest', () => {
  const [a, b] = [1, 2].map((s) => generatePersona(data, { now: now - 40 * DAY, seed: 950 + s, blocked }));
  const t0 = wantedTasks([a, b], data, makeRng(1), now, {});
  const shared = t0.find((t) => t.key.startsWith(`${a.id}|`))?.key.split('|').slice(1).join('|');
  assert.ok(shared);
  b.byKey = { [shared]: ['aqara fp2'] };
  let written = { queue: { [writtenKey(b.id, shared)]: [{ queries: ['Zigbee2MQTT'], at: now }] } };
  const tasks = wantedTasks([a, b], data, makeRng(2), now, written);
  const mine = tasks.find((t) => t.key === writtenKey(a.id, shared));
  assert.deepEqual(mine.taken, ['aqara fp2', 'zigbee2mqtt']);
  for (const t of tasks.filter((x) => x.key.startsWith(`${b.id}|`))) assert.ok(!t.taken.includes('aqara fp2'));
});

test('written searches get kept typos, mostly retyped right after (round 10: "too tidy")', () => {
  const p = generatePersona(data, { now: now - 40 * DAY, seed: 79, blocked });
  const session = { queries: ['canyon endurace cf', 'shimano 105 di2', 'trek domane al 2', 'wahoo kickr core'], at: now };
  let typos = 0;
  let retried = 0;
  let total = 0;
  for (let s = 0; s < 400; s++) {
    const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15, userStyle: { n: 1000, repeat: 1, fix: 0.15, oneWord: 0.3, lower: 0.9, question: 0 }, writtenFor: () => session });
    if (!plan?.written) continue;
    total += plan.queries.length;
    plan.queries.forEach((q, i) => {
      if (session.queries.includes(q)) return;
      typos++;
      assert.ok(session.queries.some((w) => nearMiss(q, w)), q);
      if (plan.queries[i + 1] && nearMiss(q, plan.queries[i + 1])) retried++;
    });
  }
  assert.ok(total > 100);
  assert.ok(typos > 0 && typos / total < 0.3, `typos ${typos}/${total}`);
  assert.ok(retried > 0, 'some typos are retyped right after');
});

test('written searches the persona already made, or blocked ones, are not retyped', () => {
  const p = generatePersona(data, { now: now - 40 * DAY, seed: 78, blocked });
  const session = { queries: ['already done', 'fresh one'], at: now };
  p.recent = { 'already done': now - DAY };
  let fresh = 0;
  let repeats = 0;
  for (let s = 0; s < 400; s++) {
    const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15, userStyle: { n: 1000, repeat: 0, oneWord: 0.3, lower: 0.9, question: 0 }, writtenFor: () => session });
    if (plan?.written) {
      fresh++;
      if (plan.queries.includes('already done')) repeats++; // only at the user's own (here ~1%) repeat rate
    }
  }
  assert.ok(fresh > 300);
  assert.ok(repeats / fresh <= 0.035, `repeats ${repeats} of ${fresh}`);
  assert.deepEqual(cleanQueries(['ok', 'x'.repeat(120), 'a b c d e f g h i j k l m', 'OK', 42], blocked), ['ok']);
});

test('used and stale sessions leave the queue; history per interest is kept short', () => {
  const key = 'p1|topic:x';
  const a = { queries: ['a'], at: now - 30 * DAY };
  const b = { queries: ['b'], at: now - DAY };
  let w = { queue: { [key]: [a, b], 'gone|topic:y': [b] }, pending: {} };
  assert.equal(peekWritten(w, key, now), b); // a is too old
  w = pruneWritten(w, ['p1'], now);
  assert.deepEqual(Object.keys(w.queue), [key]);
  assert.deepEqual(w.queue[key], [b]);
  w = dropWritten(w, key, b);
  assert.equal(w.queue[key], undefined);
  let h = {};
  for (let i = 0; i < 20; i++) h = rememberByKey(h, 'topic:x', [`q${i}`]);
  h = rememberByKey(h, 'topic:x', ['q5']);
  assert.equal(h['topic:x'].length, WRITTEN.history);
  assert.equal(h['topic:x'].at(-1), 'q5');
});

test('written typos never exceed the user\'s own rate; one-word names can get one; none for a user with none (round 16)', () => {
  const session = { queries: ['strava', 'garmin', 'thingiverse', 'octoprint'], at: now };
  const run = (fix) => {
    let typos = 0;
    let total = 0;
    for (const seed of [79, 80, 81, 82, 83]) {
      const p = generatePersona(data, { now: now - 40 * DAY, seed, blocked });
      for (let s = 0; s < 300; s++) {
        const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15, userStyle: { n: 1000, repeat: 1, fix, oneWord: 0.9, lower: 0.9, question: 0 }, writtenFor: () => session });
        if (!plan?.written) continue;
        total += plan.queries.length;
        typos += plan.queries.filter((q) => !session.queries.includes(q)).length;
      }
    }
    return { typos, total };
  };
  const none = run(0);
  assert.ok(none.total > 200);
  assert.equal(none.typos, 0, 'a user who never retypes a typo gets no persona typos');
  const some = run(0.06);
  assert.ok(some.typos > 0, 'one-word names get typos too');
  // Share of searches with a typo stays at or under the user's own (fix / TYPO_RETRY = 10%).
  assert.ok(some.typos / some.total <= 0.1 + 0.02, `typos ${some.typos}/${some.total}`);
});

test('a typo in a one-search written session can get its quick retry (round 21)', () => {
  const p = generatePersona(data, { now: now - 40 * DAY, seed: 77, blocked });
  const style = { fix: 0.3, repeat: 0 }; // a user who retypes often, so typos are common
  let typo = 0;
  let fixed = 0;
  for (let s = 0; s < 400; s++) {
    const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15, userStyle: style, writtenFor: () => ({ queries: ['garmin forerunner'], at: now }) });
    if (!plan?.written) continue;
    if (plan.queries[0] !== 'garmin forerunner') {
      typo++;
      if (plan.queries[1] === 'garmin forerunner') fixed++;
    }
  }
  assert.ok(typo > 10, `typos seen: ${typo}`);
  assert.ok(fixed > typo * 0.3 && fixed < typo * 0.9, `retried ${fixed} of ${typo}`);
});

test('writer tasks avoid every persona\'s last year on the interest, retired ones too (round 61)', async () => {
  const { rememberYear, yearHistory } = await import('../extension/engine/written.js');
  const [a, b] = [1, 2].map((s) => generatePersona(data, { now: now - 40 * DAY, seed: 950 + s, blocked }));
  const shared = wantedTasks([a, b], data, makeRng(1), now, {}).find((t) => t.key.startsWith(`${a.id}|`)).key.split('|').slice(1).join('|');
  // a's own searches: 20 sittings over the year, more than the old 12.
  for (let i = 0; i < 20; i++) a.wrote = rememberYear(a.wrote, shared, [`own search ${i}`], now - (300 - i * 10) * DAY);
  a.byKey = { [shared]: Array.from({ length: 12 }, (_, i) => `own search ${i + 8}`) };
  // A retired persona searched the interest months ago; b only long ago.
  const gone = { id: 'gone', wrote: rememberYear({}, shared, ['Kindle Paperwhite'], now - 200 * DAY) };
  b.wrote = rememberYear({}, shared, ['kobo libra colour'], now - 380 * DAY); // older than a year: forgotten
  const tasks = wantedTasks([a, b], data, makeRng(2), now, {}, { others: [a, b, gone] });
  const mine = tasks.find((t) => t.key === writtenKey(a.id, shared));
  assert.equal(mine.earlier.length, 20);
  assert.deepEqual(mine.earlier.slice(-2), ['own search 18', 'own search 19']);
  assert.ok(mine.taken.includes('kindle paperwhite'), 'a retired persona\'s search is avoided');
  assert.ok(!mine.taken.includes('kobo libra colour'), 'b\'s search from over a year ago is not');
  // Without others (older callers) only the personas passed in count.
  assert.ok(!wantedTasks([a, b], data, makeRng(2), now, {}).find((t) => t.key === mine.key).taken.includes('kindle paperwhite'));
  // A repeat moves to the end with its new time; a year later all of it is gone.
  const again = rememberYear(a.wrote, shared, ['OWN SEARCH 0'], now);
  assert.deepEqual(again[shared].at(-1), ['own search 0', now]);
  assert.equal(again[shared].filter(([q]) => q === 'own search 0').length, 1);
  assert.deepEqual(rememberYear(again, null, [], now + 400 * DAY), {});
  // Personas from before round 61 keep only their last-12 list: it still counts, as oldest.
  assert.deepEqual(yearHistory({ byKey: { k: ['x', 'y'] }, wrote: { k: [['y', 5], ['z', 6]] } }, 'k'), [['x', 0], ['y', 5], ['z', 6]]);
});

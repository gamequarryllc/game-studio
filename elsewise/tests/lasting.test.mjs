import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadData } from './helpers.mjs';
import { generatePersona, leaveInterest, takeInterest, interestRamp, LASTING, ALT_SELF } from '../extension/engine/personas.js';
import { blockedTermList } from '../extension/engine/text.js';

const data = loadData();
const blocked = blockedTermList(data.guardrails);
const DAY = 864e5;
const now = Date.UTC(2026, 2, 2, 23);

function sat(p, counts) {
  p.sittings = {};
  p.interests.forEach((it, k) => { if (it.tier !== 'own') p.sittings[`topic:${it.topicId}`] = counts[k % counts.length]; });
}

function withKnob(on, fn) {
  const was = LASTING.on;
  LASTING.on = on;
  try { return fn(); } finally { LASTING.on = was; }
}

test('LASTING off (the app default): nothing is handed on', () => {
  assert.equal(LASTING.on, false);
  const old = generatePersona(data, { now, seed: 41, blocked });
  sat(old, [5, 1, 2]);
  const freed = [];
  leaveInterest(old, freed);
  assert.deepEqual(freed, []);
  const np = generatePersona(data, { now: now + 90 * DAY, seed: 42, blocked });
  const before = JSON.stringify(np);
  assert.equal(takeInterest(np, data, [{ topicId: old.interests.at(-1).topicId, root: old.id, sittings: 3, learned: [], earlier: [] }]), null);
  assert.equal(JSON.stringify(np), before);
});

test('a retiring persona leaves the interest it sat on most, never one of the user\'s own', () => withKnob(true, () => {
  const old = generatePersona(data, { now, seed: 51, blocked, userTopics: [data.topics[0].id, data.topics[1].id] });
  sat(old, [1, 2, 9, 3]);
  const own = old.interests.find((i) => i.tier === 'own');
  if (own) old.sittings[`topic:${own.topicId}`] = 99;
  const most = old.interests.filter((i) => i.tier !== 'own').sort((a, b) => old.sittings[`topic:${b.topicId}`] - old.sittings[`topic:${a.topicId}`])[0];
  const key = `topic:${most.topicId}`;
  old.learned = { [key]: [{ term: 'Brand X', n: 2, at: now }] };
  old.byKey = { [key]: ['first search', 'second search'] };
  const freed = [];
  leaveInterest(old, freed);
  assert.equal(freed.length, LASTING.carry);
  assert.equal(freed[0].topicId, most.topicId);
  assert.equal(freed[0].root, old.id);
  assert.equal(freed[0].sittings, old.sittings[key]);
  assert.deepEqual(freed[0].earlier, ['first search', 'second search']);
  assert.equal(freed[0].learned[0].term, 'Brand X');
}));

test('the replacement keeps it already grown in, at its strongest weight, with names, searches and sittings', () => withKnob(true, () => {
  let checked = 0;
  for (let k = 0; k < 40; k++) {
    const old = generatePersona(data, { now, seed: 600 + k, blocked });
    sat(old, [3, 7, 1]);
    const freed = [];
    leaveInterest(old, freed);
    const h = freed[0];
    const later = now + 120 * DAY;
    const np = generatePersona(data, { now: later, seed: 900 + k, blocked });
    const topBefore = Math.max(...np.interests.filter((i) => i.tier !== 'own').map((i) => i.weight));
    const got = takeInterest(np, data, freed, { now: later, blocked });
    assert.equal(freed.length, 0, 'taken or dropped, never held');
    if (!got) continue; // the new persona can't have it (age band)
    checked++;
    const key = `topic:${got}`;
    const it = np.interests.find((i) => i.topicId === got);
    assert.equal(np.interests.filter((i) => i.topicId === got).length, 1);
    assert.ok(it.carried);
    assert.equal(interestRamp(it, later), 1);
    assert.ok(it.startAt <= later - ALT_SELF.rampDays * DAY);
    const weights = np.interests.filter((i) => i.tier !== 'own').map((i) => i.weight);
    assert.equal(it.weight, Math.max(...weights));
    assert.ok(Math.abs(np.interests.reduce((a, b) => a + b.weight, 0) - 1) < 1e-9);
    assert.ok(topBefore > 0);
    assert.equal(np.carried[key], old.id);
    assert.equal(np.sittings[key], h.sittings);
    assert.deepEqual(np.learned?.[key] || [], h.learned);
    // Handed on again, it still names the persona that first had it.
    const again = [];
    leaveInterest(np, again);
    if (again[0]?.topicId === got) assert.equal(again[0].root, old.id);
  }
  assert.ok(checked >= 20, `only ${checked} handoffs checked`);
}));

test('an interest the new persona can\'t have (the user\'s own) ends there', () => withKnob(true, () => {
  const old = generatePersona(data, { now, seed: 77, blocked });
  sat(old, [4]);
  const freed = [];
  leaveInterest(old, freed);
  const np = generatePersona(data, { now: now + 60 * DAY, seed: 78, blocked });
  assert.equal(takeInterest(np, data, freed, { now: now + 60 * DAY, blocked, userTopics: [freed[0].topicId] }), null);
  assert.equal(freed.length, 0);
  assert.equal(np.carried, undefined);
}));

const here = dirname(fileURLToPath(import.meta.url));

test('bench: a handed-on interest\'s rows carry the first persona\'s line, and the skeleton passes it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lasting-'));
  const sim = join(dir, 'sim.jsonl');
  execFileSync('node', [join(here, '../analysis/harness/simulate.mjs'), '--installs', '1', '--seed', '3', '--days', '300', '--persona-count', '2-2', '--lifetime', '60-90', '--lasting', 'on', '--threads', 'off', '--out', sim], { env: { ...process.env, TZ: 'America/New_York' } });
  const rows = readFileSync(sim, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const threaded = rows.filter((r) => r.thread);
  assert.ok(threaded.length > 0);
  const lines = new Set(rows.map((r) => r.persona));
  for (const r of threaded) {
    assert.ok(lines.has(r.thread), 'thread names a persona of this install');
    assert.notEqual(r.thread, r.persona);
  }
  const sk = join(dir, 'sk.jsonl');
  execFileSync('python3', [join(here, '../analysis/harness/writer/skeleton.py'), 'make', sim, sk]);
  const tasks = readFileSync(sk, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(tasks.some((t) => t.thread));
});

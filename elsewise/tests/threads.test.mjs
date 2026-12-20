import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadData } from './helpers.mjs';
import { generatePersona, threadTopic, topicTiers, ownedThing, THREAD_TOPICS } from '../extension/engine/personas.js';
import { planSession, THREADS } from '../extension/engine/planner.js';
import { makeRng } from '../extension/engine/rng.js';
import { blockedTermList } from '../extension/engine/text.js';

const data = loadData();
const blocked = blockedTermList(data.guardrails);
const now = Date.UTC(2026, 2, 2, 23);
const here = dirname(fileURLToPath(import.meta.url));

test('THREADS is off in the app', () => {
  assert.equal(THREADS.on, false);
});

test('a thread sitting is on the thread topic, whatever the persona holds', () => {
  const p = generatePersona(data, { now, seed: 11, blocked });
  const held = new Set(p.interests.map((i) => i.topicId));
  const t = data.topics.find((x) => !held.has(x.id) && !(x.ages?.length));
  const plan = planSession(structuredClone(p), data, makeRng(5), { now, blocked, kind: 'thread', thread: { topicId: t.id } });
  assert.ok(plan);
  assert.equal(plan.label, t.label);
  assert.equal(plan.learnKey, `topic:${t.id}`);
  assert.equal(plan.stage, 'thread');
  assert.equal(planSession(structuredClone(p), data, makeRng(5), { now, blocked, kind: 'thread', thread: { topicId: 'no-such-topic' } }), null);
});

test('a thread topic is near or medium to the user, never theirs, never avoided', () => {
  const userTopics = data.topics.slice(0, 3).map((t) => t.id);
  const tiers = topicTiers(data.topics, userTopics);
  const rng = makeRng(9);
  for (let k = 0; k < 50; k++) {
    const avoid = data.topics.slice(3, 10).map((t) => t.id);
    const t = threadTopic(data, rng, { userTopics, blocked, ageBand: '25-34', avoid });
    assert.ok(t);
    assert.ok(['near', 'medium'].includes(tiers.get(t.id)));
    assert.ok(!userTopics.includes(t.id) && !avoid.includes(t.id));
    assert.ok(ownedThing(t), `${t.id} is not a thing people own`);
  }
});

test('round 65: thread topics are things people own, not shows, books or teams', () => {
  const byId = Object.fromEntries(data.topics.map((t) => [t.id, t]));
  for (const id of ['drones', 'tablets-ereaders', 'ev-cars', 'guitar', 'home-network']) assert.ok(ownedThing(byId[id]), id);
  for (const id of ['streaming-tv', 'scifi-books', 'nba', 'movies', 'apartment-hunting', 'tech-careers']) assert.ok(!ownedThing(byId[id]), id);
  for (const id of THREAD_TOPICS.not) assert.ok(byId[id], `unknown topic ${id}`);
});

test('bench: thread visits take the place of sittings and leave every other row as it was', () => {
  const dir = mkdtempSync(join(tmpdir(), 'threads-'));
  const run = (extra, out) => execFileSync('node', [join(here, '../analysis/harness/simulate.mjs'), '--installs', '1', '--seed', '3', '--days', '200', '--persona-count', '2-2', ...extra, '--out', out], { env: { ...process.env, TZ: 'America/New_York' } });
  const off = join(dir, 'off.jsonl');
  const on = join(dir, 'on.jsonl');
  run([], off);
  run(['--threads', 'on'], on);
  const a = readFileSync(off, 'utf8').trim().split('\n');
  const b = readFileSync(on, 'utf8').trim().split('\n');
  const rows = b.map((l) => JSON.parse(l));
  const visits = rows.filter((r) => r.stage === 'thread');
  assert.ok(visits.length > 0);
  assert.ok(rows.some((r) => r.replaced));
  assert.ok(visits.every((r) => r.thread && r.thread.startsWith('thread ')));
  // Unmark the replaced rows and drop the visits: the year without the knob.
  assert.deepEqual(b.filter((_, i) => rows[i].stage !== 'thread').map((l) => l.replace(',"replaced":true}', '}')), a);
  // The skeleton keeps every session number; fill drops the replaced rows.
  const py = join(here, '../analysis/harness/writer/skeleton.py');
  const skOff = join(dir, 'sk_off.jsonl');
  const skOn = join(dir, 'sk_on.jsonl');
  execFileSync('python3', [py, 'make', off, skOff]);
  execFileSync('python3', [py, 'make', on, skOn]);
  const tOff = readFileSync(skOff, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const tOn = readFileSync(skOn, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const base = tOn.filter((t) => !t.tail);
  assert.deepEqual(base.map((t) => [t.id, t.interest, t.n]), tOff.map((t) => [t.id, t.interest, t.n]));
  assert.ok(tOn.filter((t) => t.tail).every((t) => t.stage === 'thread' && t.thread));
  const written = join(dir, 'w.jsonl');
  writeFileSync(written, tOn.map((t) => JSON.stringify({ id: t.id, queries: Array.from({ length: t.n }, (_, k) => `q${t.id}-${k}`) })).join('\n') + '\n');
  const filled = join(dir, 'f.jsonl');
  execFileSync('python3', [py, 'fill', on, written, filled]);
  const f = readFileSync(filled, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(f.length, rows.filter((r) => !r.replaced).length);
  assert.ok(!f.some((r) => r.replaced));
});

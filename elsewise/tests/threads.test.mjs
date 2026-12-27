import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadData } from './helpers.mjs';
import { generatePersona, threadTopic, topicTiers, ownedThing, THREAD_TOPICS } from '../extension/engine/personas.js';
import { planSession, THREADS, THREAD_SHAPE } from '../extension/engine/planner.js';
import { makeRng } from '../extension/engine/rng.js';
import { blockedTermList } from '../extension/engine/text.js';
import { POPULATION_STYLE } from '../extension/engine/userStyle.js';

const data = loadData();
const blocked = blockedTermList(data.guardrails);
const now = Date.UTC(2026, 2, 2, 23);
const here = dirname(fileURLToPath(import.meta.url));

test('THREADS ships with the judged setup (search gate, freeze v6 repeats)', () => {
  assert.equal(THREADS.on, true);
  assert.equal(THREADS.count, 4);
  assert.deepEqual([THREADS.gapDays, THREADS.firstDays, THREADS.lifeDays], [[8, 40], [7, 60], [240, 480]]);
  for (const k of Object.keys(THREAD_SHAPE)) assert.deepEqual(THREADS[k], THREAD_SHAPE[k], k);
  assert.notEqual(THREADS.burst, THREAD_SHAPE.burst);
  assert.equal(THREAD_TOPICS.byTier, true);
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
  run(['--threads', 'off'], off);
  run(['--threads', 'on', '--thread-shape', 'off'], on); // the round 63 replace mode; the shipped shape has its own test below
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

test('app threads: started on free topics, dropped at their end, numbered for good', async () => {
  const { refreshThreads } = await import('../extension/engine/threads.js');
  const DAY = 864e5;
  const avoid = data.topics.slice(0, 20).map((t) => t.id);
  const stagger = THREADS.staggerDays;
  THREADS.staggerDays = null; // all start within firstDays (the staggered start has its own test)
  let a;
  try {
    a = refreshThreads([], { data, rng: makeRng(3), now, userTopics: ['programming'], blocked, avoid, first: true });
  } finally {
    THREADS.staggerDays = stagger;
  }
  assert.equal(a.threads.length, THREADS.count);
  assert.equal(a.made, THREADS.count);
  assert.equal(new Set(a.threads.map((t) => t.topicId)).size, THREADS.count);
  for (const t of a.threads) {
    assert.ok(!avoid.includes(t.topicId));
    assert.ok(t.next >= now + THREADS.firstDays[0] * DAY && t.next <= now + THREADS.firstDays[1] * DAY);
    assert.ok(t.until - t.next >= THREADS.lifeDays[0] * DAY && t.until - t.next <= THREADS.lifeDays[1] * DAY);
  }
  const later = a.threads[0].until;
  const b = refreshThreads(a.threads, { data, rng: makeRng(4), now: later, userTopics: ['programming'], blocked, avoid, made: a.made });
  assert.ok(!b.threads.includes(a.threads[0]));
  assert.equal(b.threads.length, THREADS.count);
  assert.ok(b.threads.some((t) => t.root.startsWith(`thread ${a.made + 1}: `)));
});

test("app threads: a plan is handed out visit by visit, like the bench's split", async () => {
  const { threadPlan, takeVisit } = await import('../extension/engine/threads.js');
  // Same cases as app/tests/test_writer.py (freeze v4: a short plan is spread evenly over the visits).
  const hand = (plan, ks) => {
    const got = [];
    for (const k of ks) {
      const v = takeVisit(plan, k);
      got.push(v.queries);
      plan = v.plan;
    }
    return got;
  };
  assert.deepEqual(hand(threadPlan('pixel 9a', ['pixel 9a', 'pixel 9a case'], 6), [1, 2, 1, 1, 1]), [[], ['pixel 9a'], [], ['pixel 9a case'], []]);
  assert.deepEqual(hand(threadPlan('pixel 9a', ['a', 'b', 'c', 'd', 'e', 'f'], 6), [1, 2, 1, 1, 1]), [['a'], ['b', 'c'], ['d'], ['e'], ['f']]);
  const seven = ['pixel 9a', 'pixel 9a case', 'pixel 9a', 'pixel buds pro', 'how to reset pixel 9a', 'googlepixel reddit', 'pixel 9a screen protector'];
  assert.deepEqual(hand(threadPlan('pixel 9a', seven, 12), Array(12).fill(1)), [['pixel 9a'], [], ['pixel 9a case'], [], ['pixel 9a'], ['pixel buds pro'], [],
    ['how to reset pixel 9a'], [], ['googlepixel reddit'], [], ['pixel 9a screen protector']]);
  // A full plan run out: the thing again while repeats stay under a fifth, then nothing.
  assert.deepEqual(hand(threadPlan('pixel 9a', ['pixel 9a', 'pixel 9a case'], 2), [1, 1, 1, 1]), [['pixel 9a'], ['pixel 9a case'], [], []]);
});

test('app threads: plans are asked for once, sized to the visits ahead, and land on their thread', async () => {
  const { threadPlanTasks, addThreadPlans, dueThread, meanGapDays } = await import('../extension/engine/threads.js');
  const DAY = 864e5;
  const th = { topicId: 'drones', label: 'Drones', next: now + 10 * DAY, until: now + 190 * DAY, root: 'thread 1: Drones', learned: [{ term: 'DJI Mini 4 Pro', n: 2, at: now }] };
  const [task] = threadPlanTasks([th], 'Grace, 21, early career', makeRng(2), now, { single: 0.7 });
  assert.equal(task.key, 'thread|thread 1: Drones');
  assert.equal(task.visits.length, Math.round(180 / meanGapDays()));
  assert.ok(task.visits.every((v) => v.n >= 1 && /^\d{4}-\d{2}$/.test(v.month)));
  assert.deepEqual(task.names_read_before, ['DJI Mini 4 Pro']);
  assert.deepEqual(threadPlanTasks([th], 'Grace, 21, early career', makeRng(2), now, { pending: { [task.id]: { key: task.key, at: now } } }), []);
  const [withPlan] = addThreadPlans([th], [{ id: task.id, thread: th.root, thing: 'dji mini 4 pro', queries: ['dji mini 4 pro', 'dji fly app', 'dji mini 4 pro', 7, 'a b c d e f g h i j k l m n'], n: 20 }]);
  assert.deepEqual(withPlan.plan.left, ['dji mini 4 pro', 'dji fly app', 'dji mini 4 pro']); // repeats stay
  assert.equal(withPlan.plan.repeats, 1);
  assert.equal(dueThread([withPlan], now), null);
  assert.equal(dueThread([withPlan], now + 10 * DAY), withPlan);
  assert.deepEqual(threadPlanTasks([withPlan], 'Grace, 21, early career', makeRng(2), now), []);
  // Freeze v6: the request carries the account's other planned threads, so a follow-up word is not used twice.
  const fresh = { ...th, root: 'thread 2: Drones', plan: undefined };
  const [t2] = threadPlanTasks([withPlan, fresh], 'Grace, 21, early career', makeRng(2), now);
  assert.equal(t2.key, 'thread|thread 2: Drones');
  assert.deepEqual(t2.others, [{ thing: 'dji mini 4 pro', searches: ['dji mini 4 pro', 'dji fly app', 'dji mini 4 pro'] }]);
  assert.deepEqual(task.others, []);
});

test('app threads: a due thread takes the sitting with its next searches and leaves the persona as it was', async () => {
  const { threadVisit } = await import('../extension/runtime/engine.js');
  const { threadPlan } = await import('../extension/engine/threads.js');
  const p = generatePersona(data, { now, seed: 11, blocked });
  const before = structuredClone(p);
  const held = new Set(p.interests.map((i) => i.topicId));
  const t = data.topics.find((x) => !held.has(x.id) && !(x.ages?.length) && ownedThing(x));
  const th = { topicId: t.id, label: t.label, next: now - 1000, until: now + 1e10, root: `thread 1: ${t.label}`, learned: [], plan: threadPlan('zarvo kalpi', ['zarvo kalpi', 'zarvo quenta', 'zarvo brimlo'], 3) };
  const v = threadVisit({ threads: [th] }, p, data, {}, now, 10, null);
  assert.ok(v);
  assert.equal(v.root, th.root);
  assert.equal(v.plan.threadRoot, th.root);
  assert.equal(v.plan.label, t.label);
  assert.equal(v.plan.learnKey, `topic:${t.id}`);
  const typed = v.plan.queries.map((q) => q.toLowerCase());
  assert.ok(typed.some((q) => q.startsWith('zarvo')));
  assert.deepEqual(v.left.done, ['zarvo kalpi', 'zarvo quenta', 'zarvo brimlo'].slice(0, v.left.done.length));
  assert.deepEqual(p, before);
  assert.equal(threadVisit({ threads: [{ ...th, next: now + 1000 }] }, p, data, {}, now, 10, null), null); // not due yet
});

test('round 74 knob: with byTier the tier shares apply to the tiers, not to each topic', () => {
  const userTopics = ['programming'];
  const tiers = topicTiers(data.topics, userTopics);
  const share = () => {
    const rng = makeRng(21);
    let near = 0;
    for (let k = 0; k < 2000; k++) near += tiers.get(threadTopic(data, rng, { userTopics, blocked }).id) === 'near' ? 1 : 0;
    return near / 2000;
  };
  THREAD_TOPICS.byTier = false;
  try {
    const bySize = share();
    THREAD_TOPICS.byTier = true;
    const byTier = share();
    assert.ok(Math.abs(byTier - 0.5) < 0.05, `byTier ${byTier}`);
    assert.ok(bySize < 0.4, `by topic ${bySize}`); // 17 near against 40 medium topics for this user
  } finally {
    THREAD_TOPICS.byTier = true;
  }
});

test('round 77 knob: bursty visits come back within days or after a long silence', async () => {
  const { nextVisit, meanGapDays } = await import('../extension/engine/threads.js');
  const DAY = 864e5;
  const rng = makeRng(8);
  THREADS.burst = null;
  try {
    const plain = Array.from({ length: 500 }, () => nextVisit(0, rng) / DAY);
    assert.ok(plain.every((d) => d >= THREADS.gapDays[0] && d <= THREADS.gapDays[1]));
    assert.equal(meanGapDays(), (THREADS.gapDays[0] + THREADS.gapDays[1]) / 2);
    THREADS.burst = structuredClone(THREAD_SHAPE.burst);
    const b = THREADS.burst;
    const gaps = Array.from({ length: 4000 }, () => nextVisit(0, rng) / DAY);
    const short = gaps.filter((d) => d <= b.shortDays[1]);
    assert.ok(gaps.every((d) => (d >= b.shortDays[0] && d <= b.shortDays[1]) || (d >= b.longDays[0] && d <= b.longDays[1])));
    assert.ok(Math.abs(short.length / gaps.length - b.short) < 0.03, `short ${short.length / gaps.length}`);
    const mean = gaps.reduce((a, d) => a + d, 0) / gaps.length;
    const sd = Math.sqrt(gaps.reduce((a, d) => a + (d - mean) ** 2, 0) / gaps.length);
    assert.ok(Math.abs(meanGapDays() - mean) / mean < 0.1, `mean ${mean} vs ${meanGapDays()}`);
    assert.ok(sd / mean > 1, `gap CV ${sd / mean}`); // the uniform 6-30 day gaps had a CV near 0.4
  } finally {
    THREADS.burst = structuredClone(THREAD_SHAPE.burst);
  }
});

test("round 77 knob: staggered threads start apart, not all in the account's first weeks", async () => {
  const { refreshThreads } = await import('../extension/engine/threads.js');
  const DAY = 864e5;
  THREADS.staggerDays = [...THREAD_SHAPE.staggerDays];
  try {
    const { threads } = refreshThreads([], { data, rng: makeRng(3), now, userTopics: ['programming'], blocked, first: true });
    assert.equal(threads.length, THREADS.count);
    assert.ok(threads[0].next >= now + THREADS.firstDays[0] * DAY && threads[0].next <= now + THREADS.firstDays[1] * DAY);
    for (let k = 1; k < threads.length; k++) {
      const apart = (threads[k].next - threads[k - 1].next) / DAY;
      assert.ok(apart >= THREADS.staggerDays[0] && apart <= THREADS.staggerDays[1], `apart ${apart}`);
    }
  } finally {
    THREADS.staggerDays = [...THREAD_SHAPE.staggerDays];
  }
});

test('round 77 knob (bench): an embedded visit follows its host sitting, which stays, one thread a day', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shape-'));
  const out = join(dir, 'on.jsonl');
  execFileSync('node', [join(here, '../analysis/harness/simulate.mjs'), '--installs', '1', '--seed', '3', '--days', '365', '--persona-count', '2-2', '--threads', 'on', '--thread-count', '4', '--thread-shape', 'on', '--out', out], { env: { ...process.env, TZ: 'America/New_York' } });
  const rows = readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const visits = rows.filter((r) => r.stage === 'thread');
  const hosted = visits.filter((r) => r.host);
  assert.ok(hosted.length > 0 && hosted.length < visits.length);
  const bySession = new Map();
  for (const r of rows) if (r.stage !== 'thread') bySession.set(r.session, [...(bySession.get(r.session) || []), r]);
  for (const r of hosted) {
    const host = bySession.get(r.host);
    assert.ok(host && host.every((h) => !h.replaced), 'the host sitting is kept whole');
    const end = Math.max(...host.map((h) => h.ts));
    assert.ok(r.ts > end && r.ts - end < 3 * 3600, 'the visit comes right after its host');
  }
  const days = new Map();
  for (const r of visits) {
    const day = new Date(r.ts * 1000).toLocaleDateString('en-US', { timeZone: 'America/New_York' });
    days.set(day, new Set([...(days.get(day) || []), r.thread]));
  }
  assert.ok([...days.values()].every((s) => s.size === 1), 'never two threads on one day');
  // fill puts an embedded visit in its host's session, so the judge build samples them together
  const py = join(here, '../analysis/harness/writer/skeleton.py');
  const sk = join(dir, 'sk.jsonl');
  execFileSync('python3', [py, 'make', out, sk]);
  const tasks = readFileSync(sk, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const written = join(dir, 'w.jsonl');
  writeFileSync(written, tasks.map((t) => JSON.stringify({ id: t.id, queries: Array.from({ length: t.n }, (_, k) => `q${t.id}-${k}`) })).join('\n') + '\n');
  const filled = join(dir, 'f.jsonl');
  execFileSync('python3', [py, 'fill', out, written, filled]);
  const f = readFileSync(filled, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const fh = f.filter((r) => r.stage === 'thread' && r.host);
  assert.equal(fh.length, hosted.length);
  assert.ok(fh.every((r) => r.session === r.host && r.visit && r.visit.endsWith(':thread')));
  // type.mjs types such a visit on its own (as the app does), then leaves it in its host's session
  const style = join(dir, 'style.json');
  writeFileSync(style, JSON.stringify(POPULATION_STYLE));
  const typed = join(dir, 't.jsonl');
  execFileSync('node', [join(here, '../analysis/harness/writer/type.mjs'), filled, style, typed], { env: { ...process.env, TZ: 'America/New_York' } });
  const t = readFileSync(typed, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const th = t.filter((r) => r.stage === 'thread' && r.visit);
  assert.ok(th.length >= hosted.length * 0.8, 'embedded visits survive typing'); // a visit typed as one re-find keeps one search
  assert.ok(th.every((r) => r.session === r.host && r.label === hosted.find((h) => h.thread === r.thread).label));
});

test('hostChance spreads a due thread over the day\'s sittings', async () => {
  const { hostChance } = await import('../extension/engine/threads.js');
  assert.equal(hostChance(8, 0.5), 1, 'the budget holds one more sitting at most: take it');
  assert.equal(hostChance(1, 9), 1, 'the last planned sitting takes it');
  assert.ok(Math.abs(hostChance(8, 3) - 0.5) < 1e-9, 'two sittings left in the budget: one in two');
  assert.ok(Math.abs(hostChance(3, 30) - 1 / 3) < 1e-9, 'three planned: one in three');
  assert.ok(Math.abs(hostChance(8, 4.5, 3) - 0.5) < 1e-9, 'on a busy day (3x) a sitting holds 1.5 x 1.5 searches');
});

test("--thread-path app: visits as the app runs them, inside the day's budget", () => {
  const dir = mkdtempSync(join(tmpdir(), 'thpath-'));
  const out = join(dir, 'app.jsonl');
  execFileSync('node', [join(here, '../analysis/harness/simulate.mjs'), '--installs', '1', '--seed', '3', '--days', '200', '--persona-count', '2-2', '--thread-path', 'app', '--out', out], { env: { ...process.env, TZ: 'America/New_York' } });
  const rows = readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const visits = rows.filter((r) => r.stage === 'thread');
  assert.ok(visits.length > 20, `visits: ${visits.length}`);
  assert.ok(!rows.some((r) => r.replaced), 'a visit that takes a sitting replaces it before it is planned');
  // Rows in time order; one thread a plan day at most (with the shape on).
  assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].ts <= r.ts));
  const hosts = new Map();
  for (const v of visits) if (v.host) hosts.set(v.host, v.thread);
  for (const [host] of hosts) assert.ok(rows.some((r) => r.session === host && r.stage !== 'thread'), 'an embedded visit follows a sitting that ran');
});

test('THREAD_TOPICS.service (research, off): threads only on programs, apps, games and services', async () => {
  const data = await loadData();
  const keep = THREAD_TOPICS.service;
  try {
    THREAD_TOPICS.service = true;
    const rng = makeRng(5);
    const picks = Array.from({ length: 200 }, () => threadTopic(data, rng, { userTopics: ['programming', 'pc-gaming', 'personal-finance'], ageBand: '25-34' })).filter(Boolean);
    assert.ok(picks.length > 150);
    assert.ok(picks.every((t) => THREAD_TOPICS.services.includes(t.id)), picks.map((t) => t.id).filter((id) => !THREAD_TOPICS.services.includes(id)).join(' '));
    assert.ok(THREAD_TOPICS.services.every((id) => data.topics.some((t) => t.id === id)), 'every listed topic exists');
  } finally {
    THREAD_TOPICS.service = keep;
  }
});

test('THREAD_PLACE (knob, off): a visit goes after its host unless on; on, it takes any of the host\'s places', async () => {
  const { THREAD_PLACE, placeSlot } = await import('../extension/engine/threads.js');
  const rng = makeRng(5);
  assert.equal(THREAD_PLACE.any, false);
  assert.deepEqual([0, 1, 3].map((n) => placeSlot(rng, n)), [0, 1, 3]);
  THREAD_PLACE.any = true;
  try {
    const seen = new Set(Array.from({ length: 400 }, () => placeSlot(rng, 3)));
    assert.deepEqual([...seen].sort(), [0, 1, 2, 3]);
  } finally {
    THREAD_PLACE.any = false;
  }
});

test('--thread-place any (bench): same rows and same sittings as off, only some visits move before or inside their host', () => {
  const dir = mkdtempSync(join(tmpdir(), 'place-'));
  const args = ['--installs', '1', '--seed', '3', '--days', '365', '--persona-count', '2-2', '--threads', 'on', '--thread-count', '4', '--thread-shape', 'on'];
  const run = (extra, out) => execFileSync('node', [join(here, '../analysis/harness/simulate.mjs'), ...args, ...extra, '--out', out], { env: { ...process.env, TZ: 'America/New_York' } });
  const off = join(dir, 'off.jsonl');
  const on = join(dir, 'on.jsonl');
  run([], off);
  run(['--thread-place', 'any'], on);
  const read = (f) => readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const a = read(off);
  const b = read(on);
  const key = (r) => `${r.session}|${r.query}`;
  assert.deepEqual(a.map(key).sort(), b.map(key).sort(), 'the same searches in the same sittings');
  const where = (rows) => {
    const hosts = new Map();
    for (const r of rows) if (r.stage !== 'thread') hosts.set(r.session, [...(hosts.get(r.session) || []), r.ts]);
    const out = { before: 0, after: 0 };
    for (const v of rows.filter((r) => r.stage === 'thread' && r.host)) {
      const h = hosts.get(v.host);
      if (v.ts > Math.max(...h)) out.after++;
      else out.before++;
    }
    return out;
  };
  const wa = where(a);
  const wb = where(b);
  assert.equal(wa.before, 0, 'off: every embedded visit comes after its host');
  assert.ok(wb.before > 0 && wb.after > 0, 'on: some before or inside, some after');
  // The writer's tasks are the same sittings (fill maps by number).
  const py = join(here, '../analysis/harness/writer/skeleton.py');
  const ska = join(dir, 'ska.jsonl');
  const skb = join(dir, 'skb.jsonl');
  execFileSync('python3', [py, 'make', off, ska]);
  execFileSync('python3', [py, 'make', on, skb]);
  const byId = (f) => read(f).sort((x, y) => x.id - y.id).map((x) => JSON.stringify(x));
  assert.deepEqual(byId(ska), byId(skb));
});

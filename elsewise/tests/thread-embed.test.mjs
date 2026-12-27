// Round 77/78 thread shape in the app: an embedded thread visit follows its
// host sitting 20-90 s after the host ends; a day holds one thread at most.
// Runs the real tick() against an in-memory storage shim and a browser stub
// whose other calls all succeed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const store = {};
const alarms = [];
// Any call the test doesn't care about resolves to something that works as
// a window, a tab or a list of tabs.
const anything = () => Object.assign([{ id: 2, url: 'about:blank', windowId: 1 }], { id: 1, tabs: [{ id: 2 }], width: 1180, height: 820, focused: true, type: 'normal', state: 'normal' });
const deep = () => new Proxy(function () {}, { get: (_, k) => (k === 'then' ? undefined : deep()), apply: async () => anything() });
const base = {
  storage: { local: {
    get: async (k) => (k == null ? { ...store } : Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in store).map((x) => [x, structuredClone(store[x])]))),
    set: async (o) => { for (const [k, v] of Object.entries(o)) store[k] = structuredClone(v); },
  } },
  runtime: { getURL: (p) => `file://${join(here, '..', 'extension', p)}`, getManifest: () => ({ version: 'test' }), id: 'test' },
  alarms: { create: async (name, info) => alarms.push({ name, ...info }) },
};
globalThis.chrome = new Proxy(base, { get: (t, k) => (k in t ? t[k] : deep()) });
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => (String(url).startsWith('file://') ? { json: async () => JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) } : realFetch(url));

const engine = await import('../extension/runtime/engine.js');
const { loadData } = await import('../extension/runtime/data.js');
const { generatePersona, ownedThing } = await import('../extension/engine/personas.js');
const { THREADS } = await import('../extension/engine/planner.js');
const { threadPlan } = await import('../extension/engine/threads.js');
const { localDate, emptyState } = await import('../extension/runtime/store.js');

const data = await loadData();
const DAY = 864e5;
const realNow = Date.now;
// Noon local time, so a test never crosses midnight.
const t0 = (() => { const d = new Date(); d.setHours(12, 0, 0, 0); return d.getTime(); })();
let clock = t0;
Date.now = () => clock;

function seed() {
  const ps = [0, 1].map((i) => generatePersona(data, { now: t0 - 20 * DAY, seed: 70 + i }));
  const held = new Set(ps.flatMap((p) => p.interests.map((i) => i.topicId)));
  const things = data.topics.filter((x) => !held.has(x.id) && !(x.ages?.length) && ownedThing(x));
  const thread = (k) => ({ topicId: things[k].id, label: things[k].label, next: t0 - 1000, until: t0 + 300 * DAY, root: `thread ${k + 1}: ${things[k].label}`, learned: [],
    plan: threadPlan('zarvo kalpi', ['zarvo kalpi', 'zarvo quenta', 'zarvo brimlo', 'zarvo kalpi review', 'zarvo quenta setup', 'zarvo brimlo price'], 6) });
  store.settings = { writer: true };
  store.measurement = { baselineState: 'done', lastRun: Object.fromEntries(data.readers.readers.map((r) => [r.id, t0])) };
  store.state = { ...emptyState(), personasV5: true, personasV6: true, installedAt: t0 - 20 * DAY, personas: ps, retired: [], daily: {}, written: { queue: {}, pending: {}, lastAsk: t0 }, threadsMade: 2,
    threads: [thread(0), thread(1)], noise: { windowId: null, tabId: null },
    dayPlan: { date: localDate(t0), planned: ps.map((p) => p.id), items: [{ personaId: ps[0].id, at: t0 - 1000, done: false }, { personaId: ps[1].id, at: t0 + 3 * 3600e3, done: false }] } };
  store.log = [];
  alarms.length = 0;
  clock = t0;
  return ps;
}

function withShape(embed, fn) {
  const keep = { on: THREADS.on, embed: THREADS.embed };
  Object.assign(THREADS, { on: true, embed });
  return fn().finally(() => Object.assign(THREADS, keep));
}

test('embedded: the sitting runs as usual, then the thread is searched 20-90 s after it ends', () => withShape(1, async () => {
  const ps = seed();
  const before = structuredClone(store.state.threads[0]);
  await engine.tick({ immediate: true });
  const host = store.state.session;
  assert.ok(host && host.personaId === ps[0].id && !host.threadRoot, 'the host sitting runs, not the thread');
  assert.equal(store.state.threadAfter.root, before.root);
  assert.equal(store.state.threadAfter.at, null);
  assert.equal(store.state.threadDay, localDate(t0));
  assert.deepEqual(store.state.threads[0].plan, before.plan, 'the thread is untouched until its visit');

  clock = t0 + 7 * 60e3;
  await engine.endSession('done');
  const at = store.state.threadAfter.at;
  assert.ok(at >= clock + 20e3 && at <= clock + 90e3, `visit ${at - clock} ms after the host`);
  assert.deepEqual(alarms.map((a) => [a.name, a.when]), [[engine.THREAD_AFTER, at]]);

  clock = at - 1000; // not yet: nothing starts (the next sitting isn't due either)
  await engine.tick();
  assert.equal(store.state.session, null);

  clock = at + 2000;
  await engine.tick();
  const v = store.state.session;
  assert.ok(v && v.threadRoot === before.root && v.personaId === ps[0].id, "the host's persona visits the thread");
  assert.ok(v.queries.some((q) => /zarvo/i.test(q)));
  assert.equal(store.state.threadAfter, null);
  const th = store.state.threads[0];
  assert.ok(th.plan.done.length > 0);
  assert.ok(th.next >= t0 + DAY && (th.next - t0) % DAY === 0, 'the next visit counts from the host sitting');
  await engine.endSession('done');
  assert.equal(alarms.length, 1, "the visit's own end starts nothing");
}));

test("embedded: another persona's sitting ending doesn't start the wait; a wait left over is dropped", () => withShape(1, async () => {
  seed();
  await engine.tick({ immediate: true });
  store.state.session.personaId = 'someone-else';
  await engine.endSession('done');
  assert.equal(store.state.threadAfter.at, null);
  assert.equal(alarms.length, 0);
  // Left waiting (browser closed mid-sitting): dropped after 3 h, the thread stays due.
  clock = t0 + 3 * 3600e3 + 1000;
  store.state.dayPlan.items = [];
  await engine.tick();
  assert.equal(store.state.threadAfter, null);
  assert.equal(store.state.session, null);
  assert.ok(store.state.threads[0].next <= clock);
}));

test('a day holds one thread at most with the shape on', () => withShape(1, async () => {
  seed();
  await engine.tick({ immediate: true });
  clock += 5 * 60e3;
  await engine.endSession('done');
  clock = store.state.threadAfter.at + 1000;
  await engine.tick();
  assert.equal(store.state.session.threadRoot, store.state.threads[0].root);
  clock += 5 * 60e3;
  await engine.endSession('done');
  // The second thread is due too, but today already had one.
  clock = t0 + 3 * 3600e3 + 1000;
  await engine.tick({ immediate: true });
  assert.ok(store.state.session && !store.state.session.threadRoot);
  assert.ok(!store.state.threadAfter);
  assert.ok(store.state.threads[1].next <= clock, 'still due tomorrow');
}));

test('without embed a due thread takes the sitting, as before', () => withShape(0, async () => {
  seed();
  await engine.tick({ immediate: true });
  assert.equal(store.state.session.threadRoot, store.state.threads[0].root);
  assert.ok(!store.state.threadAfter);
  await engine.endSession('done');
  assert.equal(alarms.length, 0);
}));

test("last night's sittings carry into the new day's plan, on their own plan day", () => withShape(1, async () => {
  const ps = seed();
  // Yesterday's plan still holds a sitting due a minute ago (after midnight, in the app's terms).
  const yesterday = localDate(t0 - DAY);
  store.state.dayPlan = { date: yesterday, planned: ps.map((p) => p.id), items: [{ personaId: ps[1].id, at: t0 - 60e3, done: false, day: yesterday }, { personaId: ps[0].id, at: t0 - 5 * 3600e3, done: false }] };
  store.state.threads = [];
  await engine.tick({ immediate: true });
  const plan = store.state.dayPlan;
  assert.equal(plan.date, localDate(t0));
  const kept = plan.items.find((i) => i.personaId === ps[1].id && i.at === t0 - 60e3);
  assert.ok(kept && kept.day === yesterday && kept.done && kept.outcome === 'ran', 'the sitting from last night ran');
  assert.ok(!plan.items.some((i) => i.at === t0 - 5 * 3600e3), 'one missed for hours is not carried');
  assert.ok(plan.items.filter((i) => i.at > t0).every((i) => i.day === localDate(t0)), "today's own sittings are today's");
  assert.equal(store.state.session.personaId, ps[1].id);
  await engine.endSession('done');
}));

test('a thread due on a plan day is taken there, also by a sitting after midnight', () => withShape(1, async () => {
  const ps = seed();
  const yesterday = localDate(t0 - DAY);
  // Due yesterday (its plan day); the sitting from yesterday's plan takes it.
  store.state.threads[0].next = t0 - DAY;
  store.state.threads[1].next = t0 + 30 * DAY;
  store.state.dayPlan = { date: localDate(t0), planned: ps.map((p) => p.id), items: [{ personaId: ps[0].id, at: t0 - 1000, done: false, day: yesterday }] };
  await engine.tick({ immediate: true });
  assert.equal(store.state.threadAfter.root, store.state.threads[0].root);
  assert.equal(store.state.threadDay, yesterday);
  await engine.endSession('done');
}));

test.after(() => {
  Date.now = realNow;
});

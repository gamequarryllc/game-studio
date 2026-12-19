// User controls: pause one persona, "Not this topic" (UI round 6).
// Runs the real engine against an in-memory storage shim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const store = {};
globalThis.chrome = {
  storage: { local: {
    get: async (k) => (k == null ? { ...store } : Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in store).map((x) => [x, structuredClone(store[x])]))),
    set: async (o) => { for (const [k, v] of Object.entries(o)) store[k] = structuredClone(v); },
  } },
  runtime: { getURL: (p) => `file://${join(here, '..', 'extension', p)}`, getManifest: () => ({ version: 'test' }) },
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => (String(url).startsWith('file://') ? { json: async () => JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) } : realFetch(url));

const engine = await import('../extension/runtime/engine.js');
const { loadData } = await import('../extension/runtime/data.js');
const { generatePersona, evolvePersona } = await import('../extension/engine/personas.js');
const { makeRng } = await import('../extension/engine/rng.js');
const { labelMatches } = await import('../extension/engine/text.js');
const { localDate } = await import('../extension/runtime/store.js');

const data = await loadData();
const now = Date.now();
const seed = (paused = {}) => {
  const ps = [0, 1, 2].map((i) => ({ ...generatePersona(data, { now: now - 5 * 864e5, seed: 40 + i }), ...(paused[i] ? { paused: true } : {}) }));
  store.state = { version: 1, installedAt: now - 5 * 864e5, personas: ps, retired: [], daily: {}, written: { queue: {}, pending: {}, lastAsk: 0 },
    dayPlan: { date: localDate(now), planned: ps.map((p) => p.id), items: ps.flatMap((p) => [{ personaId: p.id, at: now + 3600e3, done: false }, { personaId: p.id, at: now - 3600e3, done: true }]) } };
  store.settings = {};
  return ps;
};

test('pausing a persona drops its open slots today and keeps the done ones', async () => {
  const ps = seed();
  const r = await engine.setPersonaPaused(ps[0].id, true);
  assert.equal(r.ok, true);
  const st = store.state;
  assert.equal(st.personas[0].paused, true);
  assert.ok(!st.dayPlan.items.some((i) => i.personaId === ps[0].id && !i.done), 'no open slots left for it');
  assert.ok(st.dayPlan.items.some((i) => i.personaId === ps[0].id && i.done), 'what it already did stays');
  assert.ok(st.dayPlan.items.some((i) => i.personaId === ps[1].id && !i.done), 'the others keep theirs');
  assert.ok(store.log.some((e) => /paused/.test(e.text)));
});

test('the last running persona cannot be paused', async () => {
  const ps = seed({ 0: true, 1: true });
  const r = await engine.setPersonaPaused(ps[2].id, true);
  assert.equal(r.ok, false);
  assert.match(r.reason, /keep running/);
  assert.ok(!store.state.personas[2].paused);
});

test('resuming plans the persona again for the rest of today', async () => {
  const ps = seed({ 0: true });
  store.state.dayPlan.planned = store.state.dayPlan.planned.filter((id) => id !== ps[0].id);
  store.state.dayPlan.items = store.state.dayPlan.items.filter((i) => i.personaId !== ps[0].id);
  const r = await engine.setPersonaPaused(ps[0].id, false);
  assert.equal(r.ok, true);
  assert.ok(!store.state.personas[0].paused);
  assert.ok(store.state.dayPlan.planned.includes(ps[0].id), 'planned again');
});

test('"Not this topic" labels: empty by default, the topic and its ad labels once marked', () => {
  assert.deepEqual(engine.avoidedLabels(data, {}), []);
  const t = data.topics.find((x) => (x.adLabels || []).length);
  const got = engine.avoidedLabels(data, { avoidTopics: [t.id] });
  assert.ok(got.includes(t.label));
  for (const l of t.adLabels) assert.ok(got.includes(l));
});

test('"Not this topic" keeps new personas and storylines off it', () => {
  const t = data.topics.find((x) => x.id && (x.adLabels || []).length);
  const avoid = engine.avoidedLabels(data, { avoidTopics: [t.id] });
  for (let s = 0; s < 60; s++) {
    const p = generatePersona(data, { now, seed: s, avoidLabels: avoid });
    assert.ok(!p.interests.some((i) => i.topicId === t.id), `seed ${s} picked ${t.id}`);
  }
});

test('"Not this topic" drops an interest a persona already holds', () => {
  const p = generatePersona(data, { now, seed: 7 });
  const held = p.interests.find((i) => i.tier !== 'own');
  assert.ok(held, 'persona has a drifted interest');
  const avoid = engine.avoidedLabels(data, { avoidTopics: [held.topicId] });
  if (p.interests.length - 1 < 3) return; // engine keeps at least 3; nothing to check
  evolvePersona(p, data, { now, rng: makeRng(1), avoidLabels: avoid });
  assert.ok(!p.interests.some((i) => i.topicId === held.topicId));
});

test('a paused persona gets no new plan and the run-now fallback skips it', async () => {
  const ps = seed({ 0: true });
  store.state.dayPlan = { date: '2000-01-01', planned: [], items: [] };
  store.measurement = { baselineState: 'done', baseline: {}, snapshots: [], captchas: [], corrections: {} };
  await engine.runSessionNow().catch(() => {});
  const st = store.state;
  assert.ok(!st.dayPlan.planned.includes(ps[0].id));
  assert.ok(!st.dayPlan.items.some((i) => i.personaId === ps[0].id));
});

test('a paused persona never asks the on-device writer for sessions', () => {
  const ps = [{ id: 'a' }, { id: 'b', paused: true }, { id: 'c' }];
  assert.deepEqual(engine.activePersonas(ps).map((p) => p.id), ['a', 'c']);
  assert.deepEqual(engine.activePersonas([{ id: 'x' }]).map((p) => p.id), ['x'], 'unchanged when nothing is paused');
  const src = readFileSync(join(here, '..', 'extension', 'runtime', 'engine.js'), 'utf8');
  assert.match(src, /wantedTasks\(activePersonas\(state\.personas\)/, 'askWriter passes running personas only');
});

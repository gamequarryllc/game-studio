// SPDX-License-Identifier: GPL-3.0-or-later
// Judge set v2 knob (personas.js ONE_FRAME): one household frame.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadData, readJson } from './helpers.mjs';
import { ONE_FRAME, frameWeight, generatePersona, maybeStartArc, oneJobFor, jobFor } from '../extension/engine/personas.js';
import { makeRng } from '../extension/engine/rng.js';

const data = loadData();
const DAY = 864e5;
const now = Date.UTC(2026, 5, 10, 12);

test('ONE_FRAME is off in the app, and off it changes nothing', () => {
  assert.equal(ONE_FRAME.on, false);
  assert.ok(data.topics.every((t) => frameWeight(t) === 1));
  // The household storylines exist only under the knob.
  const extra = data.arcs.filter((a) => a.oneFrame).map((a) => a.id);
  assert.deepEqual(extra.sort(), ['friend-wedding', 'gift-birthday', 'gift-holidays']);
  for (let seed = 1; seed < 200; seed++) {
    const p = generatePersona(data, { now, seed });
    maybeStartArc(p, data, { now, rng: makeRng(seed), force: true });
    if (p.arc) assert.ok(!extra.includes(p.arc.arcId), p.arc.arcId);
    if (p.arc) assert.ok(!('gift_for' in p.arc.slots), 'no extra slot draw when off');
  }
});

test('topics.json needs tags are home, gear or absent', () => {
  const needs = new Set(readJson('topics.json').topics.map((t) => t.needs ?? 'none'));
  assert.deepEqual([...needs].sort(), ['gear', 'home', 'none']);
});

test('ONE_FRAME on: no home-bound interests, household storylines only, one job, gift slot filled', () => {
  ONE_FRAME.on = true;
  try {
    const home = new Set(data.topics.filter((t) => t.needs === 'home').map((t) => t.id));
    const seen = new Set();
    for (let seed = 1; seed < 300; seed++) {
      const p = generatePersona(data, { now, seed });
      for (const i of p.interests) if (i.tier !== 'own') assert.ok(!home.has(i.topicId), i.topicId);
      const june = maybeStartArc(structuredClone(p), data, { now, rng: makeRng(seed), force: true });
      const q = structuredClone(p);
      maybeStartArc(q, data, { now: Date.UTC(2026, 11, 2, 12), rng: makeRng(seed), force: true });
      for (const x of [june && p, q]) if (x?.arc) seen.add(x.arc.arcId);
      if (q.arc) assert.ok(ONE_FRAME.arcs.includes(q.arc.arcId), q.arc.arcId);
      if (q.arc?.arcId.startsWith('gift-')) assert.ok(q.arc.slots.gift_for && !q.arc.label.includes('{'), q.arc.label);
    }
    assert.ok([...seen].every((id) => ONE_FRAME.arcs.includes(id)));
    // Holiday gifts only in November and December.
    for (let seed = 1; seed < 300; seed++) {
      const p = generatePersona(data, { now, seed });
      maybeStartArc(p, data, { now, rng: makeRng(seed), force: true });
      assert.notEqual(p.arc?.arcId, 'gift-holidays');
    }
    const employed = [];
    for (let seed = 1; employed.length < 4 && seed < 400; seed++) {
      const p = generatePersona(data, { now, seed });
      if (p.rhythm.workStart != null) employed.push(p);
    }
    let held = null;
    for (const p of employed) held = oneJobFor(p, data, held);
    assert.ok(held && employed.every((p) => jobFor(p, data).id === held), 'one job per account');
  } finally {
    ONE_FRAME.on = false;
  }
});

test('simulate --one-frame on: one profession a year, no home-bound interests, few storylines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oneframe-'));
  const out = join(dir, 'y.jsonl');
  const r = spawnSync(process.execPath, ['analysis/harness/simulate.mjs', '--installs', '1', '--seed', '7', '--start', '2025-12-05T00:00:00', '--days', '365', '--persona-count', '2-2', '--one-frame', 'on', '--out', out], { encoding: 'utf8', env: { ...process.env, TZ: 'America/New_York' } });
  assert.equal(r.status, 0, r.stderr);
  const rows = readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const jobs = new Set(rows.filter((x) => x.stage === 'work').map((x) => x.label));
  assert.ok(jobs.size <= 1, [...jobs].join(', '));
  const homeLabels = new Set(data.topics.filter((t) => t.needs === 'home').map((t) => t.label));
  assert.equal(rows.filter((x) => homeLabels.has(x.label)).length, 0);
  const allowed = data.arcs.filter((a) => ONE_FRAME.arcs.includes(a.id));
  const pat = (l) => new RegExp('^' + l.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[a-z0-9_]+\}/gi, '.+') + '$');
  const arcLabels = data.arcs.map((a) => ({ a, re: pat(a.label) }));
  for (const x of rows) {
    const hit = arcLabels.find(({ re }) => re.test(x.label || ''));
    if (hit && x.stage !== 'thread' && x.stage !== 'work') assert.ok(allowed.includes(hit.a), x.label);
  }
});

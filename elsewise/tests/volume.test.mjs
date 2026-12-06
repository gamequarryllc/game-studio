import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../extension/engine/rng.js';
import { dailyBudget, drawDay, sessionChance, VOLUME } from '../extension/engine/volume.js';

const DAY = 864e5;
const t0 = Date.UTC(2026, 11, 5);

test('natural volume starts at your own rate and grows to 3x over 90 days', () => {
  assert.equal(dailyBudget('natural', 2, t0, t0, 60), 2);
  assert.ok(Math.abs(dailyBudget('natural', 2, t0, t0 + 45 * DAY, 60) - 4) < 1e-9);
  assert.equal(dailyBudget('natural', 2, t0, t0 + 400 * DAY, 60), 6);
  assert.equal(dailyBudget('natural', 0, t0, t0, 60), VOLUME.fallbackPerDay);
  assert.equal(dailyBudget('max', 2, t0, t0, 60), 60);
  assert.equal(dailyBudget('more', 50, t0, t0, 60), 60, 'caps always apply');
});

test('a day draw averages the target, low rates still happen some days', () => {
  const rng = makeRng(2);
  const xs = Array.from({ length: 5000 }, () => drawDay(rng, 0.4));
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  assert.ok(Math.abs(mean - 0.4) < 0.05);
  assert.ok(xs.some((x) => x > 0) && xs.some((x) => x === 0));
});

test('a small budget spreads over the day', () => {
  assert.equal(sessionChance(0, 5), 0);
  assert.equal(sessionChance(30, 2), 1);
  assert.ok(Math.abs(sessionChance(3, 8) - 0.25) < 1e-9);
});

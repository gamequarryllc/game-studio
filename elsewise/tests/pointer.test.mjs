import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POINTER, pointerHabits, readingPointerPlan } from '../extension/engine/humanInput.js';
import { makeRng } from '../extension/engine/rng.js';

test('pointer while reading: rest, examine and read along take the study\'s shares of time', () => {
  const rng = makeRng(11);
  const time = { rest: 0, examine: 0, trace: 0 };
  let low = 0;
  for (let i = 0; i < 600; i++) {
    const h = pointerHabits(rng);
    assert.ok(h.tightness >= POINTER.tightnessPx[0] && h.tightness <= POINTER.tightnessPx[1]);
    assert.ok(h.trace >= 0 && h.trace <= 0.08);
    if (h.trace <= 0.02) low++;
    const ms = 5000 + rng.int(0, 40000);
    const plan = readingPointerPlan(rng, ms, h);
    assert.equal(plan.reduce((a, s) => a + s.ms, 0), ms);
    for (const s of plan) {
      assert.ok(s.at >= 0 && s.at <= 1);
      time[s.kind] += s.ms;
    }
  }
  const total = time.rest + time.examine + time.trace;
  const nonAction = POINTER.rest + POINTER.examine + 0.025;
  assert.ok(Math.abs(time.rest / total - POINTER.rest / nonAction) < 0.04, JSON.stringify(time));
  assert.ok(Math.abs(time.examine / total - POINTER.examine / nonAction) < 0.04);
  assert.ok(time.trace / total > 0.01 && time.trace / total < 0.05);
  assert.ok(Math.abs(low / 600 - 22 / 36) < 0.07);
});

test('the same persona keeps its pointer habits', () => {
  assert.deepEqual(pointerHabits(makeRng('p_1:pointer')), pointerHabits(makeRng('p_1:pointer')));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../extension/engine/rng.js';
import { INPUT_MODEL, fittsMs, mousePath, typingPlan, wheelPlan } from '../extension/engine/humanInput.js';

test('pointer paths end inside the target, in time order, at a human pace', () => {
  const rng = makeRng(11);
  for (let i = 0; i < 200; i++) {
    const from = { x: rng.int(0, 1200), y: rng.int(0, 800) };
    const box = { x: rng.int(0, 1100), y: rng.int(0, 760), w: rng.int(20, 300), h: rng.int(14, 40) };
    const p = mousePath(rng, from, box);
    const end = p[p.length - 1];
    assert.ok(end.x >= box.x - 1 && end.x <= box.x + box.w + 1 && end.y >= box.y - 1 && end.y <= box.y + box.h + 1, 'ends in the box');
    for (let k = 1; k < p.length; k++) assert.ok(p[k].t >= p[k - 1].t - 6, 'time goes forward');
    assert.ok(end.t >= 100 && end.t <= 2500, `duration ${end.t}`);
  }
});

test('farther and smaller targets take longer (Fitts)', () => {
  const avg = (d, w) => {
    const rng = makeRng(5);
    let s = 0;
    for (let i = 0; i < 400; i++) s += fittsMs(rng, d, w);
    return s / 400;
  };
  assert.ok(avg(800, 20) > avg(100, 20));
  assert.ok(avg(400, 10) > avg(400, 200));
});

test('pointer speed is bell-shaped, not constant (minimum jerk)', () => {
  const rng = makeRng(2);
  const p = mousePath({ ...rng, chance: () => false }, { x: 0, y: 400 }, { x: 900, y: 390, w: 20, h: 20 });
  const speeds = p.slice(1).map((q, i) => Math.hypot(q.x - p[i].x, q.y - p[i].y));
  const mid = speeds[Math.floor(speeds.length / 2)];
  assert.ok(mid > 3 * speeds[0] && mid > 3 * speeds[speeds.length - 1]);
});

test('typing produces the text, with a human inter-key rhythm', () => {
  const rng = makeRng(9);
  const text = 'used subaru outback denver';
  let iki = [];
  for (let n = 0; n < 200; n++) {
    const plan = typingPlan(rng, text);
    let out = '';
    for (const k of plan) out = k.key === 'Backspace' ? out.slice(0, -1) : out + k.key;
    assert.equal(out, text);
    iki = iki.concat(plan.slice(1).map((k) => k.delay));
  }
  const mean = iki.reduce((a, b) => a + b, 0) / iki.length;
  assert.ok(mean > 180 && mean < 330, `mean IKI ${mean}`);
  assert.ok(new Set(iki).size > 100, 'not a fixed interval');
});

test('wheel scrolling uses notches with uneven gaps', () => {
  const rng = makeRng(4);
  const plan = wheelPlan(rng, 1500);
  assert.equal(plan.reduce((a, n) => a + n.delta, 0), 15 * INPUT_MODEL.wheelNotchPx);
  assert.ok(new Set(plan.map((n) => n.delay)).size > 3);
  assert.ok(wheelPlan(rng, -300).every((n) => n.delta < 0));
});

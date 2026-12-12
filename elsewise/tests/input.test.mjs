import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../extension/engine/rng.js';
import { INPUT_MODEL, fittsMs, mousePath, typingPlan, wheelPlan, typistFromWpm, sampleTypist, TYPIST } from '../extension/engine/humanInput.js';
import { addTypo } from '../extension/engine/behavior.js';
import { typingHabits } from '../extension/engine/personas.js';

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

const replay = (plan) => {
  let out = '';
  for (const k of plan) out = k.key === 'Backspace' ? out.slice(0, -1) : out + k.key;
  return out;
};
const stats = (typist, pace = 1) => {
  const rng = makeRng(21);
  let iki = 0, n = 0, slips = 0, keys = 0, roll = 0, pairs = 0;
  for (let r = 0; r < 300; r++) {
    const plan = typingPlan(rng, 'apartments in new york', typist, pace);
    assert.equal(replay(plan), 'apartments in new york');
    plan.slice(1).forEach((k) => { iki += k.delay; n++; });
    slips += plan.filter((k) => k.key === 'Backspace').length;
    keys += plan.length;
    plan.slice(0, -1).forEach((k, i) => { pairs++; if (k.hold > plan[i + 1].delay) roll++; });
  }
  return { iki: iki / n, corrections: slips / keys, rollover: roll / pairs };
};

test('typists differ: fast ones are quicker, slip less and roll over more (Dhakal 2018)', () => {
  const slow = stats(typistFromWpm(24));
  const avg = stats(typistFromWpm(52));
  const fast = stats(typistFromWpm(90));
  assert.ok(slow.iki > avg.iki && avg.iki > fast.iki);
  assert.ok(avg.iki > 190 && avg.iki < 290, `mean IKI ${avg.iki}`);
  assert.ok(slow.corrections > fast.corrections * 1.8, `${slow.corrections} vs ${fast.corrections}`);
  assert.ok(fast.rollover > 0.3 && slow.rollover < 0.15, `${fast.rollover} / ${slow.rollover}`);
});

test('rushing a query makes more slips than the same typist at their usual pace', () => {
  const t = typistFromWpm(52);
  const calm = stats(t, 0.85);
  const rushed = stats(t, 1.25);
  assert.ok(rushed.iki < calm.iki);
  assert.ok(rushed.corrections > calm.corrections * 1.5);
});

test('persona WPM follows the population (mean ~52, SD ~20)', () => {
  const rng = makeRng(8);
  const w = Array.from({ length: 4000 }, () => sampleTypist(rng).wpm);
  const mean = w.reduce((a, b) => a + b, 0) / w.length;
  assert.ok(Math.abs(mean - TYPIST.wpmMean) < 2.5, `mean ${mean}`);
  assert.ok(Math.min(...w) >= 20 && Math.max(...w) <= 120);
});

test('left-in typos: about 10-15% of searches overall, four kinds', () => {
  let sum = 0;
  for (let seed = 1; seed <= 2000; seed++) sum += typingHabits({ seed }).typoRate;
  const avg = sum / 2000;
  assert.ok(avg > 0.1 && avg < 0.16, `average typo share ${avg}`);
  const rng = makeRng(3);
  const q = 'apartments in new york';
  assert.equal(addTypo(rng, q, 'swap').length, q.length);
  assert.equal(addTypo(rng, q, 'omit').length, q.length - 1);
  assert.equal(addTypo(rng, q, 'double').length, q.length + 1);
  const n = addTypo(rng, q, 'neighbour');
  assert.equal(n.length, q.length);
  assert.notEqual(n, q);
  assert.deepEqual(typingHabits({ seed: 42 }), typingHabits({ seed: 42 }), 'stable per persona');
  for (let seed = 1; seed <= 200; seed++) {
    for (const w of ['babbel', 'stagg egg', 'sony 50mm f1.8', 'committee']) {
      assert.ok(!/([a-z])\1\1/i.test(addTypo(makeRng(seed), w, 'double')), `no triple letter from ${w}`);
    }
  }
});

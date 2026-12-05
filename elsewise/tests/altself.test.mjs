import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../extension/engine/rng.js';
import { generatePersona, evolvePersona, topicTiers, regionCities, interestRamp, ALT_SELF } from '../extension/engine/personas.js';
import { planSession } from '../extension/engine/planner.js';
import { blockedTermList } from '../extension/engine/text.js';
import { loadData } from './helpers.mjs';

const DAY = 864e5;
const data = loadData();
const blocked = blockedTermList(data.guardrails);
const now = Date.UTC(2026, 11, 5);

test('personas live in the user region', () => {
  const east = regionCities(data.population, 'America/New_York').map((c) => c[0]);
  assert.ok(east.includes('New York') && !east.includes('Los Angeles'));
  assert.equal(regionCities(data.population, 'Europe/Berlin').length, data.population.cities.length);
  for (let s = 1; s < 40; s++) assert.ok(east.includes(generatePersona(data, { now, seed: s, blocked, timeZone: 'America/New_York' }).city));
});

test('tiers: own topics never given, near ones first, far ones later', () => {
  const tiers = topicTiers(data.topics, ['home-diy']);
  assert.equal(tiers.get('home-diy'), 'own');
  assert.equal(tiers.get('woodworking'), 'near');
  assert.ok(['medium', 'far'].includes(tiers.get('kpop')));
  for (let s = 1; s < 40; s++) {
    const p = generatePersona(data, { now, seed: s, blocked, userTopics: ['home-diy'] });
    assert.ok(!p.interests.some((i) => i.topicId === 'home-diy'));
    const started = p.interests.filter((i) => interestRamp(i, now) > 0);
    assert.ok(started.length >= 1);
    assert.ok(started.every((i) => i.tier !== 'far'), 'no far interest on day one');
    const far = p.interests.filter((i) => i.tier === 'far');
    for (const f of far) assert.ok(f.startAt - now >= ALT_SELF.startDays.far[0] * DAY);
  }
});

test('a new interest ramps in over two weeks', () => {
  const it = { startAt: now };
  assert.equal(interestRamp(it, now - 1), 0);
  assert.equal(interestRamp(it, now), ALT_SELF.rampFloor);
  assert.equal(interestRamp(it, now + 14 * DAY), 1);
  assert.equal(interestRamp({}, now), 1);
});

test('day one searches only come from started interests', () => {
  for (let s = 1; s < 20; s++) {
    const p = generatePersona(data, { now, seed: s, blocked, userTopics: ['coffee'] });
    const live = new Set(p.interests.filter((i) => interestRamp(i, now) > 0).map((i) => data.topics.find((t) => t.id === i.topicId).label));
    const plan = planSession(p, data, makeRng(s), { now, hour: 20, blocked });
    if (plan) assert.ok(live.has(plan.label), `${plan.label} not started yet`);
  }
});

test('new interests grow out of existing ones (chains, not random jumps)', () => {
  const rng = makeRng(5);
  let t = now;
  let grown = 0, linked = 0;
  for (let s = 1; s < 15; s++) {
    const p = generatePersona(data, { now: t, seed: s, blocked });
    for (let d = 0; d < 200; d++) {
      t += DAY;
      const before = p.interests.map((i) => data.topics.find((x) => x.id === i.topicId));
      evolvePersona(p, data, { now: t, rng, blocked });
      for (const i of p.interests.filter((x) => x.tier === 'grown' && x.startAt === t)) {
        grown++;
        const nt = data.topics.find((x) => x.id === i.topicId);
        if (before.some((b) => b.areas.some((a) => nt.areas.includes(a)))) linked++;
      }
    }
  }
  assert.ok(grown > 5, `grown ${grown}`);
  assert.ok(linked / grown > 0.8, `linked ${linked}/${grown}`);
});

test('reworded searches read like real searches (round 5)', async () => {
  const { natural } = await import('../extension/engine/planner.js');
  for (const bad of ['living in tips', 'living in', 'tips yoga', 'yoga yoga mat', '4 person']) assert.equal(natural(bad), false, bad);
  for (const ok of ['yoga mat', 'is a road bike worth it', 'cheap flights denver', 'mortgage rates']) assert.equal(natural(ok), true, ok);
  const { planSession } = await import('../extension/engine/planner.js');
  let n = 0, bad = 0;
  for (let s = 1; s < 60; s++) {
    const p = generatePersona(data, { now, seed: s, blocked, timeZone: 'America/New_York' });
    const rng = makeRng(s);
    for (let d = 0; d < 30; d++) {
      const plan = planSession(p, data, rng, { now: now + d * DAY, hour: 20, blocked });
      for (const q of plan?.queries || []) {
        n++;
        if (/\b(in|for|to|of|with) (tips|ideas|guide|list|reviews?)$/.test(q) || / (in|for|to|of|near)$/.test(q)) bad++;
      }
    }
  }
  assert.ok(n > 200 && bad / n < 0.01, `${bad}/${n} fragments`);
});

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

test('tiers: personas start on the user\'s own topics and drift away; near ones first, far ones later', () => {
  const tiers = topicTiers(data.topics, ['home-diy']);
  assert.equal(tiers.get('home-diy'), 'own');
  assert.equal(tiers.get('woodworking'), 'near');
  assert.ok(['medium', 'far'].includes(tiers.get('kpop')));
  let seeded = 0;
  for (let s = 1; s < 40; s++) {
    const p = generatePersona(data, { now, seed: s, blocked, userTopics: ['home-diy'] });
    const own = p.interests.find((i) => i.topicId === 'home-diy');
    const fits = data.topics.find((t) => t.id === 'home-diy').ages.includes(p.ageBand);
    assert.equal(Boolean(own), fits, 'opens on the user\'s own topic when it fits the persona\'s age (Alex 2026-12-06)');
    if (!own) continue;
    seeded++;
    assert.equal(own.tier, 'own');
    assert.equal(interestRamp(own, now), 1, 'at full weight on day one');
    assert.ok(own.fadeEndAt - now >= ALT_SELF.ownStart.fadeDays[0] * DAY && own.fadeEndAt - now <= ALT_SELF.ownStart.fadeDays[1] * DAY);
    assert.ok(interestRamp(own, now + (own.fadeEndAt - now) / 2) < 0.6, 'fading');
    assert.equal(interestRamp(own, own.fadeEndAt), 0, 'gone once faded');
    const started = p.interests.filter((i) => interestRamp(i, now) > 0);
    assert.ok(started.length >= 1);
    assert.ok(started.every((i) => i.tier !== 'far'), 'no far interest on day one');
    const far = p.interests.filter((i) => i.tier === 'far');
    for (const f of far) assert.ok(f.startAt - now >= ALT_SELF.startDays.far[0] * DAY);
  }
  assert.ok(seeded >= 15, `seeded ${seeded}`);
});

test('the own start survives a day-0 ad profile that shows the same interest (round 18)', () => {
  const diy = data.topics.find((t) => t.id === 'home-diy');
  const avoidLabels = [...diy.adLabels];
  let seeded = 0;
  for (let s = 1; s < 40; s++) {
    const p = generatePersona(data, { now, seed: s, blocked, userTopics: ['home-diy'], avoidLabels });
    const own = p.interests.find((i) => i.topicId === 'home-diy');
    if (!diy.ages.includes(p.ageBand)) continue;
    assert.ok(own && own.tier === 'own', 'own topic seeded although it is in the ad profile');
    seeded++;
    const rng = makeRng(s);
    evolvePersona(p, data, { now: now + DAY, rng, blocked, avoidLabels, userTopics: ['home-diy'] });
    assert.ok(p.interests.some((i) => i.topicId === 'home-diy'), 'not dropped as a clash; it fades by itself');
  }
  assert.ok(seeded >= 15, `seeded ${seeded}`);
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

test('a faded starting interest leaves the persona; with no known user topics nothing is seeded', () => {
  const p = generatePersona(data, { now, seed: 7, blocked, userTopics: ['home-diy'], userAgeBand: '35-44' });
  const own = p.interests.find((i) => i.tier === 'own');
  assert.ok(own, `persona age band ${p.ageBand}`);
  const later = own.fadeEndAt + DAY;
  evolvePersona(p, data, { now: later, rng: makeRng(1), blocked });
  assert.ok(!p.interests.some((i) => i.tier === 'own'));
  const q = generatePersona(data, { now, seed: 7, blocked });
  assert.ok(!q.interests.some((i) => i.tier === 'own'));
});

test('storylines: moving and owning a home never both happen to one account within a year', async () => {
  const { ruledOutGroups, maybeStartArc, generatePersona: gen } = await import('../extension/engine/personas.js');
  const d = loadData();
  assert.deepEqual([...ruledOutGroups(d, ['moving-nearby'])], ['housing-own']);
  assert.deepEqual([...ruledOutGroups(d, ['home-buying', 'solar'])], ['housing-move']);
  assert.equal(ruledOutGroups(d, ['wedding']).size, 0);
  const now = Date.UTC(2026, 5, 1);
  for (let seed = 0; seed < 60; seed++) {
    const p = gen(d, { now, seed });
    p.arc = null;
    maybeStartArc(p, d, { now, rng: makeRng(seed), usedArcIds: ['home-buying'], force: true });
    if (p.arc) assert.ok(!['moving', 'moving-nearby'].includes(p.arc.arcId), p.arc.arcId);
  }
});

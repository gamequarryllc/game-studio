import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../extension/engine/rng.js';
import { MODEL, sampleQueryCount, sampleDwellSeconds, scrollPlan, pickRank, sampleTransition } from '../extension/engine/behavior.js';
import { generatePersona, evolvePersona, isRetired, accountArcIds, maybeStartArc, ALT_SELF } from '../extension/engine/personas.js';
import { planDay, planSession, searchUrl } from '../extension/engine/planner.js';
import { blockedTermList, isBlocked, wordCount, urlMatches, labelMatches } from '../extension/engine/text.js';
import { loadData, readJson } from './helpers.mjs';

const DAY = 86400000;
const data = loadData();
const blocked = blockedTermList(data.guardrails);

test('queries per session follow Jansen et al. (72% / 16% / 12%)', () => {
  const rng = makeRng(1);
  const N = 20000;
  const c = { 1: 0, 2: 0, 3: 0 };
  for (let i = 0; i < N; i++) {
    const n = sampleQueryCount(rng);
    c[Math.min(n, 3)]++;
    assert.ok(n >= 1 && n <= MODEL.queriesPerSession.maxQueries);
  }
  assert.ok(Math.abs(c[1] / N - 0.72) < 0.02);
  assert.ok(Math.abs(c[2] / N - 0.16) < 0.02);
  assert.ok(Math.abs(c[3] / N - 0.12) < 0.02);
});

test('dwell times are Weibull with negative aging: many quick leaves, a long tail', () => {
  const rng = makeRng(2);
  const xs = Array.from({ length: 20000 }, () => sampleDwellSeconds(rng)).sort((a, b) => a - b);
  const median = xs[xs.length / 2];
  const under20 = xs.filter((x) => x <= 20).length / xs.length;
  const over120 = xs.filter((x) => x >= 120).length / xs.length;
  assert.ok(median > 15 && median < 35, `median ${median}`);
  assert.ok(under20 > 0.35, `share under 20s ${under20}`);
  assert.ok(over120 > 0.05, `long tail ${over120}`);
  assert.ok(xs[0] >= MODEL.dwell.minSeconds && xs[xs.length - 1] <= MODEL.dwell.maxSeconds);
});

test('scroll plan puts most time on the first screen', () => {
  const rng = makeRng(4);
  let first = 0;
  let total = 0;
  for (let i = 0; i < 2000; i++) {
    const plan = scrollPlan(rng, 120, 8);
    first += plan[0].seconds;
    total += plan.reduce((s, p) => s + p.seconds, 0);
  }
  const share = first / total;
  assert.ok(share > 0.5 && share < 0.85, `first-screen share ${share}`);
});

test('article reads: about 3 in 10 stay on the first screen, half pass the middle, most time below the fold', () => {
  const rng = makeRng(9);
  let still = 0;
  let middle = 0;
  let below = 0;
  let total = 0;
  const n = 4000;
  for (let i = 0; i < n; i++) {
    const dwell = sampleDwellSeconds(rng);
    const plan = scrollPlan(rng, dwell, 8, 'read');
    const reach = plan[plan.length - 1].screen;
    if (reach === 0) still++;
    if (reach >= 3.5) middle++;
    total += plan.reduce((s, p) => s + p.seconds, 0);
    below += plan.slice(1).reduce((s, p) => s + p.seconds, 0);
  }
  assert.ok(Math.abs(still / n - (1 - MODEL.articleScroll.scrollShare)) < 0.05, `no scroll ${still / n}`);
  assert.ok(Math.abs(middle / n - MODEL.articleScroll.middleShare) < 0.06, `middle ${middle / n}`);
  assert.ok(below / total > 0.6, `below the fold ${below / total}`);
});

test('rank picks are biased to the top', () => {
  const rng = makeRng(5);
  const c = new Array(10).fill(0);
  for (let i = 0; i < 10000; i++) c[pickRank(rng, 10)]++;
  assert.ok(c[0] > c[1] && c[1] > c[4] && c[4] > c[9]);
  assert.equal(pickRank(rng, 0), -1);
});

test('transitions are one of the four Jansen types', () => {
  const rng = makeRng(6);
  for (let i = 0; i < 200; i++) assert.ok(['reformulate', 'specialize', 'generalize', 'switchTopic'].includes(sampleTransition(rng)));
});

test('personas are coherent and reproducible', () => {
  const now = Date.UTC(2026, 11, 5);
  const p1 = generatePersona(data, { now, seed: 42, blocked });
  const p2 = generatePersona(data, { now, seed: 42, blocked });
  assert.deepEqual(p1, p2);
  assert.ok(p1.age >= 18);
  assert.ok(p1.interests.length >= 5 && p1.interests.length <= 12);
  const sum = p1.interests.reduce((s, i) => s + i.weight, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok(p1.retireAt - now >= 60 * DAY && p1.retireAt - now <= 270 * DAY);
  assert.equal(p1.arc, null, 'no life event on day one (red team round 5)');
  assert.ok(p1.nextArcAt - now >= 10 * DAY);
  assert.ok(p1.injectedLabels.length > 0);
});

test('personas avoid topics that overlap the real profile', () => {
  const now = Date.UTC(2026, 11, 5);
  for (let s = 0; s < 50; s++) {
    const p = generatePersona(data, { now, seed: s, blocked, avoidLabels: ['Cycling', 'Travel'] });
    for (const it of p.interests) {
      const t = data.topics.find((x) => x.id === it.topicId);
      assert.ok(!labelMatches('Cycling', t.adLabels) && !labelMatches('Travel', t.adLabels), t.id);
    }
    if (p.arc) assert.notEqual(p.arc.arcId, 'big-trip');
  }
});

test('a storyline starts broad, moves through stages and eventually ends', () => {
  let now = Date.UTC(2026, 11, 5);
  const rng = makeRng(7);
  const p = generatePersona(data, { now, seed: 9, blocked });
  for (let d = 0; d < 60 && !p.arc; d++) {
    now += DAY;
    evolvePersona(p, data, { now, rng, blocked });
  }
  assert.ok(p.arc, 'a storyline starts within weeks');
  const seen = [p.arc.stage];
  const first = p.arc.arcId;
  for (let d = 0; d < 200 && p.pastArcs.length === 0; d++) {
    now += DAY;
    evolvePersona(p, data, { now, rng, blocked });
    if (p.arc && p.arc.arcId === first && seen[seen.length - 1] !== p.arc.stage) seen.push(p.arc.stage);
  }
  assert.equal(seen[0], 'broad');
  assert.ok(p.pastArcs.includes(first), 'ended (finished or gave up) within the 120-day cap');
});

test('a life event happens once a year per account, whichever persona lives it', () => {
  // Round 22: a replacement persona moved again, to another city, months after a retired one had.
  const rng = makeRng(5);
  let now = Date.UTC(2026, 0, 1);
  let personas = [generatePersona(data, { now, seed: 21, blocked }), generatePersona(data, { now, seed: 22, blocked })];
  const retired = [];
  const starts = [];
  for (let d = 0; d < 365; d++) {
    now += DAY;
    for (const p of personas) if (isRetired(p, now)) retired.push({ retiredAt: now, pastArcs: [...p.pastArcs, ...(p.arc ? [p.arc.arcId] : [])] });
    personas = personas.filter((p) => !isRetired(p, now));
    while (personas.length < 2) personas.push(generatePersona(data, { now, seed: 100 + d, blocked }));
    for (const p of personas) {
      const before = p.arc?.arcId;
      evolvePersona(p, data, { now, rng, blocked, takenArcIds: personas.filter((x) => x !== p && x.arc).map((x) => x.arc.arcId), usedArcIds: accountArcIds(personas, retired, now) });
      if (p.arc && p.arc.arcId !== before) starts.push(p.arc.arcId);
    }
  }
  assert.ok(starts.length >= 2, 'some storylines ran');
  assert.equal(new Set(starts).size, starts.length, `no storyline twice in a year: ${starts.join(', ')}`);
  assert.deepEqual(accountArcIds([], [{ retiredAt: 0, pastArcs: ['moving'] }], ALT_SELF.arcRepeatDays * DAY), []);
});

test('ALT_SELF.arcsPerYear caps life events per account (round 23 knob)', () => {
  const run = () => {
    const rng = makeRng(5);
    let now = Date.UTC(2026, 0, 1);
    let personas = [generatePersona(data, { now, seed: 21, blocked }), generatePersona(data, { now, seed: 22, blocked })];
    const retired = [];
    const starts = [];
    for (let d = 0; d < 365; d++) {
      now += DAY;
      for (const p of personas) if (isRetired(p, now)) retired.push({ retiredAt: now, pastArcs: [...p.pastArcs, ...(p.arc ? [p.arc.arcId] : [])] });
      personas = personas.filter((p) => !isRetired(p, now));
      while (personas.length < 2) personas.push(generatePersona(data, { now, seed: 100 + d, blocked }));
      for (const p of personas) {
        const before = p.arc?.arcId;
        evolvePersona(p, data, { now, rng, blocked, takenArcIds: personas.filter((x) => x !== p && x.arc).map((x) => x.arc.arcId), usedArcIds: accountArcIds(personas, retired, now) });
        if (p.arc && p.arc.arcId !== before) starts.push(p.arc.arcId);
      }
    }
    return starts;
  };
  const was = ALT_SELF.arcsPerYear;
  try {
    assert.equal(was, Infinity, 'the app has no cap until a round shows one helps');
    const free = run().length;
    ALT_SELF.arcsPerYear = 2;
    const capped = run().length;
    ALT_SELF.arcsPerYear = 0;
    const none = run().length;
    assert.ok(free > 2, `uncapped runs more than two: ${free}`);
    assert.ok(capped <= 2, `at most two a year: ${capped}`);
    assert.equal(none, 0);
  } finally {
    ALT_SELF.arcsPerYear = was;
  }
});

test('ALT_SELF.moveRange picks a far or a nearby move, never both (round 25 knob)', () => {
  const ids = (range) => {
    const was = ALT_SELF.moveRange;
    ALT_SELF.moveRange = range;
    try {
      const seen = new Set();
      for (let seed = 1; seed <= 300; seed++) {
        const p = generatePersona(data, { now: Date.UTC(2026, 0, 1), seed, blocked });
        if (maybeStartArc(p, data, { now: Date.UTC(2026, 3, 1), rng: makeRng(seed), blocked, force: true })) seen.add(p.arc.arcId);
      }
      return seen;
    } finally {
      ALT_SELF.moveRange = was;
    }
  };
  assert.equal(ALT_SELF.moveRange, 'nearby', 'round 25: the move stays in the home area');
  const far = ids('far');
  const near = ids('nearby');
  assert.ok(far.has('moving') && !far.has('moving-nearby'));
  assert.ok(near.has('moving-nearby') && !near.has('moving'));
  const def = data.arcs.find((a) => a.id === 'moving-nearby');
  const text = [def.label, ...Object.values(def.stages).flatMap((s) => s.queries)].join(' ');
  assert.ok(!/\{(city|city2|state)\}/.test(text), 'a nearby move names no place');
});

test('personas retire', () => {
  const now = Date.UTC(2026, 11, 5);
  const p = generatePersona(data, { now, seed: 11, blocked });
  assert.equal(isRetired(p, now), false);
  assert.equal(isRetired(p, now + 300 * DAY), true);
});

test("persona hours follow the user's own hour shares (round 22)", () => {
  // An owner active late at night: a fifth of activity around midnight, the rest at 22:00.
  const hours = new Array(24).fill(0);
  hours[0] = 0.2; hours[22] = 0.8;
  let night = 0, all = 0;
  for (let s = 0; s < 60; s++) {
    const day = new Date(2026, 11, 7).getTime();
    const p = generatePersona(data, { now: day, seed: 300 + s, blocked });
    for (const t of planDay(p, day, makeRng(s), { intensity: 1, hours })) {
      const h = new Date(t).getHours();
      all++;
      if (h <= 1) night++;
    }
  }
  assert.ok(night / all > 0.08, `some sessions after midnight: ${night}/${all}`);
});

test('day plans stay inside waking hours with 30-minute gaps', () => {
  const day = new Date(2026, 11, 7).getTime(); // a Monday, local midnight
  for (let s = 0; s < 40; s++) {
    const p = generatePersona(data, { now: day, seed: 100 + s, blocked });
    const starts = planDay(p, day, makeRng(s), { intensity: 1 });
    assert.ok(starts.length >= 1 && starts.length <= 8);
    for (let i = 0; i < starts.length; i++) {
      const h = (starts[i] - day) / 3600000;
      assert.ok(h >= p.rhythm.wake && h <= p.rhythm.sleep + 0.25, `hour ${h}`);
      if (i) assert.ok(starts[i] - starts[i - 1] >= 30 * 60000);
    }
  }
});

test('session plans are short, on-topic and never blocked', () => {
  const now = Date.UTC(2026, 11, 5, 18);
  let words = 0;
  let queries = 0;
  for (let s = 0; s < 300; s++) {
    const p = generatePersona(data, { now, seed: 500 + s, blocked });
    const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 15 });
    assert.ok(plan);
    assert.ok(plan.queries.length >= 1 && plan.queries.length <= 6);
    assert.ok(plan.maxPages >= 2 && plan.maxPages <= 15);
    for (const q of plan.queries) {
      assert.ok(!/[{}]/.test(q), `unfilled slot in "${q}"`);
      assert.ok(!isBlocked(q, blocked), `blocked: ${q}`);
      words += wordCount(q);
      queries++;
    }
  }
  const mean = words / queries;
  // Real queries average 2.2-2.8 words (Jansen et al. 2000; 2009); ours should be close.
  assert.ok(mean > 2.0 && mean < 4.0, `mean query length ${mean}`);
});

test('search cap is respected', () => {
  const now = Date.UTC(2026, 11, 5, 18);
  const p = generatePersona(data, { now, seed: 3, blocked });
  assert.equal(planSession(p, data, makeRng(1), { now, blocked, searchesLeft: 0 }), null);
  for (let s = 0; s < 50; s++) {
    const plan = planSession(p, data, makeRng(s), { now, blocked, searchesLeft: 1 });
    assert.equal(plan.queries.length, 1);
  }
});

test('search URLs come from the engine templates', () => {
  assert.equal(searchUrl(data.engines, 'google', 'road bike sizing'), 'https://www.google.com/search?q=road+bike+sizing');
  assert.ok(searchUrl(data.engines, 'nope', 'x').startsWith('https://www.google.com/'));
});

test('every query template in the data files passes the blocklist', () => {
  const topics = readJson('topics.json').topics;
  const arcs = readJson('arcs.json').arcs;
  const all = [...topics.flatMap((t) => t.queries), ...arcs.flatMap((a) => Object.values(a.stages).flatMap((s) => s.queries))];
  for (const q of all) assert.ok(!isBlocked(q, blocked), q);
});

test('guardrail URL patterns catch sign-out and ad links', () => {
  const g = data.guardrails;
  assert.ok(urlMatches('https://accounts.google.com/Logout?continue=x', g.neverFollowUrl.patterns));
  assert.ok(urlMatches('https://www.amazon.com/gp/cart/view.html', g.neverFollowUrl.patterns));
  assert.ok(urlMatches('https://www.googleadservices.com/pagead/aclk?sa=L', g.adClickUrl.patterns));
  assert.ok(!urlMatches('https://www.rei.com/learn/expert-advice/bike-fit.html', g.neverFollowUrl.patterns));
});

test('a reader fix also cleans interface labels out of the stored baseline', async () => {
  const { dropInterfaceLabels } = await import('../extension/runtime/engine.js');
  const cfg = { boilerplate: ['sort by', 'not seeing ads you expect?'], itemFollowedBy: ['fewer like this'] };
  assert.deepEqual(dropInterfaceLabels(['Cooking', 'Sort by', 'Fewer like this', 'Not seeing ads you expect?', 'Footwear'], cfg), ['Cooking', 'Footwear']);
});

test('day 0 can be retaken only until noise has run on a second day', async () => {
  const { canRetakeBaseline } = await import('../extension/runtime/engine.js');
  const { localDate } = await import('../extension/runtime/store.js');
  assert.equal(canRetakeBaseline({ daily: {} }), true);
  assert.equal(canRetakeBaseline({ daily: { [localDate()]: { sessions: 2 } } }), true);
  assert.equal(canRetakeBaseline({ daily: { '2026-01-01': { sessions: 1 }, [localDate()]: { sessions: 2 } } }), false);
});

test('storylines loop, go back and sometimes give up instead of running straight through', async () => {
  const { nextArcStage } = await import('../extension/engine/personas.js');
  const data = loadData();
  const rng = makeRng(21);
  let finished = 0;
  let abandoned = 0;
  let loops = 0;
  for (let n = 0; n < 2000; n++) {
    let stage = 'broad';
    let back = false;
    for (let step = 0; step < 50; step++) {
      const next = nextArcStage(stage, data.arcTransitions, rng);
      if (next === 'finish') { finished++; break; }
      if (next === 'abandon') { abandoned++; break; }
      if (next !== 'repeat') {
        if (['broad', 'narrow', 'decision'].indexOf(next) < ['broad', 'narrow', 'decision'].indexOf(stage)) back = true;
        stage = next;
      }
    }
    if (back) loops++;
  }
  assert.ok(abandoned > 600 && abandoned < 1400, `abandoned ${abandoned}`);
  assert.ok(finished > 400, `finished ${finished}`);
  assert.ok(loops > 400, `went back at least once in ${loops} of 2000`);
});

test('two installs running the same storyline word their searches differently (C5)', async () => {
  const data = loadData();
  const run = (seed) => {
    const rng = makeRng(seed);
    const p = generatePersona(data, { now: Date.UTC(2026, 11, 5), seed });
    const arc = data.arcs.find((a) => a.id === 'moving');
    p.arc = { arcId: arc.id, label: 'Moving to Denver', slots: { city2: 'Denver', city: 'Austin' }, stage: 'broad', startedAt: 0, stageEndsAt: Infinity };
    p.city = 'Austin';
    const out = new Set();
    for (let d = 0; d < 30; d++) {
      for (const st of ['broad', 'narrow', 'decision']) {
        p.arc.stage = st;
        const plan = planSession(p, data, rng, { now: Date.UTC(2026, 11, 5) + d * 864e5, hour: 20 });
        plan?.queries.forEach((q) => out.add(q));
      }
    }
    return out;
  };
  const a = run(101);
  const b = run(202);
  const shared = [...a].filter((q) => b.has(q)).length;
  const share = shared / Math.min(a.size, b.size);
  // Round 5 cut synthetic rewording (an AI judge spotted it), which raised
  // overlap; runtime suggestion picks add variety back. Round 7 typo retries
  // put back clean template searches (+~4 points). Tracked in the register.
  assert.ok(share < 0.45, `exact overlap ${(share * 100).toFixed(1)}%`);
});

test('noise ramps up over weeks, not overnight (P3)', async () => {
  const { rampFactor } = await import('../extension/runtime/engine.js');
  const ramp = { start: 0, days: 20 };
  assert.equal(rampFactor(ramp, 0), 0.25);
  assert.ok(Math.abs(rampFactor(ramp, 10 * 864e5) - 0.625) < 1e-9);
  assert.equal(rampFactor(ramp, 40 * 864e5), 1);
});

test('personas remember regular sites (origins, not search engines), most visited first', async () => {
  const { addRegulars, REGULARS } = await import('../extension/runtime/engine.js');
  const skips = ['google.', 'bing.com'];
  let list = addRegulars([], ['https://www.google.com/search?q=x', 'https://www.reddit.com/r/wine/1', 'https://winefolly.com/a'], skips, 1);
  list = addRegulars(list, ['https://www.reddit.com/r/wine/2', 'chrome://newtab/'], skips, 2);
  assert.deepEqual(list.map((r) => [r.url, r.n]), [['https://www.reddit.com/', 2], ['https://winefolly.com/', 1]]);
  const many = addRegulars([], Array.from({ length: 20 }, (_, i) => `https://s${i}.example/`), skips, 3);
  assert.equal(many.length, REGULARS.keep);
});

test('session length follows the user\'s own single-search share; a busy day only lengthens multi-search sessions (round 16)', () => {
  const share = (single) => {
    const rng = makeRng(5);
    let one = 0;
    for (let i = 0; i < 4000; i++) if (sampleQueryCount(rng, single) === 1) one++;
    return one / 4000;
  };
  assert.ok(Math.abs(share(null) - MODEL.queriesPerSession.one) < 0.03);
  assert.ok(Math.abs(share(0.4) - 0.4) < 0.03);
  const p = generatePersona(data, { now: Date.UTC(2026, 10, 1), seed: 31, blocked });
  let single = 0;
  let total = 0;
  for (let s = 0; s < 300; s++) {
    const plan = planSession(p, data, makeRng(s), { now: Date.UTC(2026, 10, 1, 15), blocked, searchesLeft: 20, burst: 3 });
    if (!plan) continue;
    total++;
    if (plan.queries.length === 1) single++;
  }
  assert.ok(total > 100 && single / total > 0.55, `single ${single}/${total} on busy days`);
});

test('personas search at the user\'s active late hours only when the user is active then (round 16)', () => {
  const p = generatePersona(data, { now: Date.UTC(2026, 10, 1), seed: 32, blocked });
  const night = new Array(24).fill(0.01);
  for (const h of [22, 23, 0]) night[h] = 0.15;
  const day = new Array(24).fill(0);
  for (const h of [9, 10, 11, 12, 13, 14, 15, 16, 17]) day[h] = 0.11;
  const lateShare = (hours) => {
    let late = 0;
    let all = 0;
    for (let d = 0; d < 200; d++) {
      const start = Date.UTC(2026, 10, 1) + d * DAY;
      for (const at of planDay(p, start, makeRng(d), { hours })) {
        const h = ((at - start) / 3600e3);
        all++;
        if (h >= p.rhythm.sleep && h < p.rhythm.wake + 24) late++;
      }
    }
    return late / all;
  };
  assert.equal(lateShare(null), 0, 'no hour profile: the persona keeps its own day');
  assert.equal(lateShare(day), 0, 'a daytime user: no late sessions');
  assert.ok(lateShare(night) > 0.05, 'a night owl user: some late sessions');
});

test('reader report: counts and a sample from the latest good read, for the status file', async () => {
  const { readerReport } = await import('../extension/runtime/engine.js');
  const m = {
    readerStatus: { google: { status: 'ok', note: '', at: 2 }, meta: { status: 'signed_out', note: 'Not signed in', at: 3 } },
    baseline: { google: { topics: ['Hiking', 'Banking', 'Laptops'] } },
    snapshots: [
      { readerId: 'google', ok: true, topics: ['Hiking', 'Banking', 'Laptops'] },
      { readerId: 'meta', ok: false, topics: [] },
      { readerId: 'google', ok: true, topics: ['Hiking', 'Banking', 'Laptops', 'Camping'] },
    ],
  };
  const r = readerReport(m);
  assert.equal(r.google.goodReads, 2);
  assert.equal(r.google.baselineTopics, 3);
  assert.equal(r.google.lastTopics, 4);
  assert.deepEqual(r.google.sample, ['Hiking', 'Banking', 'Laptops', 'Camping']);
  assert.equal(r.meta.status, 'signed_out');
  assert.equal(r.meta.lastTopics, null);
  assert.deepEqual(readerReport({}), {});
});

test('blocklist keeps illegal, adult, self-harm and street addresses, and nothing else believable (2026-12-06)', () => {
  for (const q of ['1423 maple ave', 'apartments near 300 main st', 'warez keygen', 'suicide hotline', 'buy fentanyl']) assert.ok(isBlocked(q, blocked), q);
  for (const q of ['10 best road bikes', '100 mile trail', 'route 66 diner', 'pregnancy pillow', 'church near me', 'personal injury lawyer', 'poker night snacks', 'deer rifle scope', 'dating apps 2026']) assert.ok(!isBlocked(q, blocked), q);
});

test('HOUR_FIT.source picks the search-hour profile only when asked and present (round 27 knob)', async () => {
  const { HOUR_FIT, styleHours } = await import('../extension/engine/planner.js');
  const { hourProfile, SEARCH_HOURS_MIN } = await import('../extension/engine/userStyle.js');
  const hours = Array(24).fill(1 / 24);
  const searchHours = Array.from({ length: 24 }, (_, h) => (h === 22 ? 1 : 0));
  assert.equal(HOUR_FIT.source, 'all', 'the app follows every visit until a round shows searches help');
  assert.equal(styleHours({ hours, searchHours }), hours);
  const was = HOUR_FIT.source;
  try {
    HOUR_FIT.source = 'searches';
    assert.equal(styleHours({ hours, searchHours }), searchHours);
    assert.equal(styleHours({ hours, searchHours: null }), hours, 'too few searches: all visits');
    assert.equal(styleHours(null), null);
  } finally {
    HOUR_FIT.source = was;
  }
  const t = (h) => Date.UTC(2026, 0, 1, h);
  assert.equal(hourProfile(Array(SEARCH_HOURS_MIN - 1).fill(t(22)), (x) => new Date(x).getUTCHours(), SEARCH_HOURS_MIN), null);
  assert.equal(hourProfile(Array(SEARCH_HOURS_MIN).fill(t(22)), (x) => new Date(x).getUTCHours(), SEARCH_HOURS_MIN)[22], 1);
});

test('TOPIC_MATCH.adaptive lowers the title count only for thin histories (round 28 knob)', async () => {
  const { TOPIC_MATCH, titleMin } = await import('../extension/engine/userStyle.js');
  assert.equal(TOPIC_MATCH.adaptive, false, 'the app keeps 3 titles until a round shows fewer helps');
  assert.equal(titleMin(10), 3);
  const was = TOPIC_MATCH.adaptive;
  try {
    TOPIC_MATCH.adaptive = true;
    assert.equal(titleMin(24), 1);
    assert.equal(titleMin(100), 2);
    assert.equal(titleMin(5000), 3);
  } finally {
    TOPIC_MATCH.adaptive = was;
  }
});

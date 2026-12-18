import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../extension/engine/rng.js';
import { generatePersona } from '../extension/engine/personas.js';
import { planSession, pickFragment, FRAGMENTS, PACE, searchGapsFor } from '../extension/engine/planner.js';
import { blockedTermList } from '../extension/engine/text.js';
import { queryFromUrl, measureStyle, targetStyle, writerStyle, headWord, POPULATION_STYLE, singleShare, fragmentShare, hostLabels, searchGaps, activeWeeks } from '../extension/engine/userStyle.js';
import { loadData } from './helpers.mjs';

const data = loadData();
const blocked = blockedTermList(data.guardrails);

test('search text is read only from results-page URLs', () => {
  assert.equal(queryFromUrl('https://www.google.com/search?q=hiking+boots&oq=x'), 'hiking boots');
  assert.equal(queryFromUrl('https://www.bing.com/search?q=rent%20denver'), 'rent denver');
  assert.equal(queryFromUrl('https://duckduckgo.com/?q=weather'), 'weather');
  assert.equal(queryFromUrl('https://www.google.com/maps?q=cafe'), null);
  assert.equal(queryFromUrl('https://example.com/search?q=x'), null);
  assert.equal(queryFromUrl('not a url'), null);
});

test('style keeps only six averages, repeats count once', () => {
  const s = measureStyle(['Weather', 'weather', 'how to fix a bike', 'cheap flights denver', 'weather']);
  assert.deepEqual(Object.keys(s).sort(), ['capFirst', 'lower', 'meanWords', 'n', 'oneWord', 'question', 'repeat']);
  assert.equal(s.repeat, 1 - 3 / 5); // "weather" three times
  assert.equal(s.n, 4);
  assert.equal(s.oneWord, 0.5);
  assert.equal(s.lower, 0.75);
  assert.equal(s.question, 0.25);
  assert.equal(s.capFirst, 0.25); // "Weather": a phone keyboard's capital
  assert.equal(measureStyle(['NASA launch', 'iPhone 16', 'Weather Today']).capFirst, 0); // other capitals don't count
});

test('few searches lean on the population, many on the user', () => {
  assert.deepEqual(targetStyle(null), { ...POPULATION_STYLE, basedOn: 0 });
  const few = targetStyle({ n: 6, oneWord: 1, lower: 1, question: 1 });
  const many = targetStyle({ n: 6000, oneWord: 1, lower: 1, question: 1 });
  assert.ok(few.oneWord < 0.45 && many.oneWord > 0.98);
});

test('the writer gets the user\'s own numbers, not the blend (round 35)', () => {
  const own = { n: 29, oneWord: 0.76, lower: 0.93, question: 0, capFirst: 0.034, meanWords: 1.41 };
  assert.deepEqual(writerStyle(own), { oneWord: 0.76, lower: 0.93, question: 0, capFirst: 0.034, meanWords: 1.41, questionTarget: targetStyle(own).question });
  assert.ok(Math.abs(writerStyle(own).questionTarget - (60 / 89) * POPULATION_STYLE.question) < 1e-9); // ASK: blended, not the own 0
  const none = writerStyle(null); // nothing measured: population defaults, no meanWords
  assert.equal(none.capFirst, POPULATION_STYLE.capFirst);
  assert.equal(none.oneWord, POPULATION_STYLE.oneWord);
  assert.ok(!('meanWords' in none));
  assert.equal(none.questionTarget, POPULATION_STYLE.question);
  assert.equal(writerStyle({ n: 10, oneWord: 1, lower: 1, question: 0, meanWords: 1 }).capFirst, POPULATION_STYLE.capFirst); // not measured yet
});

test('one-word form keeps the head noun, never a place or number (round 5)', () => {
  assert.equal(headWord('best hiking boots near me'), 'boots');
  assert.equal(headWord('cheap price review'), null);
  assert.equal(headWord('apartments Philadelphia', ['Philadelphia']), 'apartments');
  assert.equal(headWord('4 person'), 'person');
});

function shares(userStyle) {
  const qs = [];
  for (let seed = 1; seed <= 40; seed++) {
    const p = generatePersona(data, { now: Date.UTC(2026, 11, 5), seed });
    const rng = makeRng(seed);
    for (let d = 0; d < 40; d++) {
      const plan = planSession(p, data, rng, { now: Date.UTC(2026, 11, 5) + d * 864e5, hour: 20, blocked, userStyle });
      if (plan) qs.push(...plan.queries);
    }
  }
  return measureStyle(qs);
}

test('persona searches follow the population, then the user (red team round 3)', () => {
  const pop = shares(null);
  // Unique one-word searches: personas repeat their few topic nouns, as people
  // repeat navigational searches, so the de-duplicated share sits lower.
  // Round 5 limits the one word to the topic's real nouns, so variety is low (open item).
  assert.ok(pop.oneWord > 0.02 && pop.oneWord < 0.4, `one-word ${pop.oneWord}`);
  assert.ok(pop.lower > 0.75, `lowercase ${pop.lower}`);
  const terse = shares({ n: 5000, oneWord: 0.6, lower: 0.98, question: 0.3 });
  const wordy = shares({ n: 5000, oneWord: 0.02, lower: 0.5, question: 0.3 });
  assert.ok(terse.oneWord > wordy.oneWord && terse.lower > wordy.lower);
});

test('single-search session share: a 30-minute gap starts a new session; blended toward the population (round 16)', () => {
  const H = 3600e3;
  assert.equal(singleShare([1, 2, 3]), null, 'too few searches');
  // 16 lone searches a day apart, then two sessions of 2 searches (5 minutes apart)
  const times = [];
  for (let i = 1; i <= 16; i++) times.push(i * 24 * H);
  times.push(20 * 24 * H, 20 * 24 * H + 5 * 60e3, 22 * 24 * H, 22 * 24 * H + 5 * 60e3);
  assert.equal(singleShare(times), 16 / 18);
  const t = targetStyle({ n: 60, oneWord: 0.5, lower: 0.9, question: 0, single: 0.9 });
  assert.ok(t.single > POPULATION_STYLE.single && t.single < 0.9);
  assert.equal(targetStyle(null).single, POPULATION_STYLE.single);
});

test('half-typed site names are measured against the sites the user opened (round 31)', () => {
  assert.deepEqual(hostLabels('https://www.linkedin.com/feed'), ['linkedin']);
  assert.deepEqual(hostLabels('https://mail.google.com/x'), ['mail', 'google']);
  assert.deepEqual(hostLabels('nope'), []);
  const hosts = ['youtube', 'linkedin', 'weather'];
  assert.equal(fragmentShare(['yo', 'link', 'weather', 'hiking boots'], hosts), 0.5);
  assert.equal(fragmentShare(['youtube', 'abc'], hosts), 0); // whole names and non-prefixes do not count
  assert.equal(fragmentShare([], hosts), null);
});

test('fragments follow the user share, and none when switched off (round 31)', () => {
  assert.equal(FRAGMENTS.on, true);
  FRAGMENTS.on = false;
  assert.equal(pickFragment(makeRng(5), 0.5, ['vanguard'], 3), null);
  FRAGMENTS.on = true;
  try {
    assert.equal(pickFragment(makeRng(1), 0, ['vanguard'], 3), null);
    assert.equal(pickFragment(makeRng(1), 0.5, ['tv'], 3), null); // too short to cut
    let n = 0;
    for (let s = 0; s < 400; s++) {
      const f = pickFragment(makeRng(s), 0.1, ['Vanguard', 'Robinhood'], 2);
      if (f) {
        n++;
        assert.ok(/^[a-z]{1,4}$/.test(f) && ('vanguard'.startsWith(f) || 'robinhood'.startsWith(f)), f);
      }
    }
    // share 0.1 over 2-search sessions: about 0.1 * 2 / 0.9 = 22% of sessions open with one.
    assert.ok(n > 60 && n < 120, String(n));
  } finally {
    FRAGMENTS.on = true;
  }
});

test('without the user own share of fragments a planned session is unchanged (round 31)', () => {
  const now = Date.parse('2026-03-01T12:00:00Z');
  const p = generatePersona(data, { now, seed: 9, blocked });
  const a = planSession(p, data, makeRng(3), { now, blocked, userStyle: POPULATION_STYLE });
  const b = planSession(p, data, makeRng(3), { now, blocked, userStyle: POPULATION_STYLE, fragmentFrom: () => ['vanguard'] });
  assert.deepEqual(a, b);
  assert.equal(a.fragment, undefined);
  let opened = 0;
  for (let s = 0; s < 60; s++) {
    const c = planSession(p, data, makeRng(s), { now, blocked, userStyle: { ...POPULATION_STYLE, fragment: 0.3 }, fragmentFrom: () => ['vanguard'] });
    if (c?.fragment) {
      opened++;
      assert.equal(c.queries[0], c.fragment);
      assert.ok(!c.clean.includes(c.fragment));
    }
  }
  assert.ok(opened > 0);
});

test('time between searches in a sitting is measured, and followed only when switched on (round 32)', () => {
  const MIN = 60000;
  const t0 = Date.parse('2026-01-01T12:00:00Z');
  assert.equal(searchGaps([t0, t0 + MIN, t0 + 2 * MIN]), null); // too few gaps
  const times = [0, 1, 3, 6, 10, 60, 62, 65, 200, 202].map((m) => t0 + m * MIN);
  const g = searchGaps(times);
  assert.equal(g.n, 7); // the 50- and 135-minute breaks are new sittings
  assert.equal(g.med, 2); // gaps 1, 2, 2, 2, 3, 3, 4
  assert.ok(g.sd > 0);
  assert.equal(PACE.on, false);
  assert.equal(searchGapsFor(makeRng(1), g, 3), null);
  PACE.on = true;
  try {
    assert.equal(searchGapsFor(makeRng(1), null, 3), null);
    assert.equal(searchGapsFor(makeRng(1), g, 1), null);
    const all = [];
    for (let s = 0; s < 300; s++) all.push(...searchGapsFor(makeRng(s), g, 3));
    assert.equal(all.length, 600);
    assert.ok(all.every((x) => x >= PACE.minS && x <= PACE.maxS));
    all.sort((a, b) => a - b);
    const med = all[300] / 60;
    assert.ok(med > 1.4 && med < 2.8, String(med)); // around the user median of 2
  } finally {
    PACE.on = false;
  }
});

test('active weeks: share of whole weeks with a search and their run length (round 37)', () => {
  const W = 7 * 864e5;
  const end = Date.UTC(2026, 11, 5);
  // 8 weeks: active, active, quiet, active, quiet, quiet, active, active (newest first)
  const times = [0, 1, 3, 6, 7].flatMap((w) => [end - w * W - 1000, end - w * W - 2000]);
  const a = activeWeeks(times, 56);
  assert.equal(a.weeks, 8);
  assert.equal(a.share, 5 / 8);
  assert.equal(a.run, 5 / 3);
  assert.equal(activeWeeks(times.slice(0, 9), 56), null); // too few searches
  assert.equal(activeWeeks(times, 21), null); // too short
});

test('fragments from everyday sites (round 41 knob, rejected): steady per persona, cut from those sites whatever the topic', async () => {
  const { everydayFor } = await import('../extension/engine/personas.js');
  assert.equal(FRAGMENTS.from, 'topic', 'topic names in the app (everyday rejected in round 41)');
  assert.ok(data.everyday.length >= 20 && data.everyday.every((s) => s.name.replace(/[^a-z0-9]/g, '').length >= 4 && s.searchesM > 0));
  const now = Date.parse('2026-03-01T12:00:00Z');
  const p = generatePersona(data, { now, seed: 9, blocked });
  const sites = everydayFor(p, data);
  assert.equal(sites.length, 3);
  assert.equal(new Set(sites).size, 3);
  assert.deepEqual(everydayFor(structuredClone(p), data), sites, 'steady per persona');
  const style = { ...POPULATION_STYLE, fragment: 0.3 };
  const plans = (from) => {
    FRAGMENTS.from = from;
    try {
      return Array.from({ length: 300 }, (_, s) => planSession(structuredClone(p), data, makeRng(s), { now, blocked, userStyle: style, fragmentFrom: () => ['vanguard'] })).filter(Boolean);
    } finally {
      FRAGMENTS.from = 'topic';
    }
  };
  const topic = plans('topic').filter((x) => x.fragment);
  const every = plans('everyday').filter((x) => x.fragment);
  assert.ok(topic.length > 20 && every.length > 20);
  assert.ok(topic.every((x) => 'vanguard'.startsWith(x.fragment)));
  const cut = sites.map((s) => s.replace(/[^a-z0-9]/g, ''));
  assert.ok(every.every((x) => cut.some((s) => s.startsWith(x.fragment))), every.map((x) => x.fragment).join(','));
  assert.ok(every.every((x) => !(x.fragment.length > 1 && 'vanguard'.startsWith(x.fragment)) || cut.some((s) => s.startsWith(x.fragment))));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../extension/engine/rng.js';
import { generatePersona } from '../extension/engine/personas.js';
import { planSession } from '../extension/engine/planner.js';
import { blockedTermList } from '../extension/engine/text.js';
import { queryFromUrl, measureStyle, targetStyle, headWord, POPULATION_STYLE } from '../extension/engine/userStyle.js';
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

test('style keeps only five averages, repeats count once', () => {
  const s = measureStyle(['Weather', 'weather', 'how to fix a bike', 'cheap flights denver', 'weather']);
  assert.deepEqual(Object.keys(s).sort(), ['lower', 'meanWords', 'n', 'oneWord', 'question', 'repeat']);
  assert.equal(s.repeat, 1 - 3 / 5); // "weather" three times
  assert.equal(s.n, 4);
  assert.equal(s.oneWord, 0.5);
  assert.equal(s.lower, 0.75);
  assert.equal(s.question, 0.25);
});

test('few searches lean on the population, many on the user', () => {
  assert.deepEqual(targetStyle(null), { ...POPULATION_STYLE, basedOn: 0 });
  const few = targetStyle({ n: 6, oneWord: 1, lower: 1, question: 1 });
  const many = targetStyle({ n: 6000, oneWord: 1, lower: 1, question: 1 });
  assert.ok(few.oneWord < 0.45 && many.oneWord > 0.98);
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

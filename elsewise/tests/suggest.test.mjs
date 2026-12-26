import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRng } from '../extension/engine/rng.js';
import { SUGGEST, suggestPrefix, pickSuggestion } from '../extension/engine/suggest.js';

test('prefix is a real start of the query, about half of it (Mitra et al. 2014)', () => {
  const rng = makeRng(3);
  const q = 'apartments for rent in denver';
  let share = 0, wordEnd = 0;
  const N = 3000;
  for (let i = 0; i < N; i++) {
    const p = suggestPrefix(rng, q);
    assert.ok(p && q.startsWith(p) && p.length < q.length && p.length >= 3);
    share += p.length / q.length;
    if (q[p.length] === ' ' || q[p.length - 1] === ' ') wordEnd++;
  }
  assert.ok(share / N > 0.4 && share / N < 0.8, `mean share ${share / N}`);
  assert.ok(wordEnd / N > 0.4 && wordEnd / N < 0.7, `at a word boundary ${wordEnd / N}`);
  assert.equal(suggestPrefix(rng, 'tv'), null);
});

test('only suggestions that continue the typed text, never blocked ones, top ranks favoured', () => {
  const opts = [{ text: 'hiking boots women' }, { text: 'hiking boots men' }, { text: 'weather today' }, { text: 'hiking boots casino' }];
  const rng = makeRng(9);
  const counts = {};
  for (let i = 0; i < 4000; i++) {
    const p = pickSuggestion(rng, opts, 'hiking bo', (t) => t.includes('casino'));
    counts[p.text] = (counts[p.text] || 0) + 1;
  }
  assert.ok(!counts['weather today'] && !counts['hiking boots casino']);
  const ratio = counts['hiking boots men'] / counts['hiking boots women'];
  assert.ok(Math.abs(ratio - SUGGEST.rankWeights[1]) < 0.06, `second/first ${ratio}`);
  assert.equal(pickSuggestion(rng, [{ text: 'hiking bo' }], 'hiking bo'), null); // nothing added
  assert.equal(pickSuggestion(rng, [], 'x'), null);
});

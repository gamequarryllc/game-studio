// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractNames, rememberNames, namedQuery, rememberSearches, LEARN, borrowFromPage, caseLike } from '../extension/engine/learn.js';
import { makeRng } from '../extension/engine/rng.js';

const PAGE = {
  host: 'www.example-runs.com',
  headings: ['The Best Running Shoes for Beginners', 'Brooks Ghost 16', 'Our Verdict'],
  text: 'We tested the Brooks Ghost 16 over 200 miles. The Brooks Ghost 16 has a soft ride, and the Hoka Clifton 9 is lighter. Editors liked the Hoka Clifton 9 for long runs. Sign Up for our Newsletter. Privacy Policy. Example Runs is reader supported. Read More.',
};

test('names are capitalised phrases that repeat mid-sentence, not site furniture', () => {
  const names = extractNames(PAGE);
  assert.deepEqual(names.slice(0, 2).sort(), ['Brooks Ghost 16', 'Hoka Clifton 9']);
  for (const junk of ['Privacy Policy', 'Read More', 'Example Runs', 'Our Verdict', 'The Best Running Shoes']) assert.ok(!names.includes(junk), junk);
});

test('a capital at the start of a sentence is not a name', () => {
  assert.deepEqual(extractNames({ text: 'Running is fun. Running helps. Running daily works. Shoes matter.' }), []);
});

test('blocked words never become names', () => {
  assert.ok(!extractNames(PAGE, ['brooks']).includes('Brooks Ghost 16'));
});

test('memory per interest is capped and forgets old names', () => {
  const now = Date.UTC(2026, 0, 1);
  let m = rememberNames({}, 'topic:running', ['A1 Shoe'], now - (LEARN.forgetDays + 1) * 864e5);
  m = rememberNames(m, 'topic:running', Array.from({ length: 20 }, (_, i) => `Shoe ${i}`), now);
  assert.equal(m['topic:running'].length, LEARN.perKey);
  assert.ok(!m['topic:running'].some((x) => x.term === 'A1 Shoe'));
});

test('only products are compared or priced; other names stand alone', () => {
  const rng = makeRng(1);
  const terms = [{ term: 'Central Park', n: 3 }, { term: 'Ghost 16', n: 1 }, { term: 'Clifton 9', n: 1 }];
  for (let i = 0; i < 300; i++) {
    const q = namedQuery(rng, terms);
    if (q.startsWith('Central Park')) assert.ok(q === 'Central Park' || q === 'Central Park reddit', q);
    assert.ok(!/Central Park (vs|price|review)|vs Central Park/.test(q), q);
  }
});

test('recent searches are kept 90 days and capped', () => {
  const now = Date.UTC(2026, 0, 1);
  let r = rememberSearches({ old: now - 91 * 864e5 }, ['a', 'b'], now);
  assert.deepEqual(Object.keys(r).sort(), ['a', 'b']);
  r = rememberSearches(r, Array.from({ length: 700 }, (_, i) => `q${i}`), now + 1);
  assert.equal(Object.keys(r).length, 600);
});

test('a written session switches to a name just read on a page at the borrow share, never one already searched', () => {
  const read = ['Trek Domane AL 2', 'Shimano 105', 'Strava'];
  const searched = new Set(['strava']);
  let hits = 0;
  for (let s = 0; s < 2000; s++) {
    const name = borrowFromPage(makeRng(s), read, searched);
    if (name) {
      hits++;
      assert.notEqual(name, 'Strava');
    }
  }
  assert.ok(Math.abs(hits / 2000 - LEARN.borrow) < 0.04, `share ${hits / 2000}`);
  assert.equal(borrowFromPage(makeRng(1), [], searched), null);
  assert.equal(caseLike('Squier Classic Vibe', 'fender player'), 'squier classic vibe');
  assert.equal(caseLike('Squier Classic Vibe', 'Fender player'), 'Squier classic vibe');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labelTopics, realInterestShare, profileDrift, jensenShannon, adRelevance } from '../extension/measure/metrics.js';
import { readJson } from './helpers.mjs';

const categories = readJson('categories.json').categories;

test('labels: baseline is real, persona match is noise, the rest probably real', () => {
  const labeled = labelTopics(
    ['Cycling', 'Moving & Relocation', 'Cars', 'Jazz'],
    ['Cycling'],
    ['moving', 'cars', 'real estate'],
  );
  assert.deepEqual(labeled.map((x) => x.label), ['real', 'noise', 'noise', 'probably-real']);
});

test('user corrections win', () => {
  const labeled = labelTopics(['Jazz'], [], [], { jazz: 'noise' });
  assert.equal(labeled[0].label, 'noise');
});

test('M1 real-interest share', () => {
  assert.equal(realInterestShare([{ label: 'real' }, { label: 'noise' }, { label: 'probably-real' }, { label: 'noise' }]), 0.5);
  assert.equal(realInterestShare([]), null);
});

test('M2 profile drift is a Jaccard distance', () => {
  assert.equal(profileDrift(['a', 'b'], ['a', 'b']), 0);
  assert.equal(profileDrift(['a', 'b'], ['c', 'd']), 1);
  assert.ok(Math.abs(profileDrift(['a', 'b', 'c'], ['a', 'd']) - 0.75) < 1e-9);
});

test('Jensen-Shannon divergence bounds', () => {
  assert.equal(jensenShannon({ a: 1 }, { a: 5 }), 0);
  assert.ok(Math.abs(jensenShannon({ a: 1 }, { b: 1 }) - 1) < 1e-9);
});

test('M3 ad relevance splits real and persona categories', () => {
  const r = adRelevance(
    [{ text: 'Spring bike sale', domain: 'bikeshop.com' }, { text: 'Low rates on auto loans', domain: 'cars.com' }, { text: '???', domain: 'x.io' }],
    ['Cycling'],
    ['cars', 'auto financing'],
    categories,
  );
  assert.equal(r.classified, 2);
  assert.equal(r.realShare, 0.5);
  assert.equal(r.personaShare, 0.5);
});

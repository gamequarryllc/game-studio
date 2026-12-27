import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, CLICKS, clickWeights, retypedTypo, sampleSerpClicks } from '../extension/engine/behavior.js';
import { clickShares, onSearchHost, CLICK_WINDOW_MS } from '../extension/engine/userStyle.js';
import { makeRng } from '../extension/engine/rng.js';

const here = dirname(fileURLToPath(import.meta.url));
const MIN = 60000;

function withOwn(fn) {
  const keep = CLICKS.own;
  try { CLICKS.own = true; return fn(); } finally { CLICKS.own = keep; }
}

test('CLICKS (research, off): off, results opened keep the old weights', () => {
  assert.equal(CLICKS.own, false);
  assert.equal(clickWeights({ clicks: { n: 500, shares: [1, 0, 0, 0] } }), MODEL.serpClicks);
});

test('CLICKS.own: the population until the history says otherwise, then mostly the user', () => withOwn(() => {
  const prior = clickWeights(null).map(([, w]) => w);
  CLICKS.prior.forEach(([, w], i) => assert.ok(Math.abs(prior[i] - w) < 1e-12));
  assert.ok(Math.abs(prior.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  // Two or more results after about 7% of searches, against 28% before.
  assert.ok(prior[2] + prior[3] < 0.08 && MODEL.serpClicks[2][1] + MODEL.serpClicks[3][1] > 0.25);
  const w = clickWeights({ clicks: { n: 80, shares: [0.3, 0.7, 0, 0] } }).map(([, x]) => x);
  // 80 own searches against the population's 20: four fifths the user's.
  assert.ok(Math.abs(w[0] - (20 * 0.585 + 80 * 0.3) / 100) < 1e-9);
  assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  const rng = makeRng(4);
  const draws = Array.from({ length: 4000 }, () => sampleSerpClicks(rng, clickWeights({ clicks: { n: 80, shares: [0.3, 0.7, 0, 0] } })));
  assert.ok(draws.filter((k) => k >= 2).length / draws.length < 0.03);
}));

test('own clicks: other sites before the next search, by site, retyped typos left out', () => {
  const t0 = Date.UTC(2026, 9, 1, 15);
  const searches = [];
  const pages = [];
  for (let i = 0; i < 30; i++) {
    const t = t0 + i * 3600e3;
    searches.push({ q: `thing number ${i}`, t });
    if (i % 3 === 1) pages.push({ t: t + 5000, host: 'a.example' }, { t: t + 90000, host: 'a.example' }); // one site, two pages: one result
    if (i % 3 === 2) pages.push({ t: t + 5000, host: 'a.example' }, { t: t + 4 * MIN, host: 'b.example' }); // two results
  }
  // A page long after the window opens nothing.
  pages.push({ t: t0 + CLICK_WINDOW_MS + 60000, host: 'late.example' });
  const s = clickShares(searches, pages);
  assert.equal(s.n, 30);
  assert.deepEqual(s.shares.map((x) => +x.toFixed(3)), [0.333, 0.333, 0.333, 0]);
  // A typo retyped a few seconds later is not counted (personas' open nothing already).
  const typo = [...searches, { q: 'thing nubmer 5', t: t0 + 5 * 3600e3 - 8000 }];
  assert.equal(clickShares(typo, pages).n, 30);
  // The window ends at the next search.
  const close = [{ q: 'x one', t: t0 }, { q: 'y two', t: t0 + 2000 }, ...searches.slice(1).map((x) => ({ ...x }))];
  const c = clickShares(close, [{ t: t0 + 5000, host: 'a.example' }]);
  assert.equal(c.shares[0] * c.n, c.n - 1, 'the page after the second search belongs to it');
  assert.equal(clickShares(searches.slice(0, 19), pages), null, 'fewer than 20 searches: unknown');
  assert.equal(onSearchHost('https://www.google.com/'), true);
  assert.equal(onSearchHost('https://www.example.com/a'), false);
});

test('CLICKS.own: a typo the persona retypes right away opens nothing', () => {
  const clean = ['cast iron skillet', 'seasoning cast iron'];
  assert.equal(retypedTypo('cast iorn skillet', 'cast iron skillet', clean), false, 'off');
  withOwn(() => {
    assert.equal(retypedTypo('cast iorn skillet', 'cast iron skillet', clean), true);
    assert.equal(retypedTypo('cast iorn skillet', 'seasoning cast iron', clean), false, 'the next search is another search');
    assert.equal(retypedTypo('cast iron skillet', 'seasoning cast iron', clean), false, 'spelled right');
    assert.equal(retypedTypo('cast', 'cast iron skillet', clean, 'cast'), false, 'a half-typed start');
    assert.equal(retypedTypo('cast iorn skillet', null, clean), false, 'last search');
  });
});

test('--clicks own: a simulated year opens results as people do; off, nothing moves', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clicks-'));
  const run = (extra, name) => {
    const out = join(dir, name);
    execFileSync('node', [join(here, '../analysis/harness/simulate.mjs'), '--installs', '1', '--seed', '3', '--days', '120', '--persona-count', '2-2', ...extra, '--out', out], { env: { ...process.env, TZ: 'America/New_York' } });
    return readFileSync(out, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => !r.replaced && r.source === 'persona');
  };
  const share = (rows, f) => rows.filter((r) => f((r.clicks || []).length)).length / rows.length;
  const off = run([], 'off.jsonl');
  const own = run(['--clicks', 'own'], 'own.jsonl');
  assert.ok(share(off, (k) => k >= 2) > 0.2, `off: ${share(off, (k) => k >= 2)}`);
  assert.ok(share(own, (k) => k >= 2) < 0.12, `own: ${share(own, (k) => k >= 2)}`);
  assert.ok(share(own, (k) => k === 0) > 0.45, `own none: ${share(own, (k) => k === 0)}`);
});

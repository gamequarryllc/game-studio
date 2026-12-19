import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forgetLog, forgetRecent, forgetCaptchas, dayOf, DETAIL_DAYS } from '../extension/runtime/forget.js';

const DAY = 86400000;
const now = Date.UTC(2026, 11, 19, 15, 0, 0);
const old = now - (DETAIL_DAYS + 1) * DAY;
const fresh = now - 2 * DAY;

test('activity log: a week of detail, then only lines that say nothing about one search', () => {
  const list = [
    { at: old, type: 'search', personaId: 'p1', sessionId: 's1', query: 'trail shoes', text: 'Mira typed "trail shoes"', url: 'https://www.google.com/search?q=trail+shoes' },
    { at: old + 1000, type: 'page', personaId: 'p1', sessionId: 's1', title: 'Shoes', text: 'Mira read "Shoes"', url: 'https://example.com/shoes' },
    { at: old + 2000, type: 'session', personaId: 'p1', sessionId: 's1', label: 'running', text: 'Mira woke up: running' },
    { at: old + 3000, type: 'safety', personaId: 'p1', text: 'Landed on a blocked address; stopped the session', url: 'https://ads.example/click' },
    { at: old + 4000, type: 'persona', personaId: 'p1', text: 'Mira retired after 200 days' },
    { at: fresh, type: 'search', personaId: 'p2', sessionId: 's2', query: 'bread flour', text: 'Ana searched "bread flour"', url: 'https://www.google.com/search?q=bread+flour' },
  ];
  const out = forgetLog(list, now);
  assert.deepEqual(out.map((e) => e.type), ['safety', 'persona', 'search']);
  const [safety, persona, kept] = out;
  assert.equal(safety.url, undefined, 'the address goes');
  assert.equal(safety.day, true);
  assert.equal(safety.at, dayOf(old + 3000), 'the day stays, not the moment');
  assert.equal(new Date(safety.at).getHours(), 12);
  assert.equal(persona.text, 'Mira retired after 200 days');
  assert.equal(kept, list[5], 'last week untouched');
  assert.ok(!JSON.stringify(out.slice(0, 2)).includes('trail'), 'no search words in old lines');
});

test('activity log: nothing old enough returns the same list, so nothing is rewritten', () => {
  const list = [{ at: fresh, type: 'search', query: 'x' }];
  assert.equal(forgetLog(list, now), list);
  const once = forgetLog([{ at: old, type: 'measure', text: 'Google: read 30 topics' }], now);
  assert.equal(forgetLog(once, now + 30 * DAY), once, 'reduced lines are not reduced again');
});

test('page pictures and ads seen: a week, then gone', () => {
  const thumbs = [{ at: old, img: 'data:', url: 'https://example.com/a' }, { at: fresh, img: 'data:', url: 'https://example.com/b' }];
  assert.deepEqual(forgetRecent(thumbs, now).map((t) => t.url), ['https://example.com/b']);
  const ads = [{ at: fresh, text: 'Ad', domain: 'shop.example', personaId: 'p1' }];
  assert.equal(forgetRecent(ads, now), ads);
  assert.equal(forgetRecent(undefined, now), undefined);
});

test('bot checks: the count stays, the page address and time go', () => {
  const list = [{ at: old, engine: 'google', url: 'https://www.google.com/sorry/index?continue=q%3Dtrail' }, { at: fresh, engine: 'google', url: 'https://www.google.com/sorry/index' }];
  const out = forgetCaptchas(list, now);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { at: dayOf(old), engine: 'google', day: true });
  assert.equal(out[1], list[1]);
});

test('forgetOld rewrites stored lists at most once an hour', async () => {
  const store = {
    log: [{ at: old, type: 'search', query: 'trail shoes' }, { at: fresh, type: 'search', query: 'bread flour' }],
    thumbs: [{ at: old, img: 'data:' }],
    measurement: { adSamples: [{ at: old, text: 'Ad' }, { at: fresh, text: 'Ad 2' }], captchas: [{ at: old, engine: 'google', url: 'https://www.google.com/sorry' }] },
  };
  let writes = 0;
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  globalThis.chrome = {
    storage: {
      local: {
        async get(keys) {
          const ks = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(ks.filter((k) => k in store).map((k) => [k, clone(store[k])]));
        },
        async set(obj) {
          writes++;
          Object.assign(store, clone(obj));
        },
      },
    },
  };
  const { forgetOld } = await import('../extension/runtime/store.js');
  assert.equal(await forgetOld(now), true);
  assert.deepEqual(store.log.map((e) => e.query), ['bread flour']);
  assert.equal(store.thumbs.length, 0);
  assert.deepEqual(store.measurement.adSamples.map((a) => a.text), ['Ad 2']);
  assert.equal(store.measurement.captchas[0].url, undefined);
  const before = writes;
  assert.equal(await forgetOld(now + 10 * 60000), false, 'not again within the hour');
  assert.equal(writes, before);
  assert.equal(await forgetOld(now + 2 * 3600000), true);
  assert.equal(writes, before + 1, 'only the hour mark is written when nothing is old enough');
  delete globalThis.chrome;
});

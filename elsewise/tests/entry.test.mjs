// Where fake searches start (engine/entry.js) and the noise window's size
// (runtime/noiseWindow.js). Threat map 2026-12-15: a noise window that
// always started on the engine's home page, or loaded a bare results
// address, at one fixed size, starts every fake search a way the owner
// rarely does.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADDRESS_BAR, chooseEntry, defaultMatches, engineForUrl, entryShare } from '../extension/engine/entry.js';
import { makeRng } from '../extension/engine/rng.js';
import { loadData } from './helpers.mjs';

const mem = { state: { noise: { windowId: 1, tabId: 7 }, safety: { blockedNavigations: 0 } } };
const searched = [];
const created = [];
let windows = [];
globalThis.chrome = {
  storage: {
    local: {
      get: async (k) => (typeof k === 'string' ? { [k]: mem[k] } : { ...mem }),
      set: async (o) => Object.assign(mem, o),
    },
    onChanged: { addListener() {} },
  },
  runtime: { getURL: (x) => `chrome-extension://x/${x}` },
  search: { query: async (o) => searched.push(o) },
  windows: {
    getAll: async () => windows,
    create: async (o) => (created.push(o), { id: 9, width: o.width, height: o.height, tabs: [{ id: 99 }] }),
    update: async () => ({}),
  },
  tabs: { update: async () => ({}), get: async (id) => ({ id, windowId: id === 7 ? 1 : 2 }), query: async () => [] },
};
const nw = await import('../extension/runtime/noiseWindow.js');

test('entry: refine on the results page, else address bar when it fits', () => {
  const rng = makeRng('entry');
  assert.equal(chooseEntry(rng, { typed: true, refine: true, barOk: true }), 'refine');
  assert.equal(chooseEntry(rng, { typed: true, refine: false, barOk: false }), 'home');
  assert.equal(chooseEntry(rng, { typed: false, refine: false, barOk: false }), 'url');
  // No real input (Firefox, or real input off): never a bare results address
  // when the browser can search the address-bar way.
  for (let i = 0; i < 50; i++) assert.equal(chooseEntry(rng, { typed: false, refine: true, barOk: true }), 'bar');
});

test('entry: default share without the owner mix, the owner mix when known', () => {
  const share = (own) => {
    const rng = makeRng(`share-${own}`);
    let bar = 0;
    for (let i = 0; i < 4000; i++) if (chooseEntry(rng, { typed: true, refine: false, barOk: true, ownShare: own }) === 'bar') bar++;
    return bar / 4000;
  };
  assert.ok(Math.abs(share(null) - ADDRESS_BAR.share) < 0.03);
  assert.ok(Math.abs(share(0.6) - 0.6) < 0.03);
});

test('entry: only the default engine goes through the address bar', () => {
  const now = Date.UTC(2026, 11, 15);
  assert.equal(defaultMatches(null, 'google', now), true); // unknown: try once and learn
  assert.equal(defaultMatches({ engine: 'google', at: now }, 'google', now), true);
  assert.equal(defaultMatches({ engine: 'other', at: now - 864e5 }, 'google', now), false);
  assert.equal(defaultMatches({ engine: 'other', at: now - 8 * 864e5 }, 'google', now), true); // re-check weekly
});

test('entry: results addresses map to engines', () => {
  const { engines } = loadData();
  assert.equal(engineForUrl(engines, 'https://www.google.com/search?q=a&sourceid=chrome&ie=UTF-8'), 'google');
  assert.equal(engineForUrl(engines, 'https://www.bing.com/search?q=a'), 'bing');
  assert.equal(engineForUrl(engines, 'https://search.brave.com/search?q=a'), null);
  assert.equal(engineForUrl(engines, 'not a url'), null);
});

test('entry: the owner mix is read from search addresses, refinements left out', () => {
  const typed = 'https://www.google.com/search?q=a&oq=a&gs_lcrp=EgZjaHJvbWU&sourceid=chrome&ie=UTF-8';
  const bar = 'https://www.google.com/search?q=a&sourceid=chrome&ie=UTF-8'; // right-click, pasted, chrome.search.query
  const home = 'https://www.google.com/search?q=b&source=hp&ei=x&oq=b&gs_lp=y';
  const refine = 'https://www.google.com/search?q=c&sca_esv=1&ei=y';
  const plain = { prior: 0.1, weight: 0 }; // the owner's own counts only
  // Typed address-bar searches can't be copied by the browser's call: they
  // count against it, and are copied by typing on the home page instead.
  assert.deepEqual(entryShare([...Array(14).fill(typed), ...Array(4).fill(bar), ...Array(2).fill(home), ...Array(9).fill(refine)], plain), { typed: 14, bar: 4, home: 2, share: 0.2 });
  assert.equal(entryShare(['https://www.bing.com/search?q=a&PC=U316&FORM=CHROMN', 'https://www.bing.com/search?q=b&form=QBLH'], plain).share, 0.5);
  assert.equal(entryShare(['https://www.google.com/search?client=firefox-b-d&q=a'], plain).share, 1); // Firefox adds no typing stats
  assert.equal(entryShare([refine, 'https://example.com/']).share, null); // nothing marked: the default applies
  // Each owner's own mix, pulled toward the default only as much as their
  // history is thin.
  const mix = (b, t) => entryShare([...Array(b).fill(bar), ...Array(t).fill(typed)]).share;
  assert.ok(Math.abs(mix(3, 0) - 5 / 23) < 1e-9); // three right-click searches move it a little
  assert.ok(mix(0, 300) < 0.01); // types everything in the address bar: home-page typing
  assert.ok(mix(300, 0) > 0.9); // right-clicks and pastes everything
  assert.ok(Math.abs(mix(50, 150) - 0.25) < 0.02); // a long history sets it
});

test('address-bar search runs only in the noise tab', async () => {
  assert.equal(nw.canSearchLikeAddressBar(), true);
  assert.equal(await nw.searchNoise(7, 'kasa smart plug'), true);
  assert.deepEqual(searched, [{ text: 'kasa smart plug', tabId: 7 }]);
  assert.equal(await nw.searchNoise(8, 'not here'), false);
  assert.equal(searched.length, 1);
  assert.equal(mem.state.safety.blockedNavigations, 1);
});

test('noise window opens at the size of your own window', async () => {
  windows = [
    { id: 1, state: 'normal', width: 1180, height: 820, focused: false }, // the noise window itself
    { id: 2, state: 'minimized', width: 2000, height: 1400, focused: false },
    { id: 3, state: 'maximized', width: 1920, height: 1053, focused: false },
    { id: 4, state: 'normal', width: 1400, height: 900, focused: true, incognito: true },
    { id: 5, state: 'normal', width: 1280, height: 960, focused: false },
  ];
  assert.deepEqual(await nw.ownWindowSize(1), { width: 1920, height: 1053 }); // biggest, no focused one counts
  windows.push({ id: 6, state: 'normal', width: 1366, height: 700, focused: true });
  assert.deepEqual(await nw.ownWindowSize(1), { width: 1366, height: 700 }); // the focused one
  mem.state.noise = { windowId: null, tabId: null };
  await nw.ensureNoiseWindow(true);
  assert.equal(created.at(-1).width, 1366);
  assert.equal(created.at(-1).height, 700);
  assert.equal(created.at(-1).focused, false);
  windows = [];
  mem.state.noise = { windowId: null, tabId: null };
  await nw.ensureNoiseWindow(true);
  assert.deepEqual([created.at(-1).width, created.at(-1).height], [nw.FALLBACK_SIZE.width, nw.FALLBACK_SIZE.height]);
});

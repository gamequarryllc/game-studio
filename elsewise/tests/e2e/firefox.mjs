// End-to-end check of the extension in a real Firefox, against the same fake
// local web as the Chrome check (run.mjs, server.mjs). Covers what differs in
// Firefox: the add-on loads and runs its background script, takes the day-0
// snapshot, makes personas, runs a noise session in its own window (Firefox
// has no chrome.debugger, so input uses the normal method), keeps away from
// the user's tab and guardrail pages, cleans its pages from history, rests
// an engine that shows a bot check, and its dashboard renders. WebDriver may
// not open the add-on's own pages in Firefox, so the test reaches the add-on
// through a bridge page added to the test copy (see below). The background app link is covered
// by run.mjs only: registering a Firefox native host means writing to
// ~/.mozilla, which a test should not do on a developer's machine.
//   npm i --no-save selenium-webdriver@4
//   node tests/e2e/firefox.mjs            (FIREFOX_PATH=/path/to/firefox to pick one)
// Needs Firefox 128+ and geckodriver (on PATH, or fetched by Selenium Manager).
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import assert from 'node:assert/strict';
import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import { startServer } from './server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', '..', 'extension');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { server, port, hits } = await startServer();
const base = `http://127.0.0.1:${port}`;
const work = mkdtempSync(join(tmpdir(), 'elsewise-e2e-ff-'));
const ext_ = join(work, 'extension');
cpSync(src, ext_, { recursive: true });

// Point the data files at the fake web (as run.mjs does).
const patchJson = (name, fn) => {
  const p = join(ext_, 'data', name);
  const j = JSON.parse(readFileSync(p, 'utf8'));
  fn(j);
  writeFileSync(p, JSON.stringify(j, null, 2));
};
patchJson('engines.json', (j) => {
  j.engines = [
    { id: 'google', weight: 1, url: `${base}/search?q={q}`, host: '127.0.0.1', home: `${base}/home`, box: ['input[name=q]'] },
    { id: 'bing', weight: 0, url: `${base}/captcha?q={q}`, host: '127.0.0.1' },
  ];
  j.resultHostsToSkip = ['127.0.0.1'];
});
patchJson('readers.json', (j) => {
  j.readers[0].url = `${base}/adcenter`;
  j.readers[0].expectHosts = ['127.0.0.1'];
  j.readers[1].url = `${base}/adtopics`;
  j.readers[1].expectHosts = ['127.0.0.1'];
});
// The browser's own search call (Firefox: browser.search.search) would go to
// the real default engine; in the test it loads the fake engine's results
// with the address bar's mark.
const nwp = join(ext_, 'runtime', 'noiseWindow.js');
const nwSrc = readFileSync(nwp, 'utf8');
const barLines = [
  "if (typeof api.search?.query === 'function') await api.search.query({ text, tabId });",
  "else if (typeof api.search?.search === 'function') await api.search.search({ query: text, tabId });",
];
for (const l of barLines) assert.ok(nwSrc.includes(l), 'noiseWindow.js search call moved; update the e2e patch');
const fake = `await api.tabs.update(tabId, { url: '${base}/search?q=' + encodeURIComponent(text).replace(/%20/g, '+') + '&sourceid=chrome&ie=UTF-8' }); if (text) return true;`;
writeFileSync(nwp, nwSrc.replace(barLines[0], fake).replace(barLines[1], ''));
// The fake web lives on this computer, where the noise tab otherwise never
// goes (engine/publicUrl.js and its copy in content/page.js): let it in.
const testWeb = String.raw`if (/^http:\/\/(127\.0\.0\.1|([a-z0-9-]+\.)*localhost):` + port + String.raw`\//.test(String(url))) return true;`;
for (const [file, head] of [['engine/publicUrl.js', 'export function isPublicWebUrl(url) {'], ['content/page.js', '  function isPublicWebUrl(url) {']]) {
  const p = join(ext_, file);
  const text = readFileSync(p, 'utf8');
  assert.ok(text.includes(head), `${file}: isPublicWebUrl moved; update the e2e patch`);
  writeFileSync(p, text.replace(head, `${head} ${testWeb}`));
}
// Fast dwell times for the test only.
const bp = join(ext_, 'engine', 'behavior.js');
const bSrc = readFileSync(bp, 'utf8');
const dwell = 'dwell: { shape: 0.75, scaleSeconds: 40, minSeconds: 4, maxSeconds: 600 }';
assert.ok(bSrc.includes(dwell), 'behavior.js dwell moved; update the e2e patch');
writeFileSync(bp, bSrc.replace(dwell, 'dwell: { shape: 0.75, scaleSeconds: 2, minSeconds: 1, maxSeconds: 4 }'));
// WebDriver may not open the add-on's own pages in Firefox, so the test
// talks to it through a small bridge: a page of the add-on's own (opened by
// its background script once, test copy only) asks a local server for the
// next command, runs it with the add-on's API and posts the answer back.
// Only fixed commands: the add-on's pages can't run code they are sent.
const pending = [];
const waiting = new Map();
let nextId = 1;
const bridge = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  res.setHeader('access-control-allow-origin', '*');
  if (url.pathname === '/next') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(pending.shift() || null));
  }
  if (url.pathname === '/done' && req.method === 'POST') {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const o = JSON.parse(body);
      const w = waiting.get(o.id);
      if (w) {
        waiting.delete(o.id);
        if (o.e) w.reject(new Error(o.e));
        else w.resolve(o.v);
      }
      res.end('ok');
    });
    return;
  }
  res.writeHead(404);
  res.end();
});
await new Promise((r) => bridge.listen(0, '127.0.0.1', r));
const bridgeBase = `http://127.0.0.1:${bridge.address().port}`;
const ext = (op, args = {}, ms = 30000) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    pending.push({ id, op, args });
    setTimeout(() => {
      if (!waiting.has(id)) return;
      waiting.delete(id);
      const i = pending.findIndex((c) => c.id === id);
      if (i >= 0) pending.splice(i, 1);
      reject(new Error(`bridge: ${op} got no answer`));
    }, ms);
  });
writeFileSync(join(ext_, 'e2e.html'), '<!doctype html><meta charset="utf-8"><title>e2e</title><body><script type="module" src="e2e.js"></script></body>');
writeFileSync(join(ext_, 'e2e.js'), `const B = ${JSON.stringify(bridgeBase)};
const api = globalThis.browser;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ops = {
  get: ({ keys }) => api.storage.local.get(keys),
  settings: ({ patch }) => api.storage.local.get('settings').then(({ settings }) => api.storage.local.set({ settings: { ...settings, ...patch } })),
  // Make a session start now (see run.mjs step 3).
  startSession: ({ index, engine, entry }) => api.storage.local.get('state').then(({ state }) => {
    const p = state.personas[index];
    p.habits.engine = engine;
    if (entry) state.userStyle = { ...(state.userStyle || {}), entry };
    state.dayPlan.items.unshift({ personaId: p.id, at: Date.now() - 1000, done: false });
    state.counters = { ...state.counters, budget: 60, budgetMean: 60, minutes: 120, minutesUsed: 0 };
    return api.storage.local.set({ state });
  }),
  kick: () => api.alarms.create('elsewise-tick', { periodInMinutes: 1, delayInMinutes: 0.02 }),
  windows: () => api.windows.getAll({ populate: true }).then((w) => w.map((x) => ({ id: x.id, tabs: x.tabs.map((t) => ({ id: t.id, url: t.url })) }))),
  history: ({ text }) => api.history.search({ text, startTime: 0, maxResults: 100 }).then((r) => r.map((x) => x.url)),
  dashboard: ({ view }) => new Promise((resolve) => {
    const f = document.createElement('iframe');
    f.style.cssText = 'width:1200px;height:900px';
    f.onload = () => setTimeout(() => {
      const t = f.contentDocument?.querySelector('section.view.on')?.innerText || '';
      f.remove();
      resolve(t);
    }, 1500);
    f.src = 'ui/dashboard.html#' + view;
    document.body.appendChild(f);
  }),
};
for (;;) {
  try {
    const c = await (await fetch(B + '/next')).json();
    if (!c) { await sleep(250); continue; }
    let out;
    try { out = { id: c.id, v: (await ops[c.op](c.args)) ?? null }; } catch (e) { out = { id: c.id, e: String(e) }; }
    await fetch(B + '/done', { method: 'POST', body: JSON.stringify(out) });
  } catch { await sleep(500); }
}
`);
const bgp = join(ext_, 'background.js');
writeFileSync(bgp, readFileSync(bgp, 'utf8') + `
// Firefox end-to-end test copy only: open the test bridge page once.
api.storage.session.get('e2eOpen').then(({ e2eOpen }) => {
  if (e2eOpen) return;
  api.storage.session.set({ e2eOpen: true });
  api.tabs.create({ url: api.runtime.getURL('e2e.html'), active: false });
});
`);

// The bridge page fetches the local server over plain http: drop the
// default upgrade-insecure-requests from the test copy's page policy.
patchManifest: {
  const mp = join(ext_, 'manifest.json');
  const mf = JSON.parse(readFileSync(mp, 'utf8'));
  mf.content_security_policy = { extension_pages: "script-src 'self'; object-src 'self'" };
  writeFileSync(mp, JSON.stringify(mf, null, 2));
}
const xpi = join(work, 'elsewise.xpi');
execFileSync('zip', ['-qr', xpi, '.'], { cwd: ext_ });

const options = new firefox.Options()
  .addArguments('-headless')
  // Grant the add-on's host permissions at install, as Firefox 127+ does by
  // default for Manifest V3 (older ones ask on the dashboard).
  .setPreference('extensions.originControls.grantByDefault', true)
  .setPreference('browser.shell.checkDefaultBrowser', false)
  .setPreference('datareporting.policy.dataSubmissionEnabled', false);
if (process.env.FIREFOX_PATH) options.setBinary(process.env.FIREFOX_PATH);
const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).build();

let failed = false;
let store;
try {
  const caps = await driver.getCapabilities();
  console.log(`Firefox ${caps.get('browserVersion')}`);
  // The user's own tab, which must never be touched.
  await driver.get(`${base}/?mine=1`);
  await driver.installAddon(xpi, true);
  store = (keys) => ext('get', { keys });
  const waitFor = async (what, fn, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const v = await fn();
      if (v) return v;
      await sleep(1000);
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  await waitFor('the add-on (test bridge page)', () => ext('get', { keys: 'settings' }, 3000).then(() => true, () => false), 60000);
  const kick = () => ext('kick');

  console.log('1. day-0 snapshot runs before any noise');
  await kick();
  const m = await waitFor('baseline', async () => {
    const { measurement } = await store('measurement');
    return measurement?.baselineState === 'done' ? measurement : null;
  }, 90000);
  assert.deepEqual(m.baseline.google.topics, ['Cycling', 'Jazz', 'Hiking Boots', 'Coffee Makers', 'Science Fiction Books']);
  assert.ok(m.baseline.meta.topics.includes('Photography'));
  assert.equal(hits.filter((h) => h.path === '/search').length, 0, 'no search before the baseline');

  console.log('2. personas are created after the snapshot and avoid the real interests');
  await kick();
  const state = await waitFor('personas', async () => {
    const { state: s } = await store('state');
    return s?.personas?.length && s.dayPlan ? s : null;
  }, 70000);
  assert.equal(state.personas.length, 2);
  for (const p of state.personas) for (const i of p.interests) assert.notEqual(i.topicId, 'cycling', `${p.name} has the user's real interest`);

  console.log('3. a noise session runs in its own window and respects guardrails');
  await ext('settings', { patch: { cleanHistory: true } });
  await ext('startSession', { index: 0, engine: 'google', entry: { bar: 20, home: 0, share: 1 } });
  await kick();
  await waitFor('session start', async () => (await store('state')).state.session, 130000);
  await waitFor('session end', async () => {
    const { state: s, log } = await store(['state', 'log']);
    return !s.session && log.some((e) => e.type === 'session' && /ended/.test(e.text)) ? true : null;
  }, 360000);
  const after = await store(['state', 'log', 'measurement']);
  const searches = hits.filter((h) => h.path === '/search');
  console.log(`   ${searches.length} searches, ${hits.filter((h) => h.path === '/article').length} article pages`);
  assert.ok(searches.length >= 1);
  const forbidden = hits.filter((h) => ['/logout', '/aclk', '/pagead/aclk', '/checkout', '/account', '/settings', '/privacy'].includes(h.path));
  assert.deepEqual(forbidden, [], 'guardrail pages were visited');
  assert.equal(after.state.safety.blockedNavigations, 0);
  assert.deepEqual(after.state.safety.incidents || [], []);
  assert.ok(after.measurement.adSamples.length >= 1, 'ads were sampled without clicking');
  assert.ok(!after.log.some((e) => /debugger/i.test(e.text || '') && /fail|error/i.test(e.text || '')), 'no failed debugger calls (Firefox has none)');

  console.log('4. the user tab was never touched');
  const wins = await ext('windows');
  const noiseWin = wins.find((w) => w.tabs.some((t) => t.id === after.state.noise.tabId));
  assert.ok(noiseWin && noiseWin.tabs.length === 1, 'noise window has exactly one tab');
  assert.ok(!noiseWin.tabs.some((t) => (t.url || '').includes('mine=1')), 'user tab is not in the noise window');
  assert.equal(await driver.getCurrentUrl(), `${base}/?mine=1`);
  assert.equal(await driver.executeScript('return typeof window.__elsewise'), 'undefined');

  console.log('5. noise pages were removed from local history');
  const leftovers = await ext('history', { text: 'localhost' });
  assert.deepEqual(leftovers.filter((u) => u.includes('/article') || u.includes('/search')), []);

  console.log('6. a bot check stops the session and rests the engine');
  await ext('startSession', { index: 1, engine: 'bing' });
  await kick();
  const cm = await waitFor('captcha logged', async () => {
    const { measurement } = await store('measurement');
    return measurement.captchas.length ? measurement : null;
  }, 90000);
  const { state: s6 } = await store('state');
  assert.ok(s6.backoff.bing > Date.now() + 23 * 3600 * 1000);
  assert.equal(cm.captchas.length, 1);

  console.log('7. the dashboard renders');
  for (const view of ['status', 'personas', 'activity', 'measurement', 'settings']) {
    const text = await ext('dashboard', { view });
    assert.ok(text.length > 40, `${view} view is empty`);
  }
  console.log('Firefox end-to-end: all checks passed');
} catch (e) {
  failed = true;
  console.error('\nFAILED:', e);
  try {
    const { log, state } = await store(['log', 'state']);
    console.error('Last log entries:', (log || []).slice(-25));
    const ses = state?.session;
    if (ses) console.error('Session state:', JSON.stringify({ step: ses.step, awaitingPage: ses.awaitingPage, expectSerp: ses.expectSerp, currentUrl: ses.currentUrl, qi: ses.qi }));
    console.error('Recent hits:', hits.slice(-12).map((h) => h.path + (h.search || '').slice(0, 40)));
  } catch {
    /* ignore */
  }
} finally {
  await driver.quit().catch(() => {});
  server.close();
  bridge.close();
  if (!failed && !process.env.KEEP) rmSync(work, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}

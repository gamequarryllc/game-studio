// End-to-end check of the extension in a real Firefox, against the same fake
// local web as the Chrome check (run.mjs, server.mjs). Covers what differs in
// Firefox: the add-on loads and runs its background script, takes the day-0
// snapshot, makes personas, runs a noise session in its own window (Firefox
// has no chrome.debugger, so input uses the normal method), keeps away from
// the user's tab and guardrail pages, cleans its pages from history, and
// rests an engine that shows a bot check. The background app link is covered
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
const ext = join(work, 'extension');
cpSync(src, ext, { recursive: true });

// Point the data files at the fake web (as run.mjs does).
const patchJson = (name, fn) => {
  const p = join(ext, 'data', name);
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
const nwp = join(ext, 'runtime', 'noiseWindow.js');
const nwSrc = readFileSync(nwp, 'utf8');
const barLines = [
  "if (typeof api.search?.query === 'function') await api.search.query({ text, tabId });",
  "else if (typeof api.search?.search === 'function') await api.search.search({ query: text, tabId });",
];
for (const l of barLines) assert.ok(nwSrc.includes(l), 'noiseWindow.js search call moved; update the e2e patch');
const fake = `await api.tabs.update(tabId, { url: '${base}/search?q=' + encodeURIComponent(text).replace(/%20/g, '+') + '&sourceid=chrome&ie=UTF-8' }); if (text) return true;`;
writeFileSync(nwp, nwSrc.replace(barLines[0], fake).replace(barLines[1], ''));
// Fast dwell times for the test only.
const bp = join(ext, 'engine', 'behavior.js');
const bSrc = readFileSync(bp, 'utf8');
const dwell = 'dwell: { shape: 0.75, scaleSeconds: 40, minSeconds: 4, maxSeconds: 600 }';
assert.ok(bSrc.includes(dwell), 'behavior.js dwell moved; update the e2e patch');
writeFileSync(bp, bSrc.replace(dwell, 'dwell: { shape: 0.75, scaleSeconds: 2, minSeconds: 1, maxSeconds: 4 }'));
// A page of the add-on's own with no script, to reach its storage from.
writeFileSync(join(ext, 'e2e.html'), '<!doctype html><meta charset="utf-8"><title>e2e</title>');

const manifest = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));
const addonId = manifest.browser_specific_settings.gecko.id;
const uuid = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const xpi = join(work, 'elsewise.xpi');
execFileSync('zip', ['-qr', xpi, '.'], { cwd: ext });

const options = new firefox.Options()
  .addArguments('-headless')
  .setPreference('extensions.webextensions.uuids', JSON.stringify({ [addonId]: uuid }))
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
  const userTab = await driver.getWindowHandle();
  await driver.installAddon(xpi, true);
  // A tab on the add-on's own page, from which its APIs are reachable.
  await driver.switchTo().newWindow('tab');
  const harness = await driver.getWindowHandle();
  const page = `moz-extension://${uuid}/e2e.html`;
  await driver.get(page);
  // Run fn(arg) with the add-on's API in its own page; fn's text must not
  // name outer variables.
  const call = async (fn, arg) => {
    if ((await driver.getWindowHandle()) !== harness) await driver.switchTo().window(harness);
    const r = await driver.executeAsyncScript(
      `const done = arguments[arguments.length - 1];
       const api = window.browser || (window.wrappedJSObject && window.wrappedJSObject.browser);
       Promise.resolve((${fn})(api, arguments[0])).then((v) => done(JSON.stringify({ v: v === undefined ? null : v })), (e) => done(JSON.stringify({ e: String(e) })));`,
      arg ?? null,
    );
    const o = JSON.parse(r);
    if (o.e) throw new Error(o.e);
    return o.v;
  };
  await driver.manage().setTimeouts({ script: 30000 });
  for (let i = 0; i < 30 && !(await call((api) => !!api?.storage?.local).catch(() => false)); i++) await sleep(500);
  store = (keys) => call((api, k) => api.storage.local.get(k), keys);
  const waitFor = async (what, fn, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const v = await fn();
      if (v) return v;
      await sleep(1000);
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  const kick = () => call((api) => api.alarms.create('elsewise-tick', { periodInMinutes: 1, delayInMinutes: 0.02 }));
  const setState = (fnText) => call(new Function('api', `return api.storage.local.get('state').then(({ state }) => { (${fnText})(state); return api.storage.local.set({ state }); });`));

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
  await call((api) => api.storage.local.get('settings').then(({ settings }) => api.storage.local.set({ settings: { ...settings, cleanHistory: true } })));
  // Make the start deterministic (see run.mjs step 3).
  await setState(`(state) => {
    const p = state.personas[0];
    p.habits.engine = 'google';
    state.userStyle = { ...(state.userStyle || {}), entry: { bar: 20, home: 0, share: 1 } };
    state.dayPlan.items.unshift({ personaId: p.id, at: Date.now() - 1000, done: false });
    state.counters = { ...state.counters, budget: 60, budgetMean: 60, minutes: 120, minutesUsed: 0 };
  }`);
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
  const wins = await call((api) => api.windows.getAll({ populate: true }).then((w) => w.map((x) => ({ id: x.id, tabs: x.tabs.map((t) => ({ id: t.id, url: t.url })) }))));
  const noiseWin = wins.find((w) => w.tabs.some((t) => t.id === after.state.noise.tabId));
  assert.ok(noiseWin && noiseWin.tabs.length === 1, 'noise window has exactly one tab');
  assert.ok(!noiseWin.tabs.some((t) => (t.url || '').includes('mine=1')), 'user tab is not in the noise window');
  await driver.switchTo().window(userTab);
  assert.equal(await driver.getCurrentUrl(), `${base}/?mine=1`);
  assert.equal(await driver.executeScript('return typeof window.__elsewise'), 'undefined');

  console.log('5. noise pages were removed from local history');
  const leftovers = await call((api) => api.history.search({ text: 'localhost', startTime: 0, maxResults: 100 }).then((r) => r.map((x) => x.url)));
  assert.deepEqual(leftovers.filter((u) => u.includes('/article') || u.includes('/search')), []);

  console.log('6. a bot check stops the session and rests the engine');
  await setState(`(state) => {
    const p = state.personas[1];
    p.habits.engine = 'bing';
    state.dayPlan.items.unshift({ personaId: p.id, at: Date.now() - 1000, done: false });
    state.counters = { ...state.counters, budget: 60, budgetMean: 60, minutes: 120, minutesUsed: 0 };
  }`);
  await kick();
  const cm = await waitFor('captcha logged', async () => {
    const { measurement } = await store('measurement');
    return measurement.captchas.length ? measurement : null;
  }, 90000);
  const { state: s6 } = await store('state');
  assert.ok(s6.backoff.bing > Date.now() + 23 * 3600 * 1000);
  assert.equal(cm.captchas.length, 1);

  console.log('7. the dashboard renders');
  await driver.switchTo().window(harness);
  for (const view of ['status', 'personas', 'activity', 'measurement', 'settings']) {
    await driver.get(`moz-extension://${uuid}/ui/dashboard.html#${view}`);
    await sleep(800);
    const text = await driver.executeScript("return document.querySelector('section.view.on')?.innerText || ''");
    assert.ok(text.length > 40, `${view} view is empty`);
  }
  await driver.get(page);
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
  if (!failed && !process.env.KEEP) rmSync(work, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}

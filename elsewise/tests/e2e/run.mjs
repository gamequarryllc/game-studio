// End-to-end check of the extension in a real Chrome, against a fake local
// web (server.mjs). Needs: npm i puppeteer-core, and Chrome or Chromium.
//   CHROME_PATH=/usr/bin/google-chrome node tests/e2e/run.mjs
// It copies the extension, points its data files at the fake web, shortens
// dwell times, then checks guardrails and measurement end to end.
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { startServer } from './server.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '..', '..', 'extension');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { server, port, hits } = await startServer();
const base = `http://127.0.0.1:${port}`;
const work = mkdtempSync(join(tmpdir(), 'elsewise-e2e-'));
const ext = join(work, 'extension');
cpSync(src, ext, { recursive: true });

// Point the data files at the fake web.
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
// The browser's own search call would go to the real default engine; in the
// test it loads the fake engine's results with the address bar's mark.
const nwp = join(ext, 'runtime', 'noiseWindow.js');
const nwSrc = readFileSync(nwp, 'utf8');
const barLine = "if (typeof api.search?.query === 'function') await api.search.query({ text, tabId });";
assert.ok(nwSrc.includes(barLine), 'noiseWindow.js search call moved; update the e2e patch');
writeFileSync(nwp, nwSrc.replace(barLine, `await api.tabs.update(tabId, { url: '${base}/search?q=' + encodeURIComponent(text).replace(/%20/g, '+') + '&sourceid=chrome&ie=UTF-8' }); if (text) return true;`));
// The fake web lives on this computer, where the noise tab otherwise never
// goes (engine/publicUrl.js and its copy in content/page.js): let it in.
const testWeb = String.raw`if (/^http:\/\/(127\.0\.0\.1|([a-z0-9-]+\.)*localhost):` + port + String.raw`\//.test(String(url))) return true;`;
for (const [file, head] of [['engine/publicUrl.js', 'export function isPublicWebUrl(url) {'], ['content/page.js', '  function isPublicWebUrl(url) {']]) {
  const p = join(ext, file);
  const text = readFileSync(p, 'utf8');
  assert.ok(text.includes(head), `${file}: isPublicWebUrl moved; update the e2e patch`);
  writeFileSync(p, text.replace(head, `${head} ${testWeb}`));
}
// Fast dwell times for the test only.
const bp = join(ext, 'engine', 'behavior.js');
writeFileSync(bp, readFileSync(bp, 'utf8').replace('dwell: { shape: 0.75, scaleSeconds: 40, minSeconds: 4, maxSeconds: 600 }', 'dwell: { shape: 0.75, scaleSeconds: 2, minSeconds: 1, maxSeconds: 4 }'));

// Register the real native host (the Python background app) for this profile.
const appHome = join(work, 'apphome');
const { execFileSync } = await import('node:child_process');
const appDir = join(here, '..', '..', 'app');
const launcher = execFileSync('python3', ['-c', 'import sys; from elsewise_app import install; print(install.write_host_launcher(sys.argv[1]))', appDir], { cwd: appDir, env: { ...process.env, ELSEWISE_HOME: appHome, PYTHONPATH: appDir } }).toString().trim();
const { mkdirSync } = await import('node:fs');
mkdirSync(join(work, 'profile', 'NativeMessagingHosts'), { recursive: true });
writeFileSync(join(work, 'profile', 'NativeMessagingHosts', 'elsewise.native_host.json'), JSON.stringify({ name: 'elsewise.native_host', description: 'test', path: launcher, type: 'stdio', allowed_origins: ['chrome-extension://inhpdbgokceeaaenpdiniajljjngibef/'] }));

const browser = await puppeteer.launch({
  env: { ...process.env, ELSEWISE_HOME: appHome, ELSEWISE_FAKE_CONDITIONS: JSON.stringify({ onBattery: false, metered: false, cpuHigh: false, fullscreen: false, inCall: false }) },
  executablePath: process.env.CHROME_PATH || 'google-chrome',
  headless: true,
  userDataDir: join(work, 'profile'),
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-first-run', '--no-default-browser-check', '--no-sandbox'],
});

let failed = false;
try {
  const swTarget = await browser
    .waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('background.js'), { timeout: 30000 })
    .catch(() => {
      throw new Error('The extension did not load. Branded Google Chrome 137+ ignores --load-extension; use Chromium or Chrome for Testing (npx @puppeteer/browsers install chrome@stable).');
    });
  const sw = await swTarget.worker();
  // The worker target can show up a moment before the extension's APIs are
  // bound in it; evaluating then fails with "chrome is not defined" (a CI flake).
  for (let i = 0; i < 30 && !(await sw.evaluate(() => typeof chrome !== 'undefined' && !!chrome.storage?.local).catch(() => false)); i++) await sleep(500);
  const store = (keys) => sw.evaluate((k) => chrome.storage.local.get(k), keys);
  const waitFor = async (what, fn, ms) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const v = await fn();
      if (v) return v;
      await sleep(1000);
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  const kick = () => sw.evaluate(() => chrome.alarms.create('elsewise-tick', { periodInMinutes: 1, delayInMinutes: 0.02 }));

  // The user's own tab, which must never be touched.
  const pages = await browser.pages();
  const userTab = pages[0] || (await browser.newPage());
  await userTab.goto(`${base}/?mine=1`);

  // Real input attaches chrome.debugger to the noise tab. While Chrome adds or
  // removes its "debugging" bar, puppeteer can lose a page it holds or fail to
  // attach to a brand-new one, so dashboard pages are opened fresh, with retries.
  async function openPage() {
    for (let i = 0; ; i++) {
      try {
        const p = await browser.newPage();
        await p.goto('about:blank');
        return p;
      } catch (e) {
        if (i >= 2) throw e;
        await sleep(1000);
      }
    }
  }
  
  console.log('1. day-0 snapshot runs before any noise');
  await kick();
  const m = await waitFor('baseline', async () => {
    const { measurement } = await store('measurement');
    return measurement?.baselineState === 'done' ? measurement : null;
  }, 90000);
  assert.deepEqual(m.baseline.google.topics, ['Cycling', 'Jazz', 'Hiking Boots', 'Coffee Makers', 'Science Fiction Books']);
  assert.ok(m.baseline.meta.topics.includes('Photography'));
  const searchesBefore = hits.filter((h) => h.path === '/search').length;
  assert.equal(searchesBefore, 0, 'no search before the baseline');

  console.log('2. personas are created after the snapshot and avoid the real interests');
  assert.equal((await store('state')).state?.personas?.length || 0, 0, 'no personas before the baseline');
  await kick();
  const state = await waitFor('personas', async () => {
    const { state: s } = await store('state');
    return s?.personas?.length && s.dayPlan ? s : null;
  }, 70000);
  assert.equal(state.personas.length, 2); // default (round 21 persona-count sweep)
  for (const p of state.personas) for (const i of p.interests) assert.notEqual(i.topicId, 'cycling', `${p.name} has the user's real interest`);

  console.log('3. a noise session runs in its own window and respects guardrails');
  // History cleaning is off by default; turn it on to test it (step 5).
  await sw.evaluate(() => chrome.storage.local.get('settings').then(({ settings }) => chrome.storage.local.set({ settings: { ...settings, cleanHistory: true } })));
  // Headless Chrome can report the user as "active"; make starts deterministic.
  await sw.evaluate(() =>
    chrome.storage.local.get('state').then(({ state }) => {
      const p = state.personas[0];
      p.habits.engine = 'google';
      // An owner who starts every search in the address bar (engine/entry.js).
      state.userStyle = { ...(state.userStyle || {}), entry: { bar: 20, home: 0, share: 1 } };
      state.dayPlan.items.unshift({ personaId: p.id, at: Date.now() - 1000, done: false });
      // A small first-day budget can skip a session at random (volume.sessionChance), and a
      // quiet day draw (budget 0, about 1 day in 5 on day one) sets today's activity minutes
      // to 0, which holds every start (budget.minutesAllowStart). Neither is under test here.
      state.counters = { ...state.counters, budget: 60, budgetMean: 60, minutes: 120, minutesUsed: 0 };
      return chrome.storage.local.set({ state });
    }),
  );
  await kick();
  await waitFor('session start', async () => (await store('state')).state.session, 130000);
  // A page that never reports back is recovered by the engine after its page
  // timeout (dwell + 2 min, checked on the 1-minute tick), so allow for one
  // recovery, but print where the session sat so the stall can be fixed.
  let lastMove = Date.now();
  let lastSeen = '';
  let warned = false;
  await waitFor('session end', async () => {
    const { state: s, log } = await store(['state', 'log']);
    const seen = `${hits.length}/${log.length}`;
    if (seen !== lastSeen) [lastSeen, lastMove, warned] = [seen, Date.now(), false];
    else if (!warned && s.session && Date.now() - lastMove > 60000) {
      warned = true;
      const x = s.session;
      console.log('   WARNING: session made no progress for 60 s:', JSON.stringify({ step: x.step, awaitingPage: x.awaitingPage, expectSerp: x.expectSerp, qi: x.qi, depth: x.depth, waitUntil: !!x.waitUntil, lastHits: hits.slice(-4).map((h) => h.path) }));
    }
    return !s.session && log.some((e) => e.type === 'session' && /ended/.test(e.text)) ? true : null;
  }, 360000);
  const after = (await store(['state', 'log', 'measurement']));
  const searches = hits.filter((h) => h.path === '/search');
  const articles = hits.filter((h) => h.path === '/article');
  console.log(`   ${searches.length} searches, ${articles.length} article pages`);
  assert.ok(searches.length >= 1);
  assert.ok(searches[0].search.includes('sourceid=chrome'), 'the first search started the address-bar way');
  assert.equal(after.state.searchDefault?.engine, 'google', 'the default engine was learned from where it landed');
  const forbidden = hits.filter((h) => ['/logout', '/aclk', '/pagead/aclk', '/checkout', '/account', '/settings', '/privacy'].includes(h.path));
  assert.deepEqual(forbidden, [], 'guardrail pages were visited');
  assert.equal(after.state.safety.blockedNavigations, 0);
  assert.ok(after.measurement.adSamples.length >= 1, 'ads were sampled without clicking');

  {
    const { state: s3 } = await store('state');
    if (hits.some((h) => h.path === '/article')) assert.ok(s3.personas.some((p) => (p.regulars || []).some((r) => /localhost/.test(r.url))), 'the persona remembered the sites it read');
    assert.ok(!s3.personas.some((p) => (p.regulars || []).some((r) => r.url.includes('127.0.0.1'))), 'search engine pages are not regular sites');
  }
  console.log('4. the user tab was never touched');
  assert.equal(userTab.url(), `${base}/?mine=1`);
  assert.equal(await userTab.evaluate(() => typeof window.__elsewise), 'undefined');
  const noiseTab = after.state.noise.tabId;
  const userTabId = await userTab.evaluate(() => 0); // tab ids are not visible to pages; compare windows instead
  void userTabId;
  const wins = await sw.evaluate(() => chrome.windows.getAll({ populate: true }).then((w) => w.map((x) => ({ id: x.id, tabs: x.tabs.map((t) => ({ id: t.id, url: t.url })) }))));
  const noiseWin = wins.find((w) => w.tabs.some((t) => t.id === noiseTab));
  assert.ok(noiseWin && noiseWin.tabs.length === 1, 'noise window has exactly one tab');
  assert.ok(!noiseWin.tabs.some((t) => t.url.includes('mine=1')), 'user tab is not in the noise window');

  console.log('5. noise pages were removed from local history');
  const leftovers = await sw.evaluate(() => chrome.history.search({ text: 'localhost', startTime: 0, maxResults: 100 }).then((r) => r.map((x) => x.url)));
  assert.deepEqual(leftovers.filter((u) => u.includes('/article') || u.includes('/search')), []);

  console.log('6. a bot check stops the session and rests the engine');
  await sw.evaluate(() =>
    chrome.storage.local.get('state').then(({ state }) => {
      const p = state.personas[1];
      p.habits.engine = 'bing';
      state.dayPlan.items.unshift({ personaId: p.id, at: Date.now() - 1000, done: false });
      // A small first-day budget can skip a session at random (volume.sessionChance), and a
      // quiet day draw (budget 0, about 1 day in 5 on day one) sets today's activity minutes
      // to 0, which holds every start (budget.minutesAllowStart). Neither is under test here.
      state.counters = { ...state.counters, budget: 60, budgetMean: 60, minutes: 120, minutesUsed: 0 };
      return chrome.storage.local.set({ state });
    }),
  );
  await kick();
  const cm = await waitFor('captcha logged', async () => {
    const { measurement } = await store('measurement');
    return measurement.captchas.length ? measurement : null;
  }, 90000);
  const { state: s6 } = await store('state');
  assert.ok(s6.backoff.bing > Date.now() + 23 * 3600 * 1000);
  assert.equal(cm.captchas.length, 1);

  console.log('7. the dashboard renders without errors');
  const extId = new URL(swTarget.url()).host;
  let dash = await openPage();
  const errors = [];
  dash.on('pageerror', (e) => errors.push(String(e)));
  dash.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  for (const view of ['status', 'personas', 'activity', 'measurement', 'settings']) {
    await dash.goto(`chrome-extension://${extId}/ui/dashboard.html#${view}`);
    await sleep(800);
    const text = await dash.evaluate(() => document.querySelector('section.view.on')?.innerText || '');
    assert.ok(text.length > 40, `${view} view is empty`);
  }
  await dash.goto(`chrome-extension://${extId}/ui/dashboard.html#measurement`);
  await sleep(800);
  const mtext = await dash.evaluate(() => document.getElementById('m-readers').innerText);
  assert.ok(/Working/.test(mtext), 'readers show as working');
  const { measurement: m7 } = await store('measurement');
  const g7 = m7.snapshots.find((x) => x.readerId === 'google' && x.ok);
  assert.deepEqual(g7.topics, ['Cycling', 'Jazz', 'Hiking Boots', 'Coffee Makers', 'Science Fiction Books'], 'reader keeps only topics');
  await dash.screenshot({ path: join(work, 'dashboard-measurement.png'), fullPage: true });
  await dash.goto(`chrome-extension://${extId}/ui/dashboard.html#status`);
  await sleep(800);
  await dash.screenshot({ path: join(work, 'dashboard-status.png'), fullPage: true });
  await dash.goto(`chrome-extension://${extId}/ui/dashboard.html#activity`);
  await sleep(800);
  await dash.screenshot({ path: join(work, 'dashboard-activity.png'), fullPage: true });
  const { thumbs } = await store('thumbs');
  console.log(`   ${thumbs?.length || 0} page pictures captured`);
  await dash.goto(`chrome-extension://${extId}/ui/dashboard.html#personas`);
  await sleep(800);
  await dash.screenshot({ path: join(work, 'dashboard-personas.png'), fullPage: true });
  assert.deepEqual(errors, []);
  console.log('8. the background app link works (conditions in, commands out)');
  const statusFile = join(appHome, 'status.json');
  await waitFor('host heartbeat', async () => {
    try {
      return JSON.parse(readFileSync(statusFile, 'utf8')).heartbeat;
    } catch {
      return null;
    }
  }, 30000);
  const cond = await waitFor('conditions from the app', async () => {
    const { state: s } = await store('state');
    return s.conditions?.native ? s.conditions : null;
  }, 30000);
  assert.equal(typeof cond.onBattery, 'boolean');
  execFileSync('python3', ['-m', 'elsewise_app', 'pause', '5'], { cwd: appDir, env: { ...process.env, ELSEWISE_HOME: appHome, PYTHONPATH: appDir } });
  await waitFor('pause command applied', async () => ((await store('settings')).settings.pausedUntil > Date.now() ? true : null), 20000);

  console.log('9. a window the app opens on the idle page becomes the noise window');
  const before = (await store('state')).state.noise;
  await sw.evaluate((wid) => chrome.windows.remove(wid), before.windowId);
  await waitFor('noise cleared', async () => ((await store('state')).state.noise.tabId == null ? true : null), 10000);
  const created = await sw.evaluate((id) => chrome.windows.create({ url: `chrome-extension://${id}/ui/idle.html` }).then((w) => w.tabs[0].id), new URL(swTarget.url()).host);
  await waitFor('adopted', async () => ((await store('state')).state.noise.tabId === created ? true : null), 15000);

  console.log('10. "Run a session now" starts the next planned session');
  await waitFor('no session', async () => ((await store('state')).state.session ? null : true), 300000);
  await sw.evaluate(() => chrome.storage.local.get('settings').then(({ settings }) => chrome.storage.local.set({ settings: { ...settings, enabled: true, pausedUntil: 0 } })));
  await sw.evaluate(() =>
    chrome.storage.local.get('state').then(({ state }) => {
      state.backoff = {};
      for (const p of state.personas) p.habits.engine = 'google';
      state.dayPlan.items = state.dayPlan.items.filter((i) => i.done).concat([{ personaId: state.personas[0].id, at: Date.now() + 3 * 3600 * 1000, done: false }]);
      return chrome.storage.local.set({ state });
    }),
  );
  await dash.close().catch(() => {});
  dash = await openPage();
  await dash.goto(`chrome-extension://${extId}/ui/dashboard.html#status`);
  await sleep(500);
  await dash.click('#st-run');
  await waitFor('run-now session', async () => ((await store('state')).state.session?.kind === 'noise' ? true : null), 20000);
  const { state: s10 } = await store('state');
  assert.ok(!s10.dayPlan.items.some((i) => !i.done && i.at > Date.now() + 3600 * 1000), 'the planned session was moved, not duplicated');

  console.log('11. real-input mode types, scrolls and clicks with trusted events (our own pages only)');
  await waitFor('no session', async () => ((await store('state')).state.session ? null : true), 300000);
  await sw.evaluate(() => chrome.storage.local.get('settings').then(({ settings }) => chrome.storage.local.set({ settings: { ...settings, trustedInput: true } })));
  await sw.evaluate(() =>
    chrome.storage.local.get('state').then(({ state }) => {
      state.counters = { ...state.counters, total: 0, searches: {} };
      // An owner who starts every search on the engine's home page, so this
      // step types (address-bar starts are checked in step 3).
      state.userStyle = { ...(state.userStyle || {}), entry: { bar: 0, home: 20, share: 0 } };
      // Sessions that open by revisiting a remembered site may never search (by
      // design, REGULARS.visitChance); remembering sites is checked in step 3.
      state.personas[0].regulars = [];
      state.dayPlan.items = state.dayPlan.items.filter((i) => i.done).concat([{ personaId: state.personas[0].id, at: Date.now() + 3 * 3600 * 1000, done: false }]);
      return chrome.storage.local.set({ state });
    }),
  );
  const mark = hits.length;
  await dash.close().catch(() => {});
  dash = await openPage();
  await dash.goto(`chrome-extension://${extId}/ui/dashboard.html#status`);
  await sleep(500);
  // The dashboard page may have opened as a tab in the noise window, which
  // hides the noise tab; real input only types into a visible page.
  await sw.evaluate(() => chrome.storage.local.get('state').then(({ state }) => state.noise.tabId != null && chrome.tabs.update(state.noise.tabId, { active: true })));
  // A persona sometimes reads the results and clicks nothing (about 1 search
  // in 5), and some sessions start by revisiting a regular site and never
  // search, both by design. So this runs up to six sessions until one types
  // a search and then clicks a result.
  const typedAndClicked = () => {
    const h = hits.slice(mark);
    const si = h.findIndex((x) => x.path === '/search');
    return si >= 0 && h.slice(si).some((x) => x.path === '/article');
  };
  for (let attempt = 1; ; attempt++) {
    await waitFor('run-now accepted', async () => {
      const r = await dash.evaluate(() => chrome.runtime.sendMessage({ type: 'run-now' }));
      if (!r?.ok) console.log('   run-now:', r?.reason || JSON.stringify(r));
      return r?.ok ? true : (await sleep(3000), null);
    }, 60000);
    await sleep(2000);
    await waitFor('session ended or a result opened', async () => (typedAndClicked() || !(await store('state')).state.session ? true : null), 180000);
    if (typedAndClicked()) break;
    assert.ok(attempt < 6, 'a typed search led to a real click within six sessions');
    console.log(`   session ${attempt} didn't type and click; running another`);
    await sw.evaluate(() =>
      chrome.storage.local.get('state').then(({ state }) => {
        state.counters = { ...state.counters, total: 0, searches: {} };
        state.personas[0].regulars = [];
        state.dayPlan.items = state.dayPlan.items.concat([{ personaId: state.personas[0].id, at: Date.now() + 3 * 3600 * 1000, done: false }]);
        return chrome.storage.local.set({ state });
      }),
    );
  }
  await sleep(1500);
  const trust = hits.slice(mark).filter((x) => x.path === '/trust').map((x) => Object.fromEntries(new URLSearchParams(x.search)));
  const seen = (ev) => trust.filter((x) => x.ev === ev);
  assert.ok(seen('keydown').length >= 3, 'keystrokes were typed');
  assert.ok(seen('click').length >= 1, 'a link was clicked');
  assert.deepEqual(trust.filter((x) => x.t !== '1'), [], 'every input event was trusted');
  assert.deepEqual(trust.filter((x) => x.h === '1'), [], 'no input reached a hidden page');
  assert.ok(hits.slice(mark).findIndex((x) => x.path === '/home') < hits.slice(mark).findIndex((x) => x.path === '/search'), 'search started from the home page');
  const { state: s11 } = await store('state');
  assert.equal(s11.safety.blockedNavigations, 0);
  assert.deepEqual(s11.safety.incidents, []);

  console.log(`\nAll end-to-end checks passed. Screenshots in ${work}`);
} catch (e) {
  failed = true;
  console.error('\nFAILED:', e);
  try {
    const sw = await (await browser.waitForTarget((t) => t.type() === 'service_worker', { timeout: 2000 })).worker();
    const { log, state } = await sw.evaluate(() => chrome.storage.local.get(['log', 'state']));
    console.error('Last log entries:', (log || []).slice(-25));
    // Where a stuck session was waiting, for diagnosis.
    const ses = state?.session;
    if (ses) console.error('Session state:', JSON.stringify({ step: ses.step, awaitingPage: ses.awaitingPage, expectSerp: ses.expectSerp, currentUrl: ses.currentUrl, qi: ses.qi, queries: ses.queries?.length, pagesLeft: ses.pagesLeft, serpClicksLeft: ses.serpClicksLeft, depth: ses.depth, sinceProgressS: Math.round((Date.now() - ses.lastProgressAt) / 1000), timeoutS: Math.round(ses.timeoutMs / 1000), waitUntilInS: ses.waitUntil ? Math.round((ses.waitUntil - Date.now()) / 1000) : null }));
    console.error('Recent hits:', hits.slice(-12).map((h) => h.path + (h.search || '').slice(0, 40)));
  } catch {
    /* ignore */
  }
} finally {
  await browser.close();
  server.close();
  if (!failed && !process.env.KEEP) rmSync(join(work, 'profile'), { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}

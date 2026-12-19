// Security review fixes (2026-12-19):
//  1. a stale noise-tab id after a browser restart must never match one of
//     your tabs (isNoiseTab checks the window too; startup forgets it);
//  2. the noise tab never goes to this computer or the local network
//     (engine/publicUrl.js, its copy in content/page.js);
//  3. a real click is checked again at the click point right before the
//     button goes down (clickjacking).
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const pageSrc = readFileSync(join(here, '..', 'extension', 'content', 'page.js'), 'utf8');

// ------------------------------------------------------------ chrome stand-in
const store = {};
const tabs = new Map(); // tabId -> windowId
const updates = [];
const scripts = [];
const inputs = [];
globalThis.chrome = {
  storage: {
    local: {
      get: async (k) => (k == null ? { ...store } : Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in store).map((x) => [x, structuredClone(store[x])]))),
      set: async (o) => {
        for (const [k, v] of Object.entries(o)) store[k] = structuredClone(v);
      },
    },
    onChanged: { addListener() {} },
  },
  runtime: { getURL: (p) => `file://${join(here, '..', 'extension', p)}`, getManifest: () => ({ version: 'test' }) },
  tabs: {
    get: async (id) => {
      if (!tabs.has(id)) throw new Error('No tab with id');
      return { id, windowId: tabs.get(id) };
    },
    update: async (id, o) => (updates.push([id, o.url]), { id }),
    query: async () => [],
  },
  scripting: { executeScript: async (d) => (scripts.push(d), [{ result: null }]) },
  debugger: { attach: async () => {}, detach: async () => {}, sendCommand: async (_t, method, params) => (inputs.push([method, params?.type]), {}), onDetach: { addListener() {} } },
  permissions: { contains: async () => true },
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => (String(url).startsWith('file://') ? { json: async () => JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) } : realFetch(url));

const { isPublicWebUrl } = await import('../extension/engine/publicUrl.js');
const nw = await import('../extension/runtime/noiseWindow.js');
const engine = await import('../extension/runtime/engine.js');
const ti = await import('../extension/runtime/trustedInput.js');
const { emptyState } = await import('../extension/runtime/store.js');

const fresh = (extra = {}) => {
  store.state = { ...emptyState(), noise: { windowId: 1, tabId: 7 }, ...extra };
  store.settings = { trustedInput: true };
  store.log = [];
  tabs.clear();
  tabs.set(7, 1);
  updates.length = 0;
  scripts.length = 0;
  inputs.length = 0;
};

// ------------------------------------------------------------------ #2 helper
const LOCAL = [
  'http://localhost/', 'http://localhost:3000/', 'http://LOCALHOST./', 'http://app.localhost/', 'http://printer.local/', 'http://nas.local./',
  'http://svc.internal/', 'http://router.lan/', 'http://box.home.arpa/', 'http://intranet/', 'http://router/',
  'http://127.0.0.1/', 'http://127.1/', 'http://0x7f.1/', 'http://2130706433/', 'http://017700000001/', 'http://0/', 'http://0.0.0.0/',
  'http://10.0.0.1/', 'http://172.16.0.1/', 'http://172.31.255.255/', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', 'http://100.64.0.1/',
  'http://0xc0.0xa8.1.1/', 'http://3232235777/', 'http://8.8.8.8/', // every IP literal is refused, public or not
  'http://[::1]/', 'http://[fe80::1]/', 'http://[fc00::1]/', 'http://[::ffff:192.168.0.1]/', 'http://[2001:4860:4860::8888]/',
  'https://example.com:8443/', 'http://example.com:8080/', 'http://example.com:0/', 'http://user:pass@example.com/',
  'file:///etc/passwd', 'ftp://example.com/', 'chrome://settings', 'javascript:alert(1)', 'data:text/html,hi', 'not a url', '', null, undefined,
];
const PUBLIC = ['https://example.com/', 'http://example.com/a?b=c', 'https://www.bbc.co.uk/news', 'https://example.com:443/', 'http://example.com:80/', 'https://192.168.1.1.nip.io/', 'https://xn--bcher-kva.example/', 'https://localhost.example.com/'];

test('isPublicWebUrl refuses local, private and odd addresses', () => {
  for (const u of LOCAL) assert.equal(isPublicWebUrl(u), false, String(u));
  for (const u of PUBLIC) assert.equal(isPublicWebUrl(u), true, u);
});

test('the copy in content/page.js is the same check', () => {
  const m = pageSrc.match(/\/\/ BEGIN isPublicWebUrl\n([\s\S]*?)\/\/ END isPublicWebUrl/);
  assert.ok(m, 'page.js lost its isPublicWebUrl markers');
  const copy = new Function(`${m[1]}; return isPublicWebUrl;`)();
  for (const u of [...LOCAL, ...PUBLIC]) assert.equal(copy(u), isPublicWebUrl(u), String(u));
});

test('regular sites never keep a local-network address', () => {
  const r = engine.addRegulars([], ['http://192.168.1.1/admin', 'http://localhost:8080/x', 'http://0x7f.1/', 'http://printer.local/', 'https://example.com/a', 'https://example.com/b'], [], 1);
  assert.deepEqual(r.map((x) => x.url), ['https://example.com/']);
});

// ------------------------------------------------------------- page.js in a vm
function anchor(href, { text = 'A good long link', top = 100 } = {}) {
  const el = {
    tagName: 'A',
    href,
    innerText: text,
    target: '',
    rel: '',
    isConnected: true,
    parentElement: null,
    getAttribute: () => null,
    hasAttribute: () => false,
    closest: () => null,
    querySelector: () => null,
    contains: (x) => x === el,
    getBoundingClientRect: () => ({ left: 10, top, width: 200, height: 20, right: 210, bottom: top + 20 }),
  };
  return el;
}

function runPage(links, reply, { trusted = false, hitAt = null, beforeCheck = () => {} } = {}) {
  const sent = [];
  const assigned = [];
  const checks = [];
  let win;
  const document = {
    visibilityState: 'visible',
    title: 'Results',
    documentElement: { scrollHeight: 800 },
    body: { scrollHeight: 800, innerText: 'results' },
    addEventListener() {},
    querySelectorAll: (sel) => (sel === 'a[href]' ? links : []),
    querySelector: () => null,
    elementFromPoint: (x, y) => (hitAt ? hitAt(x, y) : links[0]),
  };
  const chromeStub = {
    runtime: {
      sendMessage: async (msg) => {
        sent.push(msg);
        if (msg.type === 'input' && msg.op === 'click') {
          // What the background asks right before pressing (trustedInput.js).
          const b = msg.box;
          beforeCheck();
          checks.push(win.__elsewise.checkClick(b.x + b.w / 2, b.y + b.h / 2));
          return { ok: false };
        }
        if (msg.type === 'input') return { ok: true };
        if (msg.type === 'page-done') return reply(msg.result);
        return undefined;
      },
    },
  };
  win = {
    innerHeight: 800,
    innerWidth: 1200,
    scrollY: 0,
    scrollTo() {},
    document,
    location: { href: 'https://search.example/results?q=x', hostname: 'search.example', pathname: '/results', assign: (u) => assigned.push(u) },
    performance: { getEntriesByType: () => [] },
    chrome: chromeStub,
    URL,
    atob,
    setTimeout: (f) => (f(), 0),
    Promise,
  };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(pageSrc, win);
  const task = {
    kind: 'serp',
    token: 't',
    trusted,
    plan: [],
    pick: true,
    keywords: [],
    rankWeights: [1],
    guard: { adClick: [], adAttributes: [], neverFollow: [], blocked: [], engineSkips: [], captcha: { urlPatterns: [], textPatterns: [] } },
  };
  return win.__elsewise.run(task).then(() => ({ sent, assigned, checks, picked: sent.find((m) => m.type === 'page-done')?.result.picked }));
}

test('link picking skips local-network links', async () => {
  const lan = ['http://192.168.1.1/', 'http://localhost:3000/', 'http://0x7f.1/', 'http://router/', 'http://[::1]/', 'https://example.com:8443/'];
  const none = await runPage(lan.map((u) => anchor(u)), () => ({ action: 'none' }));
  assert.equal(none.picked, undefined);
  const some = await runPage([...lan.map((u) => anchor(u)), anchor('https://example.com/page')], () => ({ action: 'none' }));
  assert.equal(some.picked.url, 'https://example.com/page');
});

test('the page script refuses to go to a local-network address it is sent', async () => {
  const bad = await runPage([anchor('https://example.com/page')], () => ({ action: 'go', url: 'http://192.168.0.1/' }));
  assert.deepEqual(bad.assigned, []);
  const good = await runPage([anchor('https://example.com/page')], () => ({ action: 'go', url: 'https://example.com/page' }));
  assert.deepEqual(good.assigned, ['https://example.com/page']);
});

test('checkClick: only the approved link itself, uncovered and unchanged, passes', async () => {
  const url = 'https://example.com/page';
  const link = anchor(url);
  const ok = await runPage([link], () => ({ action: 'click', url }), { trusted: true });
  assert.deepEqual(ok.checks.map((c) => ({ ...c })), [{ ok: true, href: url, url }]);

  // Something put on top of the link after the first look.
  const l1 = anchor(url);
  let n = 0;
  const covered = await runPage([l1], () => ({ action: 'click', url }), { trusted: true, hitAt: () => (n++ === 0 ? l1 : { tagName: 'DIV' }) });
  assert.equal(covered.checks[0].ok, false);

  // A frame slid over it.
  const l2 = anchor(url);
  let m = 0;
  const framed = await runPage([l2], () => ({ action: 'click', url }), { trusted: true, hitAt: () => (m++ === 0 ? l2 : { tagName: 'IFRAME' }) });
  assert.equal(framed.checks[0].ok, false);

  // The link's address was changed after it was approved.
  const l3 = anchor(url);
  const swapped = await runPage([l3], () => ({ action: 'click', url }), { trusted: true, hitAt: () => l3, beforeCheck: () => (l3.href = 'https://example.org/elsewhere') });
  assert.equal(swapped.checks[0].ok, false);
  // Each failed click then went the normal way, to the approved address only.
  for (const r of [ok, covered, framed, swapped]) assert.deepEqual(r.assigned, [url]);
});

// --------------------------------------------------------- #3 trusted click
test('a link click is not pressed when the target check fails', async () => {
  fresh();
  const box = { x: 100, y: 100, w: 200, h: 30 };
  const view = { w: 1200, h: 800 };
  const url = 'https://example.com/page';
  const pressed = () => inputs.filter(([m, t]) => m === 'Input.dispatchMouseEvent' && t === 'mousePressed').length;
  const cases = [
    [() => ({ ok: false }), false],
    [() => null, false],
    [() => Promise.reject(new Error('page gone')), false],
    [() => ({ ok: true, href: url, url: 'https://example.com/other' }), false],
    [() => ({ ok: true, href: 'http://192.168.0.1/', url }), false],
    [() => ({ ok: true, href: url, url }), true],
  ];
  for (const [check, press] of cases) {
    inputs.length = 0;
    ti.setTargetCheck(check);
    if (press) await ti.click(7, box, view, { link: url });
    else await assert.rejects(ti.click(7, box, view, { link: url }), /click target changed/);
    assert.equal(pressed(), press ? 1 : 0);
    assert.equal(inputs.filter(([, t]) => t === 'mouseReleased').length, press ? 1 : 0);
  }
  ti.setTargetCheck(null);
  await ti.detach(7);
});

test('the default target check asks the page script in the top frame of the noise tab', async () => {
  fresh();
  const box = { x: 100, y: 100, w: 200, h: 30 };
  await assert.rejects(ti.click(7, box, { w: 1200, h: 800 }, { link: 'https://example.com/' }), /click target changed/);
  const call = scripts.at(-1);
  assert.deepEqual(call.target, { tabId: 7, frameIds: [0] });
  assert.equal(call.args.length, 2);
  await ti.detach(7);
});

// ------------------------------------------------------------- #1 stale tab
test('isNoiseTab: the stored id only counts in the noise window', async () => {
  fresh();
  assert.equal(await nw.isNoiseTab(7), true);
  tabs.set(7, 5); // after a restart, id 7 is one of your tabs in another window
  assert.equal(await nw.isNoiseTab(7), false);
  tabs.delete(7); // or no such tab
  assert.equal(await nw.isNoiseTab(7), false);
  store.state.noise = { windowId: null, tabId: 7 };
  tabs.set(7, 1);
  assert.equal(await nw.isNoiseTab(7), false);
  assert.equal(await nw.isNoiseTab(null), false);
});

test('navigateNoise refuses a stale tab and a local-network address', async () => {
  fresh();
  assert.equal(await nw.navigateNoise(7, 'http://192.168.1.1/'), false);
  assert.equal(await nw.navigateNoise(7, 'https://example.com/'), true);
  tabs.set(7, 5);
  assert.equal(await nw.navigateNoise(7, 'https://example.com/'), false);
  assert.deepEqual(updates, [[7, 'https://example.com/']]);
  assert.equal(store.state.safety.blockedNavigations, 2);
});

test('browser start: the noise window is forgotten and a left-over session ends', async () => {
  const t0 = Date.now() - 10 * 3600e3;
  fresh({ session: { id: 's', kind: 'noise', personaId: 'p', personaName: 'P', tabId: 7, startedAt: t0, lastProgressAt: t0 + 5 * 60e3, visited: [] } });
  await engine.forgetNoiseWindow('browser restarted');
  assert.deepEqual(store.state.noise, { windowId: null, tabId: null });
  assert.equal(store.state.session, null);
  assert.deepEqual(updates, [], 'nothing was navigated (showIdle has no noise tab)');
  const minutes = Object.values(store.state.daily).reduce((a, d) => a + (d.minutes || 0), 0);
  assert.ok(minutes < 6, `only the session's active minutes count (${minutes})`);
  assert.ok(store.log.some((l) => /ended \(browser restarted\)/.test(l.text)));
});

test('the page script is not injected into a tab that only has the old id', async () => {
  fresh({ session: { id: 's', kind: 'noise', personaId: 'p', tabId: 7, step: 'read', awaitingPage: true, queries: ['q'], qi: 0, visited: [], startedAt: Date.now(), lastProgressAt: Date.now() } });
  tabs.set(7, 5);
  await engine.onTabComplete(7, 'https://example.com/');
  assert.deepEqual(scripts, []);
});

test('landing on a local-network address stops the session', async () => {
  fresh({ session: { id: 's', kind: 'noise', personaId: 'p', personaName: 'P', tabId: 7, startedAt: Date.now(), lastProgressAt: Date.now(), visited: [] } });
  await engine.onNoiseUrl(7, 'http://192.168.0.1/setup');
  assert.equal(store.state.session, null);
  assert.equal(store.state.safety.incidents.at(-1).kind, 'local-network address');
  assert.ok(!JSON.stringify(store.state.safety.incidents).includes('192.168'), 'the local address is not stored');
  assert.ok(updates.some(([id, u]) => id === 7 && /idle\.html$/.test(u)), 'the noise tab went back to the idle page');
});

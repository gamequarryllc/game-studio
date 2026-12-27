// Runs only inside the noise tab (the background injects it there and
// nowhere else). It reads the page like a person would: waits, scrolls,
// then reports which ordinary link it would open next. It never clicks ads.
// In real-input mode it asks the background for real wheel and
// click input on this tab (and reports where the search box is); otherwise
// it scrolls with script and the background navigates.
// SPDX-License-Identifier: GPL-3.0-or-later
/* global chrome, browser */
(() => {
  if (window.__elsewise) return;
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lower = (s) => String(s || '').toLowerCase();
  const has = (s, patterns) => patterns.some((p) => lower(s).includes(lower(p)));
  const norm = (s) => lower(s).normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

  // Security check: the noise tab only goes to the public web, never to
  // this computer or your local network. Same as engine/publicUrl.js (a
  // content script can't import it); tests/security.test.mjs keeps them equal.
  // BEGIN isPublicWebUrl
  function isPublicWebUrl(url) {
    let u;
    try {
      u = new URL(String(url));
    } catch {
      return false;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    if (u.port !== '' && u.port !== '80' && u.port !== '443') return false;
    const host = u.hostname.toLowerCase().replace(/\.+$/, '');
    if (!host || host.startsWith('[') || host.includes(':')) return false;
    if (/^[0-9.]+$/.test(host)) return false;
    if (!host.includes('.')) return false;
    const local = ['localhost', 'local', 'internal', 'lan', 'home.arpa', 'intranet', 'corp', 'home', 'private', 'localdomain'];
    if (local.some((s) => host === s || host.endsWith(`.${s}`))) return false;
    return true;
  }
  // END isPublicWebUrl

  function blocked(text, terms) {
    const t = ' ' + norm(text) + ' ';
    return terms.some((term) => t.includes(' ' + term));
  }

  function screens() {
    const h = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
    return Math.max(1, Math.round(h / Math.max(1, window.innerHeight)));
  }

  const view = () => ({ w: window.innerWidth, h: window.innerHeight });

  // Real input from the background (noise tab only). False if unavailable.
  // Real input only reaches a page a person could see. A hidden page
  // (minimized or covered window) getting keystrokes or clicks would be
  // impossible for a person, so the caller falls back to the normal way.
  const pageVisible = () => document.visibilityState === 'visible';
  // Tell the background as soon as the page is hidden or shown again, so
  // keys already on their way stop (runtime/trustedInput.js).
  const reportVisibility = () => {
    try {
      api.runtime.sendMessage({ type: 'visibility', hidden: !pageVisible() })?.catch?.(() => {});
    } catch {
      // the extension was reloaded; nothing to tell
    }
  };
  document.addEventListener('visibilitychange', reportVisibility);
  reportVisibility();

  async function input(op, args) {
    if (!pageVisible()) return false;
    try {
      // Never wait forever for the background: a pointer path takes a second
      // or two, so 15 s without an answer means it is stuck (the page then
      // goes on the normal way).
      const r = await Promise.race([api.runtime.sendMessage({ type: 'input', op, view: view(), ...args }), sleep(15000).then(() => null)]);
      return !!r?.ok;
    } catch {
      return false;
    }
  }

  // While reading, the pointer mostly rests, now and then moves near what the
  // eyes are on, and for some people runs along the line being read
  // (humanInput.js POINTER: the background plans the steps, this carries them
  // out). The eyes are taken to work down the visible page as time passes.
  function textBlocks() {
    return [...document.querySelectorAll('p, li, h2, h3, a, td')]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 30 && r.height > 8 && r.top > 0 && r.bottom < window.innerHeight);
  }

  // A visible block of text near where the eyes are (`at`: 0 top .. 1 bottom),
  // within the persona's usual distance of the pointer's target.
  function spotNear(at, tightness) {
    const blocks = textBlocks();
    if (!blocks.length) return null;
    const gazeY = window.innerHeight * (0.1 + 0.8 * at);
    const near = blocks.filter(({ r }) => Math.abs(r.top + r.height / 2 - gazeY) <= tightness);
    const pool = near.length ? near : blocks;
    const { r } = pool[Math.floor(Math.random() * pool.length)];
    return { x: r.left, y: r.top, w: Math.min(r.width, 400), h: Math.min(r.height, 40) };
  }

  async function pointerStep(step, tightness) {
    const end = Date.now() + step.ms;
    if (step.kind === 'examine') {
      const spot = spotNear(step.at, tightness);
      if (spot) await input('hover', { box: spot });
    } else if (step.kind === 'trace') {
      // Along one line: start near its left end, move right in a hop or two.
      const spot = spotNear(step.at, Math.min(tightness, 120));
      if (spot) {
        const h = Math.min(spot.h, 18);
        for (let i = 0, hops = 2 + Math.floor(Math.random() * 2); i < hops && Date.now() < end; i++) {
          await input('hover', { box: { x: spot.x + (spot.w * i) / hops, y: spot.y, w: Math.max(8, spot.w / hops / 2), h } });
        }
      }
    }
    await sleep(Math.max(0, end - Date.now()));
  }

  async function dwell(ms, trusted, steps, tightness) {
    if (!trusted) return sleep(ms);
    if (!steps?.length) return sleep(ms);
    const end = Date.now() + ms;
    for (const step of steps) {
      if (Date.now() >= end) break;
      await pointerStep({ ...step, ms: Math.min(step.ms, end - Date.now()) }, tightness);
    }
    await sleep(Math.max(0, end - Date.now()));
  }

  async function readPage(plan, trusted, pointer) {
    const tightness = pointer?.tightness || 200;
    for (const [i, step] of plan.entries()) {
      const steps = pointer?.steps?.[i];
      if (trusted && step.screen > 0) {
        const target = step.screen * window.innerHeight * (0.85 + Math.random() * 0.25);
        if (await input('wheel', { dy: target - window.scrollY })) {
          await dwell(step.seconds * 1000, true, steps, tightness);
          continue;
        }
        trusted = false; // fall back for the rest of this page
      }
      const target = step.screen * window.innerHeight * (0.85 + Math.random() * 0.25);
      // A page nobody can see (window minimized, or covered on Windows and
      // macOS) isn't scrolled: a person can't scroll what they can't see,
      // and the page can tell it's hidden. It just sits, like a background tab.
      if (step.screen > 0 && pageVisible()) {
        // Scroll in a few uneven steps, like a wheel or trackpad.
        const from = window.scrollY;
        const parts = 2 + Math.floor(Math.random() * 4);
        for (let i = 1; i <= parts; i++) {
          window.scrollTo({ top: from + ((target - from) * i) / parts, behavior: 'smooth' });
          await sleep(120 + Math.random() * 380);
        }
      }
      await dwell(step.seconds * 1000, trusted, steps, tightness);
    }
  }

  function inAdContainer(el, attrs) {
    let n = el;
    for (let i = 0; n && i < 8; i++, n = n.parentElement) {
      for (const a of attrs) {
        const [name, value] = a.replace(/"/g, '').split('=');
        if (n.hasAttribute?.(name) && (value == null || lower(n.getAttribute(name)) === lower(value))) return true;
      }
    }
    return false;
  }

  function inChrome(el) {
    return !!el.closest('nav, header, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"], form');
  }

  function visible(el) {
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  }

  // Some engines send result clicks through their own redirect: Bing's
  // /ck/a?...&u=a1<base64url target>, Google's /url?q=<target>. A person
  // clicks the redirect and lands on the target, so we keep the link as it
  // is for clicking but check and remember the real target.
  function linkTarget(href) {
    try {
      const u = new URL(href, location.href);
      if (/(^|\.)bing\.com$/.test(u.hostname) && u.pathname === '/ck/a') {
        const enc = u.searchParams.get('u') || '';
        if (!enc.startsWith('a1')) return null;
        const b64 = enc.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const t = new URL(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
        return t.protocol === 'https:' || t.protocol === 'http:' ? t : null;
      }
      if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url') {
        const t = new URL(u.searchParams.get('q') || u.searchParams.get('url') || '');
        return t.protocol === 'https:' || t.protocol === 'http:' ? t : null;
      }
      return u;
    } catch {
      return null;
    }
  }

  function candidates(task) {
    const g = task.guard;
    const out = [];
    const seen = new Set();
    const here = location.hostname;
    for (const a of document.querySelectorAll('a[href]')) {
      const url = linkTarget(a.href);
      if (!url || !isPublicWebUrl(url.href) || !isPublicWebUrl(a.href)) continue;
      const href = url.href;
      if (a.href !== href && has(a.href, g.adClick)) continue; // the redirect itself is an ad link
      const text = (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 200);
      if (text.length < 3 || !visible(a)) continue;
      if (a.target === '_blank' && (task.trusted || (task.kind === 'read' && url.hostname !== here))) continue;
      if (has(href, g.adClick) || inAdContainer(a, g.adAttributes) || lower(a.rel).includes('sponsored')) continue;
      if (has(href, g.neverFollow) || blocked(`${text} ${href}`, g.blocked)) continue;
      if (task.kind === 'serp') {
        if (has(url.hostname + url.pathname, g.engineSkips)) continue;
        if (seen.has(url.hostname)) continue;
        seen.add(url.hostname);
      } else {
        if (inChrome(a)) continue;
        if (url.hostname === here && url.pathname === location.pathname) continue;
        if (seen.has(href)) continue;
        seen.add(href);
      }
      out.push({ url: href, text, host: url.hostname, el: a });
    }
    return out;
  }

  function relevance(c, keywords) {
    const t = norm(`${c.text} ${c.url}`);
    return keywords.reduce((s, k) => s + (t.includes(k) ? 1 : 0), 0);
  }

  function pickWeighted(weights) {
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  }

  function choose(task) {
    const list = candidates(task);
    if (!list.length) return null;
    const keywords = (task.keywords || []).map(norm).filter((k) => k.length > 2);
    if (task.kind === 'serp' && task.onlyHosts) {
      // An account check: the first result on the site searched for, or none.
      const on = (h) => task.onlyHosts.some((x) => h === x || h.endsWith(`.${x}`));
      return list.find((c) => on(c.host)) || null;
    }
    if (task.kind === 'serp') {
      // Results in page order; relevant ones stay, then rank bias picks one.
      const relevant = list.filter((c) => relevance(c, keywords) > 0);
      const ranked = (relevant.length >= 3 ? relevant : list).slice(0, task.rankWeights.length);
      return ranked[pickWeighted(task.rankWeights.slice(0, ranked.length))];
    }
    const scored = list.map((c) => ({ c, s: relevance(c, keywords) + (c.host === location.hostname ? 0.5 : 0) }));
    const good = scored.filter((x) => x.s > 0);
    if (!good.length) return null;
    return good[pickWeighted(good.map((x) => x.s))].c;
  }

  function box(el) {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }

  // The link a real click is on its way to. The background asks again at the
  // click point just before pressing (checkClick), since the page has had a
  // second or more to move the link or put something over it.
  let pendingClick = null;

  function checkClick(x, y) {
    const p = pendingClick;
    if (!p || !p.el.isConnected || p.el.href !== p.href) return { ok: false };
    const hit = document.elementFromPoint(x, y);
    if (!hit || /^(IFRAME|FRAME|EMBED|OBJECT)$/.test(hit.tagName)) return { ok: false };
    if (!(hit === p.el || p.el.contains(hit))) return { ok: false };
    return { ok: true, href: p.el.href, url: p.url };
  }

  // Real-input mode: bring the approved link into view with the wheel, make
  // sure nothing else (an overlay, an ad) sits on top of it, then click it.
  async function clickLink(el, url) {
    if (!el || !el.isConnected || (el.href !== url && linkTarget(el.href)?.href !== url)) return false;
    for (let i = 0; i < 6; i++) {
      const r = el.getBoundingClientRect();
      if (r.top >= 60 && r.bottom <= window.innerHeight - 40) break;
      const dy = r.top - window.innerHeight * (0.3 + Math.random() * 0.3);
      if (!(await input('wheel', { dy }))) return false;
      await sleep(400 + Math.random() * 600);
    }
    const b = box(el);
    if (b.y < 0 || b.y + b.h > window.innerHeight) return false;
    const hit = document.elementFromPoint(b.x + b.w / 2, b.y + b.h / 2);
    if (!hit || !(hit === el || el.contains(hit) || hit.closest?.('a') === el)) return false;
    pendingClick = { el, href: el.href, url };
    try {
      return await input('click', { box: b });
    } finally {
      pendingClick = null;
    }
  }

  function findBox(selectors) {
    const ok = (el) => el && /^(INPUT|TEXTAREA)$/.test(el.tagName) && visible(el);
    if (ok(document.activeElement)) return document.activeElement;
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) if (ok(el)) return el;
    }
    return null;
  }

  function sampleAds(adPatterns) {
    const out = [];
    for (const a of document.querySelectorAll('a[href]')) {
      const href = a.href;
      if (!has(href, adPatterns)) continue;
      let domain = '';
      try {
        const u = new URL(href);
        const dest = u.searchParams.get('adurl') || u.searchParams.get('url') || u.searchParams.get('u');
        domain = dest ? new URL(dest).hostname : u.hostname;
      } catch {
        /* keep empty */
      }
      const img = a.querySelector('img[alt]');
      const text = (a.innerText || a.getAttribute('aria-label') || img?.alt || '').trim().slice(0, 120);
      if (text || domain) out.push({ text, domain });
      if (out.length >= 20) break;
    }
    return out;
  }

  function captcha(task) {
    const c = task.guard.captcha;
    if (has(location.href, c.urlPatterns)) return true;
    const body = lower(document.body?.innerText?.slice(0, 5000));
    return c.textPatterns.some((p) => body.includes(lower(p)));
  }

  function bytes() {
    try {
      let b = 0;
      for (const e of performance.getEntriesByType('navigation')) b += e.transferSize || 0;
      for (const e of performance.getEntriesByType('resource')) b += e.transferSize || 0;
      return b;
    } catch {
      return 0;
    }
  }

  function readTopics(cfg) {
    const host = location.hostname;
    const href = lower(location.href);
    if (has(href, cfg.signedOutHosts)) return { ok: false, status: 'signed_out', note: 'Not signed in' };
    if (!cfg.expectHosts.some((h) => host === h || host.endsWith('.' + h))) {
      return { ok: false, status: 'unexpected_page', note: `Landed on ${host}` };
    }
    const text = document.body?.innerText || '';
    const low = lower(text);
    const markerHit = cfg.pageMarkers.some((m) => low.includes(lower(m)));
    if (!markerHit) {
      if (cfg.signedOutText.some((m) => low.includes(lower(m)))) return { ok: false, status: 'signed_out', note: 'Not signed in' };
      return { ok: false, status: 'page_changed', note: 'The page no longer looks like the one this reader knows' };
    }
    const boiler = new Set(cfg.boilerplate.map(norm));
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const looksLikeTopic = (line) => {
      const n = norm(line);
      return n && n.length >= 3 && line.length <= 48 && /^[A-Za-z]/.test(line) && n.split(' ').length <= cfg.maxWords && !boiler.has(n);
    };
    const collect = (pick) => {
      const seen = new Set();
      const out = [];
      lines.forEach((line, i) => {
        const n = norm(line);
        if (out.length < 300 && !seen.has(n) && looksLikeTopic(line) && pick(i)) {
          seen.add(n);
          out.push(line);
        }
      });
      return out;
    };
    // Precise mode: on pages where every topic carries the same controls
    // (Google puts "Fewer like this" under each one), take only the line
    // right before them. If the controls are renamed, fall back to taking
    // every short line that isn't boilerplate.
    const markers = new Set((cfg.itemFollowedBy || []).map(norm));
    let topics = markers.size ? collect((i) => i + 1 < lines.length && [...markers].some((m) => norm(lines[i + 1]).startsWith(m))) : [];
    if (topics.length < cfg.minTopics) topics = collect(() => true);
    if (topics.length < cfg.minTopics) return { ok: false, status: 'page_changed', note: `Found only ${topics.length} topics` };
    return { ok: true, status: 'ok', topics };
  }

  // The article's headings and text, for the names it keeps mentioning
  // (engine/learn.js). Read once, kept only as a few names, never sent anywhere.
  function pageText() {
    const root = document.querySelector('article') || document.querySelector('main') || document.body;
    if (!root) return null;
    const headings = [...root.querySelectorAll('h1, h2, h3')].slice(0, 40).map((h) => (h.innerText || '').trim().slice(0, 120));
    return { headings, text: (root.innerText || '').slice(0, 30000) };
  }

  async function run(task) {
    let chosen = null;
    const result = { kind: task.kind, url: location.href, title: document.title.slice(0, 160), screens: screens() };
    try {
      if (task.kind === 'home') {
        await sleep(800 + Math.random() * 1700);
        if (captcha(task)) result.captcha = true;
        else {
          const el = pageVisible() ? findBox(task.box) : null;
          // On a results page the box may be scrolled out of view: wheel back up.
          if (el && el.getBoundingClientRect().top < 0) {
            await input('wheel', { dy: el.getBoundingClientRect().top - 120 });
            await sleep(500 + Math.random() * 600);
          }
          if (el) {
            result.box = box(el);
            result.view = view();
          }
        }
      } else if (task.kind === 'reader') {
        await sleep(task.waitSeconds * 1000);
        // Scroll to the end in steps so lazy lists load.
        for (let i = 1; i <= 6; i++) {
          window.scrollTo({ top: (document.documentElement.scrollHeight * i) / 6, behavior: 'smooth' });
          await sleep(700 + Math.random() * 500);
        }
        result.reader = readTopics(task.reader);
      } else {
        if (captcha(task)) {
          // Never try to solve or get around a bot check: stop and report.
          result.captcha = true;
        } else {
          await readPage(task.plan, task.trusted, task.pointer);
          result.ads = sampleAds(task.guard.adClick);
          if (task.kind === 'read') result.page = pageText();
          if (task.pick) {
            const c = choose(task);
            if (c) {
              chosen = c.el;
              result.picked = { url: c.url, text: c.text, host: c.host };
            }
          }
        }
      }
      result.bytes = bytes();
    } catch (e) {
      result.error = String(e?.message || e);
    }
    const next = await api.runtime.sendMessage({ type: 'page-done', token: task.token, result });
    if ((next?.action === 'go' || next?.action === 'click') && typeof next.url === 'string' && isPublicWebUrl(next.url)) {
      await sleep(300 + Math.random() * 900);
      if (next.action === 'click' && (await clickLink(chosen, next.url))) {
        await sleep(6000); // the click navigates; if it didn't, go the normal way
      }
      location.assign(next.url); // a normal navigation, so the referrer is natural
    }
  }

  window.__elsewise = { run, checkClick };
})();

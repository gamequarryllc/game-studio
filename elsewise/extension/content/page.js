// Runs only inside the noise tab (the background injects it there and
// nowhere else). It reads the page like a person would: waits, scrolls,
// then reports which ordinary link it would open next. It never types,
// never submits forms and never clicks ads.
// SPDX-License-Identifier: GPL-3.0-or-later
/* global chrome, browser */
(() => {
  if (window.__elsewise) return;
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const lower = (s) => String(s || '').toLowerCase();
  const has = (s, patterns) => patterns.some((p) => lower(s).includes(lower(p)));
  const norm = (s) => lower(s).normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

  function blocked(text, terms) {
    const t = ' ' + norm(text) + ' ';
    return terms.some((term) => t.includes(' ' + term));
  }

  function screens() {
    const h = Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight || 0);
    return Math.max(1, Math.round(h / Math.max(1, window.innerHeight)));
  }

  async function readPage(plan) {
    for (const step of plan) {
      const target = step.screen * window.innerHeight * (0.85 + Math.random() * 0.25);
      if (step.screen > 0) {
        // Scroll in a few uneven steps, like a wheel or trackpad.
        const from = window.scrollY;
        const parts = 2 + Math.floor(Math.random() * 4);
        for (let i = 1; i <= parts; i++) {
          window.scrollTo({ top: from + ((target - from) * i) / parts, behavior: 'smooth' });
          await sleep(120 + Math.random() * 380);
        }
      }
      await sleep(step.seconds * 1000);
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

  function candidates(task) {
    const g = task.guard;
    const out = [];
    const seen = new Set();
    const here = location.hostname;
    for (const a of document.querySelectorAll('a[href]')) {
      let url;
      try {
        url = new URL(a.href, location.href);
      } catch {
        continue;
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
      const href = url.href;
      const text = (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 200);
      if (text.length < 3 || !visible(a)) continue;
      if (a.target === '_blank' && task.kind === 'read' && url.hostname !== here) continue;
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
      out.push({ url: href, text, host: url.hostname });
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

  async function run(task) {
    const result = { kind: task.kind, url: location.href, title: document.title.slice(0, 160), screens: screens() };
    try {
      if (task.kind === 'reader') {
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
          await readPage(task.plan);
          result.ads = sampleAds(task.guard.adClick);
          if (task.pick) {
            const c = choose(task);
            if (c) result.picked = c;
          }
        }
      }
      result.bytes = bytes();
    } catch (e) {
      result.error = String(e?.message || e);
    }
    const next = await api.runtime.sendMessage({ type: 'page-done', token: task.token, result });
    if (next?.action === 'go' && typeof next.url === 'string' && /^https?:/.test(next.url)) {
      await sleep(300 + Math.random() * 900);
      location.assign(next.url); // a normal navigation, so the referrer is natural
    }
  }

  window.__elsewise = { run };
})();

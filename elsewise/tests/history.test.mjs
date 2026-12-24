import { test } from 'node:test';
import assert from 'node:assert/strict';

// A fake browser history, installed before the module loads (api.js reads globalThis.chrome).
const DAY = 864e5;
const now = Date.UTC(2026, 11, 6, 18);
const installedAt = now - 30 * DAY;
let rows = [];
globalThis.chrome = {
  history: {
    search: async ({ startTime, endTime }) => rows.filter((r) => r.lastVisitTime >= startTime && r.lastVisitTime <= endTime),
  },
};
const { measureUserStyle, OWN_MIN } = await import('../extension/runtime/history.js');

const g = (q, t) => ({ url: `https://www.google.com/search?q=${encodeURIComponent(q)}`, lastVisitTime: t, visitCount: 1 });

test('a full history from before install sets the pace; nothing after install is read', async () => {
  rows = [];
  for (let i = 0; i < 80; i++) rows.push(g(`thing ${i}`, installedAt - (i % 40) * DAY - 3600e3));
  for (let i = 0; i < 300; i++) rows.push(g(`later ${i}`, installedAt + DAY + i * 3600e3));
  const st = await measureUserStyle(installedAt, null, now, [], new Set());
  assert.equal(st.afterInstall, false);
  assert.ok(st.perDay > 1.5 && st.perDay < 2.5, `perDay ${st.perDay}`);
});

test('with little history, your own searches since install count and persona searches never do', async () => {
  rows = [];
  for (let i = 0; i < 10; i++) rows.push(g(`old ${i}`, installedAt - i * DAY));
  const noise = new Set();
  for (let d = 1; d < 30; d++) {
    rows.push(g(`mine ${d}`, installedAt + d * DAY));
    rows.push(g(`mine again ${d}`, installedAt + d * DAY + 3600e3));
    for (let k = 0; k < 5; k++) {
      const q = `persona search ${d} ${k}`;
      rows.push(g(q, installedAt + d * DAY + (k + 2) * 3600e3));
      noise.add(q);
    }
  }
  assert.ok(10 < OWN_MIN);
  const st = await measureUserStyle(installedAt, null, now, [], noise);
  assert.equal(st.afterInstall, true);
  // 10 old + 58 own over ~39 days: about 1.7 a day, not the 5 more a day the personas made.
  assert.ok(st.perDay > 1.2 && st.perDay < 2.4, `perDay ${st.perDay}`);
  // Too soon after install: no after-install pass yet.
  const early = await measureUserStyle(now - 3 * DAY, null, now, [], noise);
  assert.equal(early.afterInstall, false);
});

test('a re-read keeps what was measured and fills in only what was missing (round 29)', async () => {
  rows = [];
  // 20 searches before install, all older than Chrome's 90 days by the re-read: none left.
  const prev = { n: 20, oneWord: 0.8, lower: 1, capFirst: 0, question: 0, meanWords: 1.3, repeat: 0.1, perDay: 0.4, dispersion: 2, fix: 0.05, single: 0.7, hours: Array(24).fill(1 / 24), searchHours: null, topics: ['personal-finance'], activity: { minutesPerDay: 30 }, afterInstall: false, v: 9, at: now - 31 * DAY };
  const st = await measureUserStyle(now - 120 * DAY, prev, now, [], new Set());
  assert.equal(st.perDay, 0.4); // a quiet spell is not the 3-a-day default
  assert.equal(st.meanWords, 1.3);
  assert.deepEqual(st.topics, ['personal-finance']);
  assert.equal(st.hours, prev.hours);
  assert.equal(st.at, now);
  // Plenty of own searches later: the measured style still stands.
  for (let i = 0; i < 14; i++) rows.push(g(`how to fix ${i} thing`, now - i * 5 * DAY));
  const st2 = await measureUserStyle(now - 120 * DAY, prev, now, [], new Set());
  assert.equal(st2.afterInstall, true);
  assert.equal(st2.meanWords, 1.3);
  assert.equal(st2.perDay, 0.4);
  // Nothing measured at install (a fresh browser): the re-read fills it in.
  const empty = { n: 0, perDay: 0, dispersion: null, fix: null, single: null, hours: null, searchHours: null, topics: [], activity: null, afterInstall: false, v: 9, at: now - 31 * DAY };
  const st3 = await measureUserStyle(now - 120 * DAY, empty, now, [], new Set());
  assert.ok(st3.perDay > 0);
  assert.ok(st3.meanWords > 3);
});

test('results opened per search (CLICKS) from pages after each search; typed addresses and search pages are not results', async () => {
  rows = [];
  for (let i = 0; i < 40; i++) {
    const t = installedAt - 10 * DAY + i * 3 * 3600e3;
    rows.push(g(`thing ${i}`, t));
    if (i % 2) rows.push({ url: `https://site${i}.example/page`, lastVisitTime: t + 20000, visitCount: 1, typedCount: 0 });
    rows.push({ url: 'https://mail.example/inbox', lastVisitTime: t + 40000 + i, visitCount: 1, typedCount: 3 }); // typed: not a result
    rows.push({ url: 'https://www.google.com/', lastVisitTime: t + 50000, visitCount: 1 }); // the engine's home page
  }
  const st = await measureUserStyle(installedAt, null, now, [], new Set());
  assert.equal(st.clicks.n, 40);
  assert.deepEqual(st.clicks.shares, [0.5, 0.5, 0, 0]);
  // After install the pages can't be told apart from persona pages: not measured.
  rows = rows.map((r) => ({ ...r, lastVisitTime: r.lastVisitTime + 20 * DAY }));
  for (let i = 0; i < 40; i++) rows.push(g(`mine ${i}`, installedAt + DAY + i * 3600e3));
  const after = await measureUserStyle(installedAt, null, now, [], new Set());
  assert.equal(after.afterInstall, true);
  assert.equal(after.clicks, null);
});

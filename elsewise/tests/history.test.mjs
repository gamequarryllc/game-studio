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

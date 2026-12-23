import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUDGET, ownActivity, dailyMinutes, dayMinutes, minutesAllowStart } from '../extension/engine/budget.js';

const DAY = 864e5;
const MIN = 60000;

test('own activity: sessions split by 30-minute pauses, last page counts a minute', () => {
  const times = [];
  for (let d = 1; d <= 10; d++) for (const h of [9, 20]) for (let k = 0; k < 3; k++) times.push(d * DAY + h * 3600000 + k * 5 * MIN);
  const a = ownActivity(times, 10);
  assert.equal(a.sessionsPerDay, 2);
  assert.ok(Math.abs(a.minutesPerDay - 22) < 1e-9); // 2 sessions x (10 + 1) min
  assert.equal(ownActivity(times.slice(0, 9 * 3), 10), null, 'nine sessions is too little to size a budget');
});

test('daily minutes grow like the search volume and fall back to a population figure', () => {
  const t0 = Date.parse('2026-01-01');
  assert.equal(dailyMinutes('natural', 30, t0, t0), 30);
  assert.equal(dailyMinutes('natural', 30, t0, t0 + 90 * DAY), 60);
  assert.equal(dailyMinutes('natural', 0, t0, t0), BUDGET.fallbackMinutes);
  assert.equal(dailyMinutes('max', 30, t0, t0), null);
  assert.equal(dayMinutes(60, 4, 2), 120, 'busy day');
  assert.equal(dayMinutes(60, 0, 2), 0, 'a day off is off in time too');
  assert.ok(minutesAllowStart(10, 20) && !minutesAllowStart(20, 20) && minutesAllowStart(999, null));
});

test('a simulated 90 days never runs over the budget by more than the session already going', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'budget-'));
  const style = { n: 200, oneWord: 0.3, lower: 0.9, meanWords: 2.4, repeat: 0.1, perDay: 6, dispersion: 3, fix: 0.06, single: 0.72, topics: [], activity: { minutesPerDay: 4, sessionsPerDay: 1 } };
  writeFileSync(join(dir, 'style.json'), JSON.stringify(style));
  execFileSync(process.execPath, [join(here, '..', 'analysis', 'harness', 'simulate.mjs'), '--installs', '1', '--days', '90', '--seed', '3', '--user-style', join(dir, 'style.json'), '--out', join(dir, 'p.jsonl'), '--stats-out', join(dir, 's.json')], { env: { ...process.env, TZ: 'America/New_York' } });
  const days = JSON.parse(readFileSync(join(dir, 's.json'), 'utf8'));
  assert.equal(days.length, 90);
  const capped = days.filter((d) => d.usedMin >= d.minutes && d.minutes > 0);
  assert.ok(capped.length > 0, 'a 4-minute budget should bind on some days');
  // Only the session that started under the budget may run past it.
  for (const d of days) assert.ok(d.usedMin - d.lastMin < d.minutes + 1e-9, `day ran ${d.usedMin.toFixed(1)} min (last session ${d.lastMin.toFixed(1)}) against ${d.minutes.toFixed(1)}`);
});

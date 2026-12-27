import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generatePersona, evolvePersona } from '../extension/engine/personas.js';
import { makeRng } from '../extension/engine/rng.js';
import { journey, planRows, drift, skipReason, countdown, attention } from '../extension/ui/overview.js';
import { loadData } from './helpers.mjs';

const data = loadData();
const DAY = 864e5;
const now = Date.UTC(2026, 11, 8, 15);

test('journey: warm-up is "now" with its day count; later steps are dated', () => {
  const day0 = now - 2 * DAY;
  const j = journey({ state: { ramp: { start: day0, days: 18 } }, measurement: { baselineState: 'done', baseline: { google: { at: day0 } }, snapshots: [] }, now, firstReadAt: day0 + 7 * DAY });
  assert.deepEqual(j.steps.map((s) => s.state), ['done', 'now', 'later', 'later', 'later']);
  assert.equal(j.steps[1].progress, 'day 3 of 18');
  assert.equal(j.steps[4].at, day0 + 60 * DAY);
});

test('journey: before the day-0 picture, that is the current step', () => {
  const j = journey({ state: {}, measurement: { baselineState: 'pending', baseline: {}, snapshots: [] }, now });
  assert.equal(j.steps[0].state, 'now');
});

test('plan rows: ran, skipped with reason, planned, and the next slot', () => {
  const state = {
    personas: [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }],
    dayPlan: { items: [
      { personaId: 'a', at: now - 3 * 3600e3, done: true, outcome: 'ran' },
      { personaId: 'b', at: now - 2 * 3600e3, done: true, outcome: 'paused', heldBy: 'Battery low (20% or less)' },
      { personaId: 'a', at: now - 3600e3, done: true, outcome: 'budget' },
      { personaId: 'b', at: now + 3600e3, done: false },
      { personaId: 'a', at: now + 2 * 3600e3, done: false },
    ] },
  };
  const p = planRows({ state, now });
  assert.deepEqual(p.counts, { ran: 1, skipped: 2, planned: 2 });
  assert.equal(p.next.personaId, 'b');
  assert.equal(p.nextPersona.name, 'Bo');
  assert.match(p.rows[1].slots[0].reason, /battery low/);
  assert.equal(skipReason({ outcome: 'budget' }), "today's time budget was used up");
});

test('drift: a new persona starts near you and moves out over months', () => {
  const p = generatePersona(data, { now, seed: 3, userTopics: ['home-diy', 'cycling'] });
  const d0 = drift(p, data.topics, now);
  assert.ok(d0.from, 'names the interest of yours it started on');
  let t = now;
  const rng = makeRng(2);
  for (let i = 0; i < 90; i++) { t += DAY; evolvePersona(p, data, { now: t, rng, userTopics: ['home-diy', 'cycling'] }); }
  const d90 = drift(p, data.topics, t);
  assert.ok(d0.position < 0.34, `starts close (${d0.position})`);
  assert.ok(d90.position > d0.position, `moves away (${d0.position} -> ${d90.position})`);
});

test('countdown reads naturally', () => {
  assert.equal(countdown(42 * 60e3), '42 min');
  assert.equal(countdown(190 * 60e3), '3 h 10 min');
  assert.equal(countdown(120 * 60e3), '2 h');
});

test('journey: the first check counts as done once a weekly read exists, whatever the next read date', () => {
  const day0 = now - 60 * DAY;
  const j = journey({ state: { ramp: { start: day0, days: 18 } }, measurement: { baselineState: 'done', baseline: { google: { at: day0 } }, snapshots: [{ ok: true, at: day0 + 7 * DAY }] }, now, firstReadAt: now + 3 * DAY });
  assert.deepEqual(j.steps.map((s) => s.state), ['done', 'done', 'done', 'done', 'done']);
  assert.equal(j.steps[2].at, day0 + 7 * DAY);
});

test('attention: signed-out reader and missing app need the user; a recent bot check is explained', () => {
  const readers = [{ id: 'google', label: 'Google My Ad Center' }, { id: 'meta', label: 'Meta ad preferences' }];
  const a = attention({ state: { conditions: {}, backoff: { bing: now + 3600e3 } }, measurement: { readerStatus: { google: { status: 'ok' }, meta: { status: 'signed_out' } }, captchas: [{ at: now - 3600e3, engine: 'bing' }] }, readers, now });
  assert.deepEqual(a.map((x) => [x.id, x.tone]), [['signin-meta', 'needs'], ['app', 'needs'], ['captcha', 'info']]);
  assert.match(a[2].title, /Bing/);
  const ok = attention({ state: { conditions: { native: true, at: now - 60e3 } }, measurement: { readerStatus: { google: { status: 'ok' }, meta: { status: 'ok' } }, captchas: [{ at: now - 5 * DAY, engine: 'bing' }] }, readers, now });
  assert.deepEqual(ok, []);
});

import { tomorrowAt, pausedTitle, firstWeekDay } from '../extension/ui/overview.js';

test('pause until tomorrow lands on 8 AM the next day', () => {
  const now = new Date(2026, 11, 6, 22, 30).getTime();
  const t = new Date(tomorrowAt(now));
  assert.equal(t.getDate(), 7); assert.equal(t.getHours(), 8); assert.equal(t.getMinutes(), 0);
});

test('paused title says tomorrow or a date when the pause crosses midnight', () => {
  const now = new Date(2026, 11, 6, 10, 0).getTime();
  assert.match(pausedTitle(now + 3600000, now), /^Paused until \d/);
  assert.match(pausedTitle(tomorrowAt(now), now), /^Paused until tomorrow, /);
  assert.doesNotMatch(pausedTitle(now + 3 * 86400000, now), /tomorrow/);
});

test('first-week card shows days 1-7 only and hides once dismissed', () => {
  const t0 = new Date(2026, 11, 1, 9).getTime();
  assert.equal(firstWeekDay({ installedAt: t0, now: t0 + 1000 }), 1);
  assert.equal(firstWeekDay({ installedAt: t0, now: t0 + 6.5 * 86400000 }), 7);
  assert.equal(firstWeekDay({ installedAt: t0, now: t0 + 7.5 * 86400000 }), 0);
  assert.equal(firstWeekDay({ installedAt: t0, now: t0 + 1000, dismissed: true }), 0);
});

import { recap } from '../extension/ui/overview.js';

test('30-day recap waits two weeks, then sums the window and names who came and went', () => {
  const DAY = 86400000;
  const now = new Date(2026, 11, 13, 12).getTime();
  const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  assert.equal(recap({ state: { installedAt: now - 5 * DAY }, now }), null);
  const state = {
    installedAt: now - 60 * DAY,
    daily: { [iso(now - 2 * DAY)]: { sessions: 3, searches: 5, pages: 20, captchas: 1 }, [iso(now - 10 * DAY)]: { sessions: 2, searches: 4 }, [iso(now - 45 * DAY)]: { sessions: 9, searches: 9 } },
    personas: [{ name: 'Ana', createdAt: now - 60 * DAY }, { name: 'Ben', createdAt: now - 8 * DAY }],
    retired: [{ name: 'Cy', createdAt: now - 60 * DAY, retiredAt: now - 8 * DAY }, { name: 'Di', createdAt: now - 60 * DAY, retiredAt: now - 40 * DAY }],
  };
  const r = recap({ state, now });
  assert.equal(r.sessions, 5); assert.equal(r.searches, 9); assert.equal(r.captchas, 1); assert.equal(r.activeDays, 2); assert.equal(r.days, 30);
  assert.deepEqual(r.started, ['Ben']); assert.deepEqual(r.retired, ['Cy']);
});

import { badgeItems } from '../extension/ui/overview.js';

test('badge shows for sign-in needs, and for a lost app only if it was ever connected', () => {
  const now = Date.now();
  const readers = [{ id: 'google', label: 'Google ad settings' }];
  const signedOut = { readerStatus: { google: { status: 'signed_out' } }, captchas: [] };
  const fine = { readerStatus: { google: { status: 'ok' } }, captchas: [] };
  const never = { conditions: {} };
  const lost = { conditions: { native: false, at: now - 3600e3 } };
  const live = { conditions: { native: true, at: now } };
  assert.deepEqual(badgeItems(attention({ state: never, measurement: fine, readers, now }), never), [], 'never installed the app: no nagging');
  assert.deepEqual(badgeItems(attention({ state: lost, measurement: fine, readers, now }), lost).map((a) => a.id), ['app']);
  assert.deepEqual(badgeItems(attention({ state: live, measurement: signedOut, readers, now }), live).map((a) => a.id), ['signin-google']);
  assert.deepEqual(badgeItems(attention({ state: live, measurement: fine, readers, now }), live), []);
});

import { offGap } from '../extension/ui/overview.js';

test('off gap: counts whole missed days after a day that ran, 2 or more only', () => {
  const now = new Date('2026-12-23T15:00:00').getTime();
  assert.equal(offGap({ state: { daily: {} }, now }), 0);
  assert.equal(offGap({ state: { daily: { '2026-12-22': { sessions: 3 } } }, now }), 0);
  assert.equal(offGap({ state: { daily: { '2026-12-21': { sessions: 3 } } }, now }), 0);
  assert.equal(offGap({ state: { daily: { '2026-12-19': { sessions: 2 }, '2026-12-23': { sessions: 1 } } }, now }), 3);
  assert.equal(offGap({ state: { daily: { '2026-12-19': { sessions: 2 }, '2026-12-21': { sessions: 0 } } }, now }), 3);
  const att = attention({ state: { conditions: { native: true, at: now }, daily: { '2026-12-18': { sessions: 2 } } }, measurement: {}, readers: [], now });
  assert.equal(att.find((a) => a.id === 'gap')?.title, 'Nothing ran for 4 days');
});

import { thinStart } from '../extension/ui/overview.js';

test('thin start: shown in the first 30 days only when rate or interests are missing', () => {
  const now = new Date('2026-12-26T12:00:00').getTime();
  const installedAt = now - 3 * 86400000;
  assert.equal(thinStart({ state: { installedAt, userStyle: { perDay: 4, topics: ['a', 'b', 'c'] } }, now }), null);
  assert.equal(thinStart({ state: { installedAt, userStyle: null }, now }), null);
  const both = thinStart({ state: { installedAt, userStyle: { perDay: 0, topics: [] } }, now });
  assert.match(both.text, /about 3 searches a day/);
  assert.match(both.text, /found none/);
  const fewOnly = thinStart({ state: { installedAt, userStyle: { perDay: 2, topics: ['a'] } }, now });
  assert.doesNotMatch(fewOnly.text, /3 searches/);
  assert.equal(thinStart({ state: { installedAt: now - 40 * 86400000, userStyle: { perDay: 0, topics: [] } }, now }), null);
});

test('attention: a site the user said they do not use in this browser stops asking for sign-in', () => {
  const now = Date.now();
  const args = { state: { conditions: { native: true, at: now } }, measurement: { readerStatus: { google: { status: 'signed_out' }, meta: { status: 'signed_out' } } }, readers: [{ id: 'google', label: 'Google ad settings' }, { id: 'meta', label: 'Meta ad preferences' }], now };
  assert.deepEqual(attention(args).filter((a) => a.tone === 'needs').map((a) => a.reader), ['google', 'meta']);
  const left = attention({ ...args, skipReaders: ['meta'] }).filter((a) => a.tone === 'needs');
  assert.deepEqual(left.map((a) => a.reader), ['google']);
  assert.equal(badgeItems(attention({ ...args, skipReaders: ['google', 'meta'] }), args.state).length, 0);
});

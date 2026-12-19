// Local storage. Nothing here ever leaves the computer.
// The background worker owns 'state', 'log' and 'measurement'; the dashboard
// only writes 'settings' and sends messages for everything else.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { forgetLog, forgetRecent, forgetCaptchas } from './forget.js';

export const DEFAULT_SETTINGS = {
  enabled: true,
  watchMode: true, // noise window visible
  personaCount: 2, // 1 to 6; 2 passed the judges best (round 21 sweep, research/register.json persona-count)
  intensity: 'medium', // low | medium | high (sessions per day; internal)
  ageBand: '', // optional, stays on this computer: personas keep to your stage of life (round 7)
  volume: 'natural', // natural | more | max: searches grow from your own rate (red team round 5)
  // Off by default: with Chrome Sync on, history deletions also apply to the
  // synced copy in the Google account, which would mark exactly which
  // visits were noise (red team round 1, finding 1).
  cleanHistory: false,
  historyDefaultV2: true,
  personaDefaultV2: true,
  extraBlocked: [],
  pausedUntil: 0,
  adClicks: false, // v1: always off, the switch is disabled in the UI
  trustedInput: true, // real browser input in the noise tab (Chrome-based only); switch in Settings
  writer: true, // searches written by the background app's on-device model, when it has one (round 8)
};

export const INTENSITY = { low: 0.5, medium: 1, high: 1.5 };

export function emptyState() {
  return {
    version: 1,
    installedAt: Date.now(),
    personas: [],
    retired: [],
    dayPlan: null, // { date, items: [{ personaId, at, done }] }
    counters: null, // { date, searches: { [personaId]: n }, total }
    daily: {}, // { 'YYYY-MM-DD': { sessions, searches, pages, bytes, captchas } }
    session: null,
    written: { queue: {}, pending: {}, lastAsk: 0 }, // on-device writer (engine/written.js)
    writerStatus: null, // the background app's writer: { available, state, model, modelMb, progress }
    noise: { windowId: null, tabId: null },
    backoff: {}, // { engineId: untilTs }
    conditions: { native: false, at: 0 },
    safety: { blockedNavigations: 0, adLinksRefused: 0, guardrailSkips: 0, incidents: [] },
    lastActive: 0,
  };
}

export function emptyMeasurement() {
  return {
    baselineState: 'pending', // pending | done
    baseline: {}, // { readerId: { at, topics } }
    snapshots: [], // { readerId, at, ok, status, note, topics }
    readerStatus: {}, // { readerId: { status, note, at } }
    lastRun: {}, // { readerId: ts }
    corrections: {}, // { normalizedTopic: 'real' | 'noise' }
    adSamples: [], // { at, text, domain, personaId }
    captchas: [], // { at, engine, url }
  };
}

let chain = Promise.resolve();

/** Serialise read-modify-write on a storage key. */
export function update(key, fallback, fn) {
  const run = chain.then(async () => {
    const got = await api.storage.local.get(key);
    const value = got[key] ?? fallback();
    const result = await fn(value);
    await api.storage.local.set({ [key]: value });
    return result;
  });
  chain = run.catch(() => {});
  return run;
}

export async function read(key, fallback) {
  const got = await api.storage.local.get(key);
  return got[key] ?? fallback();
}

export async function getSettings() {
  const s = await read('settings', () => ({}));
  return { ...DEFAULT_SETTINGS, ...s, adClicks: false };
}

export const updateState = (fn) => update('state', emptyState, fn);
export const updateMeasurement = (fn) => update('measurement', emptyMeasurement, fn);

const LOG_MAX = 3000;

/** Append to the local activity log (also the M8 audit trail). */
export function log(entry) {
  return update('log', () => [], (list) => {
    list.push({ at: Date.now(), ...entry });
    if (list.length > LOG_MAX) list.splice(0, list.length - LOG_MAX);
  });
}

const HOUR = 3600000;

/**
 * At most once an hour: the activity log, page pictures, ads seen and
 * bot-check pages keep their detail for a week, then only totals (forget.js).
 * Lists are rewritten only when something is old enough to go.
 */
export async function forgetOld(now = Date.now()) {
  const { forgotAt = 0 } = await api.storage.local.get('forgotAt');
  if (now - forgotAt < HOUR && forgotAt <= now) return false;
  await api.storage.local.set({ forgotAt: now });
  const got = await api.storage.local.get(['log', 'thumbs', 'measurement']);
  const swap = (list, kept) => {
    if (kept !== list) list.splice(0, list.length, ...kept);
  };
  if (got.log && forgetLog(got.log, now) !== got.log) await update('log', () => [], (list) => swap(list, forgetLog(list, now)));
  if (got.thumbs && forgetRecent(got.thumbs, now) !== got.thumbs) await update('thumbs', () => [], (list) => swap(list, forgetRecent(list, now)));
  const m = got.measurement;
  if (m && (forgetRecent(m.adSamples, now) !== m.adSamples || forgetCaptchas(m.captchas, now) !== m.captchas)) {
    await updateMeasurement((x) => {
      if (Array.isArray(x.adSamples)) swap(x.adSamples, forgetRecent(x.adSamples, now));
      if (Array.isArray(x.captchas)) swap(x.captchas, forgetCaptchas(x.captchas, now));
    });
  }
  return true;
}

export function localDate(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function bumpDaily(state, field, by = 1) {
  const k = localDate();
  state.daily[k] = state.daily[k] || { sessions: 0, searches: 0, pages: 0, bytes: 0, captchas: 0 };
  state.daily[k][field] = (state.daily[k][field] || 0) + by;
  const keys = Object.keys(state.daily).sort();
  while (keys.length > 120) delete state.daily[keys.shift()];
}

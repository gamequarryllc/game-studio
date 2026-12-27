// Overview helpers: the plain-language picture of what Elsewise is doing.
// "Where you are" (warm-up and checkpoints), today's plan (what ran, what was
// skipped and why), how far each persona has drifted from you, and the
// safety record. Pure functions (no DOM) so they can be tested; dashboard.js
// draws them.
// SPDX-License-Identifier: GPL-3.0-or-later

import { interestRamp } from '../engine/personas.js';

const DAY = 86400000;
export const GOAL_DAY = 60;

/** Checkpoints from install to the day-60 goal check, each done / now / later. */
export function journey({ state, measurement, now = Date.now(), firstReadAt = null }) {
  const base = Object.values(measurement.baseline || {}).map((b) => b.at).filter(Boolean);
  const day0 = base.length ? Math.min(...base) : null;
  const r = state.ramp;
  const rampEnd = r ? r.start + r.days * DAY : null;
  const warmDay = r ? Math.min(r.days, Math.floor((now - r.start) / DAY) + 1) : null;
  const firstSnap = day0 ? (measurement.snapshots || []).filter((s) => s.ok && s.at - day0 >= 6 * DAY).sort((a, b) => a.at - b.at)[0] : null;
  const firstCheck = firstSnap ? firstSnap.at : firstReadAt;
  const goal = day0 ? day0 + GOAL_DAY * DAY : null;
  const steps = [
    { id: 'before', title: 'Before picture', text: 'Reads what Google and Meta think you like, once, before any noise.', at: day0, done: measurement.baselineState === 'done' },
    { id: 'warmup', title: 'Warm-up', text: 'Sessions grow from a quarter to full pace, so the change is gradual.', at: rampEnd != null && now >= rampEnd ? rampEnd : r?.start ?? null, done: rampEnd != null && now >= rampEnd, progress: warmDay != null ? `day ${warmDay} of ${r.days}` : null },
    { id: 'first', title: 'First check', text: 'Your ad profiles are read again and compared with the before picture.', at: firstCheck, done: !!firstSnap },
    { id: 'full', title: 'Full pace', text: 'About as much browsing as you do yourself, never more.', at: rampEnd, done: rampEnd != null && now >= rampEnd },
    { id: 'goal', title: `Goal check, day ${GOAL_DAY}`, text: 'Your real interests make up 30% or less of the profile.', at: goal, done: goal != null && now >= goal },
  ];
  // "Now" is the first step not done yet; the warm-up and the first check run side by side.
  const nowIdx = steps.findIndex((s) => !s.done);
  steps.forEach((s, i) => (s.state = s.done ? 'done' : i === nowIdx ? 'now' : 'later'));
  return { steps, warmDay, rampDays: r?.days ?? null, warming: r != null && now < rampEnd, day0 };
}

/** Why a planned slot didn't run, in plain words. */
export function skipReason(item) {
  switch (item.outcome) {
    case 'budget': return "today's time budget was used up";
    case 'volume': return "spreading today's searches out";
    case 'rest': return 'search engine resting after a bot check';
    case 'paused': return `paused: ${String(item.heldBy || 'paused').toLowerCase()}`;
    case 'missed': return 'computer asleep or browser closed';
    case 'none': return 'nothing fitting to search right then';
    default: return null;
  }
}

/** One row per persona with its slots for today: ran, skipped, planned, or done (outcome unknown). */
export function planRows({ state, now = Date.now() }) {
  const items = state.dayPlan?.items || [];
  const rows = state.personas.map((p, i) => ({ persona: p, index: i, slots: [] }));
  const byId = new Map(rows.map((r) => [r.persona.id, r]));
  const counts = { ran: 0, skipped: 0, planned: 0 };
  for (const it of items) {
    const row = byId.get(it.personaId);
    if (!row) continue;
    let kind;
    if (!it.done) kind = 'planned';
    else if (it.outcome === 'ran' || it.outcome === 'now') kind = 'ran';
    else if (it.outcome) kind = 'skipped';
    else kind = 'done';
    if (kind === 'ran' || kind === 'done') counts.ran++;
    else counts[kind]++;
    row.slots.push({ at: it.at, kind, reason: kind === 'skipped' ? skipReason(it) : null, held: !it.done && it.heldBy ? it.heldBy : null });
  }
  for (const r of rows) r.slots.sort((a, b) => a.at - b.at);
  const next = items.filter((i) => !i.done && i.at > now).sort((a, b) => a.at - b.at)[0] || null;
  return { rows, counts, next, nextPersona: next ? state.personas.find((p) => p.id === next.personaId) : null };
}

const DIST = { own: 0, near: 1, medium: 2, far: 3 };

/**
 * How far a persona has drifted from you, 0 (on your own interests) to 1
 * (only far interests): the weighted mean distance of what it is into right
 * now. Also the topic it started from and the next interest it picks up.
 */
export function drift(persona, topics, now = Date.now()) {
  const label = (id) => topics.find((t) => t.id === id)?.label || id;
  let w = 0;
  let d = 0;
  for (const it of persona.interests || []) {
    const r = interestRamp(it, now) * (it.weight ?? 1);
    if (r <= 0) continue;
    w += r;
    d += r * (DIST[it.tier] ?? DIST.medium);
  }
  const from = (persona.interests || []).find((it) => it.tier === 'own');
  const upcoming = (persona.interests || []).filter((it) => it.startAt && it.startAt > now).sort((a, b) => a.startAt - b.startAt)[0];
  return {
    position: w ? d / w / DIST.far : 0,
    from: from ? label(from.topicId) : null,
    next: upcoming ? { label: label(upcoming.topicId), inDays: Math.ceil((upcoming.startAt - now) / DAY) } : null,
  };
}

/** All-time safety record from stored counters. */
export function safetyRecord({ state, measurement }) {
  const sf = state.safety || {};
  return {
    adClicks: 0,
    tabsTouched: 0,
    refused: (sf.adLinksRefused || 0) + (sf.blockedNavigations || 0),
    botChecks: (measurement.captchas || []).length,
  };
}

/** "42 min", "3 h 10 min". */
export function countdown(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

/**
 * What changed in one ad profile since day 0, in four plain groups: your
 * day-0 topics still there, your day-0 topics gone, new topics a persona
 * caused (with its name), and other new topics (counted as probably yours).
 * labelOf(topic) gives the label from measure/metrics.js labelTopics.
 */
export function profileChanges({ baseTopics, nowTopics, labels, personas, matches, norm }) {
  const base = new Set(baseTopics.map(norm));
  const now = new Set(nowTopics.map(norm));
  const out = { kept: [], gone: [], fromPersona: [], other: [] };
  for (const t of baseTopics) (now.has(norm(t)) ? out.kept : out.gone).push(t);
  for (const { topic, label } of labels) {
    if (base.has(norm(topic))) continue;
    if (label === 'noise') {
      const p = personas.find((x) => matches(topic, x.injectedLabels || []));
      out.fromPersona.push({ topic, persona: p?.name || null });
    } else out.other.push(topic);
  }
  return out;
}

const ENGINE_NAMES = { google: 'Google', bing: 'Bing', duckduckgo: 'DuckDuckGo', ddg: 'DuckDuckGo', brave: 'Brave Search', yahoo: 'Yahoo' };

/**
 * Things the user should know about right now, most important first:
 * 'needs' (something only they can fix) or 'info' (an alarm explained, nothing
 * to do). Empty when all is well.
 */
export function attention({ state, measurement, readers, now = Date.now(), skipReaders = [] }) {
  const out = [];
  for (const r of readers) {
    const st = measurement.readerStatus?.[r.id];
    const site = r.label.split(' ')[0];
    if (st?.status === 'signed_out' && skipReaders.includes(r.id)) continue; // the user said they don't use this site in this browser
    if (st?.status === 'signed_out') out.push({ tone: 'needs', id: `signin-${r.id}`, reader: r.id, site, title: `Sign in to ${site} in this browser`, text: `Elsewise reads your ${site} ad profile to measure results, and you're signed out. Sign in as usual; it's read again at the next weekly check. The noise keeps running either way.` });
    else if (st && st.status !== 'ok') out.push({ tone: 'info', id: `reader-${r.id}`, title: `Couldn't read ${r.label}`, text: `${st.note ? `${st.note}. ` : ''}Results from it are hidden until it works again; the noise keeps running and it retries at the next weekly check.` });
  }
  const c = state.conditions || {};
  if (!c.native || now - c.at > 3 * 60000) out.push({ tone: 'needs', id: 'app', title: 'Background app not connected', text: "Without it, sessions only run while the browser is open, and Elsewise can't pause on low battery or during calls. Install it from the Elsewise folder with:", command: './install.sh' });
  const recent = (measurement.captchas || []).filter((x) => now - x.at < 2 * 86400000).sort((a, b) => b.at - a.at)[0];
  if (recent) {
    const name = ENGINE_NAMES[recent.engine] || 'A search engine';
    const until = state.backoff?.[recent.engine];
    out.push({ tone: 'info', id: 'captcha', title: `${name} showed a bot check`, text: `Elsewise stopped right away and never tries to solve one. ${until && until > now ? `It leaves ${name} alone until ${new Date(until).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.` : 'It rested that engine for a day.'} Nothing for you to do. If ${name} asks you to prove you're not a robot too, just answer it as usual.`, at: recent.at });
  }
  const thin = thinStart({ state, now });
  if (thin) out.push({ tone: 'info', id: 'thin', title: thin.title, text: thin.text });
  const gap = offGap({ state, now });
  if (gap) out.push({ tone: 'info', id: 'gap', title: `Nothing ran for ${gap} days`, text: "The computer or browser was probably off, or Elsewise was paused. Missed sessions are skipped on purpose, never made up in a burst, because a sudden pile of searches looks fake. It carries on with the rest of today's plan. Nothing for you to do." });
  return out;
}

/**
 * For a new browser or a light searcher: what Elsewise could and couldn't
 * learn from the history, in the first 30 days only. Null when the history
 * gave it both a search rate and a few of your interests.
 */
export function thinStart({ state, now = Date.now() }) {
  const st = state.userStyle;
  if (!st || !state.installedAt || now - state.installedAt > 30 * 86400000) return null;
  const noRate = !(st.perDay >= 0.5);
  const fewTopics = (st.topics || []).length < 3;
  if (!noRate && !fewTopics) return null;
  const parts = [];
  if (noRate) parts.push('Your browser history has almost no searches, so Elsewise starts at a modest default of about 3 searches a day instead of your own rate.');
  if (fewTopics) parts.push(`It found ${(st.topics || []).length ? 'only a few' : 'none'} of your interests, so personas start without a head start from yours and the before picture from Google and Meta matters more.`);
  parts.push('That is normal for a new browser or profile. It keeps learning from your own searches as you browse; nothing for you to do.');
  return { title: 'Starting with little history', text: parts.join(' ') };
}

/**
 * Whole days with no sessions before today, when that's 2 or more (a gap
 * the user may wonder about), else 0. Only counts gaps after a day that ran.
 */
export function offGap({ state, now = Date.now() }) {
  const DAY = 86400000;
  const day = (t) => { const d = new Date(t); d.setHours(12, 0, 0, 0); return d.getTime(); };
  const today = day(now);
  let last = 0;
  for (const [date, d] of Object.entries(state.daily || {})) {
    const t = day(new Date(`${date}T12:00:00`).getTime());
    if (d?.sessions && t < today && t > last) last = t;
  }
  if (!last) return 0;
  const missed = Math.round((today - last) / DAY) - 1;
  return missed >= 2 ? missed : 0;
}

/** Next morning at `hour` local time (for "Pause until tomorrow"). */
export function tomorrowAt(now = Date.now(), hour = 8) {
  const d = new Date(now);
  d.setDate(d.getDate() + 1);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

/** "Paused until 3:15 PM" today, "until tomorrow, 8:00 AM" otherwise. */
export function pausedTitle(until, now = Date.now()) {
  const t = new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const a = new Date(now); const b = new Date(until);
  if (a.toDateString() === b.toDateString()) return `Paused until ${t}`;
  a.setDate(a.getDate() + 1);
  if (a.toDateString() === b.toDateString()) return `Paused until tomorrow, ${t}`;
  return `Paused until ${b.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${t}`;
}

/** Day of the first week (1-7) while the "what's normal" card should show, else 0. */
export function firstWeekDay({ installedAt, now = Date.now(), dismissed = false }) {
  if (dismissed || !installedAt) return 0;
  const day = Math.floor((now - installedAt) / 86400000) + 1;
  return day >= 1 && day <= 7 ? day : 0;
}

/**
 * "Last 30 days" recap for people who have had Elsewise a while: what ran,
 * who came and went, bot checks. Null until the install is `minDays` old.
 */
export function recap({ state, now = Date.now(), days = 30, minDays = 14 }) {
  const DAY = 86400000;
  if (!state.installedAt || now - state.installedAt < minDays * DAY) return null;
  const from = now - days * DAY;
  const sum = { sessions: 0, searches: 0, pages: 0, bytes: 0, captchas: 0, activeDays: 0 };
  for (const [date, d] of Object.entries(state.daily || {})) {
    const t = new Date(`${date}T12:00:00`).getTime();
    if (!(t >= from && t <= now)) continue;
    for (const k of ['sessions', 'searches', 'pages', 'bytes', 'captchas']) sum[k] += d[k] || 0;
    if (d.sessions) sum.activeDays++;
  }
  const all = [...(state.personas || []), ...(state.retired || [])];
  const started = all.filter((p) => p.createdAt >= from && p.createdAt > state.installedAt + DAY).map((p) => p.name);
  const retired = (state.retired || []).filter((p) => p.retiredAt >= from).map((p) => p.name);
  return { days: Math.min(days, Math.floor((now - state.installedAt) / DAY)), ...sum, started, retired, current: (state.personas || []).map((p) => p.name) };
}

/**
 * What the toolbar badge should show: the 'needs' items from attention(),
 * except "app not connected" for people who never installed the app (Firefox
 * users, or a choice), so the badge doesn't nag forever. Empty = no badge.
 */
export function badgeItems(att, state) {
  const everConnected = !!state.conditions?.at;
  return att.filter((a) => a.tone === 'needs' && (a.id !== 'app' || everConnected));
}

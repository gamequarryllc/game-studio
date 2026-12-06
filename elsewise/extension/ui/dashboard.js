// Local dashboard. Reads extension storage directly; anything that changes
// the runner goes through a message to the background worker.
// Text from web pages is only ever set with textContent (never innerHTML).
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from '../runtime/api.js';
import { DEFAULT_SETTINGS, emptyState, emptyMeasurement, localDate } from '../runtime/store.js';
import { labelTopics, realInterestShare, profileDrift, adRelevance, trend } from '../measure/metrics.js';
import { normalize } from '../engine/text.js';
import { treeLayout, RINGS } from './tree.js';

const DONATE_URL = 'https://github.com/sponsors/'; // placeholder until a donation page exists
const DAY = 86400000;

// --------------------------------------------------------------- tiny DOM helper
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
const $ = (id) => document.getElementById(id);
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const ago = (ts) => {
  if (!ts) return 'never';
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const hrs = Math.round(m / 60);
  if (hrs < 36) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} days ago`;
};
const time = (ts) => new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

let data = null;
let S = null; // { settings, state, measurement, log }
let logFilter = 'all';
let actMode = 'stories';
let topicReader = null;

async function loadDataFiles() {
  const get = (n) => fetch(api.runtime.getURL(`data/${n}.json`)).then((r) => r.json());
  const [topics, arcs, readers, categories, population] = await Promise.all(['topics', 'arcs', 'readers', 'categories', 'population'].map(get));
  return { topics: topics.topics, arcs: arcs.arcs, readers: readers.readers, scheduleDays: readers.scheduleDays || 7, categories: categories.categories, ageBands: population.ageBands || [] };
}

async function loadAll() {
  const got = await api.storage.local.get(['settings', 'state', 'measurement', 'log', 'thumbs']);
  S = {
    settings: { ...DEFAULT_SETTINGS, ...(got.settings || {}) },
    state: got.state || emptyState(),
    measurement: got.measurement || emptyMeasurement(),
    log: got.log || [],
    thumbs: got.thumbs || [],
  };
}

async function saveSettings(patch) {
  const next = { ...S.settings, ...patch, adClicks: false };
  await api.storage.local.set({ settings: next });
}

const injected = () => {
  const set = new Set();
  for (const p of [...S.state.personas, ...S.state.retired]) (p.injectedLabels || []).forEach((l) => set.add(l));
  return [...set];
};

function latestOk(readerId) {
  return [...S.measurement.snapshots].reverse().find((s) => s.readerId === readerId && s.ok);
}

const MIN_COMPARE_DAYS = 6;

function headline() {
  // M1 on the first reader that has both a baseline and a later snapshot.
  for (const r of data.readers) {
    const base = S.measurement.baseline[r.id];
    const last = latestOk(r.id);
    // A read only hours after day 0 differs by the ad platform's own churn, not
    // by anything the personas did, so wait for the first weekly read.
    if (!base || !last || last.at - base.at < MIN_COMPARE_DAYS * DAY) continue;
    const baseShare = realInterestShare(labelTopics(base.topics, base.topics, injected(), S.measurement.corrections));
    const nowShare = realInterestShare(labelTopics(last.topics, base.topics, injected(), S.measurement.corrections));
    return { reader: r, base, last, baseShare, nowShare, drift: profileDrift(base.topics, last.topics) };
  }
  return null;
}

/** When the next weekly read (the first comparison) is due, or null. */
function nextReadAt() {
  const times = data.readers.filter((r) => S.measurement.baseline[r.id]).map((r) => (S.measurement.lastRun[r.id] || 0) + data.scheduleDays * DAY);
  return times.length ? Math.min(...times) : null;
}

const dateOnly = (ts) => new Date(ts).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

/** "Your starting point": what each ad profile thought of you on day 0. */
function startCard() {
  const m = S.measurement;
  if (m.baselineState !== 'done') {
    return [h('div', { class: 'label' }, 'Your starting point'), h('p', { style: 'margin:8px 0 0' }, 'Reading your ad profiles for the first time. This is the "before" picture every score is compared to.')];
  }
  const rows = data.readers.map((r) => {
    const b = m.baseline[r.id];
    const st = m.readerStatus[r.id];
    if (!b) {
      const why = st?.status === 'signed_out' ? `not read: sign in to ${r.label.split(' ')[0]} in this browser and it is read next time` : 'not read yet';
      return h('p', { style: 'margin:8px 0 0' }, h('strong', {}, `${r.label.split(' ')[0]}: `), h('span', { class: 'muted' }, why));
    }
    const shown = b.topics.slice(0, 8).join(', ');
    const more = b.topics.length > 8 ? `, and ${b.topics.length - 8} more` : '';
    return h('p', { style: 'margin:8px 0 0;line-height:1.5' }, h('strong', {}, `${r.label.split(' ')[0]} thinks you're into: `), `${shown}${more} (${b.topics.length} topics, ${dateOnly(b.at)})`);
  });
  const next = nextReadAt();
  return [
    h('div', { class: 'label' }, 'Your starting point · day 0'),
    ...rows,
    h('p', { class: 'muted', style: 'margin:10px 0 0' }, `Today this profile is 100% you. ${next ? `The first comparison is on ${dateOnly(next)}, ` : 'The first comparison comes '}after a week of noise; the goal is 30% or less (or half your starting share) by day 60.`),
  ];
}

function incidents() {
  return (S.state.safety?.blockedNavigations || 0) + (S.state.safety?.incidents?.length || 0);
}

// --------------------------------------------------------------- views
function renderStatus() {
  const now = Date.now();
  const st = S.state;
  const s = S.settings;
  const paused = !s.enabled || s.pausedUntil > now;
  const c = st.conditions || {};
  const fresh = c.native && now - c.at < 3 * 60000;
  const reasons = fresh ? [c.onBattery && 'Battery low (20% or less)', c.metered && 'Metered connection', c.cpuHigh && 'Computer is busy', c.fullscreen && 'A full-screen app is open', c.inCall && 'Microphone in use (call?)'].filter(Boolean) : [];
  const baselinePending = S.measurement.baselineState !== 'done';

  let tone = 'ok';
  let title;
  let body;
  if (!s.enabled) {
    tone = 'warn';
    title = 'Turned off';
    body = 'No noise is being made. Turn it back on whenever you like.';
  } else if (s.pausedUntil > now) {
    tone = 'warn';
    title = `Paused until ${new Date(s.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    body = 'It picks up on its own after that.';
  } else if (reasons.length) {
    tone = 'warn';
    title = `Resting: ${reasons[0].toLowerCase()}`;
    body = 'It resumes on its own when this clears.';
  } else if (baselinePending) {
    title = 'Taking your day-0 snapshot';
    body = 'Before any noise, Elsewise reads your Google and Meta ad profiles once in its own window. That is the "before" picture every score is compared to.';
  } else if (st.session) {
    title = st.session.kind === 'measure' ? 'Reading your ad profiles' : 'Making noise';
    body = `A persona is browsing in the separate Elsewise window${s.watchMode ? ' (you can watch it)' : ' (hidden)'}. Your own tabs are never read or touched.`;
  } else {
    title = 'Running';
    const next = st.dayPlan?.items?.find((i) => !i.done && i.at > now);
    const p = next && st.personas.find((x) => x.id === next.personaId);
    // Say why the rest of the day is quiet: the day's budget (sized from your
    // own use, engine/volume.js and engine/budget.js) or simply no slots left.
    const c = st.counters?.date === localDate() ? st.counters : null;
    const spent = c && ((c.budget != null && c.total >= c.budget) || (c.minutes != null && (c.minutesUsed || 0) >= c.minutes));
    const at = next && new Date(next.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    body = spent
      ? `Between sessions. Today's noise budget is used up (it is sized from your own browsing), so the rest of today stays quiet${next ? ` (planned slots like ${p?.name ?? 'a persona'}'s at ${at} are skipped)` : ''}. A new plan is made at midnight.`
      : next ? `Between sessions. Next: ${p?.name ?? 'a persona'} at ${at}.` : 'Between sessions. Today\'s sessions are done; a new plan is made at midnight.';
    const r = st.ramp;
    if (r && now < r.start + r.days * DAY) body += ` Warming up: day ${Math.floor((now - r.start) / DAY) + 1} of ${r.days}, so there are fewer sessions for now (a profile that changes overnight stands out).`;
  }
  fill($('st-line'), h('span', { class: `dot ${tone === 'ok' ? 'live' : 'warn'}` }), h('span', { class: tone === 'ok' ? '' : 'warn' }, paused || reasons.length ? 'Paused' : 'Running'));
  $('st-title').textContent = title;
  $('st-body').textContent = body;
  $('st-main').textContent = paused ? 'Resume now' : 'Turn off';
  $('st-main').onclick = () => saveSettings(paused ? { enabled: true, pausedUntil: 0 } : { enabled: false });
  $('st-pause1h').onclick = () => saveSettings({ pausedUntil: Date.now() + 3600000 });

  const rule = (label, hit, known) => h('div', { style: 'display:flex;justify-content:space-between;align-items:center;font-size:14px;min-height:28px' }, h('span', {}, label), h('span', { class: `pill ${!known ? 'grey' : hit ? 'warn' : ''}` }, !known ? 'Needs app' : hit ? 'Paused' : 'OK'));
  fill(
    $('st-rules'),
    rule('Battery low (20% or less)', fresh && c.onBattery, fresh),
    rule('Metered connection', fresh && c.metered, fresh),
    rule('Computer is busy', fresh && c.cpuHigh, fresh),
    rule('Full-screen app or call', fresh && (c.fullscreen || c.inCall), fresh),
  );
  $('st-app').textContent = fresh ? 'Background app connected.' : 'Background app not connected. Install it to pause on battery and calls, and to run when the browser is closed.';

  const ses = st.session;
  const p = ses && st.personas.find((x) => x.id === ses.personaId);
  fill(
    $('st-active'),
    h('div', { class: 'avatar', style: p ? `background:${PALETTE[st.personas.indexOf(p) % PALETTE.length]}` : 'background:var(--rule-soft);color:var(--ink3)' }, p ? p.name.slice(0, 2).toUpperCase() : '··'),
    h('div', { class: 'grow' }, h('div', { class: 'label' }, ses ? 'Active now' : 'Idle'), h('div', { style: 'font-size:16px;font-weight:600;margin-top:2px' }, p ? `${p.name}, ${p.age}: ${ses.label}` : ses ? 'Measurement' : 'No session running'), h('div', { class: 'muted', style: 'margin-top:4px' }, lastLogLine())),
  );

  const today = st.daily?.[localDate()] || {};
  const mb = ((today.bytes || 0) / 1e6).toFixed(1);
  fill(
    $('st-stats'),
    stat('Pages read today', today.pages || 0, `across ${st.personas.length} personas`),
    stat('Searches today', today.searches || 0, 'capped at 15 per persona'),
    stat('Persona time today', `${Math.round(today.minutes || 0)} min`, timeNote(st)),
    stat('Ad clicks', 0, 'always off'),
    stat('Data used today', `${mb} MB`, 'by the noise window'),
  );

  fill($('st-start'), ...startCard());
  const hl = headline();
  const days = Math.max(0, Math.floor((now - (S.state.installedAt || now)) / DAY));
  const next = nextReadAt();
  const day0 = !hl && !baselinePending;
  fill(
    $('st-score'),
    h('div', { style: 'flex:1 1 260px' }, h('div', { class: 'label' }, `Is it working? · day ${days}`), h('div', { style: 'font-size:17px;margin-top:6px;line-height:1.45' }, hl ? `Your real interests are now ${pct(hl.nowShare)} of what ${hl.reader.label.split(' ')[0]} thinks you like, down from ${pct(hl.baseShare)} on day 0.` : baselinePending ? 'Waiting for the day-0 snapshot.' : `Day 0: your ad profile is 100% you. First comparison${next ? ` on ${dateOnly(next)}` : ' after a week'}.`)),
    h('div', { style: 'display:flex;gap:28px' }, scoreBit(hl ? pct(hl.nowShare) : day0 ? '100%' : '–', 'Real-interest share (M1)'), scoreBit(hl?.drift != null ? hl.drift.toFixed(2) : '–', 'Profile drift (M2)'), scoreBit(String(incidents()), 'Safety incidents (M8)')),
  );
}

// One activity budget (engine/budget.js): persona time next to your own, so
// nobody has to guess whether the noise is taking over the computer.
function timeNote(st) {
  const own = st.userStyle?.activity?.minutesPerDay;
  const c = st.counters?.date === localDate() ? st.counters : null;
  if (c?.minutes == null) return 'only the daily search caps apply';
  if (!own) return `today's budget about ${Math.round(c.minutes)} min, from typical use (yours isn't measured yet)`;
  return `today's budget about ${Math.round(c.minutes)} min; you browse about ${Math.round(own)} min a day`;
}

const stat = (label, v, note) => h('div', { class: 'stat' }, h('div', { class: 'muted' }, label), h('div', { class: 'v' }, String(v)), h('div', { class: 'muted', style: 'font-size:12px;margin-top:2px' }, note));
const scoreBit = (v, l) => h('div', {}, h('div', { class: 'big' }, v), h('div', { class: 'sub' }, l));

function lastLogLine() {
  const e = [...S.log].reverse().find((x) => ['search', 'page', 'measure'].includes(x.type));
  return e ? `${e.text} · ${ago(e.at)}` : 'Nothing yet.';
}

function renderPersonas() {
  const now = Date.now();
  const list = S.state.personas;
  if (!list.length) {
    fill($('persona-list'), h('div', { class: 'empty card' }, 'Personas are created on the first run (within a minute of installing).'));
  } else {
    fill(
      $('persona-list'),
      list.map((p, pi) => {
        const stages = ['broad', 'narrow', 'decision'];
        const si = p.arc ? stages.indexOf(p.arc.stage) : -1;
        const interests = [...p.interests].sort((a, b) => b.weight - a.weight).map((i) => data.topics.find((t) => t.id === i.topicId)?.label).filter(Boolean);
        return h(
          'div',
          { class: 'card', style: 'display:flex;flex-direction:column;gap:10px' },
          h('div', { style: 'display:flex;gap:12px;align-items:center' }, h('div', { class: 'avatar', style: `background:${PALETTE[pi % PALETTE.length]}` }, p.name.slice(0, 2).toUpperCase()), h('div', {}, h('div', { style: 'font-weight:600;font-size:16px' }, `${p.name}, ${p.age}`), h('div', { class: 'muted' }, `${p.lifeStage} · ${p.city}`))),
          h('div', {}, h('div', { class: 'label' }, 'Storyline'), h('div', { style: 'margin-top:4px' }, p.arc ? p.arc.label : 'Between storylines'), p.arc ? h('div', { class: 'stages', 'aria-label': `Stage: ${p.arc.stage}` }, stages.map((x, i) => h('span', { class: i < si ? 'done' : i === si ? 'now' : '', title: x }))) : null, p.arc ? h('div', { class: 'muted', style: 'margin-top:4px;font-size:12px' }, `${p.arc.stage} stage until ${new Date(p.arc.stageEndsAt).toLocaleDateString()}`) : null),
          h('div', {}, h('div', { class: 'label' }, 'Interests'), h('div', { class: 'chips' }, interests.slice(0, 8).map((t) => h('span', { class: 'chip' }, t)))),
          h('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, h('span', { class: 'muted', style: 'font-size:12px' }, `Retires in ${Math.max(0, Math.round((p.retireAt - now) / DAY))} days · awake ${fmtH(p.rhythm.wake)}–${fmtH(p.rhythm.sleep)}`), h('button', { class: 'btn small', type: 'button', onclick: () => api.runtime.sendMessage({ type: 'veto-persona', personaId: p.id }) }, 'Replace')),
        );
      }),
    );
  }
  renderTree();
  const r = S.state.retired.slice(-12).reverse();
  $('retired').textContent = r.length ? r.map((p) => `${p.name}, ${p.age}`).join(' · ') : 'None yet.';
}

function svg(tag, attrs = {}, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  for (const kid of kids) if (kid != null) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}

function renderTree() {
  const userTopics = S.state.userStyle?.topics || [];
  const { nodes, edges, size } = treeLayout({ personas: S.state.personas, topics: data.topics, userTopics, now: Date.now(), size: 760 });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const color = (n) => (n.kind === 'interest' ? PALETTE[n.persona % PALETTE.length] : n.kind === 'own' ? '#a8a294' : '#1a1916');
  const c = size / 2;
  const root = svg('svg', { viewBox: `0 0 ${size} ${size}`, width: '100%', style: 'max-width:760px;height:auto', role: 'img', 'aria-label': 'Tree of persona interests growing out from you' });
  for (const [name, r] of [['near', RINGS.near], ['medium', RINGS.medium], ['far', RINGS.far]]) {
    root.append(svg('circle', { cx: c, cy: c, r, fill: 'none', stroke: '#d9d4c8', 'stroke-dasharray': '2 6' }));
    root.append(svg('text', { x: c + 4, y: c - r - 4, 'font-size': 10, fill: '#6c675d', 'font-family': 'Plex Mono, monospace', 'letter-spacing': '.08em' }, name.toUpperCase()));
  }
  for (const e of edges) {
    const a = byId.get(e.from), b = byId.get(e.to);
    if (!a || !b) continue;
    const mx = (a.x + b.x) / 2 + (c - (a.x + b.x) / 2) * 0.15, my = (a.y + b.y) / 2 + (c - (a.y + b.y) / 2) * 0.15;
    root.append(svg('path', { d: `M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`, fill: 'none', stroke: color(b), 'stroke-opacity': b.started === false ? 0.25 : 0.55, 'stroke-width': e.kind === 'grown' ? 1.5 : 1, 'stroke-dasharray': b.started === false ? '4 4' : null }));
  }
  for (const n of nodes) {
    const g = svg('g', {});
    const title = n.kind === 'interest' ? `${n.personaName}: ${n.label} (${n.tier}${n.started ? `, ${Math.round(n.ramp * 100)}% grown in` : `, starts in ${n.startsIn} days`})` : n.label;
    g.append(svg('title', {}, title));
    g.append(svg('circle', { cx: n.x, cy: n.y, r: n.r, fill: n.started === false ? '#fbfaf6' : color(n), 'fill-opacity': n.kind === 'interest' ? 0.35 + 0.65 * (n.ramp || 0) : 1, stroke: color(n), 'stroke-dasharray': n.started === false ? '2 2' : null }));
    {
      const right = n.x >= c;
      g.append(svg('text', { x: n.x + (right ? n.r + 4 : -n.r - 4), y: n.y + 4, 'font-size': n.kind === 'you' ? 13 : 11, 'text-anchor': n.kind === 'you' ? 'middle' : right ? 'start' : 'end', fill: n.kind === 'you' ? '#fff' : '#47443d', 'font-weight': n.kind === 'you' ? 600 : 400 }, n.kind === 'you' ? '' : n.label));
    }
    root.append(g);
  }
  root.append(svg('text', { x: c, y: c + 4, 'font-size': 12, 'text-anchor': 'middle', fill: '#fff', 'font-weight': 600 }, 'You'));
  fill($('tree'), S.state.personas.length ? root : h('div', { class: 'muted' }, 'The tree appears once personas exist.'));
}

const fmtH = (x) => `${String(Math.floor(x) % 24).padStart(2, '0')}:${String(Math.round((x % 1) * 60)).padStart(2, '0')}`;

const LOG_TYPES = [['all', 'All'], ['search', 'Searches'], ['page', 'Pages'], ['persona', 'Personas'], ['measure', 'Measurement'], ['safety', 'Safety'], ['captcha', 'Bot checks']];

const ACT_MODES = [
  ['stories', 'Sessions', 'Each session as a little story: what the persona searched and the pages it read. Pictures are taken in the noise window and stay on this computer.'],
  ['ads', 'Ads it saw', 'Ads shown to the personas in the last 30 days, newest first. None were clicked. Over the weeks these should drift toward the personas\' interests.'],
  ['log', 'Full log', 'Every action the noise took, newest first. This is also the safety audit trail.'],
];
// Muted print colours; vermillion is kept for "live" state only.
const PALETTE = ['#2f6a4c', '#3346a8', '#8f3b6e', '#a2760f', '#1f7584', '#6b5b45'];

function renderActivity() {
  fill($('act-modes'), ACT_MODES.map(([id, label]) => h('button', { class: `btn small ${actMode === id ? 'pri' : ''}`, type: 'button', onclick: () => { actMode = id; renderActivity(); } }, label)));
  $('act-sub').textContent = ACT_MODES.find((m) => m[0] === actMode)[2];
  for (const id of ['stories', 'ads', 'log']) $(`act-${id}`).style.display = actMode === id ? '' : 'none';
  if (actMode === 'stories') return renderStories();
  if (actMode === 'ads') return renderAdWall();
  renderLog();
}

function personaInfo() {
  const all = [...S.state.personas, ...S.state.retired];
  return Object.fromEntries(all.map((p, i) => [p.id, { name: p.name, color: PALETTE[i % PALETTE.length] }]));
}

function renderStories() {
  const who = personaInfo();
  const sessions = new Map();
  for (const e of S.log) {
    if (!e.sessionId) continue;
    const s = sessions.get(e.sessionId) || { id: e.sessionId, at: e.at, personaId: e.personaId, label: '', steps: [] };
    if (e.type === 'session' && e.label) s.label = e.label;
    if (e.type === 'search') s.steps.push({ kind: 'search', at: e.at, text: e.query || e.text });
    sessions.set(e.sessionId, s);
  }
  for (const t of S.thumbs) {
    const s = sessions.get(t.sessionId) || { id: t.sessionId, at: t.at, personaId: t.personaId, label: '', steps: [] };
    s.steps.push({ kind: 'page', at: t.at, title: t.title, url: t.url, img: t.img, serp: t.kind === 'serp' });
    sessions.set(t.sessionId, s);
  }
  const list = [...sessions.values()].filter((s) => s.steps.length).sort((a, b) => b.at - a.at).slice(0, 25);
  if (!list.length) return fill($('act-stories'), h('div', { class: 'card empty' }, 'No sessions yet. Try "Run a session now" on the Status page.'));
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  fill(
    $('act-stories'),
    list.map((s) => {
      const p = who[s.personaId] || { name: 'A persona', color: '#6c675d' };
      const steps = s.steps.sort((a, b) => a.at - b.at);
      return h('div', { class: 'card story' },
        h('div', { class: 'story-head' },
          h('div', { class: 'avatar', style: `background:${p.color}` }, p.name.slice(0, 2).toUpperCase()),
          h('div', {}, h('div', { style: 'font-weight:600' }, `${p.name}${s.label ? ` · ${s.label}` : ''}`), h('div', { class: 'muted', style: 'font-size:13px' }, time(s.at)))),
        h('div', { class: 'story-steps' },
          steps.map((st) => st.kind === 'search'
            ? h('div', { class: 'step search' }, h('div', { class: 'q' }, st.text))
            : h('figure', { class: 'step page', title: st.url },
                st.img ? h('img', { src: st.img, alt: '', loading: 'lazy' }) : h('div', { class: 'noimg' }, host(st.url).slice(0, 1).toUpperCase()),
                h('figcaption', {}, h('div', { class: 'tt' }, st.serp ? 'Search results' : st.title || host(st.url)), h('div', { class: 'muted' }, host(st.url))))),
        ),
      );
    }),
  );
}

function renderAdWall() {
  const who = personaInfo();
  const since = Date.now() - 30 * DAY;
  const ads = S.measurement.adSamples.filter((a) => a.at >= since).reverse();
  const seen = new Set();
  const unique = ads.filter((a) => {
    const k = `${a.domain}|${a.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 120);
  if (!unique.length) return fill($('act-ads'), h('div', { class: 'card empty' }, 'No ads seen yet.'));
  fill(
    $('act-ads'),
    h('div', { class: 'adwall' },
      unique.map((a) => {
        const p = who[a.personaId] || { name: '', color: '#6c675d' };
        return h('div', { class: 'ad', style: `border-left:3px solid ${p.color}` }, h('div', { class: 'ad-dom' }, a.domain || 'ad'), h('div', { class: 'ad-text' }, a.text || '(image ad)'), h('div', { class: 'muted', style: 'font-size:12px;margin-top:auto' }, `${p.name ? `seen by ${p.name} · ` : ''}${time(a.at)}`));
      })),
  );
}

function renderLog() {
  fill($('log-filters'), LOG_TYPES.map(([id, label]) => h('button', { class: `btn small ${logFilter === id ? 'pri' : ''}`, type: 'button', onclick: () => { logFilter = id; renderLog(); } }, label)));
  const names = Object.fromEntries([...S.state.personas, ...S.state.retired].map((p) => [p.id, p.name]));
  const rows = [...S.log].reverse().filter((e) => logFilter === 'all' || e.type === logFilter || (logFilter === 'safety' && e.type === 'error')).slice(0, 400);
  if (!rows.length) return fill($('log-body'), h('tr', {}, h('td', { class: 'empty' }, 'Nothing here yet.')));
  fill(
    $('log-body'),
    rows.map((e) => h('tr', {}, h('td', { class: 't' }, time(e.at)), h('td', {}, h('span', { class: `pill ${e.type === 'captcha' || e.type === 'safety' || e.type === 'error' ? 'warn' : e.type === 'persona' ? 'violet' : 'grey'}` }, e.type)), h('td', {}, h('div', {}, e.text), e.url ? h('a', { href: e.url, target: '_blank', rel: 'noopener noreferrer' }, e.url) : null, e.personaId && names[e.personaId] && !String(e.text).includes(names[e.personaId]) ? h('div', { class: 'muted' }, names[e.personaId]) : null))),
  );
}

function renderMeasurement() {
  fill($('m-start'), ...startCard());
  // Day 0 can be retaken until noise has run on more than one day.
  const noiseDays = Object.entries(S.state.daily || {}).filter(([, d]) => d.sessions > 0).map(([k]) => k);
  $('m-retake').style.display = noiseDays.length === 0 || (noiseDays.length === 1 && noiseDays[0] === localDate()) ? '' : 'none';
  const m = S.measurement;
  const hl = headline();
  const week = Date.now() - 7 * DAY;
  const samples = m.adSamples.filter((s) => s.at >= week);
  const realTexts = Object.values(m.baseline).flatMap((b) => b.topics);
  const rel = adRelevance(samples, realTexts, injected(), data.categories);
  const searches7 = Object.entries(S.state.daily || {}).filter(([d]) => new Date(d).getTime() >= week - DAY).reduce((a, [, v]) => a + (v.searches || 0), 0);
  const capt7 = m.captchas.filter((c) => c.at >= week).length;
  const days = Object.values(S.state.daily || {});
  const avgMb = days.length ? days.reduce((a, d) => a + (d.bytes || 0), 0) / days.length / 1e6 : 0;
  fill(
    $('m-stats'),
    stat('M1 real-interest share', hl ? pct(hl.nowShare) : '–', hl ? `day 0: ${pct(hl.baseShare)} · target ≤30% or half` : 'needs day 0 + a later read'),
    stat('M2 profile drift', hl?.drift != null ? hl.drift.toFixed(2) : '–', 'target ≥0.5 by day 30'),
    stat('M3 ads matching you', rel.realShare != null ? pct(rel.realShare) : '–', `${rel.classified} of ${rel.samples} ads sorted (7 days)`),
    stat('M4 bot checks', `${capt7}`, `${searches7 ? ((capt7 / searches7) * 100).toFixed(1) : '0'} per 100 searches (7 days)`),
    stat('M7 data per day', `${avgMb < 10 ? avgMb.toFixed(1) : avgMb.toFixed(0)} MB`, 'budget under 1 GB'),
    stat('M8 safety incidents', String(incidents()), `${S.state.safety?.adLinksRefused || 0} ad links and ${S.state.safety?.guardrailSkips || 0} risky links refused`),
  );

  renderChart();

  fill(
    $('m-readers'),
    data.readers.map((r) => {
      const st = m.readerStatus[r.id];
      const base = m.baseline[r.id];
      const label = !st ? ['Not run yet', 'grey'] : st.status === 'ok' ? ['Working', ''] : st.status === 'signed_out' ? ['Not signed in', 'warn'] : ['Unavailable', 'warn'];
      return h('tr', {}, h('td', {}, r.label), h('td', {}, h('span', { class: `pill ${label[1]}` }, label[0]), st?.note && st.status !== 'ok' ? h('div', { class: 'muted', style: 'font-size:12px;margin-top:4px' }, `${st.note}. This metric is hidden until it works again; the noise keeps running.`) : null), h('td', {}, base ? `${new Date(base.at).toLocaleDateString()}${base.lateStart ? ' (taken after noise began)' : ''}` : '–'), h('td', {}, ago(m.lastRun[r.id])));
    }),
  );

  const pick = $('m-reader-pick');
  if (!topicReader) topicReader = data.readers[0].id;
  fill(pick, data.readers.map((r) => h('option', { value: r.id, selected: r.id === topicReader }, r.label)));
  pick.onchange = () => {
    topicReader = pick.value;
    renderMeasurement();
  };
  const last = latestOk(topicReader);
  const base = m.baseline[topicReader];
  if (!last) return fill($('m-topics'), h('tr', {}, h('td', { class: 'empty', colspan: 2 }, 'No topics read yet from this source.')));
  const labeled = labelTopics(last.topics, base?.topics || [], injected(), m.corrections);
  const tone = { real: '', 'probably-real': 'grey', noise: 'violet' };
  const words = { real: 'Yours (day 0)', 'probably-real': 'Probably yours', noise: 'Noise' };
  fill(
    $('m-topics'),
    labeled.slice(0, 150).map((x) => {
      const key = normalize(x.topic);
      const sel = h('select', { 'aria-label': `Label for ${x.topic}`, onchange: (ev) => api.runtime.sendMessage({ type: 'correct-label', topicKey: key, label: ev.target.value }) }, h('option', { value: 'auto', selected: !m.corrections[key] }, 'Automatic'), h('option', { value: 'real', selected: m.corrections[key] === 'real' }, 'Mine'), h('option', { value: 'noise', selected: m.corrections[key] === 'noise' }, 'Not mine'));
      return h('tr', {}, h('td', {}, x.topic), h('td', {}, h('div', { style: 'display:flex;gap:10px;align-items:center' }, h('span', { class: `pill ${tone[x.label]}` }, words[x.label]), sel)));
    }),
  );
}

function renderChart() {
  const m = S.measurement;
  const series = data.readers
    .map((r, i) => ({ r, color: i === 0 ? '#1a1916' : '#3346a8', pts: m.baseline[r.id] ? trend(m.snapshots.filter((s) => s.readerId === r.id), m.baseline[r.id].topics, injected(), m.corrections).filter((p) => p.m1 != null) : [] }))
    .filter((s) => s.pts.length >= 2);
  if (!series.length) return fill($('m-chart'), h('div', { class: 'empty' }, 'The line starts once there is a weekly read after the day-0 snapshot.'));
  const W = 760;
  const H = 220;
  const P = { l: 40, r: 16, t: 12, b: 28 };
  const t0 = Math.min(...series.flatMap((s) => s.pts.map((p) => p.at)));
  const t1 = Math.max(t0 + 7 * DAY, ...series.flatMap((s) => s.pts.map((p) => p.at)));
  const x = (t) => P.l + ((t - t0) / (t1 - t0)) * (W - P.l - P.r);
  const y = (v) => P.t + (1 - v) * (H - P.t - P.b);
  const ns = 'http://www.w3.org/2000/svg';
  const s = (tag, attrs, text) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text != null) el.textContent = text;
    return el;
  };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Real-interest share over time', width: '100%' });
  for (const v of [0, 0.3, 0.5, 1]) {
    svg.append(s('line', { x1: P.l, x2: W - P.r, y1: y(v), y2: y(v), stroke: v === 0.3 ? '#e2461b' : '#e8e4da', 'stroke-dasharray': v === 0.3 ? '4 4' : '' }));
    svg.append(s('text', { x: 4, y: y(v) + 4 }, `${v * 100}%`));
  }
  svg.append(s('text', { x: W - P.r - 70, y: y(0.3) - 6, fill: '#b3350f' }, 'target 30%'));
  for (const se of series) {
    svg.append(s('polyline', { points: se.pts.map((p) => `${x(p.at)},${y(p.m1)}`).join(' '), fill: 'none', stroke: se.color, 'stroke-width': 2.5 }));
    for (const p of se.pts) svg.append(s('circle', { cx: x(p.at), cy: y(p.m1), r: 3.5, fill: se.color }));
    const last = se.pts[se.pts.length - 1];
    svg.append(s('text', { x: Math.min(x(last.at) + 6, W - 120), y: y(last.m1) - 6, fill: se.color }, se.r.label.split(' ')[0]));
  }
  svg.append(s('text', { x: P.l, y: H - 6 }, new Date(t0).toLocaleDateString()));
  svg.append(s('text', { x: W - P.r - 70, y: H - 6 }, new Date(t1).toLocaleDateString()));
  fill($('m-chart'), svg);
}

function writerText(w) {
  if (!w || Date.now() - (w.at || 0) > 10 * 60000) return 'Needs the background app.';
  const size = w.modelMb ? ` (${(w.modelMb / 1000).toFixed(1)} GB download, once)` : '';
  const states = {
    ready: `Ready: ${w.model}.`,
    writing: `Writing searches now (${w.model}).`,
    not_downloaded: `Downloads ${w.model}${size} the first time it is needed.`,
    downloading: `Downloading ${w.model}: ${Math.round((w.progress || 0) * 100)}%.`,
    waiting_network: `Waiting for a non-metered connection to download ${w.model}${size}.`,
    waiting_battery: 'Waiting: battery low.',
    off: 'Turned off in the background app.',
    unavailable: 'No model for this computer yet; templates are used.',
    error: `Not working right now (${w.error || 'error'}); templates are used.`,
  };
  return states[w.state] || 'Starting.';
}

function renderSettings() {
  const s = S.settings;
  const toggle = (key, label, desc, opts = {}) =>
    h('div', { class: 'setting' }, h('div', {}, h('div', { style: 'font-weight:600' }, label), h('div', { class: 'd' }, desc)), h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!s[key], disabled: opts.disabled, 'aria-label': label, onchange: (e) => saveSettings({ [key]: e.target.checked }) }), h('span', {})));
  const select = (key, label, desc, options) =>
    h('div', { class: 'setting' }, h('div', {}, h('div', { style: 'font-weight:600' }, label), h('div', { class: 'd' }, desc)), h('select', { 'aria-label': label, onchange: (e) => saveSettings({ [key]: isNaN(+e.target.value) ? e.target.value : +e.target.value }) }, options.map(([v, l]) => h('option', { value: v, selected: String(s[key]) === String(v) }, l))));
  const words = h('input', { type: 'text', value: (s.extraBlocked || []).join(', '), placeholder: 'e.g. lottery, crypto', style: 'min-width:260px', 'aria-label': 'Extra blocked words' });
  fill(
    $('settings-card'),
    toggle('enabled', 'Make noise', 'The main switch.'),
    toggle('watchMode', 'Watch mode', 'Show the noise window so you can see it working. Turn off to keep it minimized.'),
    select('personaCount', 'Personas', 'How many storylines run at once. Changes take effect within a minute.', [[3, '3'], [4, '4'], [5, '5'], [6, '6']]),
    select('ageBand', 'Your age range (optional)', 'Personas are other versions of you, so they keep to your stage of life: your age range or the one next to it. Stays on this computer. Applies to new personas.', [['', 'Not set'], ...data.ageBands.map((b) => [b.id, b.id])]),
    select('volume', 'Noise volume', 'Natural starts at about your own search rate and grows to about 3 times it over 3 months. More noise shifts your ad profile faster, but it is also easier to spot: a sudden jump in searches stands out. Daily caps always apply.', [['natural', 'Natural (recommended)'], ['more', 'More (3 to 10 times your rate)'], ['max', 'Maximum (up to the daily caps from day one)']]),
    toggle('cleanHistory', 'Remove noise from my history', 'Off by default. Removes noise pages from your browser history after each session; pages you visited yourself are never removed. Warning: if Chrome Sync includes history, the deletions also reach your Google account and show exactly which visits were noise. Only turn this on if history sync is off.'),
    toggle('writer', 'On-device search writer', `${writerText(S.state.writerStatus)} A small language model in the background app writes the personas' searches so they read like a person's, not a template's. It runs on this computer at the lowest priority; it never sees your own searches. Without it, searches come from templates.`),
    toggle('adClicks', 'Ad clicks', 'Always off in this version. Elsewise never clicks ads.', { disabled: true }),
    // Real input: the "debugger" permission is granted at install; this switch turns it off.
    h('div', { class: 'setting' }, h('div', {}, h('div', { style: 'font-weight:600' }, 'Real input'), h('div', { class: 'd' }, 'Personas type searches, scroll with the wheel and click links with real browser input in their own tab, instead of script. It never moves your pointer or types into your windows. Chrome shows a "debugging this browser" bar while it runs; cancelling it switches back. Chrome-based browsers only. Same caps and bot-check stops as always.')), h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!s.trustedInput, disabled: !navigator.userAgent.includes('Chrome'), 'aria-label': 'Real input', onchange: async (e) => {
      await saveSettings({ trustedInput: e.target.checked });
    } }), h('span', {}))),
    h('div', { class: 'setting' }, h('div', {}, h('div', { style: 'font-weight:600' }, 'Extra blocked words'), h('div', { class: 'd' }, 'Comma-separated. No search is made and no link is opened if it contains one of these. Adult, illegal, violent, drug, gambling and sensitive personal topics are already blocked.')), h('div', { style: 'display:flex;gap:8px' }, words, h('button', { class: 'btn small', type: 'button', onclick: () => saveSettings({ extraBlocked: words.value.split(',').map((w) => w.trim()).filter(Boolean) }) }, 'Save'))),
    h('div', { class: 'setting' }, h('div', {}, h('div', { style: 'font-weight:600' }, 'Background app'), h('div', { class: 'd' }, S.state.conditions?.native && Date.now() - S.state.conditions.at < 180000 ? 'Connected. It can open your browser when it is closed and pause on battery, metered connections, high CPU, full-screen apps and calls.' : 'Not connected. See the install guide in the docs folder.'))),
  );
}

function renderAll() {
  renderStatus();
  renderPersonas();
  renderActivity();
  renderMeasurement();
  renderSettings();
}

function route() {
  const hash = (location.hash || '#status').slice(1);
  const view = ['status', 'personas', 'activity', 'measurement', 'settings'].includes(hash) ? hash : 'status';
  for (const a of document.querySelectorAll('a.tab[data-view]')) a.classList.toggle('on', a.dataset.view === view);
  for (const v of document.querySelectorAll('section.view')) v.classList.toggle('on', v.id === `view-${view}`);
  if (hash === 'welcome') $('welcome').classList.add('on');
}

async function exportData() {
  const got = await api.storage.local.get(null);
  const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), version: api.runtime.getManifest().version, ...got }, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `elsewise-export-${localDate()}.json` });
  document.body.append(a);
  a.click();
  a.remove();
}

async function main() {
  data = await loadDataFiles();
  $('ver').textContent = `v${api.runtime.getManifest().version} · GPL-3.0`;
  $('donate').href = DONATE_URL;
  $('w-ok').onclick = () => {
    $('welcome').classList.remove('on');
    location.hash = '#status';
  };
  $('st-run').onclick = async () => {
    $('st-run').disabled = true;
    const r = await api.runtime.sendMessage({ type: 'run-now' }).catch(() => null);
    $('st-run').textContent = r?.ok ? `Starting ${r.name}…` : r?.reason || 'Could not start';
    setTimeout(() => {
      $('st-run').disabled = false;
      $('st-run').textContent = 'Run a session now';
    }, 6000);
  };
  $('m-retake').onclick = async () => {
    const r = await api.runtime.sendMessage({ type: 'measure-now', retake: true });
    $('m-retake').textContent = r?.ok ? 'Retaking in the noise window…' : 'Busy, try in a minute';
  };
  $('m-run').onclick = async () => {
    const r = await api.runtime.sendMessage({ type: 'measure-now' });
    $('m-run').textContent = r?.ok ? 'Started' : 'Busy, try in a minute';
  };
  $('m-export').onclick = exportData;
  // Firefox may not grant site access at install; ask for it here.
  const all = { origins: ['<all_urls>'] };
  const checkPerm = async () => {
    const ok = await api.permissions.contains(all).catch(() => true);
    $('perm-banner').style.display = ok ? 'none' : 'block';
  };
  $('perm-grant').onclick = () => api.permissions.request(all).then(checkPerm);
  checkPerm();
  window.addEventListener('hashchange', route);
  await loadAll();
  route();
  renderAll();
  let pending = null;
  let settingsChanged = false;
  api.storage.onChanged.addListener((changes) => {
    if (changes.settings) settingsChanged = true;
    clearTimeout(pending);
    pending = setTimeout(async () => {
      await loadAll();
      renderStatus();
      renderPersonas();
      renderActivity();
      renderMeasurement();
      // Settings only redraw when they change, so typing is never interrupted.
      if (settingsChanged) renderSettings();
      settingsChanged = false;
    }, 400);
  });
  setInterval(() => renderStatus(), 30000);
}

main();

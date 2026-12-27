// Local dashboard. Reads extension storage directly; anything that changes
// the runner goes through a message to the background worker.
// Text from web pages is only ever set with textContent (never innerHTML).
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from '../runtime/api.js';
import { DEFAULT_SETTINGS, emptyState, emptyMeasurement, localDate } from '../runtime/store.js';
import { labelTopics, realInterestShare, profileDrift, adRelevance, trend } from '../measure/metrics.js';
import { normalize, labelMatches } from '../engine/text.js';
import { treeLayout, RINGS } from './tree.js';
import { journey, planRows, drift, safetyRecord, countdown, GOAL_DAY, profileChanges, attention, tomorrowAt, pausedTitle, firstWeekDay, recap } from './overview.js';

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
  const got = await api.storage.local.get(['settings', 'state', 'measurement', 'log', 'thumbs', 'uiPrefs']);
  S = {
    settings: { ...DEFAULT_SETTINGS, ...(got.settings || {}) },
    state: got.state || emptyState(),
    measurement: got.measurement || emptyMeasurement(),
    log: got.log || [],
    thumbs: got.thumbs || [],
    ui: got.uiPrefs || {}, // dashboard-only choices (e.g. first-week card dismissed); the engine never reads it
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
    h('p', { class: 'muted', style: 'margin:10px 0 0' }, headline() ? 'On day 0 this profile was 100% you. Everything below is compared with it; the goal is 30% or less (or half your starting share) by day 60.' : `Today this profile is 100% you. ${next ? `The first comparison is on ${dateOnly(next)}, ` : 'The first comparison comes '}after a week of noise; the goal is 30% or less (or half your starting share) by day 60.`),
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
    title = pausedTitle(s.pausedUntil, now);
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
    body = `A persona is browsing in the separate Elsewise window${s.watchMode ? ' (you can watch it)' : ' (hidden, which makes it slightly easier to spot)'}. Your own tabs are never read or touched.`;
  } else {
    title = 'Working as planned.';
    const next = st.dayPlan?.items?.find((i) => !i.done && i.at > now);
    const p = next && st.personas.find((x) => x.id === next.personaId);
    // Say why the rest of the day is quiet: the day's budget (sized from your
    // own use, engine/volume.js and engine/budget.js) or simply no slots left.
    const c = st.counters?.date === localDate() ? st.counters : null;
    const spent = c && ((c.budget != null && c.total >= c.budget) || (c.minutes != null && (c.minutesUsed || 0) >= c.minutes));
    const at = next && new Date(next.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    body = spent
      ? `Between sessions. Today's noise budget is used up (it is sized from your own browsing), so the rest of today stays quiet${next ? ` (planned slots like ${p?.name ?? 'a persona'}'s at ${at} are skipped)` : ''}. A new plan is made at midnight.`
      : next ? 'Between sessions. Today\'s plan is below.' : 'Between sessions. Today\'s sessions are done; a new plan is made at midnight.';
    const r = st.ramp;
    if (r && now < r.start + r.days * DAY) body += ` Warming up, day ${Math.floor((now - r.start) / DAY) + 1} of ${r.days}: a few short sessions a day for now, so your profile changes slowly, the way a real person's does. A sudden jump would stand out.`;
  }
  fill($('st-line'), h('span', { class: `dot ${tone === 'ok' ? 'live' : 'warn'}` }), h('span', { class: tone === 'ok' ? '' : 'warn' }, paused || reasons.length ? 'Paused' : 'Running'));
  $('st-title').textContent = title;
  $('st-body').textContent = body;
  $('st-main').textContent = paused ? 'Resume now' : 'Turn off';
  $('st-main').onclick = () => saveSettings(paused ? { enabled: true, pausedUntil: 0 } : { enabled: false });
  $('st-pause1h').onclick = () => saveSettings({ pausedUntil: Date.now() + 3600000 });
  $('st-pausetm').onclick = () => saveSettings({ pausedUntil: tomorrowAt() });
  $('st-pause1h').style.display = $('st-pausetm').style.display = paused ? 'none' : '';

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
    stat('Ad clicks', 0, 'always off'),
    stat('Data used today', `${mb} MB`, 'by the noise window'),
  );

  $('st-active').style.display = st.session ? '' : 'none';
  $('st-cond').style.display = reasons.length ? '' : 'none';
  renderOverview(now);
}

// --------------------------------------------------------------- overview
// Plain answers to what a new user wonders: where am I, what happens today,
// why is it slow, is it working, is it safe (ui/overview.js has the logic).
const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// First seven days: the things that alarm new users, said up front.
function renderFirstWeek(now) {
  const day = firstWeekDay({ installedAt: S.state.installedAt, now, dismissed: S.ui.firstWeekDismissed });
  const el = $('ov-firstweek');
  el.style.display = day ? '' : 'none';
  if (!day) return;
  const item = (t, s) => h('li', {}, h('b', {}, t), ' ', s);
  fill(el,
    h('div', { class: 'fw-head' },
      h('div', {}, h('div', { class: 'label' }, `Your first week · day ${day} of 7`), h('div', { class: 't' }, "What's normal right now")),
      h('button', { class: 'btn small', type: 'button', onclick: async () => { await api.storage.local.set({ uiPrefs: { ...S.ui, firstWeekDismissed: true } }); } }, 'Got it, hide this')),
    h('ul', { class: 'fw' },
      item('A window opens and browses by itself.', 'That is the personas. It opens behind your windows; leave it there. Minimizing it makes the fake browsing slightly easier to tell apart from yours.'),
      item('Your browser says it "is being debugged".', 'Elsewise uses that to type and scroll like a person, only in its own window. Cancel the bar and it switches to a simpler mode.'),
      item('Odd searches in your history and suggestions.', 'Those are the decoys. They are meant to be seen by Google, so they stay.'),
      item('Your ads look the same.', 'Expected. Warm-up is deliberately slow and the first check is after day 6. Big changes in week one would look fake.'),
      item('A Google "unusual traffic" page.', 'Elsewise never solves these. It stops, rests, and tries again later. Nothing is wrong with your account.'),
      item('Little seems to happen.', 'A few short sessions a day at first, about as much as you browse. Today\'s plan below shows each one.')));
}

// After two weeks: a plain look back, for people who stopped watching daily.
function renderRecap(now) {
  const r = recap({ state: S.state, now });
  const el = $('ov-recap');
  el.style.display = r ? '' : 'none';
  if (!r) return;
  const names = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0]);
  const cell = (v, t) => h('div', {}, h('div', { class: 'v' }, String(v)), h('div', { class: 'muted' }, t));
  const lines = [];
  lines.push(r.started.length || r.retired.length
    ? `${r.retired.length ? `${names(r.retired)} retired` : ''}${r.retired.length && r.started.length ? ' and ' : ''}${r.started.length ? `${names(r.started)} took over` : ''}. New faces keep the decoys from settling into a pattern.`
    : `Same personas all month (${names(r.current) || 'none yet'}). Each one retires after a while and someone new takes over.`);
  lines.push(r.captchas ? `${r.captchas} bot check${r.captchas > 1 ? 's' : ''}. ${r.captchas > 1 ? 'Each time it' : 'It'} stopped and rested, and never tried to solve ${r.captchas > 1 ? 'them' : 'it'}.` : 'No bot checks.');
  if (r.activeDays < Math.min(r.days, 30) * 0.6) lines.push(`Sessions ran on ${r.activeDays} of ${r.days} days. Quiet days usually mean the browser was closed, the computer was asleep, or it was paused.`);
  fill(el,
    h('div', { class: 'label' }, `Last ${r.days} days`),
    h('div', { class: 'recap-grid' }, cell(r.sessions, 'sessions'), cell(r.searches, 'searches'), cell(r.pages, 'pages read'), cell(`${(r.bytes / 1e6).toFixed(0)} MB`, 'data used')),
    h('ul', { class: 'recap-notes' }, lines.map((t) => h('li', {}, t))),
    h('a', { href: '#measurement' }, 'Is your profile changing? See the weekly reads'));
}

function renderOverview(now) {
  const st = S.state;
  const m = S.measurement;
  const paused = !S.settings.enabled || S.settings.pausedUntil > now;

  // Next session countdown.
  const plan = planRows({ state: st, now });
  fill($('st-next'), plan.next && !paused
    ? [h('div', { class: 'label' }, 'Next session'), h('div', { class: 'big' }, countdown(plan.next.at - now)), h('div', { class: 'muted' }, `${plan.nextPersona?.name ?? 'A persona'}, ${clock(plan.next.at)}`)]
    : st.session ? [h('div', { class: 'label' }, 'Session'), h('div', { class: 'big' }, 'now')] : []);

  // Where you are.
  const j = journey({ state: st, measurement: m, now, firstReadAt: nextReadAt() });
  const hl0 = headline();
  const goal = j.steps.find((x) => x.id === 'goal');
  if (goal.done && hl0) goal.text = hl0.nowShare <= 0.3 || hl0.nowShare <= hl0.baseShare / 2 ? `Met: ${pct(hl0.nowShare)} is really you. It keeps going; personas retire and new ones take over.` : `Not yet: ${pct(hl0.nowShare)} is really you. It keeps going at the same slow pace.`;
  fill($('ov-journey'), j.steps.map((x) => h('div', { class: `j ${x.state}` },
    h('div', { class: 'label' }, x.state === 'done' ? `Done${x.at ? ` · ${shortDate(x.at)}` : ''}` : x.state === 'now' ? `Now${x.progress ? ` · ${x.progress}` : ''}` : x.at ? dateOnly(x.at) : 'Later'),
    h('div', { class: 't' }, x.title),
    h('div', { class: 's' }, x.text))));

  const att = attention({ state: st, measurement: m, readers: data.readers, now, skipReaders: S.ui.skipReaders || [] });
  fill($('ov-attention'), att.map((a) => h('div', { class: `att ${a.tone}` },
    h('div', { class: 'label' }, a.tone === 'needs' ? 'Needs you' : 'Heads up'),
    h('div', { class: 't' }, a.title),
    h('div', { class: 's' }, a.text, a.command ? h('code', {}, a.command) : null),
    a.reader ? h('div', { style: 'margin-top:8px' }, h('button', { class: 'btn small', type: 'button', title: `Stop asking. The noise keeps running; results from ${a.site} stay hidden.`, onclick: async () => { await api.storage.local.set({ uiPrefs: { ...S.ui, skipReaders: [...new Set([...(S.ui.skipReaders || []), a.reader])] } }); } }, `I don't use ${a.site} in this browser`)) : null)));
  $('ov-attention').style.display = att.length ? '' : 'none';
  renderFirstWeek(now);
  renderRecap(now);
  renderPlan(plan, now);
  renderWorking(now);
  renderDrift(now);

  const sr = safetyRecord({ state: st, measurement: m });
  const cell = (v, t) => h('div', {}, h('div', { class: 'v' }, String(v)), h('div', { class: 'muted' }, t));
  fill($('ov-safety'),
    cell(sr.adClicks, 'ads clicked (never, by design)'),
    cell(sr.tabsTouched, 'of your own tabs touched'),
    cell(sr.refused, 'ad or risky links refused'),
    cell(sr.botChecks, sr.botChecks ? `bot check${sr.botChecks > 1 ? 's' : ''} met: stopped, never solved` : 'bot checks met'));
}

const shortDate = (ts) => new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });

function renderPlan(plan, now) {
  const el = $('ov-plan');
  if (S.measurement.baselineState !== 'done') return fill(el, h('div', { class: 'label' }, "Today's plan"), h('p', { class: 'muted', style: 'margin:8px 0 0' }, 'Personas and their daily plan are made right after the before picture.'));
  if (!plan.rows.length) return fill(el, h('div', { class: 'label' }, "Today's plan"), h('p', { class: 'muted', style: 'margin:8px 0 0' }, 'Personas are being created. The plan appears within a minute.'));
  // Axis: 6 AM to midnight, stretched to fit any slot outside it.
  const day0 = new Date(now); day0.setHours(0, 0, 0, 0);
  const hrs = (t) => (t - day0.getTime()) / 3600000;
  const all = plan.rows.flatMap((r) => r.slots.map((x) => hrs(x.at)));
  const lo = Math.max(0, Math.min(6, Math.floor(Math.min(...all, 24))));
  const hi = Math.max(24, Math.ceil(Math.max(...all, 0)));
  const x = (hh) => `${((hh - lo) / (hi - lo)) * 100}%`;
  const tickHours = [];
  for (let t = Math.ceil(lo / 3) * 3; t <= hi; t += 3) tickHours.push(t);
  const tickName = (t) => (t % 24 === 0 ? 'midnight' : t % 24 === 12 ? 'noon' : `${((t % 12) || 12)}${t % 24 < 12 ? ' am' : ' pm'}`);
  const c = plan.counts;
  const skipped = plan.rows.flatMap((r) => r.slots.filter((s) => s.kind === 'skipped').map((s) => `${r.persona.name} ${clock(s.at)}, ${s.reason}`));
  const held = plan.rows.flatMap((r) => r.slots.filter((s) => s.held).map((s) => `${r.persona.name} ${clock(s.at)}`));
  const counters = S.state.counters?.date === localDate() ? S.state.counters : null;
  const used = Math.round(counters?.minutesUsed || 0);
  const budget = counters?.minutes != null ? Math.round(counters.minutes) : null;
  const own = S.state.userStyle?.activity?.minutesPerDay;
  const nowH = hrs(now);
  fill(el,
    h('div', { class: 'row', style: 'justify-content:space-between;align-items:baseline' }, h('div', { class: 'label' }, "Today's plan"), h('div', { class: 'muted' }, `${c.ran} ran · ${c.skipped} skipped · ${c.planned} to go`)),
    h('div', { class: 'tl' },
      h('div', { class: 'axis' }, h('div', {}), h('div', { class: 'ticks' }, tickHours.map((t) => h('span', { style: `left:${x(t)}` }, tickName(t))))),
      h('div', { class: 'lanes' },
        nowH >= lo && nowH <= hi ? h('div', { class: 'nowwrap' }, h('div', { class: 'nowline', style: `left:${x(nowH)}` }, h('span', {}, `now ${clock(now)}`))) : null,
        plan.rows.map((r) => h('div', { class: 'tlrow' },
          h('div', { class: 'nm' }, h('b', { style: `background:${PALETTE[r.index % PALETTE.length]}` }), r.persona.name),
          h('div', { class: 'lane' }, r.slots.map((sl) => h('i', { class: `m ${sl.kind}${sl.held ? ' held' : ''}`, style: `left:${x(hrs(sl.at))}`, title: `${clock(sl.at)}: ${sl.kind === 'skipped' ? `skipped, ${sl.reason}` : sl.held ? `waiting (${sl.held.toLowerCase()})` : sl.kind === 'done' ? 'done' : sl.kind}` })))))),
    ),
    h('div', { class: 'legend' },
      h('span', {}, h('i', { class: 'm ran' }), 'Ran'), h('span', {}, h('i', { class: 'm planned' }), 'Planned'), h('span', {}, h('i', { class: 'm skipped' }), 'Skipped'),
      h('span', { class: 'why' }, skipped.length ? `Skipped: ${skipped.join(' · ')}` : held.length ? `Waiting for a pause to end: ${held.join(', ')}` : 'Times are drawn fresh every day, inside each persona\'s waking hours.')),
    budget != null ? h('div', { class: 'budget' },
      h('div', { class: 'row', style: 'justify-content:space-between;align-items:baseline' }, h('div', { class: 'label' }, 'Persona time today'), h('div', { class: 'mono' }, `${used} of ${budget} min`)),
      h('div', { class: 'bar' }, h('i', { style: `width:${Math.min(100, (used / Math.max(1, budget)) * 100)}%` })),
      h('div', { class: 'muted' }, `${own ? `You browse about ${countdown(own * 60000)} a day. ` : ''}The budget is sized from your own browsing${journeyWarm() ? ' and is smaller during warm-up' : ''}. When it's used up, the rest of the day stays quiet.`)) : null,
  );
}

function journeyWarm() {
  const r = S.state.ramp;
  return r && Date.now() < r.start + r.days * DAY;
}

function renderWorking(now) {
  const el = $('ov-working');
  const hl = headline();
  const next = nextReadAt();
  const base = Object.values(S.measurement.baseline || {}).map((b) => b.at).filter(Boolean);
  const day0 = base.length ? Math.min(...base) : null;
  let title;
  let note;
  if (S.measurement.baselineState !== 'done') {
    title = 'Taking the before picture first.';
    note = 'Every result is compared with what your ad profiles say about you today.';
  } else if (!hl) {
    title = `Too early to tell. First check${next ? ` ${dateOnly(next)}` : ' in about a week'}.`;
    note = 'Heads up: at first your profile may look more like you, not less. Personas start on your own interests and drift away over weeks. That is on purpose: a profile that suddenly fills with strangers\' hobbies is easy to spot.';
  } else {
    const met = hl.nowShare <= 0.3 || hl.nowShare <= hl.baseShare / 2;
    const day = day0 ? Math.floor((now - day0) / DAY) : null;
    title = `${hl.reader.label.split(' ')[0]}: ${pct(hl.nowShare)} of your profile is really you${met ? '. Goal met.' : '.'}`;
    note = met
      ? `Down from ${pct(hl.baseShare)} on day 0. The goal was 30% or less (or half) by day ${GOAL_DAY}.`
      : hl.nowShare >= hl.baseShare && day != null && day < 28
        ? `Same or higher than day 0 (${pct(hl.baseShare)}), which is expected in the first weeks while personas start on your interests. The goal is 30% or less by day ${GOAL_DAY}.`
        : `Day 0 was ${pct(hl.baseShare)}. The goal is 30% or less (or half) by day ${GOAL_DAY}${day != null ? `; this is day ${day}` : ''}.`;
  }
  // Small chart: share that is really you, day 0 to 60, with the goal line.
  const W = 420, H = 110, P = { l: 34, r: 8, t: 10, b: 20 };
  const xs = (d) => P.l + (Math.min(GOAL_DAY, Math.max(0, d)) / GOAL_DAY) * (W - P.l - P.r);
  const ys = (v) => P.t + (1 - v) * (H - P.t - P.b);
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', style: 'max-width:460px;margin-top:10px', role: 'img', 'aria-label': 'Share of your profile that is really you, day 0 to 60' });
  chart.append(svg('line', { x1: P.l, x2: W - P.r, y1: ys(0), y2: ys(0), stroke: '#d9d4c8' }));
  chart.append(svg('line', { x1: P.l, x2: W - P.r, y1: ys(0.3), y2: ys(0.3), stroke: '#e2461b', 'stroke-dasharray': '4 4' }));
  chart.append(svg('text', { x: W - P.r - 52, y: ys(0.3) - 5, 'font-size': 10, fill: '#b3350f', 'font-family': 'Plex Mono, monospace' }, 'goal 30%'));
  for (const [d, t] of [[0, 'DAY 0'], [30, 'DAY 30'], [60, 'DAY 60']]) chart.append(svg('text', { x: xs(d) - (d === 60 ? 40 : d ? 18 : 0), y: H - 4, 'font-size': 10, fill: '#6c675d', 'font-family': 'Plex Mono, monospace' }, t));
  chart.append(svg('text', { x: 0, y: ys(1) + 4, 'font-size': 10, fill: '#6c675d', 'font-family': 'Plex Mono, monospace' }, '100%'));
  const pts = [];
  if (day0) {
    for (const r of data.readers) {
      const b = S.measurement.baseline[r.id];
      if (!b) continue;
      for (const p of trend(S.measurement.snapshots.filter((x) => x.readerId === r.id), b.topics, injected(), S.measurement.corrections)) if (p.m1 != null) pts.push([(p.at - day0) / DAY, p.m1]);
      break;
    }
    pts.unshift([0, 1]);
    chart.append(svg('polyline', { points: pts.map(([d, v]) => `${xs(d)},${ys(v)}`).join(' '), fill: 'none', stroke: '#1a1916', 'stroke-width': 2 }));
    const [ld, lv] = pts[pts.length - 1];
    chart.append(svg('circle', { cx: xs(ld), cy: ys(lv), r: 4, fill: '#e2461b' }));
    const today = (now - day0) / DAY;
    chart.append(svg('line', { x1: xs(today), x2: xs(today), y1: P.t, y2: ys(0), stroke: '#a8a294', 'stroke-dasharray': '2 3' }));
    chart.append(svg('text', { x: Math.min(xs(today) + 4, W - 60), y: P.t + 8, 'font-size': 10, fill: '#47443d', 'font-family': 'Plex Mono, monospace' }, 'today'));
  }
  fill(el,
    h('div', { class: 'label' }, 'Is it working?'),
    h('div', { class: 'headline' }, title),
    h('p', { class: 'note' }, note),
    day0 ? chart : null,
    day0 ? h('div', { class: 'muted' }, 'Share of your ad profile that is really you. Lower is better. Open for details.') : null,
  );
}

function renderDrift(now) {
  const el = $('ov-drift');
  const list = S.state.personas;
  if (!list.length) return fill(el, h('div', { class: 'label' }, 'Slow drift'), h('p', { class: 'muted' }, 'Appears once personas exist.'));
  const rows = list.map((p, i) => ({ p, i, d: drift(p, data.topics, now) }));
  const soon = rows.filter((r) => r.d.next).sort((a, b) => a.d.next.inDays - b.d.next.inDays)[0];
  const stops = [['You', 0], ['Near', 1 / 3], ['Further', 2 / 3], ['Far', 1]];
  fill(el,
    h('div', { class: 'label' }, 'Slow drift'),
    h('p', { class: 'note' }, 'Each persona starts next to your interests and wanders a little further from you each week, so the profile spreads out without a sudden jump.'),
    rows.map(({ p, i, d }) => {
      const col = PALETTE[i % PALETTE.length];
      const at = `${4 + d.position * 92}%`;
      return h('div', { class: 'drow' },
        h('div', {}, h('b', {}, p.name), h('div', { class: 'muted' }, d.from ? `started on ${d.from}` : 'started near you')),
        h('div', { class: 'path', title: `${Math.round(d.position * 100)}% of the way out` },
          h('div', { class: 'ln' }), h('div', { class: 'done', style: `width:${d.position * 92}%;background:${col}` }),
          stops.map(([n, v]) => h('span', { class: 'st', style: `left:${4 + v * 92}%` }, n)),
          h('i', { class: 'dot', style: `left:${at};background:${col}` })));
    }),
    soon ? h('div', { class: 'muted', style: 'margin-top:8px' }, `${soon.p.name} picks up ${soon.d.next.label} in ${soon.d.next.inDays === 1 ? 'a day' : `about ${soon.d.next.inDays} days`}.`) : null,
  );
}

const stat = (label, v, note) => h('div', { class: 'stat' }, h('div', { class: 'muted' }, label), h('div', { class: 'v' }, String(v)), h('div', { class: 'muted', style: 'font-size:12px;margin-top:2px' }, note));
const scoreBit = (v, l) => h('div', {}, h('div', { class: 'big' }, v), h('div', { class: 'sub' }, l));

function lastLogLine() {
  const e = [...S.log].reverse().find((x) => ['search', 'page', 'measure'].includes(x.type));
  return e ? `${e.text} · ${ago(e.at)}` : 'Nothing yet.';
}

function renderAvoided() {
  const ids = S.settings.avoidTopics || [];
  const el = $('avoided');
  el.style.display = ids.length ? '' : 'none';
  if (!ids.length) return;
  fill(el, h('div', { class: 'label' }, 'Topics you turned off'),
    h('p', { class: 'muted', style: 'margin:6px 0 8px' }, 'No persona takes these up, and any that held them dropped them. Tap one to allow it again.'),
    h('div', { class: 'chips' }, ids.map((id) => {
      const t = data.topics.find((x) => x.id === id);
      return h('button', { class: 'chip', type: 'button', title: 'Allow again', onclick: () => api.runtime.sendMessage({ type: 'avoid-topic', topicId: id, avoid: false }) }, t?.label || id, h('span', { 'aria-hidden': 'true' }, ' ↺'));
    })));
}

function renderPersonas() {
  renderAvoided();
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
        const interests = [...p.interests].sort((a, b) => b.weight - a.weight).map((i) => data.topics.find((t) => t.id === i.topicId)).filter(Boolean);
        const others = list.filter((x) => x.id !== p.id && !x.paused).length;
        return h(
          'div',
          { class: `card${p.paused ? ' persona-paused' : ''}`, style: 'display:flex;flex-direction:column;gap:10px' },
          h('div', { style: 'display:flex;gap:12px;align-items:center' }, h('div', { class: 'avatar', style: `background:${PALETTE[pi % PALETTE.length]}` }, p.name.slice(0, 2).toUpperCase()), h('div', {}, h('div', { style: 'font-weight:600;font-size:16px' }, `${p.name}, ${p.age}`), h('div', { class: 'muted' }, `${p.lifeStage} · ${p.city}`))),
          h('div', {}, h('div', { class: 'label' }, 'Storyline'), h('div', { style: 'margin-top:4px' }, p.arc ? p.arc.label : 'Between storylines'), p.arc ? h('div', { class: 'stages', 'aria-label': `Stage: ${p.arc.stage}` }, stages.map((x, i) => h('span', { class: i < si ? 'done' : i === si ? 'now' : '', title: x }))) : null, p.arc ? h('div', { class: 'muted', style: 'margin-top:4px;font-size:12px' }, `${p.arc.stage} stage until ${new Date(p.arc.stageEndsAt).toLocaleDateString()}`) : null),
          h('div', {}, h('div', { class: 'label' }, 'Interests'), h('div', { class: 'chips' }, interests.slice(0, 8).map((t) => h('button', { class: 'chip chip-x', type: 'button', title: `Not this topic: keep every persona off ${t.label}`, onclick: () => api.runtime.sendMessage({ type: 'avoid-topic', topicId: t.id, avoid: true }) }, t.label, h('span', { 'aria-hidden': 'true' }, ' ×'))))),
          p.paused ? h('p', { class: 'note paused-note' }, `Paused by you. ${others === 1 ? 'Your one other persona takes its share of the day, so it searches more and one persona alone is easier to spot.' : `The other ${others} personas share its time, so each searches a little more.`} It still retires on schedule.`) : null,
          h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px' }, h('span', { class: 'muted', style: 'font-size:12px' }, `Retires in ${Math.max(0, Math.round((p.retireAt - now) / DAY))} days · awake ${fmtH(p.rhythm.wake)}–${fmtH(p.rhythm.sleep)}`),
            h('span', { style: 'display:flex;gap:6px' },
              h('button', { class: 'btn small', type: 'button', title: p.paused ? '' : others === 1 ? 'Your other persona will take its share and search more' : 'The others share its time while it is paused', onclick: async (e) => { const r = await api.runtime.sendMessage({ type: 'pause-persona', personaId: p.id, paused: !p.paused }).catch(() => null); if (!r?.ok) e.target.textContent = r?.reason || 'Could not change'; } }, p.paused ? 'Resume' : 'Pause'),
              h('button', { class: 'btn small', type: 'button', onclick: () => api.runtime.sendMessage({ type: 'veto-persona', personaId: p.id }) }, 'Replace'))),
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
  ['stories', 'Sessions', 'Each session of the last week as a little story: what the persona searched and the pages it read. Pictures are taken in the noise window and stay on this computer. After a week only the day\'s totals are kept.'],
  ['ads', 'Ads it saw', 'Ads shown to the personas in the last week, newest first. None were clicked. Over the weeks these should drift toward the personas\' interests.'],
  ['log', 'Full log', 'Every action the noise took in the last week, newest first. Older days keep only persona changes, measurements and safety notes, without addresses. This is also the safety audit trail.'],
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
  if (!list.length) return fill($('act-stories'), h('div', { class: 'card empty' }, 'No sessions yet. The first one is on Today\'s plan on the Overview, or press "Run a session now" to see one right away.'));
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  // One header per day with that day's totals, so the list reads like a diary.
  const dayHead = (at) => {
    const k = localDate(at);
    const d = S.state.daily?.[k] || {};
    const today = localDate();
    const name = k === today ? 'Today' : k === localDate(Date.now() - DAY) ? 'Yesterday' : new Date(at).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
    const bits = [d.sessions != null && `${d.sessions} session${d.sessions === 1 ? '' : 's'}`, d.searches != null && `${d.searches} searches`, d.pages != null && `${d.pages} pages`, d.minutes && `${Math.round(d.minutes)} min`].filter(Boolean);
    return h('div', { class: 'dayhead' }, h('span', { class: 'label' }, name), h('span', { class: 'muted' }, bits.join(' · ')));
  };
  let lastDay = null;
  fill(
    $('act-stories'),
    list.flatMap((s) => {
      const k = localDate(s.at);
      const head = k !== lastDay ? dayHead(s.at) : null;
      lastDay = k;
      return [head, storyCard(s)];
    }),
  );
  function storyCard(s) {
    {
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
    }
  }
}

function renderAdWall() {
  const who = personaInfo();
  const since = Date.now() - 7 * DAY;
  const ads = S.measurement.adSamples.filter((a) => a.at >= since).reverse();
  const seen = new Set();
  const unique = ads.filter((a) => {
    const k = `${a.domain}|${a.text}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).slice(0, 120);
  if (!unique.length) return fill($('act-ads'), h('div', { class: 'card empty' }, 'No ads seen yet. Ads show up here as personas visit pages that carry them. Many pages carry none, and Elsewise never clicks one.'));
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
    rows.map((e) => h('tr', {}, h('td', { class: 't' }, e.day ? shortDate(e.at) : time(e.at)), h('td', {}, h('span', { class: `pill ${e.type === 'captcha' || e.type === 'safety' || e.type === 'error' ? 'warn' : e.type === 'persona' ? 'violet' : 'grey'}` }, e.type)), h('td', {}, h('div', {}, e.text), e.url ? h('a', { href: e.url, target: '_blank', rel: 'noopener noreferrer' }, e.url) : null, e.personaId && names[e.personaId] && !String(e.text).includes(names[e.personaId]) ? h('div', { class: 'muted' }, names[e.personaId]) : null))),
  );
}

// "What changed": the proof a skeptical user wants. Which of your day-0
// topics are still in the profile, which are gone, and which new ones came
// from which persona.
function renderChanges() {
  const el = $('m-changes');
  const m = S.measurement;
  const r = data.readers.find((x) => m.baseline[x.id] && latestOk(x.id) && latestOk(x.id).at > m.baseline[x.id].at) || null;
  if (!r) {
    const any = data.readers.find((x) => m.baseline[x.id]);
    return fill(el, h('div', { class: 'label' }, 'What changed'), h('p', { class: 'note' }, any ? `After the first weekly read you'll see here, topic by topic, what ${any.label.split(' ')[0]} still thinks you like, what dropped out, and which new topics each persona added.` : 'Appears after the before picture and the first weekly read.'));
  }
  const base = m.baseline[r.id];
  const last = latestOk(r.id);
  const labels = labelTopics(last.topics, base.topics, injected(), m.corrections);
  const ch = profileChanges({ baseTopics: base.topics, nowTopics: last.topics, labels, personas: [...S.state.personas, ...S.state.retired], matches: labelMatches, norm: normalize });
  const col = (title, note, items, cls) => h('div', { class: 'chg' }, h('div', { class: 'label' }, `${title} · ${items.length}`), h('div', { class: 'muted', style: 'margin:2px 0 8px' }, note), items.length ? h('div', { class: 'chips' }, items.map((x) => h('span', { class: `chip ${cls}`, title: x.persona ? `added by ${x.persona}` : '' }, typeof x === 'string' ? x : x.persona ? `${x.topic} · ${x.persona}` : x.topic))) : h('div', { class: 'muted' }, 'None'));
  const name = r.label.split(' ')[0];
  fill(el,
    h('div', { class: 'row', style: 'justify-content:space-between;align-items:baseline' }, h('div', { class: 'label' }, `What changed in ${name}'s view of you`), h('div', { class: 'muted' }, `day 0 (${shortDate(base.at)}) vs ${shortDate(last.at)}`)),
    h('div', { class: 'chgs' },
      col('New, from personas', 'Decoys that are working', ch.fromPersona, 'decoy'),
      col('Yours, still there', 'On your day-0 list and still listed', ch.kept, ''),
      col('Yours, dropped out', 'On your day-0 list, gone now', ch.gone, 'gone'),
      col('New, not from personas', 'Counted as probably yours. Fix the label below if not.', ch.other, '')));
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
    stat('Really you', hl ? pct(hl.nowShare) : '–', hl ? `day 0: ${pct(hl.baseShare)} · target ≤30% or half` : 'needs the before picture and a weekly read'),
    stat('Profile change', hl?.drift != null ? hl.drift.toFixed(2) : '–', '0 = unchanged, 1 = all new; target 0.5 by day 30'),
    stat('Ads that match you', rel.realShare != null ? pct(rel.realShare) : '–', `${rel.classified} of ${rel.samples} ads sorted (7 days)`),
    stat('Bot checks met', `${capt7}`, `${searches7 ? ((capt7 / searches7) * 100).toFixed(1) : '0'} per 100 searches (7 days); it stops each time`),
    stat('Data per day', `${avgMb < 10 ? avgMb.toFixed(1) : avgMb.toFixed(0)} MB`, 'budget under 1 GB'),
    stat('Safety incidents', String(incidents()), `${S.state.safety?.adLinksRefused || 0} ad links and ${S.state.safety?.guardrailSkips || 0} risky links refused`),
  );

  renderChart();
  renderChanges();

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
  if (!last) return fill($('m-topics'), h('tr', {}, h('td', { class: 'empty', colspan: 2 }, 'No topics read from this source yet. It is read once a week; if you are signed out of it in this browser, sign in and the next read picks it up.')));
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
    toggle('watchMode', 'Watch mode (recommended)', 'Keeps the noise window open, behind your other windows, so you can see it working. Turning it off minimizes the window, which slightly weakens your cover: sites can tell a page is hidden, and a person never browses a page they can\'t see. While hidden, personas still search and open pages on their own schedule, but don\'t type, scroll or click.'),
    select('personaCount', 'Personas', 'How many other versions of you run at once. In our tests 2 hid your real interests best; with 4 or more, each fake interest gets thin and is easier to set aside as a decoy. Changes take effect within a minute.', [[1, '1'], [2, '2 (recommended)'], [3, '3'], [4, '4'], [5, '5'], [6, '6']]),
    select('ageBand', 'Your age range (optional)', 'Personas are other versions of you, so they keep to your stage of life: your age range or the one next to it. Stays on this computer. Applies to new personas.', [['', 'Not set'], ...data.ageBands.map((b) => [b.id, b.id])]),
    select('volume', 'Noise volume', 'Natural starts at about your own search rate and grows to about twice it over 3 months. More noise shifts your ad profile faster, but it is also easier to spot: a sudden jump in searches stands out. Daily caps always apply.', [['natural', 'Natural (recommended)'], ['more', 'More (3 to 10 times your rate)'], ['max', 'Maximum (up to the daily caps from day one)']]),
    toggle('cleanHistory', 'Remove noise from my history', 'Off by default. Removes noise pages from your browser history after each session; pages you visited yourself are never removed. Warning: if Chrome Sync includes history, the deletions also reach your Google account and show exactly which visits were noise. Only turn this on if history sync is off.'),
    toggle('writer', 'On-device search writer', `${writerText(S.state.writerStatus)} A small language model in the background app writes the personas' searches so they read like a person's, not a template's. It runs on this computer at the lowest priority; it never sees your own searches. Without it, searches come from templates.`),
    toggle('adClicks', 'Ad clicks', 'Always off in this version. Elsewise never clicks ads.', { disabled: true }),
    // Real input: the "debugger" permission is granted at install; this switch turns it off.
    h('div', { class: 'setting' }, h('div', {}, h('div', { style: 'font-weight:600' }, 'Real input'), h('div', { class: 'd' }, 'Personas type searches, scroll with the wheel and click links with real browser input in their own tab, instead of script. It never moves your pointer or types into your windows. Your browser shows a "debugging this browser" bar while it runs; cancelling it switches back. Chrome-based browsers only. Same caps and bot-check stops as always.')), h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!s.trustedInput, disabled: !navigator.userAgent.includes('Chrome'), 'aria-label': 'Real input', onchange: async (e) => {
      await saveSettings({ trustedInput: e.target.checked });
    } }), h('span', {}))),
    h('div', { class: 'setting' }, h('div', {}, h('div', { style: 'font-weight:600' }, 'Extra blocked words'), h('div', { class: 'd' }, 'Comma-separated. No search is made and no link is opened if it contains one of these. Adult content, illegal downloads, weapons and explosives, hard drugs, self-harm and street addresses are already blocked.')), h('div', { style: 'display:flex;gap:8px' }, words, h('button', { class: 'btn small', type: 'button', onclick: () => saveSettings({ extraBlocked: words.value.split(',').map((w) => w.trim()).filter(Boolean) }) }, 'Save'))),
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
  const view = ['status', 'personas', 'activity', 'measurement', 'settings', 'help'].includes(hash) ? hash : 'status';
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
  // Links inside the welcome (e.g. to Help) close it and go there.
  for (const a of $('welcome').querySelectorAll('a[href^="#"]')) a.addEventListener('click', () => $('welcome').classList.remove('on'));
  $('leave-export').onclick = exportData;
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

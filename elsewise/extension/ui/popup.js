// SPDX-License-Identifier: GPL-3.0-or-later
// Toolbar popup: the first thing people click. Answers "is it on, what's
// next, why so quiet" in a glance; details live on the Overview.
import { api } from '../runtime/api.js';
import { DEFAULT_SETTINGS, emptyState, emptyMeasurement, localDate } from '../runtime/store.js';
import { journey, planRows, countdown, tomorrowAt, pausedTitle, attention, badgeItems } from './overview.js';

const $ = (id) => document.getElementById(id);
const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function cell(label, value) {
  const d = document.createElement('div');
  const l = document.createElement('div');
  l.className = 'label';
  l.textContent = label;
  const v = document.createElement('div');
  v.className = 'v';
  v.textContent = value;
  d.append(l, v);
  return d;
}

async function render() {
  const got = await api.storage.local.get(['settings', 'state', 'measurement', 'uiPrefs']);
  const settings = { ...DEFAULT_SETTINGS, ...(got.settings || {}) };
  const state = got.state || emptyState();
  const measurement = got.measurement || emptyMeasurement();
  const st = await api.runtime.sendMessage({ type: 'status' }).catch(() => null);
  const now = Date.now();
  const paused = st?.paused ?? (!settings.enabled || settings.pausedUntil > now);

  const dot = document.createElement('span');
  dot.className = paused ? 'dot warn' : 'dot live';
  const word = document.createElement('span');
  word.textContent = paused ? 'Paused' : 'Running';
  if (paused) word.className = 'warn';
  $('line').replaceChildren(dot, word);

  const plan = planRows({ state, now });
  const j = journey({ state, measurement, now });
  let title;
  let what;
  if (paused) {
    title = settings.enabled && settings.pausedUntil > now ? pausedTitle(settings.pausedUntil, now) : st?.pauseReason || 'Paused';
    what = !settings.enabled ? 'No noise is being made. Turn it back on whenever you like.' : 'It picks up on its own when this clears.';
  } else if (measurement.baselineState !== 'done') {
    title = 'Taking the before picture';
    what = 'Reading what Google and Meta think you like, once, before any noise.';
  } else if (st?.running) {
    title = 'A persona is browsing';
    what = `${st.activity}. In its own window; your tabs are never touched.`;
  } else {
    title = 'Working as planned';
    what = plan.next ? `Next: ${plan.nextPersona?.name ?? 'a persona'} at ${clock(plan.next.at)}.` : "Today's sessions are done. A new plan is made at midnight.";
    if (j.warming) what += ` Warming up, day ${j.warmDay} of ${j.rampDays}, so it's quiet on purpose.`;
  }
  $('title').textContent = title;
  $('what').textContent = what;

  // Something only the user can fix: say it first, with a way to it.
  const readers = await fetch(api.runtime.getURL('data/readers.json')).then((r) => r.json()).then((x) => x.readers || []).catch(() => []);
  const need = badgeItems(attention({ state, measurement, readers, now, skipReaders: got.uiPrefs?.skipReaders || [] }), state)[0];
  $('need').style.display = need ? '' : 'none';
  if (need) {
    $('need-t').textContent = need.title;
    $('need-s').textContent = need.id === 'app' ? 'Sessions only run while the browser is open until it is back. Run ./install.sh from the Elsewise folder.' : 'The noise keeps running. Sign in as usual so the weekly check can read it.';
  }

  const c = state.counters?.date === localDate(now) ? state.counters : null;
  $('grid').replaceChildren(
    cell('Next session', plan.next && !paused ? countdown(plan.next.at - now) : '–'),
    cell('Today', `${plan.counts.ran} ran`),
    cell('Searches today', String(st?.searchesToday ?? 0)),
    cell('Persona time', c?.minutes != null ? `${Math.round(c.minutesUsed || 0)}/${Math.round(c.minutes)} min` : '–'),
  );

  $('toggle').textContent = !settings.enabled || settings.pausedUntil > now ? 'Resume' : 'Turn off';
  $('toggle').onclick = async () => {
    const off = !settings.enabled || settings.pausedUntil > now;
    await api.storage.local.set({ settings: { ...settings, ...(off ? { enabled: true, pausedUntil: 0 } : { enabled: false }) } });
    setTimeout(render, 200);
  };
  const pauseFor = (until) => async () => {
    await api.storage.local.set({ settings: { ...settings, pausedUntil: until() } });
    setTimeout(render, 200);
  };
  $('pause').onclick = pauseFor(() => Date.now() + 3600000);
  $('pausetm').onclick = pauseFor(() => tomorrowAt());
  const off = !settings.enabled || settings.pausedUntil > now;
  $('pause').style.display = $('pausetm').style.display = off ? 'none' : '';
}

$('open').onclick = (e) => {
  e.preventDefault();
  api.windows.create({ url: api.runtime.getURL('ui/dashboard.html'), focused: true });
  window.close();
};
render();

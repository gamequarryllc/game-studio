// Background worker: wires browser events to the runner.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './runtime/api.js';
import { THREAD_AFTER, tick, onTabComplete, onPageDone, onNoiseTabClosed, vetoPersona, correctLabel, setPersonaPaused, setTopicAvoided, runMeasurementNow, runSessionNow, cleanStoredReads, statusSummary, endSession, onInput, onNoiseUrl, forgetNoiseWindow } from './runtime/engine.js';
import { read, emptyState, updateState, getSettings, log, forgetOld, DEFAULT_SETTINGS } from './runtime/store.js';
import { addWritten } from './engine/written.js';
import { addThreadPlans } from './engine/threads.js';
import { applyWatchMode, adoptIdleTab, isNoiseTab } from './runtime/noiseWindow.js';
import { connectNative, sendNative, setNativeHandlers } from './runtime/native.js';
import { setPageHidden } from './runtime/trustedInput.js';
import { updateBadge } from './runtime/badge.js';

const TICK = 'elsewise-tick';

// Once: installs from before history cleaning became opt-in switch it off.
async function migrateSettings() {
  const { settings } = await api.storage.local.get('settings');
  if (!settings) return;
  if (!settings.historyDefaultV2) {
    await api.storage.local.set({ settings: { ...settings, cleanHistory: false, historyDefaultV2: true } });
    await log({ type: 'safety', text: 'History cleaning is now off by default: with Chrome Sync on, deleting noise from history would tell Google which visits were noise. You can turn it back on in Settings.' });
  }
  // Once (round 21): installs still on the old default of 4 personas move to
  // the new default of 2, the count that hid real interests best in testing.
  const now = (await api.storage.local.get('settings')).settings;
  if (!now.personaDefaultV2) {
    const move = now.personaCount == null || now.personaCount === 4;
    await api.storage.local.set({ settings: { ...now, ...(move ? { personaCount: DEFAULT_SETTINGS.personaCount } : {}), personaDefaultV2: true } });
    if (move) await log({ type: 'persona', text: 'Personas: now 2 instead of 4. In testing, fewer personas hid your real interests better, because each fake interest gets enough depth to look real. You can change it in Settings.' });
  }
}

async function setup() {
  await migrateSettings().catch(() => {});
  await api.alarms.create(TICK, { periodInMinutes: 1, delayInMinutes: 0.1 });
  await cleanStoredReads().catch(() => {});
  connectNative();
}

// Tab and window ids start again when the browser restarts, so the noise
// window saved before may now be the id of one of your tabs. Forget it (and
// any session left over) when the browser starts and when Elsewise is
// installed or updated. A service-worker restart fires neither event, so a
// running session isn't cut short by one. The idle page's hello waits for
// this, so a window the background app opened is adopted after it.
let forgetting = Promise.resolve();
const forgetStale = (reason) => (forgetting = forgetNoiseWindow(reason).catch(() => {}));

api.runtime.onInstalled.addListener(async (details) => {
  await forgetStale(details.reason === 'install' ? 'installed' : 'updated');
  if (details.reason === 'install') {
    await api.storage.local.set({ settings: { ...DEFAULT_SETTINGS } });
    await log({ type: 'setup', text: 'Elsewise installed. First step: a day-0 snapshot of your ad profiles, before any noise.' });
    await api.windows.create({ url: api.runtime.getURL('ui/dashboard.html#welcome'), focused: true });
  }
  await setup();
});

api.runtime.onStartup.addListener(async () => {
  await forgetStale('browser restarted');
  await setup();
});

api.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== TICK && alarm.name !== THREAD_AFTER) return;
  connectNative();
  // A week of detail about the personas' browsing, then totals only (runtime/forget.js).
  await forgetOld().catch(() => {});
  try {
    await tick();
  } catch (e) {
    await log({ type: 'error', text: `Runner error: ${e?.message || e}` });
  }
  sendNative(await statusSummary());
  await updateBadge().catch(() => {});
});

api.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url) onNoiseUrl(tabId, info.url).catch(() => {});
  if (info.status === 'complete') onTabComplete(tabId, tab.url).catch(() => {});
});

api.tabs.onRemoved.addListener((tabId) => {
  onNoiseTabClosed(tabId).catch(() => {});
});

// Pages in the noise tab sometimes open pop-ups or new tabs. Those were
// opened by the noise, so they are closed; tabs you open are never touched.
// Chrome can also mark a tab you open (Ctrl+T, or a tab made by another
// program) as "opened by" whichever tab was active, so a tab only counts as a
// pop-up when it loads a web page: straight away, or within a few seconds if
// it starts blank the way window.open() does. New-tab and extension pages
// never count.
const popupWatch = new Map(); // tabId -> deadline
const isWeb = (u) => /^https?:/i.test(u || '');

async function closePopup(tabId) {
  popupWatch.delete(tabId);
  await api.tabs.remove(tabId).catch(() => {});
  await log({ type: 'safety', text: 'Closed a pop-up opened by a noise page' });
}

api.tabs.onCreated.addListener(async (tab) => {
  const state = await read('state', emptyState);
  const n = state.noise;
  if (n.tabId == null || tab.id === n.tabId || tab.openerTabId !== n.tabId) return;
  // Only pop-ups from the real noise tab (its id could be stale; see above).
  if (!(await isNoiseTab(n.tabId))) return;
  const url = tab.pendingUrl || tab.url || '';
  if (isWeb(url)) return closePopup(tab.id);
  if (url === '' || url === 'about:blank') popupWatch.set(tab.id, Date.now() + 5000);
});

api.tabs.onUpdated.addListener((tabId, info) => {
  const until = popupWatch.get(tabId);
  if (until == null || !info.url) return;
  if (Date.now() > until || !isWeb(info.url)) popupWatch.delete(tabId);
  else closePopup(tabId).catch(() => {});
});

api.tabs.onRemoved.addListener((tabId) => popupWatch.delete(tabId));

api.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const before = { ...DEFAULT_SETTINGS, ...(changes.settings.oldValue || {}) };
  const after = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue || {}) };
  if (before.watchMode !== after.watchMode) await applyWatchMode(after.watchMode);
  const now = Date.now();
  if ((!after.enabled || after.pausedUntil > now) && (before.enabled && !(before.pausedUntil > now))) await endSession('paused');
});

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const reply = (p) => {
    p.then(sendResponse, (e) => sendResponse({ error: String(e?.message || e) }));
    return true; // async response
  };
  switch (msg?.type) {
    case 'page-done':
      return reply(onPageDone(msg, sender));
    case 'input':
      return reply(onInput(msg, sender));
    case 'visibility':
      setPageHidden(sender.tab?.id, !!msg.hidden);
      return false;
    case 'veto-persona':
      return reply(vetoPersona(msg.personaId).then(() => ({ ok: true })));
    case 'pause-persona':
      return reply(setPersonaPaused(msg.personaId, !!msg.paused));
    case 'avoid-topic':
      return reply(setTopicAvoided(msg.topicId, !!msg.avoid));
    case 'correct-label':
      return reply(correctLabel(msg.topicKey, msg.label).then(() => ({ ok: true })));
    case 'run-now':
      return reply(runSessionNow());
    case 'measure-now':
      return reply(runMeasurementNow({ retake: !!msg.retake }).then((ok) => ({ ok })));
    case 'status':
      return reply(statusSummary());
    case 'idle-hello':
      return reply(forgetting.then(getSettings).then((st) => adoptIdleTab(sender.tab, st.watchMode)).then((ok) => ({ ok })));
    default:
      return false;
  }
});

setNativeHandlers({
  onConditions: (c) =>
    updateState((s) => {
      s.conditions = { native: true, at: Date.now(), onBattery: !!c.onBattery, metered: !!c.metered, cpuHigh: !!c.cpuHigh, fullscreen: !!c.fullscreen, inCall: !!c.inCall };
    }),
  onWriter: (w) =>
    updateState((s) => {
      s.writerStatus = { available: !!w.available, state: String(w.state || ''), model: w.model || null, modelMb: w.modelMb || null, progress: w.progress ?? null, error: w.error || null, threads: !!w.threads, threadModelMb: w.threadModelMb || null, at: Date.now() };
    }),
  onWritten: (m) =>
    updateState((s) => {
      const results = Array.isArray(m.results) ? m.results : [];
      // THREADS: a thread's plan goes to the thread, not the session queue.
      const plans = results.filter((r) => r && r.thread);
      s.written = addWritten(s.written || {}, results.filter((r) => !(r && r.thread)), Date.now());
      if (plans.length) {
        for (const r of plans) delete s.written.pending?.[r.id];
        s.threads = addThreadPlans(s.threads, plans);
      }
    }),
  onCommand: async (c) => {
    const settings = await getSettings();
    if (c.cmd === 'pause') {
      await api.storage.local.set({ settings: { ...settings, pausedUntil: Date.now() + (c.minutes || 60) * 60000 } });
    } else if (c.cmd === 'resume') {
      await api.storage.local.set({ settings: { ...settings, enabled: true, pausedUntil: 0 } });
    } else if (c.cmd === 'open-dashboard') {
      await api.windows.create({ url: api.runtime.getURL('ui/dashboard.html'), focused: true });
    } else if (c.cmd === 'measure-now') {
      await runMeasurementNow().catch(() => false);
    }
    sendNative({ type: 'ack', id: c.id });
    if (c.cmd === 'reload') {
      // After an update: pick up the new files without a trip to the
      // extensions page (unpacked installs don't reload on their own).
      setTimeout(() => api.runtime.reload(), 500);
    }
  },
});

setup();

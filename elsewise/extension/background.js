// Background worker: wires browser events to the runner.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './runtime/api.js';
import { tick, onTabComplete, onPageDone, onNoiseTabClosed, vetoPersona, correctLabel, runMeasurementNow, runSessionNow, cleanStoredReads, statusSummary, endSession, onInput, onNoiseUrl } from './runtime/engine.js';
import { read, emptyState, updateState, getSettings, log, DEFAULT_SETTINGS } from './runtime/store.js';
import { applyWatchMode, adoptIdleTab } from './runtime/noiseWindow.js';
import { connectNative, sendNative, setNativeHandlers } from './runtime/native.js';

const TICK = 'elsewise-tick';

async function setup() {
  await api.alarms.create(TICK, { periodInMinutes: 1, delayInMinutes: 0.1 });
  await cleanStoredReads().catch(() => {});
  connectNative();
}

api.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    await api.storage.local.set({ settings: { ...DEFAULT_SETTINGS } });
    await log({ type: 'setup', text: 'Elsewise installed. First step: a day-0 snapshot of your ad profiles, before any noise.' });
    await api.windows.create({ url: api.runtime.getURL('ui/dashboard.html#welcome'), focused: true });
  }
  await setup();
});

api.runtime.onStartup.addListener(setup);

api.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== TICK) return;
  connectNative();
  try {
    await tick();
  } catch (e) {
    await log({ type: 'error', text: `Runner error: ${e?.message || e}` });
  }
  sendNative(await statusSummary());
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
api.tabs.onCreated.addListener(async (tab) => {
  const state = await read('state', emptyState);
  const n = state.noise;
  if (n.tabId == null || tab.id === n.tabId) return;
  if (tab.openerTabId === n.tabId) {
    await api.tabs.remove(tab.id).catch(() => {});
    await log({ type: 'safety', text: 'Closed a pop-up opened by a noise page' });
  }
});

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
    case 'veto-persona':
      return reply(vetoPersona(msg.personaId).then(() => ({ ok: true })));
    case 'correct-label':
      return reply(correctLabel(msg.topicKey, msg.label).then(() => ({ ok: true })));
    case 'run-now':
      return reply(runSessionNow());
    case 'measure-now':
      return reply(runMeasurementNow({ retake: !!msg.retake }).then((ok) => ({ ok })));
    case 'status':
      return reply(statusSummary());
    case 'idle-hello':
      return reply(getSettings().then((st) => adoptIdleTab(sender.tab, st.watchMode)).then((ok) => ({ ok })));
    default:
      return false;
  }
});

setNativeHandlers({
  onConditions: (c) =>
    updateState((s) => {
      s.conditions = { native: true, at: Date.now(), onBattery: !!c.onBattery, metered: !!c.metered, cpuHigh: !!c.cpuHigh, fullscreen: !!c.fullscreen, inCall: !!c.inCall };
    }),
  onCommand: async (c) => {
    const settings = await getSettings();
    if (c.cmd === 'pause') {
      await api.storage.local.set({ settings: { ...settings, pausedUntil: Date.now() + (c.minutes || 60) * 60000 } });
    } else if (c.cmd === 'resume') {
      await api.storage.local.set({ settings: { ...settings, enabled: true, pausedUntil: 0 } });
    } else if (c.cmd === 'open-dashboard') {
      await api.windows.create({ url: api.runtime.getURL('ui/dashboard.html'), focused: true });
    }
    sendNative({ type: 'ack', id: c.id });
  },
});

setup();

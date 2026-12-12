// The noise window: the only place Elsewise ever browses. It never opens,
// reads or changes tabs in your own windows.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { updateState, read, emptyState, log } from './store.js';

export const IDLE_URL = () => api.runtime.getURL('ui/idle.html');

async function exists(windowId, tabId) {
  if (windowId == null || tabId == null) return false;
  try {
    const tab = await api.tabs.get(tabId);
    return tab && tab.windowId === windowId;
  } catch {
    return false;
  }
}

/** Is this tab the noise tab? Every action checks this first (metric M8). */
export async function isNoiseTab(tabId) {
  const state = await read('state', emptyState);
  return tabId != null && tabId === state.noise.tabId;
}

export async function getNoise() {
  const state = await read('state', emptyState);
  const ok = await exists(state.noise.windowId, state.noise.tabId);
  return ok ? state.noise : null;
}

/** Open the noise window if it is not there. Never takes focus. */
export async function ensureNoiseWindow(watchMode) {
  const current = await getNoise();
  if (current) return current;
  const base = { url: IDLE_URL(), type: 'normal' };
  let win;
  try {
    win = watchMode
      ? await api.windows.create({ ...base, focused: false, width: 1180, height: 820 })
      : await api.windows.create({ ...base, focused: false, state: 'minimized' });
  } catch {
    // Some browsers reject `focused: false` or a minimized create.
    win = await api.windows.create(base);
    if (!watchMode) await api.windows.update(win.id, { state: 'minimized' }).catch(() => {});
  }
  const tab = win.tabs?.[0] ?? (await api.tabs.query({ windowId: win.id }))[0];
  await api.tabs.update(tab.id, { muted: true }).catch(() => {});
  await updateState((s) => {
    s.noise = { windowId: win.id, tabId: tab.id };
  });
  await log({ type: 'window', text: watchMode ? 'Opened the noise window (watch mode)' : 'Opened the noise window (hidden)' });
  return { windowId: win.id, tabId: tab.id };
}

/**
 * The background app opens the browser straight onto the idle page. That page
 * says hello; if no noise window exists and its window holds only that one
 * tab, it becomes the noise window. (No other tabs are queried or read.)
 */
export async function adoptIdleTab(tab, watchMode) {
  if (!tab || tab.id == null) return false;
  if (await getNoise()) return false;
  const siblings = await api.tabs.query({ windowId: tab.windowId });
  if (siblings.length !== 1) return false;
  await api.tabs.update(tab.id, { muted: true }).catch(() => {});
  await updateState((s) => {
    s.noise = { windowId: tab.windowId, tabId: tab.id };
  });
  if (!watchMode) await api.windows.update(tab.windowId, { state: 'minimized' }).catch(() => {});
  await log({ type: 'window', text: 'Using the window the background app opened as the noise window' });
  return true;
}

export async function applyWatchMode(watchMode) {
  const n = await getNoise();
  if (!n) return;
  await api.windows.update(n.windowId, watchMode ? { state: 'normal', focused: false } : { state: 'minimized' }).catch(() => {});
}

/** Navigate the noise tab. Refuses (and records) anything else. */
export async function navigateNoise(tabId, url) {
  if (!(await isNoiseTab(tabId))) {
    await updateState((s) => {
      s.safety.blockedNavigations++;
    });
    await log({ type: 'safety', text: 'Refused to navigate a tab that is not the noise tab' });
    return false;
  }
  await api.tabs.update(tabId, { url, muted: true });
  return true;
}

export async function showIdle() {
  const n = await getNoise();
  if (n) await api.tabs.update(n.tabId, { url: IDLE_URL() }).catch(() => {});
}

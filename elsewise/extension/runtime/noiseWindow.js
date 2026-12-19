// The noise window: the only place Elsewise ever browses. It never opens,
// reads or changes tabs in your own windows. It reads only their size, so
// the noise window can open at the size you use (a fixed size shows in
// every results page as the same window width and height).
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { updateState, read, emptyState, log } from './store.js';
import { isPublicWebUrl } from '../engine/publicUrl.js';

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

/**
 * Is this tab the noise tab? Every action checks this first (metric M8).
 * Tab and window ids start again after a browser restart, so a tab of
 * yours could get the old noise tab's id: the tab must also still be in the
 * noise window (and background.js forgets the noise window at startup).
 */
export async function isNoiseTab(tabId) {
  const state = await read('state', emptyState);
  if (tabId == null || tabId !== state.noise?.tabId || state.noise.windowId == null) return false;
  return exists(state.noise.windowId, tabId);
}

export async function getNoise() {
  const state = await read('state', emptyState);
  const ok = await exists(state.noise.windowId, state.noise.tabId);
  return ok ? state.noise : null;
}

// Used only when none of your own windows can be read.
export const FALLBACK_SIZE = { width: 1180, height: 820 };

/**
 * The size of your own browser window: the focused one, else the biggest.
 * Only normal and maximized windows count (a maximized window reports the
 * size of the screen area it fills). No tab is read.
 */
export async function ownWindowSize(noiseWindowId = null) {
  try {
    const wins = await api.windows.getAll({ windowTypes: ['normal'] });
    const mine = wins.filter((w) => w.id !== noiseWindowId && !w.incognito && (w.state === 'normal' || w.state === 'maximized') && w.width > 300 && w.height > 300);
    if (!mine.length) return null;
    const pick = mine.find((w) => w.focused) || mine.sort((a, b) => b.width * b.height - a.width * a.height)[0];
    return { width: pick.width, height: pick.height };
  } catch {
    return null;
  }
}

/**
 * Watch mode: keep the noise window at your window's size. Checked when a
 * sitting starts, never during one. A window you moved or resized by hand
 * on purpose is left alone after that (sizedByYou).
 */
export async function matchOwnSize(noise) {
  if (!noise) return;
  try {
    const win = await api.windows.get(noise.windowId);
    if (win.state !== 'normal') return;
    const state = await read('state', emptyState);
    const want = await ownWindowSize(noise.windowId);
    if (!want) return;
    const last = state.noise?.size;
    // You resized the noise window yourself since we last set it: keep yours.
    if (last && (Math.abs(win.width - last.width) > 2 || Math.abs(win.height - last.height) > 2)) return;
    if (Math.abs(win.width - want.width) <= 16 && Math.abs(win.height - want.height) <= 16) return;
    await api.windows.update(noise.windowId, { width: want.width, height: want.height });
    const now = await api.windows.get(noise.windowId);
    await updateState((s) => {
      if (s.noise?.windowId === noise.windowId) s.noise.size = { width: now.width, height: now.height };
    });
  } catch {
    // window gone or the browser refused: nothing to do
  }
}

/** Open the noise window if it is not there. Never takes focus. */
export async function ensureNoiseWindow(watchMode) {
  const current = await getNoise();
  if (current) return current;
  const base = { url: IDLE_URL(), type: 'normal' };
  const size = (await ownWindowSize()) || FALLBACK_SIZE;
  let win;
  try {
    win = watchMode
      ? await api.windows.create({ ...base, focused: false, width: size.width, height: size.height })
      : await api.windows.create({ ...base, focused: false, state: 'minimized' });
  } catch {
    // Some browsers reject `focused: false` or a minimized create.
    win = await api.windows.create(base);
    if (!watchMode) await api.windows.update(win.id, { state: 'minimized' }).catch(() => {});
  }
  const tab = win.tabs?.[0] ?? (await api.tabs.query({ windowId: win.id }))[0];
  await api.tabs.update(tab.id, { muted: true }).catch(() => {});
  await updateState((s) => {
    s.noise = { windowId: win.id, tabId: tab.id, size: watchMode ? { width: win.width ?? size.width, height: win.height ?? size.height } : null };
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
  if (!isPublicWebUrl(url)) {
    // Security check: never your own computer or local network.
    await updateState((s) => {
      s.safety.blockedNavigations++;
    });
    await log({ type: 'safety', text: 'Refused to open a local-network or non-web address in the noise tab' });
    return false;
  }
  await api.tabs.update(tabId, { url, muted: true });
  return true;
}

/** Can the browser run a search the way its address bar does? */
export function canSearchLikeAddressBar() {
  return typeof api.search?.query === 'function' || typeof api.search?.search === 'function';
}

/**
 * Search in the noise tab with the browser's default engine, the way the
 * address bar does (Chrome: chrome.search.query; Firefox:
 * browser.search.search). Refuses (and records) any other tab.
 */
export async function searchNoise(tabId, text) {
  if (!(await isNoiseTab(tabId))) {
    await updateState((s) => {
      s.safety.blockedNavigations++;
    });
    await log({ type: 'safety', text: 'Refused to search in a tab that is not the noise tab' });
    return false;
  }
  if (typeof api.search?.query === 'function') await api.search.query({ text, tabId });
  else if (typeof api.search?.search === 'function') await api.search.search({ query: text, tabId });
  else return false;
  return true;
}

export async function showIdle() {
  const n = await getNoise();
  if (n) await api.tabs.update(n.tabId, { url: IDLE_URL() }).catch(() => {});
}

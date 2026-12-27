// SPDX-License-Identifier: GPL-3.0-or-later
// Toolbar badge: a small mark when something needs the user (signed out of a
// reader, background app gone). Display only; nothing here changes the noise.
import { api } from './api.js';
import { read, emptyState, emptyMeasurement } from './store.js';
import { loadData } from './data.js';
import { attention, badgeItems } from '../ui/overview.js';

let last = null;

export async function updateBadge(now = Date.now()) {
  if (!api.action?.setBadgeText) return;
  const [state, measurement, data, prefs] = await Promise.all([read('state', emptyState), read('measurement', emptyMeasurement), loadData(), api.storage.local.get('uiPrefs')]);
  const skipReaders = prefs?.uiPrefs?.skipReaders || []; // sites the user said they don't use in this browser
  const items = badgeItems(attention({ state, measurement, readers: data.readers?.readers || [], now, skipReaders }), state);
  const text = items.length ? '!' : '';
  if (text === last) return;
  last = text;
  await api.action.setBadgeText({ text });
  if (text) await api.action.setBadgeBackgroundColor?.({ color: '#e2461b' });
  await api.action.setTitle?.({ title: items.length ? `Elsewise: ${items[0].title}` : 'Elsewise' });
}

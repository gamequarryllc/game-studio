// SPDX-License-Identifier: GPL-3.0-or-later
import { api } from '../runtime/api.js';
import { DEFAULT_SETTINGS } from '../runtime/store.js';

const $ = (id) => document.getElementById(id);

async function render() {
  const got = await api.storage.local.get('settings');
  const settings = { ...DEFAULT_SETTINGS, ...(got.settings || {}) };
  const st = await api.runtime.sendMessage({ type: 'status' }).catch(() => null);
  const paused = st?.paused;
  $('line').replaceChildren();
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.style.background = paused ? 'var(--warn)' : '#12896f';
  const word = document.createElement('span');
  word.textContent = paused ? 'Paused' : 'Running';
  $('line').append(dot, word);
  $('what').textContent = paused ? st?.pauseReason || 'Paused' : st?.activity || 'Between sessions';
  $('today').textContent = st ? `Today: ${st.searchesToday} searches, ${st.pagesToday} pages, 0 ad clicks` : '';
  $('toggle').textContent = paused ? 'Resume' : 'Turn off';
  $('toggle').onclick = async () => {
    await api.storage.local.set({ settings: { ...settings, ...(paused ? { enabled: true, pausedUntil: 0 } : { enabled: false }) } });
    setTimeout(render, 200);
  };
  $('pause').onclick = async () => {
    await api.storage.local.set({ settings: { ...settings, pausedUntil: Date.now() + 3600000 } });
    setTimeout(render, 200);
  };
}

$('open').onclick = (e) => {
  e.preventDefault();
  api.windows.create({ url: api.runtime.getURL('ui/dashboard.html'), focused: true });
  window.close();
};
render();

// SPDX-License-Identifier: GPL-3.0-or-later
import { api } from '../runtime/api.js';

async function render() {
  const st = await api.runtime.sendMessage({ type: 'status' }).catch(() => null);
  document.getElementById('state').textContent = st ? (st.paused ? `Paused: ${st.pauseReason}` : st.running ? st.activity : `Waiting for the next session · ${st.searchesToday} searches today`) : '';
}
api.runtime.sendMessage({ type: 'idle-hello' }).catch(() => {});
render();
setInterval(render, 20000);

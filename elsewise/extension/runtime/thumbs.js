// Small screenshots of noise pages for the "What it did" view. Only the
// noise window is ever captured, images stay in this browser's extension
// storage, and only the last week's are kept (at most 200; forget.js). A hidden (minimized)
// noise window can't be captured, so those pages show without a picture.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { update } from './store.js';
import { isNoiseTab } from './noiseWindow.js';

const MAX_THUMBS = 200;
const WIDTH = 360;

async function shrink(dataUrl) {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return dataUrl;
  const blob = await (await fetch(dataUrl)).blob();
  const bmp = await createImageBitmap(blob);
  const h = Math.round((bmp.height * WIDTH) / bmp.width);
  const canvas = new OffscreenCanvas(WIDTH, h);
  canvas.getContext('2d').drawImage(bmp, 0, 0, WIDTH, h);
  const out = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.6 });
  const buf = new Uint8Array(await out.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return `data:image/jpeg;base64,${btoa(bin)}`;
}

/** Capture the noise tab as it looks now and remember it with the page. */
export async function captureThumb(tabId, windowId, meta) {
  try {
    if (!(await isNoiseTab(tabId))) return;
    const tab = await api.tabs.get(tabId);
    if (!tab.active || tab.url !== meta.url) return; // moved on already
    const raw = await api.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 70 });
    const img = await shrink(raw);
    await update('thumbs', () => [], (list) => {
      list.push({ at: Date.now(), img, ...meta });
      if (list.length > MAX_THUMBS) list.splice(0, list.length - MAX_THUMBS);
    });
  } catch {
    /* minimized window or a page Chrome won't capture: no picture */
  }
}

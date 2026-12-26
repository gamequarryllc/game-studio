// Real input never reaches a hidden page (threat map round 3): a window can be
// covered or minimized while a search is being typed, so every input command
// checks again. Runs trustedInput.js against a stand-in debugger.
// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';

const calls = [];
const store = { state: { noise: { windowId: 1, tabId: 7 } }, settings: { trustedInput: true } };
globalThis.chrome = {
  storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async () => {} }, onChanged: { addListener() {} } },
  debugger: { attach: async () => {}, detach: async () => {}, sendCommand: async (_t, method, params) => (calls.push([method, params?.type]), {}), onDetach: { addListener() {} } },
  permissions: { contains: async () => true },
  tabs: { get: async (id) => ({ id, windowId: 1 }) },
  runtime: { getURL: (x) => x },
};
const { click, setPageHidden } = await import('../extension/runtime/trustedInput.js');
const box = { x: 100, y: 100, w: 200, h: 30 };
const view = { w: 1200, h: 800 };
const inputs = () => calls.filter(([m]) => m.startsWith('Input.'));

test('no input reaches a page that reported itself hidden', async () => {
  setPageHidden(7, true);
  await assert.rejects(click(7, box, view), /page hidden/);
  assert.deepEqual(inputs(), []);
  setPageHidden(7, false);
  await click(7, box, view);
  assert.ok(inputs().some(([, t]) => t === 'mousePressed'));
  assert.ok(inputs().some(([, t]) => t === 'mouseReleased'));
});

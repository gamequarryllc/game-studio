// Link to the optional background app (native messaging). The app tells the
// extension about the computer (battery, metered network, CPU, calls) and
// passes on tray commands. Without the app the extension still works; it
// just cannot open the browser when it is closed.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';

export const HOST_NAME = 'elsewise.native_host';

let port = null;
let lastTry = 0;
let handlers = { onConditions: () => {}, onCommand: () => {} };

export function setNativeHandlers(h) {
  handlers = { ...handlers, ...h };
}

export function nativeConnected() {
  return !!port;
}

export function connectNative() {
  if (port || !api.runtime.connectNative) return !!port;
  if (Date.now() - lastTry < 5 * 60 * 1000) return false;
  lastTry = Date.now();
  try {
    port = api.runtime.connectNative(HOST_NAME);
  } catch {
    port = null;
    return false;
  }
  port.onMessage.addListener((msg) => {
    if (msg?.type === 'conditions') handlers.onConditions(msg);
    else if (msg?.type === 'command') handlers.onCommand(msg);
  });
  port.onDisconnect.addListener(() => {
    port = null;
  });
  port.postMessage({ type: 'hello', version: api.runtime.getManifest().version });
  return true;
}

export function sendNative(msg) {
  try {
    port?.postMessage(msg);
  } catch {
    port = null;
  }
}

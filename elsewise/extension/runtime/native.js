// Link to the optional background app (native messaging). The app tells the
// extension about the computer (battery, metered network, CPU, calls) and
// passes on tray commands and the on-device writer's searches. Without the
// app the extension still works; it just cannot open the browser when it is
// closed, and searches come from templates.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';

export const HOST_NAME = 'elsewise.native_host';

let port = null;
let lastTry = 0;
let handlers = { onConditions: () => {}, onCommand: () => {}, onWriter: () => {}, onWritten: () => {} };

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
    if (msg?.type === 'idle' && pending.has(msg.id)) {
      pending.get(msg.id)(msg.ms ?? null);
      pending.delete(msg.id);
    } else if (msg?.type === 'conditions') handlers.onConditions(msg);
    else if (msg?.type === 'command') handlers.onCommand(msg);
    else if (msg?.type === 'writer') handlers.onWriter(msg);
    else if (msg?.type === 'written') handlers.onWritten(msg);
  });
  port.onDisconnect.addListener(() => {
    port = null;
  });
  port.postMessage({ type: 'hello', version: api.runtime.getManifest().version });
  return true;
}

const pending = new Map();
let nextId = 1;

/**
 * Milliseconds since the user last used the keyboard or mouse, from the
 * background app, or null if unknown (no app, or the desktop doesn't say).
 */
export function userIdleMs(timeoutMs = 800) {
  if (!port) return Promise.resolve(null);
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    sendNative({ type: 'idle', id });
    setTimeout(() => {
      if (pending.delete(id)) resolve(null);
    }, timeoutMs);
  });
}

export function sendNative(msg) {
  try {
    port?.postMessage(msg);
  } catch {
    port = null;
  }
}

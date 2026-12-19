// "Real input" mode (on by default, switch in Settings).
//
// Ordinary extension scripts can only fake input: their scrolls and clicks
// carry isTrusted=false, and a search typed by setting a box's value leaves
// no keystrokes. In this mode the noise tab gets real browser input through
// chrome.debugger's Input domain instead:
//
//  - Events go to the noise tab's page only. They never move your mouse
//    pointer, never type into your windows and never change which window
//    has focus, so this works while you use the computer (OS-level input
//    tools like xdotool or uinput can't: they drive the one shared pointer
//    and keyboard). It also works the same on X11 and Wayland.
//  - Only the Input and Emulation domains are used (never Runtime), and
//    only on the noise tab; every call checks that first.
//  - Chrome shows a "started debugging this browser" bar while attached.
//    Cancelling it detaches us and the session falls back to the normal
//    method. Firefox has no chrome.debugger, so it always uses the normal
//    method.
//
// The guardrails don't change: same volume caps, ad clicks stay off, and
// any bot check still stops the session. This mode is not tuned against
// third-party bot detectors and makes no claim of being undetectable.
// SPDX-License-Identifier: GPL-3.0-or-later

import { api } from './api.js';
import { isNoiseTab } from './noiseWindow.js';
import { getSettings, log } from './store.js';
import { isPublicWebUrl } from '../engine/publicUrl.js';
import { makeRng, randomSeed } from '../engine/rng.js';
import { mousePath, typingPlan, wheelPlan, clickHoldMs } from '../engine/humanInput.js';

const rng = makeRng(randomSeed());
const PROTOCOL = '1.3';
const attached = new Set();
const pointer = new Map(); // tabId -> {x, y}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let declined = false; // you cancelled the debugging bar: stay off until restart

export const DEBUGGER_PERMISSION = { permissions: ['debugger'] };

/** Is real-input mode on, permitted and supported here? */
export async function trustedAvailable() {
  if (declined || !api?.debugger?.attach) return false;
  const settings = await getSettings();
  if (!settings.trustedInput) return false;
  return api.permissions.contains(DEBUGGER_PERMISSION).catch(() => false);
}

if (api?.debugger?.onDetach) {
  api.debugger.onDetach.addListener((source, reason) => {
    if (source.tabId == null) return;
    attached.delete(source.tabId);
    pointer.delete(source.tabId);
    if (reason === 'canceled_by_user') {
      declined = true;
      log({ type: 'safety', text: 'Real-input mode stopped: you cancelled the debugging bar. Using the normal method until the browser restarts.' });
    }
  });
}

// A debugger command can wait forever when the page makes no frames (a
// window hidden behind others, a page mid-navigation). A stuck promise would
// hold the page script and stall the session for minutes, so each command
// gives up after a few seconds and the page falls back to the normal method.
const COMMAND_TIMEOUT_MS = 4000;

function withTimeout(promise, ms, what) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// After one command times out, that tab gets the normal method for a while
// instead of paying the timeout on every keystroke and pointer move.
const STALL_REST_MS = 10 * 60 * 1000;
const stalledUntil = new Map(); // tabId -> time

// Tabs whose page reported itself hidden (content/page.js). The page checks
// before asking for input, but a window can be covered or minimized while a
// search is being typed: every command checks again, so typing stops at the
// next key and the session goes on the normal way (threat map round 3).
const hiddenTabs = new Set();

export function setPageHidden(tabId, hidden) {
  if (!Number.isInteger(tabId)) return;
  if (hidden) hiddenTabs.add(tabId);
  else hiddenTabs.delete(tabId);
}

async function send(tabId, method, params) {
  if (!(await isNoiseTab(tabId))) throw new Error('not the noise tab');
  // A key or button already down is still let up, so nothing stays pressed.
  const release = params?.type === 'keyUp' || params?.type === 'mouseReleased';
  if (hiddenTabs.has(tabId) && method.startsWith('Input.') && !release) throw new Error('page hidden');
  if ((stalledUntil.get(tabId) || 0) > Date.now()) throw new Error('real input is resting on this tab');
  try {
    return await withTimeout(api.debugger.sendCommand({ tabId }, method, params), COMMAND_TIMEOUT_MS, method);
  } catch (e) {
    if (/timed out/.test(e?.message || '')) stalledUntil.set(tabId, Date.now() + STALL_REST_MS);
    throw e;
  }
}

async function ensureAttached(tabId) {
  if (attached.has(tabId)) return;
  if (!(await isNoiseTab(tabId))) throw new Error('not the noise tab');
  await withTimeout(api.debugger.attach({ tabId }, PROTOCOL), COMMAND_TIMEOUT_MS, 'attach');
  attached.add(tabId);
  // The noise window sits behind yours. A page you click in has focus, so
  // let the page see itself as focused (this doesn't touch real focus).
  await send(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
}

export async function detach(tabId) {
  hiddenTabs.delete(tabId);
  if (!attached.has(tabId)) return;
  attached.delete(tabId);
  pointer.delete(tabId);
  await api.debugger.detach({ tabId }).catch(() => {});
}

function startPoint(tabId, view) {
  if (!pointer.has(tabId)) pointer.set(tabId, { x: Math.round(view.w * (0.3 + 0.4 * rng.next())), y: Math.round(view.h * (0.3 + 0.4 * rng.next())) });
  return pointer.get(tabId);
}

async function moveTo(tabId, box, view) {
  const from = startPoint(tabId, view);
  const path = mousePath(rng, from, box);
  let last = 0;
  for (const p of path) {
    await sleep(Math.max(0, p.t - last));
    last = p.t;
    const x = Math.min(view.w - 1, Math.max(0, p.x));
    const y = Math.min(view.h - 1, Math.max(0, p.y));
    await send(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
    pointer.set(tabId, { x, y });
  }
  return pointer.get(tabId);
}

// Security check (clickjacking), not behaviour: the page script checked the
// link was on top when it asked for the click, but the pointer then takes a
// second or more to get there. Just before the button goes down, the page
// script (isolated world, top frame) looks again at the exact point:
// window.__elsewise.checkClick in content/page.js. Dispatched mouse x/y and
// elementFromPoint are both viewport CSS pixels of the top frame.
async function pageTargetCheck(tabId, point) {
  if (!(await isNoiseTab(tabId))) return null;
  const [r] = await api.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    func: (x, y) => window.__elsewise?.checkClick?.(x, y) ?? { ok: false },
    args: [point.x, point.y],
  });
  return r?.result ?? null;
}
let targetCheck = pageTargetCheck;

/** Tests: stand in for the page check (null restores it). */
export function setTargetCheck(fn) {
  targetCheck = fn || pageTargetCheck;
}

/** Is the approved link (`link`) still what sits under the pointer? */
async function linkStillThere(tabId, at, link) {
  try {
    const r = await withTimeout(Promise.resolve(targetCheck(tabId, at)), COMMAND_TIMEOUT_MS, 'click check');
    return !!r?.ok && r.url === link && isPublicWebUrl(link) && isPublicWebUrl(r.href);
  } catch {
    return false;
  }
}

/**
 * Move the pointer to a box (viewport CSS pixels) and click it. With
 * `link` (the approved address of a link click) the target is checked again
 * right before the button goes down; if it changed, nothing is pressed and
 * this throws, so the page goes on the normal way.
 */
export async function click(tabId, box, view, { link = null } = {}) {
  await ensureAttached(tabId);
  const at = await moveTo(tabId, box, view);
  await sleep(40 + rng.next() * 160);
  if (link != null && !(await linkStillThere(tabId, at, link))) {
    await log({ type: 'safety', text: 'Did not click a link: it moved or something covered it' });
    throw new Error('click target changed');
  }
  const base = { x: at.x, y: at.y, button: 'left', clickCount: 1 };
  await send(tabId, 'Input.dispatchMouseEvent', { ...base, type: 'mousePressed', buttons: 1 });
  await sleep(clickHoldMs(rng));
  await send(tabId, 'Input.dispatchMouseEvent', { ...base, type: 'mouseReleased', buttons: 0 });
}

/** Move the pointer to somewhere in a box and leave it there (no click). */
export async function hover(tabId, box, view) {
  await ensureAttached(tabId);
  await moveTo(tabId, box, view);
}

/** Scroll about dy pixels with wheel notches, pointer over the page. */
export async function wheel(tabId, dy, view) {
  await ensureAttached(tabId);
  const at = startPoint(tabId, view);
  for (const n of wheelPlan(rng, dy)) {
    await sleep(n.delay);
    await send(tabId, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x: at.x, y: at.y, deltaX: 0, deltaY: n.delta });
  }
}

function keyInfo(key) {
  if (key === 'Backspace') return { key, code: 'Backspace', windowsVirtualKeyCode: 8 };
  if (key === 'Enter') return { key, code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' };
  if (key === ' ') return { key, code: 'Space', windowsVirtualKeyCode: 32, text: ' ' };
  if (/^[a-z]$/i.test(key)) return { key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), text: key };
  if (/^[0-9]$/.test(key)) return { key, code: `Digit${key}`, windowsVirtualKeyCode: key.charCodeAt(0), text: key };
  return { key, text: key };
}

/** Select everything in the focused box (Ctrl+A), as people do before retyping. */
async function selectAll(tabId) {
  const mod = { modifiers: 2 }; // Ctrl
  await send(tabId, 'Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, ...mod });
  await sleep(60 + rng.next() * 120);
  await send(tabId, 'Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, commands: ['selectAll'], ...mod });
  await sleep(70 + rng.next() * 60);
  await send(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, ...mod });
  await sleep(40 + rng.next() * 100);
  await send(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17 });
  await sleep(150 + rng.next() * 300);
}

async function keyEvent(tabId, key, down) {
  const { text, ...rest } = keyInfo(key);
  if (!down) return send(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', ...rest });
  return send(tabId, 'Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...rest, ...(text ? { text, unmodifiedText: text } : {}) });
}

async function press(tabId, key, hold) {
  await keyEvent(tabId, key, true);
  await sleep(hold);
  await keyEvent(tabId, key, false);
}

/**
 * Type text into whatever the page has focused, then optionally Enter.
 * `typist` and `pace` come from the persona (engine/humanInput.js). Key
 * downs and ups are played on one timeline, so keys can overlap (rollover).
 */
export async function type(tabId, text, { enter = false, typist, pace = 1, selectAll: replace = false } = {}) {
  await ensureAttached(tabId);
  if (replace) await selectAll(tabId);
  const events = [];
  let t = 0;
  for (const k of typingPlan(rng, text, typist, pace)) {
    t += k.delay;
    events.push({ t, key: k.key, down: true });
    events.push({ t: t + k.hold, key: k.key, down: false });
  }
  events.sort((a, b) => a.t - b.t || (a.down ? 1 : -1));
  let now = 0;
  for (const e of events) {
    await sleep(Math.max(0, e.t - now));
    now = e.t;
    await keyEvent(tabId, e.key, e.down);
  }
  if (enter) {
    await sleep(300 + rng.next() * 900); // a look at the box before submitting
    await press(tabId, 'Enter', 60 + rng.next() * 60);
  }
}

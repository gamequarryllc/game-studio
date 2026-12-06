// One handle for both browsers. Firefox exposes `browser`, Chrome `chrome`;
// in Manifest V3 both return promises.
// SPDX-License-Identifier: GPL-3.0-or-later
export const api = globalThis.browser ?? globalThis.chrome;
export const isFirefox = typeof globalThis.browser !== 'undefined' && typeof globalThis.browser.runtime?.getBrowserInfo === 'function';

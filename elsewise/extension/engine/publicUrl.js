// Security check: the noise tab only ever goes to the public web. A page it
// reads (or a redirect) must never send it to your router, a printer, a dev
// server on this computer or anything else on your local network, where it
// would act with your browser's access. This is a guardrail, not behaviour.
//
// content/page.js keeps its own copy of isPublicWebUrl (content scripts
// can't import modules); tests/security.test.mjs checks the two agree.
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * True only for an ordinary public web address: http(s), a dotted host
 * name that isn't a local-only name, no IP literal (IPv4 in any spelling,
 * which the URL parser turns into dotted decimal, or IPv6), no user name or
 * password and no port other than the default ones.
 */
export function isPublicWebUrl(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  if (u.port !== '' && u.port !== '80' && u.port !== '443') return false;
  const host = u.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host || host.startsWith('[') || host.includes(':')) return false; // IPv6 literal
  if (/^[0-9.]+$/.test(host)) return false; // IPv4 literal (0x7f.1, 2130706433 and 127.1 arrive here as dotted decimal)
  if (!host.includes('.')) return false; // single label: intranet names, "localhost"
  const local = ['localhost', 'local', 'internal', 'lan', 'home.arpa', 'intranet', 'corp', 'home', 'private', 'localdomain'];
  if (local.some((s) => host === s || host.endsWith(`.${s}`))) return false;
  return true;
}

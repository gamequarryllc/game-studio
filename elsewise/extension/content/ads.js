// Injected into every frame of the noise tab after a page is read, to note
// which ads were shown (without clicking). Returns a plain list.
// SPDX-License-Identifier: GPL-3.0-or-later
export function sampleAdsInFrame(adPatterns) {
  const out = [];
  const low = (s) => String(s || '').toLowerCase();
  for (const a of document.querySelectorAll('a[href]')) {
    const href = a.href;
    if (!adPatterns.some((p) => low(href).includes(low(p)))) continue;
    let domain = '';
    try {
      const u = new URL(href);
      const dest = u.searchParams.get('adurl') || u.searchParams.get('url');
      domain = dest ? new URL(dest).hostname : u.hostname;
    } catch {
      /* ignore */
    }
    const img = a.querySelector('img[alt]');
    const text = (a.innerText || a.getAttribute('aria-label') || img?.alt || '').trim().slice(0, 120);
    if (text || domain) out.push({ text, domain });
    if (out.length >= 10) break;
  }
  return out;
}

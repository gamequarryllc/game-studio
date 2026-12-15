// Where a persona's search starts. People start most searches in the
// browser's address bar, which searches with the browser's default engine
// and marks the results address as coming from the browser itself
// (Chrome: sourceid=chrome). A noise window that always opened the
// engine's home page, or loaded a bare /search?q= address, would start
// every fake search a way the owner rarely does.
// SPDX-License-Identifier: GPL-3.0-or-later

// on: start searches through the browser's own search call (chrome.search /
//     browser.search), the way the address bar does.
// share: of the searches that could be typed on the engine's home page,
//     how many start in the address bar instead when the owner's own mix
//     is unknown (research/register.json "search-entry").
// minOwn: the owner's own browser-started + home-page-started searches
//     needed before their mix replaces the default.
// reprobeDays: when the browser's default engine is not the persona's,
//     try again after this long (the owner may switch engines).
export const ADDRESS_BAR = { on: true, share: 0.85, minOwn: 20, reprobeDays: 7 };

/** Which engine (data/engines.json) a results address belongs to, or null. */
export function engineForUrl(engines, url) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return null;
  }
  const hit = (engines || []).find((e) => e.host && host.includes(e.host));
  return hit ? hit.id : null;
}

/**
 * Can this persona start in the address bar? Only when the browser's
 * default engine is the persona's engine, or not known yet (the first
 * address-bar search finds out where it lands).
 */
export function defaultMatches(known, engineId, now, reprobeDays = ADDRESS_BAR.reprobeDays) {
  if (!known || !known.engine) return true;
  if (known.engine === engineId) return true;
  return now - (known.at || 0) > reprobeDays * 864e5;
}

/**
 * Pick how this search starts:
 *  'refine' type into the results page's own box (still on the results)
 *  'bar'    the browser's own search call, like the address bar
 *  'home'   type on the engine's home page (real input)
 *  'url'    load the engine's results address (no real input, no bar)
 * `typed`: real input can type on this engine. `barOk`: the search call
 * exists and the default engine fits. `ownShare`: the owner's own share of
 * address-bar starts, or null when unknown.
 */
export function chooseEntry(rng, { typed, refine, barOk, ownShare = null }) {
  if (typed && refine) return 'refine';
  if (!barOk) return typed ? 'home' : 'url';
  if (!typed) return 'bar'; // nothing typed is possible, and a bare results address is rarer still
  return rng.chance(ownShare ?? ADDRESS_BAR.share) ? 'bar' : 'home';
}

/**
 * The owner's own mix, from their search addresses in local history:
 * searches the browser started (address bar, right-click search) against
 * searches typed on an engine's home page. Refinements on a results page
 * carry neither mark and are left out. Returns { bar, home, share|null }.
 */
export function entryShare(urls, minOwn = ADDRESS_BAR.minOwn) {
  let bar = 0;
  let home = 0;
  for (const u of urls || []) {
    let x;
    try {
      x = new URL(u);
    } catch {
      continue;
    }
    const p = x.searchParams;
    if (p.get('sourceid') === 'chrome' || p.get('sourceid') === 'chrome-mobile' || /^firefox-b/.test(p.get('client') || '') || p.get('form') === 'CHROMN' || p.get('FORM') === 'CHROMN') bar++;
    else if (p.get('source') === 'hp' || p.get('form') === 'QBLH' || p.get('FORM') === 'QBLH' || p.get('t') === 'h_') home++;
  }
  const n = bar + home;
  return { bar, home, share: n >= minOwn ? bar / n : null };
}

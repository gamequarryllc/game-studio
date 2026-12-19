// Where a persona's search starts. People start most searches in the
// browser's address bar, which searches with the browser's default engine
// and marks the results address as coming from the browser itself
// (Chrome: sourceid=chrome). A noise window that always opened the
// engine's home page, or loaded a bare /search?q= address, would start
// every fake search a way the owner rarely does.
//
// No extension can copy a search typed into Chrome's address bar: Chrome
// adds its own typing stats to those addresses (oq, gs_lcrp) and asks for
// suggestions as each key is typed, and extensions can't type there. The
// browser's search call (chrome.search.query) gives the address of a
// right-click or pasted search instead: sourceid=chrome without the stats
// (threat map round 11, 2026-12-15). So a persona copies the owner's
// right-click and pasted searches with that call, and types everything
// else on the engine's home page, which at least sends real keystrokes and
// suggestion requests the way the address bar does. Firefox and Bing add
// no typing stats, so there the browser's call looks like a typed search.
// SPDX-License-Identifier: GPL-3.0-or-later

// on: start searches through the browser's own search call (chrome.search /
//     browser.search) where that copies the owner.
// share: of the searches that could also be typed on the engine's home
//     page, how many use the browser's call, for an owner whose own mix
//     isn't known yet: right-click and pasted searches, assumed to be a
//     small part (research/register.json "search-entry").
// priorWeight: the owner's own marked searches are blended with that
//     default as if it were this many searches, so a thin history moves
//     the mix a little and a long one sets it.
// reprobeDays: when the browser's default engine is not the persona's,
//     try again after this long (the owner may switch engines).
export const ADDRESS_BAR = { on: true, share: 0.1, priorWeight: 20, reprobeDays: 7 };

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
 *  'bar'    the browser's own search call (a right-click or pasted search)
 *  'home'   type on the engine's home page (real input)
 *  'url'    load the engine's results address (no real input, no bar)
 * `typed`: real input can type on this engine. `barOk`: the search call
 * exists and the default engine fits. `ownShare`: the owner's own share of
 * starts through the browser's call, or null when unknown.
 */
export function chooseEntry(rng, { typed, refine, barOk, ownShare = null }) {
  if (typed && refine) return 'refine';
  if (!barOk) return typed ? 'home' : 'url';
  if (!typed) return 'bar'; // nothing typed is possible, and a bare results address is rarer still
  return rng.chance(ownShare ?? ADDRESS_BAR.share) ? 'bar' : 'home';
}

/**
 * The owner's own mix, from their search addresses in local history, in
 * three kinds: typed into Chrome's address bar (sourceid=chrome with its
 * typing stats: no extension can copy these), started by the browser some
 * other way (right-click, pasted; or Firefox and Bing, which add no typing
 * stats), and typed on an engine's home page. Refinements on a results page
 * carry none of these marks and are left out. `share` is the part the
 * browser's search call copies: the second kind, of all three, blended with
 * the population default (priorWeight); null when nothing is marked. Only
 * the counts are kept, never the addresses.
 */
export function entryShare(urls, { prior = ADDRESS_BAR.share, weight = ADDRESS_BAR.priorWeight } = {}) {
  let typed = 0;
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
    const chrome = p.get('sourceid') === 'chrome' || p.get('sourceid') === 'chrome-mobile';
    if (chrome && (p.has('gs_lcrp') || p.has('aqs') || p.has('oq'))) typed++;
    else if (chrome || /^firefox-b/.test(p.get('client') || '') || p.get('form') === 'CHROMN' || p.get('FORM') === 'CHROMN') bar++;
    else if (p.get('source') === 'hp' || p.get('form') === 'QBLH' || p.get('FORM') === 'QBLH' || p.get('t') === 'h_') home++;
  }
  const n = typed + bar + home;
  return { typed, bar, home, share: n ? (bar + prior * weight) / (n + weight) : null };
}

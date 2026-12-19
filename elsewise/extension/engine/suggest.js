// Search suggestions (query auto-completion). People often type part of a
// search and pick one of the box's own suggestions. For Elsewise this also
// brings in wording real people use that is not in its public topic list
// (red team round 3, finding 19). Pure functions; the runtime reads the
// suggestion list generically (ARIA listbox options), with no site code.
// SPDX-License-Identifier: GPL-3.0-or-later

export const SUGGEST = {
  rate: 0.25, // assumption: share of typed searches where the persona looks for a suggestion
  minQueryChars: 6,
  // Mitra et al. 2014: engagement peaks after slightly more than half the query is typed.
  prefixShare: [0.4, 0.75],
  // Mitra et al. 2014: ~38% of engagements right after a word's last letter, ~15% after the following space.
  atWordEnd: 0.38,
  afterSpace: 0.15,
  // Within a word, engagement peaks after its first 3 characters (Mitra et al. 2014).
  minIntoWord: 3,
  // Rank bias: the second suggestion gets under 40% of the first's use (Mitra et al. 2014);
  // ~75% of clicks fall in the top two (Li et al. 2014).
  rankWeights: [1, 0.38, 0.2, 0.12, 0.08, 0.06, 0.05, 0.04],
  lookMs: [500, 1500], // a look at the list before choosing
};

/** How much of q to type before looking at the suggestions. Null if q is too short. */
export function suggestPrefix(rng, q) {
  if (!q || q.length < SUGGEST.minQueryChars) return null;
  const [a, b] = SUGGEST.prefixShare;
  let cut = Math.round(q.length * rng.range(a, b));
  const ends = [];
  for (let i = 1; i < q.length; i++) if (q[i] === ' ' && q[i - 1] !== ' ') ends.push(i);
  const r = rng.next();
  if (ends.length && r < SUGGEST.atWordEnd + SUGGEST.afterSpace) {
    const near = ends.reduce((x, y) => (Math.abs(y - cut) < Math.abs(x - cut) ? y : x));
    cut = r < SUGGEST.atWordEnd ? near : near + 1;
  } else {
    // Mid-word: a few letters into a word, but not at its end.
    let start = q.lastIndexOf(' ', cut - 1) + 1;
    let end = q.indexOf(' ', start);
    if (end < 0) end = q.length;
    if (end - start <= SUGGEST.minIntoWord && end < q.length) {
      start = end + 1; // too short to stop inside: go on to the next word
      end = q.indexOf(' ', start);
      if (end < 0) end = q.length;
    }
    cut = Math.min(Math.max(cut, start + Math.min(SUGGEST.minIntoWord, end - start - 1)), end - 1);
  }
  cut = Math.min(cut, q.length - 1);
  return cut >= 3 ? q.slice(0, cut) : null;
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Choose one suggestion, or null. Only suggestions that continue what was
 * typed are eligible (so the search stays on the persona's topic), none that
 * are blocked, and the top of the list is far more likely.
 */
export function pickSuggestion(rng, options, prefix, isBlocked = () => false) {
  const p = norm(prefix);
  const ok = (options || [])
    .map((o, rank) => ({ ...o, rank, n: norm(o.text) }))
    .filter((o) => o.n && o.n.length > p.length && o.n.startsWith(p) && o.n.length <= 120 && !isBlocked(o.n));
  if (!ok.length) return null;
  const w = ok.map((o) => SUGGEST.rankWeights[Math.min(o.rank, SUGGEST.rankWeights.length - 1)]);
  let x = rng.next() * w.reduce((s, v) => s + v, 0);
  for (let i = 0; i < ok.length; i++) {
    x -= w[i];
    if (x <= 0) return ok[i];
  }
  return ok[ok.length - 1];
}

/**
 * Runs inside the page (scripting.executeScript): the visible options of an
 * open ARIA listbox, top to bottom, with their boxes. Generic; no site code.
 */
export function readSuggestionsInPage() {
  const seen = new Set();
  const out = [];
  for (const el of document.querySelectorAll('[role="listbox"] [role="option"]')) {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (r.width < 20 || r.height < 8 || r.bottom < 0 || r.top > innerHeight || st.visibility === 'hidden' || st.display === 'none') continue;
    // Skip options that are links to other pages (shortcuts, ads), keep plain completions.
    if (el.querySelector('a[href^="http"]') || el.closest('a[href^="http"]')) continue;
    const text = (el.getAttribute('aria-label') || el.innerText || '').split('\n')[0].trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push({ text, box: { x: r.left, y: r.top, w: r.width, h: r.height } });
    if (out.length >= 10) break;
  }
  return { options: out, view: { w: innerWidth, h: innerHeight } };
}

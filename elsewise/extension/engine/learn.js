// Round 6: people search for the names of things they just read about.
// In query logs, 43% of the words people add to a search had appeared on a
// page or results page they saw earlier in the session; eye tracking puts
// the share they had actually looked at at 21% (Eickhoff, Dungs & Tran,
// SIGIR 2015). A persona that only searches shipped templates stays generic
// ("best running shoes"), which an AI judge spotted at once. So personas pick
// up product, place and people names from the pages they read and search for
// them later. No site-specific code: the names come from capitalised phrases
// that repeat in a page's own text. Pure functions.
// SPDX-License-Identifier: GPL-3.0-or-later

import { isBlocked } from './text.js';

export const LEARN = {
  // Share of later searches in a session that reuse a name from an earlier
  // page: between the eye-tracking (21%) and log (43%) figures.
  borrow: 0.3,
  // Chance that a session on an interest opens with a name read about before
  // (going back to a thing you read about). A design choice, not measured.
  openWith: 0.2,
  // When a persona makes a one- or two-word search and it has read names for
  // this interest, the search is a name this often. Design choice, after
  // short searches in real histories being mostly names of things.
  shortFromNames: 0.6,
  perKey: 10, // names kept per interest
  perPage: 4, // names taken from one page
  forgetDays: 60, // names not seen again for this long are dropped
  minCount: 2, // a multi-word name must repeat this often on the page
  minCountSingle: 3, // a one-word name must repeat more
};

const DAY = 24 * 60 * 60 * 1000;

// Capitalised words that are not names, and site furniture.
const STOP = new Set(
  `a an the and or but of in on at to for from with by as is are was were be this that these those it its our your my their his her we you they i
  how why what when where who which best top new our review reviews guide tips news home menu search share subscribe newsletter sign log login privacy policy terms cookie cookies
  advertisement sponsored related read more comments reply contact about us all rights reserved copyright click here image photo video credit getty updated published
  monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december
  mr mrs ms dr also however but so if then there here one two three first last next see free buy shop sale deals price prices cheap step steps part chapter table contents faq yes no ok
  pros cons verdict bottom line overall rating score editor editors pick choice winner`.split(/\s+/),
);

const WORD = /^(?:[A-Z][\p{L}'’.-]*|[a-z]+[A-Z][\p{L}]*|\d+[A-Za-z]*|[A-Z]+\d*)$/u; // Brooks, iPhone, 16, 4070Ti, RTX
const isCap = (w) => /^[A-Z]/.test(w) || /^[a-z]+[A-Z]/.test(w);
const isNum = (w) => /^\d/.test(w);

/**
 * Names on a page: capitalised runs of 1-4 words (with model numbers) that
 * appear mid-sentence and repeat. page: { title, headings: [..], text, host }.
 * Returns up to LEARN.perPage names, best first.
 */
export function extractNames(page, blocked = [], cfg = LEARN) {
  const text = `${(page.headings || []).join('. ')}. ${page.text || ''}`.slice(0, 40000);
  const hostWords = new Set(String(page.host || '').toLowerCase().split(/[.-]/));
  const counts = new Map();
  // Sentences, then words. A capital at the start of a sentence says nothing.
  for (const sentence of text.split(/[.!?:;\n•|()"“”[\]]+/)) {
    const words = sentence.split(/[\s,]+/).filter(Boolean);
    let run = [];
    const flush = () => {
      while (run.length && (STOP.has(run[0].toLowerCase()) || isNum(run[0]))) run.shift();
      while (run.length && STOP.has(run[run.length - 1].toLowerCase())) run.pop();
      if (run.length && run.length <= 4 && run.some(isCap)) {
        const name = run.join(' ').replace(/[’']s$/, '');
        counts.set(name, (counts.get(name) || 0) + 1);
      }
      run = [];
    };
    words.forEach((w, i) => {
      const clean = w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, '');
      const ok = clean && WORD.test(clean) && !(i === 0 && !isNum(clean) && !/[A-Z].*[A-Z]|\d/.test(clean.slice(1)));
      if (ok && !(isNum(clean) && !run.length)) run.push(clean);
      else flush();
      if (run.length > 4) flush();
    });
    flush();
  }
  const out = [];
  for (const [name, n] of counts) {
    const parts = name.split(' ');
    const need = parts.length > 1 ? cfg.minCount : cfg.minCountSingle;
    if (n < need) continue;
    if (name.length < 3 || name.length > 32) continue;
    if (parts.length === 1 && (name.length < 4 || /^[A-Z]+$/.test(name) && name.length < 3)) continue;
    if (parts.every((p) => STOP.has(p.toLowerCase()) || isNum(p))) continue;
    if (parts.some((p) => hostWords.has(p.toLowerCase()))) continue; // the site's own name
    if (isBlocked(name, blocked)) continue;
    const score = n * (1 + 0.6 * (parts.length - 1)) * (parts.some(isNum) ? 1.5 : 1);
    out.push({ name, score });
  }
  // A name inside a longer kept name ("Ghost" in "Brooks Ghost 16") is the same thing.
  out.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const c of out) {
    const lc = c.name.toLowerCase();
    if (kept.some((k) => k.toLowerCase().includes(lc) || lc.includes(k.toLowerCase()))) continue;
    kept.push(c.name);
    if (kept.length >= cfg.perPage) break;
  }
  return kept;
}

/** Add a page's names to what a persona remembers for one interest. */
export function rememberNames(learned, key, names, now, cfg = LEARN) {
  const all = { ...(learned || {}) };
  const list = (all[key] || []).filter((x) => now - x.at < cfg.forgetDays * DAY);
  for (const name of names) {
    const hit = list.find((x) => x.term.toLowerCase() === name.toLowerCase());
    if (hit) Object.assign(hit, { n: hit.n + 1, at: now });
    else list.push({ term: name, n: 1, at: now });
  }
  list.sort((a, b) => b.n - a.n || b.at - a.at);
  all[key] = list.slice(0, cfg.perKey);
  return all;
}

const AFTER = ['review', 'reddit', 'price'];
const isModel = (t) => /\d/.test(t); // "Ghost 16", "RTX 4070": a product line

/**
 * A search built from a remembered name. Products (names with a model
 * number) get the name alone, the name plus a common add-on, or two
 * products compared. Other names (places, people, works) are searched alone
 * or with "reddit": "Central Park price" is not a thing anyone types.
 */
/**
 * Written sessions are planned before any page is read, so a name read on a
 * page during the session can take the place of the next planned search, at
 * the same borrow share as template sessions. Real pages carry real, current
 * names, which small models get wrong (rounds 10-13: invented or stock names
 * were the judge's main tell). Returns the name, or null.
 */
export function borrowFromPage(rng, pageNames, searched, cfg = LEARN) {
  const fresh = [...new Set(pageNames || [])].filter((n) => n && !searched.has(String(n).toLowerCase()));
  if (!fresh.length || !rng.chance(cfg.borrow)) return null;
  return rng.pick(fresh);
}

/**
 * A borrowed name, cased like the search it replaces: all lowercase, or only
 * a capital first letter as a phone types it, never the catalog spelling
 * ("Squier Classic Vibe" read as copied from a page, round 14).
 */
export function caseLike(name, planned) {
  const p = String(planned || '');
  const low = String(name).toLowerCase();
  return p && p === p.toLowerCase() ? low : low.charAt(0).toUpperCase() + low.slice(1);
}

export function namedQuery(rng, terms) {
  if (!terms?.length) return null;
  const w = (x) => x.n + 1;
  const a = rng.weighted(terms, w).term;
  const r = rng.next();
  if (isModel(a)) {
    const rivals = terms.filter((x) => x.term !== a && isModel(x.term));
    if (r < 0.2 && rivals.length) return `${a} vs ${rng.weighted(rivals, w).term}`;
    if (r < 0.5) return `${a} ${rng.pick(AFTER)}`;
    return a;
  }
  return r < 0.15 ? `${a} reddit` : a;
}

/**
 * What a persona searched lately, so the planner can keep repeats near the
 * user's own repeat share. { "search text": last time }, 90 days, at most 600.
 */
export function rememberSearches(recent, searched, now) {
  const out = {};
  for (const [q, at] of Object.entries(recent || {})) if (now - at < 90 * DAY) out[q] = at;
  for (const q of searched || []) out[q] = now;
  const keys = Object.keys(out);
  if (keys.length > 600) keys.sort((a, b) => out[a] - out[b]).slice(0, keys.length - 600).forEach((k) => delete out[k]);
  return out;
}

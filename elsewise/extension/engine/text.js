// Small text helpers shared by the engine, the guardrails and measurement.
// SPDX-License-Identifier: GPL-3.0-or-later

export function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9+\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP = new Set(['and', 'or', 'the', 'a', 'an', 'of', 'for', 'to', 'in', 'on', 'with', 'vs', 'best', 'near', 'how', 'what']);

export function tokens(s) {
  return normalize(s)
    .split(' ')
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** Flatten the blockedTerms object of guardrails.json into one list. */
export function blockedTermList(guardrails, extra = []) {
  const out = [];
  for (const [k, v] of Object.entries(guardrails.blockedTerms || {})) {
    if (k.startsWith('_')) continue;
    if (Array.isArray(v)) out.push(...v);
  }
  return out.concat(extra || []).map((t) => normalize(t)).filter(Boolean);
}

/**
 * True if the text contains a blocked term. A term matches at the start of a
 * word ("pregnan" matches "pregnancy"); multi-word terms match as phrases.
 */
export function isBlocked(text, terms) {
  const t = ' ' + normalize(text) + ' ';
  return terms.some((term) => t.includes(' ' + term)) || looksLikeAddress(text);
}

// Threat map round 2: persona searches sit in the user's real search history,
// and keyword warrants return everyone who searched a given string. A street
// address (often someone's home) is never searched or followed.
const ADDRESS = /\b\d{1,6}\s+(?:[nsew]\.?\s+)?((?:[a-z0-9'-]+\s+){1,3})(?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|ct|court|blvd|boulevard|way|pl|place|ter|terrace|cir|circle|pkwy|parkway|hwy|highway|trl|trail)\b/gi;
// "10 best road bikes", "100 mile trail", "2 lane highway" are lists and
// distances, not addresses.
const NOT_A_STREET = new Set(['best', 'top', 'cheap', 'cheapest', 'good', 'great', 'new', 'used', 'old', 'easy', 'fun', 'free',
  'mile', 'miles', 'km', 'day', 'days', 'hour', 'hours', 'minute', 'minutes', 'year', 'years', 'lane', 'way', 'ways', 'things', 'places', 'people']);

/** True for text holding a street address ("1423 Maple Ave", "52 N Oak Street"). */
export function looksLikeAddress(text) {
  for (const m of String(text || '').matchAll(ADDRESS)) {
    if (!NOT_A_STREET.has(m[1].trim().split(/\s+/)[0].toLowerCase())) return true;
  }
  return false;
}

/** True if a URL contains any of the patterns (case-insensitive). */
export function urlMatches(url, patterns) {
  const u = String(url || '').toLowerCase();
  return patterns.some((p) => u.includes(String(p).toLowerCase()));
}

/** Fill {slot} placeholders. Unknown slots are left empty and squeezed out. */
export function fillTemplate(template, slots) {
  return template
    .replace(/\{([a-z0-9_]+)\}/gi, (_, k) => (slots[k] != null ? String(slots[k]) : ''))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words in a string, for the query-length check. */
export function wordCount(s) {
  return String(s).trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Does an ad-profile topic like "Moving & Relocation" match any of these
 * labels? Token overlap, with word-start matching so "car" matches "cars".
 */
export function labelMatches(topic, labels) {
  const tt = tokens(topic);
  if (!tt.length) return false;
  for (const label of labels) {
    const lt = tokens(label);
    if (!lt.length) continue;
    const hit = lt.every((l) => tt.some((t) => t.startsWith(l) || l.startsWith(t)));
    if (hit) return true;
  }
  return false;
}

/** Map free text to a category id from categories.json, or null. */
export function classify(text, categories) {
  const t = ' ' + normalize(text) + ' ';
  let best = null;
  let bestScore = 0;
  for (const [id, words] of Object.entries(categories)) {
    let score = 0;
    for (const w of words) {
      const n = normalize(w);
      if (n && t.includes(' ' + n)) score += n.includes(' ') ? 2 : 1;
    }
    if (score > bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

// Metric calculations (pure). Definitions match docs/measurement.md.
// SPDX-License-Identifier: GPL-3.0-or-later

import { normalize, labelMatches, classify } from '../engine/text.js';

/**
 * Label each topic in a snapshot.
 * - in the day-0 baseline              -> 'real'   (it was there before any noise)
 * - matches a label a persona injected -> 'noise'
 * - otherwise                          -> 'probably-real'
 * corrections: { [normalizedTopic]: 'real' | 'noise' } set by the user.
 */
export function labelTopics(topics, baselineTopics, injectedLabels, corrections = {}) {
  const base = new Set((baselineTopics || []).map(normalize));
  return (topics || []).map((topic) => {
    const key = normalize(topic);
    let label;
    if (corrections[key]) label = corrections[key];
    else if (base.has(key)) label = 'real';
    else if (labelMatches(topic, injectedLabels || [])) label = 'noise';
    else label = 'probably-real';
    return { topic, label };
  });
}

/** M1: share of inferred interests that are really the user's. */
export function realInterestShare(labeled) {
  if (!labeled?.length) return null;
  const real = labeled.filter((x) => x.label !== 'noise').length;
  return real / labeled.length;
}

/** M2: Jaccard distance between the day-0 set and this snapshot (0 same, 1 disjoint). */
export function profileDrift(baselineTopics, topics) {
  const a = new Set((baselineTopics || []).map(normalize));
  const b = new Set((topics || []).map(normalize));
  if (!a.size && !b.size) return null;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  const union = a.size + b.size - inter;
  return union ? 1 - inter / union : 0;
}

/** Jensen-Shannon divergence (base 2, 0..1) between two count maps. */
export function jensenShannon(p, q) {
  const keys = new Set([...Object.keys(p), ...Object.keys(q)]);
  const sp = Object.values(p).reduce((a, b) => a + b, 0);
  const sq = Object.values(q).reduce((a, b) => a + b, 0);
  if (!sp || !sq) return null;
  let d = 0;
  for (const k of keys) {
    const pk = (p[k] || 0) / sp;
    const qk = (q[k] || 0) / sq;
    const m = (pk + qk) / 2;
    if (pk > 0) d += 0.5 * pk * Math.log2(pk / m);
    if (qk > 0) d += 0.5 * qk * Math.log2(qk / m);
  }
  return d;
}

/** Category counts for a list of texts. */
export function categoryCounts(texts, categories) {
  const out = {};
  for (const t of texts) {
    const c = classify(t, categories);
    if (c) out[c] = (out[c] || 0) + 1;
  }
  return out;
}

/**
 * M3: how relevant the ads you are shown are to your real interests.
 * samples: [{ text, domain }]. realTexts: day-0 topics. personaLabels: injected labels.
 */
export function adRelevance(samples, realTexts, personaLabels, categories) {
  const realCats = new Set(Object.keys(categoryCounts(realTexts, categories)));
  const personaCats = new Set(Object.keys(categoryCounts(personaLabels, categories)));
  const seen = {};
  let real = 0;
  let persona = 0;
  let classified = 0;
  for (const s of samples) {
    const c = classify(`${s.text || ''} ${s.domain || ''}`, categories);
    if (!c) continue;
    classified++;
    seen[c] = (seen[c] || 0) + 1;
    if (realCats.has(c)) real++;
    if (personaCats.has(c)) persona++;
  }
  if (!classified) return { samples: samples.length, classified: 0, realShare: null, personaShare: null, divergence: null };
  return {
    samples: samples.length,
    classified,
    realShare: real / classified,
    personaShare: persona / classified,
    divergence: jensenShannon(seen, categoryCounts(realTexts, categories)),
  };
}

/** Summary of a list of snapshots for the trend chart. */
export function trend(snapshots, baselineTopics, injectedLabels, corrections) {
  return snapshots
    .filter((s) => s.ok)
    .map((s) => {
      const labeled = labelTopics(s.topics, baselineTopics, injectedLabels, corrections);
      return { at: s.at, m1: realInterestShare(labeled), m2: profileDrift(baselineTopics, s.topics), count: s.topics.length };
    });
}

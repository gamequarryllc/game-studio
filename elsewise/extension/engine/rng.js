// Seeded random numbers, so personas and plans are reproducible in tests.
// SPDX-License-Identifier: GPL-3.0-or-later

/** mulberry32: small, fast, good enough for behaviour sampling (not crypto). */
export function makeRng(seed) {
  let a = (typeof seed === 'string' ? hashString(seed) : seed >>> 0) || 0x9e3779b9;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** float in [min, max) */
    range: (min, max) => min + (max - min) * next(),
    /** integer in [min, max] */
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)],
    /** pick from [[value, weight], ...] or objects with .weight */
    weighted: (items, weightOf) => weightedPick(next, items, weightOf),
    normal: (mean = 0, sd = 1) => {
      const u = Math.max(next(), 1e-12);
      const v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    shuffle: (list) => {
      const out = list.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

export function weightedPick(next, items, weightOf) {
  const w = weightOf || ((it) => (Array.isArray(it) ? it[1] : it.weight ?? 1));
  const total = items.reduce((s, it) => s + Math.max(0, w(it)), 0);
  if (!(total > 0)) return undefined;
  let r = next() * total;
  for (const it of items) {
    r -= Math.max(0, w(it));
    if (r < 0) return Array.isArray(it) ? it[0] : it;
  }
  const last = items[items.length - 1];
  return Array.isArray(last) ? last[0] : last;
}

export function hashString(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function randomSeed() {
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  }
  return Math.floor(Math.random() * 2 ** 32);
}

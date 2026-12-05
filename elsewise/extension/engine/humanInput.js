// Models of human pointer movement, typing and wheel scrolling, used by the
// "real input" mode (runtime/trustedInput.js). Pure functions: given
// an rng they return timed event plans, so they are testable without a
// browser. Parameter sources are listed in docs/behavior-model.md.
// SPDX-License-Identifier: GPL-3.0-or-later

export const INPUT_MODEL = {
  // Fitts' law MT = a + b * log2(D / W + 1); mouse values from MacKenzie (1992).
  fitts: { a: 230, b: 166 },
  // Primary movement ends short or long by a few percent, then a corrective
  // sub-movement follows (Meyer et al. 1988, optimized sub-movement model).
  endpointError: 0.07,
  correctionChance: 0.7,
  // Paths bow slightly to one side instead of running straight.
  curvature: 0.12,
  sampleMs: 16, // ~60 Hz, a typical mouse report rate as seen by a page
  // Inter-key intervals: Dhakal et al. (2018), mean IKI 239 ms (SD 112) at
  // ~52 WPM, floor ~60 ms. Log-normal; the mean comes from each persona's WPM.
  ikiSigma: 0.45,
  spaceFactor: 1.25, // a little slower across word boundaries
  holdMedianMs: 95, // key hold (down to up), log-normal, keystroke-dynamics studies
  holdSigma: 0.25,
  noticeMs: [250, 700],
  clickHoldMs: [55, 130],
  wheelNotchPx: 100,
  wheelGapMs: [35, 110], // gaps between notches within one flick
};

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];

function logNormal(rng, median, sigma) {
  return median * Math.exp(sigma * rng.normal(0, 1));
}

export function fittsMs(rng, distance, width) {
  const { a, b } = INPUT_MODEL.fitts;
  const id = Math.log2(distance / Math.max(4, width) + 1);
  return Math.max(120, (a + b * id) * (0.85 + 0.3 * rng.next()));
}

// Minimum-jerk position profile (Flash & Hogan 1985).
const minJerk = (t) => t * t * t * (10 - 15 * t + 6 * t * t);

function segment(rng, from, to, ms, t0) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  // Control point off to one side for a gentle bow.
  const bow = rng.normal(0, INPUT_MODEL.curvature) * dist;
  const cx = from.x + dx / 2 - (dy / dist) * bow;
  const cy = from.y + dy / 2 + (dx / dist) * bow;
  const n = Math.max(2, Math.round(ms / INPUT_MODEL.sampleMs));
  const out = [];
  for (let i = 1; i <= n; i++) {
    const s = minJerk(i / n);
    const x = (1 - s) * (1 - s) * from.x + 2 * (1 - s) * s * cx + s * s * to.x;
    const y = (1 - s) * (1 - s) * from.y + 2 * (1 - s) * s * cy + s * s * to.y;
    const jitter = i < n ? 0.6 : 0; // physiological tremor, sub-pixel to a pixel
    out.push({ x: Math.round(x + rng.normal(0, jitter)), y: Math.round(y + rng.normal(0, jitter)), t: Math.round(t0 + (i * ms) / n + rng.normal(0, 2)) });
  }
  return out;
}

/**
 * Pointer path from `from` to a target box. Returns timed points
 * [{x, y, t}] ending inside the box, t in ms from the start.
 */
export function mousePath(rng, from, box) {
  const target = {
    x: box.x + box.w * Math.min(0.85, Math.max(0.15, 0.5 + rng.normal(0, 0.15))),
    y: box.y + box.h * Math.min(0.8, Math.max(0.2, 0.5 + rng.normal(0, 0.12))),
  };
  const dist = Math.hypot(target.x - from.x, target.y - from.y);
  const total = fittsMs(rng, dist, Math.min(box.w, box.h));
  if (dist < 30 || !rng.chance(INPUT_MODEL.correctionChance)) return segment(rng, from, target, total, 0);
  const err = 1 + rng.normal(0, INPUT_MODEL.endpointError);
  const primary = { x: from.x + (target.x - from.x) * err, y: from.y + (target.y - from.y) * err };
  const p1 = segment(rng, from, primary, total * 0.75, 0);
  const pause = 30 + rng.next() * 90;
  const p2 = segment(rng, primary, target, total * 0.25, total * 0.75 + pause);
  return [...p1, ...p2];
}

function neighbour(rng, ch) {
  const c = ch.toLowerCase();
  for (const row of KEYBOARD_ROWS) {
    const i = row.indexOf(c);
    if (i < 0) continue;
    const opts = [row[i - 1], row[i + 1]].filter(Boolean);
    return opts.length ? rng.pick(opts) : null;
  }
  return null;
}

// Typist profiles from Dhakal et al. (2018), "Observations on Typing from
// 136 Million Keystrokes" (CHI): 168,960 typists, mean 51.56 WPM (SD 20.20).
// The slowest 10% (< ~26 WPM) correct 9.05% of keypresses, leave 1.78% of
// characters wrong and roll over 7.6% of keys; the fastest 10% (> ~78 WPM)
// correct 3.40%, leave 0.71% and roll over 49.9%. In between we interpolate
// linearly (the paper reports a linear WPM-KSPC relation above ~30 WPM).
export const TYPIST = {
  wpmMean: 51.56,
  wpmSd: 20.2,
  wpmRange: [20, 120],
  slow: { wpm: 26, corrections: 0.0905, uncorrected: 0.0178, rollover: 0.076 },
  fast: { wpm: 78, corrections: 0.034, uncorrected: 0.0071, rollover: 0.499 },
  meanUncorrected: 0.01167,
  // Pace changes from query to query within a session. Log-normal spread is
  // a tuning default (the paper reports between-person data only).
  paceSigma: 0.15,
  // Rushing costs accuracy (speed-accuracy trade-off; Wickelgren 1977, Acta
  // Psychologica 41). Slip rate scales with pace^2: a modelling assumption.
  paceErrorExponent: 2,
};

const lerp = (a, b, t) => a + (b - a) * t;

/** A persona's typing profile from its words per minute. */
export function typistFromWpm(wpm) {
  const { slow, fast } = TYPIST;
  const t = Math.min(1, Math.max(0, (wpm - slow.wpm) / (fast.wpm - slow.wpm)));
  return {
    wpm,
    corrections: lerp(slow.corrections, fast.corrections, t),
    uncorrected: lerp(slow.uncorrected, fast.uncorrected, t),
    rollover: lerp(slow.rollover, fast.rollover, t),
  };
}

export function sampleTypist(rng) {
  const [lo, hi] = TYPIST.wpmRange;
  return typistFromWpm(Math.round(Math.min(hi, Math.max(lo, rng.normal(TYPIST.wpmMean, TYPIST.wpmSd)))));
}

export const DEFAULT_TYPIST = typistFromWpm(52);

/** This query's pace: 1 = the persona's usual speed, >1 = faster. */
export function samplePace(rng) {
  return Math.exp(rng.normal(0, TYPIST.paceSigma));
}

/**
 * Keystrokes for typing `text`, with corrected slips. Returns
 * [{key, delay, hold}]: press this key `delay` ms after the previous key
 * went down (keydown-to-keydown, as Dhakal et al. measure inter-key
 * intervals) and release it `hold` ms later. When hold is longer than the
 * next delay the keys overlap (rollover), as fast typists' do.
 * key 'Backspace' deletes.
 */
export function typingPlan(rng, text, typist = DEFAULT_TYPIST, pace = 1) {
  const m = INPUT_MODEL;
  // Mean IKI from WPM (5 characters per word); log-normal median from mean.
  const meanIki = 12000 / typist.wpm / pace;
  const median = meanIki / Math.exp((m.ikiSigma * m.ikiSigma) / 2);
  const slipRate = Math.min(0.25, typist.corrections * Math.pow(pace, TYPIST.paceErrorExponent));
  const iki = (ch) => Math.max(60, logNormal(rng, median, m.ikiSigma) * (ch === ' ' ? m.spaceFactor : 1));
  const keys = [];
  for (const ch of text) {
    const slip = /[a-z]/i.test(ch) && rng.chance(slipRate) ? neighbour(rng, ch) : null;
    if (slip) {
      keys.push({ key: slip, delay: iki(slip) });
      keys.push({ key: 'Backspace', delay: m.noticeMs[0] + rng.next() * (m.noticeMs[1] - m.noticeMs[0]) });
    }
    keys.push({ key: ch, delay: iki(ch) });
  }
  if (keys.length) keys[0].delay = 150 + rng.next() * 350; // settle after clicking the box
  for (let i = 0; i < keys.length; i++) {
    const next = keys[i + 1]?.delay ?? Infinity;
    let hold = Math.min(250, logNormal(rng, m.holdMedianMs, m.holdSigma));
    const sameKey = keys[i + 1]?.key.toLowerCase() === keys[i].key.toLowerCase(); // one finger can't overlap itself
    if (next !== Infinity) hold = !sameKey && rng.chance(typist.rollover) ? Math.max(hold, next + 10 + rng.next() * 50) : Math.min(hold, Math.max(25, next - 8));
    keys[i].hold = hold;
  }
  return keys.map((k) => ({ ...k, delay: Math.round(k.delay), hold: Math.round(k.hold) }));
}

/** Wheel notches for scrolling about `dy` pixels: [{delta, delay}]. */
export function wheelPlan(rng, dy) {
  const m = INPUT_MODEL;
  const notches = Math.max(1, Math.round(Math.abs(dy) / m.wheelNotchPx));
  const sign = Math.sign(dy) || 1;
  const out = [];
  for (let i = 0; i < notches; i++) {
    // Flicks of 2-5 notches with a short rest between flicks.
    const restart = i > 0 && i % (2 + Math.floor(rng.next() * 4)) === 0;
    const gap = restart ? 180 + rng.next() * 420 : m.wheelGapMs[0] + rng.next() * (m.wheelGapMs[1] - m.wheelGapMs[0]);
    out.push({ delta: sign * m.wheelNotchPx, delay: Math.round(i === 0 ? 0 : gap) });
  }
  return out;
}

export function clickHoldMs(rng) {
  const [lo, hi] = INPUT_MODEL.clickHoldMs;
  return Math.round(lo + rng.next() * (hi - lo));
}

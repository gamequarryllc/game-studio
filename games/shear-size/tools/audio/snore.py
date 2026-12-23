"""The giant's snore: nine breaths in a row, each a little different, that start and end in silence.

World/Breathing.cs takes the sheep's breath, jaw, lids and nostrils from where this file is
playing, so the times here (a breath is 4.8 s: in until 45%, out from 50% to 95%) and the KINDS
are written in both. It has to be heard from a phone, so what matters lies between 100 and 900 Hz:
  in   the soft palate flaps some thirty times a second in the stream of air, each flap ringing
       in the throat and the long nose, and the air hisses between;
  out  a breathy whoosh down the nose, and at the end of it the lips flutter;
  smack  the lips come together wetly three times in the pause; sigh  a long contented out-breath.
"""
import math
import numpy as np
import synth
from synth import RATE, TAU

SECONDS = 4.8
KINDS = "breath breath breath smack breath breath breath sigh breath".split()
SMACKS = (.80, .865, .93)       # of a breath: when the lips part

def noise(n, rng, shape):
    y = synth.shape(rng.standard_normal(n), shape); return y / y.std()

def throat(size):
    """The throat, the mouth behind the palate and the nose, as resonances: a low body, then where a phone can follow."""
    peaks = ((105, 40, .55), (185, 55, 1.0), (410, 90, 1.30), (720, 150, .85), (1250, 300, .16))
    return lambda f: sum(a * np.exp(-((f - c * size) / w) ** 2) for c, w, a in peaks)

def wander(n, hz, rng):
    k = int(n / RATE * hz) + 6; p = rng.uniform(-1, 1, k); x = np.arange(n) / RATE * hz + 1; i = x.astype(int); f = x - i; f = f * f * (3 - 2 * f)
    return p[i] * (1 - f) + p[i + 1] * f

def flaps(n, rate, rng):
    """Phase of an uneven flutter, 0 to 1 within each flap, and how hard each flap is."""
    ph = np.cumsum(rate) / RATE; k = ph.astype(int); hard = rng.uniform(.65, 1.0, k[-1] + 2)
    return ph - k, hard[k]

def breath(kind, rng):
    n = int(round(SECONDS * RATE)); c = np.arange(n) / n; out = np.zeros(n); size = rng.uniform(.94, 1.06)
    # In: it starts as air, catches, rattles, and lets go.
    u = np.clip(c / .45, 0, 1); flow = np.sin(np.pi * u) ** .8 * (c < .45)
    rate = rng.uniform(25, 29) + rng.uniform(5, 9) * np.sin(np.pi * u) + 1.6 * wander(n, 6, rng)
    ph, hard = flaps(n, rate, rng); grip = np.clip((u - rng.uniform(.10, .2)) / .15, 0, 1) * np.clip((rng.uniform(.90, .97) - u) / .1, 0, 1)
    snap = np.exp(-ph * 7) * np.clip(ph / .04, 0, 1) * hard
    buzz = synth.shape((snap - .13) * rng.uniform(.9, 1.1, n), throat(size)); buzz /= np.abs(buzz).max()
    rasp = noise(n, rng, throat(size * 1.1)) * (.25 + .75 * snap)
    air = noise(n, rng, synth.band(350, 1100, 1))
    out += flow * (grip * (.95 * buzz + .26 * rasp) + (.10 - .04 * grip) * air) * rng.uniform(.88, 1.0)
    # Out: down the nose, softer; then the lips.
    end = .78 if kind == "smack" else .95; v = np.clip((c - .5) / (end - .5), 0, 1); on = (c > .5) & (c < end); deep = 1.5 if kind == "sigh" else 1
    puff = np.sin(np.pi * v ** .75) ** 1.1 * on
    whoosh = noise(n, rng, lambda f: np.exp(-((f - 430 * size) / 170) ** 2) + .5 * np.exp(-((f - 850 * size) / 230) ** 2) + .12 * np.exp(-((f - 1700) / 600) ** 2))
    out += .15 * deep * puff * whoosh * (1 + .15 * wander(n, 5, rng))
    if kind != "smack":
        from_ = .45 if kind == "sigh" else rng.uniform(.55, .68); lips, hard = flaps(n, (11 if kind == "sigh" else 13) - 3 * v + .8 * wander(n, 4, rng), rng)
        flap = np.clip((v - from_) / .1, 0, 1) * np.clip((1 - v) / .12, 0, 1) * on * hard * np.exp(-lips * 4.5) * np.clip(lips / .06, 0, 1)
        out += (.34 if kind == "sigh" else .20) * flap * noise(n, rng, lambda f: np.exp(-((f - 210) / 90) ** 2) + .7 * np.exp(-((f - 520) / 190) ** 2))
    if kind == "sigh":
        f = 118 - 38 * v + 1.5 * wander(n, 3, rng); p = TAU * np.cumsum(f) / RATE; hum = synth.shape(sum(np.sin(j * p) / j for j in range(1, 9)), throat(1.1))
        out += .30 * hum / np.abs(hum).max() * np.sin(np.pi * np.clip(v / .75, 0, 1)) ** 1.3 * on
    if kind == "smack":
        for k, at in enumerate(SMACKS):
            a = int(at * n); m = int(.10 * RATE); t = np.arange(m) / RATE; r = np.random.default_rng(rng.integers(1 << 30))
            pop = np.sin(TAU * np.cumsum(260 + 900 * np.clip(t / .03, 0, 1)) / RATE) * np.exp(-t / .016) * np.clip(t / .002, 0, 1)
            wet = noise(m, r, synth.band(700, 2300, 1)) * (np.exp(-t / .012) + .35 * np.exp(-((t - .045) / .012) ** 2)) * np.clip(t / .002, 0, 1)
            out[a:a + m] += (.34 - .06 * k) * pop + (.075 - .012 * k) * wet
    edge = int(.03 * RATE); out[:edge] *= np.linspace(0, 1, edge); out[-edge:] *= np.linspace(1, 0, edge)
    return out

def snore():
    y = np.concatenate([breath(k, np.random.default_rng(700 + i)) for i, k in enumerate(KINDS)])
    y = synth.shape(y, lambda f: synth.highpass(70)(f) * synth.lowpass(3500, 2)(f))
    y = np.tanh(y * 1.3 / np.abs(y).max() * 1.6) / 1.6
    edge = int(.02 * RATE); y[:edge] *= np.linspace(0, 1, edge); y[-edge:] *= np.linspace(1, 0, edge)
    return (y / np.abs(y).max() * .7)[:, None]

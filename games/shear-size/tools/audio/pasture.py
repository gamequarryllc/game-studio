"""The pasture between the tunes: puffs of breeze in grass and leaves, and far-off birds.

Each breeze is one puff that comes out of silence and goes back to it, so nothing loops and
nothing hums: Music.cs leaves gaps of its own between them. Heard far away, all of it.
"""
import math
import numpy as np
import synth
from synth import RATE, TAU

def ease(t, up, down):
    """Rises over `up`, falls over `down` (shares of the whole), zero with zero slope at both ends."""
    a = np.clip(t / up, 0, 1); b = np.clip((1 - t) / down, 0, 1)
    s = lambda x: x * x * x * (x * (6 * x - 15) + 10)
    return s(a) * s(b)

def slow(n, hz, rng):
    """Random swell between 0 and 1 that changes about hz times a second."""
    k = int(n / RATE * hz) + 6; p = rng.uniform(0, 1, k); x = np.arange(n) / RATE * hz + 1; i = x.astype(int); f = x - i; f = f * f * (3 - 2 * f)
    return p[i] * (1 - f) + p[i + 1] * f

def rustle(seconds, rng, leaves=110):
    """Grass: a thin airy band that wavers. Leaves: hundreds of tiny separate brushes, thicker
    where the puff is stronger. No energy to speak of under 400 Hz, where it would rumble, or over 4 kHz, where it would hiss."""
    n = int(seconds * RATE); t = np.arange(n) / n; out = np.zeros((n, 2))
    env = ease(t, rng.uniform(.35, .5), rng.uniform(.4, .55)) * (.45 + .55 * slow(n, .7, rng))
    for ear in (0, 1):
        r = np.random.default_rng(rng.integers(1 << 30))
        grass = synth.shape(r.standard_normal(n), synth.band(500, 1300, 1)); grass /= grass.std()
        high = synth.shape(r.standard_normal(n), synth.band(1300, 2400, 1)); high /= high.std()
        out[:, ear] = env * (.5 * grass * (.5 + .5 * slow(n, 2.3, r)) + .3 * env * high * (.2 + .8 * slow(n, 4.5, r)))
    grain = [synth.shape(rng.standard_normal(2048), synth.band(f * .7, f * 1.5, 2)) for f in rng.uniform(800, 2300, 24)]
    for _ in range(int(leaves * seconds)):
        a = int(rng.uniform(0, .97) * n); l = int(rng.uniform(.018, .06) * RATE)
        if rng.random() > env[a]: continue
        g = grain[rng.integers(24)]; g = g[:l] / (g.std() + 1e-9) * np.hanning(len(g[:l])) * env[a] * rng.uniform(.1, .5); p = rng.uniform(.25, .75); e = min(n, a + l)
        out[a:e, 0] += g[:e - a] * math.sqrt(1 - p); out[a:e, 1] += g[:e - a] * math.sqrt(p)
    for c in (0, 1): out[:, c] = synth.shape(out[:, c], lambda f: synth.lowpass(2400, 2)(f) * synth.highpass(420)(f))
    edge = int(.02 * RATE); out[:edge] *= np.linspace(0, 1, edge)[:, None]; out[-edge:] *= np.linspace(1, 0, edge)[:, None]
    return out

def sing(notes, seconds, rng, air=.01):
    """A flutey voice: notes are (start, length, from Hz, to Hz, loudness, warble Hz deep)."""
    n = int(seconds * RATE); y = np.zeros(n)
    for s, l, f0, f1, v, wob in notes:
        k = np.arange(int(l * RATE)) / RATE; u = k / l
        f = f0 + (f1 - f0) * (u * u * (3 - 2 * u)) + wob * np.sin(TAU * 26 * k)
        e = np.sin(np.pi * np.clip(u, 0, 1)) ** .7 * v; ph = TAU * np.cumsum(f) / RATE
        z = (np.sin(ph) + .05 * np.sin(2 * ph)) * e + air * e * synth.shape(rng.standard_normal(len(k)), synth.band(1000, 3000))
        a = int(s * RATE); y[a:a + len(z)] += z[: max(0, n - a)]
    return y

def blackbird(rng, tune):
    """A slow fluted phrase, then the quiet scratchy end that blackbirds give it."""
    at = .05; notes = []
    for f0, f1, l in tune:
        l *= rng.uniform(.92, 1.08); notes.append((at, l, f0, f1, rng.uniform(.75, 1), 0)); at += l + rng.uniform(.03, .09)
    at += .05
    for _ in range(rng.integers(3, 6)):
        l = rng.uniform(.04, .08); f = rng.uniform(2700, 3600); notes.append((at, l, f, f * rng.uniform(.85, 1.15), .13, 90)); at += l + .02
    return sing(notes, at + .1, rng)

def pigeon(rng):
    """A wood pigeon two fields away: five soft notes, twice, and one more."""
    notes = []; at = .05
    for _ in range(2):
        for l, gap, v, f in ((.30, .10, .7, 455), (.62, .10, 1, 480), (.52, .24, .85, 470), (.26, .10, .6, 460), (.30, .55, .6, 450)):
            notes.append((at, l, f * .985, f, v, 3)); at += l + gap
    notes.append((at, .34, 445, 450, .55, 3))
    y = sing(notes, at + .6, rng, air=.02)
    return synth.shape(y, synth.lowpass(900, 2))

def lamb(rng, f0=560, l=.62):
    """One small bleat: a buzzy voice with a fast quaver, through two mouth resonances."""
    n = int((l + .2) * RATE); t = np.arange(n) / RATE; u = np.clip(t / l, 0, 1)
    f = f0 * (1 + .06 * np.sin(np.pi * u) - .10 * u) * (1 + .022 * np.sin(TAU * 8.5 * t)); ph = TAU * np.cumsum(f) / RATE
    y = sum(np.sin(j * ph) / j for j in range(1, 9)) * np.sin(np.pi * u) ** .6 * (1 + .28 * np.sin(TAU * 8.5 * t + 1)) * (t < l)
    mouth = lambda f: np.exp(-((f - 800) / 260) ** 2) + .55 * np.exp(-((f - 1500) / 330) ** 2) + .05
    return synth.shape(y, mouth)

def far(y, rng, dark, wet=.75):
    """Moves a dry sound across the valley: less treble, more air than voice."""
    y = np.concatenate([y, np.zeros(int(1.8 * RATE))]); out = np.zeros((len(y), 2))
    for c in (0, 1): out[:, c] = (1 - wet) * y + wet * 1.6 * synth.convolve(y, synth.room(1.9, np.random.default_rng(rng.integers(1 << 30)), dark, .03))[: len(y)]
    out = np.stack([synth.shape(out[:, c], lambda f: synth.lowpass(dark, 1)(f) * synth.highpass(250)(f)) for c in (0, 1)], axis=1)
    r = int(.8 * RATE); out[-r:] *= (1 - synth.smoothstep(r))[:, None]; out[:64] *= np.linspace(0, 1, 64)[:, None]
    return out

def level(x, lufs): return x * 10 ** ((lufs - synth.loudness(x, gated=False)) / 20)

def sounds():
    out = {}
    for i, seconds in enumerate((9, 13, 11, 16)):
        out[f"breeze_{i + 1}"] = level(rustle(seconds, np.random.default_rng(300 + i)), -24)
    calls = [((1950, 2050, .20), (2350, 2300, .26), (1750, 1820, .16), (2080, 1700, .34)),
             ((1650, 1700, .24), (2100, 2150, .18), (2100, 1880, .22), (2500, 2350, .30), (1900, 1850, .20)),
             ((2300, 2200, .28), (1800, 1850, .18), (1980, 2400, .36))]
    for i, c in enumerate(calls):
        r = np.random.default_rng(400 + i); out[f"far_blackbird_{i + 1}"] = level(far(blackbird(r, c), r, 2600), -24)
    r = np.random.default_rng(410); out["far_pigeon"] = level(far(pigeon(r), r, 1200, .6), -24)
    r = np.random.default_rng(420); y = lamb(r); z = lamb(r, 520, .8); gap = np.zeros(int(.9 * RATE))
    out["far_lamb"] = level(far(np.concatenate([y, gap, z]), r, 1500), -24)
    return out

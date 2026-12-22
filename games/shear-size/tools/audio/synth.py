"""The instruments, the room and the loudness meter, in numpy only (Blender's Python has it).

Every note function returns a mono float array at RATE. Plucked strings are Karplus-Strong
loops, wind instruments are a few harmonics with breath, metal bars are decaying partials.
"""
import math
import numpy as np

RATE = 32000                    # nothing we want is above 12 kHz
TAU = 2 * np.pi

def hz(midi): return 440.0 * 2 ** ((midi - 69) / 12)

def shape(x, gain):
    """Filter without phase shift: gain is a function of frequency in Hz."""
    n = len(x); m = 1 << int(math.ceil(math.log2(n + RATE // 4)))
    return np.fft.irfft(np.fft.rfft(x, m) * gain(np.fft.rfftfreq(m, 1 / RATE)), m)[:n]

def lowpass(fc, order=2): return lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order))
def highpass(fc, order=2): return lambda f: 1 - 1 / np.sqrt(1 + (f / fc) ** (2 * order))
def band(lo, hi, order=2): return lambda f: highpass(lo, order)(f) * lowpass(hi, order)(f)

def convolve(x, ir):
    n = len(x) + len(ir) - 1; m = 1 << int(math.ceil(math.log2(n)))
    return np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)[:n]

def smoothstep(n): t = np.linspace(0, 1, max(2, n)); return t * t * (3 - 2 * t)

# --- plucked strings ------------------------------------------------------------------------

def string(f0, seconds, rng, bright, t60, pick, soft_ms, noise=0.05):
    """One Karplus-Strong string. bright 0..1 is how slowly the upper partials die, pick is
    where along the string the finger is (its comb thins every 1/pick-th partial), soft_ms
    the width of the fingertip."""
    period = RATE / f0
    damp = 0.25 * (1 - bright)                          # three-tap loss filter: damp, 1-2damp, damp
    M = int(math.floor(period - 2)); d = period - 1 - M  # it delays by 1, the fraction by d in 1..2
    k = np.arange(4)
    frac = np.array([np.prod([(d - j) / (i - j) for j in k if j != i]) for i in k])
    g = 10 ** (-3 / (f0 * t60))
    h = np.convolve(frac, [damp, 1 - 2 * damp, damp]) * g
    n = int(seconds * RATE); pad = M + 8
    # The finger lets go: a step held for the time the wave needs to the near end and back.
    P = int(round(period)); x = np.zeros(P + 64)
    x[: max(2, int(round(pick * P)))] = 1.0
    x[:P] += noise * rng.standard_normal(P)
    w = max(3, int(soft_ms * 0.001 * RATE)) | 1
    win = np.hanning(w + 2)[1:-1]; x = np.convolve(x, win / win.sum())
    x[:P] -= x.sum() / P                                 # no steady push, or the loop would drift
    y = np.zeros(pad + n + M); m = min(len(x), n); y[pad:pad + m] = x[:m]
    s = pad
    while s < pad + n:
        e = min(s + M, pad + n)
        y[s:e] += np.convolve(y[s - M - 5:e - M], h, "valid")
        s = e
    return y[pad:pad + n]

def pluck(midi, vel, seconds, rng, bright, t60, pick, soft_ms, cents=1.2):
    """Two planes of one string, a hair apart in pitch and in how long they ring."""
    f = hz(midi); pick = pick * rng.uniform(0.9, 1.1)
    soft = soft_ms * (1.35 - 0.5 * vel)
    a = string(f, seconds, rng, bright, t60, pick, soft)
    b = string(f * 2 ** (cents / 1200), seconds, rng, bright, t60 * 0.45, pick * 0.9, soft)
    y = 0.6 * a + 0.4 * b
    return y / (np.sqrt(np.mean(y[: RATE // 8] ** 2)) + 1e-9) * 0.12

def body(modes, direct=1.0):
    """The box: a short set of ringing modes (Hz, seconds to die by 60 dB, amount)."""
    t = np.arange(int(0.25 * RATE)) / RATE
    # Scaled so that `amount` is how far a mode stands out over the plain string at its own pitch.
    ir = sum(a * np.sin(TAU * f * t) * np.exp(-6.9 * t / d) * 2 * 6.9 / (d * RATE) for f, d, a in modes)
    ir[0] += direct
    return ir

UKE_BODY = body([(265, .12, .9), (410, .09, .8), (560, .07, .7), (815, .05, .6), (1240, .035, .5), (1900, .02, .4)])
NYLON_BODY = body([(102, .2, .8), (205, .14, 1), (330, .1, .6), (455, .08, .6), (710, .05, .5), (1300, .03, .4)])
BASS_BODY = body([(62, .2, .6), (108, .16, 1), (196, .1, 1), (340, .07, .8), (620, .04, .5)])

def uke(midi, vel, seconds, rng):
    return pluck(midi, vel, seconds, rng, 0.72 + 0.16 * vel, 1.5 * 2 ** ((67 - midi) / 24), 0.19, 0.34)

def nylon(midi, vel, seconds, rng):
    return pluck(midi, vel, seconds, rng, 0.78 + 0.16 * vel, 3.0 * 2 ** ((62 - midi) / 20), 0.15, 0.38)

def bass(midi, vel, seconds, rng):
    y = pluck(midi, vel, seconds, rng, 0.35 + 0.2 * vel, 2.2, 0.24, 1.6, cents=2)
    n = min(len(y), int(.05 * RATE)); thump = shape(rng.standard_normal(n), band(70, 260)) * np.hanning(2 * n)[n:]
    y[:n] += 0.05 * thump / (np.abs(thump).max() + 1e-9)
    return y

# --- bars and tines --------------------------------------------------------------------------

def partials(f, seconds, parts, attack):
    t = np.arange(int(seconds * RATE)) / RATE
    y = sum(a * np.sin(TAU * f * r * t) * np.exp(-6.9 * t / d) for r, a, d in parts if f * r < 11000)
    return y * np.minimum(1, t / attack) ** 0.7

def glock(midi, vel, seconds, rng):
    f = hz(midi) * 2 ** (rng.normal(0, 1.5) / 1200); long = 1.9 * (880 / f) ** 0.5
    y = partials(f, seconds, [(1, 1, long), (2.756, .10 * vel, long * .3), (5.404, .025 * vel, long * .1)], .003)
    return 0.2 * y

def kalimba(midi, vel, seconds, rng):
    f = hz(midi) * 2 ** (rng.normal(0, 2) / 1200); long = 1.3 * (520 / f) ** 0.4
    y = partials(f, seconds, [(1, 1, long), (2.0, .10, long * .5), (5.9, .09 * vel, .12), (.5, .05, .1)], .002)
    n = int(.02 * RATE); y[:n] += .10 * vel * shape(rng.standard_normal(n), band(500, 1800)) * np.hanning(2 * n)[n:]
    return 0.22 * y

# --- whistle and recorder: a whole phrase at a time, so that notes can be slurred --------------

WINDS = {
    #            harmonics 1..5                 breath  attack  vibrato cents
    "whistle":  ([1, .10, .055, .012, .004],     .020,   .045,   11),
    "recorder": ([1, .045, .13, .015, .025],     .014,   .055,   7),
}

def wind(kind, notes, rng):
    """notes: (start s, length s, midi, vel, grace midi or None) in order, no overlaps.
    Returns a track from time 0. A gap shorter than 60 ms is a slur, tongued very lightly."""
    harm, breath, attack, depth = WINDS[kind]
    end = max(s + l for s, l, *_ in notes) + .5
    n = int(end * RATE); amp = np.zeros(n); pitch = np.zeros(n); chiff = np.zeros(n); vib = np.zeros(n)
    t = np.arange(n) / RATE; last = None
    for i, (s, l, m, v, grace) in enumerate(notes):
        a = int(s * RATE); nxt = notes[i + 1][0] if i + 1 < len(notes) else 1e9
        slurred_out = nxt - (s + l) < .06; slurred_in = last is not None and s - last[1] < .06
        b = int((nxt if slurred_out else s + l) * RATE); b = min(b, n)
        k = np.arange(b - a) / RATE; long = len(k) / RATE
        p = np.full(b - a, float(m)) + rng.normal(0, .02)
        g = int(.035 * RATE)
        if slurred_in: p[:g] = last[0] + (p[0] - last[0]) * smoothstep(g)[:len(p[:g])]
        else: p -= .35 * np.exp(-k / .03)                       # the breath rises into the note
        if grace is not None:
            q = int(.055 * RATE); p[:q] = grace; p[q:q + 160] = grace + (m - grace) * smoothstep(160)
        pitch[a:b] = p
        # Loudness: up quickly, a slow swell on long notes, a soft fall at the end.
        e = 1 - np.exp(-k / (attack * .45))
        if slurred_in: e = 1 - .38 * np.exp(-((k - .012) / .016) ** 2)
        e = e * (1 + .10 * np.sin(np.pi * np.clip(k / max(long, .5), 0, 1))) * (1 - .12 * np.clip(k / 2.5, 0, 1))
        if not slurred_out: r = min(len(k), int(.085 * RATE)); e[-r:] *= 1 - smoothstep(r)
        amp[a:b] = v * e
        # Vibrato comes in late and only on notes long enough to hold.
        vib[a:b] = depth * np.clip((k - .28) / .35, 0, 1) * min(1, long / .7)
        c = np.exp(-((k - .014) / .012) ** 2) * v * (.35 if slurred_in else 1); chiff[a:b] = np.maximum(chiff[a:b], c)
        last = (m, b / RATE)
    hold = np.maximum.accumulate(np.where(pitch > 0, np.arange(n), 0)); pitch = pitch[hold]   # keep the pitch through rests
    first = notes[0][2]; pitch[pitch == 0] = first
    rate = 5.1 + .25 * np.sin(TAU * .13 * t + rng.uniform(0, 6)); wob = np.sin(TAU * np.cumsum(rate) / RATE)
    drift = shape(rng.standard_normal(n), lowpass(1.5, 2)); drift *= 3 / (drift.std() + 1e-9)
    f = 440 * 2 ** ((pitch - 69 + (vib * wob + drift) / 100) / 12); ph = TAU * np.cumsum(f) / RATE
    amp *= 1 + .07 * wob * vib / depth
    # Blown harder, the upper harmonics come up faster than the first.
    y = sum(h * np.sin(j * ph + j) * amp * np.clip(amp, 0, 1.3) ** (.35 * (j - 1)) for j, h in enumerate(harm, 1))
    air = shape(rng.standard_normal(n), band(900, 4200, 1)); air /= air.std()
    ring = np.sin(ph) * shape(rng.standard_normal(n), lowpass(120)); ring /= ring.std() + 1e-9   # breath that takes the note's pitch
    y += breath * amp * (.35 * air + .9 * ring) + .045 * chiff * air
    return .2 * y

# --- brushes ------------------------------------------------------------------------------------

def shaker(vel, rng):
    n = int(.11 * RATE); t = np.arange(n) / RATE
    y = shape(rng.standard_normal(n), band(2600, 5600, 2)); y /= y.std()
    return .03 * vel * y * np.exp(-((t - .035) / .022) ** 2)

def brush(vel, rng):
    n = int(.20 * RATE); t = np.arange(n) / RATE
    y = shape(rng.standard_normal(n), band(900, 3400, 2)); y /= y.std()
    return .04 * vel * y * np.minimum(1, t / .010) * np.exp(-t / .045) * np.clip((n / RATE - t) / .03, 0, 1)

# --- room ----------------------------------------------------------------------------------------

def room(seconds, rng, dark=3200, predelay=.014):
    """A soft, small, wooden sort of space: a few early taps, then a smooth tail, for one ear."""
    n = int(seconds * RATE * 1.1); t = np.arange(n) / RATE
    tail = rng.standard_normal(n) * np.exp(-6.9 * t / seconds) * np.minimum(1, t / .02)
    tail = shape(tail, lambda f: lowpass(dark, 1)(f) * highpass(180)(f)); tail /= np.sqrt(np.sum(tail ** 2))
    p = int(predelay * RATE); ir = np.zeros(n + p); ir[p:] = tail
    for _ in range(5): ir[int(rng.uniform(.006, .04) * RATE)] += rng.choice([-1, 1]) * rng.uniform(.06, .16)
    return ir

# --- measuring -----------------------------------------------------------------------------------

def k_weight(f):
    """Magnitude of the ITU-R BS.1770 filter pair (given there for 48 kHz) at any frequency."""
    z = np.exp(-1j * TAU * np.minimum(f, 23999) / 48000)
    s1 = (1.53512485958697 - 2.69169618940638 * z + 1.19839281085285 * z * z) / (1 - 1.69065929318241 * z + .73248077421585 * z * z)
    s2 = (1 - 2 * z + z * z) / (1 - 1.99004745483398 * z + .99007225036621 * z * z)
    return np.abs(s1 * s2)

def loudness(x, window=.4, gated=True):
    """Integrated loudness (LUFS) of (n,) or (n, 2); with gated=False the loudest window instead."""
    x = x if x.ndim == 2 else x[:, None]
    e = sum(shape(x[:, c], k_weight) ** 2 for c in range(x.shape[1]))
    w = int(window * RATE); w = min(w, len(e)); c = np.cumsum(np.concatenate([[0], e]))
    i = np.arange(0, len(e) - w + 1, max(1, w // 4)); p = (c[i + w] - c[i]) / w
    lufs = lambda q: -.691 + 10 * np.log10(q + 1e-15)
    if not gated: return float(lufs(p.max()))
    p = p[lufs(p) > -70]
    if not len(p): return -99.
    p = p[lufs(p) > lufs(p.mean()) - 10]
    return float(lufs(p.mean()))

"""Plays the scores in scores.py and the pasture sounds in pasture.py, and writes them out.

  flatpak run --filesystem=<repo> --filesystem=<out> org.blender.Blender --background \
    --factory-startup --python-exit-code 1 --python tools/audio/render.py -- <out-dir> [name ...]

Writes <name>.ogg (what the game uses: copy to Assets/Resources/Audio), <name>.wav (to listen
to) and parts/<name>.npz (what check.py measures). The same score gives the same music each time.
"""
import math, os, sys
import numpy as np
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import score, scores, synth
from synth import RATE

MUSIC_LUFS = -18.0              # in the file; Music.cs plays it at its own level
KBPS = 72

# How loud each part is against the lead (LU), where it stands (-1 left .. 1 right), how far back.
MIX = {
    "lead":   (0, .06, .20), "second": (-6.5, -.22, .26), "fill": (-7.5, .34, .30),
    "chords": (-6, -.30, .13), "arp": (-5.5, -.18, .20), "bass": (-7, .04, .05), "brush": (-21, .22, .12),
}
LEAD_TRIM = {"glock": -2, "kalimba": -.5, "nylon": .5, "uke": 0, "whistle": 0, "recorder": .3}
BODY = {"uke": synth.UKE_BODY, "nylon": synth.NYLON_BODY, "bass": synth.BASS_BODY}
RING = {"uke": 1.6, "nylon": 3.2, "bass": 1.9, "glock": 2.4, "kalimba": 1.8}

class Clock:
    """Beats to seconds: tempo, swing, a little drift, and the slowing down at the end."""
    def __init__(self, tune, total, slow_from):
        self.swing = tune["swing"]; self.beat = 60 / tune["bpm"]
        b = np.linspace(0, total + 32, 4000); x = np.clip((b - slow_from) / max(1e-6, total - tune["beats"] * 1.0 - slow_from), 0, 1)
        rate = 1 + .008 * np.sin(b * .11 + tune["seed"]) + .34 * x ** 1.6
        self.b = b; self.s = np.concatenate([[0], np.cumsum((rate[1:] + rate[:-1]) / 2 * np.diff(b))]) * self.beat
    def __call__(self, beat):
        whole = math.floor(beat + 1e-6); f = beat - whole; w = self.swing
        f = f * 2 * w if f < .5 else w + (f - .5) * 2 * (1 - w)
        return float(np.interp(whole + f, self.b, self.s))

def arrange(tune):
    """The whole tune as events: (role, instrument, beat, length, midi, velocity, grace midi or None, strum order)."""
    beats = tune["beats"]; key = tune["key"]; ev = []; at = 0; spans = []
    rng = np.random.default_rng(tune["seed"])
    for sec in tune["sections"]:
        cs = score.chords(sec["chords"], beats); bars = len(sec["chords"].split("|")); L = sec["level"]
        ring_from = (bars - 2) * beats if sec.get("ending") else 1e9     # the last chord is left to ring
        swell = lambda b: L * (.93 + .11 * math.sin(math.pi * ((b / beats) % 4) / 4))
        accent = lambda b: 1.06 if b % beats < .01 else 1.0 if b % 1 < .01 else .90
        put = lambda role, inst, b, l, m, v, grace=None, order=0: ev.append((role, inst, at + b, l, m, v, grace, order))
        lead = []
        for role in ("lead", "second", "fill"):
            if role not in sec: continue
            inst, text = sec[role]
            notes = score.harmony(lead, cs, key) if text == "harmony" else score.line(text, beats)
            if role == "lead": lead = notes
            for s, l, m, g in notes:
                put(role, inst, s, l, m, swell(s) * accent(s) * .86, score.grace_above(m, key, score.chord_at(cs, s)) if g else None)
        voiced = score.voicings(cs); full = bool(sec.get("brush"))
        for i, (s, l, c, v) in enumerate(voiced):
            nxt = voiced[(i + 1) % len(voiced)][2]; root = score.low(c.bass)
            fifth = score.low(c.root + 7, root + (7 if root < 44 else -5)); third = score.low(c.tones[1], root + 4)
            into = score.low(nxt.bass, root); step = score.approach(into, root, c, key, fifth)
            vel = swell(s)
            def strum(b, l, v0, down=True, strings=v):
                order = strings if down else strings[::-1][:3]
                for j, m in enumerate(order): put("chords", "uke", s + b, l, m, vel * v0 * (1 - .05 * j), None, j)
            if s >= ring_from:                                                            # the end: one broad chord
                if s == ring_from:
                    put("bass", "bass", s, beats * 2, root, vel * .8); strum(0, beats * 2, .75)
                continue
            style = sec["style"]; odd = int(round(s / beats)) % 2; phrase_end = int(round(s / beats)) % 8 == 7
            if style in ("walk", "stride"):
                n = int(l)
                line = ([root, third, fifth, step] if full and not phrase_end else [root, None, fifth, step if odd else None]) if n == 4 else [root, step if odd else fifth]
                if style == "stride" and n == 4: line = [root, None, fifth, None] if not odd else [root, None, fifth, step]
                for j, m in enumerate(line):
                    if m is not None: put("bass", "bass", s + j, .92 if full else 1.5, m, vel * (.8 if j == 0 else .66))
                for b in range(n):
                    if b % 2 == 1:
                        strum(b, .42 if style == "stride" else .7, .72)
                        if style == "stride" or (odd and b == n - 1) or full: strum(b + .5, .3, .40, False)
                    elif full and b == 2 and style == "walk": strum(b + .5, .3, .34, False)
                if style == "walk" and not full: strum(0, 1.5, .45)
            elif style == "jig":
                n = int(l); put("bass", "bass", s, 2.4, root, vel * .8)
                if n == 6: put("bass", "bass", s + 3, 2, fifth, vel * .62)
                if full and n == 6 and odd: put("bass", "bass", s + 5, 1, step, vel * .55)
                for b in range(0, n, 3):
                    strum(b + 2, .8, .60, False)
                    if full: strum(b + 1, .7, .36)
                    elif b == 0: strum(b, 1.4, .42)
            elif style == "waltz":
                n = int(l); put("bass", "bass", s, 2.2 if n == 3 else .9, root if not odd or n < 3 or c.bass != c.root else fifth, vel * .8)
                if n == 3:
                    strum(1, .8, .62); strum(2, .6, .48, odd == 0)
                    if full and odd: put("bass", "bass", s + 2, .9, step, vel * .55)
            elif style == "arp":
                n = int(l * 2); put("bass", "bass", s, 2.6, root, vel * .75)
                if l == 4 and odd: put("bass", "bass", s + 2.5, 1.4, fifth, vel * .5)
                up = [root + 12 if root + 12 < v[0] else v[0]] + [v[0], v[1], v[2], v[-1], v[2], v[1], v[2]]
                for j in range(n):
                    put("arp", "nylon", s + j / 2, max(.8, min(2.2, l - j / 2)), up[j], vel * (.62 if j == 0 else .5 if j % 2 == 0 else .42))
        if full:
            for b in range(int(min(bars * beats, ring_from))):
                if sec["style"] == "jig":
                    put("brush", "shaker", b, 1, 0, .9 if b % 3 == 0 else .38 if b % 3 == 1 else .6)
                elif sec["style"] == "waltz":
                    if b % 3: put("brush", "brush", b, 1, 0, .7 if b % 3 == 1 else .5)
                else:
                    put("brush", "brush" if b % 2 else "shaker", b, 1, 0, .8 if b % 2 else .5); put("brush", "shaker", b + .5, .5, 0, .55)
        spans.append((at, at + bars * beats, sec)); at += bars * beats
    return ev, at, spans, rng

def even(y, inst):
    """Every note of a plucked instrument equally loud once the box has coloured it: no wolf notes."""
    if inst not in BODY: return y
    return y * 10 ** ((-20 - synth.loudness(synth.convolve(y[:RATE // 2], BODY[inst]), gated=False)) / 20)

def play(tune, log=print):
    ev, total, spans, rng = arrange(tune)
    clock = Clock(tune, total, total - 3.5 * tune["beats"]); start = .06
    n = int((clock(total) + 3.5) * RATE); buses = {}; placed = []
    winds = {}; cache = {}
    for role, inst, b, l, m, v, grace, order in ev:
        lean = .006 if role in ("chords", "arp") else -.004 if role == "bass" else 0    # the bass leads by a hair, the ukulele sits back
        t = start + clock(b) + lean + float(np.clip(rng.normal(0, .0055), -.013, .013)) + order * rng.uniform(.010, .017)
        t = max(.01, t); long = clock(b + l) - clock(b); v = float(np.clip(v * rng.normal(1, .06), .12, 1.15))
        placed.append((role, inst, b, l, m, v, t, long))
        if inst in synth.WINDS: winds.setdefault((role, inst), []).append((t, long, m, v, grace)); continue
        bus = buses.setdefault((role, inst), np.zeros(n)); a = int(t * RATE)
        if role == "brush": y = getattr(synth, inst)(v, rng)
        else:
            ring = RING[inst]; keep = (long * .9 if inst in ("uke", "bass") and role != "lead" or role == "arp" else long * 1.6 if inst in ("uke", "nylon") else ring)
            key = (inst, m, round(v * 6), int(rng.integers(3)))
            if key not in cache: cache[key] = even(getattr(synth, inst)(m, round(v * 6) / 6, ring, rng), inst)
            y = cache[key] * v
            k = int(min(keep, ring - .08) * RATE); r = int(.07 * RATE)                       # a finger back on the string
            y = y[:k + r].copy(); y[-r:] *= 1 - synth.smoothstep(r)
        e = min(n, a + len(y)); bus[a:e] += y[:e - a]
        if grace is not None and role != "brush":
            y = getattr(synth, inst)(grace, .5, .2, rng) * .5; g0 = max(0, a - int(.06 * RATE)); f = np.linspace(1, 0, len(y)); bus[g0:g0 + len(y)] += y * f
    for (role, inst), notes in winds.items():
        said = []
        for i, (t, l, m, v, g) in enumerate(notes):
            nxt = notes[i + 1] if i + 1 < len(notes) else None
            gap = .10
            if nxt and nxt[0] - (t + l) < .08:                                               # the line goes on
                leap = abs(nxt[2] - m); tongue = leap == 0 or leap > 5 or rng.random() < tune.get("detached", .22)
                l = nxt[0] - t; gap = min(.085, l * .3) if tongue else 0
            elif l > 1: gap = .16
            said.append((t, l - gap, m, v, g))
        y = synth.wind(inst, said, rng); bus = np.zeros(n); k = min(n, len(y)); bus[:k] = y[:k]; buses[(role, inst)] = bus
    # Mix by measured loudness, so that no part depends on how hot its synthesis happens to be.
    irs = [synth.room(1.35, np.random.default_rng(s)) for s in (101, 102)]
    out = np.zeros((n, 2)); wet = np.zeros(n); dry_parts = {}
    for (role, inst), y in sorted(buses.items()):
        if inst in BODY: y = synth.convolve(y, BODY[inst])[:n]
        lufs, pan, send = MIX[role]
        y = synth.shape(y, synth.highpass(45 if inst == "bass" else 130))
        y *= 10 ** ((lufs + (LEAD_TRIM.get(inst, 0) if role == "lead" else 0) - 20 - synth.loudness(y)) / 20)
        # Keep the narrow stereo of a small band on a bench: both ears get most of everything.
        out[:, 0] += y * math.cos((pan * .6 + 1) * math.pi / 4) * 1.2; out[:, 1] += y * math.sin((pan * .6 + 1) * math.pi / 4) * 1.2
        wet += y * send * 1.6; dry_parts[f"{role}.{inst}"] = y
    for c in (0, 1): out[:, c] += synth.convolve(wet, irs[c])[:n]
    # Warm on top: a slow roll-off above 6 kHz, for an ear that hears this for hours.
    for c in (0, 1): out[:, c] = synth.shape(out[:, c], lambda f: synth.lowpass(8000, 1)(f) * synth.highpass(42)(f))
    out *= 10 ** ((MUSIC_LUFS - synth.loudness(out)) / 20)
    out = trim(limit(out, 10 ** (-3 / 20)), 1.6)
    log(f"{tune['name']}: {len(out) / RATE:.1f} s, {len(ev)} notes, peak {20 * math.log10(np.abs(out).max()):.1f} dBFS, {synth.loudness(out):.1f} LUFS")
    return out, dry_parts, placed, spans

def limit(x, top):
    """Leans on the few highest peaks (a gain that dips over 5 ms either side) and nothing else."""
    w = int(.005 * RATE); over = np.minimum(1, top / np.maximum(1e-9, np.abs(x).max(axis=1)))
    if over.min() == 1: return x
    low = np.lib.stride_tricks.sliding_window_view(np.pad(over, w, constant_values=1), 2 * w + 1).min(axis=1)
    win = np.hanning(2 * w + 3)[1:-1]
    return x * np.convolve(np.pad(low, w, constant_values=1), win / win.sum(), "valid")[:, None]

def trim(x, fade):
    """Cuts the silence off the end and lets the last of the ring go to exactly nothing."""
    loud = np.nonzero(np.abs(x).max(axis=1) > 10 ** (-58 / 20))[0]; x = x[: min(len(x), loud[-1] + int(.3 * RATE))].copy()
    r = int(fade * RATE); x[-r:] *= (1 - synth.smoothstep(r))[:, None]; a = int(.01 * RATE); x[:a] *= np.linspace(0, 1, a)[:, None]
    return x

def write(x, path, kbps=None):
    import aud
    if len(x) % 1024 == 0: x = np.concatenate([x, np.zeros((8, x.shape[1]))])     # the encoder trips over an empty last frame
    ch = x.shape[1]; snd = aud.Sound.buffer(x.astype(np.float32), RATE)
    if kbps: snd.write(path, RATE, ch, aud.FORMAT_S16, aud.CONTAINER_OGG, aud.CODEC_VORBIS, kbps * 1000)
    else: snd.write(path, RATE, ch, aud.FORMAT_S16, aud.CONTAINER_WAV, aud.CODEC_PCM)

def main():
    args = sys.argv[sys.argv.index("--") + 1:]; out = args[0]; want = args[1:]
    os.makedirs(out + "/parts", exist_ok=True)
    for tune in scores.TUNES:
        if want and tune["name"] not in want: continue
        x, parts, placed, spans = play(tune); name = "music_" + tune["name"]
        write(x, f"{out}/{name}.wav"); write(x, f"{out}/{name}.ogg", KBPS)
        np.savez(f"{out}/parts/{name}.npz", placed=np.array(placed, dtype=object), **parts)
    try: import pasture
    except ImportError: return
    for name, x in pasture.sounds().items():
        if want and name not in want and "pasture" not in want: continue
        write(x, f"{out}/{name}.wav"); write(x, f"{out}/{name}.ogg", 48)
    if not want or "snore" in want:
        import snore
        x = snore.snore(); write(x, f"{out}/snore.wav"); write(x, f"{out}/snore.ogg", 48)

if __name__ == "__main__": main()

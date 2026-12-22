"""Judges the music by numbers, since it is written on a machine that stays silent.

  ... --python tools/audio/check.py -- <folder with the rendered files>

Fails if a score does not add up, a note is out of tune, or a file clips or does not end in silence.
Prints: how true each instrument is to pitch; every place where the parts rub against each
other or the tune leaves its chord on a strong beat; and for each file its length, loudness,
peak, balance of bands and range. Writes a spectrogram (<name>.png) beside each file.
"""
import math, os, sys
import numpy as np
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import score, scores, synth, render
from synth import RATE

db = lambda x: 20 * math.log10(max(1e-9, x))
name_of = lambda m: score.NAMES[m % 12] + str(m // 12 - 1)

def pitch_of(y, near):
    """Strongest partial near a frequency, to a fraction of a cent for a steady tone."""
    y = y[int(.12 * RATE):int(1.1 * RATE)]; m = 1 << 19
    s = np.abs(np.fft.rfft(y * np.hanning(len(y)), m)); f = np.fft.rfftfreq(m, 1 / RATE)
    i = np.nonzero((f > near * .94) & (f < near * 1.06))[0]; return f[i[np.argmax(s[i])]]

def tuning():
    rng = np.random.default_rng(1); print("PITCH  worst error in cents over each instrument's range")
    for inst, lo, hi in (("bass", 38, 52), ("uke", 59, 84), ("nylon", 50, 86), ("kalimba", 60, 86), ("glock", 74, 93), ("whistle", 64, 86), ("recorder", 60, 86)):
        errs = []
        for m in range(lo, hi + 1, 3):
            y = synth.wind(inst, [(0, 1.2, m, .8, None)], rng) if inst in synth.WINDS else getattr(synth, inst)(m, .8, 1.3, rng)
            errs.append(1200 * math.log2(pitch_of(y, synth.hz(m)) / synth.hz(m)))
        assert max(map(abs, errs)) < 10, inst + " is out of tune"
        print(f"  {inst:9s} {max(errs, key=abs):+5.1f}   mean {np.mean(errs):+5.1f}")

def clashes(tune):
    """Prints the tune against its chords, and any two parts a semitone (or its octaves) apart for long."""
    beats = tune["beats"]; ev, total, spans, _ = render.arrange(tune); pulse = 3 if beats == 6 else 1; bad = 0
    print(f"\nTUNE {tune['name']}  '{tune['title']}'  key {tune['key']}, {total / beats:.0f} bars")
    seen = set()
    for at, end, sec in spans:
        if "lead" not in sec: continue
        k = (sec["lead"][1].replace("~", ""), sec["chords"])
        cs = score.chords(sec["chords"], beats); lead = score.line(sec["lead"][1], beats)
        if k not in seen:
            seen.add(k); row = []
            for s, l, m, _ in lead:
                c = score.chord_at(cs, s); inside = m % 12 in c.tones; strong = abs(s % pulse) < .01
                row.append((int(s // beats), name_of(m) + ("" if inside else "!" if strong and l >= pulse else "'")))
            for b in range(int((end - at) / beats)):
                here = " ".join(c.text for s, _, c in cs if s // beats == b)
                print(f"  {b + 1:2d} {here:9s} {' '.join(t for i, t in row if i == b)}")
        else: print("  (same tune and chords as above)")
    print("  rubs (two notes a semitone, major seventh or minor ninth apart while both ring for over half a pulse):")
    notes = sorted((b, b + l, m, r + "." + i) for r, i, b, l, m, v, *_ in ev if r != "brush")
    for x in range(len(notes)):
        for y in range(x + 1, len(notes)):
            a, b = notes[x], notes[y]
            if b[0] >= a[1]: break
            both = min(a[1], b[1]) - max(a[0], b[0])
            if both > pulse * .55 and abs(a[2] - b[2]) in (1, 11, 13, 25) and a[3] != b[3]:
                bar = max(a[0], b[0]); sec = next(s for p, e, s in spans if p <= bar < e); cs = score.chords(sec["chords"], beats)
                c = score.chord_at(cs, bar - next(p for p, e, _ in spans if p <= bar < e))
                if c.kind == "maj7" and {a[2] % 12, b[2] % 12} == {c.root, (c.root + 11) % 12}: continue
                bad += 1; print(f"    bar {int(bar // beats) + 1:2d} beat {bar % beats + 1:.1f} {c.text:6s} {a[3]} {name_of(a[2])} / {b[3]} {name_of(b[2])}  for {both:.1f}")
    print(f"  {bad} rubs")

def onsets(name, folder):
    """Where the plucks really start in the rendered ukulele or nylon part, against where they were put."""
    z = np.load(f"{folder}/parts/{name}.npz", allow_pickle=True); part = "chords.uke" if "chords.uke" in z else "arp.nylon"
    y = z[part]; r, i = part.split("."); put = sorted(p[6] for p in z["placed"] if p[0] == r and p[1] == i)
    e = np.abs(y); w = 64; e = e[: len(e) // w * w].reshape(-1, w).max(axis=1); up = np.maximum(0, np.diff(np.log(e + 1e-4)))
    errs = []
    for t in put:
        a = int(t * RATE / w); s = up[max(0, a - 6):a + 10]
        if len(s) and s.max() > .25: errs.append((np.argmax(s) + max(0, a - 6) + 1 - a) * w / RATE * 1000)
    return np.median(errs), np.percentile(errs, 95) - np.percentile(errs, 5), len(errs), len(put)

def spectrogram(x, path, top=10000):
    import bpy
    x = x.mean(axis=1); n = 2048; W = 1400; hop = max(1, (len(x) - n) // W)
    s = np.stack([np.abs(np.fft.rfft(x[i * hop:i * hop + n] * np.hanning(n))) for i in range(min(W, (len(x) - n) // hop))], axis=1)
    s = s[: int(top / (RATE / n))]; d = np.clip((20 * np.log10(s / s.max() + 1e-6) + 80) / 80, 0, 1)
    H, W = d.shape; im = bpy.data.images.new("s", W, H); px = np.ones((H, W, 4), np.float32)
    px[..., 0] = d ** 1.0; px[..., 1] = d ** 2; px[..., 2] = .35 * np.sin(d * math.pi) + d ** 5; px[::int(1000 / (RATE / n)), ::8, :3] += .15
    im.pixels.foreach_set(np.clip(px, 0, 1).ravel()); im.filepath_raw = path; im.file_format = "PNG"; im.save(); bpy.data.images.remove(im)

def measure(path):
    import aud
    x = aud.Sound(path).data(); x = x if x.ndim == 2 else x[:, None]; m = x.mean(axis=1); name = os.path.basename(path)[:-4]
    s = np.abs(np.fft.rfft(m)) ** 2; f = np.fft.rfftfreq(len(m), 1 / RATE)
    bands = [10 * math.log10(s[(f >= a) & (f < b)].sum() / s.sum() + 1e-12) for a, b in ((40, 160), (160, 400), (400, 1000), (1000, 2500), (2500, 6000), (6000, 16000))]
    w = 3 * RATE; short = np.array([synth.loudness(x[i:i + w], gated=False) for i in range(0, max(1, len(x) - w), w)])
    print(f"{name:16s} {len(x) / RATE:5.1f}s {synth.loudness(x):6.1f} LUFS peak {db(np.abs(x).max()):5.1f}  dc {db(abs(x.mean())):6.1f}  "
          f"ends {db(np.abs(x[:32]).max()):6.1f}/{db(np.abs(x[-320:]).max()):6.1f}  3 s range {np.percentile(short, 10):5.1f}..{np.percentile(short, 95):5.1f}  "
          f"bands<160,400,1k,2.5k,6k,up: {' '.join(f'{b:4.0f}' for b in bands)}")
    assert db(np.abs(x).max()) < -2 and np.abs(x[:32]).max() < .001 and np.abs(x[-320:]).max() < .001, name
    spectrogram(x, path[:-4] + ".png"); return x

if __name__ == "__main__":
    folder = sys.argv[sys.argv.index("--") + 1]
    tuning()
    for tune in scores.TUNES: clashes(tune)
    print("\nFILES (as encoded)")
    for f in sorted(os.listdir(folder)):
        if f.endswith(".ogg"): measure(f"{folder}/{f}")
    for tune in scores.TUNES:
        if os.path.exists(f"{folder}/parts/music_{tune['name']}.npz"):
            m, spread, n, all_ = onsets("music_" + tune["name"], folder); print(f"onsets {tune['name']:8s} median {m:+.0f} ms from the score, 5-95% spread {spread:.0f} ms, {n}/{all_} found")

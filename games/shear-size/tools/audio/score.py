"""Reads the scores: note names, chords, voicings, and the parts worked out from the chords."""
import re

STEP = dict(c=0, d=2, e=4, f=5, g=7, a=9, b=11)
CHORDS = {"": (0, 4, 7), "m": (0, 3, 7), "7": (0, 4, 7, 10), "maj7": (0, 4, 7, 11), "m7": (0, 3, 7, 10),
          "6": (0, 4, 7, 9), "m6": (0, 3, 7, 9), "7sus": (0, 5, 7, 10)}
MAJOR = (0, 2, 4, 5, 7, 9, 11)
NAMES = "C C# D D#/Eb E F F# G G#/Ab A A#/Bb B".split()

def pitch_class(s): return (STEP[s[0].lower()] + {"#": 1, "b": -1}.get(s[1:2], 0)) % 12

def midi(name):
    m = re.fullmatch(r"([a-g])([#b]?)(\d)", name)
    if not m: raise ValueError("not a note: " + name)
    return 12 * (int(m[3]) + 1) + STEP[m[1]] + {"#": 1, "b": -1, "": 0}[m[2]]

class Chord:
    def __init__(self, text):
        m = re.fullmatch(r"([A-G][#b]?)([a-z0-9]*)(?:/([A-G][#b]?))?", text)
        if not m or m[2] not in CHORDS: raise ValueError("not a chord: " + text)
        self.text = text; self.root = pitch_class(m[1]); self.kind = m[2]
        self.tones = [(self.root + i) % 12 for i in CHORDS[m[2]]]
        self.bass = pitch_class(m[3]) if m[3] else self.root

def chords(text, beats):
    """[(start beat, length, Chord)] for a line of bars."""
    out = []
    for i, bar in enumerate(text.split("|")):
        names = bar.split(); l = beats / len(names)
        out += [(i * beats + j * l, l, Chord(n)) for j, n in enumerate(names)]
    return out

def line(text, beats):
    """[(start beat, length, midi, grace?)] for a line of bars; rests are left out."""
    out = []
    for i, bar in enumerate(text.split("|")):
        at = 0.
        for tok in bar.split():
            name, l = tok.split(":"); l = float(l)
            if name != "r": out.append((i * beats + at, l, midi(name.lstrip("~")), name[0] == "~"))
            at += l
        if abs(at - beats) > 1e-6: raise ValueError(f"bar {i + 1} has {at} beats, not {beats}: {bar.strip()}")
    return out

def chord_at(cs, beat):
    return next(c for s, l, c in cs if s - 1e-6 <= beat < s + l - 1e-6)

def scale(key): return {(pitch_class(key) + s) % 12 for s in MAJOR}

def grace_above(m, key, chord):
    """The next note up that belongs to the key or the chord."""
    ok = scale(key) | set(chord.tones)
    return next(m + i for i in (1, 2, 3) if (m + i) % 12 in ok)

def harmony(lead, cs, key):
    """A second voice under the lead: mostly thirds and sixths, chord notes under chord notes,
    moving as little as it can. Quick passing notes are left to the lead alone."""
    out = []; last = None; ok = scale(key)
    for s, l, m, _ in lead:
        c = chord_at(cs, s)
        if l < 1 and s % 1: continue
        inside = m % 12 in c.tones
        clashes = lambda p: any((p - t) % 12 in (1, 11) for t in c.tones if t != p % 12)
        pool = [p for p in range(m - 9, m - 2) if p % 12 in c.tones and (m - p) not in (6, 5)] if inside else \
               [p for p in range(m - 9, m - 2) if (p % 12 in c.tones or p % 12 in ok) and (m - p) in (3, 4, 8, 9) and not clashes(p)]
        if not pool: continue
        p = min(pool, key=lambda p: abs(p - (last if last else m - 4)) + .4 * abs(m - p - 4))
        out.append((s, l, p, False)); last = p
    return out

def voicings(cs, lo=59, hi=71):
    """Four ukulele strings for each chord, moving as little as possible from the last."""
    out = []; last = (60, 64, 67, 69)
    import itertools
    for s, l, c in cs:
        need = set(c.tones) if len(c.tones) < 4 else set(c.tones) - {(c.root + 7) % 12}
        pool = [p for p in range(lo, hi + 1) if p % 12 in c.tones]
        best = min((v for v in itertools.combinations(pool, 4) if need <= {p % 12 for p in v}
                    and all(b - a > 1 for a, b in zip(v, v[1:]))), key=lambda v: sum(abs(a - b) for a, b in zip(v, last)), default=None)
        if best is None: best = min((v for v in itertools.combinations(pool, 3) if need <= {p % 12 for p in v}), key=lambda v: sum(abs(a - b) for a, b in zip(v, last)))
        out.append((s, l, c, best)); last = (best + best[-1:])[:4]
    return out

def low(pc, near=43, lo=38, hi=52):
    """The bass's nearest note of a pitch class."""
    return min((p for p in range(lo, hi + 1) if p % 12 == pc % 12), key=lambda p: abs(p - near))

def approach(into, now, chord, key, otherwise):
    """The bass's last note before a new chord: a step from the next root, on the side it comes
    from, in the key if it can be, and never a semitone from the chord still sounding."""
    side = -1 if now < into else 1; ok = scale(key)
    tries = [into + side * 2, into + side, into - side * 2, into - side]
    fits = [p for p in tries if 36 <= p <= 53 and p != now and all((p - t) % 12 not in (1, 11) for t in chord.tones)]
    return next((p for p in fits if p % 12 in ok), fits[0] if fits and fits[0] % 12 in chord.tones else otherwise)

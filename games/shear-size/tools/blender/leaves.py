"""Leaves.png: one sheet of sixteen plant cut-outs for the scenery (Leaves.shader, scenery.py).

Every plant is modelled here leaf by leaf, laid out on a 4 x 4 board and looked straight down on
by Cycles under an even white sky, so the sheet holds albedo with the soft shade that leaves throw
on each other. Colour is spread under the transparent parts, or small mips would get dark rims.

Run headless:  blender --background --python leaves.py -- <textures-dir>
"""
import math, os, random, sys
import bpy
import numpy as np
from mathutils import Vector, Matrix, Euler

SIZE, CELLS = 2048, 4
# Cell numbers, left to right from the bottom row up; scenery.py reads them from here.
TILES = ["thorn", "haws", "rose", "fill", "broad", "twigs", "gorse", "spines",
         "bramble", "fern", "parsley", "foxglove", "reeds", "bulrush", "grass", "lily"]


def shade(c, k): return tuple(min(1.0, max(0.0, x * k)) for x in c)
def lerp(a, b, t): return tuple(x + (y - x) * t for x, y in zip(a, b))


class Board:
    def __init__(self):
        self.v, self.f, self.c = [], [], []
        self.o = Vector((0, 0, 0))

    def cell(self, name):
        k = TILES.index(name)
        self.o = Vector((k % CELLS + 0.5, k // CELLS + 0.5, 0.0))
        random.seed(name)

    def add(self, verts, faces, cols):
        b = len(self.v)
        self.v += [self.o + Vector(p) for p in verts]
        self.c += cols if isinstance(cols, list) else [cols] * len(verts)
        self.f += [tuple(b + i for i in f) for f in faces]

    def leaf(self, at, angle, length, half, colour, tilt=0.5, fold=0.35, rib=1.25, width=1.0):
        """A blade: `half` is one side's outline from stalk to tip in units of its length."""
        m = Matrix.Translation(Vector(at)) @ Matrix.Rotation(angle - math.pi / 2, 4, "Z") \
            @ Euler((random.uniform(-tilt, tilt), random.uniform(-tilt, tilt), 0)).to_matrix().to_4x4()
        verts, cols, faces = [], [], []
        n = len(half)
        for x, y in half:
            drop = -0.25 * y * y
            for s in (-1, 0, 1):
                verts.append(m @ Vector((s * x * length * width, y * length, (abs(s) * x * fold + drop) * length)))
                cols.append(shade(colour, rib if s == 0 else 1.0 if s > 0 else 0.88))
        for i in range(n - 1):
            a, b = i * 3, i * 3 + 3
            faces += [(a, a + 1, b + 1, b), (a + 1, a + 2, b + 2, b + 1)]
        self.add(verts, faces, cols)

    def stem(self, pts, r0, r1, colour):
        pts = [Vector(p) for p in pts]; n = len(pts); verts, faces = [], []
        for i, p in enumerate(pts):
            t = (pts[min(n - 1, i + 1)] - pts[max(0, i - 1)]).normalized()
            s = Vector((-t.y, t.x, 0)).normalized() * (r0 + (r1 - r0) * i / (n - 1))
            verts += [p - s, p + Vector((0, 0, s.length)), p + s]
        for i in range(n - 1):
            a, b = i * 3, i * 3 + 3
            faces += [(a, a + 1, b + 1, b), (a + 1, a + 2, b + 2, b + 1)]
        self.add(verts, faces, [shade(colour, k) for _ in pts for k in (0.75, 1.1, 0.95)])

    def ball(self, at, r, colour, squash=1.0, angle=0.0, sides=9):
        verts, cols, faces = [], [], []
        for k in range(4):
            a = k / 3 * math.pi / 2
            for j in range(sides):
                b = 2 * math.pi * j / sides
                p = Vector((math.cos(b) * math.cos(a) * r, math.sin(b) * math.cos(a) * r * squash, math.sin(a) * r))
                verts.append(Vector(at) + Matrix.Rotation(angle, 3, "Z") @ p)
                cols.append(shade(colour, 0.7 + 0.4 * k / 3))
        for k in range(3):
            for j in range(sides):
                m = (j + 1) % sides
                faces.append((k * sides + j, k * sides + m, (k + 1) * sides + m, (k + 1) * sides + j))
        self.add(verts, faces, cols)


HAWTHORN = [(0.0, 0.0), (0.08, 0.16), (0.33, 0.27), (0.17, 0.40), (0.40, 0.56), (0.20, 0.66), (0.25, 0.86), (0.0, 1.0)]
OVAL = [(0.0, 0.0), (0.18, 0.14), (0.30, 0.38), (0.27, 0.66), (0.13, 0.88), (0.0, 1.0)]
TOOTHED = [(0.0, 0.0), (0.24, 0.12), (0.26, 0.2), (0.38, 0.3), (0.36, 0.42), (0.38, 0.52), (0.29, 0.62), (0.28, 0.74), (0.15, 0.84), (0.0, 1.0)]
LONG = [(0.0, 0.0), (0.05, 0.1), (0.055, 0.5), (0.035, 0.8), (0.0, 1.0)]
PETAL = [(0.0, 0.0), (0.18, 0.25), (0.46, 0.7), (0.34, 0.98), (0.0, 0.9)]

GREEN, YOUNG, OLD = (0.205, 0.285, 0.105), (0.36, 0.43, 0.15), (0.15, 0.20, 0.085)
BARK, HAW = (0.27, 0.235, 0.195), (0.36, 0.05, 0.035)


def green(): return lerp(OLD, GREEN, random.random()) if random.random() < 0.6 else lerp(GREEN, YOUNG, random.random() ** 1.3)


def spray(b, half, size, count, reach=0.44, shoots=7, colour=green, after=None, width=1.0):
    """Shoots from a woody middle, leaves alternating along them, the youngest at the tips."""
    ends = []
    for s in range(shoots):
        a = 2 * math.pi * (s + random.uniform(-0.3, 0.3)) / shoots
        ln = reach * random.uniform(0.62, 0.86); bend = random.uniform(-0.7, 0.7); z = random.uniform(-0.05, 0.08)
        pts = [(math.cos(a + bend * t) * ln * t, math.sin(a + bend * t) * ln * t, z * t) for t in (0, 0.25, 0.5, 0.75, 1.0)]
        b.stem(pts, 0.007, 0.003, BARK)
        ends.append((pts, a + bend))
    for k in range(count):
        pts, way = ends[k % shoots]; t = 0.12 + 0.88 * ((k // shoots + random.random()) / (count / shoots))
        i = min(3, int(t * 4)); u = t * 4 - i
        p = [pts[i][q] + (pts[i + 1][q] - pts[i][q]) * u for q in range(3)]
        ang = way + (0.9 if k % 2 else -0.9) * (1.15 - 0.6 * t) + random.uniform(-0.4, 0.4)
        ln = size * random.uniform(0.75, 1.2)
        tip = (p[0] + math.cos(ang) * ln, p[1] + math.sin(ang) * ln)
        if math.hypot(*tip) > 0.485: ln *= max(0.35, 1.0 - (math.hypot(*tip) - 0.485) / size)
        if math.hypot(p[0], p[1]) + ln * 0.6 > 0.49: continue
        b.leaf((p[0], p[1], p[2] + random.uniform(0.0, 0.07)), ang, ln, half, colour(), width=width)
    if after: after(ends)


def build():
    b = Board()
    b.cell("thorn"); spray(b, HAWTHORN, 0.112, 170, shoots=11)
    b.cell("haws")
    def haws(ends):
        for pts, way in ends[::2]:
            for _ in range(random.randint(2, 4)):
                p = pts[random.choice((2, 3, 3))]
                q = (p[0] + random.uniform(-0.05, 0.05), p[1] + random.uniform(-0.05, 0.05), 0.14)
                b.stem([p, q], 0.003, 0.002, BARK); b.ball(q, random.uniform(0.019, 0.025), shade(HAW, random.uniform(0.8, 1.3)))
    spray(b, HAWTHORN, 0.110, 150, shoots=11, after=haws)
    b.cell("rose")
    def roses(ends):
        for pts, way in (ends[0], ends[3], ends[5]):
            p = pts[3]; r = random.uniform(0.055, 0.068)
            for k in range(5):
                a = 2 * math.pi * k / 5 + way
                b.leaf((p[0], p[1], 0.15), a, r, PETAL, lerp((0.66, 0.53, 0.51), (0.62, 0.37, 0.40), random.random()), tilt=0.15, fold=0.1, rib=1.05)
            b.ball((p[0], p[1], 0.155), r * 0.2, (0.68, 0.50, 0.14))
    spray(b, OVAL, 0.098, 130, shoots=10, after=roses)
    b.cell("fill")
    b.add([(-0.5, -0.5, -0.4), (0.5, -0.5, -0.4), (0.5, 0.5, -0.4), (-0.5, 0.5, -0.4)], [(0, 1, 2, 3)], (0.045, 0.05, 0.03))
    for _ in range(26):
        x, y, a = random.uniform(-0.5, 0.5), random.uniform(-0.5, 0.5), random.uniform(0, 6.28)
        q = [(max(-0.5, min(0.5, x + math.cos(a) * t)), max(-0.5, min(0.5, y + math.sin(a) * t)), -0.33) for t in (-0.2, 0, 0.2)]
        b.stem(q, 0.008, 0.005, BARK)
    for _ in range(900):
        x, y = random.uniform(-0.49, 0.49), random.uniform(-0.49, 0.49); ln = random.uniform(0.075, 0.12); a = random.uniform(0, 6.28)
        if max(abs(x + math.cos(a) * ln), abs(y + math.sin(a) * ln)) > 0.5: continue
        b.leaf((x, y, random.uniform(-0.3, -0.02)), a, ln, HAWTHORN, green())
    b.cell("broad"); spray(b, OVAL, 0.092, 230, shoots=13, width=1.15)
    b.cell("twigs")
    for k in range(9):   # the bare foot of an old laid hedge: stems from the bottom edge, forking
        x = -0.44 + 0.88 * k / 8 + random.uniform(-0.03, 0.03); y, a = -0.5, math.pi / 2 + random.uniform(-0.35, 0.35); pts = [(x, y, 0)]
        for _ in range(6):
            a += random.uniform(-0.25, 0.25); x = max(-0.47, min(0.47, x + math.cos(a) * 0.17)); y = min(0.49, y + math.sin(a) * 0.17); pts.append((x, y, random.uniform(0, 0.1)))
        b.stem(pts, 0.021, 0.008, shade(BARK, random.uniform(0.75, 1.15)))
        for p in pts[1:]:
            for s in (-1, 1):
                a2 = a + s * random.uniform(0.4, 1.1); ln = random.uniform(0.08, 0.24)
                q = (max(-0.48, min(0.48, p[0] + math.cos(a2) * ln)), min(0.49, p[1] + math.sin(a2) * ln), 0.05)
                b.stem([p, q], 0.007, 0.003, shade(BARK, random.uniform(0.7, 1.2)))
                if random.random() < 0.55 and max(abs(q[0]), abs(q[1])) < 0.4: b.leaf(q, a2, 0.10, HAWTHORN, green())
    for name, flowers in (("gorse", 0.62), ("spines", 0.10)):    # upright shoots, foot at the bottom, in flower from half way up
        b.cell(name)
        for s in range(9):
            x0 = random.uniform(-0.10, 0.10); x1 = max(-0.40, min(0.40, -0.40 + 0.80 * s / 8 + random.uniform(-0.05, 0.05))); top = 0.44 - 0.75 * x1 * x1 - random.uniform(0, 0.16); z = random.uniform(0, 0.12)
            line = lambda t: Vector((x0 + (x1 - x0) * t ** 0.7, -0.49 + (top + 0.49) * t, z)); b.stem([line(t) for t in (0, 0.3, 0.6, 1)], 0.011, 0.004, (0.22, 0.24, 0.10))
            way = math.atan2(top + 0.49, x1 - x0)
            for k in range(64):
                t = random.uniform(0.10, 1.0); p = line(t); q = way + random.choice((-1, 1)) * random.uniform(0.3, 1.2); l2 = random.uniform(0.045, 0.085) * (1.15 - 0.45 * t)
                e = p + Vector((math.cos(q) * l2, math.sin(q) * l2, random.uniform(-0.02, 0.05)))
                if max(abs(e.x), abs(e.y)) < 0.485: b.stem([p, e], 0.006, 0.0012, lerp((0.15, 0.205, 0.075), (0.29, 0.355, 0.12), random.random()))
            for k in range(int(52 * flowers * random.uniform(0.6, 1.3))):
                t = 1.0 - 0.62 * random.random() ** 1.25; p = line(min(t, 0.97)); r = 0.036 * (1.15 - 0.5 * t); q = way + random.uniform(-1.5, 1.5)
                p = p + Vector((random.gauss(0, r), random.gauss(0, r), random.uniform(0.03, 0.09)))
                if max(abs(p.x), abs(p.y)) > 0.455: continue
                y = lerp((0.39, 0.345, 0.045), (0.52, 0.48, 0.10), random.random())
                b.leaf(p, q, 0.036, PETAL, y, tilt=0.6, fold=0.6); b.leaf(p, q + 0.8, 0.026, PETAL, shade(y, 0.84), tilt=0.7, fold=0.6)
    b.cell("bramble")
    for s in range(5):
        a = 2 * math.pi * s / 5 + random.uniform(-0.3, 0.3); pts = [(math.cos(a + 0.5 * t) * 0.44 * t, math.sin(a + 0.5 * t) * 0.44 * t, 0.05) for t in (0, 0.3, 0.65, 1)]
        b.stem(pts, 0.009, 0.005, (0.36, 0.17, 0.13))
        for t in (0.15, 0.32, 0.5, 0.68, 0.84, 0.98):
            i = min(2, int(t * 3)); u = t * 3 - i; p = [pts[i][q] + (pts[i + 1][q] - pts[i][q]) * u for q in range(3)]
            way = a + random.choice((-1, 1)) * random.uniform(0.4, 1.2); c = lerp((0.15, 0.22, 0.09), (0.30, 0.38, 0.14), random.random())
            if random.random() < 0.10: c = (0.42, 0.20, 0.09)
            z = 0.06 + random.uniform(0, 0.1)
            for d, k in ((0, 1.0), (0.95, 0.82), (-0.95, 0.82)):
                ln = 0.155 * k * random.uniform(0.85, 1.1)
                if math.hypot(p[0] + math.cos(way + d) * ln, p[1] + math.sin(way + d) * ln) < 0.49: b.leaf((p[0], p[1], z), way + d, ln, TOOTHED, shade(c, random.uniform(0.9, 1.1)), tilt=0.35)
        if s % 2 == 0:
            p = pts[2]
            for _ in range(7):
                b.ball((p[0] + random.uniform(-0.05, 0.05), p[1] + random.uniform(-0.05, 0.05), 0.2), 0.020, random.choice(((0.05, 0.03, 0.06), (0.07, 0.03, 0.07), (0.45, 0.06, 0.06))))
    b.cell("fern")    # one bracken frond, foot at the bottom
    b.stem([(0, -0.49, 0), (0.0, 0, 0.05), (0.02, 0.48, 0)], 0.008, 0.002, (0.33, 0.33, 0.14))
    for k in range(21):
        t = k / 20; y = -0.30 + 0.76 * t; reach = 0.45 * (1 - t) ** 0.75 * min(1.0, 0.72 + t * 2) + 0.015
        for s in (-1, 1):
            a = (0.22 + 0.45 * t) if s > 0 else math.pi - (0.22 + 0.45 * t); c = lerp((0.17, 0.255, 0.085), (0.29, 0.355, 0.12), random.random() * 0.7 + 0.3 * t)
            tip = (math.cos(a) * reach, y + math.sin(a) * reach); b.stem([(0, y, 0.05), (tip[0], tip[1], 0)], 0.003, 0.001, c)
            m = max(3, int(reach / 0.021))
            for j in range(m):
                u = (j + 0.6) / m; l2 = 0.058 * (1 - u * 0.75) * (1 - 0.5 * t)
                for d in (-1, 1): b.leaf((tip[0] * u, y + (tip[1] - y) * u, 0.05), a + d * 1.15, l2, OVAL, shade(c, random.uniform(0.85, 1.15)), tilt=0.2, width=0.95)
    b.cell("parsley")   # cow parsley: ribbed stems, ferny leaves low down, flat lace umbels
    for s, (x, top) in enumerate(((-0.20, 0.30), (0.04, 0.42), (0.25, 0.24), (-0.05, 0.12))):
        foot = (x * 0.25, -0.49, 0); b.stem([foot, (x * 0.6, (top - 0.49) / 2, 0), (x, top - 0.09, 0)], 0.009, 0.004, (0.33, 0.38, 0.17))
        for k in range(9):
            q = -1 + 2 * k / 8; e = (x + q * 0.17, top - 0.02 * q * q * 2, 0.05); b.stem([(x, top - 0.09, 0), e], 0.003, 0.002, (0.36, 0.42, 0.19))
            for _ in range(15): b.ball((e[0] + random.gauss(0, 0.014), e[1] + random.uniform(-0.007, 0.016), 0.07), random.uniform(0.005, 0.0085), (0.62, 0.62, 0.53), sides=6)
    for _ in range(15):
        a = random.uniform(0.25, 2.9); ln = random.uniform(0.16, 0.38); p0 = Vector((random.uniform(-0.04, 0.04), -0.48 + random.uniform(0, 0.25), 0)); d = Vector((math.cos(a), math.sin(a) * 0.8, 0))
        b.stem([p0, p0 + d * ln], 0.004, 0.002, (0.27, 0.35, 0.13))
        for k in range(12):
            for s in (-1, 1): b.leaf(p0 + d * ln * (0.25 + 0.75 * k / 12) + Vector((0, 0, 0.02)), a + s * 0.9, 0.075 * (1.1 - 0.7 * k / 12), HAWTHORN, lerp((0.17, 0.25, 0.085), (0.28, 0.355, 0.13), random.random()), tilt=0.3)
    b.cell("foxglove")
    for x, top, lean in ((-0.14, 0.44, -0.05), (0.12, 0.30, 0.07)):
        b.stem([(x * 0.5, -0.49, 0), (x, 0, 0), (x + lean, top, 0)], 0.011, 0.004, (0.32, 0.38, 0.17))
        for k in range(24):
            t = k / 23; y = -0.10 + (top + 0.10) * t; w = 0.070 * (1 - t) ** 0.6 + 0.012
            for s in ((-1, 1) if t < 0.94 else (0,)):
                p = (x + lean * max(0, y / top) + s * 0.010 + random.uniform(-0.01, 0.01), y, 0.04 + random.uniform(0, 0.05)); c = lerp((0.26, 0.12, 0.25), (0.37, 0.21, 0.36), random.random())
                if t > 0.82: c = (0.40, 0.45, 0.22)
                b.leaf(p, -math.pi / 2 + s * random.uniform(0.35, 0.85), w * 1.15, [(0.0, 0.0), (0.2, 0.15), (0.24, 0.6), (0.36, 0.95), (0.0, 1.0)], c, tilt=0.15, fold=-0.5, rib=1.08)
        for _ in range(11):
            a = random.uniform(-0.1, 3.24); b.leaf((x * 0.6, -0.47 + random.uniform(0, 0.17), random.uniform(0, 0.05)), a, random.uniform(0.16, 0.27), OVAL, lerp((0.20, 0.29, 0.11), (0.35, 0.42, 0.19), random.random()), tilt=0.3, width=0.75)
    def blades(n, colour, dry, lo, hi, w, spread, bend):
        for _ in range(n):
            x = random.uniform(-spread, spread); ln = random.uniform(lo, hi); lean = random.gauss(0, 0.10) + x * 0.35; z = random.uniform(0, 0.12); b1 = random.uniform(-bend, bend)
            pts = []
            for k in range(6):
                t = k / 5; pts.append((max(-0.48, min(0.48, x * 0.8 + lean * t + b1 * t * t * t)), -0.495 + ln * t - abs(b1) * 0.5 * t ** 4, z))
            b.stem(pts, w, w * 0.12, lerp(colour, dry, random.random() ** 2))
    b.cell("reeds"); blades(46, (0.20, 0.29, 0.10), (0.40, 0.39, 0.18), 0.55, 0.96, 0.0125, 0.40, 0.16)
    b.cell("bulrush"); blades(24, (0.19, 0.28, 0.11), (0.38, 0.37, 0.17), 0.5, 0.88, 0.0125, 0.36, 0.14)
    for x, top in ((-0.25, 0.30), (-0.06, 0.42), (0.13, 0.24), (0.29, 0.36)):
        b.stem([(x * 0.7, -0.49, 0.13), (x, top + 0.05, 0.13)], 0.007, 0.004, (0.36, 0.38, 0.18))
        b.stem([(x - 0.002, top - 0.17, 0.15), (x - 0.001, top - 0.16, 0.15), (x, top - 0.02, 0.15), (x, top - 0.01, 0.15)], 0.021, 0.019, (0.25, 0.14, 0.075))
    b.cell("grass"); blades(130, (0.19, 0.275, 0.075), (0.40, 0.385, 0.16), 0.35, 0.93, 0.0068, 0.42, 0.22)
    b.cell("lily")
    for x, y, r in ((-0.20, -0.18, 0.24), (0.24, -0.24, 0.20), (0.17, 0.20, 0.25), (-0.26, 0.27, 0.17)):
        a0 = random.uniform(0, 6.28); n = 26; c = lerp((0.17, 0.26, 0.09), (0.27, 0.35, 0.12), random.random()); verts, cols = [(x, y, 0.0)], [shade(c, 1.35)]
        for ring in (0.5, 1.0):
            for k in range(n): a = a0 + 0.16 + (2 * math.pi - 0.32) * k / (n - 1); verts.append((x + math.cos(a) * r * ring, y + math.sin(a) * r * ring, 0.004 * ring)); cols.append(shade(c, (1.12 if k % 3 == 0 else 0.93) * (0.82 if ring == 1.0 and k % 5 == 1 else 1.0)))
        b.add(verts, [(0, 1 + k, 2 + k) for k in range(n - 1)] + [(1 + k, 1 + n + k, 2 + n + k, 2 + k) for k in range(n - 1)], cols)
    for ring, n, ln, z, c in ((0, 9, 0.115, 0.03, (0.66, 0.64, 0.60)), (1, 8, 0.085, 0.06, (0.70, 0.68, 0.64)), (2, 6, 0.05, 0.09, (0.88, 0.84, 0.70))):
        for k in range(n): b.leaf((-0.03, 0.03, z), 2 * math.pi * k / n + ring * 0.3, ln, [(0, 0), (0.17, 0.3), (0.2, 0.6), (0.1, 0.9), (0, 1)], c, tilt=0.05, fold=0.5)
    b.ball((-0.03, 0.03, 0.10), 0.022, (0.80, 0.58, 0.10))
    return b


def main(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    b = build(); me = bpy.data.meshes.new("board"); me.from_pydata(b.v, [], b.f)
    at = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    lin = lambda x: x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4
    at.data.foreach_set("color", [q for c in b.c for q in (lin(c[0]), lin(c[1]), lin(c[2]), 1.0)])
    ob = bpy.data.objects.new("board", me); sc = bpy.context.scene; sc.collection.objects.link(ob)
    mat = bpy.data.materials.new("m"); mat.use_nodes = True; nt = mat.node_tree; nt.nodes.clear()
    col = nt.nodes.new("ShaderNodeVertexColor"); col.layer_name = "Col"; dif = nt.nodes.new("ShaderNodeBsdfDiffuse"); end = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(col.outputs[0], dif.inputs[0]); nt.links.new(dif.outputs[0], end.inputs[0]); me.materials.append(mat)
    w = bpy.data.worlds.new("w"); w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.95; sc.world = w
    sun = bpy.data.lights.new("s", "SUN"); sun.energy = 0.75; sun.angle = 0.6; so = bpy.data.objects.new("s", sun); so.rotation_euler = (math.radians(-38), 0, 0); sc.collection.objects.link(so)
    cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"; cam.ortho_scale = CELLS; co = bpy.data.objects.new("c", cam); co.location = (CELLS / 2, CELLS / 2, 5); sc.collection.objects.link(co); sc.camera = co
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 2; sc.cycles.filter_width = 1.0
    sc.render.film_transparent = True; sc.view_settings.view_transform = "Standard"
    sc.render.resolution_x = sc.render.resolution_y = SIZE; sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_mode = "RGBA"; sc.render.image_settings.color_depth = "32"
    tmp = os.path.join(bpy.app.tempdir, "leaves.exr"); sc.render.filepath = tmp; bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(tmp); n = SIZE; px = np.empty(n * n * 4, np.float32); im.pixels.foreach_get(px); px = px.reshape(n, n, 4)   # premultiplied, linear, bottom row first
    a = px[..., 3:4]; rgb = px[..., :3]
    # Spread each cell's colours outward: average with ever wider surroundings where nothing was drawn.
    k = SIZE // CELLS
    for cy in range(CELLS):
        for cx in range(CELLS):
            s = np.s_[cy * k:(cy + 1) * k, cx * k:(cx + 1) * k]; c, m = rgb[s].copy(), a[s].copy(); fill = c.sum((0, 1)) / max(m.sum(), 1e-6); levels = [(c, m)]
            while levels[-1][0].shape[0] > 1:
                c, m = levels[-1]; h = c.shape[0] // 2; levels.append((c.reshape(h, 2, h, 2, 3).mean((1, 3)), m.reshape(h, 2, h, 2, 1).mean((1, 3))))
            back = fill[None, None, :] * np.ones((1, 1, 3))
            for c, m in reversed(levels[:-1]): back = np.repeat(np.repeat(back, 2, 0), 2, 1); g = np.clip(m * 4, 0, 1); back = back * (1 - g) + g * c / np.maximum(m, 1e-4)
            rgb[s] = back
    srgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.clip(rgb, 1e-6, None) ** (1 / 2.4) - 0.055)
    o = np.clip(np.concatenate([srgb, a], 2), 0, 1)
    img = bpy.data.images.new("Leaves", SIZE, SIZE, alpha=True); img.alpha_mode = "CHANNEL_PACKED"; img.pixels.foreach_set(o.astype(np.float32).ravel()); img.file_format = "PNG"; img.filepath_raw = os.path.join(out, "Leaves.png"); img.save()
    print("[leaves] cover", [round(float(a[(i // 4) * k:(i // 4 + 1) * k, (i % 4) * k:(i % 4 + 1) * k].mean()), 2) for i in range(16)], len(b.f), "faces")


if __name__ == "__main__": main(sys.argv[-1])

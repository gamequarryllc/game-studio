"""The mill yard round the factory ring: one mesh per plot, shown with its building.

Run headless:  python3 yard.py <out-dir>
Writes YardCarding.bytes, YardSpinning.bytes, YardLoom.bytes, YardKnitting.bytes in
world metres (Factory.cs loads "Yard" + the building's model name, with the plain
Prop material). A cart track runs from the field gate along the fronts; each plot adds
its stretch of track, a sett apron, the yard fence carried on from props.py's field
fence, and its clutter: wool bales, sacks, barrels, carts, gas lamps, the iron gate.
Vertex colour RGB is the albedo (sRGB), A the roughness.
"""
import math, os, sys
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from millkit import *
from millkit import Raw

MEADOW = (0.24, 0.30, 0.13, 0.95)      # the skirts die into the grass
GRAVEL = (0.50, 0.44, 0.34, 0.95)
MUD = (0.31, 0.25, 0.18, 0.95)
SETT = (0.43, 0.41, 0.37, 0.9)
WOOD = (0.42, 0.36, 0.28, 0.85)        # props.py's fence timber
WOOD_DARK = (0.30, 0.25, 0.19, 0.9)
BALE = (0.80, 0.75, 0.62, 0.95)
SACK = (0.66, 0.57, 0.40, 0.95)
LAMP = (0.95, 0.85, 0.55, 0.2)
COAL = (0.06, 0.06, 0.065, 0.6)
UP = Vector((0, 0, 1))
J40, J0, JM40 = (-1, 0.06), (-1, 0), (-1, -0.28)   # the track's heading where one plot's stretch meets the next


def _dirs(yaw):
    return Vector((math.cos(yaw), math.sin(yaw), 0)), Vector((-math.sin(yaw), math.cos(yaw), 0))


def track(b, pts, width=3.2, step=2.6, z=0.06, fade=(False, False), heads=(None, None)):
    """A cart track: gravel crown, two wheel ruts and trodden edges dying into the grass."""
    pts = [Vector((p[0], p[1], 0)) for p in pts]
    st = []
    for a, c in zip(pts, pts[1:]):
        n = max(1, round((c - a).length / step))
        st += [a.lerp(c, k / n) for k in range(n)]
    st.append(pts[-1])
    offs = [(-0.5 - 0.5, -0.03), (-0.5, z), (-0.31, z), (-0.17, z), (0.17, z), (0.31, z), (0.5, z), (0.5 + 0.5, -0.03)]   # the skirts end just under the turf
    rows = []
    for i, p in enumerate(st):
        d = (st[min(i + 1, len(st) - 1)] - st[max(i - 1, 0)]).normalized()
        last = i == len(st) - 1
        if (i == 0 or last) and heads[1 if last else 0]: d = Vector((*heads[1 if last else 0], 0)).normalized()   # square to the next plot's stretch
        s = Vector((-d.y, d.x, 0))
        wob = 1.0 if i == 0 or last else 1.0 + 0.12 * math.sin(i * 1.7) + b.rnd.uniform(-0.05, 0.05)
        ends = (i == 0 and fade[0]) or (i == len(st) - 1 and fade[1])
        row = []
        for k, (o, h) in enumerate(offs):
            w = width * (wob if k in (0, 7) else 1.0)
            c = (MEADOW, mix(GRAVEL, MEADOW, 0.45), MUD, mix(GRAVEL, MEADOW, 0.25), mix(GRAVEL, MEADOW, 0.25), MUD, mix(GRAVEL, MEADOW, 0.45), MEADOW)[k]
            if ends: c, h = MEADOW, -0.03
            elif k not in (0, 7) and 0 < i < len(st) - 1: c = b.jit(c, 0.10)
            row.append((p + s * (o * w if k not in (0, 7) else (o / abs(o)) * (0.5 * width + 0.55 * wob)) + UP * h, c))
        rows.append(row)
    for r0, r1 in zip(rows, rows[1:]):
        for k in range(7):
            b.poly([r0[k][0], r0[k + 1][0], r1[k + 1][0], r1[k][0]], [r0[k][1], r0[k + 1][1], r1[k + 1][1], r1[k][1]], UP)


def setts(b, x0, x1, y0, y1, cell=1.25, z=0.07, kerb=True):
    """A yard of stone setts in rows, with a sloped edge down to the turf."""
    nx, ny = max(1, round((x1 - x0) / cell)), max(1, round((y1 - y0) / cell))
    for j in range(ny):
        row = 1.0 + (0.05 if j % 2 else -0.05)
        for i in range(nx):
            c = b.jit(shade(SETT, row), 0.09)
            if b.rnd.random() < 0.1: c = mix(c, MUD, 0.5)
            xa, xb, ya, yb = x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx, y0 + (y1 - y0) * j / ny, y0 + (y1 - y0) * (j + 1) / ny
            b.poly([(xa, ya, z), (xb, ya, z), (xb, yb, z), (xa, yb, z)], c, UP)
    if kerb:
        e, k = 0.45, shade(SETT, 0.8)
        for a, c, da, dc in (((x0, y0), (x1, y0), (-e, -e), (e, -e)), ((x1, y0), (x1, y1), (e, -e), (e, e)), ((x1, y1), (x0, y1), (e, e), (-e, e)), ((x0, y1), (x0, y0), (-e, e), (-e, -e))):
            b.poly([(a[0], a[1], z), (c[0], c[1], z), (c[0] + dc[0], c[1] + dc[1], -0.03), (a[0] + da[0], a[1] + da[1], -0.03)], [k, k, MEADOW, MEADOW], UP)


def fence(b, pts, first=True):
    """Post-and-rail, the same sizes as the field fence in props.py."""
    pts = [Vector((p[0], p[1], 0)) for p in pts]
    for a, c in zip(pts, pts[1:]):
        n = max(1, round((c - a).length / 2.5))
        prev = a
        for k in range(n + 1):
            p = a.lerp(c, k / n)
            if k > 0 or first:
                lean = Vector((b.rnd.uniform(-0.05, 0.05), b.rnd.uniform(-0.05, 0.05), 1.25))
                b.beam(p + UP * -0.05, p + lean, 0.14, 0.14, b.jit(WOOD_DARK, 0.08))
            if k > 0:
                side = Vector((-(c - a).y, (c - a).x, 0)).normalized() * 0.09
                for h in (0.55, 1.0):
                    b.beam(prev + side + UP * h, p + side + UP * (h + b.rnd.uniform(-0.03, 0.03)), 0.09, 0.09, b.jit(WOOD, 0.08), ends=False)
            prev = p
        first = False


def gate(b, c, width=3.7, swing=(0.95, -0.18)):
    """Wrought-iron double gates between dressed stone piers, across a gap in the fence (along x)."""
    c = Vector(c)
    for s in (-1, 1):
        p = c + Vector((s * (width / 2 + 0.36), 0, 0))
        b.box(p + UP * 1.15, (0.66, 0.66, 2.3), b.jit(HONEY, 0.05)); b.box(p + UP * 0.2, (0.8, 0.8, 0.4), HONEY_DARK)
        b.box(p + UP * 2.38, (0.86, 0.86, 0.16), ASHLAR, bottom=True)
        apex = p + UP * 2.95
        for i in range(4):
            a0, a1 = math.pi / 4 + i * math.pi / 2, math.pi / 4 + (i + 1) * math.pi / 2
            p0, p1 = p + Vector((math.cos(a0) * 0.5, math.sin(a0) * 0.5, 2.46)), p + Vector((math.cos(a1) * 0.5, math.sin(a1) * 0.5, 2.46))
            b.poly([p0, p1, apex], ASHLAR, (p0 + p1) / 2 - p)
        hinge = c + Vector((s * width / 2, 0, 0))
        ang = swing[0] if s < 0 else swing[1]
        d = Vector((-s * math.cos(ang), -math.sin(ang), 0))           # each leaf swings on its own pier
        L = width / 2 - 0.04
        for h in (0.22, 1.05, 1.7): b.beam(hinge + UP * h, hinge + d * L + UP * h, 0.05, 0.07, IRON)
        for t in (0.0, 1.0): b.beam(hinge + d * (L * t) + UP * 0.1, hinge + d * (L * t) + UP * (1.95 + 0.35 * t), 0.07, 0.07, IRON)
        b.beam(hinge + UP * 0.25, hinge + d * L + UP * 1.02, 0.04, 0.04, IRON, ends=False)
        for k in range(1, 9):
            t = k / 9
            b.beam(hinge + d * (L * t) + UP * 0.22, hinge + d * (L * t) + UP * (1.9 + 0.4 * t * t), 0.03, 0.03, IRON, ends=False)


def bale(b, c, yaw=0.0, size=(1.25, 0.78, 0.72)):
    """A pressed wool bale in its jute sheet, corded twice."""
    f, s = _dirs(yaw)
    c = Vector(c) + UP * (size[2] / 2)
    col = b.jit(BALE, 0.07)
    b.obox(c, f * size[0] / 2, s * size[1] / 2, UP * size[2] / 2, col)
    for o in (-0.3, 0.3):
        b.obox(c + f * (o * size[0]), f * 0.03, s * (size[1] / 2 + 0.012), UP * (size[2] / 2 + 0.012), ROPE)


def stack(b, c, yaw, nx, ny, layers, miss=0.25, size=(1.25, 0.78, 0.72)):
    """Bales stacked like bricks; the top course is part-used."""
    f, s = _dirs(yaw)
    c = Vector(c)
    for l in range(layers):
        for i in range(nx - (l % 2 if nx > 1 else 0)):
            for j in range(ny):
                if l == layers - 1 and layers > 1 and b.rnd.random() < miss: continue
                p = c + f * ((i - (nx - 1 - (l % 2 if nx > 1 else 0)) / 2) * (size[0] + 0.04)) + s * ((j - (ny - 1) / 2) * (size[1] + 0.03)) + UP * (l * size[2])
                bale(b, p + f * b.rnd.uniform(-0.04, 0.04), yaw + b.rnd.uniform(-0.04, 0.04), size)


def sack(b, c, yaw=0.0, lying=False, r=0.26, h=0.85):
    """A stuffed wool sack, tied at the neck: a lumpy six-sided bag."""
    c = Vector(c); f, s = _dirs(yaw)
    col = b.jit(SACK, 0.1)
    axis = f if lying else UP
    side1, side2 = (s, UP) if lying else (f, s)
    base = c + (UP * r * 0.85 if lying else Vector((0, 0, 0)))
    prof = ((0.0, 0.55), (0.3, 1.0), (0.68, 0.92), (0.9, 0.42), (1.0, 0.16))
    rings = []
    for t, k in prof:
        rr = r * k * (1 + b.rnd.uniform(-0.08, 0.08))
        rings.append([base + axis * (t * h) + (side1 * math.cos(a) + side2 * math.sin(a) * (0.8 if lying else 1.0)) * rr for a in [i * math.pi / 3 for i in range(6)]])
    mid = base + axis * (h * 0.45)
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(6):
            q = [r0[i], r0[(i + 1) % 6], r1[(i + 1) % 6], r1[i]]
            b.poly(q, col, (q[0] + q[1]) / 2 - mid, normals=[(p - mid).normalized() for p in q])
    b.poly(rings[-1], shade(col, 0.8), axis)


def barrel(b, c, r=0.3, h=0.92):
    c = Vector(c); wood = b.jit(TIMBER, 0.1)
    b.tube(c, [(0, r * 0.84), (h * 0.14, r * 0.93)], IRON, segs=8)
    b.tube(c, [(h * 0.14, r * 0.93), (h * 0.5, r), (h * 0.86, r * 0.93)], wood, segs=8)
    b.tube(c, [(h * 0.86, r * 0.93), (h, r * 0.84)], IRON, segs=8, cap=shade(wood, 0.8))


def wheel(b, c, axis, r, w=0.09):
    """A spoked cart wheel with an iron tyre."""
    c, axis = Vector(c), Vector(axis).normalized()
    u = axis.cross(UP).normalized()
    segs, ri = 10, r - 0.09
    ring = [u * math.cos(2 * math.pi * k / segs) + UP * math.sin(2 * math.pi * k / segs) for k in range(segs + 1)]
    for k in range(segs):
        d0, d1 = ring[k], ring[k + 1]
        b.poly([c + d0 * r - axis * w / 2, c + d1 * r - axis * w / 2, c + d1 * r + axis * w / 2, c + d0 * r + axis * w / 2], IRON, d0 + d1, normals=[d0, d1, d1, d0])
        for sgn in (-1, 1):
            b.poly([c + d0 * ri + axis * sgn * w / 2, c + d1 * ri + axis * sgn * w / 2, c + d1 * r + axis * sgn * w / 2, c + d0 * r + axis * sgn * w / 2], TIMBER, axis * sgn)
    for k in range(6):
        d = u * math.cos(math.pi * k / 3 + 0.3) + UP * math.sin(math.pi * k / 3 + 0.3)
        b.beam(c + d * 0.05, c + d * ri, 0.06, 0.05, TIMBER, ends=False)
    b.obox(c, axis * (w / 2 + 0.07), u * 0.09, UP * 0.09, TIMBER_DARK, bottom=True)


def wagon(b, c, yaw, load=True):
    """A four-wheeled flat dray with its shafts on the ground, loaded with bales."""
    c = Vector(c); f, s = _dirs(yaw)
    bed = c + UP * 1.02
    b.obox(bed, f * 1.9, s * 0.85, UP * 0.07, b.jit(WOOD, 0.06), bottom=True)
    for sg in (-1, 1):
        b.beam(bed + s * (sg * 0.84) - f * 1.9 + UP * 0.16, bed + s * (sg * 0.84) + f * 1.9 + UP * 0.16, 0.05, 0.2, WOOD_DARK)
        b.beam(bed + s * (sg * 0.5) - f * 1.7 - UP * 0.16, bed + s * (sg * 0.5) + f * 1.7 - UP * 0.16, 0.09, 0.18, TIMBER_DARK, ends=False)
    b.obox(bed + f * 1.87 + UP * 0.4, f * 0.03, s * 0.85, UP * 0.36, WOOD_DARK)
    for fx, r in ((1.25, 0.46), (-1.15, 0.62)):
        ax = c + f * fx + UP * r
        b.beam(ax - s * 1.0, ax + s * 1.0, 0.08, 0.08, IRON, ends=False)
        for sg in (-1, 1): wheel(b, ax + s * (sg * 1.0), s, r)
        if r < 0.5: b.obox(ax + UP * 0.25, f * 0.25, s * 0.5, UP * 0.2, TIMBER_DARK)
    for sg in (-1, 1):
        b.beam(c + f * 1.85 + s * (sg * 0.42) + UP * 0.8, c + f * 4.5 + s * (sg * 0.42) + UP * 0.08, 0.07, 0.08, WOOD, ends=True)
    if load:
        for i in (-1, 0, 1):
            bale(b, bed + f * (i * 1.2 - 0.05) + s * 0.0 + UP * 0.07, yaw + math.pi / 2 + b.rnd.uniform(-0.05, 0.05), (1.5, 1.05, 0.72))
        for i in (-0.6, 0.62):
            bale(b, bed + f * (i - 0.05) + UP * 0.79, yaw + math.pi / 2 + b.rnd.uniform(-0.06, 0.06), (1.45, 1.05, 0.72))


def handcart(b, c, yaw, sacks=3):
    """A two-wheeled hand cart, tipped onto its legs."""
    c = Vector(c); f, s = _dirs(yaw)
    bed = c + UP * 0.72
    b.obox(bed, f * 0.85, s * 0.5, UP * 0.04, b.jit(WOOD, 0.06), bottom=True)
    for sg in (-1, 1):
        b.beam(bed + s * (sg * 0.5) - f * 0.85 + UP * 0.14, bed + s * (sg * 0.5) + f * 0.85 + UP * 0.14, 0.04, 0.24, WOOD_DARK)
        b.beam(bed + s * (sg * 0.46) - f * 0.85, bed + s * (sg * 0.46) - f * 1.9 + UP * 0.12, 0.05, 0.06, WOOD)     # handles
        b.beam(bed + s * (sg * 0.42) - f * 0.7, c + s * (sg * 0.42) - f * 0.75, 0.05, 0.05, WOOD_DARK, ends=False)  # legs
        wheel(b, c + f * 0.2 + s * (sg * 0.62) + UP * 0.5, s, 0.5)
    b.beam(c + f * 0.2 - s * 0.62 + UP * 0.5, c + f * 0.2 + s * 0.62 + UP * 0.5, 0.06, 0.06, IRON, ends=False)
    b.obox(bed + f * 0.85 + UP * 0.2, f * 0.02, s * 0.5, UP * 0.2, WOOD_DARK)
    for k in range(sacks):
        sack(b, bed + f * (0.45 - k * 0.5) + s * b.rnd.uniform(-0.1, 0.1) + UP * 0.04, yaw + math.pi / 2 + b.rnd.uniform(-0.3, 0.3), lying=True, r=0.27, h=0.9)


def lamp(b, c):
    """A cast-iron gas lamp."""
    c = Vector(c)
    b.tube(c, [(0, 0.14), (0.5, 0.1), (0.62, 0.06), (3.0, 0.045)], IRON, segs=6)
    b.beam(c + Vector((-0.32, 0, 2.7)), c + Vector((0.32, 0, 2.7)), 0.035, 0.035, IRON)     # ladder bar
    top = c + UP * 3.0
    for i in range(4):
        a0, a1 = math.pi / 4 + i * math.pi / 2, math.pi / 4 + (i + 1) * math.pi / 2
        d0, d1 = Vector((math.cos(a0), math.sin(a0), 0)), Vector((math.cos(a1), math.sin(a1), 0))
        b.poly([top + d0 * 0.12, top + d1 * 0.12, top + d1 * 0.24 + UP * 0.42, top + d0 * 0.24 + UP * 0.42], LAMP, d0 + d1)
        b.poly([top + d0 * 0.3 + UP * 0.42, top + d1 * 0.3 + UP * 0.42, top + UP * 0.66], IRON, d0 + d1 + UP)


def heap(b, c, r, h, col, segs=7):
    """A tipped heap (coal by the boiler, loose fleece by the shed door)."""
    c = Vector(c)
    ring = [c + Vector((math.cos(2 * math.pi * k / segs), math.sin(2 * math.pi * k / segs), 0)) * (r * b.rnd.uniform(0.8, 1.15)) for k in range(segs)]
    mid = [c + (p - c) * 0.5 + UP * (h * b.rnd.uniform(0.6, 0.85)) for p in ring]
    top = c + UP * h
    for k in range(segs):
        k2 = (k + 1) % segs
        b.poly([ring[k], ring[k2], mid[k2], mid[k]], b.jit(col, 0.2), (ring[k] + ring[k2]) / 2 - c + UP)
        b.poly([mid[k], mid[k2], top], b.jit(col, 0.2), (mid[k] + mid[k2]) / 2 - c + UP * 2)


def crate(b, c, yaw, size=(0.9, 0.7, 0.6)):
    f, s = _dirs(yaw); c = Vector(c) + UP * (size[2] / 2)
    b.obox(c, f * size[0] / 2, s * size[1] / 2, UP * size[2] / 2, b.jit(WOOD, 0.12))
    for o in (-0.36, 0.36): b.obox(c + f * (o * size[0]), f * 0.04, s * (size[1] / 2 + 0.015), UP * (size[2] / 2 + 0.015), WOOD_DARK)


def trough(b, c, yaw=0.0):
    f, s = _dirs(yaw); c = Vector(c)
    b.obox(c + UP * 0.28, f * 1.1, s * 0.4, UP * 0.28, b.jit(HONEY_DARK, 0.06))
    b.obox(c + UP * 0.565, f * 0.95, s * 0.27, UP * 0.005, (0.10, 0.14, 0.15, 0.1))


# ---------------------------------------------------------------- the four plots

def yard_carding():
    b = Raw(seed=5)
    # The track in from the field gate (props.py: gate at x 124-129 on z = 74), then along the shed.
    track(b, [(126.5, 75.2), (118, 76.9), (100, 77.6), (80, 77.3), (62, 77.5), (40, 78.0)], fade=(True, False), heads=(None, J40))
    setts(b, 51.5, 68.5, 79.15, 80.9)
    setts(b, 69.15, 73.4, 81.5, 88.2)
    stack(b, (64.6, 80.25, 0.07), 0.0, 3, 1, 2)                               # bales along the front wall
    stack(b, (72.3, 87.0, 0.07), math.pi / 2, 2, 1, 2, miss=0.5)              # and a stack by the hoist
    bale(b, (71.1, 83.2, 0.07), 0.5)
    for k, (x, y) in enumerate(((53.3, 80.4), (53.9, 80.55), (54.5, 80.35), (53.6, 79.85))): sack(b, (x, y, 0.07), k * 1.3)
    sack(b, (54.4, 79.8, 0.07), 0.4, lying=True)
    handcart(b, (60.6, 79.2, 0.07), 0.35)
    heap(b, (59.9, 80.35, 0.07), 0.75, 0.55, (0.86, 0.82, 0.72, 0.95))        # loose fleece by the door
    for x, y in ((47.0, 81.9), (46.4, 82.2), (46.6, 81.5)): barrel(b, (x, y, 0))
    heap(b, (45.9, 86.6, 0), 1.3, 0.8, COAL)
    lamp(b, (51.0, 79.6, 0))
    return b


def yard_spinning():
    b = Raw(seed=6)
    track(b, [(40, 78.0), (28, 79.6), (14, 80.5), (0, 80.5)], heads=(J40, J0))
    track(b, [(24, 78.6), (24, 74), (24.4, 68.0)], width=2.9, fade=(False, True))   # out through the gate
    setts(b, 8.6, 30.9, 82.3, 86.4)
    setts(b, 31.1, 37.6, 84.2, 92.6)
    fence(b, [(40, 74), (26.6, 74)], first=False)                               # carries on from the field fence
    fence(b, [(21.4, 74), (0, 74)])
    gate(b, (24, 74, 0))
    wagon(b, (33.5, 88.4, 0.07), -math.pi / 2)                                   # under the taking-in doors
    stack(b, (15.9, 85.75, 0.07), 0.0, 4, 1, 2)
    bale(b, (12.9, 84.9, 0.07), 0.3)
    for k, (x, y) in enumerate(((23.5, 85.9), (24.1, 86.0), (24.6, 85.7), (24.0, 85.4))): sack(b, (x, y, 0.07), k * 1.1)
    for x, y in ((29.6, 85.9), (30.2, 86.0), (29.9, 85.4)): barrel(b, (x, y, 0.07))
    heap(b, (36.6, 95.2, 0), 1.6, 1.0, COAL); heap(b, (35.9, 97.2, 0), 1.1, 0.7, COAL)
    lamp(b, (27.3, 75.6, 0)); lamp(b, (19.2, 82.4, 0))
    trough(b, (6.4, 82.9, 0), 0.0)
    return b


def yard_loom():
    b = Raw(seed=7)
    track(b, [(0, 80.5), (-14, 80.6), (-28, 79.2), (-40, 75.5)], heads=(J0, JM40))
    setts(b, -31, -9, 82.3, 83.9)
    setts(b, -4.0, 8.2, 82.3, 97.5, cell=1.5)                                   # the court between shed and mill
    fence(b, [(0, 74), (-40, 71.5)], first=False)
    stack(b, (3.6, 91.0, 0.07), math.pi / 2, 3, 2, 3, miss=0.4)
    stack(b, (5.6, 95.6, 0.07), 0.0, 2, 1, 2, miss=0.5)
    for k, y in enumerate((90.0, 91.4, 93.6)): bale(b, (-5.0, y, 1.1), math.pi / 2 + (k - 1) * 0.08)    # on the dock
    crate(b, (-5.1, 95.0, 1.1), 0.1); crate(b, (-3.2, 96.2, 0.07), 0.5); crate(b, (-3.1, 96.1, 0.67), 0.3, (0.7, 0.6, 0.5))
    for k, (x, y) in enumerate(((-3.3, 89.2), (-3.0, 89.8), (-3.5, 90.4))): sack(b, (x, y, 0.07), k * 0.9)
    handcart(b, (0.2, 86.0, 0.07), 2.2, sacks=2)
    for x, y in ((-9.5, 83.3), (-8.9, 83.55)): barrel(b, (x, y, 0.07))
    lamp(b, (-7.6, 82.0, 0))
    return b


def yard_knitting():
    b = Raw(seed=8)
    track(b, [(-40, 75.5), (-50, 74.0), (-62, 73.5), (-78, 73.6)], fade=(False, True), heads=(JM40, None))
    setts(b, -75, -63.1, 75.3, 77.9); setts(b, -63.0, -57.0, 75.3, 77.3, kerb=False); setts(b, -56.9, -45, 75.3, 77.9)
    setts(b, -44.9, -38.6, 79.5, 88.5)
    fence(b, [(-40, 71.5), (-80, 70.0), (-80, 97.5)], first=False)
    stack(b, (-43.3, 83.3, 0.07), math.pi / 2, 2, 2, 2, miss=0.3)               # under the hoist
    wagon(b, (-40.6, 86.6, 0.07), -math.pi / 2, load=False)
    for k, (x, y) in enumerate(((-55.6, 77.3), (-55.0, 77.4), (-54.4, 77.25), (-55.3, 76.8), (-54.6, 76.75))): sack(b, (x, y, 0.07), k * 1.2)
    crate(b, (-65.0, 77.3, 0.07), 0.0); crate(b, (-66.1, 77.35, 0.07), 0.1); crate(b, (-65.5, 77.3, 0.67), 0.2, (0.8, 0.6, 0.5))
    for x, y in ((-47.0, 77.4), (-46.4, 77.5)): barrel(b, (x, y, 0.07))
    lamp(b, (-64.4, 75.0, 0)); lamp(b, (-45.6, 78.9, 0))
    return b


YARDS = (("YardCarding", yard_carding), ("YardSpinning", yard_spinning), ("YardLoom", yard_loom), ("YardKnitting", yard_knitting))

if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    total = 0
    for name, build in YARDS:
        total += build().write(os.path.join(out, name + ".bytes"), "yard")
    print(f"[yard] {total} tris in all")

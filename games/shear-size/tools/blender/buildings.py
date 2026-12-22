"""The factory ring along the sheep's left side (economy spec 2, stations): a Yorkshire
wool mill, built up plot by plot.

Run headless:  python3 buildings.py <out-dir>
Writes Carding.bytes, Spinning.bytes, Loom.bytes, Knitting.bytes, each in world
metres at its spot, facing the sheep (-z). Vertex colour is sRGB albedo for
Prop.shader, alpha = roughness. Footprints, the chimney's place and its top are the
ones Factory.cs and Life.cs know (keep them in step):
  Carding   (60, 85)   18 x 8    a gritstone shed under stone slates, hoist on the gable
  Spinning  (20, 92)   22 x 11   three storeys of gritstone, stair tower and iron tank,
                                 the tapered brick chimney at (+13, +3), top at 24.7 m
  Loom      (-20, 92)  28 x 16   the brick weaving shed under five north-light teeth
  Knitting  (-60, 85)  30 x 14   the big brick works, and the sweater's washing line
Yard furniture is in yard.py; factory_render.py renders the lot for checking.
"""
import math, os, sys
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from millkit import *
from millkit import Raw, Face

# Blender (X, Y) is Unity (x, z): the sheep is toward -Y from these spots.


def _faces(w, d):
    """Front (toward the sheep), east, back and west walls of a w x d plan about the origin."""
    x, y = w / 2, d / 2
    return Face((-x, -y), (x, -y)), Face((x, -y), (x, y)), Face((x, y), (-x, y)), Face((-x, y), (-x, -y))


def _gable(length, z, rise):
    return lambda u: z + rise * (1.0 - abs(u - length / 2) / (length / 2))


def _vent(b, x, y, z, w=1.5, d=0.9, h=0.55):
    """A louvred ridge ventilator under its own little roof."""
    b.box((x, y, z + h / 2), (w, d, h), TIMBER_DARK)
    for k in range(3):
        b.box((x, y, z + 0.12 + k * 0.16), (w + 0.06, d + 0.06, 0.05), SASH, bottom=True)
    b.gable_roof(x - w / 2, x + w / 2, y - d / 2, y + d / 2, z + h, 0.35, LEAD, eave=0.15, verge=0.12, thick=0.06, gutter=False)


def carding():
    b = Raw((60, 85, 0), seed=11)
    W, D, H, R = 18.0, 8.0, 4.8, 2.6
    front, east, back, west = _faces(W, D)
    stone = b.masonry(HONEY, HONEY_ALT, HONEY_DARK, band=0.07, amt=0.055)
    b.box((0, 0, 0.15), (W + 0.2, D + 0.2, 0.9), PLINTH)                       # plinth, a foot into the turf
    # Front: the cart doors and four tall lights.
    ops = [b.door(front, 4.2, 7.8, 0.05, 3.7, HONEY_DARK, DOOR_GREEN, jambs=ASHLAR)]
    ops += b.windows(front, (1.9, 10.6, 13.1, 15.6), 1.15, 1.45, 3.75, HONEY_DARK, panes=(3, 4))
    b.wall(front, 0, H, stone, ops)
    # East gable (the camp's side): ground door, loft door and the hoist with a bale on the hook.
    ops = [b.door(east, 2.7, 5.3, 0.05, 3.0, HONEY_DARK, DOOR_GREEN, jambs=ASHLAR),
           b.door(east, 3.25, 4.75, 4.2, 5.95, HONEY_DARK, DOOR_GREEN, lintel_h=0.3)]
    b.fbox(east, 3.0, 5.0, 4.05, 4.2, 0, 0.5, ASHLAR_DARK)                     # loft sill, standing out
    b.wall(east, 0, H, stone, ops, top=_gable(D, H, R), breaks=(D / 2,))
    b.hoist(east, 4.0, 6.5, reach=1.9, drop=3.6, bale=JUTE, canopy=STONE_SLATE)
    ops = b.windows(back, (2.2, 5.6, 9.0, 12.4, 15.8), 1.15, 1.45, 3.75, HONEY_DARK, panes=(3, 4), frame=False)
    b.wall(back, 0, H, stone, ops)
    ops = [b.window(west, 3.45, 4.55, 5.0, 6.2, HONEY_DARK, panes=(2, 2))]
    b.wall(west, 0, H, stone, ops, top=_gable(D, H, R), breaks=(D / 2,))
    for sx in (-1, 1):
        for sy in (-1, 1): b.quoins(sx * W / 2, sy * D / 2, sx, sy, 0.6, H, ASHLAR, h=0.35, size=(0.58, 0.32))
    b.gable_roof(-W / 2, W / 2, -D / 2, D / 2, H, R, STONE_SLATE, eave=0.55, verge=0.0, lichen=0.12, ridge=ASHLAR_DARK)
    for x in (-W / 2, W / 2): b.coping(x, -D / 2, D / 2, H, R)
    for x in (-4.5, 4.5): _vent(b, x, 0, H + R - 0.02)
    b.downpipe(front, 0.5, 0.3, H - 0.3); b.downpipe(front, 17.5, 0.3, H - 0.3)
    # The engine house leaning on the west gable, with its iron flue.
    lw = Face((-12.6, 2.6), (-12.6, -2.6)); lf = Face((-12.6, -2.6), (-9, -2.6)); lb = Face((-9, 2.6), (-12.6, 2.6))
    brick = b.masonry(BRICK, BRICK_ALT, BRICK_DARK)
    b.box((-10.8, 0, 0.1), (3.8, 5.4, 0.7), PLINTH)
    b.wall(lw, 0, 2.7, brick, [b.window(lw, 1.9, 3.3, 1.1, 2.3, BRICK_DARK, panes=(3, 2))])
    lean = lambda u: 2.7 + 1.0 * u / 3.6
    b.wall(lf, 0, 2.7, brick, [b.door(lf, 1.1, 2.3, 0.05, 2.2, BRICK_DARK, DOOR_GREEN, lintel_h=0.25)], top=lean)
    b.wall(lb, 0, 2.7, brick, top=lambda u: 3.7 - 1.0 * u / 3.6)
    b.slope((-12.95, -2.95, 2.62), (-12.95, 2.95, 2.62), (-9, 2.95, 3.78), (-9, -2.95, 3.78), 6, 4, SLATE)
    b.poly([(-12.95, -2.95, 2.5), (-12.95, 2.95, 2.5), (-9, 2.95, 3.66), (-9, -2.95, 3.66)], TIMBER_DARK, (0, 0, -1))
    b.poly([(-12.95, -2.95, 2.62), (-12.95, 2.95, 2.62), (-12.95, 2.95, 2.46), (-12.95, -2.95, 2.46)], TIMBER_DARK, (-1, 0, 0))
    for y in (-2.95, 2.95):
        b.poly([(-12.95, y, 2.62), (-9, y, 3.78), (-9, y, 3.6), (-12.95, y, 2.44)], TIMBER_DARK, (0, y, 0))
    b.tube((-11.2, 1.4, 0), [(2.9, 0.26), (8.6, 0.24)], lambda z, k: b.jit(mix(IRON, RUSTY, 0.45), 0.15), segs=10)
    b.tube((-11.2, 1.4, 0), [(8.5, 0.24), (8.6, 0.42), (8.95, 0.05)], IRON, segs=10)
    b.tube((-11.2, 1.4, 0), [(5.6, 0.29), (5.72, 0.29)], IRON, segs=10)
    return b


def _chimney(b, x, y, top=24.7):
    """The mill stack: square brick pedestal, tapered round shaft with iron bands, and an
    oversailing stone cap. Factory.cs shades the ground for it; Life.cs smokes from `top`."""
    brick = b.masonry(BRICK, BRICK_ALT, BRICK_DARK, amt=0.05)
    for F in (Face((x - 1.8, y - 1.8), (x + 1.8, y - 1.8)), Face((x + 1.8, y - 1.8), (x + 1.8, y + 1.8)),
              Face((x + 1.8, y + 1.8), (x - 1.8, y + 1.8)), Face((x - 1.8, y + 1.8), (x - 1.8, y - 1.8))):
        b.wall(F, 0, 4.4, brick, cell=(1.2, 0.55))
        if F.n.x > 0.5: b.fbox(F, 1.2, 2.4, 0.45, 2.2, 0, 0.05, IRON, bottom=False)   # the flue's cleaning door, east
    b.box((x, y, 0.2), (3.9, 3.9, 0.8), PLINTH)
    b.box((x, y, 4.55), (3.95, 3.95, 0.3), ASHLAR, bottom=True)
    b.box((x, y, 4.85), (3.5, 3.5, 0.3), ASHLAR_DARK)
    r0, r1, z0, z1 = 1.52, 0.94, 5.0, top - 2.3
    def shaft(z, k):
        t = (z - z0) / (z1 - z0)
        return b.jit(shade(BRICK if int(z / 0.7) % 2 else mix(BRICK, BRICK_ALT, 0.5), 1.0 - 0.34 * t * t), 0.045)   # sooted toward the top
    n = 26
    b.tube((x, y, 0), [(z0 + (z1 - z0) * i / n, r0 + (r1 - r0) * i / n) for i in range(n + 1)], shaft, segs=16)
    for z in (9.0, 13.0, 17.0, 20.4):
        r = r0 + (r1 - r0) * (z - z0) / (z1 - z0) + 0.035
        b.tube((x, y, 0), [(z, r), (z, r), (z + 0.14, r), (z + 0.14, r - 0.04)], IRON, segs=16)
    dark = shade(BRICK_DARK, 0.72)
    b.tube((x, y, 0), [(z1, r1), (z1 + 0.25, r1 + 0.1), (z1 + 0.5, r1 + 0.1), (z1 + 0.9, r1 + 0.36)], lambda z, k: b.jit(dark, 0.08), segs=16)
    b.tube((x, y, 0), [(z1 + 0.9, r1 + 0.36), (z1 + 0.9, r1 + 0.46), (z1 + 1.4, r1 + 0.46), (z1 + 1.4, r1 + 0.2)], shade(ASHLAR_DARK, 0.8), segs=16)   # cap band
    b.tube((x, y, 0), [(z1 + 1.4, r1 + 0.2), (top - 0.25, r1 + 0.06), (top - 0.25, r1 + 0.16), (top, r1 + 0.16), (top, r1 - 0.12), (top - 0.6, r1 - 0.16)],
           lambda z, k: b.jit(shade(dark, 0.8), 0.08), segs=16, cap=SOOT)


def _tank(b, x, y, z, w, d, h):
    """A cast-iron panel tank: bolted plates with flanged joints, on rolled-iron joists."""
    for k in range(4): b.box((x - w / 2 + 0.2 + k * (w - 0.4) / 3, y, z + 0.11), (0.16, d + 0.3, 0.22), IRON, bottom=True)
    z += 0.22
    nx, ny = max(2, round(w / 1.15)), max(2, round(d / 1.15))
    for F, n in ((Face((x - w / 2, y - d / 2), (x + w / 2, y - d / 2)), nx), (Face((x + w / 2, y - d / 2), (x + w / 2, y + d / 2)), ny),
                 (Face((x + w / 2, y + d / 2), (x - w / 2, y + d / 2)), nx), (Face((x - w / 2, y + d / 2), (x - w / 2, y - d / 2)), ny)):
        for i in range(n):
            for j in range(2):
                c = b.jit(TANK, 0.12)
                if b.rnd.random() < 0.3: c = mix(c, RUSTY, b.rnd.uniform(0.2, 0.55))
                b.poly([F.p(F.L * i / n, z + h * j / 2), F.p(F.L * (i + 1) / n, z + h * j / 2), F.p(F.L * (i + 1) / n, z + h * (j + 1) / 2), F.p(F.L * i / n, z + h * j / 2 + h / 2)], c, F.n)
        for i in range(n + 1): b.fbox(F, F.L * i / n - 0.05, F.L * i / n + 0.05, z, z + h, 0, 0.07, shade(TANK, 0.75), top=False, bottom=False)
        for v in (z, z + h / 2 - 0.04, z + h - 0.08): b.fbox(F, -0.07, F.L + 0.07, v, v + 0.08, 0, 0.09, shade(TANK, 0.7))
    b.poly([(x - w / 2, y - d / 2, z + h - 0.03), (x + w / 2, y - d / 2, z + h - 0.03), (x + w / 2, y + d / 2, z + h - 0.03), (x - w / 2, y + d / 2, z + h - 0.03)], shade(TANK, 0.6), (0, 0, 1))
    b.fbox(Face((x - w / 2, y - d / 2), (x + w / 2, y - d / 2)), w * 0.5 - 0.05, w * 0.5 + 0.05, z - 3.2, z + 0.3, 0.02, 0.12, IRON)   # overflow pipe


def spinning():
    b = Raw((20, 92, 0), seed=23)
    W, D, H, R = 22.0, 11.0, 11.0, 3.2
    front, east, back, west = _faces(W, D)
    stone = b.masonry(HONEY, HONEY_ALT, HONEY_DARK, band=0.07, amt=0.05)
    storeys = ((1.35, 3.55), (4.95, 7.15), (8.45, 10.35))
    bays = [1.9 + 2.6 * k for k in range(8)]
    b.box((0, 0, 0.2), (W + 0.24, D + 0.24, 1.0), PLINTH)
    # Front: eight bays by three storeys; the first bay is the stair tower, the fifth the door.
    ops = []
    for s, (v0, v1) in enumerate(storeys):
        ops += b.windows(front, [u for k, u in enumerate(bays) if k > 0 and not (s == 0 and k == 4)], 1.2, v0, v1, HONEY_DARK, panes=(3, 4))
    ops.append(b.door(front, bays[4] - 1.2, bays[4] + 1.2, 0.05, 3.3, HONEY_DARK, DOOR_RED, jambs=ASHLAR, lintel_h=0.5))
    b.wall(front, 0, H, stone, ops, u0=2.8)
    # East gable: the taking-in doors, one over another, under the hoist.
    ops = [b.door(east, 2.2, 3.8, 0.05, 2.8, HONEY_DARK, DOOR_RED, lintel_h=0.34),
           b.door(east, 2.2, 3.8, 4.75, 7.0, HONEY_DARK, DOOR_RED, lintel_h=0.34),
           b.door(east, 2.2, 3.8, 8.25, 10.35, HONEY_DARK, DOOR_RED, lintel_h=0.34)]
    for v in (4.75, 8.25): b.fbox(east, 1.9, 4.1, v - 0.16, v, 0, 0.55, ASHLAR_DARK)   # landing stones
    for v0, v1 in storeys[1:]: ops += b.windows(east, (6.3, 9.0), 1.2, v0, v1, HONEY_DARK, panes=(3, 4))
    ops.append(b.window(east, 5.0, 6.0, 11.7, 13.0, HONEY_DARK, panes=(2, 3)))
    b.wall(east, 0, H, stone, ops, top=_gable(D, H, R), breaks=(D / 2,))
    b.hoist(east, 3.0, 11.25, reach=1.8, drop=6.2, bale=JUTE)
    ops = []
    for v0, v1 in storeys: ops += b.windows(back, bays, 1.2, v0, v1, HONEY_DARK, panes=(3, 4), frame=False)
    b.wall(back, 0, H, stone, ops)
    ops = []
    for v0, v1 in storeys: ops += b.windows(west, (2.4, 5.4), 1.2, v0, v1, HONEY_DARK, panes=(3, 4))
    ops.append(b.window(west, 5.0, 6.0, 11.7, 13.0, HONEY_DARK, panes=(2, 3)))
    b.wall(west, 0, H, stone, ops, top=_gable(D, H, R), breaks=(D / 2,))
    for sx, sy in ((1, -1), (1, 1), (-1, 1)): b.quoins(sx * W / 2, sy * D / 2, sx, sy, 0.7, H - 0.3, ASHLAR)
    for z in (4.25, 7.75): b.band(-W / 2, W / 2, -D / 2, D / 2, z, 0.22, 0.07, ASHLAR)
    b.band(-W / 2, W / 2, -D / 2, D / 2, H - 0.3, 0.3, 0.16, ASHLAR)             # eaves cornice on corbels
    for F in (front, back):
        for k in range(int(F.L / 0.9)):
            u = 0.45 + k * 0.9
            if F is front and u < 3.2: continue
            b.fbox(F, u - 0.13, u + 0.13, H - 0.55, H - 0.3, 0, 0.14, ASHLAR_DARK, top=False)
    b.gable_roof(-W / 2, W / 2, -D / 2, D / 2, H, R, SLATE, eave=0.6, verge=0.0)
    for x in (-W / 2, W / 2): b.coping(x, -D / 2, D / 2, H, R)
    for u in (5.9, 13.7, 21.5): b.downpipe(front, u, 0.4, H - 0.5)
    for x in (-3, 4): _vent(b, x, 0, H + R - 0.02, w=1.8)
    # Stair tower on the front west corner, carrying the cast-iron tank.
    tx0, tx1, ty0, ty1, TH = -11.6, -8.2, -6.3, -2.9, 14.6
    for F in (Face((tx0, ty0), (tx1, ty0)), Face((tx1, ty0), (tx1, ty1)), Face((tx1, ty1), (tx0, ty1)), Face((tx0, ty1), (tx0, ty0))):
        ops = []
        if F.n.y < -0.5:
            ops.append(b.door(F, 1.0, 2.4, 0.05, 2.6, HONEY_DARK, DOOR_RED, lintel_h=0.34))
            for v in (4.6, 8.1, 11.6): ops.append(b.window(F, 1.2, 2.2, v, v + 1.8, HONEY_DARK, panes=(2, 3)))
        elif F.n.x < -0.5:
            for v in (2.0, 5.5, 9.0, 12.2): ops.append(b.window(F, 1.2, 2.2, v, v + 1.6, HONEY_DARK, panes=(2, 3)))
        elif F.n.x > 0.5:
            ops.append(b.window(F, 1.2, 2.2, 12.2, 13.8, HONEY_DARK, panes=(2, 3)))
        b.wall(F, 0, TH, stone, ops, cell=(1.2, 0.6))
    for sx, x in ((-1, tx0), (1, tx1)): b.quoins(x, ty0, sx, -1, 0.7, TH - 0.3, ASHLAR)
    b.quoins(tx0, ty1, -1, 1, 0.7, TH - 0.3, ASHLAR)
    b.box(((tx0 + tx1) / 2, (ty0 + ty1) / 2, 0.2), (tx1 - tx0 + 0.24, ty1 - ty0 + 0.24, 1.0), PLINTH)
    b.band(tx0, tx1, ty0, ty1, TH - 0.35, 0.35, 0.2, ASHLAR)
    b.band(tx0, tx1, ty0, ty1, TH, 0.14, 0.1, ASHLAR_DARK)
    _tank(b, (tx0 + tx1) / 2, (ty0 + ty1) / 2, TH + 0.14, 3.3, 3.3, 1.7)
    _chimney(b, 13.0, 3.0)
    return b


def loom():
    b = Raw((-20, 92, 0), seed=37)
    W, D, H, RISE, TOOTH, PEAK = 28.0, 16.0, 6.6, 2.6, 5.6, 4.7
    front, east, back, west = _faces(W, D)
    brick = b.masonry(BRICK, BRICK_ALT, BRICK_DARK, band=0.08, amt=0.06)
    b.box((0, 0, 0.2), (W + 0.24, D + 0.24, 1.0), PLINTH)
    def saw(u):
        m = u % TOOTH
        if u >= W - 1e-6: return H
        return H + RISE * (m / PEAK if m <= PEAK else (TOOTH - m) / (TOOTH - PEAK))
    def was(u): return saw(W - u)                                               # the back wall runs east to west
    breaks = [k * TOOTH for k in range(1, 5)] + [k * TOOTH + PEAK for k in range(5)]
    # Front: eight tall lights between brick piers, and the shed doors.
    bays = [1.4 + 2.8 * k for k in range(10)]
    ops = b.windows(front, [u for k, u in enumerate(bays) if k not in (4, 5)], 1.5, 1.4, 4.7, BRICK_DARK, panes=(3, 5))
    ops.append(b.door(front, 12.2, 15.8, 0.05, 4.0, BRICK_DARK, DOOR_GREEN, jambs=ASHLAR, lintel_h=0.55))
    b.wall(front, 0, H, brick, ops, top=saw, breaks=breaks)
    ops = b.windows(back, [u for k, u in enumerate(bays) if k % 2 == 0], 1.5, 1.4, 4.7, BRICK_DARK, panes=(3, 5), frame=False)
    b.wall(back, 0, H, brick, ops, top=was, breaks=[W - x for x in breaks])
    # East wall: the loading dock, its door and canopy, and a hoist.
    ops = b.windows(east, (2.4, 13.6), 1.5, 1.4, 4.7, BRICK_DARK, panes=(3, 5))
    ops.append(b.door(east, 6.4, 9.6, 1.1, 4.5, BRICK_DARK, DOOR_GREEN, lintel_h=0.45))
    b.wall(east, 0, H, brick, ops)
    b.fbox(east, 4.6, 11.4, -0.2, 1.1, 0, 1.9, PLINTH)                          # the dock
    b.fbox(east, 4.6, 11.4, 1.0, 1.1, 0, 2.0, ASHLAR_DARK)
    for k in range(3): b.fbox(east, 11.4 + k * 0.34, 11.74 + k * 0.34, -0.2, 1.1 - (k + 1) * 0.275, 0.25, 1.75, ASHLAR_DARK)   # steps
    b.poly([east.p(4.9, 5.55, 0), east.p(11.1, 5.55, 0), east.p(11.1, 4.95, 2.4), east.p(4.9, 4.95, 2.4)], SLATE, (0, 0, 1))
    b.poly([east.p(4.9, 5.47, 0), east.p(11.1, 5.47, 0), east.p(11.1, 4.87, 2.4), east.p(4.9, 4.87, 2.4)], TIMBER_DARK, (0, 0, -1))
    b.poly([east.p(4.9, 4.95, 2.4), east.p(11.1, 4.95, 2.4), east.p(11.1, 4.78, 2.4), east.p(4.9, 4.78, 2.4)], SASH, east.n)
    for u in (5.0, 8.0, 11.0):
        b.beam(east.p(u, 5.45, 0), east.p(u, 4.9, 2.35), 0.1, 0.12, TIMBER_DARK); b.beam(east.p(u, 4.2, 0), east.p(u, 5.05, 1.7), 0.08, 0.08, IRON)
    ops = b.windows(west, (2.4, 6.1, 9.9, 13.6), 1.5, 1.4, 4.7, BRICK_DARK, panes=(3, 5))
    b.wall(west, 0, H, brick, ops)
    # Piers with stone caps, and a stone band under the teeth.
    for F, us in ((front, [2.8 * k for k in range(11) if k != 5]), (east, (0, 4.4, 11.6, 16)), (west, (0, 4.25, 8.0, 11.75, 16)), (back, [5.6 * k for k in range(6)])):
        for u in us:
            a, c = max(0.0, u - 0.32), min(F.L, u + 0.32)
            b.fbox(F, a, c, 0.6, H - 0.55, 0, 0.14, b.jit(BRICK_DARK, 0.05), top=False, bottom=False)
            b.fbox(F, a - 0.05, c + 0.05, H - 0.55, H - 0.3, 0, 0.2, ASHLAR)
    b.band(-W / 2, W / 2, -D / 2, D / 2, H - 0.3, 0.26, 0.09, ASHLAR)
    for F, u in ((front, 0.8), (front, 27.2), (west, 15.3)): b.downpipe(F, u, 0.4, H - 0.4)
    # The north-light roof: five teeth, slate on the long slope, glass on the steep one.
    oy = D / 2 + 0.35
    for k in range(5):
        x0 = -W / 2 + k * TOOTH; xp, x1 = x0 + PEAK, x0 + TOOTH
        b.slope((x0, -oy, H), (x0, oy, H), (xp, oy, H + RISE), (xp, -oy, H + RISE), 9, 10, SLATE)
        for y in (-oy, oy):                                                      # verges: lead-flashed boards along the zigzag
            b.poly([(x0, y, H), (xp, y, H + RISE), (xp, y, H + RISE - 0.26), (x0, y, H - 0.26)], ASHLAR, (0, y, 0))
            b.poly([(xp, y, H + RISE), (x1, y, H), (x1, y, H - 0.26), (xp, y, H + RISE - 0.26)], ASHLAR, (0, y, 0))
            b.poly([(x0, y, H - 0.26), (xp, y, H + RISE - 0.26), (xp, y * (D / 2) / oy, H + RISE - 0.26), (x0, y * (D / 2) / oy, H - 0.26)], TIMBER_DARK, (0, 0, -1))
        # Glazing: a timber frame, dark glass, and a white bar every 0.8 m.
        n = Vector((RISE, 0, TOOTH - PEAK)).normalized()
        g0, g1 = Vector((xp, 0, H + RISE)), Vector((x1, 0, H))
        def gl(t, y, off=0.0): return g0.lerp(g1, t) + Vector((0, y, 0)) + n * off
        b.poly([gl(0, -oy), gl(0, oy), gl(1, oy), gl(1, -oy)], LEAD, n)
        panes = 20
        for i in range(panes):
            ya, yb = -oy + 0.2 + (2 * oy - 0.4) * i / panes, -oy + 0.2 + (2 * oy - 0.4) * (i + 1) / panes
            g = b.jit(GLASS, 0.3, 0.0)
            if b.rnd.random() < 0.3: g = mix(g, (0.24, 0.30, 0.34, 0.12), b.rnd.uniform(0.3, 0.9))
            b.poly([gl(0.07, ya + 0.03, 0.03), gl(0.07, yb - 0.03, 0.03), gl(0.92, yb - 0.03, 0.03), gl(0.92, ya + 0.03, 0.03)], g, n)
        b.beam((xp, -oy - 0.03, H + RISE + 0.04), (xp, oy + 0.03, H + RISE + 0.04), 0.34, 0.16, LEAD)          # ridge roll
        b.beam((x1, -oy, H + 0.03), (x1, oy, H + 0.03), 0.4, 0.12, IRON)                                        # valley gutter
    for k, y in ((0, -3.0), (2, 3.5), (4, -2.0)):                               # shed vents
        b.tube((-W / 2 + k * TOOTH + 2.6, y, 0), [(H + 1.3, 0.2), (H + 2.4, 0.2), (H + 2.4, 0.36), (H + 2.7, 0.05)], LEAD, segs=8)
    return b


def knitting():
    b = Raw((-60, 85, 0), seed=41)
    W, D, H, R = 30.0, 14.0, 12.0, 3.6
    front, east, back, west = _faces(W, D)
    brick = b.masonry(BRICK, BRICK_ALT, BRICK_DARK, band=0.08, amt=0.06)
    storeys = ((1.35, 3.75), (5.15, 7.55), (8.95, 11.0))
    bays = [1.5 + 3.0 * k for k in range(10)]
    b.box((0, 0, 0.2), (W + 0.24, D + 0.24, 1.0), PLINTH)
    # Front wings either side of the entrance bay.
    ops = []
    for v0, v1 in storeys: ops += b.windows(front, [u for k, u in enumerate(bays) if k not in (4, 5)], 1.35, v0, v1, BRICK_DARK, panes=(3, 4))
    b.wall(front, 0, H, brick, [o for o in ops if o[1] < 12], u1=12.0)
    b.wall(front, 0, H, brick, [o for o in ops if o[0] > 18], u0=18.0)
    # The entrance bay stands forward under a pediment with a round light.
    P, PR = 0.6, 2.3
    pf = Face((-3, -D / 2 - P), (3, -D / 2 - P))
    ops = [b.door(pf, 1.4, 4.6, 0.05, 3.9, BRICK_DARK, DOOR_RED, jambs=ASHLAR, lintel_h=0.55)]
    for v0, v1 in storeys[1:]: ops += b.windows(pf, (1.5, 4.5), 1.35, v0, v1, BRICK_DARK, panes=(3, 4))
    c = pf.p(3.0, H + 1.0, 0.0)
    ring = [(math.cos(a) * 0.62, math.sin(a) * 0.62) for a in [math.pi / 8 + k * math.pi / 4 for k in range(8)]]
    b.poly([pf.p(3.0 + x * 1.3, H + 1.0 + y * 1.3, 0.04) for x, y in ring], ASHLAR, pf.n)
    b.poly([pf.p(3.0 + x, H + 1.0 + y, 0.06) for x, y in ring], GLASS, pf.n)
    for s in ((1, 0), (0, 1)):
        b.poly([pf.p(3.0 - 0.6 * s[0] - 0.035 * s[1], H + 1.0 - 0.6 * s[1] - 0.035 * s[0], 0.08), pf.p(3.0 + 0.6 * s[0] - 0.035 * s[1], H + 1.0 - 0.6 * s[1] + 0.035 * s[0], 0.08),
                pf.p(3.0 + 0.6 * s[0] + 0.035 * s[1], H + 1.0 + 0.6 * s[1] + 0.035 * s[0], 0.08), pf.p(3.0 - 0.6 * s[0] + 0.035 * s[1], H + 1.0 + 0.6 * s[1] - 0.035 * s[0], 0.08)], SASH, pf.n)
    b.wall(pf, 0, H, brick, ops, top=_gable(6.0, H, PR), breaks=(3.0,))
    for F in (Face((-3, -D / 2), (-3, -D / 2 - P)), Face((3, -D / 2 - P), (3, -D / 2))): b.wall(F, 0, H, brick)
    b.box((0, -D / 2 - P / 2, 0.2), (6.24, P + 0.24, 1.0), PLINTH)
    for s in (-1, 1):                                                           # pediment: raking stone and its little roof
        b.beam((s * 3.3, -D / 2 - P - 0.1, H - 0.02), (0, -D / 2 - P - 0.1, H + PR + 0.1), 0.34, 0.3, ASHLAR)
        b.slope((s * 3.3, -D / 2 - P - 0.2, H), (s * 3.3, -1.0, H), (0, -1.0, H + PR + 0.12), (0, -D / 2 - P - 0.2, H + PR + 0.12), 4, 4, SLATE)
    b.box((0, -D / 2 - P - 0.1, H - 0.14), (6.9, 0.36, 0.3), ASHLAR, bottom=True)
    b.box((0, -D / 2 - P - 0.1, H + PR + 0.45), (0.3, 0.3, 0.7), ASHLAR)
    # East gable (the camp's side): taking-in doors and hoist. West gable: windows.
    eb = [1.75 + 3.5 * k for k in range(4)]
    ops = [b.door(east, eb[1] - 0.85, eb[1] + 0.85, 0.05, 2.9, BRICK_DARK, DOOR_RED, lintel_h=0.34)]
    for v0, v1 in storeys[1:]:
        ops.append(b.door(east, eb[1] - 0.85, eb[1] + 0.85, v0 - 0.2, v1, BRICK_DARK, DOOR_RED, lintel_h=0.34))
        b.fbox(east, eb[1] - 1.15, eb[1] + 1.15, v0 - 0.36, v0 - 0.2, 0, 0.55, ASHLAR_DARK)
    for v0, v1 in storeys: ops += b.windows(east, (eb[0], eb[2], eb[3]), 1.35, v0, v1, BRICK_DARK, panes=(3, 4))
    ops.append(b.window(east, 6.4, 7.6, 12.6, 14.1, BRICK_DARK, panes=(2, 3)))
    b.wall(east, 0, H, brick, ops, top=_gable(D, H, R), breaks=(D / 2,))
    b.hoist(east, eb[1], 11.85, reach=1.8, drop=9.2)
    ops = []
    for v0, v1 in storeys: ops += b.windows(west, eb, 1.35, v0, v1, BRICK_DARK, panes=(3, 4))
    ops.append(b.window(west, 6.4, 7.6, 12.6, 14.1, BRICK_DARK, panes=(2, 3)))
    b.wall(west, 0, H, brick, ops, top=_gable(D, H, R), breaks=(D / 2,))
    ops = []
    for v0, v1 in storeys: ops += b.windows(back, bays, 1.35, v0, v1, BRICK_DARK, panes=(3, 4), frame=False)
    b.wall(back, 0, H, brick, ops, cell=(1.7, 0.6))
    # Brick pilasters between the bays, stone bands at each floor and a stone eaves cornice.
    for F, us in ((front, [3.0 * k for k in range(11) if k not in (5,)]), (back, [3.0 * k for k in range(11)]), (east, (0, 3.5, 7.0, 10.5, 14)), (west, (0, 3.5, 7.0, 10.5, 14))):
        for u in us:
            a, c2 = max(0.0, u - 0.3), min(F.L, u + 0.3)
            if F is front and 12 < u < 18: continue
            b.fbox(F, a, c2, 0.7, H - 0.3, 0, 0.13, b.jit(BRICK_DARK, 0.05), top=False, bottom=False)
    for F in (pf,):
        for u in (0.3, 5.7): b.fbox(F, u - 0.3, u + 0.3, 0.7, H - 0.3, 0, 0.13, b.jit(BRICK_DARK, 0.05), top=False, bottom=False)
    for z in (4.35, 8.15): b.band(-W / 2, W / 2, -D / 2, D / 2, z, 0.24, 0.16, ASHLAR)
    b.band(-W / 2, W / 2, -D / 2, D / 2, H - 0.3, 0.3, 0.22, ASHLAR)
    for z in (4.35, 8.15): b.box((0, -D / 2 - P / 2, z + 0.12), (6.32, P + 0.32, 0.24), ASHLAR, bottom=True)
    b.gable_roof(-W / 2, W / 2, -D / 2, D / 2, H, R, SLATE, eave=0.65, verge=0.45, barge=SASH)
    for u in (0.75, 11.4, 18.6, 29.25): b.downpipe(front, u, 0.4, H - 0.5)
    # Gable stacks and the bell cupola on the ridge.
    for x in (-13.3, 13.3):
        b.box((x, 0, H + R + 0.3), (1.1, 1.7, 2.6), b.jit(BRICK, 0.05)); b.box((x, 0, H + R + 1.65), (1.3, 1.9, 0.18), ASHLAR, bottom=True)
        for y in (-0.5, 0.5): b.tube((x, y, 0), [(H + R + 1.7, 0.17), (H + R + 2.2, 0.14)], BRICK_ALT, segs=8, cap=SOOT)
    z = H + R - 0.3
    b.box((0, 0, z + 0.5), (2.2, 2.2, 1.0), SASH)
    b.box((0, 0, z + 1.75), (1.8, 1.8, 1.5), TIMBER_DARK)
    for k in range(5): b.box((0, 0, z + 1.2 + k * 0.27), (1.88, 1.88, 0.07), SASH, bottom=True)
    for sx in (-1, 1):
        for sy in (-1, 1): b.box((sx * 0.86, sy * 0.86, z + 1.75), (0.2, 0.2, 1.5), SASH)
    b.box((0, 0, z + 2.56), (2.3, 2.3, 0.14), SASH, bottom=True)
    apex = Vector((0, 0, z + 4.1))
    for i in range(4):
        a0, a1 = math.pi / 4 + i * math.pi / 2, math.pi / 4 + (i + 1) * math.pi / 2
        p0, p1 = Vector((math.cos(a0) * 1.6, math.sin(a0) * 1.6, z + 2.63)), Vector((math.cos(a1) * 1.6, math.sin(a1) * 1.6, z + 2.63))
        b.poly([p0, p1, apex], b.jit(LEAD, 0.06), p0 + p1)
    b.box((0, 0, z + 4.5), (0.08, 0.08, 1.0), IRON); b.box((0, 0, z + 4.75), (0.5, 0.05, 0.3), IRON, bottom=True)   # vane
    # The giant washing line behind it: two masts and a rope where the sweater will hang.
    for x in (-24, 24):
        b.tube((x, 14, 0), [(-0.3, 0.5), (30.0, 0.45)], lambda z, k: b.jit(TIMBER_DARK, 0.08), segs=12, cap=TIMBER_DARK)
    for k in range(48):
        x0 = -24 + k
        s0, s1 = (3.0 * (1 - (x / 24) ** 2) for x in (x0, x0 + 1))
        b.beam((x0, 14, 29.5 - s0), (x0 + 1, 14, 29.5 - s1), 0.12, 0.12, ROPE, ends=False)
    return b


BUILDINGS = (("Carding", carding), ("Spinning", spinning), ("Loom", loom), ("Knitting", knitting))

if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    for name, build in BUILDINGS:
        build().write(os.path.join(out, name + ".bytes"), "buildings")

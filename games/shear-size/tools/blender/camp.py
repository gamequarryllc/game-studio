"""The shearing camp (world art direction v1): wicker basket and hand baler, in world metres
at their spots by the left hoof. The rest of the camp is in campdressing.py, the wool lorry
(Truck.bytes) in lorry.py.

Run headless:  python3 camp.py <out-dir>
Writes Basket.bytes (the dump point at 118, 52) and Baler.bytes (a red-painted box press with
a crank, beside the basket).
Vertex colour RGB is the albedo (sRGB), A the roughness; the Prop shader adds grain.
"""
import math, os, random, sys
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from props import Builder, WOOD, WOOD_DARK, GALV, BLACK
from campkit import Kit, tint

WICKER = (0.70, 0.54, 0.31, 0.8)       # buff willow
WICKER_DARK = (0.47, 0.33, 0.18, 0.85)
WILLOW_RED = (0.50, 0.30, 0.17, 0.8)   # the darker rods of the waling bands
RED = (0.50, 0.12, 0.09, 0.6)
STEEL = (0.40, 0.41, 0.42, 0.45)
BALE = (0.78, 0.73, 0.62, 0.95)


def basket(out):
    """The big wool basket at the dump point: 1.1 m across the rim and 0.68 m high. Willow
    weavers run in and out of thirty stakes (a shell whose rows bulge over every other stake,
    dark in the gaps between rows), with thicker waling bands, a roped border and foot, a
    woven inside and two twisted handles."""
    k = Kit(seed=21)
    k.place(118.0, 52.0)
    rnd = k.rng
    h, r0, r1 = 0.68, 0.44, 0.555
    stakes, rows = 30, 15
    cols_n = stakes * 2
    def rad(z): return r0 + (r1 - r0) * (max(0.0, z) / h) ** 0.8 + 0.012 * math.sin(math.pi * z / h)
    z0, z1 = 0.035, h - 0.025
    hrow = (z1 - z0) / rows
    wale = {0, 1, 8, rows - 1}
    row_tint = [rnd.uniform(0.86, 1.1) for _ in range(rows)]
    row_col = [WILLOW_RED if w in wale else (WICKER_DARK if rnd.random() < 0.2 else WICKER) for w in range(rows)]
    def shell(i, j):
        w, edge = divmod(j, 2)
        w2 = min(w, rows - 1)
        z = z0 + j * hrow * 0.5
        a = 2 * math.pi * i / cols_n
        amp = 0.016 if w2 in wale else 0.012
        over = ((i // 2 + w2) % 2 == 0) if w2 not in wale else ((i // 2 + w2) % 3 != 0)
        d = 0.0 if i % 2 else (amp if over else -amp * 0.7)
        if edge == 0: d = d * 0.5 - 0.007          # the gap between two rows
        r = rad(z) + d
        return (r * math.cos(a), r * math.sin(a), z)
    def shell_col(i, j):
        w, edge = divmod(j, 2)
        w2 = min(w, rows - 1)
        c = tint(row_col[w2], row_tint[w2] * rnd.uniform(0.93, 1.07))
        if edge == 0: return tint(c, 0.42)
        if i % 2 == 0:
            over = ((i // 2 + w2) % 2 == 0) if w2 not in wale else ((i // 2 + w2) % 3 != 0)
            return tint(c, 1.1 if over else 0.6)
        return tint(c, 0.9)
    k.sheet(shell, cols_n, rows * 2, shell_col, double=False)
    # Stakes show wherever a weaver passes behind them.
    for s in range(stakes):
        a = 2 * math.pi * s / stakes
        k.tube([((rad(z) + 0.002) * math.cos(a), (rad(z) + 0.002) * math.sin(a), z) for z in (0.0, h * 0.5, h)],
               0.0075, 4, tint(WICKER_DARK, rnd.uniform(0.85, 1.05)), caps=False)
    # The inside: the same weave seen from behind, coarser, and the woven floor.
    def inner(i, j):
        z = z0 + j * hrow
        a = -2 * math.pi * i / stakes
        r = rad(z) - 0.016 - (0.006 if (i + j) % 2 else 0.0)
        return (r * math.cos(a), r * math.sin(a), min(z, h - 0.02))
    k.sheet(inner, stakes, rows, lambda i, j: tint(row_col[min(j, rows - 1)], (0.78 if (i + j) % 2 else 0.5) * (0.55 + 0.45 * j / rows)), double=False)
    k.lathe([(r0 - 0.02, 0.04), (0.3, 0.032), (0.15, 0.03), (0.0, 0.034)], sides=stakes,
            colour=lambda p, j: tint(WICKER, (0.5 if (p + j) % 2 else 0.36)))
    # Border and foot: three-rod plaits, like twisted rope.
    def ring(z, r, thick, sides, segs, turns, colour):
        pts = [(r * math.cos(2 * math.pi * s / segs), r * math.sin(2 * math.pi * s / segs), z) for s in range(segs + 1)]
        k.tube(pts, thick, sides, lambda i, j: tint(colour, 1.08 if j % 2 else 0.6), smooth=False, caps=False,
               twist=2 * math.pi * turns / segs, flat=0.85)
    ring(h, r1 + 0.004, 0.032, 6, 60, 10, WICKER)
    ring(0.03, r0 + 0.006, 0.02, 4, 30, 5, WILLOW_RED)
    # Handles: a twisted willow bow on each side, lashed where it enters the weave.
    for s in (-1, 1):
        pts = []
        for q in range(11):
            t = q / 10.0
            a = (t - 0.5) * 0.52 + (0.0 if s > 0 else math.pi)
            lift = math.sin(math.pi * t)
            r = r1 + 0.012 + 0.05 * lift
            pts.append((r * math.cos(a), r * math.sin(a), h - 0.075 + 0.115 * lift ** 0.7))
        k.tube(pts, 0.015, 5, lambda i, j: tint(WILLOW_RED, 1.1 if j % 2 else 0.62), smooth=False, twist=0.7)
        for e in (0, 10):
            k.tube([pts[e], Vector(pts[e]) + Vector((0, 0, 0.05))], 0.021, 5, tint(WICKER_DARK, 0.8))
    k.write(os.path.join(out, "Basket.bytes"))


def baler(out):
    """A hand box press: a slatted wooden box on a red steel frame, a ratchet bar and a
    crank on top, a part-pressed bale showing through the slats."""
    b = Builder()
    o = Vector((119.25, 51.2, 0))
    w, d, h = 0.9, 0.7, 1.05
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box(o + Vector((sx * w / 2, sz * d / 2, (h + 0.35) / 2)), (0.07, 0.07, h + 0.35), colour=RED)
    for z in (0.12, h):
        for sz in (-1, 1):
            b.box(o + Vector((0, sz * d / 2, z)), (w + 0.07, 0.06, 0.07), colour=RED)
        for sx in (-1, 1):
            b.box(o + Vector((sx * w / 2, 0, z)), (0.06, d + 0.07, 0.07), colour=RED)
    for k in range(7):  # slats
        z = 0.2 + k * 0.12
        for sz in (-1, 1):
            b.box(o + Vector((0, sz * (d / 2 + 0.01), z)), (w - 0.06, 0.025, 0.08), colour=WOOD if k % 2 else WOOD_DARK, jitter=0.004)
        for sx in (-1, 1):
            b.box(o + Vector((sx * (w / 2 + 0.01), 0, z)), (0.025, d - 0.06, 0.08), colour=WOOD if k % 2 else WOOD_DARK, jitter=0.004)
    b.box(o + Vector((0, 0, 0.45)), (w - 0.1, d - 0.1, 0.55), colour=BALE, jitter=0.01)  # the bale inside
    b.box(o + Vector((0, 0, h + 0.05)), (w - 0.08, d - 0.08, 0.05), colour=STEEL)        # platen
    b.box(o + Vector((0, 0, h + 0.33)), (w + 0.12, 0.1, 0.08), colour=RED)               # crossbar
    b.box(o + Vector((0, 0, h + 0.2)), (0.05, 0.05, 0.3), colour=STEEL)                  # screw
    b.beam(o + Vector((0, 0, h + 0.42)), o + Vector((0.32, 0.0, h + 0.42)), 0.035, STEEL)  # crank arm
    b.beam(o + Vector((0.32, 0, h + 0.42)), o + Vector((0.32, 0, h + 0.56)), 0.04, WOOD_DARK)  # handle
    b.write(os.path.join(out, "Baler.bytes"))


if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    basket(out); baler(out)

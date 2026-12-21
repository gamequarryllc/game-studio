"""The shearing camp (world art direction v1): wicker basket, hand baler and the wool truck,
in world metres at their spots by the left hoof.

Run headless:  python3 camp.py <out-dir>
Writes Basket.bytes (the dump point at 118, 52), Baler.bytes (a red-painted box press with a
crank, beside the basket) and Truck.bytes (an old flatbed parked at the camp's edge).
Vertex colour RGB is the albedo (sRGB), A the roughness; the Prop shader adds grain.
"""
import math, os, random, sys
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from props import Builder, WOOD, WOOD_DARK, GALV, BLACK

WICKER = (0.62, 0.47, 0.28, 0.9)
WICKER_DARK = (0.46, 0.33, 0.18, 0.9)
RED = (0.50, 0.12, 0.09, 0.6)
STEEL = (0.40, 0.41, 0.42, 0.45)
CAB = (0.26, 0.36, 0.30, 0.55)     # faded farm green
GLASS = (0.10, 0.12, 0.13, 0.15)
TYRE = (0.05, 0.05, 0.05, 0.85)
BALE = (0.78, 0.73, 0.62, 0.95)


def basket(out):
    """A round log basket, 0.9 m across and 0.55 m high, woven from upright stakes and
    horizontal rows that alternate in and out, with a thick rim and two rope handles."""
    b = Builder()
    cx, cz, r, h = 118.0, 52.0, 0.45, 0.55
    stakes = 28
    for k in range(stakes):
        a = k / stakes * 2 * math.pi
        p = Vector((cx + r * math.cos(a), cz + r * math.sin(a), 0))
        b.beam(p, p + Vector((0, 0, h)), 0.018, WICKER_DARK)
    rows = 14
    for row in range(rows):
        z = 0.03 + row * (h - 0.06) / rows
        for k in range(stakes):
            a0 = k / stakes * 2 * math.pi; a1 = (k + 1) / stakes * 2 * math.pi
            out_ = 0.012 if (k + row) % 2 == 0 else -0.004
            rr = r + out_
            p0 = Vector((cx + rr * math.cos(a0), cz + rr * math.sin(a0), z))
            p1 = Vector((cx + rr * math.cos(a1), cz + rr * math.sin(a1), z))
            b.beam(p0, p1, 0.032, WICKER if row % 3 else WICKER_DARK)
    for k in range(stakes):  # rim
        a0 = k / stakes * 2 * math.pi; a1 = (k + 1) / stakes * 2 * math.pi
        p0 = Vector((cx + (r + 0.01) * math.cos(a0), cz + (r + 0.01) * math.sin(a0), h))
        p1 = Vector((cx + (r + 0.01) * math.cos(a1), cz + (r + 0.01) * math.sin(a1), h))
        b.beam(p0, p1, 0.05, WICKER_DARK)
    for k in range(4): b.box((cx, cz, 0.015), (1.36 * r, 1.36 * r, 0.03), (0, 0, k * math.pi / 8), WICKER_DARK)  # base
    for s in (-1, 1):  # handles
        c = Vector((cx + s * (r + 0.02), cz, h - 0.06))
        for k in range(6):
            a0 = math.pi * k / 6; a1 = math.pi * (k + 1) / 6
            p0 = c + Vector((s * 0.05 * math.sin(a0), 0.09 * math.cos(a0), 0.07 * math.sin(a0)))
            p1 = c + Vector((s * 0.05 * math.sin(a1), 0.09 * math.cos(a1), 0.07 * math.sin(a1)))
            b.beam(p0, p1, 0.022, WICKER_DARK)
    b.write(os.path.join(out, "Basket.bytes"))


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


def truck(out):
    """An old flatbed, 5 m long, parked nose to the meadow at the camp's edge with two
    bales roped on the bed."""
    b = Builder()
    o = Vector((125.5, 46.5, 0))   # centre of the chassis
    yaw = math.radians(-20)
    f = Vector((math.cos(yaw), math.sin(yaw), 0)); s = Vector((-f.y, f.x, 0))
    rot = (0, 0, yaw)
    def at(fx, sx, z): return o + f * fx + s * sx + Vector((0, 0, z))
    b.box(at(0, 0, 0.55), (5.0, 1.0, 0.18), rot, BLACK)                    # chassis
    b.box(at(1.75, 0, 1.0), (1.5, 1.9, 0.75), rot, CAB)                    # bonnet and wings
    b.box(at(1.05, 0, 1.55), (1.1, 1.85, 1.15), rot, CAB)                  # cab
    b.box(at(1.62, 0, 1.75), (0.05, 1.6, 0.55), (0, math.radians(-12), yaw), GLASS)  # windscreen
    for sx in (-1, 1):
        b.box(at(1.05, sx * 0.93, 1.75), (0.8, 0.02, 0.45), rot, GLASS)      # side windows
        b.box(at(2.55, sx * 0.7, 0.95), (0.06, 0.25, 0.18), rot, (0.85, 0.82, 0.7, 0.2))  # lamps
    b.box(at(2.52, 0, 0.95), (0.06, 1.0, 0.45), rot, STEEL)                # grille
    b.box(at(2.6, 0, 0.62), (0.12, 2.0, 0.16), rot, STEEL)                 # bumper
    b.box(at(-1.1, 0, 0.78), (2.9, 2.1, 0.1), rot, WOOD_DARK)              # bed
    for sx in (-1, 1):
        b.box(at(-1.1, sx * 1.05, 0.95), (2.9, 0.06, 0.3), rot, WOOD)      # side boards
        for fx in (1.75, -2.0):
            c = at(fx, sx * 0.95, 0.42)
            for k in range(10):
                a0 = k / 10 * 2 * math.pi; a1 = (k + 1) / 10 * 2 * math.pi
                p0 = c + f * 0.42 * math.cos(a0) + Vector((0, 0, 0.42 * math.sin(a0)))
                p1 = c + f * 0.42 * math.cos(a1) + Vector((0, 0, 0.42 * math.sin(a1)))
                b.beam(p0, p1, 0.24, TYRE)
            b.box(c, (0.3, 0.26, 0.3), rot, STEEL)                          # hub
    b.box(at(-2.58, 0, 0.95), (0.06, 2.1, 0.3), rot, WOOD)                 # tailboard
    random.seed(4)
    for k, fx in enumerate((-0.4, -1.5)):
        b.box(at(fx, 0.1 * (k - 0.5), 1.18), (0.9, 1.4, 0.7), (0, 0, yaw + random.uniform(-0.1, 0.1)), BALE, jitter=0.02)
        b.box(at(fx, 0, 1.2), (0.03, 1.45, 0.74), rot, WOOD_DARK)          # rope
    b.write(os.path.join(out, "Truck.bytes"))


if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    basket(out); baler(out); truck(out)

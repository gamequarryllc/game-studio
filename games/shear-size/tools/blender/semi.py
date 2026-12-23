"""The wool semi, the third and biggest lorry: a forward-control tractor of about 1960 in
faded maroon with a cream bumper and wheels, and a tandem flatbed trailer of sawn oak on two
rolled beams. Our own design, built here from curves and numbers on lorry.py's kit: the cab
is the same coachbuilt cab, lifted over the engine, with an upright radiator in front of it.

Run headless:  python3 semi.py <out-dir>
Writes, for the game to put together:
  SemiTractor            cab, front, chassis, tanks and fifth wheel, without wheels
  SemiTrailer            bed, headboard, beams, legs and wings, without wheels or load
  SemiWheelF, SemiWheelR a front wheel and a rear pair, of the left side, the origin in the
                         middle of the axle's end and the axle along y; the right side is the
                         same mesh turned 180 degrees about z. The trailer's four pairs and the
                         tractor's two are all SemiWheelR
and prints where everything goes. The load is lorry.py's Bale.
Local axes as lorry.py: x forward, y to the left, z up, in metres; the wheels stand on z = 0.
The tractor's x = 0 is where the lorries' is (front axle at 1.70). The trailer has its own
axes, the origin on the ground under its king pin, so that it turns about its origin: it
goes at (KING, 0, 0) of the tractor. Vertex colours, the wear in A and the baked occlusion
in the normal's length are lorry.py's, for Materials/Lorry.
"""
import math, os, sys
import bpy
from mathutils import Vector, Matrix, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lorry as L
from lorry import Body, C, PAINT, IRON, CHROME, RUBBER, GLASS, TIMBER, CLOTH, LEAF
from lorry import BLACK, CREAM, STEEL, BRIGHT, TYRE, DARK, LENS, OAK, ASH, HESSIAN, ROPE, lerp, step, rrect, fillet
from campkit import tint, clamp

MAROON = (0.40, 0.185, 0.155)            # its green stays over the shader's test for black, its red under the one for cream
SHEET = (0.215, 0.235, 0.20)             # a folded wagon sheet, tarred canvas gone green-grey
V = Vector

GROW, WIDE = 1.15, 1.20                  # the lorry's wheel, this much bigger and wider
R, AXLE = 0.445 * GROW, 0.432 * GROW     # tyre radius, and the height the axle rolls at
PAIR = L.PAIR * WIDE
FRONT, FRONT_Y, REAR, REAR_Y = 1.70, 0.90, -1.10, 0.80
KING, PLATE = -0.85, 1.10                # the fifth wheel: where the trailer turns, and the height of its top
DX, DZ = 1.35, 0.52                      # where lorry.py's cab stands on this chassis
NOSE = DX + 1.04                         # the cab's front wall
TAIL = -1.92

# The trailer, in its own axes.
TF, TB, HALF, FLOOR = 1.05, -5.60, 1.10, 1.42
AXLES = (-3.80, -5.05)
LEGS = -1.62
FIRST, PER_ROW = 0.20, 8                 # the first bale's middle, and how many stand in a row


def G(b, rows, col, inside=None, out=None, closed=False, smooth=True, back=None):
    """A grid of points facing away from inside (or along out); back: a colour for its other side."""
    rows = [[V(p) for p in r] for r in rows]
    a = rows[0][0]; n = (rows[0][1] - a).cross(rows[1][0] - a)
    if n.length < 1e-9: n = (rows[0][2] - rows[0][1]).cross(rows[1][1] - rows[0][1])
    want = V(out) if out is not None else (rows[0][0] + rows[0][1] + rows[1][0]) / 3 - V(inside)
    flip = n.dot(want) < 0
    b.grid(rows, col, closed=closed, smooth=smooth, flip=flip)
    if back is not None: b.grid(rows, back, closed=closed, smooth=smooth, flip=not flip)


def poly(b, pts, col, out):
    """A flat face of any convex outline, seen from where out points."""
    pts = [V(p) for p in pts]
    n = (pts[1] - pts[0]).cross(pts[2] - pts[0])
    if n.dot(V(out)) < 0: pts.reverse()
    b.add(pts, [(0, i, i + 1) for i in range(1, len(pts) - 1)], col)


def drum(b, a, c, r, col, sides=10, dome=0.0, cap=None):
    """A tank or silencer from a to c, its ends a little domed."""
    a, c = V(a), V(c); d = c - a; h = d.length
    m = Matrix.Translation(a) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    e = dome
    prof = [(0, 0), (r * 0.62, e * 0.25), (r, e), (r, h - e), (r * 0.62, h - e * 0.25), (0, h)] if e else [(0, 0), (r, 0), (r, h), (0, h)]
    cols = [cap or col, cap or col, col, col, cap or col, cap or col] if e else [cap or col, col, col, cap or col]
    b.lathe(prof, (0, 0, 0), sides, cols, bool(e), m)


def arch(b, cx, y0, y1, a0, a1, n=12, r=None, lip=0.05, flat=None):
    """A mudguard round a wheel at cx: from angle a0 at the front over the top to a1. flat: a
    second axle further back, the guard running level between the two."""
    r = r or R + 0.09
    path = []
    A = [math.radians(lerp(a0, a1, k / n)) for k in range(n + 1)]
    for a in A:
        x = cx
        if flat is not None and a > math.pi / 2: x = flat
        path.append((x, a))
    if flat is not None:                                       # the level run between the crowns
        i = next(k for k, (_, a) in enumerate(path) if a > math.pi / 2)
        path[i:i] = [(lerp(cx, flat, t), math.pi / 2) for t in (0.0, 0.5, 1.0)]
    Y = [(y0, 0.0), (y1 - lip, -0.002), (y1 - 0.012, -0.018), (y1, -lip)]
    at = lambda x, a, y, d: V((x + (r + d) * math.cos(a), y, AXLE + (r + d) * math.sin(a)))
    rows = [[at(x, a, y, d) for y, d in Y] for x, a in path]
    G(b, rows, lambda i, j: C(BLACK, PAINT, (0.4, 0.55, 0.65, 0.95)[i]), inside=(cx if flat is None else (cx + flat) / 2, (y0 + y1) / 2, AXLE))
    G(b, [[at(x, a, y, d - 0.008) for y, d in (Y[0], Y[1], Y[3])] for x, a in path], C(BLACK, IRON, 0.3), out=(-math.cos(path[0][1]), 0, -math.sin(path[0][1])))
    b.tube([at(x, a, y1 - 0.002, -lip) for x, a in path], 0.011, 3, C(BLACK, PAINT, 0.9), True, spin=math.pi / 2)
    return at


def flap(b, x, y0, y1, z0, z1, sway=0.03):
    """A flap of old belting hung behind a wheel, seen from both sides."""
    ys = [lerp(y0, y1, k / 3) for k in range(4)]
    rows = [[V((x - sway * (j / 3) ** 1.5 - 0.008 * math.sin(i * 2 + j), y, lerp(z1, z0, j / 3))) for i, y in enumerate(ys)] for j in range(4)]
    G(b, rows, C(TYRE, RUBBER, 0.3), out=(1, 0, 0), back=C(TYRE, RUBBER, 0.25))


def spring(b, x, y, z, half, iron):
    pts = [V((x + half * t, y, z + 0.09 * t * t)) for t in (-1, -0.5, 0, 0.5, 1)]
    b.tube(pts, 0.034, 4, iron, False, flat=0.8, spin=math.pi / 4)
    b.tube([p + V((0, 0, -0.03)) for p in pts[1:4]], 0.032, 4, iron, False, flat=0.6, spin=math.pi / 4)
    b.box((x, y, z - 0.045), (0.10, 0.11, 0.12), colour=iron)
    for s in (-1, 1): b.box((x + s * half, y, z + 0.13), (0.05, 0.06, 0.14), colour=iron)      # the hangers


# ---- the tractor ---------------------------------------------------------------------------------
def cab(b):
    b.M = Matrix.Translation((DX, 0, DZ))
    L.cab_parts(b)
    # The apron under the screen: the cab's own walls run on down round the front, and rise
    # over the wings at the corners.
    ZA = 0.20
    def apron(u, z):
        p = L.cab(u, L.SILL); return (p[0], p[1], z)
    low = [(0.0, ZA), (0.32, ZA), (0.52, ZA), (0.63, ZA), (0.70, ZA + 0.01), (0.76, ZA + 0.06), (0.82, 0.33), (0.88, 0.41), (0.95, 0.50), (L.DOOR[0], 0.58)]
    top = [(L.DOOR[0], L.SILL), (0.88, L.SILL), (0.755, L.SILL), (0.63, L.SILL), (0.32, L.SILL), (0.0, L.SILL)]
    def side(s):
        b.skin(apron, low + top, grid=(0.125, 0.16), keep=lambda u, z: u < 1e-6 or z > L.SILL - 1e-6, wear=(0.0, 1.0, 0.5))
        # A swage pressed across the apron, and the headlamp in its pod.
        b.tube([V(apron(u, 0.345)) + V((0.004, 0, 0)) for u in (0.34, 0.5, 0.63, 0.72, 0.80)], 0.011, 3, C(L.TRIM, PAINT, 0.8), True, spin=math.pi / 2, up=(1, 0, 0))
        c = V((1.012, 0.575, 0.50))
        m = Matrix.Translation(c) @ Matrix.Rotation(math.pi / 2, 4, "Y")
        b.lathe([(0.118, -0.045), (0.128, -0.012), (0.126, 0.010)], (0, 0, 0), 12, lambda k, j: C(L.COAT, PAINT, (0.2, 0.6, 0.9)[k]), True, m)
        b.lathe([(0.126, 0.010), (0.122, 0.026), (0.102, 0.034)], (0, 0, 0), 12, C(BRIGHT, CHROME, 0.5), True, m)
        b.lathe([(0.104, 0.034), (0.062, 0.050), (0, 0.057)], (0, 0, 0), 12, lambda k, j: C(LENS, GLASS, (0.9, 0.25, 0)[k]), True, m)
        # A side lamp over it, and the trafficator's amber eye on the corner.
        p = V(apron(0.60, 0.57)); mm = Matrix.Translation(p) @ Matrix.Rotation(math.pi / 2, 4, "Y")
        b.lathe([(0.040, -0.01), (0.043, 0.012), (0.034, 0.018)], (0, 0, 0), 8, C(BRIGHT, CHROME, 0.5), True, mm)
        b.lathe([(0.034, 0.018), (0.02, 0.030), (0, 0.033)], (0, 0, 0), 8, C(LENS, GLASS, 0.3), True, mm)
        # Under the door the cab is open to the wheel: its floor and the arch's wall, in the dark.
        poly(b, [(-0.06, 0.0, L.SILL - 0.004), (1.0, 0.0, L.SILL - 0.004), (0.78, 0.84, L.SILL - 0.004), (-0.06, 0.84, L.SILL - 0.004)], C(DARK, IRON, 0.2), (0, 0, -1))
        poly(b, [(-0.20, 0.54, 0.02), (0.90, 0.54, 0.02), (0.90, 0.54, L.SILL), (-0.20, 0.54, L.SILL)], C(DARK, IRON, 0.25), (0, 1, 0))
        # The sill is a rolled edge, and a step hangs from it behind the wing.
        b.tube([V(L.cab(u, L.SILL)) + V((0, 0, -0.004)) for u in (L.DOOR[0], 1.37, L.DOOR[2], 1.84, 1.941, 2.3, L.CUTS[5])], 0.013, 3, C(L.COAT, PAINT, 0.85), True, spin=math.pi / 2)
    b.both(side)
    b.M = Matrix.Identity(4)
    # The upright radiator, standing proud of the cab from the bumper to the screen.
    X = NOSE
    def loop(d):
        r = max(0.02, 0.10 - d * 0.8)
        return rrect(-0.30 + d, 0.80 + d, 0.30 - d, 1.875 - d, [0.03, 0.03, r, r], 9.0, 4)
    rows = [[V((x, y, z)) for y, z in loop(d)] for x, d in ((X - 0.05, 0.0), (X + 0.070, 0.0), (X + 0.094, 0.010), (X + 0.094, 0.030), (X + 0.070, 0.040))]
    G(b, rows, lambda i, j: C(L.COAT, PAINT, 0.3) if j < 2 else C(BRIGHT, CHROME, (0, 0, 0.75, 0.6, 0.3)[j]), inside=(X, 0, 1.3), closed=True)
    poly(b, [(X + 0.066, -0.27, 0.83), (X + 0.066, 0.27, 0.83), (X + 0.066, 0.27, 1.84), (X + 0.066, -0.27, 1.84)], C(DARK, IRON, 0.2), (1, 0, 0))
    for k in range(9):                                         # the core's bars
        y = lerp(-0.232, 0.232, k / 8)
        b.tube([(X + 0.078, y, 0.845), (X + 0.078, y, 1.62)], 0.011, 4, C(STEEL, IRON, 0.75) if k % 2 else C(BRIGHT, CHROME, 0.4), True, caps=False, flat=0.7, up=(0, 1, 0), spin=math.pi / 4)
    poly(b, [(X + 0.082, -0.262, 1.625), (X + 0.082, 0.262, 1.625), (X + 0.082, 0.262, 1.78), (X + 0.082, 0.21, 1.836), (X + 0.082, -0.21, 1.836), (X + 0.082, -0.262, 1.78)], C(L.COAT, PAINT, 0.5), (1, 0, 0))
    b.tube([(X + 0.084, -0.262, 1.625), (X + 0.084, 0.262, 1.625)], 0.012, 3, C(BRIGHT, CHROME, 0.6), True, spin=math.pi / 2, up=(1, 0, 0))
    m = Matrix.Translation((X + 0.084, 0, 1.728)) @ Matrix.Rotation(math.pi / 2, 4, "Y")       # a round maker's plate, worn blank
    b.lathe([(0.074, 0), (0.070, 0.008), (0.058, 0.009), (0, 0.006)], (0, 0, 0), 12, lambda k, j: C(BRIGHT, CHROME, 0.5) if k < 2 else C(L.TRIM, PAINT, 0.5), True, m)
    b.lathe([(0.030, 0), (0.034, 0.016), (0.024, 0.030), (0, 0.040)], (X + 0.02, 0, 1.875), 8, C(BRIGHT, CHROME, 0.5))
    # The bumper, a bowed channel on two irons, with the plate on its face; a valance behind it.
    prof = [(0.0, -0.075), (0.050, -0.066), (0.040, -0.048), (0.040, 0.048), (0.050, 0.066), (0.0, 0.075), (-0.012, 0.069), (-0.012, -0.069)]
    rows = []
    ys = (1.09, 1.02, 0.88, 0.46, 0.0, -0.46, -0.88, -1.02, -1.09)
    for y in ys:
        f = abs(y) / 1.09; x = X + 0.20 - 0.05 * f * f - 0.07 * step(0.84, 1.0, f)
        rows.append([V((x + px, y, 0.63 + pz * (1.0 - 0.15 * step(0.9, 1, f)))) for px, pz in prof])
    b.grid(rows, lambda i, j: C(L.TRIM if j in (0, 1, 7, 8) else BLACK, PAINT, 0.95 if i in (1, 4) else 0.45 if i in (2, 3) else 0.6), closed=True)
    for j, fl in ((0, True), (8, False)):
        b.add(rows[j], [(0, i + 1, i + 2) if not fl else (0, i + 2, i + 1) for i in range(len(prof) - 2)], C(L.TRIM, PAINT, 0.7))
    for s in (-1, 1):                                          # an over-rider each side of the plate
        b.bbox((X + 0.265, s * 0.36, 0.63), (0.05, 0.05, 0.21), C(BRIGHT, CHROME, 0.6), 0.015)
    for s in (-1, 1): b.box((X + 0.09, s * 0.43, 0.64), (0.26, 0.06, 0.09), colour=C(STEEL, IRON, 0.5))
    L.plate(b, V((X + 0.250, 0.0, 0.63)), 1)
    b.tube(fillet([(X + 0.24, 0.62, 0.60), (X + 0.31, 0.62, 0.60), (X + 0.31, 0.62, 0.69), (X + 0.24, 0.62, 0.69)], 0.025, 1), 0.012, 4, C(STEEL, IRON, 0.8))   # a towing eye
    G(b, [[V((X - 0.02 - 0.10 * (y / 0.8) ** 2, y, z)) for y in (-0.84, -0.42, 0, 0.42, 0.84)] for z in (0.50, 0.735)], C(BLACK, PAINT, 0.4), out=(1, 0, 0), back=C(DARK, IRON, 0.3))
    # The firm's board over the screen.
    r = Matrix.Rotation(-0.16, 3, "Y"); c = V((DX + 0.74, 0, L.EAVE + DZ + 0.255))
    b.bbox(c, (0.028, 1.18, 0.235), C(L.TRIM, PAINT, 0.6), 0.006, r)
    for dy, dz, sy, sz in ((0, 0.118, 1.20, 0.022), (0, -0.118, 1.20, 0.022), (0.59, 0, 0.022, 0.24), (-0.59, 0, 0.022, 0.24)):
        b.bbox(c + r @ V((0.004, dy, dz)), (0.04, sy, sz), C(L.COAT, PAINT, 0.8), 0.005, r)
    for s in (-1, 1):
        b.tube([c + V((-0.005, s * 0.42, -0.115)), c + V((-0.15, s * 0.42, -0.165))], 0.011, 3, C(BLACK, PAINT, 0.7))
        b.box(c + V((0.0, s * 0.42, -0.135)), (0.03, 0.035, 0.06), colour=C(BLACK, PAINT, 0.7))
    L.write_on(b, "WUL", c + r @ V((0.0155, -0.235, -0.075)), 0.15, C(L.COAT, LEAF, 0.5), V((0, 1, 0)), r @ V((0, 0, 1)), thick=0.2)


def wings(b):
    def side(s):
        at = arch(b, FRONT, 0.54, 1.06, 14, 204, 13)
        # Stays from the frame, and the step on the back of the wing.
        for a in (150, 200): p = at(FRONT, math.radians(a), 0.60, -0.01); b.tube([(p.x, 0.44, 0.80), p], 0.012, 3, C(STEEL, IRON, 0.6), caps=False)
        b.bbox((FRONT - 0.80, 0.92, 0.60), (0.24, 0.26, 0.018), C(BLACK, IRON, 0.8), 0.005)
        for k in range(3): b.tube([(FRONT - 0.90, 0.84 + k * 0.08, 0.612), (FRONT - 0.70, 0.84 + k * 0.08, 0.612)], 0.010, 3, C(STEEL, IRON, 0.9), False, False, spin=math.pi / 2)
        for x in (FRONT - 0.90, FRONT - 0.70): b.tube([(x, 0.80, 0.60), (x, 0.80, 1.14)], 0.011, 3, C(STEEL, IRON, 0.6), caps=False)
        flap(b, FRONT - 0.585, 0.60, 1.04, 0.24, 0.50, 0.02)
        # The rear wing over the pair, on two stays, with the lamp on its tail.
        at = arch(b, REAR, 0.50, 1.085, -6, 186, 12)
        for a in (40, 140): p = at(REAR, math.radians(a), 0.56, -0.01); b.tube([(p.x, 0.44, 0.86), p], 0.012, 3, C(STEEL, IRON, 0.6), caps=False)
        flap(b, REAR - 0.60, 0.56, 1.06, 0.22, 0.46, 0.03)
        b.box((TAIL - 0.012, 0.74, 0.80), (0.03, 0.10, 0.11), colour=C(BLACK, IRON, 0.7))
        b.lathe([(0.034, 0), (0.031, 0.012), (0, 0.018)], (TAIL - 0.027, 0.74, 0.80), 6, C((0.45, 0.05, 0.03), GLASS, 0.4), True, Matrix.Rotation(-math.pi / 2, 4, "Y"))
    b.both(side)


def EXHAUST(): return (-0.36, -1.04, 0.47)


def chassis(b):
    iron = C(STEEL, IRON, 0.5); black = C(BLACK, IRON, 0.5)
    x0, x1 = TAIL + 0.02, NOSE - 0.02
    def side(s):
        # The frame: a channel, open inwards.
        for z, h, w in ((0.92, 0.012, 0.075), (0.70, 0.012, 0.075)): b.box(((x0 + x1) / 2, 0.405, z - h / 2 * (1 if z > 0.8 else -1)), (x1 - x0, w, h), colour=C(BLACK, IRON, 0.75))
        b.box(((x0 + x1) / 2, 0.437, 0.81), (x1 - x0, 0.012, 0.22), colour=black)
        for x in (-1.55, -0.55, 0.20, 0.95):
            for z in (0.76, 0.86): b.bolt((x, 0.444, z), (0, 1, 0), 0.013, 0.008)
        spring(b, FRONT, 0.52, 0.56, 0.48, iron); spring(b, REAR, 0.50, 0.60, 0.56, iron)
    b.both(side)
    for x in (x0 + 0.03, -0.35, 0.55, 1.10): b.box((x, 0, 0.81), (0.07, 0.80, 0.16), colour=iron)
    b.box((x0 - 0.01, 0, 0.81), (0.03, 1.5, 0.20), colour=C(BLACK, IRON, 0.7))                  # the tail's cross-member
    b.tube([(x0 - 0.03, 0, 0.74), (x0 - 0.10, 0, 0.74)], 0.03, 6, iron)                         # and a towing jaw
    # Axles, the banjo, the propeller shaft, the engine and gearbox in the dark under the cab.
    b.tube([(FRONT, -0.84, AXLE - 0.02), (FRONT, 0.84, AXLE - 0.02)], 0.045, 5, iron, caps=False)
    b.tube([(REAR, -0.90, AXLE), (REAR, 0.90, AXLE)], 0.065, 6, iron, caps=False)
    b.blob((REAR, 0, AXLE), (0.21, 0.19, 0.21), iron, sides=8, rings=5)
    b.tube([(REAR + 0.1, 0, AXLE + 0.03), (0.75, 0, 0.66)], 0.04, 5, iron, caps=False)
    b.box((1.72, 0, 0.74), (1.25, 0.50, 0.60), colour=C(DARK, IRON, 0.4))
    b.box((0.92, 0, 0.66), (0.40, 0.30, 0.30), colour=C(DARK, IRON, 0.4))
    b.box((1.75, 0, 0.42), (0.55, 0.30, 0.12), colour=C(DARK, IRON, 0.5))                       # the sump
    # The diesel tank on the left on two brackets, strapped, with its cap; a battery box behind it.
    tank = C(BLACK, PAINT, 0.55)
    drum(b, (0.26, 0.77, 0.70), (1.20, 0.77, 0.70), 0.275, tank, 12, 0.05, C(BLACK, PAINT, 0.7))
    for x in (0.47, 0.99):
        m = Matrix.Translation((x - 0.025, 0.77, 0.70)) @ Matrix.Rotation(math.pi / 2, 4, "Y")
        b.lathe([(0.283, 0), (0.283, 0.05)], (0, 0, 0), 12, C(STEEL, IRON, 0.8), True, m)
        b.box((x, 0.56, 0.60), (0.05, 0.26, 0.05), colour=iron)
    b.lathe([(0.040, 0), (0.043, 0.03), (0.030, 0.036), (0, 0.040)], (1.02, 0.86, 0.955), 8, C(BRIGHT, CHROME, 0.4))
    b.bbox((-0.12, 0.74, 0.73), (0.46, 0.36, 0.30), C(BLACK, PAINT, 0.6), 0.012)
    b.box((-0.12, 0.925, 0.75), (0.38, 0.012, 0.20), colour=C(BLACK, PAINT, 0.8))
    b.box((-0.12, 0.935, 0.83), (0.06, 0.012, 0.04), colour=C(BRIGHT, CHROME, 0.4))
    b.box((-0.12, 0.52, 0.86), (0.05, 0.12, 0.05), colour=iron)
    # On the right two air reservoirs, the silencer under them and the pipe out before the wheel.
    for z, x in ((0.86, 0.22), (0.86, 0.22)): drum(b, (x, -0.70, z), (x + 0.86, -0.70, z), 0.115, C(BLACK, PAINT, 0.6), 8, 0.03)
    drum(b, (0.28, -0.90, 0.80), (1.02, -0.90, 0.80), 0.10, C(BLACK, PAINT, 0.6), 8, 0.03)
    for x in (0.38, 0.92): b.box((x, -0.70, 0.985), (0.035, 0.50, 0.012), colour=iron); b.box((x, -0.52, 0.94), (0.035, 0.12, 0.10), colour=iron)
    rust = C((0.24, 0.13, 0.08), IRON, 0.1)
    drum(b, (0.30, -0.66, 0.56), (1.0, -0.66, 0.56), 0.095, rust, 8, 0.03)
    b.tube([(1.5, -0.3, 0.50), (1.0, -0.66, 0.56)], 0.028, 5, rust, caps=False)
    b.tube(fillet([(0.30, -0.66, 0.56), (-0.10, -0.66, 0.55), (-0.30, -0.80, 0.50), EXHAUST()], 0.10, 2), 0.028, 5, rust)


def fifth_wheel(b):
    """The turntable: a greasy plate cut with a vee for the pin, rocking on two trunnions,
    and two ramps for the trailer to ride up."""
    grease = C((0.075, 0.07, 0.062), IRON, 0.15); iron = C(STEEL, IRON, 0.6)
    b.box((KING, 0, 0.932), (0.86, 0.95, 0.024), colour=C(BLACK, IRON, 0.7))
    for s in (-1, 1):
        b.box((KING, s * 0.33, 0.995), (0.26, 0.07, 0.10), colour=iron)
        b.tube([(KING, s * 0.28, 1.01), (KING, s * 0.40, 1.01)], 0.035, 6, iron)
        b.beam((KING - 0.43, s * 0.30, 1.085), (TAIL + 0.04, s * 0.30, 0.93), 0.11, 0.022, colour=C(STEEL, IRON, 0.85), jitter=0)
    rad, t = 0.43, 0.045; n = 9
    half = [(rad * math.cos(a), rad * math.sin(a)) for a in [math.pi * k / n * 0.90 for k in range(n + 1)]] + [(-0.47, 0.13), (-0.47, 0.07), (-0.02, 0.0)]
    for s in (1, -1):
        top = [V((KING + x, s * y, PLATE)) for x, y in half]; low = [p - V((0, 0, t)) for p in top]
        fan = [V((KING + 0.20, 0, PLATE))] + top
        fs = [(0, i, i + 1) for i in range(1, len(top))]
        b.add(fan, fs if s > 0 else [f[::-1] for f in fs], [grease] + [C((0.11, 0.10, 0.09), IRON, 0.7 if i <= n else 0.9) for i in range(len(top))])
        m = len(top)
        fs = [(i, m + i, m + i + 1, i + 1) for i in range(m - 1)]
        b.add(top + low, fs if s < 0 else [f[::-1] for f in fs], C(STEEL, IRON, 0.8))
    b.tube([(KING - 0.10, 0.50, 1.07), (KING - 0.10, 0.62, 1.07), (KING - 0.16, 0.66, 1.07)], 0.012, 4, iron)        # the release handle


def rack(b):
    """Behind the cab: a guard of bent tube with the spare wheel chained to it and the two air
    lines hung up."""
    tubec = C(BLACK, PAINT, 0.7)
    x = DX - 0.20
    hoop = fillet([(x, -0.60, 0.92), (x, -0.60, 2.10), (x, 0.60, 2.10), (x, 0.60, 0.92)], 0.12, 3)
    b.tube(hoop, 0.022, 5, tubec, caps=False)
    for z in (1.12, 1.98): b.tube([(x, -0.60, z), (x, 0.60, z)], 0.018, 4, tubec, caps=False)
    for s in (-1, 1): b.tube([(x, s * 0.60, 1.55), (x - 0.42, s * 0.44, 0.93)], 0.016, 4, tubec, caps=False)
    # The spare: tyre, rim and disc, its face to the trailer.
    c = V((x - 0.15, 0, 1.56)); m = Matrix.Translation(c) @ Matrix.Rotation(-math.pi / 2, 4, "Y")
    w = 0.114
    b.lathe([(0.29, w * 0.8), (0.39, w), (0.48, w * 0.9), (R, w * 0.45), (R, -w * 0.45), (0.48, -w * 0.9), (0.39, -w), (0.29, -w * 0.8)][::-1], (0, 0, 0), 14,
            lambda k, j: C(TYRE, RUBBER, (0.3, 0.6, 0.5, 0.8, 0.8, 0.5, 0.6, 0.3)[k]), True, m)
    b.lathe([(0.30, w * 0.75), (0.27, w * 0.35), (0.12, w * 0.55), (0.10, w * 0.25), (0.0, w * 0.2)], (0, 0, 0), 14, lambda k, j: C(CREAM, PAINT, (0.9, 0.4, 0.8, 0.6, 0.5)[k]), True, m)
    for k in range(6):
        a = math.pi * 2 * k / 6; b.bolt(m @ V((0.19 * math.cos(a), 0.19 * math.sin(a), w * 0.42)), (-1, 0, 0), 0.016, 0.02)
    b.tube([(x, -0.2, 1.98), (x - 0.27, -0.12, 1.90), (x - 0.27, 0.12, 1.90), (x, 0.2, 1.98)], 0.009, 3, C(STEEL, IRON, 0.5), caps=False)   # its chain
    # Air lines: from the cab's back in a loop to their dummy couplings on the guard.
    for s, drop in ((-1, 0.0), (1, 0.05)):
        y = s * 0.44
        pts = [V((DX - 0.06, y, 1.72)), V((DX - 0.13, y, 1.66)), V((DX - 0.17, y * 1.08, 1.40 - drop)), V((DX - 0.19, y * 1.15, 1.22 - drop)), V((DX - 0.20, y * 1.22, 1.32)), V((x, y * 1.36, 1.52))]
        b.tube(L.spline(pts, 2), 0.013, 3, C(DARK, RUBBER, 0.5), True)
        b.box((x, y * 1.36, 1.52), (0.05, 0.04, 0.04), colour=C(BRIGHT, CHROME, 0.4))


def tractor():
    b = Body(41); last = 0
    for name, fn in (("cab", cab), ("wings", wings), ("chassis", chassis), ("fifth wheel", fifth_wheel), ("rack", rack)):
        fn(b); print(f"[semi] SemiTractor {name}: {len(b.T) - last} tris"); last = len(b.T)
    return b


# ---- the trailer -----------------------------------------------------------------------------------
BEAM_Y = 0.47


def frame(b):
    iron = C(STEEL, IRON, 0.5); black = C(BLACK, IRON, 0.55); paint = lambda w=0.6: C(L.COAT, PAINT, w)
    x0, x1 = TB + 0.10, TF - 0.08; mid = (x0 + x1) / 2; n = x1 - x0
    def side(s):
        # A rolled joist: web and two flanges.
        b.box((mid, BEAM_Y, 1.24), (n, 0.012, 0.236), colour=black)
        for z in (1.118, 1.362): b.box((mid, BEAM_Y, z), (n, 0.13, 0.014), colour=C(BLACK, IRON, 0.8))
        # The rave: a channel down the edge of the bed, with rope hooks under it.
        b.bbox((((TB + TF) / 2), HALF - 0.03, 1.37), (TF - TB, 0.06, 0.105), paint(0.7), 0.008)
        k = 0; x = TF - 0.34
        while x > TB + 0.2:
            b.tube(fillet([(x, HALF - 0.03, 1.33), (x, HALF + 0.02, 1.285), (x, HALF + 0.045, 1.30), (x, HALF + 0.045, 1.345)], 0.02, 1), 0.008, 3, C(STEEL, IRON, 0.8)); x -= 0.62; k += 1
        # Outriggers under the rave, flared to the beam.
        for x in XB:
            poly(b, [(x, BEAM_Y + 0.006, 1.355), (x, HALF - 0.06, 1.355), (x, HALF - 0.06, 1.30), (x, BEAM_Y + 0.006, 1.19)], black, (1, 0, 0))
            poly(b, [(x, BEAM_Y + 0.006, 1.355), (x, HALF - 0.06, 1.355), (x, HALF - 0.06, 1.30), (x, BEAM_Y + 0.006, 1.19)], black, (-1, 0, 0))
            b.box((x, (BEAM_Y + HALF - 0.06) / 2 + 0.003, 1.362), (0.06, HALF - 0.06 - BEAM_Y - 0.006, 0.014), colour=C(BLACK, IRON, 0.8))
    XB = [TF - 0.12 - 0.553 * k for k in range(12)]
    b.both(side)
    for x in XB: b.box((x, 0, 1.33), (0.05, 2 * BEAM_Y, 0.07), colour=black)                    # cross-members between the beams
    b.bbox((TB + 0.03, 0, 1.37), (0.06, 2 * HALF - 0.12, 0.105), paint(0.75), 0.008)
    b.bbox((TF - 0.03, 0, 1.37), (0.06, 2 * HALF - 0.12, 0.105), paint(0.6), 0.008)
    # The rubbing plate and the king pin.
    b.box((0.08, 0, PLATE + 0.006), (1.30, 1.06, 0.012), colour=C((0.10, 0.095, 0.085), IRON, 0.3))
    b.tube([(0, 0, PLATE), (0, 0, PLATE - 0.09)], 0.045, 6, iron)
    # Bracing under the neck.
    for s in (-1, 1): b.tube([(0.72, s * BEAM_Y, 1.13), (-0.55, -s * BEAM_Y, 1.13)], 0.016, 3, iron, caps=False)


def deck(b):
    rng = b.rng; n = 9; w = (2 * HALF - 0.12) / n
    for k in range(n):
        y = -HALF + 0.06 + w * (k + 0.5); e = rng.uniform(-0.012, 0.012)
        b.board((TF - 0.065 + e, y, FLOOR - 0.019), (TB + 0.065 + e, y, FLOOR - 0.019 + rng.uniform(-0.003, 0.003)), w - rng.uniform(0.005, 0.012), 0.038, tint((*OAK, 1), rng.uniform(0.82, 1.15))[:3], 0.0, nl=3)
    # The headboard: boards on four irons, strapped, with a capping.
    iron = C(BLACK, IRON, 0.7); x = TF - 0.03; top = 1.22
    for s in (-1, 1):
        for y in (0.40, 1.02): b.box((x + 0.035, s * y, FLOOR + top / 2 - 0.05), (0.05, 0.065, top + 0.10), colour=C(L.COAT, PAINT, 0.7))
        b.tube([(x + 0.06, s * 0.40, FLOOR + top - 0.25), (x + 0.06 + 0.02, s * 0.40, 1.34)], 0.014, 3, iron, caps=False)
    for k in range(6):
        z = FLOOR + 0.105 + k * 0.193
        b.board((x - 0.012, -HALF + 0.05 + rng.uniform(-0.012, 0.012), z), (x - 0.012, HALF - 0.05 + rng.uniform(-0.012, 0.012), z + rng.uniform(-0.004, 0.004)), 0.03, 0.187 - rng.uniform(0.0, 0.01), tint((*OAK, 1), rng.uniform(0.8, 1.15))[:3], 0.5, nl=2)
    b.bbox((x + 0.01, 0, FLOOR + top + 0.02), (0.09, 2 * HALF - 0.04, 0.04), C(L.COAT, PAINT, 0.85), 0.008)
    for s in (-1, 1):
        for y in (0.40, 1.02):
            for z in (0.20, 0.60, 1.0): b.bolt((x - 0.028, s * y, FLOOR + z), (-1, 0, 0), 0.014, 0.008)
    # Chock rails: a low kerb of oak bolted along both edges, so nothing slides off.
    for s in (-1, 1):
        b.board((TF - 0.08, s * (HALF - 0.035), FLOOR + 0.03), (TB + 0.02, s * (HALF - 0.035), FLOOR + 0.03), 0.06, 0.062, tint((*OAK, 1), 0.9)[:3], 0.0, nl=3)
        for k in range(8): b.bolt((TF - 0.5 - k * 0.8, s * (HALF - 0.035), FLOOR + 0.062), (0, 0, 1), 0.013, 0.008)
    # Against the headboard: the wagon sheet folded, and a coil of rope thrown on it.
    def sheet(i, j):
        u, v = i / 6, j / 4
        z = 0.04 + 0.17 * math.sin(math.pi * clamp(v * 1.08)) ** 0.5 * (0.85 + 0.15 * math.sin(u * 9.0) + 0.1 * noise.noise(V((u * 4, v * 3, 2.0))))
        if j == 0 or j == 4: z = 0.0
        return (TF - 0.09 - 0.30 * v - 0.02 * math.sin(u * 7), lerp(-0.74, 0.70, u) + 0.03 * math.sin(v * 5 + u * 3), FLOOR + z)
    s0 = len(b.C)
    b.sheet(sheet, 6, 4, C(SHEET, CLOTH, 0.5), double=False)
    for i in range(s0, len(b.C)):
        p = V(b.P[i]); k = 1.0 + 0.25 * noise.noise(p * 5.0) - 0.25 * (math.sin(p.y * 17.0) > 0.92)
        b.C[i] = C(tint((*SHEET, 1), k)[:3], CLOTH, 0.5)
    for s in (-1, 1): poly(b, [sheet(0 if s < 0 else 6, j) for j in range(5)], C(tint((*SHEET, 1), 0.7)[:3], CLOTH, 0.3), (0, s, 0))
    for k in range(3):
        c = V((TF - 0.24, 0.12, FLOOR + 0.215 + k * 0.026)); r = 0.13 - 0.012 * k
        ring = [c + V((r * math.cos(a) * 0.9, r * math.sin(a) * 1.25, 0.012 * math.sin(a * 2 + k))) for a in [2 * math.pi * q / 9 + k for q in range(10)]]
        b.tube(ring, 0.015, 4, C(tint((*ROPE, 1), 0.85 + 0.1 * k)[:3], CLOTH, 0.3), True, caps=False)


def running_gear(b):
    iron = C(STEEL, IRON, 0.5); black = C(BLACK, IRON, 0.6)
    a0, a1 = AXLES; mid = (a0 + a1) / 2
    for x in AXLES:
        b.tube([(x, -0.90, AXLE), (x, 0.90, AXLE)], 0.065, 6, iron, caps=False)
    def side(s):
        # Two springs to a side, hung from the beam, with a rocking beam between their inner ends.
        for x in AXLES: spring(b, x, BEAM_Y, 0.61, 0.46, iron)
        for x in (a0 + 0.46, mid, a1 - 0.46): b.box((x, BEAM_Y, 0.93), (0.07, 0.07, 0.37), colour=black)
        b.box((mid, BEAM_Y, 0.76), (0.50, 0.05, 0.07), colour=iron)
        b.tube([(mid, BEAM_Y - 0.06, 0.78), (mid, BEAM_Y + 0.06, 0.78)], 0.03, 6, iron)
        # One long wing over both wheels, on three stays, a flap behind.
        at = arch(b, a0, 0.50, 1.085, -4, 184, 12, flat=a1)
        for x in (a0 - 0.2, mid, a1 + 0.2): b.tube([(x, BEAM_Y, 1.14), (x, 0.60, AXLE + R + 0.078)], 0.012, 3, iron, caps=False)
        flap(b, a1 - 0.61, 0.56, 1.06, 0.22, 0.47, 0.03)
        # The landing leg: a tube in a tube with a pair of small iron wheels, wound up.
        x = LEGS; y = 0.66
        b.box((x, y, 0.84), (0.10, 0.10, 0.55), colour=C(L.COAT, PAINT, 0.7))
        b.box((x, y, 0.47), (0.075, 0.075, 0.26), colour=iron)
        b.tube([(x, y - 0.10, 0.31), (x, y + 0.10, 0.31)], 0.018, 4, iron)
        for dy in (-0.075, 0.075):
            m = Matrix.Translation((x, y + dy, 0.31)) @ Matrix.Rotation(-math.pi / 2, 4, "X")
            b.lathe([(0.0, -0.022), (0.05, -0.022), (0.115, -0.028), (0.125, -0.028), (0.125, 0.028), (0.115, 0.028), (0.05, 0.022), (0.0, 0.022)], (0, 0, 0), 10, C(STEEL, IRON, 0.75), False, m)
        b.tube([(x, y, 0.62), (x + 0.62, BEAM_Y, 1.12)], 0.016, 3, iron, caps=False)
        b.tube([(x, y, 0.62), (x - 0.62, BEAM_Y, 1.12)], 0.016, 3, iron, caps=False)
        b.box((x, (y + BEAM_Y) / 2, 1.09), (0.10, y - BEAM_Y + 0.10, 0.04), colour=black)
        # Lamps and a reflector on the tail.
        b.box((TB - 0.012, 0.86, 1.25), (0.03, 0.16, 0.10), colour=C(BLACK, IRON, 0.7))
        for dy, col in ((-0.035, (0.45, 0.05, 0.03)), (0.04, (0.55, 0.30, 0.05))):
            b.lathe([(0.034, 0), (0.031, 0.012), (0, 0.018)], (TB - 0.027, 0.86 + dy, 1.25), 6, C(col, GLASS, 0.4), True, Matrix.Rotation(-math.pi / 2, 4, "Y"))
        b.box((TB + 0.02, 0.86, 1.31), (0.04, 0.05, 0.05), colour=black)
    b.both(side)
    b.tube([(LEGS, -0.60, 0.92), (LEGS, 0.60, 0.92)], 0.018, 4, iron, caps=False)                # the shaft that winds both legs
    b.tube([(LEGS, -0.60, 0.70), (LEGS, 0.60, 1.02)], 0.014, 3, iron, caps=False)
    b.tube(fillet([(LEGS, 0.71, 0.92), (LEGS, 0.84, 0.92), (LEGS, 0.84, 0.76), (LEGS, 0.96, 0.76)], 0.02, 1), 0.012, 4, iron)   # and its handle
    # The spare, slung flat in a cradle under the beams.
    c = V((-2.52, 0, 0.985)); w = 0.114
    b.lathe([(0.29, w * 0.8), (0.39, w), (0.48, w * 0.9), (R, w * 0.45), (R, -w * 0.45), (0.48, -w * 0.9), (0.39, -w), (0.29, -w * 0.8)][::-1], c, 14,
            lambda k, j: C(TYRE, RUBBER, (0.3, 0.6, 0.5, 0.8, 0.8, 0.5, 0.6, 0.3)[k]))
    b.lathe([(0.0, -w * 0.3), (0.12, -w * 0.5), (0.27, -w * 0.35), (0.30, -w * 0.75)], c, 14, lambda k, j: C(CREAM, PAINT, (0.5, 0.7, 0.4, 0.9)[k]))
    for x in (-0.36, 0.36):
        b.tube(fillet([(c.x + x, -BEAM_Y, 1.11), (c.x + x, -BEAM_Y, 0.855), (c.x + x, BEAM_Y, 0.855), (c.x + x, BEAM_Y, 1.11)], 0.04, 1), 0.016, 4, iron, caps=False)
    # The plate, and a board for the lamps' wires.
    b.box((TB + 0.01, 0, 1.25), (0.03, 2 * HALF - 0.16, 0.14), colour=C(BLACK, IRON, 0.7))
    L.plate(b, V((TB - 0.012, -0.36, 1.25)), -1)


def trailer():
    b = Body(43); last = 0
    for name, fn in (("frame", frame), ("deck", deck), ("running gear", running_gear)):
        fn(b); print(f"[semi] SemiTrailer {name}: {len(b.T) - last} tris"); last = len(b.T)
    return b


def wheels():
    F, B = Body(11), Body(12)
    for b in (F, B): b.M = Matrix.Diagonal((GROW, WIDE, GROW, 1))
    L.wheel(F, 0, 0.028); L.wheel(B, L.PAIR, -0.045)
    # The pair's inner wheel shows from behind a trailer, so it is as round as the outer one.
    w = L.WY / 2; c = V((0, -L.PAIR, 0)); n = L.SEG
    rows = [[c + V((r * math.cos(2 * math.pi * k / n), o, r * math.sin(2 * math.pi * k / n))) for k in range(n)] for r, o in ((L.R, w * 0.8), (L.R, -w * 0.62), (0.415, -w * 0.95), (0.34, -w * 1.05), (0.262, -w * 0.7))]
    B.grid(rows, lambda i, j: C(TYRE, RUBBER, (0.6, 0.75, 0.4, 0.7, 0.2)[j]), closed=True)
    m = Matrix.Translation(c) @ Matrix.Rotation(math.pi / 2, 4, "X")
    B.lathe([(0.275, w * 0.7), (0.24, w * 0.35), (0.20, w * 0.42), (0.09, w * 0.5), (0, w * 0.62)], (0, 0, 0), n, lambda k, j: C(STEEL, IRON, (0.7, 0.2, 0.4, 0.5, 0.6)[k]), True, m)
    for b in (F, B): b.M = Matrix.Identity(4)
    return F, B


def fitted(w, x, y, side, at=Matrix.Identity(4)):
    m = at @ Matrix.Translation((x, side * y, AXLE)) @ Matrix.Rotation(0 if side > 0 else math.pi, 4, "Z")
    return [m @ V(p) for p in w.P], w.T


def bounds(b): return [(round(min(p[i] for p in b.P), 2), round(max(p[i] for p in b.P), 2)) for i in range(3)]


def main():
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    L.COAT, L.TRIM, L.KEPT = MAROON, CREAM, 0.7
    write = lambda b, name: b.write(os.path.join(out, name + ".bytes"), "semi")
    F, B = wheels()
    t, r = tractor(), trailer()
    hitch = Matrix.Translation((KING, 0, 0)); back = hitch.inverted()
    tw = [fitted(F, FRONT, FRONT_Y, s) for s in (1, -1)] + [fitted(B, REAR, REAR_Y, s) for s in (1, -1)]
    rw = [fitted(B, x, REAR_Y, s) for x in AXLES for s in (1, -1)]
    tb, rb = (list(t.P), list(t.T)), (list(r.P), list(r.T))
    L.shade(t, tw + [([hitch @ V(p) for p in rb[0]], rb[1])])
    L.shade(r, rw + [([back @ V(p) for p in tb[0]], tb[1])])
    nt, nr = write(t, "SemiTractor"), write(r, "SemiTrailer")
    for w, x, y, nm in ((F, FRONT, FRONT_Y, "SemiWheelF"), (B, REAR, REAR_Y, "SemiWheelR")):
        at = Matrix.Translation((x, y, AXLE))
        L.shade(w, [tb], [at @ Matrix.Rotation(math.radians(a), 4, "Y") for a in range(0, 360, 45)])
        w.N = [tuple(V(n) * (1 + 2 / V(n).length)) for n in w.N]                                 # the mark of what rolls
    nf, nb = write(F, "SemiWheelF"), write(B, "SemiWheelR")
    xs = [round(FIRST - L.PITCH * k, 2) for k in range(PER_ROW)]
    print(f"[semi] SemiTractor: front axle ({FRONT}, +-{FRONT_Y}, {AXLE:.3f}), rear axle ({REAR}, +-{REAR_Y}, {AXLE:.3f}), tyre radius {R:.3f} (rolling {AXLE:.3f}); "
          f"fifth wheel at ({KING}, 0, {PLATE}); frame tail {TAIL}; exhaust {EXHAUST()}, headlamps ({NOSE + 0.03:.2f}, +-0.575, {0.50 + DZ:.2f}), tail lamps ({TAIL - 0.045:.3f}, +-0.74, 0.80); "
          f"cab glass is lorry.py's moved by ({DX}, 0, {DZ}); bounds {bounds(t)}")
    print(f"[semi] SemiTrailer (origin under the king pin, at ({KING}, 0, 0) of the tractor): axles at x {list(AXLES)}, +-{REAR_Y}, {AXLE:.3f}; "
          f"bed floor {FLOOR}, x {TB} to {TF}, inside to {TF - 0.06 - 0.03:.2f} at the headboard (sheet and rope lie to x = 0.62), half width {HALF - 0.07:.2f} between the chock rails, {HALF} over all; headboard top {FLOOR + 1.26:.2f}; "
          f"bales at x {xs} ({[round(x + KING, 2) for x in xs]} in the tractor's axes), z {FLOOR}, {FLOOR + L.BALE[2]:.2f}, ...; tail lamps ({TB - 0.045:.3f}, +-0.86, 1.25); landing legs at x {LEGS}; bounds {bounds(r)}")
    total = nt + nr + nf + nb
    print(f"[semi] triangles: {total} in the four meshes, {nt + nr + 2 * nf + 6 * nb} as it stands with two front wheels and six pairs")


if __name__ == "__main__":
    main()

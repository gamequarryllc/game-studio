"""The balers that follow the wooden hand press (press.py, tier 1), for Materials/Prop with a
low grain (they are steel): the wood grain of the camp's timber would streak them.

Run headless:  python3 balers.py <out-dir>
  Baler2, Baler2Ram   tier 2, a steel screw press of the 1950s: a riveted chamber between two
                      channel columns, the screw turned by a flat belt from a hopper-cooled
                      stationary engine on the same skids. The ram is the platen and its screw.
  Baler3, Baler3Ram   tier 3, a horizontal hydraulic baler: ribbed plate chamber under a feed
                      hopper, a ram carriage pushed by a long cylinder, a guillotine door and a
                      roller chute at the dock end, power pack and control box in front.
                      The ram is the carriage with its platen and the bright piston rod.
Local axes are those of the press's place in the game (WoolLine's "Baler" transform): the
origin on the ground where the wool falls in, +y the way the belt travels (it arrives from
-y), -x toward the dock, +x free; z up, metres. Blender (X, Y, Z) = Unity (x, z, y).
Each ram has its own origin (see TIERS) and slides between ram_rest and ram_end.
Vertex colour RGB is the sRGB albedo, A the roughness; paint, rust, bolts and the baked
occlusion are the press's and the wool line's own (press.py, woolline.py).
"""
import math, os, sys
import bpy
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from campkit import Kit, tint, mix, ground, clamp
from press import rusty, bolt, rod, lock, n3, step, occlude, hidden, WOOL, WOOL_GREASE, DUST
from woolline import metal, extrude, rivet, bar, plate, cast, turned, disc, rect, stick, streak, GREASE, TIN

V = Vector
GREEN = (0.245, 0.37, 0.265, 0.58)        # machine enamel, twenty years in a shed doorway
ENGINE = (0.14, 0.235, 0.17, 0.5)       # the engine maker's darker green, oily
BLUE = (0.19, 0.315, 0.43, 0.52)        # the big baler's works blue
YELLOW = (0.74, 0.57, 0.10, 0.6)         # guards and what moves
BLACK = (0.07, 0.07, 0.068, 0.6)
GREY = (0.40, 0.42, 0.41, 0.5)           # hammer-finish switchgear
BRIGHT = (0.56, 0.56, 0.54, 0.28)        # steel kept bright by sliding
BELT = (0.20, 0.155, 0.11, 0.9)          # an old leather belt
BRASS = (0.56, 0.44, 0.20, 0.4)
INSIDE = (0.085, 0.075, 0.06, 0.85)      # polished dark by wool grease
HOSE = (0.06, 0.06, 0.058, 0.7)

TIERS = {
    2: dict(body="Baler2", ram="Baler2Ram", ram_rest=(0.0, 0.0, 1.50), ram_end=(0.0, 0.0, 0.72), budget=5000, ram_budget=400,
            mouth=(0.0, 0.0, 1.63), out=(0.0, 0.46, 0.30)),
    3: dict(body="Baler3", ram="Baler3Ram", ram_rest=(0.92, 0.0, 0.36), ram_end=(0.22, 0.0, 0.36), budget=10000, ram_budget=700,
            mouth=(0.2, 0.05, 1.50), out=(-0.78, 0.0, 0.40)),
}


def paint(p, base, amount=0.0, seed=0.0, foot=0.6):
    """Paint on steel: rustier low down, mud and green at the foot."""
    c = metal(p, base, amount + 0.20 * clamp(1.0 - p.z / 0.5), seed)
    return ground(c, p.z, n3(p.x * 4.0, p.y * 4.0, seed), foot) if foot else c


def surf(k, fn, nu, nv, base, amount=0.0, back=None, seed=0.0, foot=0.6, edge=0.14, smooth=True, tone=None):
    """A sheet through fn(u, v), u and v from 0 to 1, facing du x dv. back: the colour of its
    other side. Its rim is worn, and tone(p, c) may paint on it."""
    P = [V(fn(i / nu, j / nv)) for j in range(nv + 1) for i in range(nu + 1)]
    cols = []
    for q, p in enumerate(P):
        i, j = q % (nu + 1), q // (nu + 1)
        c = paint(p, base, amount + (edge if i in (0, nu) or j in (0, nv) else 0.0), seed, foot)
        cols.append(tone(p, c) if tone else c)
    w = nu + 1
    F = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for j in range(nv) for i in range(nu)]
    k.add(P, F, cols, smooth)
    if back is not None: k.add(P, [f[::-1] for f in F], [tint(back, 0.8 + 0.4 * n3(p.x * 5, p.y * 5, p.z * 5)) for p in P], smooth)


def quad(k, o, U, W, nu, nv, base, **q):
    o, U, W = V(o), V(U), V(W)
    surf(k, lambda u, v: o + U * u + W * v, nu, nv, base, **q)


def slab(k, c, size, base=None, amount=0.0, rot=None, foot=0.0):
    """A box of plate or bar, each corner its own weather."""
    c = V(c); r = rot or Matrix.Identity(3); cols = []
    for sz in (-0.5, 0.5):
        for sy in (-0.5, 0.5):
            for sx in (-0.5, 0.5):
                p = c + r @ V((sx * size[0], sy * size[1], sz * size[2]))
                cols.append(paint(p, base, amount + k.rng.uniform(-0.06, 0.10), 0.0, foot) if base else ground(rusty(p, 0.45 + amount), p.z, 0.0, foot) if foot else rusty(p, 0.45 + amount))
    k.box(c, size, r, cols=cols)


def chan(h, w, t=0.010, flip=False):
    """A rolled channel's outline: web h wide on the first axis, flanges w along the second."""
    o = [(-h / 2, 0), (h / 2, 0), (h / 2, w), (h / 2 - t, w), (h / 2 - t, t), (-h / 2 + t, t), (-h / 2 + t, w), (-h / 2, w)]
    return [(a, -b) for a, b in o][::-1] if flip else o


def cyl(k, a, b, r, sides=10, base=None, amount=0.0, smooth=True, col=None, ends=True):
    prof = [(0.0, 0), (r, 0), (r, 1), (0.0, 1)] if ends else [(r, 0), (r, 1)]
    turned(k, a, b, prof, sides, base, amount, smooth, col)


def pipe(k, pts, r, colour, sides=5):
    pts = [V(p) for p in pts]
    k.tube(pts, r, sides, lambda i, j: tint(colour, 0.85 + 0.3 * n3(pts[i].x * 9 + j, pts[i].y * 9, pts[i].z * 9)), caps=False)


def bend(pts, r=0.06, n=2):
    """Rounds the corners of a run of pipe."""
    pts = [V(p) for p in pts]; out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        p0 = b + (a - b).normalized() * min(r, (b - a).length * 0.45); p1 = b + (c - b).normalized() * min(r, (c - b).length * 0.45)
        for q in range(n + 1): t = q / n; out.append((1 - t) ** 2 * p0 + 2 * t * (1 - t) * b + t * t * p1)
    return out + [pts[-1]]


def wheel(k, c, axis, R, w, base=None, amount=0.0, spokes=6, rim=0.035, hub=0.05, sides=16):
    """A flywheel or belt pulley: a rim, a hub and flat spokes."""
    c, axis = V(c), V(axis).normalized()
    a, b = c - axis * w / 2, c + axis * w / 2
    turned(k, a, b, [(R - rim, 0), (R, 0), (R, 1), (R - rim, 1), (R - rim, 0)], sides, base, amount, True)
    turned(k, c - axis * w * 0.65, c + axis * w * 0.65, disc(hub), 8, base, amount)
    u = axis.orthogonal().normalized(); v = axis.cross(u)
    for q in range(spokes):
        t = 2 * math.pi * q / spokes; d = u * math.cos(t) + v * math.sin(t); s = axis.cross(d)
        P = [c + d * (hub * 0.8) + s * 0.022 + axis * w * 0.2, c + d * (hub * 0.8) - s * 0.022 + axis * w * 0.2, c + d * (R - rim * 0.8) - s * 0.016 + axis * w * 0.2, c + d * (R - rim * 0.8) + s * 0.016 + axis * w * 0.2]
        Q = [p - axis * w * 0.4 for p in P]
        cs = [paint(p, base, amount, 0.0, 0.0) if base else rusty(p, 0.45 + amount) for p in P + Q]
        k.add(P + Q, [(0, 1, 2, 3), (7, 6, 5, 4), (0, 3, 7, 4), (2, 1, 5, 6)], cs, False)


def belt(k, c1, r1, c2, r2, axis, w, colour=BELT, n=7):
    """A flat belt round two pulleys, seen from outside and from within."""
    c1, c2, axis = V(c1), V(c2), V(axis).normalized()
    d = (c2 - c1).normalized(); up = axis.cross(d)
    ring = []
    for q in range(n + 1): t = math.pi / 2 + math.pi * q / n; ring.append(c1 + (d * math.cos(t) + up * math.sin(t)) * r1)
    for q in range(n + 1): t = -math.pi / 2 + math.pi * q / n; ring.append(c2 + (d * math.cos(t) + up * math.sin(t)) * r2)
    m = len(ring)
    P = [p + axis * w / 2 for p in ring] + [p - axis * w / 2 for p in ring]
    cs = [tint(colour, 0.8 + 0.35 * n3(p.x * 6, p.y * 6, p.z * 6)) for p in P]
    F = [(i, (i + 1) % m, m + (i + 1) % m, m + i) for i in range(m)]
    mid = (c1 + c2) / 2
    n0 = (P[1] - P[0]).cross(P[m] - P[0])
    if n0.dot(P[0] - mid) < 0: F = [f[::-1] for f in F]
    k.add(P, F, cs, True); k.add(P, [f[::-1] for f in F], [tint(c, 0.6) for c in cs], True)


def stripes(k, o, U, W, n, a=YELLOW, b=BLACK, lean=0.6):
    """Slanted warning stripes on the face o, U, W (seen from U x W)."""
    o, U, W = V(o), V(U), V(W); s = lean * W.length / U.length
    for i in range(-1, n + 1):
        u0, u1 = i / n, (i + 1) / n
        pts = [o + U * clamp(u0), o + U * clamp(u1), o + U * clamp(u1 + s) + W, o + U * clamp(u0 + s) + W]
        if (pts[1] - pts[0]).length + (pts[2] - pts[3]).length < 1e-6: continue
        col = a if i % 2 else b
        k.add(pts, [(0, 1, 2, 3)], [metal(p, col, -0.12) for p in pts], False)


def tufts(k, spots, n=3):
    """Wool caught on an edge: (point, the way it hangs, outward)."""
    rnd = k.rng
    for p, d, out in spots:
        for q in range(n):
            lock(k, V(p) + V((rnd.uniform(-0.05, 0.05), rnd.uniform(-0.05, 0.05), 0)), V(d) + V((rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), 0)), rnd.uniform(0.07, 0.15), rnd.uniform(0.012, 0.022), V(out))


def plate_label(k, c, N, U, w, h, colour=BRASS):
    """A maker's plate, riveted at its corners, its lettering long worn to a shadow."""
    c, N, U = V(c), V(N).normalized(), V(U).normalized(); W = N.cross(U)
    P = [c + U * sx * w / 2 + W * sz * h / 2 + N * 0.003 for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    k.add(P, [(0, 1, 2, 3)], [tint(colour, 0.8 + 0.3 * n3(p.x * 30, p.y * 30, p.z * 30)) for p in P], False)
    Q = [c + U * sx * w * 0.36 + W * sz * h * 0.16 + N * 0.004 for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    k.add(Q, [(0, 1, 2, 3)], tint(colour, 0.55), False)
    for p in P: rivet(k, p - N * 0.002 - (p - c) * 0.12, N, 0.006, 0.2)


# ---- tier 2: the screw press and its engine ----------------------------------------------------------
HW, HD, Z0, Z1 = 0.39, 0.34, 0.22, 1.63      # the chamber: half width, half depth, floor, rim
COL, HEAD = 0.54, 2.66                       # the columns' x, the crosshead's underside
SHAFT = V((0.19, 0.0, 2.98))                 # the countershaft, along y
CRANK = V((1.34, 0.12, 0.47))                # the engine's crankshaft, along y
BELT_Y = 0.50


def screw_press():
    k = Kit(seed=212); k.place(); rnd = k.rng
    # Skids: two channels on the grass, three sleepers across them.
    for s in (-1, 1): extrude(k, (-0.66, s * 0.37, 0.0), (1.86, s * 0.37, 0.0), [(a, b) for a, b in chan(0.075, 0.12, 0.010)], (0, 0, 1), nl=5, col=lambda p, i: paint(p, None, 0.15, 0.0, 1.0))
    for x in (-0.56, 0.0, 0.56, 1.08): slab(k, (x, 0, 0.15), (0.10, 0.90, 0.06), None, 0.1, foot=0.6)
    # The chamber: four sheets riveted to angle posts, flared at the rim; dark inside.
    flare = 0.075
    def wall(a, b, n):
        a, b = V(a), V(b); out = V(((b - a).y, -(b - a).x, 0)).normalized()
        def fn(u, v):
            z = Z0 + (Z1 - Z0) * v; f = step(1.47, Z1, z)
            return a.lerp(b, u) + out * (flare * f + 0.004 * math.sin(u * math.pi) * (1 - f)) + (b - a).normalized() * (u - 0.5) * 2 * flare * f + V((0, 0, z))
        def tone(p, c):                                        # grease and wool dust under the rim, streaks down from it
            c = mix(c, WOOL_GREASE, 0.30 * step(1.40, Z1, p.z) * (0.5 + 0.5 * n3(p.x * 7, p.y * 7, 3.0)))
            return tint(c, 1.0 - 0.22 * step(0.55, 0.9, n3(p.x * 21 + p.y * 21, p.z * 1.3, 8.0)) * step(0.3, 1.2, p.z))
        surf(k, fn, n, 8, GREEN, -0.07, INSIDE, seed=a.x * 3 + a.y, tone=tone)
    c = [(-HW, HD), (HW, HD), (HW, -HD), (-HW, -HD)]
    for i in range(4): wall((*c[(i + 1) % 4], 0), (*c[i], 0), 4)
    k.walls = (0, len(k.T))
    k.add([V((x, y, Z0 + 0.004)) for x, y in ((-HW, -HD), (HW, -HD), (HW, HD), (-HW, HD))], [(0, 1, 2, 3)], INSIDE, False)
    for sx in (-1, 1):
        for sy in (-1, 1):                                     # angle posts down to the skids
            x, y = sx * (HW + 0.004), sy * (HD + 0.004)
            slab(k, (x - sx * 0.03, y + sy * 0.003, 0.80), (0.066, 0.007, 1.36), GREEN, 0.10)
            slab(k, (x + sx * 0.003, y - sy * 0.03, 0.80), (0.007, 0.066, 1.36), GREEN, 0.10)
            for z in (0.30, 0.72, 1.16):
                rivet(k, (x - sx * 0.035, y + sy * 0.007, z), (0, sy, 0), 0.009, 0.35); rivet(k, (x + sx * 0.007, y - sy * 0.035, z), (sx, 0, 0), 0.009, 0.35)
    # Three bands of flat bar round it, bolted through, rust weeping from the bolts.
    for z in (0.50, 0.94, 1.38):
        for (ax, ay), (bx, by) in ((c[0], c[1]), (c[1], c[2]), (c[2], c[3]), (c[3], c[0])):
            a, b = V((ax, ay, z)), V((bx, by, z)); out = V(((b - a).y, -(b - a).x, 0)).normalized()
            if z < 1.0 and out.y > 0.5: continue               # the door has its own
            bar(k, a + out * 0.008 - (b - a).normalized() * 0.01, b + out * 0.008 + (b - a).normalized() * 0.01, 0.062, 0.008, out, GREEN, 0.12, nl=3)
            for t in (0.2, 0.8):
                p = a.lerp(b, t) + out * 0.012; rivet(k, p, out, 0.011, 0.5)
                streak(k, [p + V((0, 0, -0.03)) + out * 0.0005 + (b - a).normalized() * w * 0.008 + V((0, 0, -l)) for w, l in ((-1, 0), (1, 0), (0.3, rnd.uniform(0.07, 0.16)))], mix(rusty(p, 0.9), GREEN, 0.35))
    # The door in front: a plate on two strap hinges, held by two swing bolts with hand wheels.
    d0, d1, dz0, dz1 = -0.33, 0.33, 0.27, 1.00; y = HD + 0.012
    quad(k, (d1, y + 0.006, dz0), (d0 - d1, 0, 0), (0, 0, dz1 - dz0), 4, 5, GREEN, amount=-0.04, seed=5.0, foot=0.3, edge=0.25)
    for a, b in (((d0, dz0), (d1, dz0)), ((d0, dz1), (d1, dz1)), ((d0, dz0), (d0, dz1)), ((d1, dz0), (d1, dz1))):
        bar(k, (a[0], y + 0.010, a[1]), (b[0], y + 0.010, b[1]), 0.045, 0.008, (0, 1, 0), GREEN, 0.15, nl=2)
    for q in range(3):                                         # slots for the bale's ties
        x = -0.17 + 0.17 * q; k.add([V((x - 0.011, y + 0.0075, 0.36)), V((x + 0.011, y + 0.0075, 0.36)), V((x + 0.011, y + 0.0075, 0.92)), V((x - 0.011, y + 0.0075, 0.92))], [(0, 1, 2, 3)], tint(INSIDE, 0.5), False)
    for z in (0.42, 0.85):
        bar(k, (d0 - 0.06, y + 0.018, z), (d0 + 0.36, y + 0.018, z), 0.05, 0.008, (0, 1, 0), None, 0.05, nl=2)
        cyl(k, (d0 - 0.06, y + 0.02, z - 0.045), (d0 - 0.06, y + 0.02, z + 0.045), 0.014, 6)
        for x in (d0 + 0.05, d0 + 0.20, d0 + 0.33): rivet(k, (x, y + 0.022, z), (0, 1, 0), 0.009, 0.4)
    for z in (0.50, 0.80):
        p = V((d1 + 0.045, y, z))
        slab(k, p + V((0.0, 0.0, 0)), (0.05, 0.03, 0.07), None, 0.0)
        rod(k, [p + V((0, 0.0, 0)), p + V((-0.02, 0.07, 0)), p + V((-0.03, 0.105, 0))], 0.011, 0.35, 5)
        wheel(k, p + V((-0.03, 0.095, 0)), (0, 1, 0), 0.062, 0.018, None, -0.1, 3, 0.014, 0.018, 10)
    rod(k, [(d0 + 0.12, y + 0.014, 0.62), (d0 + 0.12, y + 0.06, 0.64), (d0 + 0.12, y + 0.06, 0.74), (d0 + 0.12, y + 0.014, 0.76)], 0.009, 0.3)
    plate_label(k, (0.0, y + 0.008, 1.20), (0, 1, 0), (-1, 0, 0), 0.20, 0.11)
    # Two channel columns bolted to the skids and the chamber, and the crosshead they carry.
    for s in (-1, 1):
        extrude(k, (s * COL, 0, 0.12), (s * COL, 0, HEAD + 0.20), chan(0.15, 0.065 * s, 0.010) if s > 0 else chan(0.15, 0.065, 0.010, True), (1, 0, 0), nl=7, base=GREEN, amount=0.02)
        slab(k, (s * (COL + 0.02), 0, 0.126), (0.20, 0.30, 0.012), GREEN, 0.2)
        for z in (0.50, 0.94, 1.38):
            slab(k, (s * (HW + (COL - HW) / 2 + 0.004), 0, z), (COL - HW + 0.004, 0.10, 0.05), GREEN, 0.1)
            for dy in (-0.035, 0.035): bolt(k, (s * (COL + 0.011), dy, z), (s, 0, 0), 0.012, 0.0, 0.4)
        k.add([V((s * COL, 0.085 * q, HEAD - 0.02)) for q in (-1, 1)] + [V((s * (COL - 0.30), 0.085 * q, HEAD)) for q in (-1, 1)] + [V((s * COL, 0.085 * q, HEAD - 0.32)) for q in (-1, 1)],
              [(0, 2, 4), (5, 3, 1)], [metal(V((s * COL, 0, HEAD - 0.1 * q)), GREEN, 0.05) for q in range(6)], False)     # gussets
    for sy in (-1, 1):
        extrude(k, (-COL - 0.09, sy * 0.082, HEAD + 0.10), (COL + 0.09, sy * 0.082, HEAD + 0.10), [(b * sy, a) for a, b in chan(0.20, 0.06, 0.010)][::sy], (0, 0, 1), nl=4, base=GREEN, amount=0.02)
        for x in (-COL, COL):
            for dz in (0.05, 0.15): bolt(k, (x, sy * 0.094, HEAD + dz), (0, sy, 0), 0.013, 0.0, 0.4)
    # On the crosshead: the nut's gear case, the worm shaft through it, the big pulley and a shifter.
    cast(k, (0, 0, HEAD + 0.20), (0.36, 0.30, 0.24), 0.03, GREEN, 0.02)
    turned(k, (0, 0, HEAD + 0.44), (0, 0, HEAD + 0.62), [(0.10, 0), (0.10, 0.25), (0.065, 0.4), (0.06, 1), (0.047, 1)], 10, GREEN, 0.05)
    turned(k, (0, 0, HEAD), (0, 0, HEAD - 0.07), [(0.075, 0), (0.06, 1), (0.04, 1)], 10, None, 0.0)
    cast(k, (SHAFT.x, 0, SHAFT.z - 0.10), (0.20, 0.24, 0.20), 0.03, GREEN, 0.02)
    cyl(k, (SHAFT.x, -0.20, SHAFT.z), (SHAFT.x, BELT_Y + 0.08, SHAFT.z), 0.022, 7, None, -0.2)
    for yy in (-0.14, 0.33):                                   # plummer blocks
        cast(k, (SHAFT.x, yy, SHAFT.z - 0.075), (0.12, 0.06, 0.12), 0.015, GREEN, 0.05)
    slab(k, (SHAFT.x, 0.33, HEAD + 0.21), (0.10, 0.05, 0.22), GREEN, 0.05); slab(k, (SHAFT.x + 0.0, 0.215, HEAD + 0.23), (0.07, 0.20, 0.012), GREEN, 0.05)
    wheel(k, (SHAFT.x, BELT_Y, SHAFT.z), (0, 1, 0), 0.27, 0.085, None, 0.0, 6, 0.03, 0.05, 14)
    wheel(k, (SHAFT.x, BELT_Y - 0.10, SHAFT.z), (0, 1, 0), 0.27, 0.085, None, 0.05, 4, 0.03, 0.05, 12)      # the loose pulley beside it
    lever = [(COL + 0.075, 0.09, 1.30), (COL + 0.075, 0.09, 2.45), (COL - 0.02, 0.30, 2.74), (SHAFT.x + 0.14, BELT_Y - 0.05, SHAFT.z - 0.30)]
    rod(k, lever, 0.010, 0.3, 5)
    for dy in (-0.062, 0.062): rod(k, [V(lever[3]) + V((0, dy, 0)), V(lever[3]) + V((0.0, dy, 0.10))], 0.008, 0.3, 4)    # the belt fork
    rod(k, [V(lever[3]) + V((0, -0.062, 0)), V(lever[3]) + V((0, 0.062, 0))], 0.008, 0.3, 4)
    turned(k, (COL + 0.075, 0.09, 1.20), (COL + 0.075, 0.09, 1.32), [(0.0, 0), (0.020, 0.2), (0.022, 0.6), (0.012, 1)], 6, col=lambda i, j: tint(BLACK, 1.2))
    for z in (1.60, 2.30): slab(k, (COL + 0.07, 0.085, z), (0.03, 0.045, 0.03), None, 0.0)
    # The engine: crankcase, cylinder and water hopper in one green lump, two flywheels,
    # the tank on a bracket, a silencer pot, all on two oak bearers across the skids.
    for x in (CRANK.x - 0.15, CRANK.x + 0.15): stick(k, (x, -0.46, 0.16), (x, 0.46, 0.16), 0.09, 0.08, 0.0, foot=0.4, nl=3)
    e = V((CRANK.x, CRANK.y, 0.20))
    cast(k, e, (0.40, 0.30, 0.10), 0.02, ENGINE, 0.05)
    cast(k, e + V((0, 0, 0.10)), (0.32, 0.25, 0.34), 0.05, ENGINE, 0.0)
    cast(k, e + V((0, 0, 0.44)), (0.23, 0.22, 0.24), 0.03, ENGINE, 0.0)
    cast(k, e + V((0, 0, 0.68)), (0.30, 0.27, 0.17), 0.03, ENGINE, 0.0, 1.1)
    k.add([e + V((sx * 0.12, sy * 0.105, 0.851)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], (0.03, 0.035, 0.04, 0.15), False)   # water in the hopper
    for sx in (-1, 1):
        for sy in (-1, 1): bolt(k, e + V((sx * 0.17, sy * 0.12, 0.10)), (0, 0, 1), 0.013, 0.0, 0.5)
    plate_label(k, e + V((0.162, 0, 0.30)), (1, 0, 0), (0, 1, 0), 0.12, 0.07)
    cyl(k, (CRANK.x, CRANK.y - 0.34, CRANK.z), (CRANK.x, BELT_Y + 0.07, CRANK.z), 0.022, 7, None, -0.2)
    for yy in (CRANK.y - 0.215, CRANK.y + 0.215): wheel(k, (CRANK.x, yy, CRANK.z), (0, 1, 0), 0.255, 0.07, ENGINE, 0.0, 6, 0.045, 0.05, 14)
    wheel(k, (CRANK.x, BELT_Y, CRANK.z), (0, 1, 0), 0.10, 0.10, None, -0.1, 0, 0.10, 0.03, 12)
    rod(k, [(CRANK.x, CRANK.y - 0.34, CRANK.z), (CRANK.x + 0.10, CRANK.y - 0.34, CRANK.z - 0.10), (CRANK.x + 0.10, CRANK.y - 0.44, CRANK.z - 0.10)], 0.011, 0.3, 5)   # starting handle
    tk = e + V((-0.30, 0.0, 0.66))
    turned(k, tk + V((0, -0.16, 0)), tk + V((0, 0.16, 0)), [(0.0, 0), (0.07, 0.02), (0.085, 0.1), (0.085, 0.9), (0.07, 0.98), (0.0, 1)], 10, (0.42, 0.10, 0.08, 0.5), 0.0, True)
    turned(k, tk + V((0, 0.06, 0.08)), tk + V((0, 0.06, 0.11)), [(0.022, 0), (0.024, 0.7), (0.0, 1)], 6, BRASS)
    slab(k, tk + V((0.10, 0, -0.07)), (0.20, 0.03, 0.03), ENGINE, 0.05); slab(k, tk + V((0.0, 0, -0.09)), (0.03, 0.20, 0.012), ENGINE, 0.05)
    pipe(k, bend([tk + V((0, -0.10, -0.085)), tk + V((0, -0.10, -0.20)), tk + V((0.16, -0.10, -0.24))], 0.03), 0.006, BRASS, 3)
    ex = e + V((0.115, -0.11, 0.56))
    rod(k, bend([ex, ex + V((0.16, 0, 0)), ex + V((0.16, 0, 0.30))], 0.05), 0.019, 0.8, 6, caps=False)
    turned(k, ex + V((0.16, 0, 0.30)), ex + V((0.16, 0, 0.56)), [(0.02, 0), (0.05, 0.08), (0.05, 0.9), (0.022, 1), (0.022, 1.25), (0.012, 1.25)], 8, None, 0.5)
    # The belt, slack side sagging.
    belt(k, (CRANK.x, BELT_Y, CRANK.z), 0.105, (SHAFT.x, BELT_Y, SHAFT.z), 0.275, (0, 1, 0), 0.075)
    # Oil under the engine, wool on the rim and at the door's foot.
    tufts(k, [((-0.2, HD + flare, Z1), (0.1, 0.5, -1), (0, 1, 0)), ((HW + flare, 0.1, Z1), (0.6, 0, -1), (1, 0, 0)), ((0.25, -HD - flare, Z1), (0, -0.5, -1), (0, -1, 0)), ((-HW - flare, -0.1, Z1), (-0.5, 0.1, -1), (-1, 0, 0))], 3)
    for x, yy, r in ((0.10, 0.47, 0.035), (-0.30, 0.50, 0.03)):
        k.blob((x, yy, r * 0.5), (r * 1.5, r, r * 0.7), lambda p, j: tint(mix(WOOL, WOOL_GREASE, 0.35), 0.72 + 0.3 * ((p * 3 + j) % 3) / 2), sides=6, rings=3, lump=0.25, seed=x * 9)
    return k


def screw_ram():
    """The platen under its screw: origin in the middle of the platen's underside."""
    k = Kit(seed=213); k.place()
    slab(k, (0, 0, 0.012), (2 * HW - 0.05, 2 * HD - 0.05, 0.024), None, 0.1)
    for x in (-0.22, 0.0, 0.22): slab(k, (x, 0, 0.065), (0.012, 2 * HD - 0.09, 0.085), GREEN, 0.1)
    for y in (-0.20, 0.20): slab(k, (0, y, 0.065), (2 * HW - 0.09, 0.012, 0.085), GREEN, 0.1)
    turned(k, (0, 0, 0.024), (0, 0, 0.20), [(0.11, 0), (0.11, 0.3), (0.06, 0.55), (0.055, 1), (0.03, 1)], 10, GREEN, 0.05)
    # The screw: bright where the nut runs, black with old grease between the threads.
    n = 14; L = 2.02
    def col(i, j):
        z = 0.2 + L * i / n
        return mix(tint(BRIGHT, 0.9 + 0.2 * n3(j, z * 9, 1.0)), GREASE, 0.25 + 0.55 * (i % 2) + 0.15 * (z < 0.5))
    k.tube([(0, 0, 0.20 + L * i / n) for i in range(n + 1)], [0.034 if i % 2 else 0.030 for i in range(n + 1)], 8, col)
    return k


# ---- tier 3: the horizontal hydraulic baler -----------------------------------------------------------
YW, FL, TOP = 0.69, 0.36, 1.10               # the chamber: half width outside, floor, top of the walls
X0, XH, XG, XE = -0.50, 0.87, 1.95, 3.20     # the door end, the end of the hopper's throat, the cylinder's gland, the skids' end
RIM_B, RIM_F = 1.50, 1.86                    # the hopper's rim, behind (under the belt) and in front
ROD_Z = 0.74


def hydraulic():
    k = Kit(seed=331); k.place(); rnd = k.rng; A = -0.10   # the newest thing in the camp: less rust
    foot = 0.5
    # Skids and cross-members.
    for s in (-1, 1): extrude(k, (X0 - 0.02, s * 0.56, 0.0), (XE, s * 0.56, 0.0), chan(0.09, 0.16 if s > 0 else 0.16, 0.012), (0, 0, 1), nl=8, col=lambda p, i: paint(p, BLUE, 0.12, 0.0, 1.0))
    for x in (-0.40, 0.20, 0.80, 1.40, 2.00, 2.60, 3.12): slab(k, (x, 0, 0.215), (0.10, 1.30, 0.11), BLUE, 0.05, foot=0.4)
    # The chamber and the ram's guide: two plate walls with a square tube along top and
    # bottom, upright ribs between, slots for the ties; dark and polished inside.
    def tone(p, c):
        c = tint(c, 1.0 - 0.20 * step(0.5, 0.9, n3(p.x * 19, p.y * 19, p.z * 1.2)) * step(0.4, 1.0, p.z))
        return mix(c, DUST, 0.18 * step(0.6, 0.3, p.z))
    for s in (-1, 1):
        y = s * YW
        o, U = ((X0, y, 0.30), (XG - X0, 0, 0)) if s < 0 else ((XG, y, 0.30), (X0 - XG, 0, 0))
        def fn(u, v, o=V(o), U=V(U)):
            p = o + U * u; x = p.x
            top = TOP if x < XH + 0.05 else 0.80
            return p + V((0, 0, (top - 0.30) * v))
        us = 14
        surf(k, fn, us, 4, BLUE, A, INSIDE, seed=3.0 + s, foot=foot, tone=tone)
        for z, x1 in ((0.30, XG), (TOP, XH + 0.05), (0.80, XG)):
            x0 = X0 if z != 0.80 else XH + 0.05
            extrude(k, (x0, y + s * 0.045, z), (x1, y + s * 0.045, z), rect(0.09, 0.09), (0, 0, 1), nl=4, col=lambda p, i: tone(p, paint(p, BLUE, A + 0.05, 0.0, foot)))
        x = X0 + 0.20
        while x < XG - 0.05:
            top = TOP if x < XH else 0.80
            slab(k, (x, y + s * 0.045, (0.345 + top - 0.045) / 2), (0.014, 0.085, top - 0.39), BLUE, A + 0.08)
            x += 0.2283
        for q in range(4):                                     # the tie slots
            x = X0 + 0.155 + 0.2283 * q + 0.07
            P = [V((x - 0.012, y + s * 0.001, 0.42)), V((x + 0.012, y + s * 0.001, 0.42)), V((x + 0.012, y + s * 0.001, 1.0)), V((x - 0.012, y + s * 0.001, 1.0))]
            k.add(P, [(0, 1, 2, 3) if s < 0 else (3, 2, 1, 0)], tint(INSIDE, 0.4), False)
    k.walls = (0, len(k.T))
    quad(k, (X0, -YW, FL), (XG - X0, 0, 0), (0, 2 * YW, 0), 8, 3, None, foot=0.0, tone=lambda p, c: mix(c, INSIDE, 0.75))      # the floor plate, worn bright in streaks
    quad(k, (X0, YW, 0.31), (XG - X0, 0, 0), (0, -2 * YW, 0), 2, 1, None, foot=0.0, tone=lambda p, c: tint(c, 0.4))            # and its underside
    quad(k, (XH + 0.05, -YW, TOP), (0, 2 * YW, 0), (0, 0, -0.30), 3, 1, BLUE, amount=A)                                         # the step down behind the hopper
    slab(k, (XH + 0.03, 0, TOP + 0.0), (0.09, 2 * YW + 0.18, 0.09), BLUE, A)
    # The door end: a frame of two channels and a top beam, the guillotine door standing
    # raised in it under its own small cylinder, warning stripes along its foot.
    for s in (-1, 1):
        extrude(k, (X0 - 0.06, s * (YW + 0.045), 0.16), (X0 - 0.06, s * (YW + 0.045), 2.02), chan(0.13, 0.07, 0.010) if s > 0 else chan(0.13, 0.07, 0.010, True), (1, 0, 0), nl=5, base=BLUE, amount=A)
    slab(k, (X0 - 0.06, 0, 2.07), (0.16, 2 * YW + 0.26, 0.11), BLUE, A)
    slab(k, (X0 - 0.045, 0, TOP + 0.03), (0.09, 2 * YW + 0.02, 0.10), BLUE, A)
    dz = 1.22
    quad(k, (X0 - 0.085, YW - 0.02, dz), (0, -2 * YW + 0.04, 0), (0, 0, 0.76), 6, 4, BLUE, amount=A, seed=9.0, foot=0.0, edge=0.2)
    quad(k, (X0 - 0.055, -YW + 0.02, dz), (0, 2 * YW - 0.04, 0), (0, 0, 0.76), 3, 2, BLUE, amount=A + 0.1, seed=4.0, foot=0.0, tone=lambda p, c: mix(c, INSIDE, 0.5))
    quad(k, (X0 - 0.085, YW - 0.02, dz), (0.03, 0, 0), (0, -2 * YW + 0.04, 0), 1, 2, None, foot=0.0)
    stripes(k, (X0 - 0.0865, YW - 0.03, dz + 0.01), (0, -2 * YW + 0.06, 0), (0, 0, 0.11), 10)
    for z in (dz + 0.30, dz + 0.60): bar(k, (X0 - 0.09, YW - 0.03, z), (X0 - 0.09, -YW + 0.03, z), 0.07, 0.012, (-1, 0, 0), BLUE, A + 0.1, nl=3)
    cyl(k, (X0 - 0.11, 0, dz + 0.50), (X0 - 0.11, 0, 2.02), 0.045, 8, BLUE, A)
    cyl(k, (X0 - 0.11, 0, dz + 0.30), (X0 - 0.11, 0, dz + 0.50), 0.02, 6, col=lambda i, j: BRIGHT)
    slab(k, (X0 - 0.10, 0, dz + 0.28), (0.06, 0.10, 0.06), BLUE, A)
    # The feed hopper: sheet steel flared to a rim that is low under the belt and high in
    # front, where a backboard stops the wool flying over; a rolled edge, stays, wool on it.
    t0 = [V((X0 + 0.04, -YW)), V((XH, -YW)), V((XH, YW)), V((X0 + 0.04, YW))]
    t1 = [V((X0 - 0.10, -0.80)), V((XH + 0.20, -0.80)), V((XH + 0.20, 0.95)), V((X0 - 0.10, 0.95))]
    zr = lambda y: lerp(RIM_B, RIM_F, clamp((y + 0.80) / 1.75))
    def hop(i):
        a0, b0, a1, b1 = t0[i], t0[(i + 1) % 4], t1[i], t1[(i + 1) % 4]
        def fn(u, v):
            lo = a0.lerp(b0, u); hi = a1.lerp(b1, u); p = lo.lerp(hi, v)
            return V((p.x, p.y, lerp(TOP + 0.04, zr(hi.y), v)))
        def tn(p, c):
            c = mix(c, WOOL_GREASE, 0.22 * step(TOP + 0.2, 1.6, p.z) * (0.5 + 0.5 * n3(p.x * 6, p.y * 6, 1.0)))
            return tint(c, 1.0 - 0.18 * step(0.5, 0.9, n3(p.x * 17 + p.y * 17, p.z * 1.5, 2.0)))
        surf(k, fn, 6, 4, GREY, A, INSIDE, seed=i * 7.0, foot=0.0, tone=tn)
    for i in range(4): hop(i)
    rimp = [V((p.x, p.y, zr(p.y))) for p in t1]
    for i in range(4):
        a, b = rimp[i], rimp[(i + 1) % 4]
        pipe(k, [a, a.lerp(b, 0.5), b], 0.022, tint(GREY, 0.9), 5)
        m = a.lerp(b, 0.5); lo = V((clamp(m.x, X0 + 0.04, XH), clamp(m.y, -YW - 0.09, YW + 0.09), TOP + 0.04))
        rod(k, [m + V((0, 0, -0.02)), lo], 0.012, 0.2, 4, caps=False)                   # a stay under each side
    for p in rimp: cyl(k, p + V((0, 0, -0.03)), p + V((0, 0, 0.03)), 0.028, 6, GREY, A)
    stripes(k, rimp[2] + V((-0.01, 0.024, -0.13)), rimp[3] - rimp[2] + V((0.02, 0, 0)), (0, 0, 0.10), 12)                     # along the backboard, facing the yard
    # The cylinder: trunnion block, barrel with four tie rods between its heads, ports and hoses.
    cz = ROD_Z
    slab(k, (XG + 0.04, 0, 0.60), (0.10, 2 * YW + 0.18, 0.62), BLUE, A)                 # the bulkhead it thrusts against
    for s in (-1, 1): k.add([V((XG + 0.09, s * 0.45, 0.9)), V((XG + 0.09, s * 0.45, 0.32)), V((XG + 0.55, s * 0.45, 0.32))], [(0, 1, 2), (2, 1, 0)], [metal(V((XG, s, q)), BLUE, A) for q in range(3)], False)
    heads = (XG + 0.09, XE - 0.16)
    for x in heads: slab(k, (x + 0.04, 0, cz), (0.08, 0.40, 0.40), BLUE, A)
    turned(k, (heads[0] + 0.08, 0, cz), (heads[1], 0, cz), [(0.155, 0), (0.155, 1)], 14, BLUE, A, True)
    for sy in (-1, 1):
        for sz in (-1, 1):
            rod(k, [(heads[0] - 0.02, sy * 0.165, cz + sz * 0.165), (heads[1] + 0.10, sy * 0.165, cz + sz * 0.165)], 0.014, 0.1, 5)
            for x in (heads[0] - 0.012, heads[1] + 0.092): bolt(k, (x, sy * 0.165, cz + sz * 0.165), (-1 if x < 2.5 else 1, 0, 0), 0.02, 0.0, 0.2)
    turned(k, (XG - 0.02, 0, cz), (heads[0], 0, cz), [(0.07, 0), (0.09, 0.3), (0.09, 1)], 10, BLUE, A)                     # the gland
    for x in (heads[1] + 0.04, 2.60): slab(k, (x, 0, 0.40), (0.10, 0.50, 0.28), BLUE, A)                                    # saddles
    # The power pack in front of the cylinder: oil tank, motor and pump on its lid, valve block
    # with a lever and a gauge, and two hoses over to the ports.
    tx, ty = 2.52, 1.08
    cast(k, (tx, ty, 0.10), (1.00, 0.52, 0.52), 0.02, BLUE, A)
    for x in (tx - 0.42, tx + 0.42): slab(k, (x, ty, 0.05), (0.06, 0.56, 0.10), BLUE, 0.1, foot=0.6)
    turned(k, (tx - 0.36, ty - 0.265, 0.30), (tx - 0.36, ty - 0.285, 0.30), [(0.035, 0), (0.035, 1), (0.0, 1)], 8, BRASS)         # sight glass, toward the yard... and the filler
    turned(k, (tx - 0.38, ty + 0.12, 0.62), (tx - 0.38, ty + 0.12, 0.68), [(0.045, 0), (0.05, 0.6), (0.0, 1)], 8, YELLOW, A)
    m0, m1 = V((tx - 0.22, ty, 0.80)), V((tx + 0.26, ty, 0.80))
    turned(k, m0, m1, [(0.0, 0), (0.10, 0.02), (0.135, 0.06), (0.135, 0.94), (0.11, 0.98), (0.11, 1.0), (0.0, 1.0)], 12, GREY, A, True)
    for q in range(7):                                         # cooling fins, as dark rings
        x = lerp(m0.x + 0.06, m1.x - 0.06, q / 6)
        turned(k, (x - 0.006, ty, 0.80), (x + 0.006, ty, 0.80), [(0.135, 0), (0.146, 0), (0.146, 1), (0.135, 1)], 12, GREY, A + 0.05)
    cast(k, (tx + 0.02, ty, 0.62), (0.36, 0.22, 0.07), 0.01, GREY, A)
    slab(k, (tx + 0.02, ty - 0.09, 0.95), (0.12, 0.09, 0.08), GREY, A)                   # terminal box
    turned(k, m0, m0 + V((-0.14, 0, 0)), [(0.05, 0), (0.07, 0.3), (0.085, 0.4), (0.085, 1), (0.0, 1)], 10, None, -0.1)             # the pump
    vb = V((tx - 0.36, ty - 0.14, 0.62))
    cast(k, vb, (0.16, 0.14, 0.16), 0.012, None, -0.15)
    rod(k, [vb + V((0, -0.03, 0.16)), vb + V((0.02, -0.12, 0.42))], 0.011, 0.0, 5)
    turned(k, vb + V((0.02, -0.12, 0.42)), vb + V((0.024, -0.135, 0.47)), [(0.0, 0), (0.022, 0.25), (0.022, 0.8), (0.0, 1)], 6, col=lambda i, j: (0.50, 0.07, 0.05, 0.5))
    g = vb + V((-0.02, 0.03, 0.16))
    pipe(k, [g, g + V((0, 0, 0.09))], 0.008, BRASS, 4)
    turned(k, g + V((0, 0.02, 0.14)), g + V((0, -0.02, 0.14)), [(0.0, 0), (0.05, 0), (0.05, 1), (0.044, 1)], 10, BLACK)
    turned(k, g + V((0, -0.0205, 0.14)), g + V((0, -0.021, 0.14)), [(0.044, 0), (0.0, 1)], 10, col=lambda i, j: (0.78, 0.76, 0.68, 0.3))
    for q, (px, lift) in enumerate(((heads[0] + 0.04, 0.34), (heads[1] + 0.04, 0.42))):
        port = V((px, 0.10, cz + 0.20))
        turned(k, port, port + V((0, 0, 0.05)), disc(0.028), 6, None, -0.2)
        a = vb + V((0.04 * (q * 2 - 1), 0.0, 0.16))
        pipe(k, bend([a, a + V((0, 0, 0.16 + 0.05 * q)), V((a.x, 0.45, cz + lift)), V((port.x, 0.30, cz + lift + 0.08)), port + V((0, 0, 0.16)), port + V((0, 0, 0.05))], 0.10, 2), 0.019, HOSE, 5)
    plate_label(k, (tx + 0.1, ty - 0.262, 0.42), (0, -1, 0), (1, 0, 0), 0.20, 0.10)
    streak(k, [V((tx - 0.55 + 0.22 * math.cos(t) * (1 + 0.3 * math.sin(3 * t)), ty - 0.34 + 0.16 * math.sin(t), 0.004)) for t in [2 * math.pi * q / 8 for q in range(8)]], (0.05, 0.045, 0.035, 0.25))   # oil on the ground
    # The control box on its post by the hopper, a conduit run from it to the motor.
    bx = V((1.16, YW + 0.33, 0.0))
    extrude(k, bx + V((0, 0.05, 0.0)), bx + V((0, 0.05, 1.20)), rect(0.05, 0.05), (1, 0, 0), nl=3, col=lambda p, i: paint(p, BLUE, A, 0.0, 0.8))
    slab(k, bx + V((0, 0.05, 0.006)), (0.20, 0.20, 0.012), BLUE, 0.1, foot=0.8)
    cast(k, bx + V((0, 0.0, 1.05)), (0.32, 0.16, 0.44), 0.012, GREY, A)
    f = bx + V((0, -0.081, 1.05))                              # its face looks at -y, where the man stands at the hopper
    k.add([f + V((sx * 0.135, 0, 0.03 + sz * 0.185)) for sx, sz in ((1, 0), (-1, 0), (-1, 1), (1, 1))], [(0, 1, 2, 3)], tint(GREY, 0.8), False)
    for q, (col, dx, z, r) in enumerate((((0.10, 0.36, 0.14, 0.4), -0.07, 0.30, 0.022), ((0.07, 0.07, 0.07, 0.4), 0.0, 0.30, 0.022), ((0.62, 0.07, 0.05, 0.4), 0.075, 0.29, 0.034))):
        p = f + V((dx, 0, z))
        turned(k, p, p + V((0, -0.012, 0)), disc(r + 0.008), 8, TIN)
        turned(k, p + V((0, -0.012, 0)), p + V((0, -0.030 - 0.012 * (q == 2), 0)), [(0.0, 0), (r * 0.8, 0), (r, 0.5), (r, 1), (0.0, 1)], 8, col=lambda i, j, c=col: c)
    turned(k, f + V((-0.07, 0, 0.38)), f + V((-0.07, -0.02, 0.38)), [(0.0, 0), (0.02, 0), (0.016, 1), (0.0, 1)], 8, col=lambda i, j: (0.80, 0.52, 0.10, 0.25))   # pilot lamp
    k.add([f + V((sx * 0.09, -0.001, 0.12 + sz * 0.07)) for sx, sz in ((1, 0), (-1, 0), (-1, 1), (1, 1))], [(0, 1, 2, 3)], (0.70, 0.68, 0.60, 0.5), False)   # the instruction card
    slab(k, f + V((0.12, -0.005, 0.10)), (0.025, 0.02, 0.10), BLACK)                    # isolator handle
    pipe(k, bend([bx + V((0.08, 0.02, 0.84)), bx + V((0.08, 0.02, 0.05)), V((tx - 0.1, bx.y + 0.02, 0.05)), V((tx + 0.02, ty - 0.30, 0.05)), V((tx + 0.02, ty - 0.30, 0.92)), V((tx + 0.02, ty - 0.13, 0.95))], 0.05, 2), 0.013, TIN, 4)
    # A yellow guard rail along the ram's guide, on both sides, and its mesh shown as bars.
    for s in (-1, 1):
        y = s * (YW + 0.045)
        hoop = bend([(XH + 0.16, y, 0.84), (XH + 0.16, y, 1.26), (XG - 0.02, y, 1.26), (XG - 0.02, y, 0.84)], 0.07, 2)
        pipe(k, hoop, 0.019, YELLOW, 5)
        pipe(k, [(XH + 0.16, y, 1.05), (XG - 0.02, y, 1.05)], 0.014, YELLOW, 4)
        for x in (1.30, 1.60): pipe(k, [(x, y, 0.84), (x, y, 1.26)], 0.014, YELLOW, 4)
    # Stiffeners round the hopper, bolts down the door frame, and the operator's step in
    # front with its handrail.
    for i in range(4):
        a0, b0, a1, b1 = t0[i], t0[(i + 1) % 4], t1[i], t1[(i + 1) % 4]; v = 0.55
        pa, pb = a0.lerp(a1, v), b0.lerp(b1, v)
        za, zb = lerp(TOP + 0.04, zr(a1.y), v), lerp(TOP + 0.04, zr(b1.y), v)
        out = V(((pb - pa).y, -(pb - pa).x, 0)).normalized()
        bar(k, V((pa.x, pa.y, za)) + out * 0.012, V((pb.x, pb.y, zb)) + out * 0.012, 0.05, 0.02, out + V((0, 0, 0.5)), GREY, A + 0.1, nl=3)
    for s in (-1, 1):
        for z in (0.35, 0.75, 1.15, 1.55, 1.95): bolt(k, (X0 - 0.128, s * (YW + 0.045), z), (-1, 0, 0), 0.016, 0.0, 0.3)
        for x in (X0 + 0.02, XH - 0.3, XH): bolt(k, (x, s * (YW + 0.045), TOP + 0.045), (0, 0, 1), 0.016, 0.0, 0.3)
    px0, px1, py0, py1, pz = -0.30, 0.62, YW + 0.10, YW + 0.72, 0.46
    quad(k, (px0, py0, pz), (px1 - px0, 0, 0), (0, py1 - py0, 0), 5, 3, None, foot=0.0, tone=lambda p, c: tint(c, 0.75 + 0.25 * ((int(p.x * 22) + int(p.y * 22)) % 2)))      # chequer plate
    quad(k, (px0, py1, pz - 0.001), (px1 - px0, 0, 0), (0, py0 - py1, 0), 1, 1, None, foot=0.0, tone=lambda p, c: tint(c, 0.4))
    for a, b2 in (((px0, py0), (px1, py0)), ((px1, py0), (px1, py1)), ((px1, py1), (px0, py1)), ((px0, py1), (px0, py0))):
        extrude(k, (a[0], a[1], pz - 0.03), (b2[0], b2[1], pz - 0.03), rect(0.04, 0.06), (0, 0, 1), base=BLUE, amount=A, caps=False)
    for x in (px0 + 0.03, px1 - 0.03): extrude(k, (x, py1 - 0.03, 0.0), (x, py1 - 0.03, pz - 0.06), rect(0.05, 0.05), (1, 0, 0), col=lambda p, i: paint(p, BLUE, A, 0.0, 0.8), caps=False)
    slab(k, (px0 - 0.16, (py0 + py1) / 2 + 0.05, 0.23), (0.26, 0.46, 0.03), None, 0.0)                 # one step up
    for yy in (py0 + 0.12, py1 - 0.08): slab(k, (px0 - 0.16, yy, 0.11), (0.04, 0.04, 0.22), BLUE, 0.05, foot=0.8)
    rail = bend([(px0, py1 - 0.03, pz), (px0, py1 - 0.03, pz + 1.0), (px1, py1 - 0.03, pz + 1.0), (px1, py1 - 0.03, pz)], 0.08, 2)
    pipe(k, rail, 0.019, YELLOW, 5); pipe(k, [(px0, py1 - 0.03, pz + 0.5), (px1, py1 - 0.03, pz + 0.5)], 0.014, YELLOW, 4)
    # A steel pipe run from the valve block along the skid to the door's cylinder.
    pipe(k, bend([(tx - 0.44, ty - 0.14, 0.70), (tx - 0.62, ty - 0.14, 0.70), (tx - 0.62, YW + 0.12, 0.24), (X0 + 0.10, YW + 0.12, 0.24), (X0 - 0.06, YW + 0.13, 0.30), (X0 - 0.06, YW + 0.13, 2.14), (X0 - 0.11, 0.0, 2.14), (X0 - 0.11, 0, 2.02)], 0.05, 2), 0.012, TIN, 4)
    # Warning plates: one on the door frame, one on the guard.
    for c, N, U in (((X0 - 0.128, -YW - 0.045, 1.35), (-1, 0, 0), (0, -1, 0)), ((1.45, -YW - 0.066, 1.15), (0, -1, 0), (1, 0, 0))):
        plate_label(k, c, N, U, 0.11, 0.15, (0.72, 0.60, 0.16, 0.5))
    # The roller chute from the door down to the dock.
    c0, c1 = V((X0 - 0.13, 0, FL - 0.04)), V((-1.07, 0, 0.26))
    for s in (-1, 1):
        extrude(k, c0 + V((0, s * 0.60, -0.03)), c1 + V((0, s * 0.60, -0.03)), rect(0.03, 0.10), (0, 0, 1), base=YELLOW, amount=0.0)
        slab(k, (-0.98, s * 0.60, 0.10), (0.05, 0.05, 0.22), BLUE, 0.1, foot=0.8)
    for q in range(5):
        p = c0.lerp(c1, (q + 0.5) / 5)
        cyl(k, p + V((0, -0.585, 0)), p + V((0, 0.585, 0)), 0.038, 8, col=lambda i, j: mix(BRIGHT, rusty(V((j * 0.1, i, 0)), 0.3), 0.45 + 0.25 * ((j * 7) % 3 == 0)), ends=False)
    # A reel of tie wire on a bracket on the belt's side, and the wool that gets everywhere.
    rc = V((X0 + 0.55, -YW - 0.20, 0.58))
    turned(k, rc + V((0, -0.05, 0)), rc + V((0, 0.05, 0)), [(0.05, 0), (0.24, 0), (0.24, 0.12), (0.17, 0.12), (0.19, 0.5), (0.17, 0.88), (0.24, 0.88), (0.24, 1), (0.05, 1)], 12,
           col=lambda i, j: tint(BLACK, 1.3) if i in (0, 1, 2, 6, 7, 8) else mix(BRIGHT, rusty(V((i, j, 0)), 0.5), 0.5 + 0.2 * (j % 2)))
    cyl(k, rc + V((0, -0.07, 0)), rc + V((0, 0.11, 0)), 0.02, 6)
    slab(k, rc + V((0, 0.105, -0.12)), (0.05, 0.02, 0.30), BLUE, A)
    tufts(k, [(rimp[0] + V((0.5, 0, 0)), (0, -0.4, -1), (0, -1, 0)), (rimp[1] + V((0, 0.5, 0)), (0.4, 0, -1), (1, 0, 0)), (rimp[3] + V((0.9, 0, -0.02)), (0, 0.3, -1), (0, 1, 0)), (rimp[3] + V((0, -0.8, 0)), (-0.4, 0, -1), (-1, 0, 0)),
              ((X0 - 0.10, 0.3, FL), (-0.6, 0.1, -1), (-1, 0, 0)), ((0.3, -YW - 0.09, TOP + 0.045), (0, -0.5, -1), (0, -1, 0))], 3)
    for x, yy, r in ((-0.75, 0.80, 0.04), (0.55, -0.92, 0.035), (0.2, 0.95, 0.03)):
        k.blob((x, yy, r * 0.5), (r * 1.5, r, r * 0.7), lambda p, j: tint(mix(WOOL, WOOL_GREASE, 0.35), 0.72 + 0.3 * ((p * 3 + j) % 3) / 2), sides=6, rings=3, lump=0.25, seed=x * 9)
    return k


def lerp(a, b, t): return a + (b - a) * t


def hydraulic_ram():
    """The ram carriage: origin on the chamber floor under the middle of the platen's face,
    which looks toward -x; the carriage and the piston rod run back toward +x."""
    k = Kit(seed=332); k.place(); A = -0.12
    w, h, L = YW - 0.012, 0.69, 0.95
    # The platen: a thick plate with upright grooves for the tie needles.
    quad(k, (0, w, 0.004), (0, -2 * w, 0), (0, 0, h), 12, 3, None, foot=0.0, tone=lambda p, c: mix(tint(c, 0.75 if int((p.y + w) / (2 * w) * 12 + 0.5) % 3 == 1 else 1.0), INSIDE, 0.45))
    # The carriage: a box whose top plate shuts the hopper's throat as it goes forward.
    quad(k, (0, -w, h), (L, 0, 0), (0, 2 * w, 0), 5, 4, YELLOW, amount=A, foot=0.0, tone=lambda p, c: mix(c, INSIDE, 0.35 * step(0.3, 0.8, n3(p.x * 2.0, p.y * 9.0, 5.0))))
    stripes(k, (L - 0.01, -w, h + 0.0015), (0, 2 * w, 0), (-0.15, 0, 0), 10)
    for s in (-1, 1):
        o, U = ((0, s * w, 0.004), (L, 0, 0)) if s < 0 else ((L, s * w, 0.004), (-L, 0, 0))
        quad(k, o, U, (0, 0, h), 4, 2, YELLOW, amount=A, foot=0.0)
    quad(k, (L, w, 0.004), (0, -2 * w, 0), (0, 0, h), 4, 2, YELLOW, amount=A, foot=0.0)
    for y in (-0.36, 0.0, 0.36): slab(k, (L + 0.006, y, h / 2), (0.012, 0.05, h - 0.06), YELLOW, A)
    # The rod's eye on the back, and the rod itself, bright with a film of oil.
    cz = ROD_Z - TIERS[3]["ram_rest"][2]
    cast(k, (L, 0, cz - 0.11), (0.14, 0.24, 0.22), 0.02, None, -0.2)
    rodl = 1.12
    def col(i, j): return mix(tint(BRIGHT, 0.9 + 0.25 * n3(i * 3.1, j * 1.7, 2.0)), GREASE, 0.10 + 0.25 * (i == 0))
    k.tube([(L + 0.06 + rodl * i / 4, 0, cz) for i in range(5)], 0.062, 10, col)
    return k


PARTS = (("Baler2", screw_press, True), ("Baler2Ram", screw_ram, False), ("Baler3", hydraulic, True), ("Baler3Ram", hydraulic_ram, False))


def build(out, only=()):
    for name, make, grounded in PARTS:
        if only and name not in only: continue
        k = make(); spec = TIERS[int(name[5])]; budget = spec["budget" if grounded else "ram_budget"]
        lift = 0.0 if grounded else 10.0
        k.P = [(p[0], p[1], p[2] + lift) for p in k.P]
        occlude(k, reach=0.30 if name == "Baler3" else 0.22)
        hidden(k, getattr(k, "walls", (0, 0)))
        k.P = [(p[0], p[1], p[2] - lift) for p in k.P]
        k.C = [(*c[:3], clamp(c[3], 0.2, 1.0)) for c in k.C]
        nt = k.write(os.path.join(out, name + ".bytes"), "balers")
        lo, hi = ([round(f(p[a] for p in k.P), 3) for a in range(3)] for f in (min, max))
        print(f"[balers] {name}: {nt} of {budget} triangles, bounds {lo} {hi}{'' if nt <= budget else '  OVER BUDGET'}")
    for t, s in TIERS.items():
        print(f"[balers] tier {t}: wool falls in at {s['mouth']}, the bale leaves at {s['out']}; {s['ram']} slides from {s['ram_rest']} (open) to {s['ram_end']} (pressed)")


if __name__ == "__main__":
    build(sys.argv[1] if len(sys.argv) > 1 and os.path.isdir(sys.argv[1]) else "/tmp", sys.argv[2:])

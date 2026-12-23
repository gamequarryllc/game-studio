"""The hand wool press beside the basket (the "baler"): a tall two-box shearing-shed press of
the 1900s, in world metres at its spot, for Materials/Prop (wood grain 1).

Run headless:  python3 press.py <out-dir>        writes Baler.bytes

Two boxes of upright red-oxide boards stand one on the other on sill timbers, held by bolted
battens, iron rods and straps; the lower box has a hinged door. Two posts carry a crosshead:
a rope from the ratchet drum on the +x side runs over it to the ram, which is in woolline.py. Fleece spills
over the rim, a hessian pack hangs out on the sunny side, a tuft is caught in the door.
Vertex colours carry the paint (red to grey timber), rust, dust, mud and a baked occlusion;
chips of bare wood and the stencilled letters are small crisp facets laid on the boards.

Local axes: x along the front, y toward the front (world +z), origin (119.25, 51.2). The
basket is at local (-1.25, 0.8), so the gear is on the far side, +x, and nothing passes
x = -0.6. Blender axes: (X, Y, Z) = world (x, z, up).
"""
import math, os, struct, sys
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from campkit import Kit, tint, mix, grain, ground, clamp

RED = (0.40, 0.148, 0.105, 0.78)        # red oxide in oil, twenty summers old
RED_PALE = (0.50, 0.265, 0.205, 0.9)      # where it has chalked
RED_DARK = (0.265, 0.105, 0.08, 0.8)    # greasy with lanolin, or never in the sun
TIMBER = (0.43, 0.38, 0.32, 0.92)      # bare board, silvered
TIMBER_DARK = (0.27, 0.23, 0.19, 0.93)
IRON = (0.165, 0.15, 0.14, 0.55)
RUST = (0.37, 0.195, 0.10, 0.88)
WHITE = (0.74, 0.70, 0.60, 0.85)
WOOL = (0.775, 0.70, 0.545, 0.97)
WOOL_GREASE = (0.50, 0.405, 0.255, 0.95)
HESSIAN = (0.435, 0.355, 0.24, 0.98)
STRIPE = (0.22, 0.27, 0.37, 0.97)
ROPE = (0.55, 0.46, 0.31, 0.95)
DUST = (0.43, 0.385, 0.32, 0.96)
GRASS = (0.25, 0.30, 0.11, 0.95)

CX = -0.10                              # the boxes' centre, a little toward the basket
UPPER = 0.72                            # the crosshead stands this much over the old one: the ram hangs under it
DOOR = (0.335, 0.357, 0.843)             # the lower box's door: half its width, foot and top, between the battens
HINGE = (CX + 0.340, 0.327)             # its pins (x, y): on the side away from the lorries
PIT = 0.34                              # the wool is trodden down this deep where the ram comes down
LOW = (0.37, 0.315, 0.20, 1.00)         # half width, half depth, foot, top
UP = (0.355, 0.30, 1.055, 1.63)
POST_Y = -0.165


def n3(a, b, c=0.0): return noise.noise(Vector((a, b, c)))


def step(a, b, v):
    t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t)


class Face:
    """One side of a box. u runs left to right as its viewer sees it, z up, d outward."""
    def __init__(self, name, box):
        hw, hd = box[0], box[1]
        n = {"front": (0, 1, 0), "back": (0, -1, 0), "right": (1, 0, 0), "left": (-1, 0, 0)}[name]
        self.name, self.N = name, Vector(n)
        self.U = Vector((-n[1], n[0], 0))
        self.half = hw if n[1] else hd
        self.O = Vector((CX, 0, 0)) + self.N * (hd if n[1] else hw)
        self.sun = {"left": 1.0, "front": 0.55, "right": 0.15, "back": 0.1}[name]

    def at(self, u, z, d=0.0): return self.O + self.U * u + self.N * d + Vector((0, 0, z))


def smear(z, seed): return 0.5 + 0.5 * n3(z * 3.0, seed, 4.0)


def paint(u, z, seed, sun, wear):
    """What is left of the paint u across and z up a board."""
    wood = grain(TIMBER, z, u, seed, 0.8)
    red = mix(RED, RED_PALE, clamp(0.12 + 0.35 * sun + 0.8 * n3(u * 3.0 + seed, z * 1.7, 2.0)))
    red = mix(red, RED_DARK, clamp(0.75 * n3(u * 5.0, z * 2.2 + seed, 11.0) + 0.1))
    red = tint(red, 1.0 + 0.36 * n3(u * 48.0 + seed, z * 1.6, 1.0) + 0.14 * n3(u * 90.0, z * 6.0, seed))
    f = n3(u * 24.0 + seed, z * 3.4, 5.0) + 0.5 * n3(u * 60.0, z * 11.0, seed + 8.0)
    return mix(red, wood, step(0.10, 0.30, f - 0.27 + wear))


# ---- timber -----------------------------------------------------------------------------------
def board(k, F, u0, u1, z0, z1, seed, bands, off=0.0, foot=False, rim=False, nl=11):
    """An upright board, its long edges rounded and its face a grid fine enough for flaking
    paint; the back is never seen. bands: heights of battens crossing it (rubbed, dusty)."""
    c, t = 0.005, 0.020
    w = u1 - u0
    us = [(u0, -t), (u0 + c, 0.0)] + [(u0 + w * q + k.rng.uniform(-0.006, 0.006), 0.0) for q in (0.3, 0.5, 0.7)] + [(u1 - c, 0.0), (u1, -t)]
    cup = k.rng.uniform(-0.004, 0.003)
    tone = k.rng.uniform(0.84, 1.14)
    verts, cols = [], []
    n = len(us)
    for l in range(nl + 1):
        zz = z0 + (z1 - z0) * l / nl
        if 0 < l < nl: zz += k.rng.uniform(-0.006, 0.006)
        for i, (u, d) in enumerate(us):
            mid = 1.0 - (2.0 * (u - u0) / w - 1.0) ** 2
            zr = zz + (0.006 * n3(u * 20.0, seed, 1.0) if rim and l == nl else 0.0)
            wear = 0.10 * F.sun
            if i in (1, n - 2): wear += 0.24
            if rim: wear += 0.5 * step(z1 - 0.13, z1, zz)
            if foot: wear += 0.36 * (1.0 - step(0.2, 0.42, zz))
            for b in bands: wear += 0.16 * math.exp(-((zz - b - 0.05) / 0.035) ** 2)
            col = tint(paint(u, zz, seed, F.sun, wear), tone)
            for b in bands:                                   # dust above each batten, damp dirt below
                if zz > b: col = mix(col, DUST, 0.42 * math.exp(-((zz - b - 0.035) / 0.03) ** 2) * smear(u * 9.0, seed))
                else: col = tint(col, 1.0 - 0.32 * math.exp(-((b - 0.035 - zz) / 0.05) ** 2))
            if i in (0, n - 1): col = tint(TIMBER_DARK, 0.45)
            if rim: col = mix(col, WOOL_GREASE, 0.28 * step(z1 - 0.1, z1, zz))
            if foot: col = ground(col, zz - 0.15, n3(u * 9.0, seed, 2.0), 0.9)
            verts.append(F.at(u, zr, off + d + cup * mid * (d == 0.0))); cols.append(col)
    b0 = len(k.P)
    k.add(verts, [(l * n + i, l * n + i + 1, (l + 1) * n + i + 1, (l + 1) * n + i) for l in range(nl) for i in range(n - 1)], cols, True)
    for q in range(b0, len(k.P)):                             # the face stays flat, only its edge turns
        i = (q - b0) % n
        k.N[q] = tuple((F.N + F.U * (0.45 if i == n - 2 else -0.45 if i == 1 else 0.0)).normalized()) if 0 < i < n - 1 else tuple(F.U * (1 if i else -1))
    if rim:                                                   # the sawn top, end grain and all
        top = verts[nl * n:]
        k.add(top, [(0, 1, 5, 6), (1, 2, 4, 5), (2, 3, 4)], [tint(TIMBER, 0.62 + 0.3 * (i % 2)) for i in range(n)], False)


def timber(k, a, b, w, h, painted=0.8, seed=None, ns=1, nl=5, bevel=0.008, foot=1.0, dusty=0.5, base=TIMBER, roll=0.0, bow=0.0, scars=8.0):
    """campkit's plank (worn arrises, grain, end grain) with the red paint laid over it, gone
    from the arrises and the top, then mud at the foot."""
    seed = k.rng.uniform(0, 60) if seed is None else seed
    b0 = len(k.P)
    k.plank(a, b, w, h, base, ns=ns, nl=nl, bevel=bevel, seed=seed, moss=0.0, wear=0.8, end=0.62, roll=roll, bow=bow)
    ax = (Vector(b) - Vector(a)).normalized()
    ring = 4 * (ns + 1); r = (Vector(b) - Vector(a)).to_track_quat("X", "Z").to_matrix() @ Matrix.Rotation(roll, 3, "X")
    for q in range(ring * (nl + 1)):                          # true faces; the normals turn only over the worn arris
        k.N[b0 + q] = tuple(r @ Vector(((0, 1, 0), (0, 0, 1), (0, -1, 0), (0, 0, -1))[q % ring // (ns + 1)]))
    tone = k.rng.uniform(0.85, 1.12); painted -= 0.15 * k.rng.random(); a0 = Vector(a); L = (Vector(b) - a0).length
    for i in range(b0, len(k.P)):
        p, nn, c = Vector(k.P[i]), Vector(k.N[i]), k.C[i]
        along = p.dot(ax); across = (p - ax * along).length * 7.0
        end = abs(nn.dot(ax)) > 0.9
        lum = 0.55 + 0.45 * clamp((c[0] + c[1] + c[2]) / 1.1, 0.45, 1.35)
        tip = along - a0.dot(ax); tip = min(tip, L - tip)
        f = n3(along * 6.0 + seed, across * 2.3, 3.0) + 0.6 * n3(along * 19.0, across * 6.0, seed)
        keep = clamp(painted + 0.12 - 0.22 * f - 0.40 * max(0.0, nn.z) - 0.3 * end - 0.45 * (tip < 0.03) * (0.6 + f))
        red = tint(mix(RED, RED_DARK, clamp(0.35 + 0.30 * n3(along * 2.5, seed, 1.0))), lum * tone)
        c = mix(c, red, keep)
        if nn.z > 0.6: c = mix(c, DUST, dusty * (0.55 + 0.45 * n3(along * 9.0, across, seed)))
        if foot: c = ground(c, p.z, n3(p.x * 4.0, p.y * 4.0, seed), foot)
        k.C[i] = c
    # Chips off the arrises and faces, crisp and long with the grain.
    a = a0; rnd = k.rng
    for q in range(round(L * scars)):
        face = rnd.choice((0, 1, 2)); hw, hh = (h / 2, w / 2) if face in (0, 2) else (w / 2, h / 2)
        n = r @ Vector(((0, 1, 0), (0, 0, 1), (0, -1, 0))[face]); t = ax.cross(n)
        l = rnd.uniform(0.012, 0.045); v = rnd.uniform(0.004, 0.014)
        at = rnd.random()                                     # by the ends and the bolts first, then anywhere
        at = rnd.choice((0.0, L)) + 0.0 if at < 0.4 else rnd.choice((0.13, 0.5, 0.87)) * L if at < 0.75 else rnd.uniform(0.0, L)
        at = min(max(at + rnd.gauss(0, 0.035), 0.012 + l), L - 0.012 - l); across = rnd.choice((-1, 1)) * (hw - 0.009 - v) if rnd.random() < 0.7 else rnd.uniform(-hw, hw) * 0.6
        o = a + ax * at + t * across + n * (hh + 0.002)
        col = ground(tint(TIMBER, rnd.uniform(0.6, 1.1)), o.z, 0.0, foot)
        ring = [o + ax * l * x * rnd.uniform(0.7, 1.1) + t * v * y * rnd.uniform(0.6, 1.0) for x, y in ((-1, 0), (-0.4, -1), (0.6, -0.8), (1, 0.1), (0.1, 1))]
        if (ring[1] - ring[0]).cross(ring[2] - ring[0]).dot(n) < 0: ring.reverse()
        k.add(ring, [(0, 1, 2), (0, 2, 3), (0, 3, 4)], [tint(col, rnd.uniform(0.75, 1.15)) for _ in ring], False)


# ---- iron -------------------------------------------------------------------------------------
def rusty(p, amount=0.5, k=1.0):
    r = n3(p.x * 13.0, p.y * 13.0, p.z * 13.0) + 0.5 * n3(p.x * 41.0, p.y * 41.0, p.z * 41.0)
    return tint(mix(IRON, RUST, clamp(amount + 1.1 * r)), k * (1.0 + 0.35 * n3(p.x * 60.0, p.z * 60.0, p.y * 60.0)))


def strap(k, F, pts, w, t=0.006, d=0.0, amount=0.5):
    """Flat wrought iron laid on a face along (u, z) pts; w may be one width per point."""
    ws = w if isinstance(w, (list, tuple)) else [w] * len(pts)
    verts, cols = [], []
    for i, (u, z) in enumerate(pts):
        a, b = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
        dv = Vector((b[0] - a[0], b[1] - a[1])).normalized(); s = Vector((-dv.y, dv.x)) * ws[i] / 2
        for q, (e, h) in enumerate(((-1, 0.0), (-1, t), (1, t), (1, 0.0))):
            p = F.at(u + s.x * e, z + s.y * e, d + h); verts.append(p)
            cols.append(rusty(p, amount, 1.0 if q in (1, 2) else 0.7))
    fs = [(l * 4 + q, l * 4 + 4 + q, l * 4 + 5 + q, l * 4 + 1 + q) for l in range(len(pts) - 1) for q in range(3)]
    n = 4 * (len(pts) - 1)
    k.add(verts, fs + [(0, 1, 2, 3), (n + 3, n + 2, n + 1, n)], cols, False)


def bolt(k, p, N, size=0.017, plate=0.0, amount=0.5):
    """A square washer and a square nut."""
    p, N = Vector(p), Vector(N).normalized()
    a = N.cross(Vector((0, 0, 1)))
    a = a.normalized() if a.length > 0.1 else Vector((1, 0, 0))
    b = N.cross(a); sp = k.rng.uniform(0, 1.0)
    def prism(r0, r1, d0, d1, sides, spin, shade):
        ring = [p + (a * math.cos(spin + 2 * math.pi * j / sides) + b * math.sin(spin + 2 * math.pi * j / sides)) * r + N * d for r, d in ((r0, d0), (r1, d1)) for j in range(sides)]
        fs = [(j, (j + 1) % sides, sides + (j + 1) % sides, sides + j) for j in range(sides)]
        caps = [(sides, sides + j, sides + j + 1) for j in range(1, sides - 1)]
        cols = [tint(rusty(v, amount), shade * (0.75 if i < sides else 1.1)) for i, v in enumerate(ring)]
        k.add(ring, fs + caps, cols, False)
    if plate:
        t = math.pi / 4 + sp * 0.1
        ring = [p + (a * math.cos(t + math.pi / 2 * j) + b * math.sin(t + math.pi / 2 * j)) * plate + N * 0.004 for j in range(4)]
        k.add(ring, [(0, 1, 2, 3)], [tint(rusty(v, amount), 0.8) for v in ring], False)
    d0 = 0.005 if plate else 0.0
    prism(size * 1.1, size * 0.98, d0, d0 + size * 0.85, 4, sp, 1.1)


def rod(k, pts, r, amount=0.5, sides=4, caps=True):
    pts = [Vector(p) for p in pts]
    k.tube(pts, r, sides, lambda i, j: rusty(pts[i] + Vector((0.01 * j, 0, 0)), amount), caps=caps)


# ---- marks on the boards ------------------------------------------------------------------------
def chips(k, F, spans, z0, z1, count, skip, off=0.0, letters=()):
    """Flakes of paint gone down to the wood: long crisp facets, mostly off the board edges."""
    rnd = k.rng
    for _ in range(count):
        a, b = rnd.choice(spans)
        h = rnd.uniform(0.012, 0.05) * rnd.uniform(0.6, 1.5); w = min(rnd.uniform(0.004, 0.012), h * 0.45)
        edge = rnd.random()
        u = a + 0.009 + w if edge < 0.33 else b - 0.009 - w if edge < 0.66 else rnd.uniform(a + 0.02, b - 0.02)
        z = z0 + (z1 - z0) * rnd.random() ** 1.15
        if any(abs(z - s) < 0.032 + h for s in skip): continue
        n = rnd.choice((5, 6, 7)); sp = rnd.uniform(0, 6)
        dark = tint(TIMBER, rnd.uniform(0.62, 1.12))
        ring = []
        for j in range(n):
            t = sp + 2 * math.pi * j / n; q = rnd.uniform(0.6, 1.15)
            ring.append((clamp(u + w * q * math.cos(t), a + 0.008, b - 0.008), z + h * q * math.sin(t)))
        k.add([F.at(x, y, off + 0.0022) for x, y in ring], [(0, j, j + 1) for j in range(1, n - 1)],
              [tint(dark, rnd.uniform(0.72, 1.15)) for _ in ring], False)


def weep(k, F, u, z, length, off, w=0.009):
    """A rust streak running down from a bolt, fading into the paint."""
    rnd = k.rng
    for q in range(2):
        l = length * rnd.uniform(0.5, 1.1); x = u + rnd.uniform(-0.008, 0.008); s = w * rnd.uniform(0.5, 1.0)
        a, b = mix(RUST, RED_DARK, 0.25), mix(RED, RUST, 0.25)
        k.add([F.at(x - s, z, off + 0.0025), F.at(x - s * 0.2, z - l, off + 0.0025), F.at(x + s * 0.3, z - l * 0.93, off + 0.0025), F.at(x + s, z, off + 0.0025)],
              [(0, 1, 2, 3)], [a, b, b, a], False)


ARC = lambda cx, cy, rx, ry, a0, a1, n: [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * q / n)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * q / n))) for q in range(n + 1)]
GLYPHS = {   # stencil letters: strokes in a unit square, broken by the bridges a cut plate needs
    "W": (1.25, [[(0, 1), (0.27, 0.02)], [(0.33, 0.06), (0.5, 0.72)], [(0.5, 0.72), (0.69, 0.06)], [(0.73, 0.02), (1, 1)]]),
    "O": (0.95, [ARC(0.5, 0.5, 0.45, 0.47, 98, 262, 6), ARC(0.5, 0.5, 0.45, 0.47, -82, 82, 6)]),
    "L": (0.8, [[(0.1, 1), (0.1, 0.0)], [(0.26, 0.05), (0.95, 0.05)]]),
    "P": (0.85, [[(0.1, 1), (0.1, 0.0)], [(0.26, 0.95), (0.6, 0.95)] + ARC(0.6, 0.71, 0.32, 0.24, 90, -90, 5) + [(0.26, 0.47)]]),
    "R": (0.9, [[(0.1, 1), (0.1, 0.0)], [(0.26, 0.95), (0.6, 0.95)] + ARC(0.6, 0.72, 0.3, 0.23, 90, -90, 5) + [(0.26, 0.49)], [(0.55, 0.42), (0.95, 0.0)]]),
    "E": (0.8, [[(0.1, 1), (0.1, 0.0)], [(0.26, 0.95), (0.92, 0.95)], [(0.26, 0.5), (0.75, 0.5)], [(0.26, 0.05), (0.92, 0.05)]]),
    "S": (0.85, [ARC(0.5, 0.74, 0.38, 0.22, 25, 268, 6), ARC(0.5, 0.27, 0.4, 0.23, 82, -155, 6)]),
    "N": (0.95, [[(0.08, 1), (0.08, 0.0)], [(0.2, 0.92), (0.8, 0.08)], [(0.92, 1), (0.92, 0.0)]]),
    "o": (0.6, [ARC(0.5, 0.75, 0.38, 0.24, 98, 262, 4), ARC(0.5, 0.75, 0.38, 0.24, -82, 82, 4), [(0.2, 0.34), (0.8, 0.34)]]),
    "2": (0.85, [ARC(0.5, 0.7, 0.38, 0.27, 165, -30, 6) + [(0.12, 0.06)], [(0.24, 0.05), (0.92, 0.05)]]),
    " ": (0.45, []),
}


def stencil(k, F, text, u, z, h, off, gaps, wear=0.0, pen=0.085):
    """Letters centred on u, each stroke a run of short pieces so that the wear can eat it."""
    rnd = k.rng
    wide = h * 0.72; space = h * 0.2
    total = sum(GLYPHS[c][0] * wide + space for c in text) - space
    def spoilt(x):
        n = 0
        for c in text:
            for st in GLYPHS[c][1]:
                for a, b in zip(st, st[1:]):
                    n += sum(min(abs(x + (a[0] + (b[0] - a[0]) * q) * GLYPHS[c][0] * wide - g) for g in gaps) < 0.009 for q in (0.0, 0.25, 0.5, 0.75, 1.0)) * math.dist(a, b)
            x += GLYPHS[c][0] * wide + space
        return n
    x = min((u - total / 2 + 0.002 * q for q in range(-10, 11)), key=spoilt)
    for ch in text:
        gw, strokes = GLYPHS[ch]
        for st in strokes:
            p = [Vector((x + a * gw * wide, z + b * h)) for a, b in st]
            for a, b in zip(p, p[1:]):
                d = b - a; m = max(1, round(d.length / 0.022)); d.normalize(); s = Vector((-d.y, d.x)) * h * pen
                ends = [s * rnd.uniform(0.84, 1.04) for _ in range(m + 1)]
                for q in range(m):
                    e0, e1 = a.lerp(b, q / m), a.lerp(b, (q + 1) / m)
                    c = (e0 + e1) / 2
                    f = n3(c.x * 21.0 + 3.0, c.y * 9.0, 6.0) + 0.6 * n3(c.x * 60.0, c.y * 25.0, 2.0)
                    if f + wear > 0.42 or min(abs(c.x - g) for g in gaps) < 0.0015: continue
                    s0, s1 = ends[q], ends[q + 1]
                    t = clamp(0.34 + 1.1 * (f + wear))
                    col = lambda: mix(WHITE, RED_PALE, clamp(min(t, 0.42) + rnd.uniform(-0.12, 0.22)))
                    k.add([F.at(*(v), off + 0.0030) for v in (e0 - s0, e1 - s1, e1 + s1, e0 + s0)], [(0, 1, 2, 3)], [col() for _ in range(4)], False)
        x += gw * wide + space


# ---- wool, hessian, rope --------------------------------------------------------------------------
def fleece(k):
    """The last armfuls, trodden down in the open top: a low mound of matted wool under many
    crimped locks lying every way across each other, some of them over the edge."""
    na, rings = 60, 11
    hw, hd, top = UP[0], UP[1], UP[3]
    rnd = k.rng
    def edge(a, grow):
        c, s = math.cos(a), math.sin(a)
        r = (abs(c / (hw + grow)) ** 5 + abs(s / (hd + grow)) ** 5) ** -0.2
        return r * c, r * s
    def drop(a): return 0.045 + 0.05 * clamp(0.5 + 1.4 * n3(math.cos(a) * 3.0 + 9.0, math.sin(a) * 3.0, 7.0))
    def mound(a, t):
        """The mound's surface: a the way round, t from the crown (0) over the rim to the hem (1)."""
        if t < 0.68:
            q = t / 0.68; x, y = edge(a, 0.012); x *= q; y *= q
            well = clamp((0.96 - q) / 0.36); z = top + 0.045 - PIT * well * well * (3 - 2 * well) + 0.045 * n3(x * 4.5 + 2.0, y * 4.5, 2.0) + 0.035 * n3(x * 9.0, y * 9.0, 4.0)
        else:
            q = (t - 0.68) / 0.32
            x, y = edge(a, 0.012 + 0.030 * math.sin(min(1.0, q * 1.5) * math.pi / 2) - 0.03 * q ** 4)
            z = top + 0.035 - (0.035 + drop(a)) * q ** 1.4 + 0.045 * n3(x * 4.5 + 2.0, y * 4.5, 2.0) * (1 - q)
        # Matted into clumps the size of a fist, creased between.
        d = noise.voronoi(Vector((x * 11.0 + 0.5 * n3(x * 8.0, y * 8.0, 1.0), y * 11.0 + 0.5 * n3(x * 8.0, y * 8.0, 6.0), z * 9.0)))[0]
        puff = clamp((d[1] - d[0]) / 0.5) ** 0.6
        out = Vector((x * 0.8, y * 0.8, 0.5 if t < 0.68 else 0.1)).normalized()
        creased[(round(a, 4), round(t, 4))] = puff
        return Vector((CX + x, y, z)) + out * (0.045 * (puff - 0.55)) * (1.0 if t < 0.9 else 0.3)
    creased = {}
    verts = [mound(2 * math.pi * i / na, j / rings) for j in range(rings + 1) for i in range(na)]
    cols = [tint(mix(WOOL, WOOL_GREASE, clamp(0.75 - 0.75 * p + 0.5 * n3(v.x * 6.0, v.y * 6.0, v.z * 6.0))), 0.56 + 0.24 * p + 0.16 * n3(v.x * 50.0, v.y * 50.0, v.z * 50.0)) for v, p in zip(verts, creased.values())]
    k.add(verts, [(j * na + i, (j + 1) * na + i, (j + 1) * na + (i + 1) % na, j * na + (i + 1) % na) for j in range(rings) for i in range(na)], cols, True)

    def skin(a, t):
        """The same as the mesh has it, so that nothing laid on it sinks in or floats."""
        x = (a / (2 * math.pi) * na) % na; y = clamp(t) * rings
        i, j = int(x) % na, min(rings - 1, int(y)); x -= int(x); y -= j
        at = lambda i, j: verts[j * na + i % na]
        return at(i, j).lerp(at(i + 1, j), x).lerp(at(i, j + 1).lerp(at(i + 1, j + 1), x), y)

    def staple(a, t, turn, length, r, rows, lift, thin=False):
        """One lock, following the mound: crimped across its length, blunt or trailing off."""
        ph, tone, grease = rnd.uniform(0, 6), rnd.uniform(0.90, 1.10), rnd.uniform(-0.1, 0.35)
        V, N, C = [], [], []
        pa, pt = a, t; step_ = length / rows
        us = (-1, 1) if thin else (-1, 0, 1)
        for q in range(rows + 1):
            f = q / rows
            c = skin(pa, min(pt, 1.0))
            e = 0.05
            n = (skin(pa, min(pt, 0.95) + e) - skin(pa, min(pt, 0.95) - e)).cross(skin(pa + 0.06, min(pt, 1.0)) - skin(pa - 0.06, min(pt, 1.0))).normalized()
            if n.dot(Vector((c.x - CX, c.y, 0.3))) < 0: n = -n
            if pt > 1.0: c = c - Vector((0, 0, (pt - 1.0) * 0.33))
            down = (skin(pa, min(pt, 0.95) + e) - skin(pa, min(pt, 0.95) - e)).normalized()
            around = n.cross(down)
            if around.dot(skin(pa + 0.06, min(pt, 1.0)) - skin(pa - 0.06, min(pt, 1.0))) < 0: around = -around
            d = down * math.cos(turn) + around * math.sin(turn)
            side = n.cross(d)
            wave = (-1) ** q
            wide = r * ((0.55, 1.0)[min(q, 1)] if f < 0.3 else 1.0 - (0.80 if thin else 0.55) * ((f - 0.3) / 0.7) ** 2)
            hump = lift * (0.25 + math.sin(math.pi * min(1.0, 0.12 + 0.9 * f)))
            c = c + side * wave * r * (0.26 if thin else 0.16) + n * (hump + wave * r * (0.15 if thin else 0.10))
            for u in us:
                V.append(c + side * u * wide - n * (0.5 * r * (u != 0) * (not thin)))
                N.append((n + side * u * 0.45 + d * wave * 0.30).normalized())
                C.append(tint(mix(WOOL, WOOL_GREASE, clamp(grease + 0.40 * (1 - f) ** 2 + 0.22 * (u != 0) * (not thin) + 0.12 * wave)), tone * (0.88 + 0.14 * wave + 0.08 * (u == 0) + 0.10 * f)))
            radius = max(0.12, math.hypot(c.x - CX, c.y))
            pt += step_ * math.cos(turn) / (0.50 if pt < 0.68 else 0.33); pa += step_ * math.sin(turn) / radius
            pt = max(0.02, pt); turn += rnd.gauss(0, 0.22) - 0.25 * math.sin(turn) * (pt > 0.7)
        m = len(us)
        k.raw(V, [f for q in range(rows) for u in range(m - 1) for f in ((q * m + u, q * m + m + u + 1, q * m + u + 1), (q * m + u, q * m + m + u, q * m + m + u + 1))], N, C)
    for q in range(14):                                       # matted clumps
        t = 0.70 * math.sqrt(1.0 - q / 14.0) + rnd.uniform(-0.05, 0.05)
        staple(q * 2.39996, max(0.03, t), rnd.gauss(0, 1.0 if t < 0.55 else 0.5), rnd.uniform(0.08, 0.13), rnd.uniform(0.024, 0.036), 4, rnd.uniform(0.004, 0.014))
    for q in range(84):                                       # over them the crimped staples, fine locks lying together
        t = 0.74 * math.sqrt(1.0 - q / 84.0) + rnd.uniform(-0.04, 0.04)
        a, turn, ln = q * 2.39996 + rnd.uniform(-0.2, 0.2), rnd.gauss(0, 1.5 if t < 0.58 else 0.6), rnd.uniform(0.09, 0.16)
        for w in (-1.5, -0.5, 0.5, 1.5):
            t1 = max(0.03, t + 0.022 * w * math.sin(turn) + rnd.uniform(-0.015, 0.015))
            staple(a + 0.012 * w * math.cos(turn) / (0.10 + 0.30 * t), t1, turn + 0.16 * w + rnd.gauss(0, 0.12), ln * rnd.uniform(0.65, 1.1), rnd.uniform(0.006, 0.011), 6, rnd.uniform(0.005, 0.020), True)
    for q in range(18):                                       # and wisps worked loose along the edge
        staple(2 * math.pi * (q + rnd.random()) / 18, rnd.uniform(0.66, 0.95), rnd.gauss(0, 0.8), rnd.uniform(0.07, 0.15), rnd.uniform(0.004, 0.008), 5, rnd.uniform(0.024, 0.040), True)


def lock(k, p, d, length, r, out):
    d = Vector(d).normalized(); side = d.cross(out)
    side = side.normalized() if side.length > 0.1 else Vector((1, 0, 0))
    ph = k.rng.uniform(0, 6); cr = k.rng.uniform(0.35, 0.75)
    pts = [p + d * length * q / 4 + side * r * cr * math.sin(ph + q * 1.9) + out * r * 0.4 * math.cos(ph + q * 1.7) for q in range(5)]
    tone = k.rng.uniform(0.82, 1.05)
    k.tube(pts, [r * 0.8, r, r * 0.85, r * 0.55, r * 0.06], 3,
           [tint(mix(WOOL, WOOL_GREASE, 0.12 + 0.14 * q), tone) for q in range(5)], caps=False, flat=0.5)


def pack(k, F, u0, u1, top, drop, off, seed, nu=12, nv=11, stripe=0.3):
    """The hessian wool pack: its mouth turned out over the rim, hanging in folds."""
    def node(i, j):
        s, t = i / nu, j / nv
        bottom = drop * (1.0 + 0.10 * n3(s * 3.0, seed, 1.0) + 0.09 * math.sin(s * 3.0 + seed))
        u = u0 + (u1 - u0) * (s + 0.05 * (0.5 - s) * t * 6.0) + 0.02 * math.sin(t * 4.0 + seed) * t
        if t < 0.15: q = t / 0.15; return F.at(u, top + 0.022 * math.sin(q * math.pi), -0.05 + (0.05 + off) * q)
        q = (t - 0.15) / 0.85
        amp = 0.006 + 0.026 * q
        fold = amp * math.sin(s * 9.0 + seed + 1.6 * math.sin(q * 2.4 + seed)) + 0.45 * amp * math.sin(s * 19.0 + 3.0 * q)
        d = off + 0.012 + amp * 1.3 + fold + 0.006 * n3(u * 12.0, q * 6.0, seed)
        if i in (0, nu): d = off * (1.0 - q) + 0.004
        if j == nv: d -= 0.012
        return F.at(u, top - bottom * q, d)
    def colour(i, j):
        s, t = i / nu, j / nv
        fold = math.sin(s * 9.0 + seed + 1.6 * math.sin((t - 0.15) / 0.85 * 2.4 + seed))
        c = tint(HESSIAN, 0.90 + 0.22 * fold + 0.3 * n3(s * 4.0, t * 5.0, seed) + 0.1 * (-1) ** (i + j) * 0.6)
        if abs(s - stripe) < 0.05: c = mix(c, STRIPE, 0.7 + 0.3 * n3(t * 9.0, seed))
        if j >= nv - 1: c = tint(c, 0.72)
        if j == nv - 2: c = tint(c, 1.08)
        return mix(c, TIMBER_DARK, clamp(0.55 * n3(s * 3.0 + 5.0, t * 3.0, seed + 3.0)))
    # j runs down, so u goes backwards to keep the outside out
    k.sheet(lambda i, j: node(nu - i, j), nu, nv, lambda i, j: colour(nu - i, j), double=False)
    for q in range(9):                     # threads out of the frayed hem
        p = node(k.rng.randrange(1, nu), nv)
        k.tube([p + F.N * 0.004, p + Vector((0, 0, -0.03)) + F.U * k.rng.uniform(-0.012, 0.012)], [0.0028, 0.0012], 3, tint(HESSIAN, 0.95), caps=False)


def cord(k, pts, r=0.011):
    k.tube(pts, r, 5, lambda i, j: tint(ROPE, 0.62 + 0.42 * ((i + j) % 2)), smooth=False, caps=False, twist=0.7)


def link(k, c, along, wide, l=0.034, w=0.020, r=0.0055):
    c, along, wide = Vector(c), Vector(along).normalized(), Vector(wide).normalized()
    pts = [c + along * l * math.cos(t) * (1.0 if abs(math.cos(t)) > 0.4 else 0.9) + wide * w * math.sin(t) for t in [2 * math.pi * q / 8 for q in range(9)]]
    rod(k, pts, r, 0.35, 3, caps=False)


# ---- the pressing gear ----------------------------------------------------------------------------
def ratchet(k, x, y, z, R=0.185, teeth=22, t=0.026):
    """A cast ratchet wheel in the plane of the box's side: hooked teeth, five spokes, a hub."""
    def at(r, a, dx): return Vector((x + dx, y + r * math.cos(a), z + r * math.sin(a)))
    h = t / 2
    for q in range(teeth):
        a0, a1 = 2 * math.pi * q / teeth, 2 * math.pi * (q + 1) / teeth
        v = [at(0.128, a0, -h), at(R, a0 + 0.03, -h), at(R - 0.030, a1, -h), at(0.128, a1, -h), at(0.128, a0, h), at(R, a0 + 0.03, h), at(R - 0.030, a1, h), at(0.128, a1, h)]
        cols = [rusty(p, 0.42, 1.0 if i % 4 not in (1, 2) else 1.35) for i, p in enumerate(v)]
        fs = [(4, 5, 6, 7), (0, 3, 2, 1), (1, 2, 6, 5), (0, 1, 5, 4), (3, 0, 4, 7)]
        k.add(v, fs, cols, False)
    for q in range(5):
        a = 0.4 + 2 * math.pi * q / 5
        p0, p1 = at(0.03, a, 0), at(0.134, a, 0)
        k.beam(p0, p1, 0.026, 0.018, rusty((p0 + p1) / 2, 0.45), 0.0)
    rod(k, [(x - 0.03, y, z), (x + 0.03, y, z)], 0.042, 0.4, 8)


def gear(k):
    ax, az = 0.16, 0.37                       # the axle, y and z
    for x, w in ((0.392, 0.048), (0.612, 0.060)):
        timber(k, (x, -0.36, 0.31), (x, 0.37, 0.31), w, 0.085, 0.45)
        for y in (-0.31, 0.32):
            timber(k, (x, y, 0.10), (x, y, 0.268), w * 0.9, 0.07, 0.35, nl=2)
        k.lathe([(0.04, 0.0), (0.04, 0.03), (0.028, 0.045), (0.0, 0.048)], (x, ax, 0.352), 8, lambda i, j: rusty(Vector((x, ax + j * 0.02, i * 0.02)), 0.4))
        for y in (-0.055, 0.055): bolt(k, (x, ax + y, 0.352), (0, 0, 1), 0.012)
    for y in (-0.315, 0.335): bolt(k, (0.642, y, 0.31), (1, 0, 0), 0.016, 0.03)
    rod(k, [(0.36, ax, az), (0.67, ax, az)], 0.019, 0.25, 7)
    ratchet(k, 0.500, ax, az)
    # Drum, wound with the rope that goes up over the crosshead.
    k.tube([(0.420, ax, az), (0.483, ax, az)], 0.055, 9, lambda i, j: tint(ROPE, 0.7 + 0.2 * (j % 2)))
    for q in range(4):
        cx = 0.428 + 0.016 * q
        k.tube([(cx + 0.012 * t / 9, ax + 0.062 * math.cos(2 * math.pi * t / 9), az + 0.062 * math.sin(2 * math.pi * t / 9)) for t in range(10)], 0.0095, 4,
               lambda i, j: tint(ROPE, 0.6 + 0.4 * ((i + j) % 2)), smooth=False, caps=False)
    # The lever: a long hardwood pole in an iron fork on the axle, laid back against the frame.
    foot, head = Vector((0.540, ax, az)), Vector((0.560, -0.40, 2.03))
    d = (head - foot).normalized()
    n = 9
    pts = [foot.lerp(head, 0.07 + 0.93 * q / n) + Vector((0, 0.012 * math.sin(q * 0.9), 0)) for q in range(n + 1)]
    rr = [0.034 - 0.013 * q / n for q in range(n + 1)]; rr[-1] = 0.017; rr[-2] = 0.0225
    def pole(i, j):
        c = grain((0.45, 0.36, 0.26, 0.8), pts[i].z, j * 0.021, 7.0, 0.9)
        return mix(c, (0.27, 0.18, 0.12, 0.5), 0.75) if i > n - 3 else c          # dark and slick from hands
    k.tube(pts, rr, 7, pole)
    for dx in (-0.036, 0.036):
        a, b = foot + Vector((dx, 0, 0)) - d * 0.05, foot + Vector((dx * 0.98, 0, 0)) + d * 0.34
        m = (a + b) / 2
        k.beam(a, b, 0.05, 0.009, rusty(m, 0.45), 0.0) if False else k.box(m, ((b - a).length, 0.009, 0.05), d.to_track_quat("X", "Z").to_matrix(), cols=[rusty(m + Vector((0, q * 0.03, q * 0.05)), 0.4) for q in range(8)])
    for q in (0.16, 0.28): bolt(k, foot + d * q + Vector((0.041, 0, 0)), (1, 0, 0), 0.014)
    bolt(k, (0.67, ax, az), (1, 0, 0), 0.02)
    # Pawls: one rides the lever, one on the bearer holds the load.
    for piv, tip in ((foot + d * 0.29 + Vector((-0.04, 0.05, 0)), Vector((0.500, ax + 0.055, az + 0.183))), (Vector((0.50, -0.16, 0.37)), Vector((0.500, ax - 0.168, az + 0.055)))):
        m = (piv + tip) / 2 + Vector((0, 0, 0.015))
        rod(k, [piv, m, tip], [0.017, 0.013, 0.007], 0.45, 5)
        rod(k, [piv - Vector((0.03, 0, 0)), piv + Vector((0.05, 0, 0))], 0.009, 0.4, 5)
    timber(k, (0.42, -0.165, 0.345), (0.585, -0.165, 0.345), 0.05, 0.04, 0.3, nl=2)


# ---- the frame ------------------------------------------------------------------------------------
def box_walls(k, box, count, bands, foot, rim, seed):
    hw, hd, z0, z1 = box
    out = {}
    for name in ("front", "left", "back", "right"):
        F = Face(name, box); n = count if name in ("front", "back") else count - 1
        cuts = [-F.half] + [-F.half + 2 * F.half * q / n + k.rng.uniform(-0.012, 0.012) for q in range(1, n)] + [F.half]
        spans = [(a + 0.0022, b - 0.0022) for a, b in zip(cuts, cuts[1:])]
        for q, (a, b) in enumerate(spans):
            if name == "front" and foot:                       # sawn through: the frame's foot and head, and the door between them
                seed_ = seed + q * 7.3 + len(name) * 3.1; tone_ = k.rng.uniform(-0.002, 0.003); w, d0, d1 = DOOR
                board(k, F, a, b, z0 + k.rng.uniform(-0.004, 0.004), d0 - 0.004, seed_, bands, tone_, True, False, 2)
                board(k, F, a, b, d1 + 0.004, z1, seed_, bands, tone_, True, False, 2)
                if q == 0: board(k, F, a, -w - 0.002, d0 - 0.004, d1 + 0.004, seed_, bands, tone_, True, False, 4)
                if q == n - 1: board(k, F, w + 0.002, b, d0 - 0.004, d1 + 0.004, seed_, bands, tone_, True, False, 4)
                t0 = len(k.T); board(k, F, max(a, -w), min(b, w), d0, d1, seed_, bands, tone_, True, False, 6); k.door |= set(range(t0, len(k.T)))
                continue
            board(k, F, a, b, z0 + k.rng.uniform(-0.004, 0.004), z1 + (k.rng.uniform(-0.012, 0.006) if rim else 0.0), seed + q * 7.3 + len(name) * 3.1, bands, k.rng.uniform(-0.002, 0.003), foot, rim, 5 if name == "right" else 8)
        dark = tint(TIMBER_DARK, 0.3)
        if not (name == "front" and foot): k.add([F.at(-F.half + 0.02, z0, -0.021), F.at(F.half - 0.02, z0, -0.021), F.at(F.half - 0.02, z1 - 0.03, -0.021), F.at(-F.half + 0.02, z1 - 0.03, -0.021)], [(0, 1, 2, 3)], dark, False)
        out[name] = (F, spans, cuts)
    return out


def press():
    k = Kit(seed=174)
    k.place()
    rnd = k.rng
    lowb, upb = (0.315, 0.885), (1.165, 1.50)
    # Sills on the grass, cross bearers and the floor of the lower box.
    for y in (-0.30, 0.30): timber(k, (-0.55, y, 0.052), (0.665, y, 0.052), 0.105, 0.115, 0.25, ns=2, nl=5, bevel=0.012, foot=1.0)
    for x in (-0.43, 0.23): timber(k, (x, -0.375, 0.150), (x, 0.375, 0.150), 0.10, 0.085, 0.4, nl=5, bevel=0.011)
    walls0 = len(k.T); k.door = set()
    lows = box_walls(k, LOW, 5, lowb, True, False, 3.0)
    ups = box_walls(k, UP, 5, upb, False, True, 41.0)
    hw, hd = LOW[0] - 0.012, LOW[1] - 0.012; dark = tint(TIMBER_DARK, 0.35)
    k.add([Vector((CX + x, y, 0.203)) for x, y in ((-hw, -hd), (-hw, hd), (hw, hd), (hw, -hd))], [(0, 1, 2, 3)], dark, False)
    k.add([Vector((CX + x, y, 0.992)) for x, y in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))], [(0, 1, 2, 3)], dark, False)
    # What the open door shows: the box's inside, dark with grease, and the door's own back and edges.
    ix, iy, z0, z1 = LOW[0] - 0.022, LOW[1] - 0.022, 0.212, 0.985
    def inner(a, b):
        nl = 4; P = [Vector(a).lerp(Vector(b), i / 3) + Vector((0, 0, z0 + (z1 - z0) * j / nl)) for j in range(nl + 1) for i in range(4)]
        k.add(P, [(j * 4 + i, j * 4 + i + 1, j * 4 + i + 5, j * 4 + i + 4) for j in range(nl) for i in range(3)], [grain(mix(TIMBER_DARK, WOOL_GREASE, 0.35), p.z, p.x + p.y, 5.0, 0.4) for p in P], False)
    inner((CX - ix, iy, 0), (CX - ix, -iy, 0)); inner((CX - ix, -iy, 0), (CX + ix, -iy, 0)); inner((CX + ix, -iy, 0), (CX + ix, iy, 0))
    k.add([Vector((CX + x, y, z0)) for x, y in ((-ix, -iy), (ix, -iy), (ix, iy), (-ix, iy))], [(0, 1, 2, 3)], mix(TIMBER_DARK, WOOL_GREASE, 0.5), False)
    F = lows["front"][0]; w, d0, d1 = DOOR; t0 = len(k.T); us = [-w + 2 * w * q / 4 for q in range(5)]
    for u0, u1 in zip(us, us[1:]):
        c = tint(mix(TIMBER_DARK, TIMBER, 0.6), k.rng.uniform(0.75, 1.15)); k.add([F.at(u1, d0, -0.021), F.at(u0, d0, -0.021), F.at(u0, d1, -0.021), F.at(u1, d1, -0.021)], [(0, 1, 2, 3)], [c, tint(c, 0.9), tint(c, 1.1), c], False)
    for z, up in ((d0, -1), (d1, 1)):
        P = [F.at(-w, z, 0.0), F.at(w, z, 0.0), F.at(w, z, -0.021), F.at(-w, z, -0.021)]; k.add(P if up > 0 else P[::-1], [(0, 1, 2, 3)], tint(TIMBER, 0.7), False)
    k.door |= set(range(t0, len(k.T)))
    k.walls = (walls0, len(k.T))                              # seen through the gaps: never culled
    # The joint: the upper box sits in a rebated collar bound with flat iron.
    for name in ("front", "left", "back", "right"):
        F = Face(name, LOW)
        e = 0.026 if name in ("front", "back") else -0.002
        timber(k, F.at(-F.half - e, 1.026, 0.004), F.at(F.half + e, 1.026, 0.004), 0.045, 0.058, 0.62, nl=4, dusty=0.6, scars=5.0)
        strap(k, F, [(-F.half - 0.004 + (2 * F.half + 0.008) * q / 3, 0.968) for q in range(4)], 0.034, 0.005, 0.003, 0.35)
        for q in (-0.7, 0.7): bolt(k, F.at(F.half * q, 0.968, 0.008), F.N, 0.009)
    # Battens round both boxes: the long ones run past the corners, where rods tie them.
    for box, bands, walls in ((LOW, lowb, lows), (UP, upb, ups)):
        for bi, z in enumerate(bands):
            for name in ("front", "back", "left", "right"):
                F, spans, _ = walls[name]
                long = name in ("front", "back")
                e = 0.062 if long else -0.004
                if name == "left": e = -0.004
                w, h = (0.052, 0.074) if box is LOW else (0.046, 0.066)
                timber(k, F.at(-F.half - e, z, w / 2 + 0.001), F.at(F.half + e, z, w / 2 + 0.001), w, h, 0.72 if name != "left" else 0.55, nl=4 if long else 3, dusty=0.65)
                us = [-F.half * 0.86, 0.0, F.half * 0.86] if long else [-F.half * 0.74, F.half * 0.74]
                for u in us:
                    if name == "left" and abs(F.at(u, 0).y - POST_Y) < 0.07: u = -0.03
                    bolt(k, F.at(u, z + rnd.uniform(-0.006, 0.006), w), F.N, 0.0145, 0.026)
                    weep(k, F, u, z - h / 2 + 0.002, rnd.uniform(0.06, 0.15), 0.002)
        for sx in (-1, 1):
            for name in ("front", "back"):
                F = walls[name][0]
                p = F.at(sx * (F.half + 0.036), 0, 0.026)
                a, b = p + Vector((0, 0, bands[0] - 0.075)), p + Vector((0, 0, bands[1] + 0.075))
                rod(k, [a, (a + b) / 2, b], 0.0085, 0.55)
                for zz, s in ((bands[1] + 0.036, 1), (bands[0] - 0.036, -1)): bolt(k, p + Vector((0, 0, zz)), (0, 0, s), 0.018)
    # Flat iron up the corners of the lower box.
    for name, u in (("front", 1), ("front", -1), ("left", 1), ("left", -1), ("back", 1), ("back", -1)):
        F = lows[name][0]
        strap(k, F, [(u * (F.half - 0.018), z) for z in (0.37, 0.5, 0.66, 0.83)], 0.034, 0.004, 0.002, 0.5)

    # The door of the lower box: two strap hinges, a hasp and an iron pin on its chain.
    F = lows["front"][0]; frame = len(k.T)
    for z in (0.445, 0.765):
        strap(k, F, [(-0.335, z), (-0.25, z), (-0.12, z + 0.002), (0.02, z), (0.05, z), (0.075, z)], [0.05, 0.046, 0.036, 0.026, 0.044, 0.012], 0.007, 0.003, 0.5)
        rod(k, [F.at(-0.340, z - 0.04, 0.012), F.at(-0.340, z + 0.04, 0.012)], 0.013, 0.45, 6)
        for u in (-0.27, -0.15, -0.03): bolt(k, F.at(u, z, 0.009), F.N, 0.0095)
        weep(k, F, -0.15, z - 0.018, 0.07, 0.002)
    for z in (0.415, 0.605, 0.80):
        strap(k, F, [(0.20, z), (0.27, z), (0.355, z)], [0.036, 0.030, 0.034], 0.008, 0.004, 0.5)
        rod(k, [F.at(0.300, z - 0.045, 0.021), F.at(0.300, z + 0.040, 0.021), F.at(0.300, z + 0.058, 0.030), F.at(0.285, z + 0.062, 0.042)], 0.0085, 0.4)
        rod(k, [F.at(0.278, z - 0.018, 0.012), F.at(0.278, z - 0.012, 0.034), F.at(0.322, z - 0.012, 0.034), F.at(0.322, z - 0.018, 0.012)], 0.006, 0.4, 4)
        weep(k, F, 0.300, z - 0.05, 0.10, 0.002)
    # An iron bow handle to swing it by.
    rod(k, [F.at(0.150, 0.52, 0.004), F.at(0.150, 0.535, 0.04), F.at(0.150, 0.66, 0.04), F.at(0.150, 0.675, 0.004)], 0.009, 0.4)
    # Wool caught in the door as it was pinned.
    e = lows["front"][2][4] - 0.0
    for q in range(8):
        z = 0.52 - 0.013 * q + rnd.uniform(-0.01, 0.01)
        lock(k, F.at(e, z, 0.0), F.N * 0.35 + Vector((0, 0, -1)) + F.U * rnd.uniform(-0.45, 0.3), rnd.uniform(0.07, 0.15), rnd.uniform(0.012, 0.02), F.N)

    k.door |= set(range(frame, len(k.T))); frame = len(k.T)
    # Posts at the sides, bolted to sill and boxes, and the crosshead they carry.
    for x, s in ((-0.522, -1), (0.322, 1)):
        timber(k, (x, POST_Y, 0.0), (x, POST_Y, 1.945 + UPPER), 0.078, 0.088, 0.66, ns=2, nl=6, bevel=0.010)
        for z in (0.24, 0.80, 1.16, 1.50): bolt(k, (x + s * 0.043, POST_Y, z), (s, 0, 0), 0.0165, 0.03)
        for z in (1.80 + UPPER, 1.905 + UPPER): bolt(k, (x, POST_Y + 0.045, z), (0, 1, 0), 0.014, 0.026)
        # a knee under the crosshead
        timber(k, (x - s * 0.035, POST_Y, 1.70 + UPPER), (x - s * 0.17, POST_Y, 1.90 + UPPER), 0.05, 0.045, 0.6, nl=3)
    timber(k, (-0.60, POST_Y, 1.965 + UPPER), (0.47, POST_Y, 1.965 + UPPER), 0.105, 0.095, 0.62, ns=2, nl=5, bevel=0.012, dusty=0.6)
    # Rope: up from the drum, over two sheaves. WoolLine.cs hangs the ram (woolline.py) from the second.
    G = 0.445
    for x in (G - 0.055, CX + 0.055):
        px = x
        k.tube([(px, POST_Y - 0.012, 2.028 + UPPER), (px, POST_Y + 0.012, 2.028 + UPPER)], 0.052, 10, lambda i, j: rusty(Vector((px + j * 0.03, i * 0.1, 2.0)), 0.35))
        for y in (-0.024, 0.024): k.box((px, POST_Y + y, 2.016 + UPPER), (0.05, 0.007, 0.07), colour=rusty(Vector((px, y, 2.0)), 0.4))
    up = [Vector((0.445, 0.10, 0.39)), Vector((0.447, 0.03, 0.9)), Vector((0.449, -0.05, 1.45)), Vector((0.450, POST_Y, 1.99 + UPPER)), Vector((0.436, POST_Y, 2.055 + UPPER)), Vector((G - 0.055, POST_Y, 2.086 + UPPER))]
    cord(k, up + [Vector((0.18, POST_Y, 2.079 + UPPER)), Vector((CX + 0.055, POST_Y, 2.086 + UPPER))], 0.0105)
    cord(k, [Vector((CX + 0.055, POST_Y, 2.086 + UPPER)), Vector((CX + 0.012, POST_Y + 0.045, 2.055 + UPPER)), Vector((CX - 0.002, POST_Y + 0.062, 1.99 + UPPER)), Vector((CX - 0.002, POST_Y + 0.066, 1.93 + UPPER))], 0.0105)

    # Letters, chips and what the shed has left on the paint.
    Ff, spans, cuts = ups["front"]
    stencil(k, Ff, "WOOL", -0.176, 1.350, 0.082, 0.003, cuts, -0.34)
    stencil(k, Ff, "PRESS", 0.160, 1.350, 0.082, 0.003, cuts, -0.60)
    stencil(k, Ff, "No", -0.055, 1.230, 0.082, 0.003, cuts, -0.34)
    stencil(k, Ff, "2", 0.055, 1.230, 0.082, 0.003, cuts, -0.34)
    Fb, bspans, bcuts = ups["back"]
    stencil(k, Fb, "WOOL", 0.03, 1.275, 0.13, 0.003, bcuts, -0.12)
    for walls, bands, z0, z1, n in ((lows, lowb, 0.22, 0.94, 30), (ups, upb, 1.07, 1.62, 26)):
        for name, m in (("front", 1.0), ("left", 1.2), ("back", 1.0), ("right", 0.4)):
            chips(k, walls[name][0], walls[name][1], z0, z1, int(n * m), bands, 0.002)

    # Chips and rust streaks that lie on the door go with it.
    y = LOW[1]
    k.door |= {i for i, t in enumerate(k.T) if i >= k.walls[1] and all(abs(k.P[v][0] - CX) < DOOR[0] and DOOR[1] - 0.004 < k.P[v][2] < DOOR[2] + 0.010 and y < k.P[v][1] < y + 0.0065 for v in t)}
    fleece(k)
    pack(k, ups["left"][0], -0.285, 0.085, UP[3] + 0.012, 0.66, 0.048, 1.7)
    gear(k)

    # At the foot: mud thrown up the sills, grass grown against them, wool trodden in.
    verts, nrm, cols, tris = [], [], [], []
    for q in range(80):
        side = rnd.choice((0, 0, 1, 1, 2, 3))
        x, y = ((rnd.uniform(-0.55, 0.66), 0.36), (rnd.uniform(-0.55, 0.66), -0.36), (-0.565, rnd.uniform(-0.34, 0.34)), (0.67, rnd.uniform(-0.34, 0.34)))[side]
        ln = rnd.uniform(0.05, 0.15); a = rnd.uniform(0, 6.3); w = 0.0045
        p = Vector((x + rnd.uniform(-0.01, 0.01), y + rnd.uniform(-0.01, 0.01), 0.0)); s = Vector((math.cos(a), math.sin(a), 0)) * w
        tip = p + Vector((rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04), ln))
        b = len(verts); verts += [p - s, p + s, tip]; nrm += [(0, 0, 1)] * 3
        g = tint(mix(GRASS, (0.52, 0.45, 0.24, 0.95), rnd.random() * 0.7), rnd.uniform(0.8, 1.2)); cols += [tint(g, 0.55)] * 2 + [g]
        tris += [(b, b + 1, b + 2), (b, b + 2, b + 1)]
    k.raw(verts, tris, nrm, cols)
    for x, y, r in ((0.05, 0.395, 0.035), (-0.40, 0.385, 0.025), (-0.55, 0.05, 0.03)):
        k.blob((x, y, r * 0.5), (r * 1.5, r, r * 0.7), lambda p, j: tint(mix(WOOL, WOOL_GREASE, 0.35), 0.72 + 0.3 * ((p * 3 + j) % 3) / 2), sides=7, rings=4, lump=0.25, seed=x * 9)
    return k


def hidden(k, keep, reach=0.045, also=()):
    """Drops the triangles nobody can see: battens' backs, buried ends, undersides on the
    grass. A triangle goes when every way out from it is blocked within a hand's breadth."""
    pts = [Vector(p) for p in k.P]
    tree = BVHTree.FromPolygons(pts, k.T); left = []; door = set()
    for i, tri in enumerate(k.T):
        a, b, c = (pts[v] for v in tri)
        n = (b - a).cross(c - a)
        if n.length < 1e-10: continue
        n.normalize(); m = (a + b + c) / 3
        def open_at(o):
            o = o + n * 0.0015
            if o.z < 0.012 and n.z < -0.5: return False
            u = n.orthogonal().normalized(); w = n.cross(u)
            for q in range(2, 40):                            # not the ones that only slide along a joint
                z = (q + 0.5) / 40; r = math.sqrt(1 - z * z); t = q * 2.39996
                d = u * (r * math.cos(t)) + w * (r * math.sin(t)) + n * z
                if tree.ray_cast(o, d, reach)[0] is None: return True
            return False
        if keep[0] <= i < keep[1] or i in also or any(open_at(m.lerp(v, 0.8)) for v in (a, b, c)) or open_at(m):
            if i in also: door.add(len(left))
            left.append(tri)
    used = sorted({v for t in left for v in t}); at = {v: i for i, v in enumerate(used)}
    k.P, k.N, k.C = ([l[v] for v in used] for l in (k.P, k.N, k.C))
    print(f"[press] {len(k.T) - len(left)} hidden triangles dropped")
    k.T = [tuple(at[v] for v in t) for t in left]
    return door


def hang(k, door):
    """Puts the door's triangles and points last, so that the game can swing them; how many points that is."""
    on = sorted({v for i in door for v in k.T[i]}); body = [t for i, t in enumerate(k.T) if i not in door]; off = sorted({v for t in body for v in t})
    a = {v: i for i, v in enumerate(off)}; b = {v: len(off) + i for i, v in enumerate(on)}
    k.T = [tuple(a[v] for v in t) for t in body] + [tuple(b[v] for v in k.T[i]) for i in sorted(door)]
    k.P, k.N, k.C = ([l[v] for v in off + on] for l in (k.P, k.N, k.C))
    return len(on)


def write_door(path, points, hinge):
    """After the mesh: how many of its last points are the door, and the hinge pin's place (MeshBytes.Door reads it)."""
    with open(path, "ab") as f: f.write(struct.pack("<iff", points, *hinge))
    print(f"[door] {os.path.basename(path)}: {points} points, hinge at {hinge}")


def occlude(k, rays=28, reach=0.22, depth=0.62):
    """Bakes the shade of corners, gaps and battens into the vertex colours: the game has only
    the sun's shadow map and a sky ambient, which lights a crevice like an open field."""
    tree = BVHTree.FromPolygons([Vector(p) for p in k.P], k.T)
    dirs = []
    for q in range(rays):
        z = (q + 0.5) / rays; r = math.sqrt(1 - z * z); a = q * 2.39996
        dirs.append((r * math.cos(a), r * math.sin(a), z))
    memo = {}
    for i, (p, n) in enumerate(zip(k.P, k.N)):
        key = tuple(round(v, 4) for v in (*p, *n))
        if key not in memo:
            N = Vector(n); a = N.orthogonal().normalized(); b = N.cross(a); o = Vector(p) + N * 0.005
            hit = tot = 0.0
            for x, y, z in dirs:
                d = a * x + b * y + N * z; w = 0.3 + z; tot += w
                if o.z + d.z * reach < 0.0: hit += w * 0.4; continue
                h = tree.ray_cast(o, d, reach)
                if h[0] is not None: hit += w * (1.0 - (h[3] / reach) ** 1.5)
            memo[key] = 1.0 - depth * hit / tot
        k.C[i] = tint(k.C[i], memo[key])


def build(out):
    if os.environ.get("COUNT"):                               # where the triangles go
        import collections
        tally = collections.Counter(); add0 = Kit.add
        def add(self, *a, **q):
            t0 = len(self.T); add0(self, *a, **q); f = sys._getframe(1); names = []
            while f and f.f_code.co_name != "press": names.append(f.f_code.co_name); f = f.f_back
            tally[names[-1] if names else "press"] += len(self.T) - t0
        Kit.add = add
    k = press()
    if os.environ.get("COUNT"): print("[press]", tally.most_common())
    lo = [min(p[a] for p in k.P) for a in range(3)]; hi = [max(p[a] for p in k.P) for a in range(3)]
    occlude(k)
    points = hang(k, hidden(k, k.walls, also=k.door))
    k.P = [(p[0] + 119.25, p[1] + 51.2, p[2]) for p in k.P]
    k.write(os.path.join(out, "Baler.bytes"), "press"); write_door(os.path.join(out, "Baler.bytes"), points, (HINGE[0] + 119.25, HINGE[1] + 51.2))
    print("[press] local bounds", [round(v, 3) for v in lo], [round(v, 3) for v in hi])


if __name__ == "__main__":
    build(sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp")

"""The wool lorries: a worn British flatbed of about 1950 in faded green, and the bigger,
better kept blue one that replaces it, with a longer bed. Our own design, built here from
curves and numbers.

Run headless:  python3 lorry.py <out-dir>      (or under Blender: --python lorry.py -- <out-dir>)
Writes, for the game to put together:
  LorrySmall, LorryLong              cab, front, chassis and bed, without wheels or load
  LorrySmallStakes, LorryLongStakes  the stake sides that go on top of them
  LorryWheelF, LorryWheelR           a front wheel and the rear pair, of the left side, the origin
                                     in the middle of the axle's end and the axle along y; the
                                     right side is the same mesh turned 180 degrees about z
  Bale                               one wool bale, its origin in the middle of its underside
and prints where everything goes. Points are spent where a panel bends or an outline shows
(the cab's corners, the wings, the tyres) and saved on what is flat or hidden.
Local axes: x forward, y to the lorry's left, z up, in metres; the wheels stand on z = 0. The
meshes stay in these axes: the game places them, and Lorry.shader weathers them in object
space (what is seen through the cab's glass is written there in the same numbers).

Vertex colour RGB is the sRGB albedo. A says what the surface is and how it is worn:
(class * 32 + wear * 31) / 255, class one of the constants below. wear is 0.5 inside a
panel, up to 1 on an edge that gets rubbed and down to 0 in a seam that holds water; on
glass it is the dust round the rim, on timber which way the grain runs (0 along the lorry,
0.5 across it, 1 upright). The length of the normal is the baked ambient occlusion; on the
wheels 2 is added to it, which tells the shader that the part rolls.
"""
import math, os, sys
import bpy
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
from campkit import Kit, clamp, mix, tint
from tools import smooth as spline, fillet

PAINT, IRON, CHROME, RUBBER, GLASS, TIMBER, CLOTH, LEAF = range(8)      # LEAF: plain, for stalks and the plate's letters

GREEN = (0.285, 0.345, 0.215)
BLUE = (0.150, 0.255, 0.365)            # its green stays over the shader's test for black, its red under the one for cream
BLACK = (0.090, 0.091, 0.094)
CREAM = (0.62, 0.56, 0.42)
STEEL = (0.20, 0.185, 0.17)
BRIGHT = (0.80, 0.79, 0.75)
TYRE = (0.105, 0.10, 0.097)
DARK = (0.03, 0.03, 0.03)
PANE = (0.05, 0.06, 0.06)
LENS = (0.66, 0.66, 0.60)
OAK = (0.40, 0.335, 0.255)
ASH = (0.47, 0.40, 0.30)
HESSIAN = (0.455, 0.405, 0.32)
ROPE = (0.43, 0.38, 0.295)


# Which lorry is being built: its paint and trim, how much of the wear it shows, and its length.
COAT, TRIM, KEPT, REAR, X0, LONG = GREEN, GREEN, 1.0, -1.45, -2.52, False


def choose(long):
    global COAT, TRIM, KEPT, REAR, X0, LONG
    COAT, TRIM, KEPT, REAR, X0, LONG = (BLUE, CREAM, 0.6, -2.62, -4.07, True) if long else (GREEN, GREEN, 1.0, -1.45, -2.52, False)


def C(rgb, cls=PAINT, wear=0.5):
    if cls == PAINT: wear = 0.5 + (wear - 0.5) * KEPT
    return (rgb[0], rgb[1], rgb[2], (cls * 32 + clamp(wear) * 31 + 0.3) / 255)


def lerp(a, b, t): return a + (b - a) * t
def step(a, b, x): t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t)


def rrect(x0, y0, x1, y1, r, seg=0.09, n=5):
    """A rounded rectangle, counter-clockwise; r one radius or four from (x0, y0) on.
    Straight sides are cut every seg metres."""
    r = [r] * 4 if not isinstance(r, (list, tuple)) else r
    out = []
    for (cx, cy, a), q in zip(((x0, y0, 180), (x1, y0, 270), (x1, y1, 0), (x0, y1, 90)), r):
        sx, sy = (1 if cx == x0 else -1), (1 if cy == y0 else -1)
        m = 1 if q < 1e-5 else n
        for k in range(m):
            b = math.radians(a + (90 * k / (m - 1) if m > 1 else 0))
            out.append((cx + sx * q + q * math.cos(b), cy + sy * q + q * math.sin(b)) if q > 1e-5 else (cx, cy))
    return cut(out, seg)


def frame(us, vs):
    """A counter-clockwise outline with a point at every us along its foot and head and at
    every vs up its sides: where a panel bends, there are the points."""
    return [(u, vs[0]) for u in us[:-1]] + [(us[-1], v) for v in vs[:-1]] + [(u, vs[-1]) for u in us[:0:-1]] + [(us[0], v) for v in vs[:0:-1]]


def cut(poly, seg):
    out = []
    for i, p in enumerate(poly):
        q = poly[(i + 1) % len(poly)]; d = math.dist(p, q); n = max(1, round(d / seg))
        out += [(lerp(p[0], q[0], k / n), lerp(p[1], q[1], k / n)) for k in range(n)]
    return out


def inside(p, poly):
    x, y = p; c = False; j = len(poly) - 1
    for i in range(len(poly)):
        (xi, yi), (xj, yj) = poly[i], poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
        j = i
    return c


def inset(poly, d):
    """Moves a counter-clockwise polygon's points inwards by d."""
    out = []; n = len(poly)
    for i in range(n):
        a, b, c = Vector(poly[i - 1]), Vector(poly[i]), Vector(poly[(i + 1) % n])
        e, f = (b - a).normalized(), (c - b).normalized()
        n0, n1 = Vector((-e.y, e.x)), Vector((-f.y, f.x)); m = n0 + n1
        m = m / max(0.35, m.dot(n0)) if m.length > 1e-6 else n0
        out.append(tuple(b + m * d))
    return out


def away(p, poly):
    best = 9.0
    for i in range(len(poly)):
        a, b = Vector(poly[i - 1]), Vector(poly[i]); d = b - a; q = Vector(p)
        t = clamp((q - a).dot(d) / max(d.length_squared, 1e-12))
        best = min(best, (a + d * t - q).length)
    return best


class Body(Kit):
    def emit(self, verts, tris, normals, cols):
        """Everything ends up here, still in local axes; a mirroring matrix flips the faces."""
        base = len(self.P); r = self.M.to_3x3(); flip = r.determinant() < 0
        for v, n, c in zip(verts, normals, cols):
            self.P.append(tuple(self.M @ Vector(v))); self.N.append(tuple((r @ Vector(n)).normalized())); self.C.append(c)
        self.T += [(base + a, base + c, base + b) if flip else (base + a, base + b, base + c) for a, b, c in tris]

    def add(self, verts, faces, cols, smooth=False):
        if not isinstance(cols, list): cols = [cols] * len(verts)
        verts = [Vector(v) for v in verts]
        tris = [t for f in faces for t in ([(f[0], f[1], f[2])] + ([(f[0], f[2], f[3])] if len(f) == 4 else []))]
        keep = [(t, (verts[t[1]] - verts[t[0]]).cross(verts[t[2]] - verts[t[0]])) for t in tris]
        keep = [(t, n) for t, n in keep if n.length > 1e-10]
        if smooth:
            nrm = [Vector((0, 0, 0)) for _ in verts]
            for t, n in keep:
                for i in t: nrm[i] += n
            self.emit(verts, [t for t, _ in keep], [n if n.length > 1e-12 else Vector((0, 0, 1)) for n in nrm], cols)
        else:
            for f in faces:
                p = [verts[i] for i in f]
                n = (p[1] - p[0]).cross(p[2] - p[0]) if len(f) == 3 else (p[2] - p[0]).cross(p[3] - p[1])
                if n.length < 1e-10: continue
                self.emit(p, [(0, 1, 2)] + ([(0, 2, 3)] if len(f) == 4 else []), [n] * len(f), [cols[i] for i in f])

    def both(self, fn):
        """Runs fn for the left side, then mirrored for the right. fn gets the side, 1 or -1."""
        m = self.M.copy(); fn(1)
        self.M = m @ Matrix.Diagonal((1, -1, 1, 1)); fn(-1)
        self.M = m

    def bbox(self, c, size, col, bevel=0.006, rot=None):
        """A box with chamfered edges, its corners shaded round."""
        c = Vector(c); h = [s / 2 for s in size]; b = min(bevel, min(h) * 0.6)
        r = rot if rot is not None else Matrix.Identity(3)
        idx, vs = {}, []
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    s = (sx, sy, sz)
                    for a in range(3):
                        idx[(s, a)] = len(vs)
                        vs.append(Vector([s[k] * (h[k] - (0 if k == a else b)) for k in range(3)]))
        faces = []
        for a in range(3):
            e, f = (a + 1) % 3, (a + 2) % 3
            def corner(sa, se, sf):
                q = [0, 0, 0]; q[a], q[e], q[f] = sa, se, sf; return tuple(q)
            for s in (-1, 1): faces.append([idx[(corner(s, *q), a)] for q in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            for se in (-1, 1):
                for sf in (-1, 1):
                    faces.append([idx[(corner(-1, se, sf), e)], idx[(corner(1, se, sf), e)], idx[(corner(1, se, sf), f)], idx[(corner(-1, se, sf), f)]])
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1): faces.append([idx[((sx, sy, sz), a)] for a in range(3)])
        for k, f in enumerate(faces):
            p = [vs[i] for i in f]; n = (p[1] - p[0]).cross(p[2] - p[0])
            if n.dot(sum(p, Vector((0, 0, 0)))) < 0: faces[k] = f[::-1]
        self.add([c + r @ v for v in vs], faces, col, True)

    def grid(self, rows, col, closed=False, smooth=True, flip=False):
        """A surface through rows of points; it faces (along the row) x (row to row)."""
        n = len(rows[0]); m = len(rows)
        vs = [p for r in rows for p in r]
        cs = [col(i, j) if callable(col) else col for j in range(m) for i in range(n)]
        fs = []
        for j in range(m - 1):
            for i in range(n if closed else n - 1):
                k = (i + 1) % n; f = (j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i)
                fs.append(f[::-1] if flip else f)
        self.add(vs, fs, cs, smooth)

    def skin(self, fn, outline, holes=(), grid=0.1, rgb=None, cls=PAINT, depth=0.007, roll=0.007, keep=None, rim=0.03, wear=(0.0, 1.0, 0.5), hole_depth=0.018, tone=None, crisp=True):
        """A pressed panel: the part of the surface fn(u, v) inside outline (counter-clockwise,
        metres) with holes cut in it. Its edges roll in by depth, so that two panels that
        share an edge leave a seam. keep(u, v) marks edges that run on into the next panel.
        Without crisp the roll takes no points of its own."""
        e = 1e-3; rgb = rgb or COAT
        def frame(u, v):
            p = Vector(fn(u, v)); a = Vector(fn(u + e, v)) - Vector(fn(u - e, v)); b = Vector(fn(u, v + e)) - Vector(fn(u, v - e))
            return p, a.cross(b).normalized()
        pts, pos, nrm, col = [], [], [], []
        def put(q, w, sink=0.0, out=None):
            p, n = frame(*q)
            if sink: p = p - n * sink
            if out is not None: n = (n * 0.55 + out).normalized()
            pts.append(Vector(q)); pos.append(p); nrm.append(n)
            c = tone(q, rgb) if tone else rgb
            col.append(C(c, cls, w)); return p
        links = []
        loops = [(cut(list(outline), 1.0), False)] + [(list(h), True) for h in holes]
        for loop, hole in loops:
            s = -1 if hole else 1
            r1, r2 = inset(loop, s * roll), inset(loop, s * rim)
            ids0, ids1 = [], []
            for a, b, c in zip(loop, r1, r2):
                ids0.append(len(pts))
                if keep and not hole and keep(*a):
                    put(a, wear[2]); ids1.append(None); continue
                out = (Vector(fn(*a)) - Vector(fn(*b))).normalized()
                put(a, wear[0], hole_depth if hole else depth, out)
                if not crisp: ids1.append(None); continue
                ids1.append(len(pts)); put(b, wear[1])
                if rim > roll and inside(c, outline) and all(away(c, l) > rim * 0.8 for l, _ in loops): put(c, wear[2])
            for ring in (ids0, ids1): links += [(ring[i - 1], ring[i]) for i in range(len(ring)) if ring[i] is not None and ring[i - 1] is not None]
        us = [p[0] for p in outline]; vs = [p[1] for p in outline]
        gu, gv = grid if isinstance(grid, tuple) else (grid, grid)      # finer the way the panel bends
        nu = max(1, round((max(us) - min(us)) / gu)); nv = max(1, round((max(vs) - min(vs)) / gv)); grid = min(gu, gv)
        for j in range(nv):
            for i in range(nu + (j % 2)):
                q = (min(us) + (i + (0.0 if j % 2 else 0.5)) * (max(us) - min(us)) / nu, min(vs) + (j + 0.5) * (max(vs) - min(vs)) / nv)
                if inside(q, outline) and not any(inside(q, h) for h in holes) and all(away(q, l) > rim + grid * 0.35 for l, _ in loops): put(q, wear[2])
        res = delaunay_2d_cdt(pts, links, [], 0, 1e-6, True)
        co, faces, ids = res[0], res[2], res[3]
        first = [i[0] for i in ids]
        tris = []
        for f in faces:
            m = sum((co[i] for i in f), Vector((0, 0))) / 3
            if not inside(m, outline) or any(inside(m, h) for h in holes): continue
            a, b, c = (first[i] for i in f)
            area = (pts[b] - pts[a]).cross(pts[c] - pts[a])
            if abs(area) < 1e-9: continue
            tris.append((a, b, c) if area > 0 else (a, c, b))
        self.emit(pos, tris, nrm, col)

    def cloth(self, start, cls, w=None):
        """Gives every vertex since start this class (the timber kit writes its own alpha)."""
        for i in range(start, len(self.C)): c = self.C[i]; self.C[i] = C(c[:3], cls, 0.5 if w is None else w)


    def board(self, a, b, w, h, rgb, way, **k):
        s = len(self.C); k.setdefault("ns", 1); k.setdefault("nl", 3)
        self.plank(a, b, w, h, (*rgb, 0.9), moss=0.0, wear=0.8, **k)
        self.cloth(s, TIMBER, way)

    def bolt(self, c, axis, r=0.011, h=0.008, col=None, sides=4):
        m = Vector((0, 0, 1)).rotation_difference(Vector(axis)).to_matrix().to_4x4()
        self.lathe([(r, 0), (r * 0.85, h), (0, h * 1.15)], c, sides, col or C(STEEL, IRON, 0.7), False, m)


# ---- the cab -------------------------------------------------------------------------------
SILL, WAIST, EAVE = 0.64, 1.42, 1.92
FLAT, ARC, SIDE, ARCB, BACK = 0.63, 0.377, 0.73, 0.204, 0.74
CUTS = [0, FLAT, FLAT + ARC, FLAT + ARC + SIDE, FLAT + ARC + SIDE + ARCB, FLAT + ARC + SIDE + ARCB + BACK]
CAB_X = 0.45


def cab(u, z, d=0.0):
    """The cab's walls: u metres round it from the middle of the front, by the left side to
    the middle of the back; d draws the outline in (the turn of the roof)."""
    k = clamp((z - WAIST) / (EAVE - WAIST)); low = clamp((WAIST - z) / (WAIST - SILL))
    hw = 0.87 - 0.02 * low * low - 0.085 * k ** 1.4 - d
    xf = 1.04 - 0.15 * k - d; xb = -0.06 + 0.025 * k + d; rf, rb, bow = 0.24, 0.13, 0.07
    if u <= CUTS[1]: y = (hw - rf) * u / FLAT; x = xf
    elif u <= CUTS[2]:
        a = (u - CUTS[1]) / ARC * math.pi / 2; y = hw - rf + rf * math.sin(a); x = xf - rf + rf * math.cos(a)
    elif u <= CUTS[3]: return (lerp(xf - rf - bow, xb + rb, (u - CUTS[2]) / SIDE), hw, z)
    elif u <= CUTS[4]:
        a = (u - CUTS[3]) / ARCB * math.pi / 2; return (xb + rb - rb * math.sin(a), hw - rb + rb * math.cos(a), z)
    else: return (xb, (hw - rb) * (1 - (u - CUTS[4]) / BACK), z)
    return (x - bow * (y / hw) ** 2, y, z)


SCREEN = rrect(0.030, 1.455, 0.765, 1.855, [0.05, 0.12, 0.10, 0.04], 0.19, 3)
DOOR = (1.015, 0.70, 1.725, EAVE)
WINDOW = rrect(1.075, 1.455, 1.675, 1.860, [0.06, 0.06, 0.11, 0.10], 0.3, 3)
ZS = [SILL, 1.03, WAIST, 1.67, EAVE]


def cab_parts(b):
    def side(s):
        b.skin(cab, frame([0, 0.32, 0.63, 0.755, 0.88, DOOR[0]], ZS), [SCREEN], (0.127, 0.32), keep=lambda u, z: u < 1e-6 or z > EAVE - 1e-6 or z < SILL + 1e-6)
        b.skin(cab, rrect(DOOR[0], DOOR[1], DOOR[2], EAVE, [0.05, 0.05, 0, 0], 0.36, 2), [WINDOW], 0.3, keep=lambda u, z: z > EAVE - 1e-6 and DOOR[0] + 1e-6 < u < DOOR[2] - 1e-6)
        b.skin(cab, rrect(DOOR[0], SILL, DOOR[2], DOOR[1], 0, 0.36), grid=0.4, rim=0.02)
        b.skin(cab, frame([DOOR[2], 1.84, 1.941, 2.3, CUTS[5]], ZS), grid=(0.106, 0.43), keep=lambda u, z: u > DOOR[2] + 1e-6)
        for hole, w in ((SCREEN, 0.012), (WINDOW, 0.011)):
            def pane(u, z):
                p = Vector(cab(u, z)); n = Vector((0, 1, 0)) if hole is WINDOW else Vector((0.95, 0.3 * (u / 0.7) ** 2, 0.28)).normalized()
                return p - n * 0.016
            b.skin(pane, hole, grid=0.4, rgb=PANE, cls=GLASS, depth=0, roll=0.012, rim=0.05, wear=(1.0, 0.8, 0.0))
            pts = [Vector(cab(*q)) for q in hole]
            ring = pts + [pts[0], pts[1]]
            b.tube(ring[:-1], w * 1.15, 3, C(DARK, RUBBER, 0.5), True, False, up=(0, 1, 0) if hole is WINDOW else (1, 0, 0))
        for q in ([(DOOR[0], DOOR[1]), (DOOR[0], WAIST), (DOOR[0], EAVE)], [(DOOR[2], DOOR[1]), (DOOR[2], WAIST), (DOOR[2], EAVE)]):   # dark behind the seams
            b.tube([Vector(cab(*p)) - Vector((0, 0.022, 0)) for p in q], 0.020, 3, C(DARK, RUBBER, 0.2), True, False)
        # The waist moulding, the gutter over the door, the hinges and the handle.
        us = [0.80, 0.90, 1.007, 1.37, 1.737, 1.85]
        b.tube([Vector(cab(u, 1.405)) for u in us], 0.010, 3, C(TRIM, PAINT, 0.78), True, spin=math.pi / 2)
        b.tube([Vector(cab(u, EAVE)) * 1.0 + Vector((0, 0.008, -0.004)) for u in (0.88, 1.007, 1.37, 1.737, 1.78)], 0.014, 3, C(COAT, PAINT, 0.72), True, spin=math.pi / 2)
        for z in (0.88, 1.30):
            p = Vector(cab(DOOR[0], z)); b.box(p + Vector((0.0, 0.004, 0)), (0.034, 0.022, 0.075), colour=C(COAT, PAINT, 0.7))
        h = Vector(cab(1.655, 1.335))
        m = Matrix.Rotation(-math.pi / 2, 4, "X")
        b.lathe([(0.026, 0), (0.024, 0.006), (0.011, 0.01), (0.011, 0.034), (0, 0.036)], h, 6, C(BRIGHT, CHROME, 0.5), True, m)
        b.tube(fillet([h + Vector((-0.01, 0.034, 0)), h + Vector((0.03, 0.040, -0.002)), h + Vector((0.115, 0.034, -0.014))], 0.02, 1), [0.011, 0.012, 0.010, 0.007], 4, C(BRIGHT, CHROME, 0.6), True, flat=0.7)
        # A round mirror on a bent rod, and the wiper.
        o = Vector(cab(1.0, 1.60))
        end = o + Vector((0.11, 0.21, 0.13))
        b.tube(fillet([o, o + Vector((0.06, 0.15, 0.02)), o + Vector((0.10, 0.20, 0.05)), end], 0.05, 1), 0.008, 3, C(BLACK, PAINT, 0.7), True)
        mm = Matrix.Translation(end) @ Vector((0, 0, 1)).rotation_difference(Vector((-0.95, 0.12, -0.05)).normalized()).to_matrix().to_4x4()
        b.lathe([(0, -0.022), (0.06, -0.016), (0.080, 0.0), (0.073, 0.008)], (0, 0, 0), 8, C(BLACK, PAINT, 0.6), True, mm)
        b.lathe([(0.074, 0.007), (0, 0.007)], (0, 0, 0), 8, C((0.72, 0.74, 0.74), CHROME, 0.45), False, mm)
        w0 = Vector(cab(0.30, 1.885)) + Vector((0.012, 0, 0.0))
        w1 = Vector(cab(0.50, 1.62)) + Vector((0.012, 0, 0))
        b.lathe([(0.016, -0.02), (0.016, 0.012), (0, 0.018)], w0, 5, C(BLACK, PAINT, 0.6), True, Matrix.Rotation(math.radians(80), 4, "Y"))
        b.tube([w0 + Vector((0.012, 0, 0)), w1 + Vector((0.006, 0, 0))], 0.005, 3, C(STEEL, IRON, 0.7))
        d = (Vector(cab(0.56, 1.52)) - Vector(cab(0.44, 1.75)))
        b.tube([w1 - d * 0.5, w1, w1 + d * 0.5], 0.006, 3, C(DARK, RUBBER, 0.5), flat=1.6)
    b.both(side)
    # The roof: rings drawn in and turned over, then a low crown.
    us = [0.0, 0.32, 0.63, 0.755, 0.88, 1.007, 1.37, 1.737, 1.84, 1.941, 2.3]
    rows = []
    turn = [(-0.0035, -0.022), (-0.0035, 0.0), (0.018, 0.055), (0.075, 0.108), (0.155, 0.132)]
    def ring(d, dz, s=1.0):
        half = [Vector(cab(u, EAVE, d)) for u in us] + [Vector(cab(CUTS[5], EAVE, d))]
        full = half + [Vector((p.x, -p.y, p.z)) for p in half[-2:0:-1]]
        return [Vector((CAB_X + (p.x - CAB_X) * s, p.y * s, EAVE + dz)) for p in full]
    rows = [ring(d, z) for d, z in turn] + [ring(0.155, 0.132 + 0.05 * (1 - s * s), s) for s in (0.62, 0.27, 0.0)]
    b.grid(rows, lambda i, j: C(COAT, PAINT, (0.8, 0.6, 0.6, 0.55)[j] if j < 4 else 0.5), closed=True)
    b.bbox((0.965, 0, 1.655), (0.022, 0.034, 0.40), C(COAT, PAINT, 0.7), 0.008, Matrix.Rotation(-0.29, 3, "Y"))   # the split of the windscreen


# ---- bonnet, grille and wings ----------------------------------------------------------------
NOSE = 2.28


def bonnet_w(x): return 0.30 + 0.50 * (1 - clamp((x - 1.0) / (NOSE - 1.0))) ** 1.3


def bonnet(x, q):
    """x along the lorry; q metres round from the middle of the top, over the left shoulder
    (0.42 to 0.64) and down the side to 1.06."""
    s = clamp((x - 1.0) / (NOSE - 1.0)); w = bonnet_w(x); top = 1.435 - 0.095 * s - 0.035 * s * s; r = lerp(0.17, 0.12, s); zb = 0.76
    crown = lambda y: 0.04 * (1 - (y / w) ** 2)
    if q <= 0.42: y = (w - r) * q / 0.42; return (x, y, top + crown(y) - crown(w - r))
    if q <= 0.64: a = (q - 0.42) / 0.22 * math.pi / 2; return (x, w - r + r * math.sin(a), top - r + r * math.cos(a))
    return (x, w, lerp(top - r, zb, (q - 0.64) / 0.42))


def shell(y_in, front):
    """The radiator shell's outline as (y, z), drawn in by y_in."""
    w, top, bot = 0.306 - y_in, 1.312 - y_in, 0.575 + y_in
    r = max(0.03, 0.125 - y_in * 0.6)
    loop = rrect(-w, bot, w, top, [0.05, 0.05, r, r], 9.0, 4); out = []
    for i, p in enumerate(loop):
        q = loop[(i + 1) % len(loop)]; n = 2 if i % 4 == 3 else 1       # the straight sides, always in as many pieces
        out += [(-lerp(p[0], q[0], k / n), lerp(p[1], q[1], k / n)) for k in range(n)]
    return out


def front(b):
    def side(s):
        XS = [1.10, 1.40, 1.70, 2.0, NOSE]
        b.skin(bonnet, frame(XS, [0.0, 0.21, 0.42, 0.53, 0.655]), grid=(0.3, 0.11), keep=lambda x, q: x > NOSE - 1e-6)
        b.skin(bonnet, frame(XS, [0.655, 0.86, 1.06]), grid=(0.4, 0.2), keep=lambda x, q: x > NOSE - 1e-6 or q > 1.05)
        b.skin(bonnet, frame([0.82, 1.10], [0.0, 0.21, 0.42, 0.53, 0.64, 0.85, 1.06]), grid=(0.28, 0.106), keep=lambda x, q: x < 1.10 - 1e-6 and q > 0 or q < 1e-6 and x < 1.09)
        b.tube([Vector(bonnet(1.10, q)) - Vector((0, 0.6, 0.8)) * 0.026 for q in (0.0, 0.2, 0.42, 0.53, 0.64, 1.0)], 0.018, 3, C(DARK, RUBBER, 0.2), True, False)
        # Louvres pressed out of the side panel, and the catch.
        for k in range(3):
            q = 0.70 + 0.05 * k; rows = []
            for t, o in ((0.0, 0.001), (0.007, 0.007), (0.016, 0.012), (0.018, 0.000)):
                row = []
                for i in range(4):
                    x = (1.18, 1.22, 1.68, 1.72)[i]; p = Vector(bonnet(x, q + t)); f = 0.0 if i in (0, 3) else 1.0
                    row.append(p + Vector((0.30, 1, 0)).normalized() * o * f)
                rows.append(row)
            b.grid(rows, lambda i, j: C(COAT if j < 3 else DARK, PAINT, (0.5, 0.6, 0.85, 0.2)[j]))
        p = Vector(bonnet(1.95, 0.80)); b.box(p + Vector((0, 0.01, 0)), (0.022, 0.022, 0.06), colour=C(BLACK, PAINT, 0.75))
        lamp(b); wing(b)
    b.both(side)
    b.tube([Vector(bonnet(lerp(1.02, NOSE, k / 3), 0)) + Vector((0, 0, 0.001)) for k in range(4)], 0.009, 3, C(COAT, PAINT, 0.7), spin=math.pi / 2)   # hinge
    # The radiator shell.
    bow = lambda y, k: -0.085 * (y / 0.3) ** 2 * k
    rows = []
    for x, d, k in ((2.20, -0.006, 0), (2.33, -0.006, 0.4), (2.405, 0.0, 0.9), (2.436, 0.018, 1), (2.426, 0.040, 1), (2.375, 0.044, 1)):
        rows.append([Vector((x + bow(y, k), y, z)) for y, z in shell(d, k)])
    b.grid(rows, lambda i, j: C(COAT, PAINT, (0.3, 0.5, 0.55, 0.8, 0.4, 0.2)[j]), closed=True, flip=True)
    back = [[Vector((2.365 + bow(y, 1), y, z)) for y in (-0.262, -0.13, 0, 0.13, 0.262)] for z in (0.60, 1.29)]
    b.grid(back, C(DARK, IRON, 0.2))
    for k in range(11):                                                 # upright slats, every other one bright
        y = lerp(-0.235, 0.235, k / 10); bright = k % 2 == 0; a = abs(y)
        top = 1.268 if a < 0.162 else 1.17 + math.sqrt(max(0.0, 0.1 ** 2 - (a - 0.162) ** 2))
        x = 2.404 + (0.010 if bright else 0) + bow(y, 1)
        b.tube([(x, y, 0.615), (x, y, top)], 0.012 if bright else 0.010, 4, C(BRIGHT, CHROME, 0.35) if bright else C(COAT, PAINT, 0.7), True, caps=False, flat=0.8, up=(0, 1, 0), spin=math.pi / 4)
    strip = [(2.440, 0, 1.285), (2.40, 0, 1.325), (2.33, 0, 1.334), (2.24, 0, 1.338)]
    b.tube(strip, 0.008, 4, C(BRIGHT, CHROME, 0.55), True, flat=3.0, up=(0, 1, 0), spin=math.pi / 4)
    b.lathe([(0.024, 0), (0.026, 0.012), (0.017, 0.024), (0, 0.038)], (2.31, 0, 1.33), 8, C(BRIGHT, CHROME, 0.5))   # radiator cap
    # The bumper, a bowed channel, on two irons; the number plate under it.
    rows = []
    prof = [(0.0, -0.062), (0.040, -0.054), (0.046, 0.0), (0.040, 0.054), (0.0, 0.062), (-0.010, 0.058), (-0.010, -0.058)]
    for k in range(9):
        y = (1.01, 0.93, 0.80, 0.42, 0.0, -0.42, -0.80, -0.93, -1.01)[k]; f = abs(y) / 1.01
        x = 2.545 - 0.045 * f * f - 0.05 * step(0.86, 1.0, f)
        rows.append([Vector((x + px, y, 0.545 + pz * (1.0 - 0.12 * step(0.9, 1, f)))) for px, pz in prof])
    b.grid(rows, lambda i, j: C(BLACK, PAINT, 0.95 if i in (1, 3) else 0.55 if i == 2 else 0.6), closed=True)
    for j, fl in ((0, True), (8, False)):
        b.add(rows[j], [(0, i + 1, i + 2) if not fl else (0, i + 2, i + 1) for i in range(len(prof) - 2)], C(BLACK, PAINT, 0.7))
    for s in (-1, 1): b.box((2.42, s * 0.40, 0.55), (0.24, 0.05, 0.07), colour=C(STEEL, IRON, 0.5))
    # A valance closes the gap between bumper, wings and shell.
    b.grid([[Vector((2.36 - 0.1 * (y / 0.7) ** 2, y, z)) for y in (-0.72, -0.4, 0, 0.4, 0.72)] for z in (0.50, 0.64)], C(BLACK, PAINT, 0.4))
    b.grid([[Vector((2.35 - 0.1 * (y / 0.7) ** 2, y, z)) for y in (-0.72, 0, 0.72)] for z in (0.50, 0.64)], C(DARK, IRON, 0.3), flip=True)
    b.grid([[Vector((x - (0.055 if k else 0.10) * (y / 0.8) ** 2, y, z)) for y in (-0.92, -0.45, 0, 0.45, 0.92)] for k, (x, z) in enumerate(((2.36, 0.605), (2.54, 0.570)))], C(BLACK, PAINT, 0.35), flip=True)
    plate(b, Vector((2.600, 0.0, 0.445)), 1)


LETTERS = {   # strokes in a cell 1 high
    "W": [((0, 1), (0.18, 0)), ((0.18, 0), (0.36, 0.72)), ((0.36, 0.72), (0.54, 0)), ((0.54, 0), (0.72, 1))],
    "U": [((0, 1), (0, 0.2)), ((0, 0.2), (0.14, 0.02)), ((0.14, 0.02), (0.40, 0.02)), ((0.40, 0.02), (0.54, 0.2)), ((0.54, 0.2), (0.54, 1))],
    "L": [((0, 1), (0, 0)), ((0, 0.05), (0.46, 0.05))], "1": [((0.1, 0), (0.1, 1))], " ": []}
WIDE = {"W": 0.98, "U": 0.80, "L": 0.66, "1": 0.26, " ": 0.34}


def write_on(b, text, at, size, col, right, up, on=None, thick=0.15, pieces=2):
    """Flat strokes from at (lower left) along right and up; on(p) lays them on a surface."""
    x = 0.0; out = right.cross(up).normalized()
    for ch in text:
        for (x0, y0), (x1, y1) in LETTERS[ch]:
            a, c = Vector((x + x0, y0)), Vector((x + x1, y1)); d = (c - a).normalized(); a -= d * thick * 0.3; c += d * thick * 0.3
            n = Vector((-d.y, d.x)) * thick / 2; m = pieces if on else 1
            for k in range(m):
                e, f = a.lerp(c, k / m), a.lerp(c, (k + 1) / m)
                q = [at + right * p.x * size + up * p.y * size for p in (e + n, e - n, f - n, f + n)]
                b.add([on(p) for p in q] if on else q, [(0, 1, 2, 3)], col)
        x += WIDE[ch]


def plate(b, at, s):
    b.bbox(at, (0.012, 0.46, 0.105), C(BLACK, PAINT, 0.6), 0.004)
    r = Vector((0, s, 0))
    write_on(b, "WUL 1", at + Vector((s * 0.0075, 0, -0.036)) - r * 0.108, 0.072, C((0.72, 0.71, 0.66), LEAF, 0.5), r, Vector((0, 0, 1)))


def lamp(b):
    c = Vector((2.40, 0.465, 1.045))
    m = Matrix.Translation(c) @ Matrix.Rotation(math.pi / 2, 4, "Y")
    b.lathe([(0, -0.135), (0.035, -0.128), (0.072, -0.098), (0.098, -0.05), (0.108, 0.0)], (0, 0, 0), 12, C(BLACK, PAINT, 0.55), True, m)
    b.lathe([(0.108, -0.004), (0.118, 0.010), (0.096, 0.018)], (0, 0, 0), 12, C(BRIGHT, CHROME, 0.5), True, m)
    b.lathe([(0.100, 0.018), (0.06, 0.033), (0, 0.040)], (0, 0, 0), 12, lambda k, j: C(LENS, GLASS, (0.9, 0.25, 0)[k]), True, m)
    b.tube(fillet([(2.33, 0.465, 0.98), (2.31, 0.465, 0.87), (2.28, 0.38, 0.84), (2.25, 0.26, 0.84)], 0.05, 1), 0.019, 4, C(BLACK, PAINT, 0.6))
    # A small side lamp on top of the wing.
    p = Vector(wing_at(0.52, 0.38)) + Vector((0, 0, 0.028)); mm = Matrix.Translation(p) @ Matrix.Rotation(math.pi / 2, 4, "Y")
    b.lathe([(0, -0.045), (0.016, -0.036), (0.026, 0.0), (0.027, 0.012), (0.018, 0.022), (0, 0.026)], (0, 0, 0), 6, lambda k, j: C(BLACK, PAINT, 0.6) if k < 3 else C(LENS, GLASS, 0.3), True, mm)
    b.box(p + Vector((-0.004, 0, -0.03)), (0.02, 0.012, 0.03), colour=C(BLACK, PAINT, 0.6))


LIP = spline([(2.42, 0, 0.585), (2.375, 0, 0.70), (2.25, 0, 0.82), (2.05, 0, 0.93), (1.80, 0, 0.985), (1.55, 0, 0.98), (1.32, 0, 0.915), (1.13, 0, 0.80), (1.00, 0, 0.66), (0.93, 0, 0.53)], 6)


def wing_at(t, a, sink=0.0):
    """The front wing: a from the nose (0) over the wheel to the running board (1), t from
    the bonnet (0) over the crown to the outer lip (1)."""
    f = a * (len(LIP) - 1); i = min(int(f), len(LIP) - 2); p = LIP[i].lerp(LIP[i + 1], f - i)
    d = (LIP[min(i + 2, len(LIP) - 1)] - LIP[max(i - 1, 0)]).normalized(); n = Vector((d.z, 0, -d.x))
    if n.z < 0 and a < 0.5: n = -n
    phi = t * math.pi / 2; m = 2 / 2.5
    out = math.sin(phi) ** m; high = math.cos(phi) ** m if t < 1 else 0.0
    H = 0.115 - 0.03 * step(0.55, 1.0, a) - 0.02 * step(0.3, 0.05, a) - sink
    q = p + n * H * high
    yi = min(bonnet_w(q.x), 0.80) - 0.03; yo = 1.035 - 0.05 * step(0.22, 0.0, a) - 0.01 * step(0.8, 1, a) - sink
    q.y = lerp(yi, yo, out)
    q.z += 0.05 * (1 - t) * step(0.15, 0.4, a) * step(0.95, 0.7, a) - 0.015 * math.sin(t * math.pi) * step(0.0, 0.2, a)   # a shallow valley by the bonnet
    return q


def wing(b):
    T = [0, 0.26, 0.52, 0.74, 0.91, 1.0]; A = [k / 14 for k in range(15)]
    b.grid([[wing_at(t, a) for t in T] for a in A], lambda i, j: C(BLACK, PAINT, 0.95 if i == 5 else 0.6 if i == 4 else 0.15 if i == 0 else 0.5))
    T2 = [0, 0.55, 1.0]
    b.grid([[wing_at(t, a, 0.012) for t in T2] for a in A[::2]], C(BLACK, IRON, 0.3), flip=True)
    b.tube([wing_at(1.0, a) + Vector((0, -0.003, 0)) for a in A], 0.011, 3, C(BLACK, PAINT, 0.85), True, spin=math.pi / 2)
    # The wall of the wheel arch, in the dark.
    top = [wing_at(0.1, a) for a in A[::2]]
    b.grid([[Vector((p.x, 0.50 if p.x < 2.0 else 0.42, 0.36)) for p in top], [Vector((p.x, 0.50 if p.x < 2.0 else 0.42, p.z)) for p in top]], C(DARK, IRON, 0.2))
    # The wing's inner side, beside the radiator shell.
    nose = [wing_at(0, a) for a in A[:7]]
    b.grid([nose, [Vector((min(p.x, 2.40), p.y, 0.56)) for p in nose]], C(BLACK, PAINT, 0.4))


# ---- wheels ----------------------------------------------------------------------------------
R, WY, AXLE, SEG = 0.445, 0.19, 0.432, 16
FRONT, FRONT_Y, REAR_Y, PAIR = 1.70, 0.875, 0.805, 0.11      # the axles' places; the rear pair stands PAIR either side of REAR_Y


def wheel(b, y, dish, full=True):
    """Round the y axis, at y along it. dish: how far the disc sits out from (or, minus, inside)
    the middle of the tyre. It rolls, so it is as round as its points allow: the give of the
    tyre is only that AXLE is less than R, and the ground hides the difference."""
    c = Vector((0, y, 0)); w = WY / 2
    def put(r, o, a):
        """Radius, distance outwards, angle."""
        return c + Vector((r * math.cos(a), o, r * math.sin(a)))
    def turned(prof, segs, col, wear=None):
        rows = [[put(r, o, 2 * math.pi * k / segs) for k in range(segs)] for r, o in prof]
        b.grid(rows, lambda i, j: C(col, RUBBER, wear[j] if wear else 0.5), closed=True)
    if not full:
        turned([(R, w * 0.8), (R, -w * 0.66), (0.38, -w), (0.255, -w * 0.7)], 10, TYRE, [0.6, 0.7, 0.4, 0.2])
        back(b, c, w)
        return
    turned([(0.262, w * 0.70), (0.342, w * 1.07), (0.416, w * 0.93)], SEG, TYRE, [0.3, 0.8, 0.3])
    if dish > 0:                                                       # the pair's outer wheel has the inner one behind it
        turned([(R - 0.019, -w * 0.63), (0.385, -w * 1.0), (0.255, -w * 0.7)], SEG, TYRE)
        back(b, c, w)
    else: turned([(R - 0.019, -w * 0.63), (0.36, -w * 1.0)], SEG, TYRE)
    # The tread, and shoulder blocks on the side that shows (four points to a block).
    turned([(R + 0.003, w * 0.67), (R + 0.003, -w * 0.46), (R - 0.019, -w * 0.63)], SEG, TYRE, [0.4, 0.8, 0.1])
    rows = []
    for row, (r, o, deep) in enumerate(((0.408, w * 1.0, 0.004), (R - 0.001, w * 0.62, 0.016))):
        pts = []
        for k in range(SEG):
            for q, up in ((0.0, 1), (0.58, 1), (0.68, 0), (0.92, 0)):
                a = 2 * math.pi * (k + q + 0.12 * row) / SEG
                pts.append(put(r - (0 if up else deep), o - (0 if up else deep * 0.6), a))
        rows.append(pts)
    b.grid(rows, lambda i, j: C(TYRE, RUBBER, 0.8 if i % 4 < 2 else 0.05), closed=True)
    # The rim, then the pressed disc with its hand holes, the hub and the nuts.
    m = Matrix.Translation(c) @ Matrix.Rotation(-math.pi / 2, 4, "X")
    b.lathe([(0.281, w * 0.86), (0.254, w * 0.72), (0.238, dish - 0.01)], (0, 0, 0), SEG,
            lambda k, j: C(CREAM, PAINT, (0.9, 0.5, 0.1)[k]), True, m)
    def disc(px, py):
        r = math.hypot(px, py)
        o = dish + 0.045 * step(0.235, 0.15, r) - 0.018 * step(0.135, 0.115, r)
        return m @ Vector((px, py, o))
    circ = [(0.238 * math.cos(2 * math.pi * k / SEG), 0.238 * math.sin(2 * math.pi * k / SEG)) for k in range(SEG)]
    holes = []
    corners = 6 if dish > 0 else 5
    for k in range(6):
        a = 2 * math.pi * k / 6; e, t = Vector((math.cos(a), math.sin(a))), Vector((-math.sin(a), math.cos(a)))
        holes.append([tuple(e * (0.196 + 0.021 * math.cos(q)) + t * 0.040 * math.sin(q)) for q in [2 * math.pi * i / corners for i in range(corners)]])
    b.skin(disc, circ, holes, 0.2, CREAM, hole_depth=0.012, roll=0.006, rim=0.0, depth=0.0, wear=(0.15, 0.66, 0.5), keep=lambda x, y: math.hypot(x, y) > 0.23)
    b.lathe([(0.25, dish - 0.035), (0, dish - 0.035)], (0, 0, 0), 8, C(DARK, IRON, 0.2), False, m)     # the drum, in the dark behind the holes
    o = dish + 0.027; proud = 0.055 if dish > 0 else 0.10
    b.lathe([(0.074, o - 0.002), (0.062, o + 0.018), (0.046, o + proud), (0, o + proud + 0.004)], (0, 0, 0), corners + 1, C(STEEL, IRON, 0.65), True, m)
    for k in range(6):
        a = 2 * math.pi * (k + 0.5) / 6
        b.bolt(m @ Vector((0.098 * math.cos(a), 0.098 * math.sin(a), o - 0.001)), (0, 1, 0), 0.0150, 0.022, sides=4)


def back(b, c, w):
    """The wheel from behind: the rim and the brake drum."""
    m = Matrix.Translation(c) @ Matrix.Rotation(math.pi / 2, 4, "X")
    b.lathe([(0.275, w * 0.7), (0.20, w * 0.42), (0, w * 0.55)], (0, 0, 0), 8, lambda k, j: C(STEEL, IRON, (0.6, 0.2, 0.5)[k]), True, m)


# ---- chassis -----------------------------------------------------------------------------------
def EXHAUST(): return (X0 + 0.02, -0.36, 0.42)


def chassis(b):
    iron = C(STEEL, IRON, 0.5)
    def side(s):
        b.box(((X0 + 0.045 + 2.275) / 2, 0.40, 0.655), (2.275 - X0 - 0.045, 0.065, 0.15), colour=C(BLACK, IRON, 0.5))
        for x, half, z in ((FRONT, 0.42, 0.50), (REAR, 0.52, 0.53)):          # leaf springs
            for k in range(1):
                L = half; n = 2
                pts = [Vector((x + L * (2 * i / n - 1), 0.52, z - 0.022 * k + 0.085 * ((2 * i / n - 1) * L / half) ** 2)) for i in range(n + 1)]
                b.tube(pts, 0.032, 4, iron, False, flat=0.75, spin=math.pi / 4)
            b.box((x, 0.52, z - 0.03), (0.09, 0.10, 0.10), colour=iron)
        b.bbox((0.40, 0.885, 0.505), (0.98, 0.27, 0.022), C(BLACK, IRON, 0.7), 0.006)    # running board
        for k in range(5): b.tube([(-0.07, 0.795 + k * 0.045, 0.516), (0.87, 0.795 + k * 0.045, 0.516)], 0.013, 3, C(STEEL, IRON, 0.9), False, False, spin=math.pi / 2)
        for x in (0.05, 0.75): b.beam((x, 0.42, 0.58), (x, 0.95, 0.485), 0.04, 0.02, iron)
        guard(b)
        # A flap of old belting behind the rear wheel.
        b.grid([[Vector((REAR - 0.55 - 0.03 * j - 0.01 * math.sin(i * 2 + j), y, 0.64 - 0.095 * j - 0.02 * (j == 3) * (i in (0, 3)) * -1)) for i, y in enumerate((0.99, 0.88, 0.77, 0.66))] for j in range(4)], C(TYRE, RUBBER, 0.6), flip=True)
        b.grid([[Vector((REAR - 0.534 - 0.03 * j - 0.01 * math.sin(i * 2 + j), y, 0.64 - 0.095 * j - 0.02 * (j == 3) * (i in (0, 3)) * -1)) for i, y in enumerate((0.99, 0.88, 0.77, 0.66))] for j in range(4)], C(TYRE, RUBBER, 0.6))
    b.both(side)
    ax = [C(STEEL, IRON, 0.4)] * 2
    b.tube([(FRONT, -0.8, 0.43), (FRONT, 0.8, 0.43)], 0.04, 5, iron, caps=False); b.tube([(REAR, -0.85, 0.43), (REAR, 0.85, 0.43)], 0.055, 6, iron, caps=False)
    b.blob((REAR, 0, 0.43), (0.17, 0.15, 0.17), iron, sides=8, rings=5)
    b.tube([(REAR, 0, 0.45), (1.2, 0, 0.60)], 0.035, 5, iron, caps=False)
    b.box((1.45, 0, 0.62), (1.1, 0.42, 0.34), colour=C(DARK, IRON, 0.4))                 # engine and sump
    for x in (X0 + 0.17, REAR + 0.70, 0.15) + ((-0.85,) if LONG else ()): b.box((x, 0, 0.655), (0.06, 0.78, 0.11), colour=iron)
    # The petrol tank on the left with its straps and cap, the battery box on the right.
    b.bbox((-0.47, 0.72, 0.60), (0.66, 0.38, 0.27), C(BLACK, PAINT, 0.55), 0.035)
    for x in (-0.67, -0.27): b.box((x, 0.72, 0.60), (0.035, 0.392, 0.282), colour=iron)
    b.lathe([(0.034, 0), (0.036, 0.022), (0, 0.027)], (-0.40, 0.82, 0.733), 6, C(BRIGHT, CHROME, 0.4))
    b.bbox((-0.40, -0.72, 0.60), (0.44, 0.36, 0.26), C(BLACK, PAINT, 0.6), 0.012)
    b.tube([(1.2, -0.25, 0.42), (0.0, -0.3, 0.40), (X0 + 0.22, -0.33, 0.45), EXHAUST()], 0.024, 5, C((0.24, 0.13, 0.08), IRON, 0.1))
    if LONG:                                     # a tool locker each side, in the longer gap before the rear wheels
        for y in (-0.76, 0.76):
            b.bbox((-1.43, y, 0.62), (0.84, 0.34, 0.32), C(BLACK, PAINT, 0.6), 0.012)
            b.box((-1.43, y + math.copysign(0.172, y), 0.64), (0.74, 0.012, 0.22), colour=C(BLACK, PAINT, 0.8))
            b.box((-1.43, y + math.copysign(0.182, y), 0.72), (0.06, 0.012, 0.05), colour=C(BRIGHT, CHROME, 0.4))
            for x in (-1.75, -1.11): b.box((x, y * 0.98, 0.80), (0.04, 0.28, 0.06), colour=iron)


def guard(b):
    n = 12; A = [math.radians(lerp(-4, 196, k / n)) for k in range(n + 1)]; r = 0.505
    Y = [(0.50, 0.0), (0.97, -0.002), (1.02, -0.020), (1.03, -0.045)]
    at = lambda a, y, d: Vector((REAR + (r + d) * math.cos(a), y, AXLE + (r + d) * math.sin(a)))
    b.grid([[at(a, y, d) for y, d in Y] for a in A], lambda i, j: C(BLACK, PAINT, (0.4, 0.55, 0.65, 0.95)[i]))
    b.grid([[at(a, y, d - 0.008) for y, d in (Y[0], Y[1], Y[3])] for a in A], C(BLACK, IRON, 0.3), flip=True)


# ---- the bed and its load ------------------------------------------------------------------------
FLOOR, X1, HALF = 1.03, -0.13, 1.035
PITCH, BALE = 0.75, (0.70, 1.30, 0.68)                   # bale to bale along the bed; a bale's size


HOOKS, HOOKS_LONG, MID = (-0.45, -1.32, -2.05), (-0.45, -1.20, -1.95, -2.75, -3.55), -2.13
STAKE_Y, THICK = HALF + 0.056, 0.044


def stake_x():
    """Where the sockets for the stakes are, clear of hooks, straps and corner irons."""
    return (-0.27, -1.31, -2.24, -3.00, -3.915) if LONG else (-0.27, -1.21, -2.375)


def socket(b, at, size):
    """A forged pocket on the edge of the bed, open (dark) on top when no stake stands in it."""
    x, y, z = at; hx, hy, hz = (v / 2 for v in size); iron = C(STEEL, IRON, 0.75); d = C(DARK, IRON, 0.1); t = 0.009
    b.box(at, size, colour=iron)
    b.add([(x - hx + t, y - hy + t, z + hz + 0.001), (x + hx - t, y - hy + t, z + hz + 0.001), (x + hx - t, y + hy - t, z + hz + 0.001), (x - hx + t, y + hy - t, z + hz + 0.001)], [(0, 1, 2, 3)], d)


def stakes(b):
    """The stake sides: ash stakes in the sockets with slatted rails, in front and on both sides."""
    top = 1.62 if LONG else 1.02; rails = (0.50, 0.86, 1.20, 1.52) if LONG else (0.47, 0.70, 0.92); rng = b.rng
    def wood(a, c, w, h, way): b.board(a, c, w, h, tint((*ASH, 1), rng.uniform(0.86, 1.12))[:3], way, nl=1)
    b.M = Matrix.Identity(4)
    for s in (-1, 1):
        for x in stake_x():
            wood((x, s * STAKE_Y, FLOOR - 0.07), (x, s * STAKE_Y, FLOOR + top + rng.uniform(-0.01, 0.015)), THICK, 0.066, 1.0)
        for z in rails:
            y = s * (STAKE_Y - THICK / 2 - 0.0115)
            wood((X1 - 0.05 + rng.uniform(-0.012, 0.012), y, FLOOR + z), (X0 + 0.01 + rng.uniform(-0.012, 0.012), y, FLOOR + z + rng.uniform(-0.006, 0.006)), 0.022, 0.115, 0.0)
        x = X1 + 0.004
        wood((x, s * 0.36, FLOOR - 0.07), (x, s * 0.36, FLOOR + top), 0.066, THICK, 1.0)
    for z in [z for z in rails if z > 0.9]:
        wood((X1 - 0.031, -HALF + 0.03, FLOOR + z), (X1 - 0.031, HALF - 0.03, FLOOR + z), 0.022, 0.115, 0.5)
    for s in (-1, 1):                              # a coach bolt through every crossing
        for x in stake_x():
            for z in rails if not LONG else (): b.bolt((x, s * (STAKE_Y + THICK / 2 - 0.001), FLOOR + z), (0, s, 0), 0.014, 0.008)


def bed(b):
    iron = C(BLACK, IRON, 0.7); rng = b.rng
    for y in (-0.40, 0.40): b.board((X1 - 0.02, y, 0.79), (X0 + 0.05, y, 0.79), 0.075, 0.12, tint((*OAK, 1), 0.7)[:3], 0.0, nl=1)
    for x in (-0.22, -0.95) + ((-1.73, -2.05) if LONG else ()) + (REAR - 0.43 - 0.17 * LONG, X0 + 0.06): b.board((x, -1.0, 0.915), (x, 1.0, 0.915), 0.07, 0.13, tint((*OAK, 1), 0.8)[:3], 0.5, nl=1)
    n = 7; w = 2 * HALF / n
    for k in range(n):
        y = -HALF + w * (k + 0.5); e = rng.uniform(-0.012, 0.012)
        b.board((X1 + e, y, FLOOR - 0.02), (X0 + e, y, FLOOR - 0.02 + rng.uniform(-0.002, 0.003)), w - rng.uniform(0.006, 0.013), 0.036, tint((*OAK, 1), rng.uniform(0.85, 1.12))[:3], 0.0, nl=1)
    HGT, m = 0.118, 3
    def boards(a, c, out, way, seed):
        """A drop side of three boards from a to c (its foot), with straps, hinges and bolts."""
        a, c, out = Vector(a), Vector(c), Vector(out); d = (c - a).normalized(); L = (c - a).length
        for k in range(m):
            z = FLOOR + 0.012 + HGT * (k + 0.5); j = rng.uniform(-0.004, 0.004)
            col = tint((*OAK, 1), rng.uniform(0.82, 1.18))[:3]
            b.board(a + Vector((0, 0, z)) + out * j, c + Vector((0, 0, z)) + out * j, 0.030, HGT - rng.uniform(0.006, 0.012), col, way, ns=1, nl=2 if L > 2.2 else 1, bow=rng.uniform(-0.006, 0.006))
        ns = 4 if L > 2.2 else 3
        for k in range(ns):
            p = a + d * L * ((k + 0.5) / ns if ns == 3 else (0.09, 0.36, 0.64, 0.91)[k]); r = Matrix((d, out, d.cross(out))).transposed()
            b.box(p + out * 0.020 + Vector((0, 0, FLOOR + 0.135)), (0.046, 0.009, 0.40), r, iron)
            q = p + out * 0.030 + Vector((0, 0, FLOOR - 0.045))
            b.tube([q - d * 0.045, q + d * 0.045], 0.014, 4, iron)
    ends = [X1 - 0.06, X0 + 0.02]
    if LONG: ends[1:1] = [MID + 0.03, MID - 0.03]                 # two shorter sides, with a post between
    for k in range(0, len(ends), 2):
        boards((ends[k], HALF, 0), (ends[k + 1], HALF, 0), (0, 1, 0), 0.0, 1)
        boards((ends[k + 1], -HALF, 0), (ends[k], -HALF, 0), (0, -1, 0), 0.0, 2)
    boards((X0, HALF - 0.01, 0), (X0, -HALF + 0.01, 0), (-1, 0, 0), 0.5, 3)
    def side(s):
        b.box(((X0 + X1) / 2 + 0.005, HALF + 0.004, FLOOR - 0.045), (X1 - X0 + 0.01, 0.012, 0.065), colour=iron)       # the iron edge of the bed
        # Corner irons and the pin on its chain that holds the tailboard.
        b.box((X0 + 0.055, HALF + 0.022, FLOOR + 0.17), (0.075, 0.010, 0.38), colour=iron)
        b.box((X0 - 0.022, HALF - 0.035, FLOOR + 0.17), (0.010, 0.075, 0.38), colour=iron)
        b.tube([(X0 - 0.03, HALF + 0.035, FLOOR + 0.28), (X0 + 0.09, HALF + 0.035, FLOOR + 0.28)], 0.010, 4, iron)
        b.tube([(X0 + 0.09, HALF + 0.035, FLOOR + 0.28), (X0 + 0.11, HALF + 0.036, FLOOR + 0.16), (X0 + 0.055, HALF + 0.03, FLOOR + 0.10)], 0.005, 3, iron, caps=False)
        for x in HOOKS_LONG if LONG else HOOKS:                                    # rope hooks
            b.tube(fillet([(x, HALF + 0.01, FLOOR - 0.05), (x, HALF + 0.045, FLOOR - 0.06), (x, HALF + 0.045, FLOOR - 0.015)], 0.02, 1), 0.007, 3, iron)
        for x in stake_x(): socket(b, (x, STAKE_Y, FLOOR - 0.045), (0.088, 0.066, 0.085))
        socket(b, (X1 + 0.004, 0.36, FLOOR - 0.045), (0.066, 0.088, 0.085))
        if LONG: b.box((MID, HALF + 0.004, FLOOR + 0.17), (0.055, 0.045, 0.40), colour=iron)
        b.box((X1, 0.62, 1.36), (0.05, 0.06, 0.92), colour=iron)                      # headboard posts
        b.box((X0 - 0.02, 0.80, 0.80), (0.03, 0.09, 0.11), colour=iron)               # tail lamp
        b.lathe([(0.033, 0), (0.030, 0.012), (0, 0.018)], (X0 - 0.036, 0.80, 0.80), 6, C((0.45, 0.05, 0.03), GLASS, 0.4), True, Matrix.Rotation(-math.pi / 2, 4, "Y"))
    b.both(side)
    for k in range(5):
        z = FLOOR + 0.085 + k * 0.164
        b.board((X1 - 0.042, -HALF + 0.03 + rng.uniform(-0.01, 0.01), z), (X1 - 0.042, HALF - 0.03, z), 0.026, 0.158, tint((*OAK, 1), rng.uniform(0.8, 1.12))[:3], 0.5, nl=1)
    plate(b, Vector((X0 - 0.03, -0.42, 0.80)), -1)


def bale(b, seed=1.0):
    """A wool bale: a sack packed until it is nearly square, swelling between its lashings,
    with a sewn flap at each end. Closed underneath too, for it hangs from a crane."""
    half = [v / 2 for v in BALE]; vs, idx, fs = [], {}, []; tie = 0.30 / half[1]
    def pt(c):
        k = tuple(round(x, 5) for x in c)
        if k in idx: return idx[k]
        s = sum(abs(x) ** 7.5 for x in c) ** (1 / 7.5); d = Vector(c) / s
        p = Vector([d[i] * half[i] for i in range(3)]); u = d.normalized()
        lump = noise.noise(p * 3.2 + Vector((seed, 0, 0))) * 0.055 + noise.noise(p * 8.0 + Vector((0, seed, 0))) * 0.018
        for y0 in (-0.30, 0.30): lump -= 0.034 * math.exp(-((p.y - y0) / 0.035) ** 2)       # the lashings bite
        swell = 0.04 * (1 - min(1, abs(p.y / half[1]) ** 3))
        p += u * (lump + swell)
        idx[k] = len(vs); vs.append(p); return idx[k]
    g = [-1, -0.74, 0, 0.74, 1]; G = (g, [-1, -0.8, -tie, 0, tie, 0.8, 1], g)       # a line of points under each lashing
    for a in range(3):
        e, f = (a + 1) % 3, (a + 2) % 3
        for s in (-1, 1):
            for i in range(len(G[e]) - 1):
                for j in range(len(G[f]) - 1):
                    q = []
                    for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        c = [0, 0, 0]; c[a] = s; c[e] = G[e][i + di]; c[f] = G[f][j + dj]; q.append(pt(c))
                    fs.append(tuple(q) if s > 0 else tuple(q[::-1]))
    # Drawn to its size, then pressed flat where it stands and less so where the next one lies.
    lo = [min(v[i] for v in vs) for i in range(3)]; hi = [max(v[i] for v in vs) for i in range(3)]
    for v in vs:
        for i in range(3): v[i] = (v[i] - (lo[i] + hi[i]) / 2) * (BALE[i] + (0.05 if i == 2 else 0)) / (hi[i] - lo[i])
        v.z = max(v.z, -half[2]); v.z = min(v.z, half[2] - 0.004 + 0.15 * (v.z - half[2])) if v.z > half[2] - 0.004 else v.z
        v.z += half[2]
    mid = Vector((0, 0, half[2]))
    cs = [C(tint((*HESSIAN, 1), 1.0 + 0.22 * noise.noise(v * 4.0 + Vector((seed, 5, 1))) + 0.1 * noise.noise(v * 14.0))[:3], CLOTH, 0.5) for v in vs]
    b.add(vs, fs, cs, True)
    tree = BVHTree.FromPolygons(vs, fs)
    def on(p, d, lift):
        h = tree.ray_cast(p - d * 2.0, d)
        return (h[0] + h[1] * lift) if h[0] else p
    def cord(rows, col, closed):
        """A ridge laid on the cloth: two faces to a length, and nothing where it cannot be seen."""
        vv = [p for r in rows for p in r]; n = len(rows); ff = []
        for i in range(n if closed else n - 1):
            k = (i + 1) % n
            for j in (0, 1): ff.append((i * 3 + j, i * 3 + j + 1, k * 3 + j + 1, k * 3 + j))
        t = (vv[ff[0][1]] - vv[ff[0][0]]).cross(vv[ff[0][3]] - vv[ff[0][0]])
        if t.dot(vv[ff[0][0]] - mid) < 0: ff = [f[::-1] for f in ff]
        b.add(vv, ff, col, True)
    for t in (-tie, tie):                                                               # lashings, from point to point of the cloth
        rows = []
        for x, z in [(-1, v) for v in g[:-1]] + [(v, 1) for v in g[:-1]] + [(1, v) for v in g[:0:-1]] + [(v, -1) for v in g[:0:-1] if v]:
            p = vs[idx[tuple(round(v, 5) for v in (x, t, z))]]; e = Vector((p.x, 0, p.z - half[2])).normalized()
            rows.append([on(p + Vector((0, dy, 0)), -e, up) for dy, up in ((-0.014, 0.0), (0, 0.014), (0.014, 0.0))])
        cord(rows, C(tint((*ROPE, 1), 0.62)[:3], CLOTH, 0.0), True)
    for s in (-1, 1):                                                                   # the sewn seam of the end flap, and WUL stencilled over it
        rows = []; face = Vector((0, -s, 0))
        for x in (-0.74, 0, 0.74):
            q = vs[idx[(round(x, 5), s, 0)]]
            rows.append([on(q + Vector((0, 0, dz)), face, up) for dz, up in ((-0.010, 0.0), (0, 0.010), (0.010, 0.0))])
        cord(rows, C(tint((*HESSIAN, 1), 0.72)[:3], CLOTH, 0.1), False)
        write_on(b, "WUL", mid + Vector((s * 0.155, 0, 0.055)), 0.135, C((0.13, 0.115, 0.10), CLOTH, 0.5), Vector((-s, 0, 0)), Vector((0, 0, 1)), lambda p: on(p, face, 0.006), thick=0.17, pieces=1)


def grass(b):
    """Stalks and hay caught in the ironwork."""
    rng = b.rng
    spots = [((2.535, 0.80, 0.49), (0.01, 0.12), 9), ((2.555, -0.55, 0.49), (0.01, 0.14), 8), ((0.60, 0.99, 0.525), 0.25, 9), ((0.1, 0.95, 0.525), 0.12, 6), ((-0.45, 0.88, 0.47), 0.25, 8),
             ((REAR + 0.05, 0.62, 0.45), 0.12, 8), ((REAR - 0.57, 0.95, 0.40), 0.06, 7), ((FRONT + 0.06, 0.55, 0.46), 0.10, 7), ((-1.7, HALF + 0.02, FLOOR + 0.02), 0.25, 8), ((X0 - 0.02, 0.2, FLOOR + 0.01), (0.005, 0.5), 10)]
    spots = [(at, spread, (n + 1) // 2) for at, spread, n in spots]
    for at, spread, n in spots:
        for _ in range(n):
            sx, sy = spread if isinstance(spread, tuple) else (spread, 0.03)          # along the edge that caught it
            p = Vector(at) + Vector((rng.uniform(-sx, sx), rng.uniform(-sy, sy), rng.uniform(-0.01, 0.01)))
            d = Vector((rng.uniform(-1, 1), rng.uniform(-0.2, 1), rng.uniform(-1.6, 0.2))).normalized() * rng.uniform(0.07, 0.17)
            s = d.cross(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), 0.3))).normalized() * 0.0035
            col = C(rng.choice([(0.52, 0.45, 0.25), (0.42, 0.42, 0.20), (0.30, 0.36, 0.14)]), LEAF, 0.5); e = p + d + Vector((0, 0, -0.03))
            b.add([p - s, p + s, e], [(0, 1, 2)], col); b.add([p + s, p - s, e], [(0, 1, 2)], col)


def shade(b, others=(), poses=(Matrix.Identity(4),), ground=True, rays=40, reach=1.1):
    """Bakes how much sky each point sees into the length of its normal, among the triangles of
    others and as a mean over the places it can be in (the turns of a wheel)."""
    dirs = []; sums = [0.0] * len(b.P)
    for k in range(rays):
        z = 1 - (k + 0.5) / rays; a = k * 2.399963; r = math.sqrt(1 - z * z); dirs.append(Vector((r * math.cos(a), r * math.sin(a), z)))
    for pose in poses:
        P = [pose @ Vector(p) for p in b.P]; turn = pose.to_3x3(); V = list(P); T = list(b.T)
        for pts, tris in others:
            k = len(V); V += [Vector(p) for p in pts]; T += [tuple(i + k for i in t) for t in tris]
        tree = BVHTree.FromPolygons(V, T); done = {}
        for i, (p, n) in enumerate(zip(P, b.N)):
            if int(b.C[i][3] * 255) // 32 == GLASS: sums[i] += 1.0; continue
            n = turn @ Vector(n)
            key = (round(p[0], 3), round(p[1], 3), round(p[2], 3), round(n[0], 1), round(n[1], 1), round(n[2], 1))
            if key not in done:
                q = Vector((0, 0, 1)).rotation_difference(n); o = Vector(p) + n * 0.004; lit = tot = 0.0
                for d in dirs:
                    w = d.z; e = q @ d; tot += w; h = tree.ray_cast(o, e, reach)
                    if h[0] is None:
                        if ground and e.z < 0 and o.z / -e.z < reach: lit += w * 0.35 * min(1, max(0, o.z) / -e.z / reach + 0.3)   # the grass throws a little back
                        else: lit += w
                    elif h[3] < 0.007: lit += w * 0.6                 # a lip or lap lying on the panel, not a shade over it
                    else: lit += w * 0.25 * (h[3] / reach) ** 1.5
                done[key] = clamp(lit / tot, 0.08, 1.0)
            sums[i] += done[key]
    for i, n in enumerate(b.N): b.N[i] = tuple(Vector(n) * (sums[i] / len(poses)))


def main():
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    write = lambda b, name: b.write(os.path.join(out, name + ".bytes"), "lorry")
    choose(False)
    F, B = Body(11), Body(12)
    wheel(F, 0, 0.028); wheel(B, PAIR, -0.045); wheel(B, -PAIR, 0, False)
    def fitted(w, x, y, side):
        m = Matrix.Translation((x, side * y, AXLE)) @ Matrix.Rotation(0 if side > 0 else math.pi, 4, "Z")
        return [m @ Vector(p) for p in w.P], w.T
    for long in (False, True):
        choose(long); b = Body(7); last = 0; name = "LorryLong" if long else "LorrySmall"
        for part, fn in (("cab", cab_parts), ("front", front), ("chassis", chassis), ("bed", bed), ("grass", grass)):
            fn(b); print(f"[lorry] {name} {part}: {len(b.T) - last} tris"); last = len(b.T)
        s = Body(21); stakes(s)
        body = (list(b.P), list(b.T))
        shade(s, [body]); write(s, name + "Stakes")
        shade(b, [fitted(w, x, y, side) for w, x, y in ((F, FRONT, FRONT_Y), (B, REAR, REAR_Y)) for side in (1, -1)]); write(b, name)
        n = 3 + 2 * long
        print(f"[lorry] {name}: front axle ({FRONT}, +-{FRONT_Y}, {AXLE}), rear axle ({REAR}, +-{REAR_Y}, {AXLE}), tyre radius {R} (rolling {AXLE}); "
              f"bed floor {FLOOR}, inside x {X0 + 0.015:.3f} to {X1 - 0.055:.3f}, half width {HALF - 0.015:.3f} inside, {STAKE_Y + THICK / 2:.3f} over the stakes; "
              f"exhaust {tuple(round(v, 3) for v in EXHAUST())}, headlamps (2.44, +-0.465, 1.045), tail lamps ({X0 - 0.054:.3f}, +-0.80, 0.80); "
              f"bales at x {[round(-0.56 - PITCH * k, 2) for k in range(n)]}, bounds {[(round(min(p[i] for p in b.P), 2), round(max(p[i] for p in b.P), 2)) for i in range(3)]}")
        if not long:
            for w, x, y, nm in ((F, FRONT, FRONT_Y, "LorryWheelF"), (B, REAR, REAR_Y, "LorryWheelR")):
                at = Matrix.Translation((x, y, AXLE))
                shade(w, [body], [at @ Matrix.Rotation(math.radians(a), 4, "Y") for a in range(0, 360, 45)])
                w.N = [tuple(Vector(n) * (1 + 2 / Vector(n).length)) for n in w.N]           # the mark of what rolls
                write(w, nm)
    b = Body(31); bale(b)
    shade(b, poses=[Matrix.Translation((0, 0, 1.0))]); write(b, "Bale")
    print("[lorry] Bale bounds", [(round(min(p[i] for p in b.P), 3), round(max(p[i] for p in b.P), 3)) for i in range(3)])


if __name__ == "__main__":
    main()

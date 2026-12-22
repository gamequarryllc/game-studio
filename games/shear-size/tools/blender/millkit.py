"""Masonry kit for the factory ring (buildings.py, yard.py): walls laid out as
coursed cells with real window openings, slate slopes in rows, tapered stacks.

Everything is written as flat-shaded quads with their own colours, straight to
meshbytes.write_raw: vertex colour is the sRGB albedo for Prop.shader, alpha the
roughness. Blender (X, Y, Z) is Unity (x, z, y).
"""
import math, os, random, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

# Albedo (sRGB) and roughness.
BRICK = (0.50, 0.25, 0.18, 0.92)
BRICK_ALT = (0.56, 0.29, 0.19, 0.92)
BRICK_DARK = (0.39, 0.21, 0.16, 0.92)
HONEY = (0.66, 0.56, 0.39, 0.95)
HONEY_ALT = (0.70, 0.60, 0.43, 0.95)
HONEY_DARK = (0.55, 0.47, 0.34, 0.95)
ASHLAR = (0.76, 0.70, 0.58, 0.9)       # dressed sills, lintels, bands
ASHLAR_DARK = (0.58, 0.53, 0.44, 0.92)
PLINTH = (0.40, 0.38, 0.33, 0.95)
SLATE = (0.25, 0.27, 0.31, 0.62)       # Welsh blue slate
STONE_SLATE = (0.42, 0.39, 0.33, 0.85)  # Yorkshire stone slates
LEAD = (0.46, 0.47, 0.48, 0.5)
GLASS = (0.08, 0.10, 0.12, 0.12)
SASH = (0.84, 0.82, 0.76, 0.7)         # painted glazing bars
IRON = (0.12, 0.13, 0.14, 0.5)
TANK = (0.17, 0.22, 0.21, 0.55)        # cast iron under old green paint
RUSTY = (0.42, 0.24, 0.14, 0.75)
TIMBER = (0.40, 0.31, 0.21, 0.85)
TIMBER_DARK = (0.24, 0.18, 0.13, 0.9)
DOOR_GREEN = (0.16, 0.27, 0.20, 0.7)
DOOR_RED = (0.38, 0.13, 0.10, 0.7)
ROPE = (0.60, 0.52, 0.38, 0.9)
JUTE = (0.70, 0.62, 0.45, 0.95)
SOOT = (0.07, 0.065, 0.06, 0.95)


def shade(c, k):
    return (c[0] * k, c[1] * k, c[2] * k, c[3])


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(4))


class Face:
    """A vertical wall plane from a to b (plan); outward is to the right of a -> b."""
    def __init__(self, a, b):
        self.a = Vector((a[0], a[1], 0.0))
        d = Vector((b[0] - a[0], b[1] - a[1], 0.0))
        self.L = d.length
        self.u = d.normalized()
        self.n = Vector((self.u.y, -self.u.x, 0.0))

    def p(self, u, v, d=0.0):
        return self.a + self.u * u + self.n * d + Vector((0, 0, v))


class Raw:
    def __init__(self, origin=(0, 0, 0), seed=1):
        self.o = Vector(origin)
        self.P, self.N, self.C, self.T = [], [], [], []
        self.rnd = random.Random(seed)

    # ------------------------------------------------------------ primitives
    def jit(self, c, amt=0.06, hue=0.02):
        k = 1.0 + self.rnd.uniform(-amt, amt)
        return (c[0] * k * (1 + self.rnd.uniform(-hue, hue)), c[1] * k, c[2] * k * (1 + self.rnd.uniform(-hue, hue)), c[3])

    def poly(self, pts, col, out=None, normals=None):
        """A convex polygon. `out` is any vector on the visible side; winding follows it."""
        pts = [Vector(p) for p in pts]
        cols = list(col) if isinstance(col[0], (tuple, list)) else [col] * len(pts)
        keep = [i for i in range(len(pts)) if (pts[i] - pts[i - 1]).length > 1e-5]
        if len(keep) < 3: return
        pts = [pts[i] for i in keep]; cols = [cols[i] for i in keep]
        if normals: normals = [Vector(normals[i]) for i in keep]
        n = Vector((0, 0, 0))
        for i in range(1, len(pts) - 1): n += (pts[i] - pts[0]).cross(pts[i + 1] - pts[0])
        if n.length < 1e-9: return
        n.normalize()
        if out is not None and n.dot(Vector(out)) < 0:
            pts.reverse(); cols.reverse(); n = -n
            if normals: normals.reverse()
        i0 = len(self.P)
        for k, p in enumerate(pts):
            q = p + self.o
            self.P.append((q.x, q.y, q.z)); self.N.append(tuple(normals[k]) if normals else (n.x, n.y, n.z)); self.C.append(tuple(cols[k]))
        for k in range(1, len(pts) - 1): self.T.append((i0, i0 + k, i0 + k + 1))

    def obox(self, c, ax, ay, az, col, bottom=False, top=True):
        """A box from its centre and three half-axis vectors."""
        c, ax, ay, az = Vector(c), Vector(ax), Vector(ay), Vector(az)
        def f(o, a, b): self.poly([c + o - a - b, c + o + a - b, c + o + a + b, c + o - a + b], col, o)
        f(ax, ay, az); f(-ax, ay, az); f(ay, ax, az); f(-ay, ax, az)
        if top: f(az, ax, ay)
        if bottom: f(-az, ax, ay)

    def box(self, c, size, col, bottom=False, top=True):
        self.obox(c, (size[0] / 2, 0, 0), (0, size[1] / 2, 0), (0, 0, size[2] / 2), col, bottom, top)

    def beam(self, a, b, w, h, col, ends=True):
        """A bar from a to b, w wide and h deep."""
        a, b = Vector(a), Vector(b)
        d = b - a
        if d.length < 1e-6: return
        x = d.normalized()
        side = x.cross(Vector((0, 0, 1)))
        if side.length < 1e-4: side = Vector((1, 0, 0))
        side.normalize(); up = side.cross(x)
        c = (a + b) / 2; ax, ay, az = side * (w / 2), d / 2, up * (h / 2)
        def f(o, p, q): self.poly([c + o - p - q, c + o + p - q, c + o + p + q, c + o - p + q], col, o)
        f(ax, ay, az); f(-ax, ay, az); f(az, ax, ay); f(-az, ax, ay)
        if ends: f(ay, ax, az); f(-ay, ax, az)

    def fbox(self, F, u0, u1, v0, v1, d0, d1, col, sides=True, top=True, bottom=True):
        """A block standing proud of a wall face."""
        self.poly([F.p(u0, v0, d1), F.p(u1, v0, d1), F.p(u1, v1, d1), F.p(u0, v1, d1)], col, F.n)
        if sides:
            self.poly([F.p(u0, v0, d0), F.p(u0, v0, d1), F.p(u0, v1, d1), F.p(u0, v1, d0)], col, -F.u)
            self.poly([F.p(u1, v0, d0), F.p(u1, v0, d1), F.p(u1, v1, d1), F.p(u1, v1, d0)], col, F.u)
        if top: self.poly([F.p(u0, v1, d0), F.p(u1, v1, d0), F.p(u1, v1, d1), F.p(u0, v1, d1)], col, (0, 0, 1))
        if bottom: self.poly([F.p(u0, v0, d0), F.p(u1, v0, d0), F.p(u1, v0, d1), F.p(u0, v0, d1)], col, (0, 0, -1))

    def tube(self, c, rings, col, segs=16, cap=None, band=None):
        """A round stack: rings is [(z, radius)], smooth round the axis. `col` may be a function of (z, k)."""
        c = Vector(c)
        for i in range(len(rings) - 1):
            (z0, r0), (z1, r1) = rings[i], rings[i + 1]
            slope = (r0 - r1) / max(1e-4, z1 - z0) if z1 > z0 else 0.0
            for k in range(segs):
                a0, a1 = 2 * math.pi * k / segs, 2 * math.pi * (k + 1) / segs
                d0, d1 = Vector((math.cos(a0), math.sin(a0), 0)), Vector((math.cos(a1), math.sin(a1), 0))
                if abs(z1 - z0) < 1e-5:
                    ns = [Vector((0, 0, 1 if r0 > r1 else -1))] * 4
                elif z1 < z0:                                    # a bore, seen from inside
                    ns = [-d0, -d1, -d1, -d0]
                else:
                    n0 = Vector((d0.x, d0.y, slope)).normalized(); n1 = Vector((d1.x, d1.y, slope)).normalized()
                    ns = [n0, n1, n1, n0]
                cc = col(0.5 * (z0 + z1), k) if callable(col) else col
                self.poly([c + d0 * r0 + Vector((0, 0, z0)), c + d1 * r0 + Vector((0, 0, z0)), c + d1 * r1 + Vector((0, 0, z1)), c + d0 * r1 + Vector((0, 0, z1))],
                          cc, ns[0] + ns[1], normals=ns)
        if cap is not None:
            z, r = rings[-1]
            self.poly([c + Vector((math.cos(2 * math.pi * k / segs) * r, math.sin(2 * math.pi * k / segs) * r, z)) for k in range(segs)], cap, (0, 0, 1))

    # ------------------------------------------------------------ masonry
    def masonry(self, base, alt, dark, band=0.07, amt=0.07):
        """Coursed walling: every other course a shade apart, odd stones lighter or burnt."""
        def f(u, v, i, j):
            r = self.rnd.random()
            c = alt if r < 0.14 else dark if r < 0.24 else base
            return self.jit(shade(c, 1.0 + (band if j % 2 else -band) * 0.5), amt)
        return f

    def wall(self, F, z0, z1, mat, openings=(), top=None, breaks=(), cell=(1.5, 0.6), d=0.0, u0=0.0, u1=None, soot=0.14):
        """A wall in courses with holes left for `openings` (u0, u1, v0, v1). `top(u)` raises
        the head of the wall above z1 (gables, sawteeth); it must be straight between `breaks`."""
        u1 = F.L if u1 is None else u1
        zt = max([z1] + [top(b) for b in list(breaks) + [u0, u1]]) if top else z1
        def lines(lo, hi, must, step):
            pts = sorted({round(x, 4) for x in [lo, hi] + [m for m in must if lo < m < hi]})
            out = [pts[0]]
            for a, b in zip(pts, pts[1:]):
                n = max(1, math.ceil((b - a) / step - 1e-6))
                out += [a + (b - a) * k / n for k in range(1, n + 1)]
            return out
        us = lines(u0, u1, [o[0] for o in openings] + [o[1] for o in openings] + list(breaks), cell[0])
        vs = lines(z0, zt, [o[2] for o in openings] + [o[3] for o in openings] + [z1], cell[1])
        for i in range(len(us) - 1):
            ua, ub = us[i], us[i + 1]
            for j in range(len(vs) - 1):
                va, vb = vs[j], vs[j + 1]
                um, vm = (ua + ub) / 2, (va + vb) / 2
                if any(o[0] - 1e-4 < um < o[1] + 1e-4 and o[2] - 1e-4 < vm < o[3] + 1e-4 for o in openings): continue
                pts = [(ua, va), (ub, va), (ub, vb), (ua, vb)]
                if top and vb > z1 + 1e-5:
                    ta, tb = top(ua), top(ub)
                    if va >= max(ta, tb) - 1e-5: continue
                    pts = _clip_under(pts, ua, ta, ub, tb)
                    if len(pts) < 3: continue
                c = mat(um, vm, i, j)
                # Soot and damp: darker under the eaves and toward the foot.
                k = 1.0 - soot * max(0.0, 1.0 - (vm - z0) / 1.6) - (soot * 0.8 * max(0.0, 1.0 - (z1 - vm) / 1.4) if top is None else 0.0)
                self.poly([F.p(a, b, d) for a, b in pts], shade(c, k), F.n)

    def window(self, F, u0, u1, v0, v1, reveal, panes=(3, 4), depth=0.24, sill=ASHLAR, lintel=ASHLAR, bars=SASH, frame=True, lintel_h=0.34):
        """A recessed, many-paned window with a stone sill and lintel. Returns its opening."""
        d = -depth
        rv = shade(reveal, 0.8)
        self.poly([F.p(u0, v0), F.p(u0, v0, d), F.p(u0, v1, d), F.p(u0, v1)], rv, F.u)
        self.poly([F.p(u1, v0), F.p(u1, v0, d), F.p(u1, v1, d), F.p(u1, v1)], rv, -F.u)
        self.poly([F.p(u0, v0), F.p(u1, v0), F.p(u1, v0, d), F.p(u0, v0, d)], shade(sill or reveal, 0.9), (0, 0, 1))
        self.poly([F.p(u0, v1), F.p(u1, v1), F.p(u1, v1, d), F.p(u0, v1, d)], shade(reveal, 0.6), (0, 0, -1))
        g = self.jit(GLASS, 0.35, 0.0)
        if self.rnd.random() < 0.25: g = mix(g, (0.22, 0.27, 0.31, 0.12), self.rnd.uniform(0.3, 0.8))  # a pane catching the sky
        self.poly([F.p(u0, v0, d), F.p(u1, v0, d), F.p(u1, v1, d), F.p(u0, v1, d)], g, F.n)
        b = d + 0.06
        def bar(a0, a1, b0, b1): self.poly([F.p(a0, b0, b), F.p(a1, b0, b), F.p(a1, b1, b), F.p(a0, b1, b)], bars, F.n)
        fw = 0.09
        if frame:
            bar(u0, u0 + fw, v0, v1); bar(u1 - fw, u1, v0, v1); bar(u0 + fw, u1 - fw, v0, v0 + fw); bar(u0 + fw, u1 - fw, v1 - fw, v1)
        t = 0.065
        for k in range(1, panes[0]):
            x = u0 + (u1 - u0) * k / panes[0]; bar(x - t / 2, x + t / 2, v0 + fw, v1 - fw)
        for k in range(1, panes[1]):
            y = v0 + (v1 - v0) * k / panes[1]; bar(u0 + fw, u1 - fw, y - t / 2, y + t / 2)
        if sill: self.fbox(F, u0 - 0.16, u1 + 0.16, v0 - 0.2, v0, -0.02, 0.15, sill)
        if lintel: self.fbox(F, u0 - 0.2, u1 + 0.2, v1, v1 + lintel_h, -0.02, 0.06, lintel)
        return (u0, u1, v0, v1)

    def windows(self, F, centres, w, v0, v1, reveal, **kw):
        return [self.window(F, c - w / 2, c + w / 2, v0, v1, reveal, **kw) for c in centres]

    def door(self, F, u0, u1, v0, v1, reveal, paint, lintel=ASHLAR, planks=None, depth=0.2, straps=True, lintel_h=0.42, jambs=None):
        """Planked double doors in a deep opening under a stone lintel. Returns the opening."""
        d = -depth
        rv = shade(reveal, 0.75)
        self.poly([F.p(u0, v0), F.p(u0, v0, d), F.p(u0, v1, d), F.p(u0, v1)], rv, F.u)
        self.poly([F.p(u1, v0), F.p(u1, v0, d), F.p(u1, v1, d), F.p(u1, v1)], rv, -F.u)
        self.poly([F.p(u0, v1), F.p(u1, v1), F.p(u1, v1, d), F.p(u0, v1, d)], shade(reveal, 0.6), (0, 0, -1))
        self.poly([F.p(u0, v0), F.p(u1, v0), F.p(u1, v0, d), F.p(u0, v0, d)], ASHLAR_DARK, (0, 0, 1))
        n = planks or max(4, int(round((u1 - u0) / 0.3)))
        for k in range(n):
            a, b = u0 + (u1 - u0) * k / n, u0 + (u1 - u0) * (k + 1) / n
            self.poly([F.p(a, v0, d), F.p(b, v0, d), F.p(b, v1, d), F.p(a, v1, d)], self.jit(paint, 0.12), F.n)
        um = (u0 + u1) / 2
        self.poly([F.p(um - 0.03, v0, d + 0.02), F.p(um + 0.03, v0, d + 0.02), F.p(um + 0.03, v1, d + 0.02), F.p(um - 0.03, v1, d + 0.02)], shade(paint, 0.35), F.n)
        if straps:
            for y in (v0 + (v1 - v0) * 0.2, v0 + (v1 - v0) * 0.78):
                self.fbox(F, u0 + 0.05, u1 - 0.05, y - 0.06, y + 0.06, d, d + 0.04, IRON, sides=False)
        if lintel: self.fbox(F, u0 - 0.3, u1 + 0.3, v1, v1 + lintel_h, -0.02, 0.08, lintel)
        if jambs:
            # Long-and-short dressed blocks up both sides.
            z, k = v0, 0
            while z < v1 - 0.05:
                h = min(0.45, v1 - z); w = 0.42 if k % 2 else 0.26
                self.fbox(F, u0 - w, u0, z, z + h, -0.02, 0.05, self.jit(jambs, 0.05)); self.fbox(F, u1, u1 + w, z, z + h, -0.02, 0.05, self.jit(jambs, 0.05))
                z += h; k += 1
        return (u0, u1, v0, v1)

    def hoist(self, F, u, v, reach=1.7, drop=None, bale=None, canopy=SLATE):
        """A taking-in hoist: jib beam and brace out of the wall, a sheave, a chain and hook,
        under a small slated canopy (a lucam)."""
        tip = F.p(u, v, reach)
        self.beam(F.p(u, v, -0.1), tip, 0.2, 0.26, TIMBER_DARK)
        self.beam(F.p(u, v - 1.1, 0.0), F.p(u, v - 0.1, reach * 0.72), 0.12, 0.14, TIMBER_DARK)
        self.obox(F.p(u, v - 0.3, reach - 0.25), F.u * 0.05, F.n * 0.2, Vector((0, 0, 0.2)), IRON, bottom=True)
        if canopy:
            w, r0, r1 = 0.95, v + 0.25, v + 0.75
            for s in (-1, 1):
                self.poly([F.p(u + s * w, r0, 0), F.p(u + s * w, r0, reach + 0.25), F.p(u, r1, reach + 0.25), F.p(u, r1, 0)], self.jit(canopy, 0.05), F.u * s + Vector((0, 0, 2)))
                self.poly([F.p(u + s * w, r0, 0), F.p(u + s * w, r0, reach + 0.25), F.p(u, r1, reach + 0.25), F.p(u, r1, 0)], TIMBER_DARK, -(F.u * s) - Vector((0, 0, 2)))
            self.poly([F.p(u - w, r0, reach + 0.25), F.p(u + w, r0, reach + 0.25), F.p(u, r1, reach + 0.25)], TIMBER, F.n)
            for s in (-1, 1):
                self.beam(F.p(u + s * (w - 0.08), r0 - 0.06, 0), F.p(u + s * (w - 0.08), r0 - 0.06, reach + 0.2), 0.1, 0.12, TIMBER_DARK)
        if drop is not None:
            top = F.p(u, v - 0.45, reach - 0.25)
            self.beam(top, F.p(u, drop, reach - 0.25), 0.045, 0.045, IRON, ends=False)
            if bale:
                c = F.p(u, drop - 0.42, reach - 0.25)
                self.obox(c, F.u * 0.55, F.n * 0.4, Vector((0, 0, 0.4)), self.jit(bale, 0.05), bottom=True)
                for s in (-0.28, 0.28):
                    self.obox(c + F.u * s, F.u * 0.035, F.n * 0.415, Vector((0, 0, 0.415)), ROPE, bottom=True)

    def quoins(self, x, y, sx, sy, z0, z1, col, h=0.42, proud=0.05, size=(0.75, 0.42)):
        """Long-and-short corner stones at (x, y); sx, sy point out of the building."""
        z, k = z0, 0
        while z < z1 - 0.05:
            hh = min(h, z1 - z)
            a, b = size if k % 2 else size[::-1]
            cx, cy = x - sx * (a / 2 - proud), y - sy * (b / 2 - proud)
            self.box((cx, cy, z + hh / 2), (a, b, hh - 0.03), self.jit(col, 0.06), top=False)
            z += hh; k += 1

    def band(self, x0, x1, y0, y1, z, h, proud, col):
        """A string course or cornice right round a rectangular plan."""
        self.box(((x0 + x1) / 2, (y0 + y1) / 2, z + h / 2), (x1 - x0 + 2 * proud, y1 - y0 + 2 * proud, h), col, bottom=True)

    # ------------------------------------------------------------ roofs
    def slope(self, e0, e1, r1, r0, rows, cols, col, lichen=0.0):
        """A roof slope from the eaves e0-e1 up to the ridge r0-r1, slated in rows."""
        e0, e1, r0, r1 = Vector(e0), Vector(e1), Vector(r0), Vector(r1)
        n = (e1 - e0).cross(r0 - e0)
        if n.z < 0: n = -n
        for j in range(rows):
            f0, f1 = j / rows, (j + 1) / rows
            a0, a1 = e0.lerp(r0, f0), e1.lerp(r1, f0)
            b0, b1 = e0.lerp(r0, f1), e1.lerp(r1, f1)
            row = 1.0 + (0.045 if j % 2 else -0.045) + self.rnd.uniform(-0.03, 0.03)
            for i in range(cols):
                g0, g1 = i / cols, (i + 1) / cols
                c = self.jit(shade(col, row), 0.05)
                if lichen and self.rnd.random() < lichen: c = mix(c, (0.50, 0.50, 0.36, 0.9), self.rnd.uniform(0.2, 0.5))
                self.poly([a0.lerp(a1, g0), a0.lerp(a1, g1), b0.lerp(b1, g1), b0.lerp(b1, g0)], c, n)

    def gable_roof(self, x0, x1, y0, y1, z, rise, col, eave=0.55, verge=0.35, thick=0.16, ridge=LEAD, lichen=0.0, gutter=True, barge=TIMBER_DARK):
        """A pitched roof with its ridge along x, oversailing the walls at eaves and verges."""
        yc, half = (y0 + y1) / 2, (y1 - y0) / 2
        ze = z - eave * rise / half
        xa, xb = x0 - verge, x1 + verge
        rows = max(4, int(round(math.hypot(half + eave, rise + z - ze) / 0.55)))
        cols = max(4, int(round((xb - xa) / 1.6)))
        dz = Vector((0, 0, thick))
        for s, ye in ((-1, y0 - eave), (1, y1 + eave)):
            e0, e1, r0, r1 = Vector((xa, ye, ze)), Vector((xb, ye, ze)), Vector((xa, yc, z + rise)), Vector((xb, yc, z + rise))
            self.slope(e0, e1, r1, r0, rows, cols, col, lichen)
            self.poly([e0 - dz, e1 - dz, r1 - dz, r0 - dz], TIMBER_DARK, (0, 0, -1))            # soffit
            self.poly([e0, e1, e1 - dz, e0 - dz], barge, (0, s, 0))                              # fascia
            for xe, o in ((xa, -1), (xb, 1)):
                p, q = Vector((xe, ye, ze)), Vector((xe, yc, z + rise))
                self.poly([p, q, q - dz * 1.6, p - dz * 1.6], barge, (o, 0, 0))                  # barge board
            if gutter: self.box(((xa + xb) / 2, ye + s * 0.07, ze - 0.05), (xb - xa, 0.16, 0.13), IRON, bottom=True)
        self.box(((xa + xb) / 2, yc, z + rise + 0.03), (xb - xa + 0.04, 0.36, 0.16), ridge)

    def coping(self, x, y0, y1, z, rise, col=ASHLAR, w=0.5, t=0.26):
        """Stone coping up a gable at x (ridge along x), with kneelers and an apex stone."""
        yc = (y0 + y1) / 2
        for ye in (y0, y1):
            self.beam((x, ye, z + 0.1), (x, yc, z + rise + 0.1), w, t, col)
            self.box((x, ye, z - 0.05), (w + 0.1, 0.7, 0.6), shade(col, 0.95), bottom=True)       # kneeler
        self.box((x, yc, z + rise + 0.25), (w + 0.1, 0.5, 0.5), col, bottom=True)
        self.box((x, yc, z + rise + 0.7), (0.24, 0.24, 0.5), col)

    def downpipe(self, F, u, z0, z1):
        self.fbox(F, u - 0.06, u + 0.06, z0, z1, 0.02, 0.14, IRON, top=False, bottom=False)
        self.fbox(F, u - 0.14, u + 0.14, z1 - 0.3, z1, 0.02, 0.24, IRON)

    def write(self, path, tag="mill"):
        nv, nt = meshbytes.write_raw(path, self.P, self.N, self.C, self.T)
        print(f"[{tag}] {os.path.basename(path)}: {nv} verts, {nt} tris")
        return nt


def _clip_under(pts, ua, ta, ub, tb):
    """Keeps the part of a wall cell under the line from (ua, ta) to (ub, tb)."""
    def side(p): return (p[1] - ta) * (ub - ua) - (tb - ta) * (p[0] - ua)   # > 0 above the line
    out = []
    for i in range(len(pts)):
        p, q = pts[i], pts[(i + 1) % len(pts)]
        sp, sq = side(p), side(q)
        if sp <= 1e-9: out.append(p)
        if (sp < -1e-9 and sq > 1e-9) or (sp > 1e-9 and sq < -1e-9):
            t = sp / (sp - sq)
            out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out

"""The wool journey's machinery at the camp: a portable belt elevator that feeds the press, a
hand-winch pillar crane that swings bales onto the lorry, the tied bale itself and the timber
loading stage of the scrappy start. Farm kit of about 1950, twenty summers out of doors.

Run headless:  python3 journey.py <out-dir>
Every model is written in its OWN axes with its pivot at the origin, so that Unity can move
it: CAMP_JOURNEY.md lists the parts, pivots, sizes and how each is meant to move.
Blender (X, Y, Z) = Unity (x, z, y); a part's "forward" is +Y here (Unity +z).

Vertex colour RGB is the albedo (sRGB), A the roughness, for Prop.shader. Steel and rubber
want Materials/Plastic (the Prop shader with a faint grain), the timber Materials/Prop, the
bale Materials/Plastic with _Weave 1 (as CampSacks). Paint fades and chalks by noise, rusts
where noise and an edge agree, and every sawn or sheared edge is a narrow facet of its own
so that the wear can sit on it.
"""
import math, os, sys
import bpy
from mathutils import Vector, Matrix, noise
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from campkit import Kit, tint, mix, clamp
from tools import smooth as spline
import lorry                               # for its lettering: the bale carries the lorry's WUL

BLUE = (0.175, 0.285, 0.40, 0.55)        # the elevator: implement blue, gone chalky
BLUE_PALE = (0.40, 0.475, 0.52, 0.82)
OCHRE = (0.60, 0.43, 0.12, 0.55)        # the crane: yellow ochre
OCHRE_PALE = (0.66, 0.585, 0.38, 0.82)
RED = (0.42, 0.14, 0.095, 0.55)         # wheels and the petrol tank
RED_PALE = (0.56, 0.30, 0.22, 0.82)
ENGINE = (0.115, 0.165, 0.125, 0.45)     # engine green under oil
ENGINE_PALE = (0.21, 0.25, 0.20, 0.6)
GALV = (0.40, 0.41, 0.40, 0.5)           # galvanised sheet, the spangle long gone
GALV_PALE = (0.53, 0.53, 0.50, 0.72)
RUST = (0.37, 0.195, 0.10, 0.88)
RUST_DARK = (0.20, 0.105, 0.065, 0.92)
BARE = (0.33, 0.32, 0.30, 0.42)          # steel rubbed bright, then dulled
IRON = (0.15, 0.14, 0.13, 0.55)
GREASE = (0.06, 0.052, 0.045, 0.3)
RUBBER = (0.075, 0.072, 0.07, 0.86)
RUBBER_WORN = (0.185, 0.175, 0.16, 0.92)
ALLOY = (0.44, 0.44, 0.42, 0.5)
CONCRETE = (0.47, 0.46, 0.42, 0.95)
OAK = (0.40, 0.335, 0.255, 0.9)
OAK_DARK = (0.27, 0.23, 0.19, 0.93)
HESSIAN = (0.455, 0.40, 0.305, 0.98)
TWINE = (0.20, 0.33, 0.50, 0.9)          # blue baler twine, sun-faded
ROPE = (0.50, 0.43, 0.30, 0.95)
WIRE = (0.19, 0.18, 0.17, 0.5)


def n3(p, s=0.0): return noise.noise(Vector((p[0] + s, p[1] + s * 0.37, p[2] - s * 0.71)))
def lerp(a, b, t): return a + (b - a) * t
def step(a, b, x): t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t)


def painted(base, pale, rust=0.3, seed=0.0, bare=BARE):
    """A colour for a point p of old painted steel. edge: 0 inside a panel, 1 on an arris."""
    def fn(p, edge=0.0):
        f, g, h = n3(Vector(p) * 1.3, seed), n3(Vector(p) * 5.0, seed + 3.0), n3(Vector(p) * 17.0, seed + 7.0)
        c = tint(mix(base, pale, clamp(0.42 + 0.85 * f + 0.25 * g)), 1.0 + 0.11 * h)
        r = rust - 0.60 + 1.1 * g + 0.6 * h + 0.5 * f + edge * 0.45
        if r > 0: return mix(c, mix(RUST, RUST_DARK, clamp(0.5 + 1.3 * h)), clamp(r * 3.0))
        if edge: c = mix(c, bare, edge * clamp(0.3 + 1.1 * h + 0.6 * g))
        return c
    return fn


def flat(base, seed=0.0, rust=0.0, k=0.14):
    """Unpainted stuff: iron, rubber, rope. A little tone, and rust if asked."""
    def fn(p, edge=0.0):
        g, h = n3(Vector(p) * 5.0, seed), n3(Vector(p) * 19.0, seed + 5.0)
        c = tint(base, 1.0 + k * g + k * 0.6 * h + 0.25 * edge)
        r = rust + 0.7 * g + 0.5 * h - 0.6
        return mix(c, mix(RUST, RUST_DARK, clamp(0.5 + h)), clamp(r * 3.0)) if r > 0 else c
    return fn


def rect(w, h, c=0.0):
    """(profile, wear): a bar w wide and h high; c chamfers its four edges."""
    a, b = w / 2, h / 2
    if c <= 0: return [(a, -b), (a, b), (-a, b), (-a, -b)], [0.25] * 4
    return [(a, -b + c), (a, b - c), (a - c, b), (-a + c, b), (-a, b - c), (-a, -b + c), (-a + c, -b), (a - c, -b)], [0, 1, 0, 1, 0, 1, 0, 1]


def chan(h0, h1, f, t=0.006):
    """A channel: web from v = h0 to h1 at u = 0, flanges out to u = f (minus f turns it over)."""
    s = 1 if f > 0 else -1; f = abs(f)
    pts = [(0, h0), (f, h0), (f, h0 + t), (t, h0 + t), (t, h1 - t), (f, h1 - t), (f, h1), (0, h1)]
    wear = [0.1, 1, 0, 0, 0, 1, 0.7, 0]
    if s < 0: pts = [(-u, v) for u, v in pts][::-1]; wear = wear[-2::-1] + wear[-1:]
    return pts, wear


def angle(a, b, t=0.005):
    """Angle iron: legs along +u (a) and +v (b); a negative leg points the other way."""
    sa, sb = (1 if a > 0 else -1), (1 if b > 0 else -1); a, b = abs(a), abs(b)
    pts = [(0, 0), (a, 0), (a, t), (t, t), (t, b), (0, b)]; wear = [0.1, 1, 0, 0, 1, 0.1]
    pts = [(u * sa, v * sb) for u, v in pts]
    if sa * sb < 0: pts = pts[::-1]; wear = wear[-2::-1] + wear[-1:]
    return pts, wear


def strip2(p0, p1, t):
    """A sheet's section from p0 to p1, t thick."""
    d = (Vector(p1) - Vector(p0)).normalized(); n = Vector((-d.y, d.x)) * t / 2
    q = [Vector(p0) - n, Vector(p1) - n, Vector(p1) + n, Vector(p0) + n]
    return [tuple(v) for v in q], [0, 1, 0, 1]


def loop2(c0, r0, c1, r1, n=6):
    """The path of an open belt round two wheels, as 2D points: along the top from wheel 0 to
    wheel 1, round wheel 1, back underneath, round wheel 0. Also returns where each part starts."""
    c0, c1 = Vector(c0), Vector(c1); d = c1 - c0; D = d.length; d /= D
    c = (r0 - r1) / D; s = math.sqrt(1 - c * c); perp = Vector((-d.y, d.x))
    up, dn = d * c + perp * s, d * c - perp * s
    a_up, a_dn = math.atan2(up.y, up.x), math.atan2(dn.y, dn.x)
    pts = [c0 + up * r0, c1 + up * r1]
    sweep = (a_dn - a_up) % (2 * math.pi) - 2 * math.pi         # clockwise round the far wheel
    pts += [c1 + Vector((math.cos(a_up + sweep * k / n), math.sin(a_up + sweep * k / n))) * r1 for k in range(1, n + 1)]
    pts.append(c0 + dn * r0)
    sweep = (a_up - a_dn) % (2 * math.pi) - 2 * math.pi
    pts += [c0 + Vector((math.cos(a_dn + sweep * k / n), math.sin(a_dn + sweep * k / n))) * r0 for k in range(1, n)]
    return pts


class Shop(Kit):
    """Steelwork on the camp kit."""
    def ext(self, a, b, prof, col, seg=0.3, up=(0, 0, 1), caps=True, roll=0.0, end=0.8):
        """Draws the section prof = (points, wear) from a to b. A point (u, v) lies u along
        up x (b - a) and v along up; the points run counter-clockwise seen from b."""
        pts, wear = prof
        a, b = Vector(a), Vector(b); d = b - a; L = d.length; x = d / L
        y = Vector(up).cross(x)
        if y.length < 1e-4: y = Vector((0, 1, 0)).cross(x)
        y.normalize(); z = x.cross(y)
        if roll: q = Matrix.Rotation(roll, 3, x); y, z = q @ y, q @ z
        ns = max(1, round(L / seg)); n = len(pts)
        for i in range(n):
            j = (i + 1) % n; verts, cols = [], []
            for s in range(ns + 1):
                o = a + d * (s / ns)
                for q in (i, j):
                    p = o + y * pts[q][0] + z * pts[q][1]
                    verts.append(p); cols.append(col(p, wear[i]))
            self.add(verts, [(2 * s, 2 * s + 1, 2 * s + 3, 2 * s + 2) for s in range(ns)], cols, True)
        if not caps: return
        tris = tessellate_polygon([[Vector((u, v, 0)) for u, v in pts]])
        for o, sign in ((a, -1), (b, 1)):
            vs = [o + y * u + z * v for u, v in pts]
            fs = []
            for t in tris:
                nrm = (vs[t[1]] - vs[t[0]]).cross(vs[t[2]] - vs[t[0]])
                fs.append(tuple(t) if nrm.dot(x) * sign > 0 else tuple(t[::-1]))
            self.add(vs, fs, [tint(col(p, 0.7), end) for p in vs], False)

    def bar(self, a, b, w, h, col, c=0.005, **k): self.ext(a, b, rect(w, h, c), col, **k)

    def rod(self, pts, r, col, sides=6, caps=True, wear=0.2, **k):
        pts = [Vector(p) for p in pts]
        self.tube(pts, r, sides, [col(p, wear) for p in pts], True, caps, **k)

    def turn(self, prof, c, axis, col, sides=12, wear=None, smooth=True, deform=None, spin=0.0):
        """A lathed shape of (r, along) about axis through c."""
        m = Vector((0, 0, 1)).rotation_difference(Vector(axis).normalized()).to_matrix().to_4x4(); c = Vector(c)
        def colour(k, j):
            a = spin + 2 * math.pi * j / sides
            return col(c + m @ Vector((prof[k][0] * math.cos(a), prof[k][0] * math.sin(a), prof[k][1])), wear[k] if wear else 0.0)
        self.lathe(prof, c, sides, colour, smooth, m, deform=deform, spin=spin)

    def slab(self, c, size, col, rot=None, wear=0.45):
        """A plain box with the colour of each of its corners."""
        r = rot if rot is not None else Matrix.Identity(3); c = Vector(c)
        cols = [col(c + r @ Vector((sx * size[0], sy * size[1], sz * size[2])), wear) for sz in (-0.5, 0.5) for sy in (-0.5, 0.5) for sx in (-0.5, 0.5)]
        self.box(c, size, r, cols=cols)

    def stud(self, p, n, r, col, h=None):
        """A bolt head or rivet: a low four-sided point."""
        p, n = Vector(p), Vector(n).normalized(); h = h or r * 0.7
        a = n.orthogonal().normalized(); b = n.cross(a)
        vs = [p + a * r, p + b * r, p - a * r, p - b * r, p + n * h]
        self.add(vs, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], [col(p, 0.3)] * 4 + [col(p, 1.0)], False)

    def panel(self, quad, col, nu=3, nv=3, rim=(1, 1, 1, 1), double=True):
        """A sheet through four corners (counter-clockwise from its face). rim: which of the
        edges v = 0, u = 1, v = 1, u = 0 are cut edges that wear."""
        q = [Vector(p) for p in quad]
        def at(i, j):
            u, v = i / nu, j / nv
            return q[0].lerp(q[1], u).lerp(q[3].lerp(q[2], u), v)
        def colour(i, j):
            e = max(rim[0] * (j == 0), rim[1] * (i == nu), rim[2] * (j == nv), rim[3] * (i == 0))
            return col(at(i, j), e * 0.8)
        self.sheet(at, nu, nv, colour, double, False)


def frame(origin, x, y, z):
    """A matrix whose axes are x, y and z at origin."""
    return Matrix(((x[0], y[0], z[0], origin[0]), (x[1], y[1], z[1], origin[1]), (x[2], y[2], z[2], origin[2]), (0, 0, 0, 1)))


# ---- the elevator ---------------------------------------------------------------------------------
# Origin on the ground under the tail drum, the belt running up along +Y.
RISE = math.radians(24.5)
TAIL = Vector((0.0, 0.0, 0.40))           # the tail drum's axis
RUN = 3.90                                # axis to axis
DRUM = 0.060                              # drum radius; the belt is 8 mm thick
BELT_OUT = DRUM + 0.008
BELT_HALF = 0.21
ALONG = Vector((0, math.cos(RISE), math.sin(RISE)))
NORMAL = Vector((0, -math.sin(RISE), math.cos(RISE)))
HEAD = TAIL + ALONG * RUN
PULLEY_X, PULLEY_R = 0.375, 0.16
AXLE = Vector((0.0, 2.05, 0.30))
ENGINE_AT = Vector((0.06, 2.15, 0.585))
CLEATS = 20                               # flights round the belt
BELT_ROUND = 2 * RUN + 2 * math.pi * BELT_OUT


def on_belt(x, s, n=0.0): return TAIL + Vector((x, 0, 0)) + ALONG * s + NORMAL * n


def belt_point(d):
    """Where a flight is after d metres round the belt, from the top of the tail drum: its
    place on the belt's face, the way it is going, and the way it stands off the belt."""
    d %= BELT_ROUND; turn = math.pi * BELT_OUT
    if d < RUN: return TAIL + ALONG * d + NORMAL * BELT_OUT, ALONG, NORMAL
    d -= RUN
    if d < turn:
        a = d / BELT_OUT; n = NORMAL * math.cos(a) + ALONG * math.sin(a)
        return HEAD + n * BELT_OUT, ALONG * math.cos(a) - NORMAL * math.sin(a), n
    d -= turn
    if d < RUN: return HEAD - ALONG * d - NORMAL * BELT_OUT, -ALONG, -NORMAL
    a = (d - RUN) / BELT_OUT; n = -NORMAL * math.cos(a) - ALONG * math.sin(a)
    return TAIL + n * BELT_OUT, -ALONG * math.cos(a) + NORMAL * math.sin(a), n


def conveyor_frame(k):
    blue = painted(BLUE, BLUE_PALE, 0.30, 1.0); zinc = painted(GALV, GALV_PALE, 0.20, 4.0, GALV_PALE)
    def galv(p, e=0.0):
        """Sheet: rain has drawn the rust down it in streaks, and the seams hold the wet."""
        run = clamp(0.5 + 1.6 * n3((p[0] * 13.0, p[1] * 13.0, p[2] * 1.5), 6.0))
        return tint(zinc(p, e + 0.5 * run * run - 0.12), 1.0 - 0.22 * run)
    iron = flat(IRON, 2.0, 0.25); grease = flat(GREASE, 3.0)
    k.M = frame(TAIL, (1, 0, 0), ALONG, NORMAL)          # x across, y along the belt, z off its face
    # The two side rails, the pan the belt slides on, the trough boards above it.
    for s in (1, -1):
        k.ext((s * 0.25, RUN + 0.17, 0), (s * 0.25, -0.24, 0), chan(-0.105, 0.058, s * 0.046), blue, 0.45)
        p, w = strip2((s * 0.236, 0.060), (s * 0.305, 0.165), 0.004)
        k.ext((0, RUN - 0.10, 0), (0, -0.16, 0), (p, w), galv, 0.5)
        for y in (0.9, 1.75, 2.6, 3.45):                                         # the board's stays
            k.bar((s * 0.296, y, 0.058), (s * 0.325, y, 0.15), 0.005, 0.028, blue, 0, up=(0, 1, 0))
        for y in (0.42, 1.28, 2.14, 3.0, 3.72):                                  # bolts through the web
            for z in (-0.07, 0.025): k.stud((s * 0.257, y, z), (s, 0, 0), 0.011, iron)
    k.ext((0, RUN - 0.04, 0.047), (0, 0.04, 0.047), rect(0.47, 0.006), galv, 1.0)
    for y in (0.42, 1.28, 2.14, 3.0, 3.72):
        k.ext((-0.296, y, -0.106), (0.296, y, -0.106), angle(0.04, -0.04), blue, 0.3)
    for y in (0.85, 1.71, 2.57, 3.43):                                           # return idlers in their hangers
        k.rod([(-0.238, y, -0.091), (0.238, y, -0.091)], 0.022, flat(BARE, y, 0.3), 8)
        for s in (-1, 1): k.slab((s * 0.25, y, -0.118), (0.008, 0.055, 0.075), blue)
    # Drums on their shafts, plummer blocks, and the screw that tightens the tail.
    drum = [(0.0, -0.218), (DRUM - 0.003, -0.218), (DRUM, 0.0), (DRUM - 0.003, 0.218), (0.0, 0.218)]
    for y in (0.0, RUN):
        k.turn(drum, (0, y, 0), (1, 0, 0), flat(BARE, y + 1.0, 0.2), 10)
        k.rod([(-0.31, y, 0), (PULLEY_X + 0.05 if y else 0.31, y, 0)], 0.014, grease, 6)
        for s in (-1, 1):
            k.bar((s * 0.275, y - 0.055, 0), (s * 0.275, y + 0.055, 0), 0.036, 0.062, iron, 0.008, up=(0, 0, 1))
            k.turn([(0.027, 0), (0.024, 0.014), (0, 0.016)], (s * 0.293, y, 0), (s, 0, 0), grease, 6)
    for s in (-1, 1):
        k.rod([(s * 0.275, -0.235, 0), (s * 0.275, -0.05, 0)], 0.007, flat(BARE, 6.0, 0.45), 4)
        k.slab((s * 0.275, -0.235, 0), (0.05, 0.006, 0.07), blue)
        k.stud((s * 0.275, -0.24, 0), (0, -1, 0), 0.013, iron, 0.012)
    k.M = Matrix.Identity(4)

    # The hopper: four sheets on the trough boards, a wired rim, two angle legs with a tie.
    zb = lambda y: TAIL.z + y * math.tan(RISE) + (BELT_OUT + 0.10) / math.cos(RISE)
    y0, y1 = -0.13, 0.98
    for s in (1, -1):
        q = [(s * 0.285, y0, zb(y0)), (s * 0.285, y1, zb(y1)), (s * 0.50, y1 + 0.04, 1.13), (s * 0.53, -0.52, 1.00)]
        k.panel(q if s > 0 else [q[1], q[0], q[3], q[2]], galv, 6, 4, (0.9, 1, 1, 0.8))
        k.rod([q[3], q[2]], 0.011, galv, 5, wear=0.8)
        k.ext((s * 0.515, -0.50, 0.99), (s * 0.62, -0.66, 0.0), angle(0.05, 0.05, 0.006), blue, 0.33, up=(0, 1, 0))
        k.slab((s * 0.625, -0.665, 0.004), (0.13, 0.13, 0.008), blue)
        # The tail stands on a foot of flat bar.
        a = on_belt(s * 0.262, -0.17, -0.10)
        k.bar(a, (a.x, a.y - 0.03, 0.006), 0.012, 0.05, blue, 0)
        k.slab((a.x, a.y - 0.03, 0.004), (0.11, 0.15, 0.008), blue)
    k.panel([(-0.285, y0, zb(y0)), (0.285, y0, zb(y0)), (0.53, -0.52, 1.00), (-0.53, -0.52, 1.00)], galv, 4, 4, (0.9, 0.8, 1, 0.8))
    k.rod([(-0.53, -0.52, 1.00), (0.53, -0.52, 1.00)], 0.011, galv, 5, wear=0.8)
    k.bar((-0.60, -0.63, 0.22), (0.60, -0.63, 0.22), 0.03, 0.005, blue, 0, up=(0, 1, 0))
    k.bar((-0.555, -0.565, 0.60), (0.60, -0.63, 0.22), 0.028, 0.005, blue, 0, up=(0, 1, 0), seg=0.5)
    # The spout at the head, hung under the drum.
    h = HEAD
    a0, a1 = Vector((0, h.y + 0.02, h.z - 0.11)), Vector((0, h.y + 0.50, h.z - 0.40))
    k.panel([a0 + Vector((-0.24, 0, 0)), a0 + Vector((0.24, 0, 0)), a1 + Vector((0.19, 0, 0)), a1 + Vector((-0.19, 0, 0))], galv, 2, 2, (0.2, 1, 1, 1))
    for s in (1, -1):
        q = [a0 + Vector((s * 0.24, 0, 0)), a1 + Vector((s * 0.19, 0, 0)), a1 + Vector((s * 0.20, 0.02, 0.10)), a0 + Vector((s * 0.25, -0.06, 0.17))]
        k.panel(q if s > 0 else [q[1], q[0], q[3], q[2]], galv, 2, 1, (0.2, 1, 1, 0.3))
        k.bar(on_belt(s * 0.262, RUN - 0.02, -0.10), a0 + Vector((s * 0.245, 0.14, -0.085)), 0.025, 0.004, blue, 0, up=(0, 1, 0))

    # The undercarriage: an axle on two implement wheels, tube struts up to the rails.
    red = painted(RED, RED_PALE, 0.36, 8.0); rubber = flat(RUBBER, 9.0, k=0.1)
    k.rod([AXLE + Vector((-0.66, 0, 0)), AXLE + Vector((0.66, 0, 0))], 0.021, blue, 7)
    R, w = AXLE.z, 0.062
    tyre = [(0.165, -0.050), (0.225, -w), (R - 0.022, -0.052), (R, -0.030), (R, 0.030), (R - 0.022, 0.052), (0.225, w), (0.165, 0.050)]
    disc = [(0.172, 0.044), (0.180, 0.050), (0.165, 0.050), (0.150, 0.012), (0.075, 0.022), (0.048, 0.060), (0.0, 0.066)]
    back = [(0.0, -0.012), (0.150, -0.012), (0.176, -0.046)]
    for s in (1, -1):
        c = AXLE + Vector((s * 0.585, 0, 0))
        k.turn(tyre, c, (s, 0, 0), lambda p, e: tint(mix(RUBBER, RUBBER_WORN, clamp(e + 0.2 + 0.5 * n3(p * 6.0, 3.0))), 1.0), 14, [0.1, 0.3, 0.5, 0.9, 0.9, 0.5, 0.3, 0.1])
        k.turn(disc, c, (s, 0, 0), red, 14, [0.9, 1, 0.2, 0, 0, 0.3, 0.6])
        k.turn(back, c, (s, 0, 0), red, 14)
        for j in range(4):
            a = math.pi / 4 + j * math.pi / 2
            k.stud(c + Vector((s * 0.022, 0.095 * math.cos(a), 0.095 * math.sin(a))), (s, 0, 0), 0.013, flat(IRON, 1.0, 0.4), 0.014)
        up_, low_ = on_belt(s * 0.266, 3.02, -0.10), on_belt(s * 0.266, 1.42, -0.10)
        foot = AXLE + Vector((s * 0.47, 0, 0.0))
        k.rod([foot.lerp(up_, t / 4) for t in range(5)], 0.019, blue, 6)
        k.rod([foot.lerp(low_, t / 3) for t in range(4)], 0.019, blue, 6)
        for p in (up_, low_): k.slab(p + Vector((0, 0, 0.035)), (0.012, 0.07, 0.10), blue)
    a, b = AXLE + Vector((0.47, 0, 0)), AXLE + Vector((-0.47, 0, 0))
    ua, ub = on_belt(0.266, 3.02, -0.10), on_belt(-0.266, 3.02, -0.10)
    k.bar(a.lerp(ua, 0.22), b.lerp(ub, 0.86), 0.026, 0.005, blue, 0, up=(0, 1, 0), seg=0.5)
    k.bar(b.lerp(ub, 0.22), a.lerp(ua, 0.86), 0.026, 0.005, blue, 0, up=(0, 1, 0), seg=0.5)
    # The winch that sets the rise: a drum and crank on the right strut, its wire up to the rails.
    wc = b.lerp(ub, 0.42) + Vector((-0.05, 0, 0))
    k.turn([(0.0, -0.04), (0.055, -0.04), (0.055, -0.034), (0.026, -0.03), (0.026, 0.03), (0.055, 0.034), (0.055, 0.04), (0.0, 0.04)], wc, (1, 0, 0), iron, 8, smooth=False)
    k.rod([wc + Vector((-0.04, 0, 0)), wc + Vector((-0.10, 0, 0)), wc + Vector((-0.10, 0.02, -0.15)), wc + Vector((-0.19, 0.02, -0.15))], 0.008, flat(BARE, 3.0, 0.3), 4)
    k.rod([wc + Vector((0, 0.01, 0.026)), on_belt(-0.20, 3.55, -0.10)], 0.0035, flat(WIRE, 1.0), 3, caps=False)

    engine(k)
    # The vee belt from the engine to the head pulley (the pulley itself turns: its own mesh).
    pe = ENGINE_AT + Vector((0, 0, 0.10))
    path = loop2((pe.y, pe.z), 0.047, (HEAD.y, HEAD.z), PULLEY_R - 0.012, 5)
    pts = [Vector((PULLEY_X, y, z)) for y, z in path]; pts.append(pts[0])
    k.tube(pts, 0.009, 4, [tint(RUBBER, 1.25 + 0.3 * n3(p * 4.0)) for p in pts], True, False, flat=0.6, up=(1, 0, 0), spin=math.pi / 4)


def engine(k):
    """A small air-cooled petrol engine on a plate over the axle, crank across the machine."""
    green = painted(ENGINE, ENGINE_PALE, 0.22, 12.0); red = painted(RED, RED_PALE, 0.25, 14.0)
    iron = flat(IRON, 5.0, 0.3); alloy = flat(ALLOY, 6.0, k=0.1); rust = flat(RUST_DARK, 7.0, 0.5)
    blue = painted(BLUE, BLUE_PALE, 0.34, 1.0)
    e = ENGINE_AT
    k.slab(e + Vector((0.02, 0, -0.008)), (0.50, 0.34, 0.012), blue)
    for s in (-1, 1):
        k.ext(AXLE + Vector((s * 0.17, 0, 0)), e + Vector((s * 0.17 + 0.02, -0.10, -0.014)), angle(0.035, 0.035), blue, 0.5, up=(0, 1, 0))
        k.bar(e + Vector((s * 0.21 + 0.02, 0.165, -0.008)), on_belt(s * 0.266, 2.82, -0.10), 0.03, 0.005, blue, 0, up=(1, 0, 0), seg=0.6)
    # Crankcase, the finned barrel and its head, a plug.
    k.bar(e + Vector((-0.10, 0, 0.10)), e + Vector((0.12, 0, 0.10)), 0.20, 0.20, green, 0.035)
    k.bar(e + Vector((-0.07, 0, 0.012)), e + Vector((0.09, 0, 0.012)), 0.25, 0.024, green, 0)
    top = e + Vector((0.01, -0.01, 0.20))
    k.slab(top + Vector((0, 0, 0.07)), (0.085, 0.085, 0.14), flat(IRON, 4.0))
    for i in range(6): k.slab(top + Vector((0, 0, 0.012 + i * 0.022)), (0.145 - 0.004 * i, 0.145 - 0.004 * i, 0.006), alloy, wear=0.7)
    k.bar(top + Vector((0, 0, 0.142)), top + Vector((0, 0, 0.172)), 0.12, 0.12, alloy, 0.012, up=(0, 1, 0))
    k.rod([top + Vector((0.02, 0.0, 0.17)), top + Vector((0.035, 0.0, 0.215))], 0.008, flat((0.75, 0.73, 0.68, 0.4), 1.0), 5)
    k.rod([top + Vector((0.035, 0.0, 0.215)), top + Vector((0.10, -0.03, 0.20)), top + Vector((-0.07, -0.10, -0.02))], 0.004, flat(GREASE, 1.0), 3, caps=False)
    # The flywheel in its cowl on the right, with the cup for the starting rope.
    k.turn([(0.0, 0.0), (0.090, 0.0), (0.097, 0.012), (0.097, 0.062), (0.082, 0.075), (0.040, 0.078), (0.040, 0.105), (0.0, 0.105)], e + Vector((-0.10, 0, 0.10)), (-1, 0, 0), green, 12, [0, 0.8, 0.2, 0.9, 0.3, 0.8, 1, 0.3])
    # The driving pulley on the left, in line with the head pulley.
    k.rod([e + Vector((0.12, 0, 0.10)), e + Vector((PULLEY_X - e.x + 0.03, 0, 0.10))], 0.012, flat(GREASE, 2.0), 5)
    k.turn([(0.0, -0.016), (0.055, -0.016), (0.055, -0.008), (0.042, 0.0), (0.055, 0.008), (0.055, 0.016), (0.0, 0.016)], (PULLEY_X, e.y, e.z + 0.10), (1, 0, 0), flat(IRON, 8.0, 0.2), 10)
    # The tank on two straps behind the barrel, its cap; the exhaust and its rusted box.
    t = e + Vector((0.0, 0.135, 0.31))
    k.turn([(0.0, -0.135), (0.045, -0.128), (0.066, -0.10), (0.068, 0.0), (0.066, 0.10), (0.045, 0.128), (0.0, 0.135)], t, (1, 0, 0), red, 10, [0.3, 0.6, 0.2, 0, 0.2, 0.6, 0.3])
    k.turn([(0.022, 0), (0.024, 0.016), (0, 0.019)], t + Vector((0.04, 0, 0.066)), (0, 0, 1), flat(BARE, 2.0), 6)
    for x in (-0.075, 0.075):
        k.bar(t + Vector((x, 0.0, -0.066)), e + Vector((x, 0.115, 0.19)), 0.022, 0.004, iron, 0, up=(1, 0, 0))
        k.bar(e + Vector((x, 0.115, 0.19)), e + Vector((x, 0.10, 0.02)), 0.022, 0.004, iron, 0, up=(1, 0, 0))
    k.rod([top + Vector((0, -0.045, 0.10)), top + Vector((0, -0.12, 0.10)), top + Vector((0.0, -0.15, 0.06))], 0.014, rust, 5)
    k.turn([(0.0, 0.0), (0.03, 0.0), (0.036, 0.012), (0.036, 0.15), (0.03, 0.162), (0.009, 0.165), (0.009, 0.20), (0, 0.20)], top + Vector((0.0, -0.15, 0.075)), (0.1, -0.25, -1), rust, 7)


def conveyor_belt(k):
    """The belt as it lies: over the drums, sagging between the idlers on the way back. Its
    wear runs in stripes along it, so nothing betrays that this mesh stands still."""
    stations = []                                               # (s, n-direction, sag)
    top = 12; ret = 18
    for i in range(top + 1): stations.append((RUN * i / top, Vector((0, 1)), 0.0))
    for kk in range(1, 5): a = math.pi / 2 - math.pi * kk / 5; stations.append((RUN, Vector((math.cos(a), math.sin(a))), 0.0))
    for i in range(ret + 1):
        s = RUN * (1 - i / ret)
        sag = 0.0 if i in (0, ret) else (0.002 + 0.013 * abs(math.sin(math.pi * (s - 0.85) / 0.86))) * step(0, 0.3, s) * step(RUN, RUN - 0.3, s)
        stations.append((s, Vector((0, -1)), sag))
    for kk in range(1, 5): a = -math.pi / 2 - math.pi * kk / 5; stations.append((0.0, Vector((math.cos(a), math.sin(a))), 0.0))
    xs = [-BELT_HALF, -BELT_HALF + 0.035, -0.07, 0.07, BELT_HALF - 0.035, BELT_HALF]
    def tone(x, outer):
        mid = 1.0 - abs(x) / BELT_HALF
        c = mix(RUBBER, RUBBER_WORN, clamp((0.35 + 0.9 * mid + 0.5 * n3((x * 23.0, 0, 0))) * (0.75 if outer else 0.4)))
        c = mix(c, (0.30, 0.27, 0.20, 0.9), 0.22 * clamp(0.5 + n3((x * 9.0, 4.0, 0))) * outer)          # lanolin and dust
        return tint(c, 0.6) if abs(x) >= BELT_HALF - 1e-6 else c
    n = len(stations); rows_o, rows_i = [], []
    for s, d, sag in stations:
        base = TAIL + ALONG * s; dirv = ALONG * d.x + NORMAL * d.y
        rows_o.append([base + dirv * (BELT_OUT + sag) + Vector((x, 0, 0)) for x in xs])
        rows_i.append([base + dirv * (DRUM + sag) + Vector((x, 0, 0)) for x in xs])
    m = len(xs)
    for rows, outer in ((rows_o, True), (rows_i, False)):
        if not outer: rows = [[r[0], r[-1]] for r in rows]
        m = len(rows[0])
        vs = [p for r in rows for p in r]; cs = [tone(x, outer) for _ in rows for x in (xs if outer else (xs[0], xs[-1]))]
        fs = []
        for j in range(n):
            j2 = (j + 1) % n
            for i in range(m - 1):
                f = (j * m + i, j * m + i + 1, j2 * m + i + 1, j2 * m + i)
                fs.append(f if outer else f[::-1])
        k.add(vs, fs, cs, True)
    for i, sign in ((0, 1), (len(xs) - 1, -1)):                          # the cut edges
        vs = [r[i] for r in rows_o] + [r[i] for r in rows_i]
        fs = [(j, (j + 1) % n, n + (j + 1) % n, n + j) for j in range(n)]
        k.add(vs, fs if sign > 0 else [f[::-1] for f in fs], tint(RUBBER, 0.7), False)


def conveyor_cleat(k):
    """One rubber flight. Origin on the belt's face at its middle, x across, y the way it goes,
    z off the belt."""
    col = lambda p, e: mix(RUBBER, RUBBER_WORN, clamp(0.25 + 0.55 * e + 2.0 * p.z / 0.034 * 0.3 + 0.3 * n3(p * 20.0)))
    prof = [(0.016, 0.0), (0.007, 0.034), (-0.005, 0.034), (-0.012, 0.0)]
    k.ext((-0.19, 0, 0), (0.19, 0, 0), (prof, [0, 1, 0, 0]), col, 0.2, end=0.75)


def conveyor_pulley(k):
    """The flat-spoked vee pulley on the head shaft. Origin on its axis, which is x."""
    iron = flat(IRON, 11.0, 0.32); R = PULLEY_R
    rim = [(R - 0.034, -0.02), (R, -0.02), (R, -0.011), (R - 0.016, 0.0), (R, 0.011), (R, 0.02), (R - 0.034, 0.02), (R - 0.034, -0.02)]
    k.turn(rim, (0, 0, 0), (1, 0, 0), lambda p, e: mix(iron(p, 0), BARE, e), 16, [0.2, 0.6, 0.9, 1.0, 0.9, 0.6, 0.2, 0.2], smooth=False)
    k.turn([(0.0, -0.036), (0.034, -0.036), (0.040, -0.02), (0.040, 0.02), (0.034, 0.036), (0.0, 0.036)], (0, 0, 0), (1, 0, 0), iron, 8)
    for j in range(4):
        a = j * math.pi / 2 + 0.3; d = Vector((0, math.cos(a), math.sin(a)))
        k.bar(d * 0.036, d * (R - 0.03), 0.038, 0.010, iron, 0, up=(1, 0, 0), caps=False)
    k.stud((0.036, 0, 0), (1, 0, 0), 0.016, flat(GREASE, 1.0), 0.012)


# ---- the crane --------------------------------------------------------------------------------------
# Origin on the ground on the slewing axis; at rest the jib points along +Y.
MAST_FOOT, MAST_TOP, MAST_R = 0.50, 4.50, 0.075
JIB_PIN = Vector((0.0, 0.17, 2.90))        # in the mast's axes
JIB_RISE = math.radians(22.0)
JIB_LEN = 3.25
JIB_ALONG = Vector((0, math.cos(JIB_RISE), math.sin(JIB_RISE)))
JIB_UP = Vector((0, -math.sin(JIB_RISE), math.cos(JIB_RISE)))
JIB_TIP = JIB_PIN + JIB_ALONG * JIB_LEN    # the tip sheave's axis
HEAD_SHEAVE, HEAD_R, TIP_R = Vector((0.0, 0.01, 4.67)), 0.10, 0.09
ROPE_R = 0.0065
HOOK_REST = JIB_TIP + Vector((0, TIP_R + ROPE_R, 0))      # where the fall leaves the tip sheave
DRUM_AT = Vector((0.0, -0.215, 1.10))


def rope_over():
    """The hoist rope's way over the two sheaves, as (y, z) points: the tangent between them."""
    c0, c1 = Vector((HEAD_SHEAVE.y, HEAD_SHEAVE.z)), Vector((JIB_TIP.y, JIB_TIP.z))
    d = c1 - c0; D = d.length; d /= D; c = (HEAD_R - TIP_R) / D
    up = d * c + Vector((-d.y, d.x)) * math.sqrt(1 - c * c)
    return c0 + up * (HEAD_R + ROPE_R), c1 + up * (TIP_R + ROPE_R), math.atan2(up.y, up.x)


def crane_base(k):
    """Two oak baulks halved together, a cast pedestal bolted where they cross, angle stays,
    and a block of concrete on three of the arms to keep it all on the ground."""
    k.plank((-1.30, 0, 0.075), (1.30, 0, 0.075), 0.24, 0.15, OAK, ns=2, nl=5, bevel=0.012, seed=3.0, wear=0.9)
    for s in (-1, 1): k.plank((0, s * 0.12, 0.075), (0, s * 1.30, 0.075), 0.24, 0.15, OAK_DARK if s > 0 else OAK, ns=2, nl=3, bevel=0.012, seed=5.0 + s, wear=0.9)
    cast = painted(OCHRE, OCHRE_PALE, 0.42, 21.0); iron = flat(IRON, 22.0, 0.45)
    ped = [(0.30, 0.15), (0.30, 0.172), (0.15, 0.20), (0.120, 0.40), (0.135, 0.425), (0.135, MAST_FOOT), (0.079, MAST_FOOT)]
    k.turn(ped, (0, 0, 0), (0, 0, 1), cast, 14, [0.9, 0.9, 0.1, 0, 0.8, 0.9, 0.3])
    for j in range(6):
        a = math.pi / 6 + j * math.pi / 3
        k.stud((0.25 * math.cos(a), 0.25 * math.sin(a), 0.178), (0, 0, 1), 0.020, iron, 0.02)
    for j in range(4):
        a = math.pi / 4 + j * math.pi / 2; d = Vector((math.cos(a), math.sin(a), 0)); t = Vector((-d.y, d.x, 0)) * 0.006
        vs = [d * 0.135 + Vector((0, 0, 0.19)), d * 0.285 + Vector((0, 0, 0.174)), d * 0.112 + Vector((0, 0, 0.39))]
        for sgn in (1, -1): k.add([v + t * sgn for v in vs], [(0, 2, 1) if sgn > 0 else (0, 1, 2)], [cast(v, 0.6) for v in vs], False)
    for j in range(4):
        a = j * math.pi / 2; d = Vector((math.cos(a), math.sin(a), 0))
        k.ext(d * 0.62 + Vector((0, 0, 0.155)), d * 0.13 + Vector((0, 0, 0.455)), angle(0.045, 0.045), cast, 0.3, up=(0, 0, 1))
        k.slab(d * 0.63 + Vector((0, 0, 0.154)), (0.13, 0.11, 0.008), cast, Matrix.Rotation(a, 3, "Z"))
        k.rod([d * 1.235 + Vector((0, 0, 0.0)), d * 1.235 + Vector((0.01, 0.005, 0.20))], 0.013, iron, 4)      # the pin driven through
        k.turn([(0.024, 0), (0.021, 0.014), (0, 0.016)], d * 1.235 + Vector((0.01, 0.005, 0.20)), (0, 0, 1), iron, 5)
    grey = lambda p, e: tint(mix(CONCRETE, (0.36, 0.37, 0.31, 0.96), clamp(0.3 + 0.9 * n3(p * 4.0, 2.0))), 1.0 + 0.12 * n3(p * 15.0) - 0.12 * e)
    for (x, y, yaw, sz) in ((-0.93, 0.01, 0.06, (0.44, 0.27, 0.21)), (0.02, -0.94, 1.52, (0.42, 0.26, 0.20)), (0.92, -0.01, -0.05, (0.40, 0.28, 0.22))):
        d = Vector((math.cos(yaw), math.sin(yaw), 0))
        k.bar(Vector((x, y, 0.15 + sz[2] / 2)) - d * sz[0] / 2, Vector((x, y, 0.15 + sz[2] / 2)) + d * sz[0] / 2, sz[1], sz[2], grey, 0.02, seg=0.22)


def crane_mast(k):
    base = painted(OCHRE, OCHRE_PALE, 0.30, 25.0); iron = flat(IRON, 26.0, 0.3); grease = flat(GREASE, 27.0)
    def paint(p, e=0.0):
        """Rust where the two lengths are welded and at the foot, black grease under the winch."""
        c = base(p, e + 0.5 * math.exp(-((p[2] - 2.52) / 0.14) ** 2) + 0.5 * step(1.0, 0.55, p[2]))
        g = step(1.0, 0.7, p[2]) * step(0.0, -0.03, p[1]) * clamp(0.6 + n3(Vector(p) * 7.0))
        return mix(c, GREASE, 0.6 * g)
    # The pillar: a steel tube in a skirted foot, a welded band where its two lengths join.
    R = MAST_R
    zs = [MAST_FOOT + (MAST_TOP - MAST_FOOT) * i / 12 for i in range(13)]
    k.tube([Vector((0, 0, z)) for z in zs], R, 10, lambda i, j: paint(Vector((R * math.cos(j * 0.628), R * math.sin(j * 0.628), zs[i])), 0.5 * (i == 0)), True, False)
    k.turn([(R + 0.004, MAST_FOOT), (R + 0.044, MAST_FOOT + 0.004), (R + 0.044, MAST_FOOT + 0.03), (R + 0.014, MAST_FOOT + 0.10), (R, MAST_FOOT + 0.11)], (0, 0, 0), (0, 0, 1), lambda p, e: mix(paint(p, e), GREASE, 0.55 * step(0.62, 0.50, p.z)), 12, [1, 1, 0.5, 0.2, 0])
    for z in (2.52, MAST_TOP - 0.012):
        k.turn([(R, z - 0.03), (R + 0.007, z - 0.026), (R + 0.007, z + 0.026), (R, z + 0.03)] if z < 4 else [(R, z - 0.02), (R + 0.006, z - 0.015), (R + 0.006, z + 0.012), (0.0, z + 0.012)], (0, 0, 0), (0, 0, 1), paint, 10, [0.9, 0.4, 0.9, 0.9])
    for i in range(7):                                                                  # pegs to climb by, to grease the head
        z = 1.75 + i * 0.37; s = 1 if i % 2 else -1
        k.rod([(s * (R - 0.01), 0, z), (s * (R + 0.15), 0, z + 0.004), (s * (R + 0.155), 0, z + 0.03)], 0.009, flat(BARE, i, 0.5), 4)
    k.slab((0, R + 0.02, 2.02), (0.012, 0.07, 0.16), paint, wear=0.8)                   # the lug under the knee brace
    # Cheeks for the jib's pin, and the head: two plates carrying the sheave and the stay bolt.
    k.slab((0, 0.0, JIB_PIN.z - 0.005), (0.20, 0.16, 0.17), paint, wear=0.8)
    for s in (-1, 1):
        k.slab((s * 0.103, 0.105, JIB_PIN.z - 0.005), (0.010, 0.29, 0.18), paint, wear=0.8)
        k.stud((s * 0.108, JIB_PIN.y, JIB_PIN.z), (s, 0, 0), 0.022, iron, 0.018)
        k.slab((s * 0.030, 0.01, MAST_TOP + 0.10), (0.008, 0.19, 0.42), paint, wear=0.8)
        k.stud((s * 0.034, HEAD_SHEAVE.y, HEAD_SHEAVE.z), (s, 0, 0), 0.02, iron, 0.014)
    k.turn([(0.0, -0.016), (HEAD_R + 0.012, -0.016), (HEAD_R + 0.012, -0.009), (HEAD_R, 0.0), (HEAD_R + 0.012, 0.009), (HEAD_R + 0.012, 0.016), (0.0, 0.016)], HEAD_SHEAVE, (1, 0, 0), iron, 12, smooth=False)
    k.rod([(-0.075, -0.012, MAST_TOP - 0.06), (0.075, -0.012, MAST_TOP - 0.06)], 0.013, iron, 5)                 # the stays' bolt
    # The crab winch on the back: two cheeks clamped to the pillar, a drum, spur wheel and pinion,
    # a crank with a wooden grip, a pawl on the wheel.
    D = DRUM_AT
    for s in (-1, 1):
        prof = [(-0.36, -0.15), (-0.03, -0.17), (0.05, -0.05), (0.05, 0.10), (-0.20, 0.19), (-0.36, 0.15)]
        k.ext((s * 0.135 - 0.004, 0, 0), (s * 0.135 + 0.004, 0, 0), ([(-(D.z + v), D.y + 0.215 + u) for u, v in prof], [1] * 6), lambda p, e: paint(p, e * 0.7), 0.3, up=(0, 1, 0), end=1.0)
    for z in (D.z - 0.10, D.z + 0.06):                                                   # the clamps
        k.turn([(MAST_R + 0.002, -0.02), (MAST_R + 0.011, -0.02), (MAST_R + 0.011, 0.02), (MAST_R + 0.002, 0.02)], (0, 0, z), (0, 0, 1), iron, 10, smooth=False)
        k.rod([(-0.135, 0.098, z), (0.135, 0.098, z)], 0.008, iron, 4)
    wire = flat(WIRE, 3.0, 0.1)
    k.turn([(0.0, -0.118), (0.105, -0.118), (0.105, -0.108), (0.062, -0.104), (0.066, 0.0), (0.062, 0.104), (0.105, 0.108), (0.105, 0.118), (0.0, 0.118)], D, (1, 0, 0),
           lambda p, e: wire(p, 0) if e > 0.5 else iron(p, e), 12, [0.2, 0.2, 0.2, 1, 1, 1, 0.2, 0.2, 0.2])
    k.rod([D + Vector((-0.16, 0, 0)), D + Vector((0.19, 0, 0))], 0.016, grease, 6)
    teeth = lambda v, kk, j: Vector((v.x * (0.93 if j % 2 else 1.0), v.y * (0.93 if j % 2 else 1.0), v.z))
    k.turn([(0.114, -0.011), (0.150, -0.011), (0.150, 0.011), (0.114, 0.011), (0.114, -0.011)], D + Vector((0.165, 0, 0)), (1, 0, 0), lambda p, e: mix(iron(p, 0), GREASE, 0.5 * e), 28, [0.2, 1, 0.2, 0.2, 0.2], False, teeth)
    k.turn([(0.0, -0.02), (0.034, -0.02), (0.034, 0.02), (0.0, 0.02)], D + Vector((0.165, 0, 0)), (1, 0, 0), iron, 8, smooth=False)
    for j in range(5):
        a = j * 2 * math.pi / 5; d = Vector((0, math.cos(a), math.sin(a)))
        k.bar(D + Vector((0.165, 0, 0)) + d * 0.03, D + Vector((0.165, 0, 0)) + d * 0.118, 0.026, 0.010, iron, 0, up=(1, 0, 0), caps=False)
    P = D + Vector((0, -0.105, 0.150))                                                  # the pinion shaft
    k.rod([P + Vector((-0.16, 0, 0)), P + Vector((0.285, 0, 0))], 0.012, grease, 6)
    k.turn([(0.0, -0.013), (0.036, -0.013), (0.036, 0.013), (0.0, 0.013)], P + Vector((0.165, 0, 0)), (1, 0, 0), grease, 10, None, False, teeth)
    arm = Vector((0, -0.19, -0.19))
    k.bar(P + Vector((0.275, 0, 0)) - arm * 0.08, P + Vector((0.275, 0, 0)) + arm, 0.010, 0.032, iron, 0.003, up=(1, 0, 0))
    k.rod([P + Vector((0.275, 0, 0)) + arm, P + Vector((0.42, 0, 0)) + arm], 0.019, lambda p, e: tint(OAK, 0.8 + 0.3 * n3(p * 9.0)), 6)
    k.bar(D + Vector((0.165, 0.035, 0.185)), D + Vector((0.165, 0.125, 0.155)), 0.012, 0.022, iron, 0, up=(1, 0, 0))    # the pawl
    # The rope from the drum up the back of the pillar and over the head sheave.
    a, b, ang = rope_over()
    pts = [D + Vector((0.03, -0.068, 0.0)), Vector((0.0, HEAD_SHEAVE.y - HEAD_R - ROPE_R, HEAD_SHEAVE.z))]
    n = 5; a0 = math.pi
    for i in range(1, n + 1):
        t = a0 + (ang - a0) * i / n
        pts.append(Vector((0, HEAD_SHEAVE.y + (HEAD_R + ROPE_R) * math.cos(t), HEAD_SHEAVE.z + (HEAD_R + ROPE_R) * math.sin(t))))
    k.rod(pts, ROPE_R, wire, 4, caps=False)


def crane_jib(k):
    """A lattice jib: two flat trusses of angle iron side by side, deep at the foot and fine at
    the tip, laced with flat bar. Origin on the foot pin; built in the mast's axes and moved
    down to it."""
    paint = painted(OCHRE, OCHRE_PALE, 0.34, 31.0); iron = flat(IRON, 32.0, 0.3); wire = flat(WIRE, 3.0, 0.1)
    rot = frame((0, 0, 0), (1, 0, 0), JIB_ALONG, JIB_UP)
    k.M = rot                                                                           # x across, y along the jib, z off its top
    half = lambda s: lerp(0.070, 0.036, s / JIB_LEN)
    deep = lambda s: lerp(0.36, 0.13, clamp(s / JIB_LEN))
    for sx in (-1, 1):
        for sn in (1, -1):
            k.ext((sx * half(-0.05), -0.05, sn * deep(-0.05) / 2), (sx * half(JIB_LEN + 0.10), JIB_LEN + 0.10, sn * deep(JIB_LEN) / 2), angle(sx * 0.042, -sn * 0.042), paint, 0.36)
        node = lambda i: Vector((sx * (half(0.30 + i * 0.285) + 0.0035), 0.30 + i * 0.285, (1 if i % 2 else -1) * (deep(0.30 + i * 0.285) / 2 - 0.02)))
        for i in range(10):
            k.bar(node(i), node(i + 1), 0.030, 0.005, paint, 0, seg=0.5, up=(1, 0, 0))
            k.stud(node(i) + Vector((sx * 0.003, 0, 0)), (sx, 0, 0), 0.009, iron)
        k.slab((sx * (half(0.1) + 0.004), 0.085, 0), (0.007, 0.33, deep(0.1) + 0.01), paint, wear=0.7)             # the foot's gusset
        k.slab((sx * (half(JIB_LEN) + 0.004), JIB_LEN - 0.01, 0), (0.007, 0.25, deep(JIB_LEN) + 0.035), paint, wear=0.8)   # and the tip's
        k.stud((sx * (half(JIB_LEN) + 0.008), JIB_LEN, 0), (sx, 0, 0), 0.02, iron, 0.014)
        k.stud((sx * (half(0) + 0.008), 0, 0), (sx, 0, 0), 0.024, iron, 0.016)
    for i, s in enumerate((0.42, 0.99, 1.56, 2.13, 2.70)):                                # battens across, top and bottom
        for sn in (1, -1): k.slab((0, s + 0.14 * (sn < 0), sn * (deep(s) / 2 + 0.003)), (2 * half(s) + 0.012, 0.05, 0.005), paint, wear=0.7)
    k.rod([(-0.11, 0, 0), (0.11, 0, 0)], 0.015, flat(GREASE, 1.0), 6)                     # the foot pin
    k.turn([(0.0, -0.014), (TIP_R + 0.012, -0.014), (TIP_R + 0.012, -0.008), (TIP_R, 0.0), (TIP_R + 0.012, 0.008), (TIP_R + 0.012, 0.014), (0.0, 0.014)], (0, JIB_LEN, 0), (1, 0, 0), iron, 12, smooth=False)
    k.M = Matrix.Translation(-JIB_PIN)                                                   # the rest in the mast's axes
    # The knee brace: a pair of flats from the lug on the pillar up to the lower chords.
    for sx in (-1, 1):
        k.bar((sx * 0.011, MAST_R + 0.035, 2.02), JIB_PIN + JIB_ALONG * 1.30 - JIB_UP * (deep(1.30) / 2 - 0.012) + Vector((sx * (half(1.30) - 0.046), 0, 0)), 0.006, 0.05, paint, 0, seg=0.35, up=(1, 0, 0))
    k.rod([(-0.03, MAST_R + 0.035, 2.02), (0.03, MAST_R + 0.035, 2.02)], 0.011, iron, 5)
    # Two stay rods from the bolt at the mast head to lugs on the upper chords, a turnbuckle in each.
    s = 2.72
    for sx in (-1, 1):
        lug = JIB_PIN + JIB_ALONG * s + JIB_UP * (deep(s) / 2 - 0.02) + Vector((sx * (half(s) + 0.012), 0, 0))
        k.slab(lug + JIB_UP * 0.03, (0.010, 0.06, 0.10), paint, rot.to_3x3())
        top = Vector((sx * 0.062, -0.012, MAST_TOP - 0.06)); end = lug + JIB_UP * 0.06
        k.rod([top, top.lerp(end, 0.5), end], 0.0095, flat(IRON, 33.0 + sx, 0.42), 5)
        k.rod([top.lerp(end, 0.40), top.lerp(end, 0.46)], 0.017, flat(BARE, 3.0, 0.3), 5)
    # The rope from the head sheave to the tip sheave and round it to where it falls.
    a, b, ang = rope_over()
    pts = [Vector((0, a.x, a.y)), Vector((0, b.x, b.y))]
    for i in range(1, 5):
        t = ang - ang * i / 4
        pts.append(Vector((0, JIB_TIP.y + (TIP_R + ROPE_R) * math.cos(t), JIB_TIP.z + (TIP_R + ROPE_R) * math.sin(t))))
    k.rod(pts, ROPE_R, wire, 4, caps=False)
    k.M = Matrix.Identity(4)


def crane_hook(k):
    """Origin at the top of the eye, where the rope ends; everything hangs below it."""
    iron = flat(IRON, 41.0, 0.42); wire = flat(WIRE, 3.0, 0.1)
    eye = [Vector((0, 0.022 * math.sin(a), -0.03 + 0.03 * math.cos(a))) for a in [2 * math.pi * i / 8 for i in range(9)]]
    k.rod(eye, 0.008, wire, 4, caps=False, up=(1, 0, 0))
    ball = [(0.0, -0.205)] + [(0.068 * math.sin(a), -0.135 - 0.070 * math.cos(a)) for a in [math.pi * i / 7 for i in range(1, 7)]] + [(0.022, -0.062), (0.014, -0.05), (0.0, -0.05)]
    k.turn(ball, (0, 0, 0), (0, 0, 1), lambda p, e: mix(iron(p, 0), RED, 0.5 * clamp(0.5 + 2 * n3(p * 9.0))) if p.z > -0.19 else iron(p, 0), 10)
    k.turn([(0.0, -0.245), (0.021, -0.245), (0.021, -0.205), (0.0, -0.205)], (0, 0, 0), (0, 0, 1), flat(GREASE, 2.0), 6, smooth=False)   # the swivel
    yz = [(0, -0.245), (0, -0.285), (-0.022, -0.318), (-0.046, -0.355), (-0.036, -0.398), (0.008, -0.418), (0.050, -0.398), (0.064, -0.356), (0.056, -0.322)]
    pts = spline([Vector((0, y, z)) for y, z in yz], 2)
    rad = [lerp(0.013, 0.019, step(0, 0.55, i / (len(pts) - 1))) * (1 - 0.72 * step(0.72, 1.0, i / (len(pts) - 1))) for i in range(len(pts))]
    k.tube(pts, rad, 6, [mix(iron(p, 0), BARE, 0.7 * step(-0.39, -0.415, p.z)) for p in pts], True, True, up=(1, 0, 0))


HOOK_SADDLE = Vector((0, 0.008, -0.397))
SLING_DROP, SLING_HALF = 0.69, 0.30       # the bale's top below the pivot; the twine bands either side


def crane_sling(k):
    """Two rope legs from the hook to a bale hook under each twine band. Shown only with a
    bale on: same origin as the hook; the bale's top is SLING_DROP below it."""
    rope = flat(ROPE, 43.0, k=0.2); iron = flat(IRON, 44.0, 0.3)
    for s in (-1, 1):
        end = Vector((0, s * SLING_HALF, -SLING_DROP + 0.075))
        top = HOOK_SADDLE + Vector((s * 0.006, 0, 0.0))
        k.rod([top + Vector((0, -s * 0.02, 0.012)), top, top.lerp(end, 0.5) + Vector((0, 0, -0.006)), end], 0.009, rope, 4, twist=0.6)
        k.blob(end, (0.018, 0.02, 0.02), rope(end, 0), sides=5, rings=3)
        yz = [(0, 0.0), (0, -0.05), (0.012, -0.085), (0.0, -0.11), (-0.028, -0.10), (-0.04, -0.07)]
        k.rod([end + Vector((0, s * y, z)) for y, z in yz], 0.0065, iron, 4, up=(1, 0, 0))


def crane_rope(k):
    """A metre of the hoist rope hanging from the origin: scale it along its length."""
    wire = flat(WIRE, 3.0, 0.1)
    k.rod([(0, 0, -i / 4) for i in range(5)], ROPE_R, wire, 5, caps=False, twist=0.9)


# ---- the bale -----------------------------------------------------------------------------------
BALE = (0.355, 0.66, 0.365)               # half sizes: across, along, and up; as the lorry's bales
BANDS = (-0.30, 0.30)


def wool_bale(k, seed=3.0):
    """A wool bale as it leaves the press: a hessian pack rammed nearly square, swelling
    between two bands of blue twine, its cap sewn on with a row of big stitches, WUL on one
    end. Origin under its middle; it lies along Y."""
    half = BALE; lift = Vector((0, 0, half[2] * 0.97)); vs, idx, fs = [], {}, []; e = 6.5
    def pt(c):
        key = tuple(round(x, 5) for x in c)
        if key in idx: return idx[key]
        s = sum(abs(x) ** e for x in c) ** (1 / e); d = Vector(c) / s
        p = Vector([d[i] * half[i] for i in range(3)]); u = d.normalized()
        lump = noise.noise(p * 3.2 + Vector((seed, 0, 0))) * 0.05 + noise.noise(p * 8.0 + Vector((0, seed, 0))) * 0.016
        for y0 in BANDS: lump -= 0.036 * math.exp(-((p.y - y0) / 0.04) ** 2)                 # the twine bites
        swell = 0.045 * (1 - min(1, abs(p.y / half[1]) ** 3))
        p += u * (lump + swell)
        if p.z < -half[2] * 0.97: p.z = -half[2] * 0.97                                     # it sits flat
        idx[key] = len(vs); vs.append(p + lift); return idx[key]
    g = [-1, -0.8, -0.45, 0.0, 0.45, 0.8, 1]; t = 0.30 / half[1]
    G = (g, [-1, -0.84, -t - 0.11, -t, -t + 0.11, 0, t - 0.11, t, t + 0.11, 0.84, 1], g)
    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3
        for s in (-1, 1):
            for i in range(len(G[b]) - 1):
                for j in range(len(G[c]) - 1):
                    q = []
                    for di, dj in ((0, 0), (1, 0), (1, 1), (0, 1)):
                        v = [0, 0, 0]; v[a] = s; v[b] = G[b][i + di]; v[c] = G[c][j + dj]; q.append(pt(v))
                    fs.append(tuple(q) if s > 0 else tuple(q[::-1]))
    def cloth(v):
        p = v - lift
        c = tint(HESSIAN, 1.0 + 0.2 * noise.noise(p * 4.0 + Vector((seed, 5, 1))) + 0.1 * noise.noise(p * 14.0))
        for y0 in BANDS: c = tint(c, 1.0 - 0.3 * math.exp(-((p.y - y0) / 0.03) ** 2))       # shadow in the crease
        c = mix(c, (0.30, 0.26, 0.19, 0.98), 0.55 * step(-half[2] * 0.55, -half[2], p.z))  # the damp underside
        return mix(c, (0.56, 0.50, 0.38, 0.97), 0.3 * step(half[2] * 0.6, half[2], p.z))   # the sun on its top
    k.add(vs, fs, [cloth(v) for v in vs], True)
    tree = BVHTree.FromPolygons(vs, fs)
    def on(p, d, off):
        h = tree.ray_cast(p - d * 2.0, d)
        return (h[0] + h[1] * off) if h[0] else None
    for n, y0 in enumerate(BANDS):                                                         # the twine, twice round, and its knot
        for dy in (-0.008, 0.009):
            pts = []
            for i in range(17):
                a = 2 * math.pi * i / 16 + 0.2; d = Vector((math.cos(a), 0, math.sin(a)))
                p = on(Vector((0, y0 + dy, 0)) + lift, -d, 0.003)
                if p: pts.append(p)
            k.tube(pts, 0.0065, 3, [tint(TWINE, 0.8 + 0.3 * math.sin(i * 1.3 + n)) for i in range(len(pts))], True, False, spin=math.pi / 2)
        p = on(Vector((0.08 - 0.2 * n, y0, 0)) + lift, Vector((0, 0, -1)), 0.006)
        k.blob(p, (0.017, 0.02, 0.012), TWINE, sides=5, rings=3)
        for d in (Vector((0.06, 0.035, 0.004)), Vector((-0.045, -0.05, 0.002))):
            k.tube([p, p + d * 0.6 + Vector((0, 0, 0.012)), p + d], 0.005, 3, tint(TWINE, 1.15), True, False)
    for s in (-1, 1):                                                                      # the cap's seam at each end
        pts = []
        for i in range(8):
            q = Vector((half[0] * lerp(-0.82, 0.82, i / 7), 0, 0.03 + 0.014 * math.sin(i * 2.9 + seed))) + lift
            p = on(q, Vector((0, -s, 0)), 0.003)
            if p: pts.append(p)
        k.tube(pts, [0.006 + 0.0045 * (i % 2) for i in range(len(pts))], 3, tint(HESSIAN, 0.66), True, True)
    right, up, out = Vector((-1, 0, 0)), Vector((0, 0, 1)), Vector((0, 1, 0))
    lorry.write_on(k, "WUL", Vector((0.16, 0, 0.09)) + lift, 0.135, (0.12, 0.105, 0.095, 0.95), right, up, lambda p: on(p, -out, 0.006) or p + out * half[1], thick=0.17)


# ---- the loading stage ----------------------------------------------------------------------------
STAGE_TOP = 1.02                          # a thumb under the lorry's floor (1.03)
STAGE_W, STAGE_D, RAMP_W, RAMP_RUN = 1.9, 1.35, 1.15, 2.55


def loading_ramp(k):
    """A stage knocked up from what was lying about: posts, bearers, a deck of odd boards at the
    height of the lorry's bed and a cleated ramp up to it. Origin on the ground under the middle
    of the edge that meets the lorry (which stands along X); the deck runs back along +Y, and the
    ramp comes up to its -X end from the side, so the whole thing lies along the lorry."""
    rng = k.rng; top = STAGE_TOP - 0.036
    iron = flat(IRON, 51.0, 0.6)
    post = lambda x, y, h, lean=(0, 0): k.plank((x, y, 0.0), (x + lean[0], y + lean[1], h), 0.11, 0.11, OAK_DARK, ns=1, nl=2, bevel=0.01, wear=0.8)
    ys = (0.09, STAGE_D - 0.09)
    for x in (-STAGE_W / 2 + 0.10, 0.0, STAGE_W / 2 - 0.10):
        for y in ys: post(x + rng.uniform(-0.02, 0.02), y, top - 0.15, (rng.uniform(-0.015, 0.015), rng.uniform(-0.01, 0.01)))
    for y in ys:                                                                        # bearers, bolted to the posts
        s = -1 if y < 0.5 else 1
        k.plank((-STAGE_W / 2 - 0.05, y + s * 0.085, top - 0.085), (STAGE_W / 2 + 0.07, y + s * 0.085, top - 0.085 + rng.uniform(-0.006, 0.006)), 0.06, 0.17, OAK, ns=1, nl=3, moss=0.0, wear=0.9)
        for x in (-STAGE_W / 2 + 0.10, 0.0, STAGE_W / 2 - 0.10): k.stud((x, y + s * 0.117, top - 0.085), (0, s, 0), 0.016, iron, 0.012)
    n = 9; w = STAGE_W / n                                                              # the deck: boards of three sorts
    for i in range(n):
        x = -STAGE_W / 2 + w * (i + 0.5); over = rng.uniform(0.0, 0.10) if i != 4 else 0.16
        col = tint(mix(OAK, (0.47, 0.455, 0.42, 0.9), rng.uniform(0.0, 0.6)), rng.uniform(0.8, 1.12))
        k.plank((x, -0.02 + rng.uniform(-0.01, 0.01), top + 0.018), (x + rng.uniform(-0.006, 0.006), STAGE_D + over, top + 0.018 + rng.uniform(-0.004, 0.004)), w - rng.uniform(0.006, 0.02), 0.036, col, ns=1, nl=2, moss=0.0, bevel=0.005, wear=1.0, roll=rng.uniform(-0.02, 0.02))
        for y in ys: k.stud((x + rng.uniform(-0.03, 0.03), y + rng.uniform(-0.01, 0.01), STAGE_TOP), (0, 0, 1), 0.007, iron, 0.003)
    # Braces nailed across the posts, front and side.
    for y, s in ((ys[0] - 0.062, -1), (ys[1] + 0.062, 1)):
        k.batten((-STAGE_W / 2 + 0.06, y, 0.16), (-0.04, y, top - 0.22), 0.022, 0.095, OAK, extend=0.12)
        k.batten((STAGE_W / 2 - 0.06, y, 0.20), (0.04, y, top - 0.24), 0.022, 0.095, OAK_DARK, extend=0.12)
    for x in (-STAGE_W / 2 + 0.04, STAGE_W / 2 - 0.04):
        k.batten((x, ys[0], 0.22), (x, ys[1], top - 0.24), 0.095, 0.022, OAK, extend=0.14)
    # A rubbing board along the edge that meets the lorry.
    k.plank((-STAGE_W / 2 + 0.05, -0.045, STAGE_TOP - 0.07), (STAGE_W / 2 - 0.05, -0.045, STAGE_TOP - 0.07), 0.035, 0.12, OAK_DARK, ns=1, nl=3, moss=0.0, wear=0.6)
    # The ramp: two stringers on a trestle half way, five planks, cleats to climb by.
    k.M = Matrix.Translation((-STAGE_W / 2, STAGE_D - RAMP_W - 0.02, 0)) @ Matrix.Rotation(math.pi / 2, 4, "Z")     # x across the ramp, y down it
    x0 = 0.0; y0, y1 = 0.02, RAMP_RUN
    z_at = lambda y: lerp(top + 0.018, 0.045, (y - y0) / (y1 - y0))
    slope = Vector((0, y1 - y0, z_at(y1) - z_at(y0))).normalized(); nrm = Vector((0, -slope.z, slope.y))
    for x in (x0 + 0.10, x0 + RAMP_W - 0.10):
        k.plank(Vector((x, y0 - 0.10, z_at(y0 - 0.10))) - nrm * 0.115, Vector((x, y1 + 0.02, z_at(y1 + 0.02))) - nrm * 0.10, 0.065, 0.17, OAK, ns=1, nl=4, wear=0.9)
    ym = lerp(y0, y1, 0.47)
    for x in (x0 + 0.03, x0 + RAMP_W - 0.03): post(x, ym, z_at(ym) - 0.20, (0.0, 0.03))
    k.plank(Vector((x0 - 0.08, ym + 0.085, z_at(ym) - 0.275)), Vector((x0 + RAMP_W + 0.10, ym + 0.085, z_at(ym) - 0.275)), 0.06, 0.14, OAK, ns=1, nl=2, moss=0.3)
    k.batten((x0 + 0.03, ym - 0.062, 0.12), (x0 + RAMP_W - 0.03, ym - 0.062, z_at(ym) - 0.34), 0.022, 0.09, OAK, extend=0.12)
    m = 5; w = RAMP_W / m
    for i in range(m):
        x = x0 + w * (i + 0.5); mid = 1.0 - abs(i - 2) / 2.5
        col = tint(mix(OAK, (0.50, 0.47, 0.42, 0.88), 0.25 + 0.5 * mid), rng.uniform(0.85, 1.1))        # rubbed pale where the bales go up
        k.plank(Vector((x, y0 - 0.03, z_at(y0 - 0.03))), Vector((x + rng.uniform(-0.008, 0.008), y1 + rng.uniform(0.0, 0.12), z_at(y1) - 0.012)), w - rng.uniform(0.006, 0.018), 0.034, col, ns=1, nl=4, moss=0.5, bevel=0.005, bow=rng.uniform(-0.004, 0.004))
    for j in range(7):
        y = lerp(y0 + 0.22, y1 - 0.2, j / 6)
        k.batten(Vector((x0 + 0.02 + rng.uniform(0, 0.03), y, z_at(y))) + nrm * 0.03, Vector((x0 + RAMP_W - 0.02 - rng.uniform(0, 0.03), y + rng.uniform(-0.02, 0.02), z_at(y))) + nrm * 0.03, 0.045, 0.022, OAK_DARK if j % 3 else OAK, moss=0.3)
    k.M = Matrix.Identity(4)


# ---- writing ----------------------------------------------------------------------------------------
MODELS = (  # file, builder, triangle budget (shared by the parts of one machine)
    ("ConveyorFrame", conveyor_frame, "conveyor"), ("ConveyorBelt", conveyor_belt, "conveyor"), ("ConveyorCleat", conveyor_cleat, "conveyor"),
    ("ConveyorPulley", conveyor_pulley, "conveyor"),
    ("CraneBase", crane_base, "crane"), ("CraneMast", crane_mast, "crane"), ("CraneJib", crane_jib, "crane"), ("CraneHook", crane_hook, "crane"),
    ("CraneSling", crane_sling, "crane"), ("CraneRope", crane_rope, "crane"),
    ("WoolBale", wool_bale, "bale"), ("LoadingRamp", loading_ramp, "ramp"))
BUDGET = {"conveyor": 6000, "crane": 6000, "bale": 1500, "ramp": 2000}


def build(out):
    used = {}
    for i, (name, fn, group) in enumerate(MODELS):
        k = Shop(seed=20 + i); fn(k)
        used[group] = used.get(group, 0) + k.write(os.path.join(out, name + ".bytes"), "journey")
    for group, n in used.items():
        print(f"[journey] {group}: {n} of {BUDGET[group]} triangles")
        assert n + (CLEATS - 1) * 20 * (group == "conveyor") <= BUDGET[group], group        # the flights are drawn CLEATS times


if __name__ == "__main__":
    build(sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp")

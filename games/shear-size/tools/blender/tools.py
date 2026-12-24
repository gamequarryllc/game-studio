"""The eight cutting tools seen in first person: nail scissors, kitchen scissors, hand
shears, clippers, hedge trimmer, push mower, ride-on shearer, sheep combine.

Run headless:  python3 tools.py [out-dir]     (default: Assets/Resources/Models)
Each tool is written as two parts, <Tool>A.bytes and <Tool>B.bytes, in metres, Blender
axes (X right, Y forward = Unity z, Z up = Unity y). ToolView.cs places them:
  hand tools   pivot (screw, or the shears' bow) at the origin, blades along +Y, flats
               facing up. A and B rotate about the pivot to open and close. The clippers'
               and trimmer's B is the cutter that shakes across the comb / along the bar.
  vehicles     modelled around the driver's eye (ToolView.Seat is where the origin sits
               relative to the camera). B is the part that moves, at ToolView.BPart: the
               mower's flywheel, the ride-on's steering wheel, the combine's reel.
Vertex colour is a material mask read by Tool.shader: R steel, G black rubber/plastic,
B brass, G+B together red paint; A marks a polished ground edge on steel. On the vehicles' painted
and plastic boxes A is wear: 1 on the bevels, 0 a little way in, so paint rubs off the edges.
Shapes are bevelled and shaded with area-weighted normals, so flat faces stay flat and
the bevels catch the light.
"""
import math, os, sys
import bpy, bmesh
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

STEEL = (1, 0, 0, 0); EDGE = (1, 0, 0, 1); PLASTIC = (0, 1, 0, 0); BRASS = (0, 0, 1, 0); PAINT = (0, 1, 1, 0)
SPLIT = math.radians(55)  # edges sharper than this stay hard
COUNTS = {}


def R(x=0.0, y=0.0, z=0.0):
    """Rotation matrix from degrees about X, then Y, then Z."""
    return Matrix.Rotation(math.radians(z), 4, "Z") @ Matrix.Rotation(math.radians(y), 4, "Y") @ Matrix.Rotation(math.radians(x), 4, "X")


def fillet(pts, r, n=5):
    """Rounds the corners of a polyline with radius-r arcs (n points each)."""
    pts = [Vector(p) for p in pts]; out = [pts[0]]
    for i in range(1, len(pts) - 1):
        a, b, c = pts[i - 1], pts[i], pts[i + 1]
        d0 = min(r, (b - a).length * 0.45); d1 = min(r, (c - b).length * 0.45)
        p0 = b + (a - b).normalized() * d0; p1 = b + (c - b).normalized() * d1
        for k in range(n + 1):
            t = k / n; out.append((1 - t) ** 2 * p0 + 2 * t * (1 - t) * b + t * t * p1)
    out.append(pts[-1])
    return out


def smooth(pts, n=5):
    """Catmull-Rom through the points."""
    pts = [Vector(p) for p in pts]; out = []
    for i in range(len(pts) - 1):
        p0 = pts[max(i - 1, 0)]; p1 = pts[i]; p2 = pts[i + 1]; p3 = pts[min(i + 2, len(pts) - 1)]
        for k in range(n):
            t = k / n
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(pts[-1])
    return out


def circle(c, r, n, plane="XZ", ry=None):
    ry = r if ry is None else ry; c = Vector(c); out = []
    for k in range(n):
        a = 2 * math.pi * k / n; u, v = r * math.cos(a), ry * math.sin(a)
        out.append(c + (Vector((u, 0, v)) if plane == "XZ" else Vector((u, v, 0)) if plane == "XY" else Vector((0, u, v))))
    return out


class Half:
    def __init__(self, used=False):
        self.used = used
        self.bm = bmesh.new()
        self.col = self.bm.verts.layers.float_color.new("Col")

    # -- plumbing ----------------------------------------------------------------
    def merge(self, t, colour=None, m=None):
        """Copies a scratch bmesh in. colour: a tuple, a function of position, or None to
        use the scratch mesh's own "Col" layer."""
        if m is not None: t.transform(m)
        if self.used and isinstance(colour, tuple) and colour[1] > 0: colour = self.wear(t, colour)
        layer = t.verts.layers.float_color.get("Col")
        vmap = {}
        for v in t.verts:
            nv = self.bm.verts.new(v.co)
            nv[self.col] = v[layer] if colour is None else colour(v.co) if callable(colour) else colour
            vmap[v] = nv
        for f in t.faces:
            self.bm.faces.new([vmap[v] for v in f.verts])
        t.free()

    def wear(self, t, colour):
        """Gives broad flat faces a border, so wear can fade out from the bevels round them."""
        t.normal_update()
        for f in t.faces[:]:
            short = min(e.calc_length() for e in f.edges)
            if short > 0.045: bmesh.ops.inset_individual(t, faces=[f], thickness=min(0.03, short * 0.3), use_even_offset=True)
        t.normal_update(); lay = t.verts.layers.float_color.new("Col")
        for v in t.verts:
            bend = max([e.calc_face_angle_signed(0) for e in v.link_edges if len(e.link_faces) == 2] + [0])
            v[lay] = (colour[0], colour[1], colour[2], min(1.0, bend / math.radians(40)))
        return None

    # -- shapes ------------------------------------------------------------------
    def box(self, c, size, colour, bevel=None, segs=1, rot=None, taper=(1, 1), warp=None):
        """A bevelled box. taper scales the top face in x and y; warp(co) reshapes the
        unit-sized corners (co in metres about the centre) before the bevel."""
        t = bmesh.new(); bmesh.ops.create_cube(t, size=1.0)
        for v in t.verts:
            v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
            if v.co.z > 0: v.co.x *= taper[0]; v.co.y *= taper[1]
            if warp: v.co = Vector(warp(v.co))
        if bevel is None: bevel = 0.1 * min(size)
        if bevel > 0: bmesh.ops.bevel(t, geom=t.edges[:], offset=bevel, segments=segs, profile=0.5, affect="EDGES", clamp_overlap=True)
        m = Matrix.Translation(c)
        if rot is not None: m = m @ rot
        self.merge(t, colour, m)

    def prism(self, outline, z0, z1, colour, bevel=0.0, m=None, segs=1):
        """Extrudes a 2D outline (x, y) from z0 to z1, optionally chamfering top and bottom."""
        area = sum(outline[i][0] * outline[(i + 1) % len(outline)][1] - outline[(i + 1) % len(outline)][0] * outline[i][1] for i in range(len(outline)))
        if area < 0: outline = list(reversed(outline))
        t = bmesh.new(); n = len(outline)
        bot = [t.verts.new((x, y, z0)) for x, y in outline]; top = [t.verts.new((x, y, z1)) for x, y in outline]
        for i in range(n):
            j = (i + 1) % n; t.faces.new((bot[i], bot[j], top[j], top[i]))
        fb = t.faces.new(list(reversed(bot))); ft = t.faces.new(top)
        if bevel > 0:
            bmesh.ops.bevel(t, geom=list(fb.edges) + list(ft.edges), offset=bevel, segments=segs, profile=0.5, affect="EDGES", clamp_overlap=True)
        self.merge(t, colour, m)

    def bar(self, p, q, w0, w1, z0, z1, colour, bevel=0.0):
        """A flat bar from p to q (x, y), w0 wide at p and w1 at q."""
        p = Vector(p); q = Vector(q); d = (q - p).normalized(); s = Vector((-d.y, d.x))
        self.prism([tuple(p + s * w0 / 2), tuple(p - s * w0 / 2), tuple(q - s * w1 / 2), tuple(q + s * w1 / 2)], z0, z1, colour, bevel)

    def lathe(self, profile, colour=None, c=(0, 0, 0), axis="Z", segs=20, rot=None, scale=(1, 1, 1)):
        """Revolves (radius, height[, colour]) stations about the axis. Radius 0 closes an
        end. A station's colour paints the band that starts at it; bands of different
        colours do not share vertices, so the boundary is crisp."""
        ax = {"Z": Matrix.Identity(4), "Y": Matrix.Rotation(-math.pi / 2, 4, "X"), "X": Matrix.Rotation(math.pi / 2, 4, "Y")}[axis]
        m = Matrix.Translation(c) @ (rot if rot is not None else Matrix.Identity(4)) @ ax @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1))
        st = [(p[0], p[1], p[2] if len(p) > 2 else colour) for p in profile]

        def ring(r, h, col):
            if r <= 1e-7: vs = [self.bm.verts.new(m @ Vector((0, 0, h)))]
            else: vs = [self.bm.verts.new(m @ Vector((r * math.cos(2 * math.pi * k / segs), r * math.sin(2 * math.pi * k / segs), h))) for k in range(segs)]
            for v in vs: v[self.col] = col
            return vs
        cur = ring(*st[0])
        for i in range(len(st) - 1):
            r0, h0, c0 = st[i]; r1, h1, c1 = st[i + 1]
            nxt = ring(r1, h1, c0)
            if abs(r0 - r1) > 1e-7 or abs(h0 - h1) > 1e-7:
                for k in range(segs):
                    j = (k + 1) % segs
                    if len(cur) == 1 and len(nxt) == 1: continue
                    if len(cur) == 1: self.bm.faces.new((cur[0], nxt[j], nxt[k]))
                    elif len(nxt) == 1: self.bm.faces.new((cur[k], cur[j], nxt[0]))
                    else: self.bm.faces.new((cur[k], cur[j], nxt[j], nxt[k]))
            cur = nxt if c1 == c0 else ring(r1, h1, c1)

    def tube(self, pts, r, colour, segs=8, closed=False, squash=1.0, up=(0, 0, 1), caps=True):
        """A tube swept along a polyline. r may be a list (one radius per point); squash
        scales the cross-section along the frame's second axis (flat strips, oval grips)."""
        pts = [Vector(p) for p in pts]; n = len(pts)
        rs = r if isinstance(r, (list, tuple)) else [r] * n
        tan = []
        for i in range(n):
            a = pts[(i - 1) % n] if (closed or i > 0) else pts[i]; b = pts[(i + 1) % n] if (closed or i < n - 1) else pts[i]
            tan.append((b - a).normalized())
        nrm = Vector(up).cross(tan[0])
        if nrm.length < 1e-4: nrm = Vector((1, 0, 0)).cross(tan[0])
        rings = []
        for i in range(n):
            t = tan[i]; nrm = (nrm - t * nrm.dot(t)).normalized(); b = t.cross(nrm)
            vs = []
            for k in range(segs):
                a = 2 * math.pi * (k + 0.5) / segs
                v = self.bm.verts.new(pts[i] + nrm * (rs[i] * math.cos(a)) + b * (rs[i] * squash * math.sin(a)))
                v[self.col] = colour; vs.append(v)
            rings.append(vs)
        for i in range(n if closed else n - 1):
            A = rings[i]; B = rings[(i + 1) % n]
            for k in range(segs):
                j = (k + 1) % segs; self.bm.faces.new((A[k], A[j], B[j], B[k]))
        if caps and not closed:
            self.bm.faces.new(list(reversed(rings[0]))); self.bm.faces.new(rings[-1])

    def blade(self, side, zdir, length, root_w, tip_w, th, bevel_w, curve=0.0, y0=0.0, x0=0.0, steps=10, power=0.9, sweep=0.0):
        """A scissor blade with a ground bevel. The cutting edge runs up +Y from (x0, y0)
        on the contact plane z = 0; the body lies on the +side of it and zdir (+1 or -1) is
        the way the thickness goes. Every face is flat-shaded; the bevel is polished."""
        t = bmesh.new(); lay = t.verts.layers.float_color.new("Col"); rows = []
        for i in range(steps + 1):
            u = i / steps; y = y0 + u * length
            xe = x0 + side * (curve * length * u * u + sweep * length * u)
            w = tip_w + (root_w - tip_w) * (1 - u) ** power
            bw = min(bevel_w, 0.55 * w); ch = min(th * 0.45, w * 0.2)
            xb = xe + side * w
            rows.append([t.verts.new(p) for p in ((xe, y, 0), (xe + side * bw, y, zdir * th), (xb - side * ch, y, zdir * th), (xb, y, zdir * (th - ch)), (xb, y, 0))])
        bevels = []
        for i in range(steps):
            a, b = rows[i], rows[i + 1]
            for k in range(5):
                j = (k + 1) % 5
                f = t.faces.new((a[k], a[j], b[j], b[k]))
                if k == 0: bevels.append(f)
        t.faces.new(rows[0]); t.faces.new(list(reversed(rows[-1])))
        bmesh.ops.recalc_face_normals(t, faces=t.faces[:])
        bmesh.ops.split_edges(t, edges=t.edges[:])
        bev = set(bevels)
        for f in t.faces:
            for v in f.verts: v[lay] = EDGE if f in bev else STEEL
        self.merge(t)

    def write(self, path):
        bm = self.bm
        bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.normal_update()
        bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > SPLIT])
        bm.verts.index_update(); bm.normal_update()
        pos, nrm, col = [], [], []
        for v in bm.verts:
            n = Vector((0, 0, 0))
            for f in v.link_faces: n += f.normal * f.calc_area()
            n = n.normalized() if n.length > 1e-12 else v.normal
            pos.append(tuple(v.co)); nrm.append(tuple(n)); col.append(tuple(v[self.col]))
        tris = [tuple(v.index for v in f.verts) for f in bm.faces]
        nv, nt = meshbytes.write_raw(path, pos, nrm, col, tris)
        COUNTS[os.path.basename(path)[:-6]] = nt
        print(f"[tools] {os.path.basename(path)}: {nv} verts, {nt} tris")


# --- shared parts -------------------------------------------------------------------

def screw(h, r, z0, z1, colour, slot=True):
    """A domed screw head on top (z1) and a flat nut underneath (z0)."""
    h.lathe([(0, z0 - r * 0.45), (r * 0.8, z0 - r * 0.45), (r * 0.9, z0), (r, z1), (r, z1 + r * 0.25), (r * 0.7, z1 + r * 0.5), (0, z1 + r * 0.55)], colour, segs=14)
    if slot: h.box((0, 0, z1 + r * 0.55), (r * 1.5, r * 0.22, r * 0.12), PLASTIC, bevel=0)


def tyre(h, c, r, w, axis="X", segs=20, hub=PAINT):
    """A black tyre with a dished painted hub and a steel cap, both sides."""
    a = w / 2; k = 0.62
    h.lathe([(0, -a * 0.75, STEEL), (r * 0.12, -a * 0.75, hub), (r * k * 0.85, -a * 0.6, hub), (r * k, -a * 0.85, PLASTIC), (r * 0.9, -a, PLASTIC), (r, -a * 0.7, PLASTIC),
             (r, a * 0.7, PLASTIC), (r * 0.9, a, PLASTIC), (r * k, a * 0.85, hub), (r * k * 0.85, a * 0.6, hub), (r * 0.12, a * 0.75, STEEL), (0, a * 0.75, STEEL)], c=c, axis=axis, segs=segs)


def steering_wheel(h, r, m, knob=True):
    """Rim in the local XZ plane facing -Y (the driver), column running away along +Y."""
    s = Half()
    s.tube(circle((0, 0, 0), r, 28), r * 0.095, PLASTIC, segs=8, closed=True, up=(0, 1, 0))
    for ang in (0, 180, 270):
        s.box((math.cos(math.radians(ang)) * r * 0.55, 0.012, math.sin(math.radians(ang)) * r * 0.55), (r * 0.9, 0.012, r * 0.16), STEEL, bevel=0.004, rot=R(y=-ang))
    s.lathe([(0, -0.03, PAINT), (r * 0.13, -0.028, PAINT), (r * 0.17, -0.018, PLASTIC), (r * 0.27, -0.012, PLASTIC), (r * 0.27, 0.03, PLASTIC), (r * 0.12, 0.045, STEEL), (r * 0.12, 0.34, STEEL), (0, 0.34, STEEL)], axis="Y", segs=14)
    if knob:
        a = math.radians(50)
        s.lathe([(0, 0.0), (0.012, 0.0), (0.012, -0.02), (0.022, -0.028), (0.024, -0.05), (0.014, -0.062), (0, -0.064)], PLASTIC, c=(r * math.cos(a), 0, r * math.sin(a)), axis="Y", segs=10)
    s.bm.transform(m)
    h.merge(s.bm)


def gauge(h, c, r, rot):
    h.lathe([(0, 0.0, PLASTIC), (r * 0.8, 0.0, STEEL), (r, 0.0, STEEL), (r, r * 0.3, STEEL), (r * 0.82, r * 0.3, PLASTIC), (r * 0.8, r * 0.12, PLASTIC), (r * 0.12, r * 0.12, PAINT), (r * 0.1, r * 0.22, PAINT), (0, r * 0.22, PAINT)], c=c, rot=rot, segs=14)
    h.box(c, (r * 0.08, r * 0.7, r * 0.06), PAINT, bevel=0, rot=rot @ Matrix.Translation((0, r * 0.3, r * 0.2)))


def lever(h, p, q, knob, r=0.011, kr=0.028):
    h.tube([p, q], r, STEEL, segs=6)
    d = (Vector(q) - Vector(p)).normalized()
    rot = Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
    h.lathe([(0, -kr * 0.9), (kr * 0.6, -kr * 0.8), (kr, -kr * 0.2), (kr, kr * 0.3), (kr * 0.6, kr * 0.85), (0, kr)], knob, c=q, rot=rot, segs=10)


# --- scissors -------------------------------------------------------------------------

def nail(out):
    """Nail scissors, 9 cm: slim curved blades, steel shanks, red-dipped finger bows."""
    th = 0.0017
    for side, zd, name in ((1, 1, "NailA"), (-1, -1, "NailB")):
        h = Half(); z0, z1 = (0, th) if zd > 0 else (-th, 0)
        h.blade(side, zd, 0.046, 0.0074, 0.0013, th, 0.0026, curve=0.16, y0=-0.001)
        h.lathe([(0, z0), (0.0066, z0), (0.0066, z1), (0, z1)], STEEL, segs=16)
        cx, cy, rx, ry, tr = -side * 0.0138, -0.0375, 0.0098, 0.0082, 0.0031
        h.bar((-side * 0.001, -0.002), (cx + side * 0.002, cy + ry + 0.001), 0.0062, 0.0042, z0, z1, STEEL, bevel=0.0004)
        h.tube(circle((cx, cy, zd * 0.0012), rx + tr * 0.4, 28, "XY", ry + tr * 0.4), tr, PAINT, segs=8, closed=True, squash=0.8)
        if side > 0: screw(h, 0.0029, -th, th, BRASS)
        h.write(os.path.join(out, name + ".bytes"))


def kitchen(out):
    """Kitchen scissors, 21 cm: broad steel blades, red moulded handles with black soft
    inserts. The thumb loop is on A, the long finger loop on B."""
    th = 0.0023
    for side, zd, name in ((1, 1, "KitchenA"), (-1, -1, "KitchenB")):
        h = Half(); z0, z1 = (0, th) if zd > 0 else (-th, 0)
        h.blade(side, zd, 0.098, 0.0135, 0.0028, th, 0.0045, curve=0.02, y0=-0.002, power=0.8)
        h.lathe([(0, z0), (0.0125, z0), (0.0125, z1), (0, z1)], STEEL, segs=18)
        big = side < 0
        rx, ry = (0.0155, 0.029) if big else (0.0125, 0.0165)
        tr = 0.0056; cx = -side * (rx + tr + 0.0006); cy = -0.072 if big else -0.058
        pz0, pz1 = (0.0, 0.0062) if zd > 0 else (-0.0062, 0.0)
        h.bar((-side * 0.002, -0.004), (-side * 0.004, -0.02), 0.012, 0.010, z0, z1, STEEL)
        h.bar((-side * 0.004, -0.014), (cx + side * 0.004, cy + ry + 0.002), 0.0125, 0.0105, pz0, pz1, PAINT, bevel=0.0018)
        zc = (pz0 + pz1) / 2
        h.tube(circle((cx, cy, zc), rx + tr * 0.55, 30, "XY", ry + tr * 0.55), tr, PAINT, segs=8, closed=True, squash=0.72)
        h.tube(circle((cx, cy, zc), rx - 0.0006, 30, "XY", ry - 0.0006), 0.0028, PLASTIC, segs=6, closed=True, squash=1.25)
        if side > 0: screw(h, 0.0048, -th, th, STEEL)
        h.write(os.path.join(out, name + ".bytes"))


def shears(out):
    """Spring sheep shears, 34 cm: two broad triangular blades on red-painted grips,
    joined behind by a sprung steel bow. The pivot is the back of the bow; each half
    carries its own side of the bow, so the bow opens with the blades."""
    for side, zd, name in ((1, 1, "ShearsA"), (-1, -1, "ShearsB")):
        h = Half(); r = 0.03
        arc = [(side * r * math.cos(a), 0.03 + r * math.sin(a), 0.0) for a in [math.radians(-90 + 15 * k) for k in range(10)]]
        arc += [(side * 0.0125, 0.072, 0.0), (side * 0.013, 0.09, 0.0)]
        h.tube(arc, 0.0034, STEEL, segs=8, squash=3.2)
        h.box((side * 0.0165, 0.125, 0.0), (0.021, 0.098, 0.0135), PAINT, bevel=0.0042, segs=2, rot=R(z=-side * 2.5))
        h.box((side * 0.0195, 0.178, zd * 0.0015), (0.018, 0.02, 0.006), STEEL, bevel=0.0015)
        h.blade(side, zd, 0.165, 0.037, 0.0015, 0.0032, 0.011, y0=0.168, x0=-side * 0.002, power=1.15, steps=10, sweep=0.012)
        h.write(os.path.join(out, name + ".bytes"))


# --- motor hand tools -------------------------------------------------------------------

def clippers(out):
    """Electric shearing handpiece. A: steel head and 13-tooth comb (76 mm), red motor
    body, black ribbed grip and cable running back along -Y. B: the four-tooth cutter and
    its fork; ToolView shakes it sideways. Origin at the back edge of the comb."""
    a = Half(); zc = 0.019
    prof = [(0, -0.302, PLASTIC), (0.011, -0.302, PLASTIC), (0.014, -0.288, PLASTIC), (0.0235, -0.278, PLASTIC)]
    for k in range(6):
        y = -0.272 + k * 0.0125
        prof += [(0.0262, y, PLASTIC), (0.0262, y + 0.007, PLASTIC), (0.0242, y + 0.0085, PLASTIC), (0.0242, y + 0.011, PLASTIC)]
    prof += [(0.0285, -0.196, PAINT), (0.0305, -0.186, PAINT), (0.0315, -0.14, PAINT), (0.0305, -0.085, PAINT), (0.0275, -0.064, PLASTIC), (0.0265, -0.058, STEEL),
             (0.0262, -0.052, STEEL), (0.0245, -0.03, STEEL), (0.021, -0.022, STEEL), (0, -0.022, STEEL)]
    a.lathe(prof, c=(0, 0, zc), axis="Y", segs=20, scale=(1, 0.82, 1))
    a.tube(smooth([(0, -0.3, zc), (0, -0.33, zc - 0.004), (0.002, -0.365, zc - 0.022), (0.005, -0.39, zc - 0.05)], 4), 0.0058, PLASTIC, segs=8)
    for k in range(4):   # cooling slots in the paint
        a.box((0, -0.168 + k * 0.016, zc + 0.0252), (0.026, 0.006, 0.004), PLASTIC, bevel=0.001)
    a.box((0, -0.105, zc + 0.0255), (0.012, 0.024, 0.007), PLASTIC, bevel=0.002)          # switch
    a.prism([(-0.029, -0.034), (0.029, -0.034), (0.037, -0.002), (-0.037, -0.002)], 0.0025, 0.032, STEEL, bevel=0.005, segs=2)   # head
    a.lathe([(0, 0.0), (0.0095, 0.0), (0.0095, 0.004), (0.006, 0.005), (0.006, 0.011), (0.0105, 0.012), (0.0105, 0.021), (0.008, 0.023), (0, 0.023)], BRASS, c=(0, -0.02, 0.032), segs=12)  # tension nut
    a.prism([(-0.038, -0.006), (0.038, -0.006), (0.038, 0.019), (-0.038, 0.019)], 0.0, 0.003, STEEL, bevel=0.0008)       # comb plate
    for k in range(13):
        x = -0.036 + k * 0.006
        a.prism([(x - 0.0021, 0.0185), (x + 0.0021, 0.0185), (x + 0.001, 0.05), (x, 0.054), (x - 0.001, 0.05)], 0.0, 0.0024, EDGE)
    a.write(os.path.join(out, "ClippersA.bytes"))

    b = Half()
    b.prism([(-0.03, 0.003), (0.03, 0.003), (0.03, 0.021), (-0.03, 0.021)], 0.003, 0.0058, STEEL, bevel=0.0007)
    for k in range(4):
        x = -0.0225 + k * 0.015
        b.prism([(x - 0.0048, 0.0205), (x + 0.0048, 0.0205), (x + 0.0012, 0.037), (x - 0.0012, 0.037)], 0.003, 0.0052, EDGE)
    for sx in (-1, 1):   # the fork that drives it
        b.bar((sx * 0.006, -0.004), (sx * 0.02, 0.016), 0.006, 0.005, 0.0058, 0.0095, STEEL, bevel=0.0008)
    b.lathe([(0, 0.0058), (0.0042, 0.0058), (0.0042, 0.012), (0.003, 0.0132), (0, 0.0132)], BRASS, c=(0, 0.004, 0), segs=10)
    b.write(os.path.join(out, "ClippersB.bytes"))


def _teeth(h, x_in, x_out, y0, n, pitch, z0, z1):
    for k in range(n):
        y = y0 + k * pitch
        for sx in (-1, 1):
            h.prism([(sx * x_in, y - 0.0095), (sx * x_in, y + 0.0095), (sx * (x_out - 0.004), y + 0.0045), (sx * x_out, y), (sx * (x_out - 0.004), y - 0.0045)], z0, z1, EDGE)


def trimmer(out):
    """Petrol hedge trimmer. A: red engine housing with black tank, starter, rear D-handle
    and front loop handle with its guard, steel gearbox and the lower blade bar running
    0.63 m forward. B: the upper cutter. Origin at the gearbox."""
    a = Half()
    a.box((0, -0.175, 0.04), (0.13, 0.2, 0.135), PAINT, bevel=0.022, segs=2, taper=(0.82, 0.9))                 # engine cover
    a.box((0, -0.17, -0.045), (0.115, 0.17, 0.05), PLASTIC, bevel=0.014, segs=2)                               # fuel tank
    a.lathe([(0, 0.0), (0.016, 0.0), (0.016, 0.012), (0.012, 0.016), (0, 0.016)], STEEL, c=(0.04, -0.215, -0.022), segs=12, rot=R(y=40))
    a.lathe([(0, 0.0, PLASTIC), (0.05, 0.0, PLASTIC), (0.05, 0.012, PLASTIC), (0.042, 0.02, PLASTIC), (0.02, 0.022, STEEL), (0, 0.022, STEEL)], c=(-0.062, -0.175, 0.035), axis="X", segs=16, scale=(1, 1, -1))
    a.box((0, -0.215, 0.115), (0.075, 0.085, 0.03), PLASTIC, bevel=0.008, segs=2)                              # air filter
    a.box((0.068, -0.15, 0.03), (0.022, 0.1, 0.075), STEEL, bevel=0.006)                                       # muffler
    for k in range(5):                                                                                           # cylinder fins
        a.box((0, -0.058, 0.02 + k * 0.012), (0.085, 0.034, 0.005), STEEL, bevel=0.001)
    a.lathe([(0, 0.0, STEEL), (0.007, 0.0, STEEL), (0.007, 0.012, BRASS), (0.005, 0.014, PLASTIC), (0.009, 0.016, PLASTIC), (0.009, 0.034, PLASTIC), (0, 0.036, PLASTIC)], c=(0, -0.058, 0.07), segs=10)
    grip = fillet([(0, -0.265, 0.085), (0, -0.44, 0.075), (0, -0.455, -0.03), (0, -0.265, -0.04)], 0.035)
    a.tube(grip, 0.0145, PLASTIC, segs=8, up=(1, 0, 0))                                                         # rear handle
    a.box((0, -0.345, 0.058), (0.012, 0.055, 0.016), PAINT, bevel=0.004)                                        # trigger
    loop = smooth([(-0.056, -0.02, -0.03), (-0.092, -0.02, 0.025), (-0.088, -0.02, 0.095), (-0.052, -0.02, 0.138), (0, -0.02, 0.148),
                   (0.052, -0.02, 0.138), (0.088, -0.02, 0.095), (0.092, -0.02, 0.025), (0.056, -0.02, -0.03)], 4)
    a.tube(loop, 0.0125, PLASTIC, segs=8, up=(0, 1, 0))                                                         # loop handle
    a.prism([(-0.09, 0.0), (0.09, 0.0), (0.09, 0.055), (0.06, 0.08), (-0.06, 0.08), (-0.09, 0.055)], -0.003, 0.003, PLASTIC, bevel=0.0015,
            m=Matrix.Translation((0, 0.048, 0.018)) @ R(x=72))                                                  # hand guard
    a.box((0, 0.0, 0.0), (0.072, 0.095, 0.05), STEEL, bevel=0.008, segs=2)                                      # gearbox
    a.lathe([(0, 0.0), (0.014, 0.0), (0.014, 0.006), (0.009, 0.008), (0, 0.008)], BRASS, c=(0, 0.01, 0.025), segs=6)
    a.prism([(-0.0175, 0.04), (0.0175, 0.04), (0.0175, 0.615), (0.008, 0.635), (-0.008, 0.635), (-0.0175, 0.615)], -0.004, 0.0035, STEEL, bevel=0.001)
    _teeth(a, 0.016, 0.047, 0.075, 22, 0.025, -0.0032, 0.0028)
    a.write(os.path.join(out, "TrimmerA.bytes"))
    b = Half()
    b.prism([(-0.0135, 0.045), (0.0135, 0.045), (0.0135, 0.6), (0.006, 0.615), (-0.006, 0.615), (-0.0135, 0.6)], 0.0042, 0.0085, STEEL, bevel=0.001)
    _teeth(b, 0.012, 0.043, 0.0875, 21, 0.025, 0.0044, 0.0078)
    for k in range(5):
        b.lathe([(0, 0.0), (0.0065, 0.0), (0.0065, 0.004), (0.004, 0.0052), (0, 0.0052)], BRASS, c=(0, 0.1 + k * 0.12, 0.0085), segs=6)
    b.write(os.path.join(out, "TrimmerB.bytes"))


# --- vehicles ---------------------------------------------------------------------------

def wing(a, sx, x0, x1, y, z, deep, comb):
    """A hinged side deck from x0 to x1 (metres out from the middle): a red shell with a spindle cover, a gauge wheel
    behind its outer end and a steel comb along the front, so the machine is as wide as the stripe it leaves."""
    mid, wide = sx * (x0 + x1) / 2, x1 - x0
    a.box((mid, y, z), (wide, deep, 0.13), PAINT, bevel=0.045, segs=2, taper=(0.96, 0.86))
    a.lathe([(0.24, 0.0, PAINT), (0.21, 0.035, PAINT), (0.1, 0.045, PLASTIC), (0.09, 0.07, PLASTIC), (0, 0.075, PLASTIC)], c=(mid, y, z + 0.062), segs=18)
    for dy in (-0.28, 0.28):                                                                                    # hinge
        a.lathe([(0, -0.07), (0.028, -0.07), (0.028, 0.07), (0, 0.07)], STEEL, c=(sx * x0, y + dy * deep, z + 0.07), axis="Y", segs=10)
    tyre(a, (sx * (x1 - 0.12), y - deep / 2 - 0.12, -0.91), 0.12, 0.09, segs=14)
    front = y + deep / 2
    a.box((mid, front, z - 0.07), (wide, 0.06, 0.06), STEEL, bevel=0.012)
    n = int(round(wide / 0.1))
    for k in range(n):
        x = mid + (k + 0.5 - n / 2) * wide / n
        a.prism([(x - 0.034, front + 0.02), (x + 0.034, front + 0.02), (x + 0.012, front + comb), (x, front + comb + 0.04), (x - 0.012, front + comb)], z - 0.11, z - 0.075, EDGE)


def mower(out):
    """Push mower, 4.4 m wide with its wings (a giant's lawn mower), seen from behind the handle. The
    origin is 0.62 m below and 0.32 m ahead of the eye (ToolView.Seat); the ground is at
    z = -1.03. A: steel handle with rubber grips and a red bail bar, red deck, black
    engine, wheels. B: the flywheel on top of the engine, spinning about the vertical."""
    a = Half(used=True)
    side = [(-0.33, 0.68, -0.78), (-0.3, 0.215, 0.27), (0.3, 0.215, 0.27), (0.33, 0.68, -0.78)]
    a.tube(fillet(side, 0.07, 5), 0.0155, STEEL, segs=8, up=(1, 0, 0))                                         # handle
    for sx in (-1, 1):
        a.lathe([(0, 0.0), (0.025, 0.0), (0.025, 0.012), (0.021, 0.018), (0.0215, 0.15), (0.025, 0.16), (0.025, 0.168), (0, 0.168)], PLASTIC,
                c=(sx * 0.245, 0.215, 0.27), axis="X", segs=12, scale=(1, 1, -sx))                               # grips
        a.box((sx * 0.322, 0.56, -0.5), (0.05, 0.07, 0.05), PLASTIC, bevel=0.012)                               # fold knobs
    a.tube(fillet([(-0.312, 0.34, 0.05), (-0.27, 0.262, 0.31), (0.27, 0.262, 0.31), (0.312, 0.34, 0.05)], 0.04, 4), 0.0075, PAINT, segs=6, up=(1, 0, 0))  # bail bar
    a.tube([(-0.316, 0.45, -0.24), (0.316, 0.45, -0.24)], 0.011, STEEL, segs=6)                                # brace
    a.box((0.335, 0.3, 0.13), (0.03, 0.05, 0.07), PLASTIC, bevel=0.008, rot=R(x=-66))                           # throttle
    lever(a, (0.345, 0.3, 0.14), (0.375, 0.262, 0.21), PAINT, r=0.006, kr=0.016)
    # Deck: a pressed shell with a raised engine plinth.
    a.box((0, 1.25, -0.8), (1.8, 1.2, 0.2), PAINT, bevel=0.075, segs=3, taper=(0.93, 0.9))
    a.lathe([(0.66, 0.0), (0.62, 0.035), (0.44, 0.06), (0, 0.06)], PAINT, c=(0, 1.25, -0.705), segs=28)
    a.box((0, 1.865, -0.86), (1.66, 0.05, 0.09), PLASTIC, bevel=0.015)                                          # front bumper
    a.box((0, 0.64, -0.87), (1.5, 0.03, 0.2), PLASTIC, bevel=0.01, rot=R(x=-14))                                # rear flap
    for sx in (-1, 1):
        for k in range(5):                                                                                       # deck vents
            a.box((sx * (0.5 + k * 0.07), 1.7, -0.7), (0.035, 0.16, 0.012), PLASTIC, bevel=0.003)
        for y in (0.8, 1.72):
            tyre(a, (sx * 0.975, y, -0.83), 0.2, 0.13, segs=18)
    # Engine.
    a.lathe([(0.34, 0.0), (0.35, 0.02), (0.34, 0.045), (0.27, 0.07), (0, 0.07)], PLASTIC, c=(0, 1.25, -0.645), segs=24)
    for k in range(12):                                                                                         # shroud ribs
        ang = 2 * math.pi * k / 12
        a.box((0.29 * math.cos(ang), 1.25 + 0.29 * math.sin(ang), -0.585), (0.09, 0.018, 0.012), PLASTIC, bevel=0.003, rot=R(z=math.degrees(ang)) @ R(y=17))
    a.box((-0.47, 1.22, -0.6), (0.24, 0.34, 0.12), PAINT, bevel=0.045, segs=3)                                  # fuel tank
    a.lathe([(0, 0.0), (0.045, 0.0), (0.045, 0.02), (0.035, 0.028), (0, 0.028)], PLASTIC, c=(-0.47, 1.26, -0.54), segs=12)
    a.lathe([(0, -0.17), (0.055, -0.17), (0.075, -0.15), (0.075, 0.15), (0.055, 0.17), (0, 0.17)], STEEL, c=(0.46, 1.3, -0.6), axis="Y", segs=14)   # muffler
    a.tube([(0.46, 1.47, -0.6), (0.52, 1.56, -0.6)], 0.022, STEEL, segs=8)
    a.box((0.12, 0.9, -0.6), (0.26, 0.16, 0.13), PLASTIC, bevel=0.03, segs=2)                                   # air filter
    for k in range(3): a.box((0.12, 0.818, -0.63 + k * 0.03), (0.2, 0.01, 0.012), STEEL, bevel=0)
    a.lathe([(0, 0.0, STEEL), (0.016, 0.0, STEEL), (0.016, 0.03, BRASS), (0.02, 0.034, BRASS), (0.02, 0.05, BRASS), (0, 0.054, BRASS)], c=(-0.2, 0.95, -0.66), segs=10)  # dipstick
    a.tube([(0.78, 0.9, -0.72), (0.8, 0.74, -0.42)], 0.012, STEEL, segs=6)                                      # height lever
    lever(a, (0.8, 0.74, -0.42), (0.802, 0.73, -0.4), PLASTIC, r=0.01, kr=0.03)
    for sx in (-1, 1):
        wing(a, sx, 1.1, 2.2, 1.45, -0.84, 0.7, 0.24)
        a.tube([(sx * 0.62, 1.45, -0.7), (sx * 1.45, 1.45, -0.76)], 0.02, STEEL, segs=6)                          # wing stay
    a.write(os.path.join(out, "MowerA.bytes"))

    b = Half(used=True)
    b.lathe([(0, -0.004, STEEL), (0.118, -0.004, STEEL), (0.128, 0.004, STEEL), (0.128, 0.018, STEEL), (0.11, 0.024, STEEL), (0.04, 0.024, BRASS), (0.04, 0.04, BRASS), (0, 0.04, BRASS)], segs=6 * 4)
    for k in range(6):
        ang = 2 * math.pi * k / 6
        b.box((0.08 * math.cos(ang), 0.08 * math.sin(ang), 0.03), (0.07, 0.016, 0.014), PLASTIC, bevel=0.003, rot=R(z=math.degrees(ang) + 18))
    b.write(os.path.join(out, "MowerB.bytes"))


def rideon(out):
    """Ride-on shearer from the seat. The origin is 0.62 m below and 0.1 m behind the eye
    (ToolView.Seat); the ground is at z = -1.03. A: red bonnet sloping away, black cowl
    with gauges, levers, seat, wheels and the out-front deck, 5.8 m with its wings, with its steel comb.
    B: the steering wheel and column (ToolView tilts it and turns it with the view)."""
    a = Half(used=True)

    def hood(co):   # narrows and drops toward the nose
        u = (co.y + 0.5) / 1.0
        return (co.x * (1 - 0.24 * u), co.y, co.z - 0.28 * u * (1 if co.z > 0 else 0.3))
    a.box((0, 1.4, -0.24), (0.9, 1.0, 0.3), PAINT, bevel=0.06, segs=3, taper=(0.84, 1.0), warp=hood)          # bonnet
    a.box((0, 1.38, -0.125), (0.26, 0.8, 0.05), PAINT, bevel=0.02, segs=2, rot=R(x=-15.6), taper=(0.7, 0.95))  # centre ridge
    for sx in (-1, 1):
        for k in range(4):                                                                                      # louvres
            a.box((sx * 0.27, 1.0 + k * 0.06, -0.098 - k * 0.0168), (0.13, 0.022, 0.014), PLASTIC, bevel=0.004, rot=R(x=-15.6))
        a.lathe([(0, 0.0, STEEL), (0.05, 0.0, STEEL), (0.05, 0.02, BRASS), (0.035, 0.03, BRASS), (0, 0.032, BRASS)], c=(sx * 0.24, 1.895, -0.42), axis="Y", segs=12)  # lamps
    a.box((0, 1.895, -0.52), (0.5, 0.03, 0.12), PLASTIC, bevel=0.01)                                           # grille
    a.tube(fillet([(0.3, 1.15, -0.22), (0.47, 1.15, -0.2), (0.47, 1.15, -0.02)], 0.04, 4), 0.022, STEEL, segs=8, up=(0, 1, 0))
    a.lathe([(0, 0.0), (0.03, 0.0), (0.03, 0.03), (0, 0.035)], PLASTIC, c=(0.47, 1.15, -0.02), segs=10)   # exhaust
    a.box((0, 0.84, -0.13), (0.8, 0.2, 0.36), PLASTIC, bevel=0.03, segs=2, taper=(0.92, 0.8))                  # cowl
    a.box((0, 0.775, 0.045), (0.46, 0.14, 0.03), PLASTIC, bevel=0.01, rot=R(x=28))                               # instrument panel
    for sx in (-1, 1):
        gauge(a, (sx * 0.14, 0.775, 0.058), 0.042, R(x=28))
        a.box((sx * 0.43, 0.5, -0.62), (0.24, 0.95, 0.035), PLASTIC, bevel=0.01)                                # footplates
        a.box((sx * 0.5, -0.22, -0.42), (0.3, 0.72, 0.26), PAINT, bevel=0.07, segs=2, taper=(0.85, 0.8))        # rear fenders
        tyre(a, (sx * 0.53, -0.25, -0.72), 0.31, 0.27, segs=20)
        tyre(a, (sx * 0.56, 1.42, -0.83), 0.2, 0.17, segs=18)
        a.tube([(sx * 0.2, 1.7, -0.56), (sx * 0.34, 1.95, -0.79)], 0.022, STEEL, segs=6)                       # lift arms
    lever(a, (0.46, 0.8, -0.3), (0.48, 0.7, 0.08), PLASTIC)
    lever(a, (-0.46, 0.8, -0.3), (-0.48, 0.72, 0.04), PAINT)
    a.box((0, 0.45, -0.62), (0.46, 2.0, 0.2), PLASTIC, bevel=0.03)                                              # chassis
    a.box((0, -0.06, -0.26), (0.46, 0.44, 0.1), PLASTIC, bevel=0.04, segs=2)                                    # seat
    a.box((0, -0.32, -0.03), (0.46, 0.1, 0.4), PLASTIC, bevel=0.04, segs=2, rot=R(x=-12))
    a.box((0, -0.5, -0.42), (0.7, 0.3, 0.3), PAINT, bevel=0.06, segs=2)                                         # tail
    # Out-front deck: three spindle covers and the comb along its front edge.
    a.box((0, 2.2, -0.88), (3.0, 0.6, 0.14), PAINT, bevel=0.05, segs=2, taper=(0.975, 0.86))
    for x in (-1.0, 0.0, 1.0):
        a.lathe([(0.25, 0.0, PAINT), (0.22, 0.04, PAINT), (0.1, 0.05, PLASTIC), (0.09, 0.075, PLASTIC), (0, 0.08, PLASTIC)], c=(x, 2.2, -0.812), segs=20)
    a.box((0, 2.5, -0.95), (3.0, 0.07, 0.07), STEEL, bevel=0.012)
    for k in range(30):
        x = -1.45 + k * 0.1
        a.prism([(x - 0.036, 2.52), (x + 0.036, 2.52), (x + 0.013, 2.8), (x, 2.85), (x - 0.013, 2.8)], -0.99, -0.955, EDGE)
    for sx in (-1, 1):
        wing(a, sx, 1.53, 2.9, 2.2, -0.88, 0.6, 0.3)
        a.tube([(sx * 1.05, 2.2, -0.78), (sx * 1.95, 2.2, -0.8)], 0.022, STEEL, segs=6)                           # wing stay
    a.write(os.path.join(out, "RideOnA.bytes"))

    b = Half(used=True)
    steering_wheel(b, 0.155, Matrix.Identity(4))
    b.write(os.path.join(out, "RideOnB.bytes"))


def _helix(h, x0, x1, cy, cz, r0, r1, pitch, hand, colour):
    n = int(abs(x1 - x0) / pitch * 12)
    pts = []
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n; a = hand * 2 * math.pi * (x - x0) / pitch
        pts.append(((x, cy + r0 * math.cos(a), cz + r0 * math.sin(a)), (x, cy + r1 * math.cos(a), cz + r1 * math.sin(a))))
    for flip in (False, True):
        vs = [(h.bm.verts.new(p), h.bm.verts.new(q)) for p, q in pts]
        for p, q in vs: p[h.col] = colour; q[h.col] = colour
        for i in range(n):
            f = (vs[i][0], vs[i][1], vs[i + 1][1], vs[i + 1][0])
            h.bm.faces.new(tuple(reversed(f)) if flip else f)


def combine(out):
    """Sheep combine from its open operator platform. The origin is 0.2 m above the eye
    (ToolView.Seat); the machine stands on z = -2.8, down in the wool it has cut, but the 6 m
    header rides on top of what it has not (HeaderRide.cs). A: steering wheel and pedestal,
    lever console, guard rail, body and wheels. Feeder: the red feeder house, 3 m forward from
    its hinge. Head: the header with auger, cutter bar and dividers, from where the feeder
    meets it. B: the reel, turning. Header and reel are low, so the driver sees over them."""
    a = Half(used=True)
    steering_wheel(a, 0.19, Matrix.Translation((0, 0.56, -0.67)) @ R(x=-52), knob=False)
    a.box((0, 0.82, -1.2), (0.17, 0.15, 0.56), PLASTIC, bevel=0.03, rot=R(x=-12))                               # pedestal
    a.box((0, 0.8, -0.9), (0.36, 0.12, 0.13), PLASTIC, bevel=0.025, segs=2, rot=R(x=30))                        # instrument pod
    for sx in (-1, 1): gauge(a, (sx * 0.1, 0.775, -0.845), 0.04, R(x=30))
    a.box((0.42, 0.52, -1.0), (0.2, 0.5, 0.16), PLASTIC, bevel=0.03, segs=2)                                    # lever console
    lever(a, (0.39, 0.62, -0.95), (0.38, 0.7, -0.7), PAINT)
    lever(a, (0.46, 0.6, -0.95), (0.47, 0.64, -0.74), PLASTIC)
    a.box((0, 0.38, -1.47), (1.1, 1.2, 0.06), PLASTIC, bevel=0.015)                                             # platform floor
    rail = fillet([(-0.53, -0.2, -1.44), (-0.53, -0.2, -0.86), (-0.53, 0.95, -0.86), (0.53, 0.95, -0.86), (0.53, -0.2, -0.86), (0.53, -0.2, -1.44)], 0.08, 4)
    a.tube(rail, 0.019, STEEL, segs=8, up=(1, 0, 0))
    for sx in (-1, 1): a.tube([(sx * 0.53, 0.95, -0.88), (sx * 0.53, 0.95, -1.44)], 0.016, STEEL, segs=6)
    for sx in (-1, 1):
        tyre(a, (sx * 1.3, 0.1, -2.12), 0.68, 0.5, segs=22)
        tyre(a, (sx * 1.0, -2.6, -2.35), 0.45, 0.35, segs=18)
    # Body behind the platform.
    a.box((0, -1.5, -1.6), (1.9, 3.0, 1.5), PAINT, bevel=0.12, segs=2, taper=(0.9, 0.94))
    a.box((0, -1.3, -0.72), (1.5, 1.7, 0.3), PLASTIC, bevel=0.06, segs=2, taper=(0.85, 0.85))                   # grain tank top
    a.tube(fillet([(0.6, -0.9, -0.8), (1.1, -0.9, -0.5), (1.15, -3.6, -0.4)], 0.3, 4), 0.13, STEEL, segs=10, up=(0, 0, 1))   # unloader, stowed
    a.box((0, 0.1, -2.1), (2.1, 0.5, 0.4), PLASTIC, bevel=0.06)                                                # axle housing
    a.write(os.path.join(out, "CombineA.bytes"))

    f = Half(used=True)
    f.box((0, 1.45, 0), (0.86, 3.1, 0.38), PAINT, bevel=0.07, segs=2, taper=(0.92, 1.0))
    f.box((0, 1.5, 0.195), (0.42, 2.2, 0.03), PLASTIC, bevel=0.01)                                               # chain cover
    for k in range(4): f.box((0, 0.6 + k * 0.6, 0.215), (0.48, 0.05, 0.035), STEEL, bevel=0.008)
    f.tube([(-0.5, 0, 0), (0.5, 0, 0)], 0.09, STEEL, segs=10)                                                  # hinge pin
    f.write(os.path.join(out, "CombineFeeder.bytes"))

    # Header: trough, auger, cutter bar, end sheets with dividers.
    h = Half(used=True)
    h.box((0, 0, -0.11), (6.0, 0.1, 0.44), PAINT, bevel=0.03)
    h.tube([(-3.0, 0, 0.12), (3.0, 0, 0.12)], 0.045, STEEL, segs=8)
    h.box((0, 0.58, -0.31), (6.0, 1.2, 0.07), PAINT, bevel=0.02)
    h.tube([(-2.93, 0.33, -0.05), (2.93, 0.33, -0.05)], 0.12, STEEL, segs=12)
    _helix(h, -2.9, -0.3, 0.33, -0.05, 0.12, 0.22, 0.5, 1, STEEL)
    _helix(h, 2.9, 0.3, 0.33, -0.05, 0.12, 0.22, 0.5, 1, STEEL)
    h.box((0, 1.17, -0.28), (6.0, 0.09, 0.05), STEEL, bevel=0.012)
    for k in range(30):
        x = -2.9 + k * 0.2
        h.prism([(x - 0.04, 1.2), (x + 0.04, 1.2), (x + 0.012, 1.5), (x, 1.55), (x - 0.012, 1.5)], -0.31, -0.25, EDGE)

    def divider(co):
        if co.y > 0: return (co.x * 0.25, co.y, -0.24 + (co.z + 0.24) * 0.14)
        return co
    for sx in (-1, 1):
        h.box((sx * 3.02, 0.6, -0.10), (0.09, 1.34, 0.49), PAINT, bevel=0.025)                                  # end sheet
        h.box((sx * 3.02, 1.55, -0.105), (0.16, 0.9, 0.48), PAINT, bevel=0.02, warp=divider)                    # crop divider
        h.tube([(sx * 3.02, 0.06, 0.17), (sx * 3.02, 1.0, 0.18)], 0.035, STEEL, segs=8)                          # reel arm
        h.tube([(sx * 3.02, 0.1, -0.05), (sx * 3.02, 0.6, 0.16)], 0.025, PLASTIC, segs=6)                        # ram
    h.write(os.path.join(out, "CombineHead.bytes"))

    b = Half(used=True); rr = 0.36
    b.tube([(-2.97, 0, 0), (2.97, 0, 0)], 0.05, STEEL, segs=10)
    for x in (-2.9, 0.0, 2.9):
        for k in range(6):
            t0 = 2 * math.pi * k / 6; t1 = 2 * math.pi * (k + 1) / 6
            p0 = Vector((x, rr * math.cos(t0), rr * math.sin(t0))); p1 = Vector((x, rr * math.cos(t1), rr * math.sin(t1)))
            b.tube([(x, 0, 0), p0], 0.02, PAINT, segs=6, squash=1.6, up=(1, 0, 0))
            b.tube([p0, p1], 0.016, PAINT, segs=6, up=(1, 0, 0))
        b.lathe([(0, -0.04), (0.11, -0.04), (0.11, 0.04), (0, 0.04)], PAINT, c=(x, 0, 0), axis="X", segs=12)
    for k in range(6):
        t0 = 2 * math.pi * k / 6; c, s = math.cos(t0), math.sin(t0)
        b.tube([(-2.95, rr * c, rr * s), (2.95, rr * c, rr * s)], 0.024, STEEL, segs=6)
        for j in range(24):
            x = -2.875 + j * 0.25
            b.tube([(x, rr * c, rr * s), (x, (rr + 0.07) * c, (rr + 0.07) * s)], [0.009, 0.003], STEEL, segs=4, caps=False, up=(1, 0, 0))
    b.write(os.path.join(out, "CombineB.bytes"))


ALL = {"Nail": nail, "Kitchen": kitchen, "Shears": shears, "Clippers": clippers, "Trimmer": trimmer, "Mower": mower, "RideOn": rideon, "Combine": combine}

if __name__ == "__main__":
    args = sys.argv[1:]
    out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Assets", "Resources", "Models"))
    if args and os.path.isdir(args[-1]): out = args.pop()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for name, build in ALL.items():
        if not args or name in args: build(out)
    for name in ALL:
        if name + "A" in COUNTS: print(f"[tools] {name}: {COUNTS[name + 'A'] + COUNTS[name + 'B']} tris")

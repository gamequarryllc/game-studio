"""The Baa-bot (economy spec 4, helpers): a robot shearer that roams the fleece.

Run headless:  python3 bots.py <out-dir>
Writes BaaBot.bytes, and BaaBotFar.bytes for beyond 18 m (the same shapes and colours without bolts, seams,
louvres and teeth): a 1.1 m disc, 0.3 m tall with a 1.3 m antenna, origin at the centre
of its base, +Y forward (Unity +z). A farm machine, not a toy: a pressed steel shell in
blue enamel with a cream band, made of six bolted panels, a dark hatch with louvres and a
grab rail on top, a rubber bumper, a steel comb across the front, a spout at the back that
the wool flies out of, and an amber lamp on the antenna. Its belly is painted too, with the
cutter in it, since a new one is seen from below as it comes down.

Vertex colour for Bot.shader: rgb sRGB albedo; alpha says what it is and how near an edge
(where the paint wears off), see KINDS.
"""
import math, os, sys
import bpy, bmesh
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

# alpha = from + size * edge. The bands lie far apart; Bot.shader cuts between them.
KINDS = {"lamp": (0.0, 0.0), "led": (0.06, 0.0), "rubber": (0.15, 0.15), "steel": (0.42, 0.18), "paint": (0.75, 0.25)}
BLUE, CREAM, DARK = (0.045, 0.44, 0.82), (0.90, 0.86, 0.74), (0.17, 0.18, 0.19)
RUBBER, STEEL, GUN = (0.075, 0.072, 0.07), (0.80, 0.80, 0.80), (0.48, 0.48, 0.49)
LAMP, LED = (1.0, 0.56, 0.12), (0.25, 0.95, 0.35)

SEAMS = [math.radians(a) for a in (30, 90, 150, 210, 270, 330)]
SEAM = 0.017        # radians across
SEGS = 42


def build(out, far=False):
    bm = bmesh.new()
    col = bm.verts.layers.float_color.new("Col")
    def c4(rgb, kind, edge=0.0):
        f, s = KINDS[kind]; return (*rgb, f + s * max(0.0, min(1.0, edge)))
    def paint(verts, c):
        for v in verts: v[col] = c

    def lathe(profile, seams=False, segs=SEGS):
        """profile: (radius, height, colour, kind, edge) from the outside in or bottom up."""
        if far: seams, segs = False, min(segs, 24)
        angles = [(2 * math.pi * k / segs, 0) for k in range(segs)]
        if seams:
            angles = [(a, 0) for a, _ in angles if all(abs(math.remainder(a - s, 2 * math.pi)) > SEAM * 1.8 for s in SEAMS)]
            for s in SEAMS: angles += [(s - 1.6 * SEAM, 0), (s - 0.5 * SEAM, 1), (s, 2), (s + 0.5 * SEAM, 1), (s + 1.6 * SEAM, 0)]
            angles.sort(key=lambda t: t[0])
        rings = []
        for i, (r, z, rgb, kind, edge) in enumerate(profile):
            a, b = profile[max(0, i - 1)], profile[min(len(profile) - 1, i + 1)]
            nr, nz = (b[1] - a[1]), -(b[0] - a[0]); l = math.hypot(nr, nz) or 1.0
            if r < 1e-6:
                v = bm.verts.new((0, 0, z)); v[col] = c4(rgb, kind, edge); rings.append([v] * len(angles)); continue
            ring = []
            for t, what in angles:
                d = -0.0055 if what == 2 else 0.0
                rr, zz = r + nr / l * d, z + nz / l * d
                v = bm.verts.new((rr * math.sin(t), rr * math.cos(t), zz))
                v[col] = c4([x * 0.22 for x in rgb], kind, 0.0) if what == 2 else c4(rgb, kind, max(edge, 0.72 * what))
                ring.append(v)
            rings.append(ring)
        n = len(angles)
        for lo, hi in zip(rings, rings[1:]):
            for k in range(n):
                f = []
                for v in (lo[k], lo[(k + 1) % n], hi[(k + 1) % n], hi[k]):
                    if v not in f: f.append(v)
                if len(f) > 2: bm.faces.new(f[::-1])

    def rod(a, b, r1, r2, c, segs=10, caps=True):
        if far: segs = max(5, segs // 2)
        a, b = Vector(a), Vector(b); d = b - a
        res = bmesh.ops.create_cone(bm, cap_ends=caps, segments=segs, radius1=r1, radius2=r2, depth=d.length,
                                    matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4())
        paint(res["verts"], c)
    def box(cx, cy, cz, sx, sy, sz, c, turn=None):
        res = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((cx, cy, cz)) @ (turn or Matrix()) @ Matrix.Diagonal((sx, sy, sz, 1)))
        paint(res["verts"], c)
    def bolt(at, normal, r=0.0105, h=0.0065, c=None):
        """A six-sided bolt head, no underside."""
        if far: return
        at, normal = Vector(at), Vector(normal).normalized()
        m = Matrix.Translation(at) @ normal.to_track_quat("Z", "Y").to_matrix().to_4x4()
        lo = [bm.verts.new(m @ Vector((r * math.cos(k * math.pi / 3), r * math.sin(k * math.pi / 3), -0.001))) for k in range(6)]
        hi = [bm.verts.new(m @ Vector((r * 0.78 * math.cos(k * math.pi / 3), r * 0.78 * math.sin(k * math.pi / 3), h))) for k in range(6)]
        for v in lo + hi: v[col] = c or c4(STEEL, "steel", 0.5)
        for k in range(6): bm.faces.new((lo[k], lo[(k + 1) % 6], hi[(k + 1) % 6], hi[k]))
        bm.faces.new(hi)

    # The belly, from the middle out: the steel cutter, a cream ring and a dished blue pan, then the bumper round it.
    lathe([(0.0, 0.006, STEEL, "steel", 0.2), (0.235, 0.006, STEEL, "steel", 0.1), (0.245, 0.012, STEEL, "steel", 1.0), (0.245, 0.030, GUN, "steel", 0.0),
           (0.285, 0.030, BLUE, "paint", 0.0), (0.300, 0.016, BLUE, "paint", 1.0), (0.330, 0.014, BLUE, "paint", 0.0)], segs=28)
    lathe([(0.330, 0.014, CREAM, "paint", 0.0), (0.405, 0.013, CREAM, "paint", 0.0)], segs=28)
    lathe([(0.405, 0.013, BLUE, "paint", 0.0), (0.500, 0.015, BLUE, "paint", 1.0), (0.522, 0.030, BLUE, "paint", 0.1)], segs=28)
    lathe([(0.520, 0.028, RUBBER, "rubber", 0.0), (0.540, 0.024, RUBBER, "rubber", 0.6), (0.552, 0.034, RUBBER, "rubber", 1.0), (0.552, 0.084, RUBBER, "rubber", 1.0),
           (0.530, 0.095, RUBBER, "rubber", 0.2)])
    for k in range(6):   # the cutter's blades, and the bolts that hold the pan
        t = k * math.pi / 3 + 0.3
        box(0.15 * math.sin(t), 0.15 * math.cos(t), 0.004, 0.035, 0.17, 0.008, c4(GUN, "steel", 0.8), Matrix.Rotation(-t - 0.5, 4, "Z"))
        bolt((0.45 * math.sin(t), 0.45 * math.cos(t), 0.013), (0, 0, -1), 0.014, 0.007)
    bolt((0, 0, 0.007), (0, 0, -1), 0.035, 0.010)

    # The shell: pressed side, a raised cream band, a round shoulder and a crown, cut into six panels.
    lathe([(0.533, 0.092, BLUE, "paint", 0.6), (0.539, 0.098, BLUE, "paint", 1.0), (0.5385, 0.112, BLUE, "paint", 0.0), (0.534, 0.160, BLUE, "paint", 0.0), (0.533, 0.167, BLUE, "paint", 0.5)], seams=True)
    lathe([(0.531, 0.166, CREAM, "paint", 0.3), (0.540, 0.169, CREAM, "paint", 1.0), (0.5405, 0.180, CREAM, "paint", 0.0), (0.538, 0.191, CREAM, "paint", 0.9), (0.526, 0.196, CREAM, "paint", 0.2)])
    shoulder = [(0.527, 0.194, 0.4), (0.523, 0.206, 0.1), (0.510, 0.224, 0.0), (0.488, 0.241, 0.1), (0.462, 0.252, 0.55), (0.448, 0.256, 0.1),
                (0.375, 0.270, 0.0), (0.302, 0.281, 0.2), (0.292, 0.281, 0.8)]
    lathe([(r, z, BLUE, "paint", e) for r, z, e in shoulder], seams=True)
    # A cream ring clamps the panels, and the hatch sits in it.
    lathe([(0.308, 0.277, CREAM, "paint", 0.3), (0.304, 0.289, CREAM, "paint", 0.9), (0.288, 0.292, CREAM, "paint", 0.0), (0.270, 0.292, CREAM, "paint", 0.7), (0.266, 0.284, GUN, "steel", 0.0)])
    lathe([(0.262, 0.280, DARK, "paint", 0.0), (0.257, 0.291, DARK, "paint", 1.0), (0.243, 0.296, DARK, "paint", 0.5), (0.215, 0.297, DARK, "paint", 0.0), (0.0, 0.300, DARK, "paint", 0.0)])
    for s in SEAMS:      # bolts either side of every seam
        for side in (-1, 1):
            for r, z, n in ((0.415, 0.2625, (0.18, 1)), (0.325, 0.2775, (0.15, 1)), (0.5365, 0.135, (1, 0.1))):
                t = s + side * 0.032 / r
                bolt((r * math.sin(t), r * math.cos(t), z), (n[0] * math.sin(t), n[0] * math.cos(t), n[1]))
    for k in range(4):   # hatch screws
        t = math.pi / 4 + k * math.pi / 2
        bolt((0.225 * math.sin(t), 0.225 * math.cos(t), 0.2965), (0, 0, 1), 0.012, 0.005)
    # Louvres in the front half of the hatch, with a cream plate beside them; the status light in a steel bezel behind.
    for k in range(0 if far else 5):
        y = 0.050 + k * 0.032
        box(0.0, y, 0.303, 0.23 - 0.012 * k, 0.026, 0.004, c4(DARK, "paint", 0.2), Matrix.Rotation(math.radians(24), 4, "X"))
    lathe_at = len(bm.verts)
    lathe([(0.036, 0.299, STEEL, "steel", 0.2), (0.034, 0.309, STEEL, "steel", 1.0), (0.024, 0.309, STEEL, "steel", 0.4)], segs=16)
    lathe([(0.025, 0.306, LED, "led", 0), (0.014, 0.313, LED, "led", 0), (0.0, 0.315, LED, "led", 0)], segs=16)
    bm.verts.ensure_lookup_table()
    for v in bm.verts[lathe_at:]: v.co.y -= 0.075
    # A grab rail of bent steel tube over the left side, to carry it by.
    rail = [(-0.335, -0.150, 0.270), (-0.335, -0.150, 0.330), (-0.328, -0.125, 0.352), (-0.328, 0.125, 0.352), (-0.335, 0.150, 0.330), (-0.335, 0.150, 0.270)]
    rail = [Vector(p) for p in rail]; hoops = []
    for i, p in enumerate(rail):
        d = (rail[min(i + 1, len(rail) - 1)] - rail[max(i - 1, 0)]).normalized(); u = Vector((1, 0, 0)); w = d.cross(u).normalized(); u = w.cross(d)
        hoops.append([bm.verts.new(p + 0.0125 * (u * math.cos(k * math.pi / 4) + w * math.sin(k * math.pi / 4))) for k in range(8)])
        paint(hoops[-1], c4(STEEL, "steel", 0.45))
    for lo, hi in zip(hoops, hoops[1:]):
        for k in range(8): bm.faces.new((lo[k], lo[(k + 1) % 8], hi[(k + 1) % 8], hi[k]))
    for y in (-0.150, 0.150): rod((-0.335, y, 0.268), (-0.335, y, 0.284), 0.026, 0.022, c4(GUN, "steel", 0.6), 10)

    # The blower's spout at the back, where the wool flies out: a rolled lip, a clamp, dark inside.
    a, b = Vector((0.0, -0.30, 0.215)), Vector((0.0, -0.53, 0.365)); d = (b - a).normalized()
    rod(a, b, 0.090, 0.077, c4(DARK, "paint", 0.12), 20, caps=False)
    rod(a + d * 0.105, a + d * 0.125, 0.0905, 0.0895, c4(STEEL, "steel", 0.6), 20)
    rod(b - d * 0.012, b + d * 0.010, 0.089, 0.089, c4(GUN, "steel", 0.9), 20, caps=False)
    back = b + d * 0.010; q = d.to_track_quat("Z", "Y").to_matrix()
    def ring(r, at, c):
        vs = [bm.verts.new(at + q @ Vector((r * math.cos(k * math.pi / 10), r * math.sin(k * math.pi / 10), 0))) for k in range(20)]
        paint(vs, c); return vs
    under = ring(0.089, b - d * 0.012, c4(GUN, "steel", 0.4)); neck = ring(0.076, b - d * 0.012, c4(GUN, "steel", 0.1))
    outer, inner = ring(0.089, back, c4(GUN, "steel", 1.0)), ring(0.069, back, c4(GUN, "steel", 1.0))
    mouth, deep = ring(0.068, back, c4((0.03, 0.03, 0.03), "rubber")), ring(0.055, back - d * 0.09, c4((0.01, 0.01, 0.01), "rubber"))
    for x, y in ((neck, under), (outer, inner), (mouth, deep)):
        for k in range(20): bm.faces.new((x[k], x[(k + 1) % 20], y[(k + 1) % 20], y[k]))
    bm.faces.new(deep)

    # A whip antenna with a warning lamp, to find it by over the wool.
    rod((0.30, -0.22, 0.262), (0.30, -0.22, 0.278), 0.042, 0.040, c4(GUN, "steel", 0.7), 14)
    rod((0.30, -0.22, 0.275), (0.30, -0.22, 0.325), 0.026, 0.016, c4(RUBBER, "rubber", 0.4), 12)
    rod((0.30, -0.22, 0.32), (0.30, -0.24, 1.26), 0.011, 0.007, c4(STEEL, "steel", 0.3), 8)
    rod((0.30, -0.24, 1.225), (0.30, -0.24, 1.250), 0.022, 0.030, c4(RUBBER, "rubber", 0.4), 10)
    res = bmesh.ops.create_uvsphere(bm, u_segments=8 if far else 12, v_segments=5 if far else 7, radius=0.048, matrix=Matrix.Translation((0.30, -0.24, 1.29)))
    paint(res["verts"], c4(LAMP, "lamp"))

    # The shearing head across the front: a bolted bar under the nose, teeth reaching forward, the cutter over them.
    box(0.0, 0.500, 0.040, 0.78, 0.085, 0.024, c4(GUN, "steel", 0.35))
    box(0.0, 0.535, 0.056, 0.74, 0.030, 0.010, c4(STEEL, "steel", 0.8))
    for x in (-0.34, -0.17, 0.0, 0.17, 0.34): bolt((x, 0.535, 0.060), (0, 0, 1), 0.012, 0.007)
    if far: box(0.0, 0.572, 0.034, 0.74, 0.075, 0.008, c4(GUN, "steel", 0.5))   # the teeth run together
    for k in range(0 if far else 25):
        x = -0.36 + k * 0.03
        lo = [bm.verts.new(p) for p in ((x + 0.0085, 0.535, 0.030), (x - 0.0085, 0.535, 0.030), (x - 0.0085, 0.535, 0.044), (x + 0.0085, 0.535, 0.044))]
        hi = [bm.verts.new(p) for p in ((x + 0.003, 0.612, 0.026), (x - 0.003, 0.612, 0.026), (x - 0.003, 0.612, 0.032), (x + 0.003, 0.612, 0.032))]
        paint(lo, c4(STEEL, "steel", 0.4)); paint(hi, c4(STEEL, "steel", 1.0)); bm.faces.new(hi)
        for j in range(4): bm.faces.new((lo[j], lo[(j + 1) % 4], hi[(j + 1) % 4], hi[j]))
    # Wheels just showing at the sides.
    for sx in (-1, 1):
        for r, x0, x1, c in ((0.062, 0.49, 0.562, c4(RUBBER, "rubber", 0.5)), (0.030, 0.55, 0.567, c4(STEEL, "steel", 0.7))):
            rod((sx * x0, 0, 0.062), (sx * x1, 0, 0.062), r, r * 0.96, c, 18)

    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if e.calc_face_angle(0) > math.radians(38)])
    bm.verts.index_update()
    pos, nor, cols = [], [], []
    for v in bm.verts:
        n = Vector()
        for f in v.link_faces: n += f.normal * f.calc_area()   # by area: big faces stay flat, bevels catch the light
        pos.append(tuple(v.co)); nor.append(tuple(n.normalized() if n.length > 0 else Vector((0, 0, 1)))); cols.append(tuple(v[col]))
    tris = [tuple(v.index for v in f.verts) for f in bm.faces]
    nv, nt = meshbytes.write_raw(os.path.join(out, "BaaBotFar.bytes" if far else "BaaBot.bytes"), pos, nor, cols, tris)
    print(f"[bots] BaaBot{'Far' if far else ''}: {nv} verts, {nt} tris")
    return pos, cols, tris

if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build(out); build(out, far=True)

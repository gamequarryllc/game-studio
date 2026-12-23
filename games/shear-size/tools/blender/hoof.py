"""Builds the giant cloven hoof for Shear Size (world art direction v1, section 1).

Run headless:  blender --background --factory-startup --python hoof.py -- <out.bytes>
Blender axes: +X toward the toe, +Y to the sheep's left, +Z up; metres.

Two claws, 5.2 m long at the ground and 1.5 m high at the front, matched to photographs: each a
low wedge of horn on a D-shaped sole, leaning back at 42 degrees at the toe, with a coronet
sloping down to the heel. Above the coronet the two digits close into one pastern. Its short
hair is a skin with hairs drawn on it by the shader, under overlapping cards of about a dozen
hairs each that lie down the leg like shingles and lap over the top of the horn.

Vertex colour, by the byte in B (Hoof.shader unpacks it per vertex, so nothing here is blended):
  B 0        horn: R height up the wall (0 sole, 1 coronet), G cleft cavity, A way round the wall / ROUND
  B 255      hairy skin: R way round the digit / ROUND, G cleft, A metres up from the coronet / UP
  B 100-107  hair card (110-117 one that laps over the horn): bit 0 the side of the card, bits 1-2 thirds of the way root to tip;
             R a second random number, G cleft, A the card's random number
  (B 120-129 are the locks of wool that World/HoofWool.cs adds. It finds the skin by B 255, NU + 1 rows a claw.)
"""
import math, os, random, sys
import bpy, bmesh
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
from mathutils import Vector, Matrix

LEN, WIDE = 5.2, 1.92
HEEL, FRONT = 0.62, 1.50         # height of the coronet at the heel and at the toe side
LEAN, HEEL_LEAN, TAPER = 1.66, 0.10, 0.17
NV, NU = 26, 26                  # rings up the horn, and along the digit
ROUND, UP = 10.0, 9.0            # metres one byte spans, round the digit and up it (Hoof.shader has them too)
RIM, COAT = 420, 1000            # hair cards per claw: lapping over the horn, and up the pastern

def smooth(a, b, x):
    x = min(1.0, max(0.0, (x - a) / (b - a)))
    return x * x * (3.0 - 2.0 * x)

def coronet(t): return HEEL + (FRONT - HEEL) * smooth(-0.15, 1.05, t) ** 0.9

def outline():
    """(t along the claw 0 heel..1 toe, distance out from the cleft side) once round the sole."""
    pts = []
    for i in range(37):                                             # the outer wall, heel to toe
        t = 0.5 - 0.5 * math.cos(math.pi * i / 36)
        heel = math.sqrt(max(0.0, 1 - max(0.0, 1 - t / 0.34) ** 2))
        toe = max(0.0, 1 - max(0.0, (t - 0.34) / 0.66) ** 2.3) ** 0.66
        pts.append((t, max(0.10, WIDE * (0.22 + 0.78 * heel) * toe)))
    for i in range(1, 14):                                          # back along the cleft
        t = 1 - i / 14
        pts.append((t, 0.10 * smooth(0.0, 0.12, min(t, 1 - t) * -1 + 0.12)))
    return pts

def wall(t, out, v):
    """A point on the horn wall, v 0 at the sole to 1 at the coronet."""
    x0, x1 = HEEL_LEAN * v, LEN - LEAN * v
    gap = 0.07 + 0.42 * smooth(0.35, 1.0, t) * (1 - 0.35 * v)       # the cleft opens at the toe
    full = 0.055 * math.sin(math.pi * min(1.0, v * 1.05)) * smooth(0.1, 0.8, out)      # a full, rounded wall
    return Vector((x0 + (x1 - x0) * t + 0.10 * math.sin(math.pi * v) * smooth(0.6, 1.0, t), gap + out * (1 - TAPER * v) + full, v * coronet(t)))

def digit(p0, mid, u):
    """The hairy pastern: swells softly over the coronet, draws in, and runs back up into the leg."""
    d = p0 - mid
    away = Vector((d.x, d.y * 1.4, 0)).normalized()
    a = math.atan2(d.y / 1.0, d.x / 1.7)
    # Up the leg the ridge of each digit moves to the middle, so that the cleft closes into one pastern.
    end = Vector((-3.4, 1.85 * math.sin(a), 2.30 + 2.10 * math.cos(a)))
    start = p0 + away * 0.02 + Vector((0, 0, -0.04))
    # The front comes up at the slope of the hoof, then bends back; the heel rests on the grass.
    c1 = start + Vector((-1.35 - 0.55 * math.cos(a), -0.16 * math.sin(a) - 0.40 * p0.y * max(0.0, math.cos(a)), 0.62 + 0.78 * math.cos(a)))
    c2 = end + Vector((2.0, -0.12 * math.sin(a), 0.10))
    w = 1 - u
    p = start * w ** 3 + c1 * 3 * w * w * u + c2 * 3 * w * u * u + end * u ** 3
    p += away * 0.035 * math.sin(math.pi * min(1.0, u * 4.5)) ** 1.0
    p.y = max(p.y, -0.06); p.z = max(p.z, 0.03)
    return p, away

def shade(p, out, up):
    """How deep in the cleft the hairy skin is, for a point, the way it faces and metres above the coronet."""
    return 0.85 * max(smooth(0.60, 0.05, p.y), 0.8 * smooth(0.05, 0.60, -out.y)) * (1 - smooth(2.2, 6.0, up))

def main(out_path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rng = random.Random(9)
    bm = bmesh.new(); colours = []; cards = []
    def vert(p, c): colours.append(c); return bm.verts.new(p)
    def skin(rows, side):
        n = len(rows[0])
        for a, b in zip(rows, rows[1:]):
            for j in range(n):
                k = (j + 1) % n
                f = (a[j], a[k], b[k], b[j])
                bm.faces.new(f[::-1] if side > 0 else f)       # facing outward
    pts = outline(); n = len(pts)
    for side in (1, -1):
        S = lambda p: Vector((p.x, p.y * side, p.z))
        # The horn: smooth, with a few shallow growth rings and a worn edge.
        foot = [wall(t, o, 0.5) for t, o in pts]; way = [0.0]                        # the fibres of the horn run straight down from here
        for p, q in zip(foot, foot[1:]): way.append(way[-1] + (q - p).length)
        rows = []
        for r in range(NV + 1):
            v = r / NV; row = []
            for (t, o), along in zip(pts, way):
                p = wall(t, o, v)
                away = (wall(t, o + 0.1, v) - p).normalized() if o > 0.2 else Vector((0, 0, 0))
                p += away * 0.007 * math.sin(v * 38 + 1.1 * math.sin(p.x + side))
                if v < 0.12: p += away * -0.10 * (1 - v / 0.12) * max(0.0, math.sin(p.x * 3.7 + side) * math.sin(p.x * 1.7 + 1.7 + side * 2))
                inner = 1.0 if o < 0.2 else smooth(0.75, 0.0, p.y - 0.15) * 0.6
                row.append(vert(S(p), (v, inner * (1 - 0.35 * v), 0.0, along / ROUND)))
            rows.append(row)
        skin(rows, side)
        ring = [wall(t, o, 1.0) for t, o in pts]
        mid = sum(ring, Vector()) / n
        rows = []; walk = [0.0]
        for p, q in zip(ring, ring[1:]): walk.append(walk[-1] + (q - p).length)
        climb = [0.0] * n; last = None
        for r in range(NU + 1):
            u = r / NU; row = []; now = [digit(p0, mid, u)[0] for p0 in ring]
            if last: climb = [c + (p - q).length for c, p, q in zip(climb, now, last)]
            last = now
            for j, p in enumerate(now):
                away = (now[(j + 1) % n] - now[j - 1]).cross(Vector((-1, 0, 0.6))).normalized()
                if away.dot(p - sum(now, Vector()) / n) < 0: away = -away
                cleft = shade(p, away, climb[j])
                row.append(vert(S(p), (walk[j] / ROUND, cleft, 1.0, climb[j] / UP)))
            rows.append(row)
        skin(rows, side)

        def surface(q, s):
            """The skin s metres above (or, negative, below) the coronet at ring position q."""
            q %= n; i = int(q); f = q - i; j = (i + 1) % n
            t = pts[i][0] * (1 - f) + pts[j][0] * f; o = pts[i][1] * (1 - f) + pts[j][1] * f
            top = wall(t, o, 1.0)
            if s < 0: return wall(t, o, max(0.0, 1.0 + s / max(0.8, coronet(t))))
            a, gone = digit(top, mid, 0.0)[0], 0.0
            for k in range(1, 41):
                b = digit(top, mid, k / 40)[0]; d = (b - a).length
                if gone + d >= s: return a.lerp(b, (s - gone) / max(d, 1e-6))
                a = b; gone += d
            return None
        def outward(q, s):
            e = 0.12
            p = [surface(q - e, s), surface(q + e, s), surface(q, max(0.02, s - 0.05) if s >= 0 else s - 0.05), surface(q, s + 0.05)]
            if None in p: return None
            d = (p[3] - p[2]).cross(p[1] - p[0])
            return d.normalized() if d.length > 1e-7 else None

        # Even over the skin: ring positions by metres walked, not by point number.
        ways = [j for j in range(n) for _ in range(max(1, round(60 * (ring[(j + 1) % n] - ring[j]).length)))]
        outer = [j for j in ways if j < 41 or j > 45]
        def card(q, root, long, wide, lift, rim=0):
            """One card of hairs, root to tip down the leg, over the skin; None where it would be hidden."""
            bend = 0.55 * math.sin(root * 1.7 + q * 0.35 + side) + rng.gauss(0, 0.45)      # the coat's slow waves
            roll = rng.gauss(0, 0.09); path = []
            for m in range(4):
                h = m / 3
                at = (q + bend * h * h * long, root - long * h)
                p, d = surface(*at), outward(*at)
                if p is None or d is None or p.z < 0.10 or p.y < (0.02 if rim else 0.12) or (not rim and d.y < -0.80): return
                path.append((p, d))
            down = [(path[min(3, m + 1)][0] - path[max(0, m - 1)][0]).normalized() for m in range(4)]
            r2, tone = rng.random(), rng.random()
            cv = []
            for m, ((p, d), t) in enumerate(zip(path, down)):
                h = m / 3; across = t.cross(d).normalized()
                up = (-0.012, 0.75 * lift, lift, 0.8 * lift)[m]                      # rooted in the skin, lying on the hairs below
                half = wide * 0.5 * (0.85, 1.0, 0.92, 0.70)[m]
                cl = shade(p, d, root - long * h)
                for e in (0, 1):
                    x = (2 * e - 1) * half
                    cv.append((S(p + across * x + d * (up + x * roll - x * x * 0.8)), S((d + across * (2 * e - 1) * 0.25).normalized()), (r2, cl, (100.5 + 10 * rim + e + 2 * m) / 255, tone)))
            cards.append((root, side, cv))
        for k in range(RIM):
            root = rng.uniform(0.10, 0.60)
            card(rng.choice(ways) + rng.random(), root, root + rng.uniform(0.16, 0.34) + 0.12 * rng.random() ** 3, rng.uniform(0.11, 0.18), rng.uniform(0.012, 0.035), 1)
        for k in range(COAT):
            root = 0.45 + 6.2 * rng.random() ** 1.15
            card(rng.choice(outer) + rng.random(), root, rng.uniform(0.45, 0.85), rng.uniform(0.14, 0.24), rng.uniform(0.015, 0.045))
    me = bpy.data.meshes.new("Hoof"); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("Hoof", me); bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    # Into world metres: heel 2.6 m behind the hoof centre (115, 45), toe 6 degrees toward camp.
    ob.matrix_world = Matrix.Translation((112.4, 45.0, 0.0)) @ Matrix.Rotation(math.radians(6), 4, "Z")
    bpy.context.view_layer.update()
    write(ob, colours, cards, out_path)

def write(ob, colours, cards, out_path):
    """Cards first and the highest rows first (they lie on the rows below), then skin, then horn:
    front to back, so the depth test drops most of what is covered."""
    M = ob.matrix_world; R = M.to_3x3()
    bm = bmesh.new(); bm.from_mesh(ob.data); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.normal_update()
    pos, nrm, col, tris = [], [], [], []
    for root, side, cv in sorted(cards, key=lambda c: -c[0]):
        o = len(pos)
        for p, d, c in cv: pos.append(M @ p); nrm.append(R @ d); col.append(c)
        for m in range(0, 6, 2):
            for t in ((o + m, o + m + 1, o + m + 3), (o + m, o + m + 3, o + m + 2)):
                a, b, c = (pos[i] for i in t)
                tris.append(t if (b - a).cross(c - a).dot(nrm[t[0]]) > 0 else (t[0], t[2], t[1]))
    hair, o = len(tris), len(pos)
    for v, c in zip(bm.verts, colours): pos.append(M @ v.co); nrm.append((R @ v.normal).normalized()); col.append(c)
    tris += sorted((tuple(o + v.index for v in f.verts) for f in bm.faces), key=lambda t: -col[t[0]][2])
    bm.free()
    nv, nt = meshbytes.write_raw(out_path, pos, nrm, col, tris)
    print(f"[hoof] {nv} verts, {nt} tris, {hair} of them in {len(cards)} hair cards, bounds {[round(c, 2) for c in ob.dimensions]}")

if __name__ == "__main__":
    main(sys.argv[-1] if sys.argv[-1].endswith(".bytes") else "/tmp/Hoof.bytes")

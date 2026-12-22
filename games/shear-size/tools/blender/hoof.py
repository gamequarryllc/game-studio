"""Builds the giant cloven hoof for Shear Size (world art direction v1, section 1).

Run headless:  blender --background --factory-startup --python hoof.py -- <out.bytes>
Blender axes: +X toward the toe, +Y to the sheep's left, +Z up; metres.

Two claws, 5.2 m long at the ground and 1.5 m high at the front, matched to photographs: each a
low wedge of horn on a D-shaped sole, leaning back at 42 degrees at the toe, with a coronet
sloping down to the heel. The leg's short hair runs straight down onto it, lying flat and
ending in a close, uneven line; at its upper end it thins into the wool of the leg.

Vertex colour: R height up the horn wall (0 sole, 1 coronet; on hair 1 = black hair, 0 = the leg's wool), G cleft cavity,
B 1 on hair, A a random tone for the hair locks.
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
LONG = 4.2                       # rough length of the hairy digit, metres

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
    end = Vector((-3.4, 0.60 + 1.25 * math.sin(a), 2.30 + 2.10 * math.cos(a)))
    start = p0 + away * 0.02 + Vector((0, 0, -0.04))
    # The front comes up at the slope of the hoof, then bends back; the heel rests on the grass.
    c1 = start + Vector((-1.35 - 0.55 * math.cos(a), -0.16 * math.sin(a), 0.62 + 0.78 * math.cos(a)))
    c2 = end + Vector((2.0, -0.12 * math.sin(a), 0.10))
    w = 1 - u
    p = start * w ** 3 + c1 * 3 * w * w * u + c2 * 3 * w * u * u + end * u ** 3
    p += away * 0.035 * math.sin(math.pi * min(1.0, u * 4.5)) ** 1.0
    p.y = max(p.y, -0.25); p.z = max(p.z, 0.03)
    return p, away

def main(out_path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rng = random.Random(9)
    bm = bmesh.new(); colours = []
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
        rows = []
        for r in range(NV + 1):
            v = r / NV; row = []
            for t, o in pts:
                p = wall(t, o, v)
                away = (wall(t, o + 0.1, v) - p).normalized() if o > 0.2 else Vector((0, 0, 0))
                p += away * 0.007 * math.sin(v * 38 + 1.1 * math.sin(p.x + side))
                if v < 0.12: p += away * -0.10 * (1 - v / 0.12) * max(0.0, math.sin(p.x * 3.7 + side) * math.sin(p.x * 1.7 + 1.7 + side * 2))
                inner = 1.0 if o < 0.2 else smooth(0.75, 0.0, p.y - 0.15) * 0.6
                row.append(vert(S(p), (v, inner * (1 - 0.35 * v), 0.0, 0.5)))
            rows.append(row)
        skin(rows, side)
        ring = [wall(t, o, 1.0) for t, o in pts]
        mid = sum(ring, Vector()) / n
        rows = []
        for r in range(NU + 1):
            u = r / NU; row = []
            for p0 in ring:
                p, away = digit(p0, mid, u)
                cleft = smooth(0.55, 0.0, p.y) * (1 - 0.8 * smooth(0.1, 0.6, u))
                row.append(vert(S(p), (1.0 - smooth(0.62, 0.95, u), cleft, 1.0, 0.18)))
            rows.append(row)
        skin(rows, side)
        # Short hair lying flat: each lock follows the skin down the pastern and laps over the
        # top of the horn in soft points.
        def along(i, f, s):
            """A point s metres above (or, negative, below) the coronet, and the way out."""
            t = pts[i][0] * (1 - f) + pts[i + 1][0] * f; o = pts[i][1] * (1 - f) + pts[i + 1][1] * f
            if s >= 0: return digit(wall(t, o, 1.0), mid, min(1.0, s / LONG))
            p = wall(t, o, max(0.0, 1.0 + s / max(0.8, coronet(t)))); d = wall(t, o, 1.0) - mid
            return p, Vector((d.x, d.y * 1.4, 0)).normalized()
        for k in range(2900):
            q = rng.random() * 35.9; i = int(q); f = q - i
            rim = k < 1150
            s = rng.uniform(0.04, 0.42) if rim else rng.uniform(0.25, LONG * 0.96)
            long = s + rng.uniform(-0.06, 0.05) + 0.06 * rng.random() ** 4 if rim else rng.uniform(0.40, 0.85)
            w = rng.uniform(0.020, 0.036) * (1.0 if rim else 1.45)
            drift = rng.gauss(0, 0.35)
            tone = rng.random(); path = []
            for m in (0.0, 0.5, 1.0):
                fi = min(35.99, max(0.0, q + drift * m)); i = int(fi)
                p, away = along(i, fi - i, s - long * m)
                path.append(p + away * (0.010 + (0.012 if rim else 0.030) * math.sin(math.pi * (0.15 + 0.6 * m))))
            down = (path[2] - path[0]).normalized(); across = down.cross(away).normalized()
            cl = smooth(0.4, 0.0, path[1].y) * 0.7
            fur = 1.0 - smooth(0.35, 1.0, s / LONG) * rng.uniform(0.35, 1.0)
            shade = lambda h: (fur, cl, 1.0, min(1.0, max(0.0, tone * 0.75 + h)))
            q5 = [vert(S(path[0] - across * w * 0.6), shade(0.0)), vert(S(path[0] + across * w * 0.6), shade(0.0)),
                  vert(S(path[1] + across * w), shade(0.10)), vert(S(path[1] - across * w), shade(0.10)), vert(S(path[2]), shade(0.25))]
            for fc in ((0, 1, 2, 3), (3, 2, 4)):
                fa = [q5[m] for m in fc]; nrm = (fa[1].co - fa[0].co).cross(fa[2].co - fa[0].co)
                if nrm.dot(S(away)) < 0: fa = fa[::-1]
                bm.faces.new(fa)
    me = bpy.data.meshes.new("Hoof"); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new("Hoof", me); bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    # Into world metres: heel 2.6 m behind the hoof centre (115, 45), toe 6 degrees toward camp.
    ob.matrix_world = Matrix.Translation((112.4, 45.0, 0.0)) @ Matrix.Rotation(math.radians(6), 4, "Z")
    bpy.context.view_layer.update()
    order = iter(colours)
    nv, nt = meshbytes.write(ob, out_path, lambda p, n: next(order))
    print(f"[hoof] {nv} verts, {nt} tris, bounds {[round(c, 2) for c in ob.dimensions]}")

if __name__ == "__main__":
    main(sys.argv[-1] if sys.argv[-1].endswith(".bytes") else "/tmp/Hoof.bytes")

"""Builds the giant cloven hoof for Shear Size (world art direction v1, section 1).

Run headless:  blender --background --factory-startup --python hoof.py -- <out.bytes>
Blender axes: +X toward the toe, +Y to the sheep's left, +Z up; metres.

Two claws, 5.4 m long at the ground and 3 m high at the front. Each is a horn wall on a
D-shaped sole, flat along the cleft, that leans back at 50 degrees at the toe and ends at a
coronet sloping down to the heel. Above the coronet a hairy digit grows out of each claw;
the two run together, back and up into the wool of the leg. Locks of hair hang from the
coronet over the top of the horn.

Vertex colour: R height up the horn wall (0 sole, 1 coronet; 1 on hair), G cleft cavity,
B 1 on hair, A a random tone for the hair locks. Hoof.shader repeats wall() backwards to
find which line down the wall a point is on: keep the two in step.
"""
import math, os, random, sys
import bpy, bmesh
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
from mathutils import Vector, Matrix

LEN, WIDE = 5.4, 2.45
HEEL, FRONT = 1.45, 3.0          # height of the coronet at the heel and at the toe side
LEAN, HEEL_LEAN, TAPER = 2.5, 0.15, 0.16
NV, NU = 40, 16                  # rings up the horn, and along the digit

def smooth(a, b, x):
    x = min(1.0, max(0.0, (x - a) / (b - a)))
    return x * x * (3.0 - 2.0 * x)

def coronet(t): return HEEL + (FRONT - HEEL) * smooth(-0.1, 1.0, t)

def outline():
    """(t along the claw 0 heel..1 toe, distance out from the cleft side) once round the sole."""
    pts = []
    for i in range(37):                                             # the outer wall, heel to toe
        t = 0.5 - 0.5 * math.cos(math.pi * i / 36)
        heel = math.sqrt(max(0.0, 1 - max(0.0, 1 - t / 0.26) ** 2))
        toe = max(0.0, 1 - max(0.0, (t - 0.36) / 0.64) ** 2.1) ** 0.72
        pts.append((t, max(0.10, WIDE * (0.30 + 0.70 * heel) * toe)))
    for i in range(1, 14):                                          # back along the cleft
        t = 1 - i / 14
        pts.append((t, 0.10 * smooth(0.0, 0.12, min(t, 1 - t) * -1 + 0.12)))
    return pts

def wall(t, out, v):
    """A point on the horn wall, v 0 at the sole to 1 at the coronet."""
    x0, x1 = HEEL_LEAN * v, LEN - LEAN * v
    gap = 0.10 + 0.30 * smooth(0.45, 1.0, t) * (1 - 0.5 * v)        # the cleft opens at the toe
    flare = 0.07 * (1 - v) ** 4 * (1 if out > 0.2 else 0)
    return Vector((x0 + (x1 - x0) * t, gap + out * (1 - TAPER * v) + flare, v * coronet(t)))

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
        # The horn.
        rows = []
        for r in range(NV + 1):
            v = r / NV; row = []
            for t, o in pts:
                p = wall(t, o, v)
                away = (wall(t, o + 0.1, v) - p).normalized() if o > 0.2 else Vector((0, 0, 0))
                p += away * 0.011 * math.sin(p.z / 0.27 * 2 * math.pi + 1.3 * math.sin(p.x))      # growth rings
                if v < 0.16: p += away * -0.16 * (1 - v / 0.16) * max(0.0, math.sin(p.x * 5.3 + side) * math.sin(p.x * 2.1 + 1.7 + side * 2))  # chips
                inner = 1.0 if o < 0.2 else smooth(0.9, 0.0, p.y - 0.2) * 0.7
                row.append(vert(S(p), (v, inner * (1 - 0.35 * v), 0.0, 0.5)))
            rows.append(row)
        skin(rows, side)
        # The hairy digit: from a soft swelling over the coronet, back and up into the leg.
        ring = [wall(t, o, 1.0) for t, o in pts]
        mid = sum(ring, Vector()) / n
        rows = []
        for r in range(NU + 1):
            u = r / NU; row = []
            for (t, o), p0 in zip(pts, ring):
                d = p0 - mid
                away = Vector((d.x, d.y * 1.4, 0)).normalized()
                a = math.atan2(d.y / 1.05, d.x / 1.35)
                end = Vector((-3.4, 0.72 + 1.55 * math.sin(a), 2.75 + 1.75 * math.cos(a)))
                start = p0 + away * 0.045 + Vector((0, 0, -0.10))
                c1, c2 = start + Vector((-0.75, 0, 1.0)), end + Vector((1.9, 0, 0.25))
                w = 1 - u
                p = start * w ** 3 + c1 * 3 * w * w * u + c2 * 3 * w * u * u + end * u ** 3
                p += away * 0.05 * math.sin(math.pi * min(1.0, u * 3.2))
                cleft = smooth(0.7, 0.0, p.y) * (1 - 0.6 * u)
                row.append(vert(S(p), (1.0, cleft, 1.0, 0.5)))
            rows.append(row)
        skin(rows, side)
        # Locks hanging over the top of the horn, in three rows.
        for k in range(620):
            q = rng.random() * 36; i = int(q); f = q - i
            t = pts[i][0] * (1 - f) + pts[i + 1][0] * f; o = pts[i][1] * (1 - f) + pts[i + 1][1] * f
            top, low = wall(t, o, 1.0), wall(t, o, 0.86)
            along = (wall(min(1, t + 0.01), pts[i][1] * 0 + o, 1.0) - top)
            down = (low - top).normalized()
            d = top - mid; away = Vector((d.x, d.y * 1.4, 0)).normalized()
            across = down.cross(away).normalized()
            row = k % 3
            root = top + away * (0.045 + 0.022 * row) - down * (0.02 + 0.13 * row)
            long = rng.uniform(0.30, 0.85); w = rng.uniform(0.022, 0.050)
            lean = across * rng.gauss(0, 0.16)
            b = root + (down + away * 0.05 + lean) * long * 0.6
            tip = b + (down - away * 0.06 + lean * 1.6) * long * 0.4
            tone = rng.random()
            for back in (0, 1):
                q4 = [vert(S(x), (1.0, 0.0, 1.0, tone)) for x in (root - across * w, root + across * w, b + across * w * 0.7, b - across * w * 0.7, tip)]
                for fc in ((0, 1, 2, 3), (3, 2, 4)): bm.faces.new([q4[m] for m in (fc[::-1] if back else fc)])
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

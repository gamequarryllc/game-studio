"""Spiral horns for the sleeping sheep's head (Valais Blacknose: both ewes and rams carry
them). The curl is the strongest "sheep" cue in silhouette, from the meadow and on the icon.

Run headless:  python3 horns.py <out-dir>
Writes Horns.bytes in world metres, rooted at the poll in head.py's frame. Each horn is one
swept surface that rises, curls back and down past the ear and turns forward by the cheek,
tightening as it goes. Matched to photographs of rams: growth rings are real ridges, crowded
and crumpled at the root, pale tan with brown in the grooves, wearing smooth at the tip. Vertex colour RGB is the albedo (sRGB), A roughness.
"""
import math, os, sys
import bpy, bmesh
from mathutils import Vector, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
import head as H

PALE = Vector((0.73, 0.64, 0.545)); TAN = Vector((0.58, 0.47, 0.375)); GROOVE = Vector((0.27, 0.19, 0.135))
ROOT = Vector((0.45, 0.375, 0.31)); TIP = Vector((0.34, 0.27, 0.20))
RINGS, STEPS, SEGS = 88, 540, 17
TURN = 1.02                  # turns of the coil


def smooth(a, b, x):
    x = min(1.0, max(0.0, (x - a) / (b - a)))
    return x * x * (3.0 - 2.0 * x)


def centre_line(side, t):
    """Up out of the poll, back, down behind the ear, forward under the cheek, and out at the tip."""
    th = math.radians(38) + t * TURN * 2 * math.pi
    r = 9.3 - 3.3 * t
    out = 6.4 + 8.8 * smooth(0.0, 0.26, t) + 0.8 * t + 3.6 * smooth(0.60, 1.0, t)
    c = H.at(-2.0 + 1.6 * t, 0.0, 12.4)
    return c + (H.U * math.cos(th) * 1.05 + H.UP * math.sin(th)) * r + H.S * side * out


def horn(bm, cols, side):
    """A broad wrinkled band, as in the photographs: about a quarter as wide at the root as
    the head is long, flat on the outside, thinner toward the inside of the coil."""
    rows = []
    for i in range(STEPS + 1):
        t = i / STEPS
        p = centre_line(side, t)
        along = (centre_line(side, min(1.0, t + 0.004)) - centre_line(side, max(0.0, t - 0.004))).normalized()
        out = (H.S * side - along * along.dot(H.S * side)).normalized()
        up = along.cross(out)
        mid = H.at(-2.0 + 1.6 * t, 0.0, 12.4) - p
        if up.dot(mid) > 0: up = -up                              # always away from the middle of the coil
        wide = 4.5 * (1.0 - t) ** 0.62 * (1.0 - 0.42 * smooth(0.55, 1.0, t)) + 0.16
        if t > 0.985: wide *= math.sqrt(max(0.0, 1.0 - ((t - 0.985) / 0.015) ** 2)) * 0.9 + 0.1
        # Rings: uneven, crowded and crumpled at the root, fading out near the tip.
        base = (t ** 0.86) * RINGS + 0.9 * noise.noise(Vector((t * 11.0, side * 3.0, 7.0)))
        strength = (1.0 - smooth(0.50, 0.88, t)) * (0.75 + 0.5 * noise.noise(Vector((t * 23.0, 2.0, side))))
        crumple = 1.0 - smooth(0.05, 0.42, t)
        row = []
        for j in range(SEGS):
            a = 2.0 * math.pi * j / SEGS; ca, sa = math.cos(a), math.sin(a)
            # flat outside, a blunt keel along the outer rim, thin along the inner one
            x = math.copysign(abs(ca) ** 0.8, ca) * wide * 0.62 * (0.80 + 0.26 * sa) * (0.86 if ca > 0 else 1.0)
            y = math.copysign(abs(sa) ** 0.9, sa) * wide
            q = out * x + up * y
            n0 = q.normalized()
            k = base + 0.30 * noise.noise(n0 * 1.6 + Vector((t * 9.0, side * 5.0, 0.0))) + crumple * 0.55 * noise.noise(n0 * 4.0 + Vector((t * 30.0, 0, side)))
            f = k - math.floor(k)
            ridge = (f / 0.72) ** 1.3 if f < 0.72 else (1.0 - (f - 0.72) / 0.28) ** 0.7   # rolls over and drops into the groove
            fine = 0.5 + 0.5 * math.sin(k * 2 * math.pi * 3.0)
            amp = 0.21 * strength * (0.55 + 0.45 * max(0.0, sa)) * (1.0 + 0.5 * crumple) * (0.45 + 0.55 * wide / 4.3)
            v = bm.verts.new(p + q + n0 * (amp * (ridge - 0.55)))
            blotch = 0.5 + 0.5 * noise.noise(p * 0.22 + n0 * 1.2)
            streak = 0.5 + 0.5 * noise.noise(Vector((a * 5.0 * side, t * 7.0, 4.0)))
            c = PALE.lerp(TAN, min(1.0, 0.75 * blotch + 0.35 * streak))
            c = c.lerp(ROOT, 0.65 * (1.0 - smooth(0.0, 0.24, t))).lerp(TIP, smooth(0.72, 1.0, t) * 0.75)
            dark = strength * (1.0 - ridge) ** 1.5 * (0.6 + 0.6 * blotch)
            c = c.lerp(GROOVE, min(0.85, dark)) * (0.90 + 0.12 * fine * strength + 0.12 * streak)
            inner = smooth(0.1, -0.9, sa)
            c = c * (1.0 - 0.35 * inner)
            row.append(v); cols.append((c.x, c.y, c.z, 0.55))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for j in range(SEGS):
            bm.faces.new((a[j], a[(j + 1) % SEGS], b[(j + 1) % SEGS], b[j]))
    bm.faces.new(rows[-1])


def main(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bm, cols = bmesh.new(), []
    horn(bm, cols, 1); horn(bm, cols, -1)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new("Horns"); bm.to_mesh(me)
    ob = bpy.data.objects.new("Horns", me); bpy.context.collection.objects.link(ob)
    order = iter(cols)  # meshbytes asks for colours in vertex order
    nv, nt = meshbytes.write(ob, os.path.join(out, "Horns.bytes"), lambda p, n: next(order))
    print(f"[horns] {nv} verts, {nt} tris")


if __name__ == "__main__":
    main(sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp")

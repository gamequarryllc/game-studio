"""Spiral horns for the sleeping sheep's head (Valais Blacknose: both ewes and rams carry
them). The curl is the strongest "sheep" cue in silhouette, from the meadow and on the icon.

Run headless:  python3 horns.py <out-dir>
Writes Horns.bytes in world metres, rooted at the poll in head.py's frame. Each horn is one
swept surface that rises, curls back and down past the ear and turns forward by the cheek,
tightening as it goes. Growth rings are real ridges, crowded and uneven, ivory at the root
to grey-brown at the tip. Vertex colour RGB is the albedo (sRGB), A roughness.
"""
import math, os, sys
import bpy, bmesh
from mathutils import Vector, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
import head as H

IVORY = Vector((0.60, 0.545, 0.445))
BROWN = Vector((0.40, 0.355, 0.295))
TIP = Vector((0.20, 0.175, 0.150))
RINGS, STEPS, SEGS = 46, 230, 18


def centre_line(side, t):
    r0 = 6.0
    root = H.at(4.0, side * 7.0, 19.5)
    theta = t * 1.9 * math.pi
    rad = r0 * (1.0 - 0.5 * t)
    return root - H.U * r0 + (H.U * math.cos(theta) + H.UP * math.sin(theta)) * rad + H.S * side * (7.0 * t)


def horn(bm, cols, side):
    rows = []
    for i in range(STEPS + 1):
        t = i / STEPS
        p = centre_line(side, t)
        along = (centre_line(side, min(1.0, t + 0.004)) - centre_line(side, max(0.0, t - 0.004))).normalized()
        out = (H.S * side - along * along.dot(H.S * side)).normalized()
        up = along.cross(out)
        thick = 2.6 * (1.0 - 0.85 * t) + 0.25
        if t > 0.97: thick *= math.sqrt(max(0.0, 1.0 - ((t - 0.97) / 0.03) ** 2)) * 0.98 + 0.02
        row = []
        for j in range(SEGS):
            a = 2.0 * math.pi * j / SEGS
            d = out * math.cos(a) + up * math.sin(a)
            # Rings lean and wander a little round the horn, and are unevenly spaced.
            wander = noise.noise(d * 0.8 + Vector((t * 9.0, side * 5.0, 0.0)))
            k = (t ** 0.9) * RINGS + 0.35 * wander + 0.7 * noise.noise(Vector((t * 14.0, side * 3.0, 7.0)))
            f = k - math.floor(k)
            ridge = (1.0 - abs(2.0 * f - 1.0)) ** 0.7                # 0 in the groove, 1 on the ridge
            strength = 1.0 - max(0.0, t - 0.72) / 0.28               # the tip is worn smooth
            keel = 1.0 + 0.07 * math.cos(3.0 * a)                    # rounded triangle, like real horn
            v = bm.verts.new(p + d * thick * keel * (1.0 + 0.055 * (ridge - 0.6) * strength))
            tone = 0.5 + 0.5 * noise.noise(p * 0.35 + d * 1.5)
            mix = min(1.0, max(0.0, t * 0.95 + 0.35 * (tone - 0.5)))
            c = IVORY.lerp(BROWN, min(1.0, mix * 1.35)).lerp(TIP, max(0.0, min(1.0, (t - 0.74) / 0.2)))
            c = c * (1.0 - 0.34 * (1.0 - ridge) ** 1.5 * strength) * (0.90 + 0.18 * tone)
            row.append(v); cols.append((c.x, c.y, c.z, 0.62))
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

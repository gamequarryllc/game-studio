"""Spiral horns for the sleeping sheep's head (Valais Blacknose: both ewes and rams carry
them). The curl is the strongest "sheep" cue in silhouette, from the meadow and on the icon.

Run headless:  python3 horns.py <out-dir>
Writes Horns.bytes in world metres, rooted at the poll in head.py's frame. Each horn is one
swept surface that rises, curls back and down past the ear and turns forward by the cheek,
tightening as it goes. Matched to photographs of rams: growth rings are real ridges, crowded
and crumpled at the root, uneven in width and depth, pale tan with brown in the grooves, wearing smooth at the tip. Vertex colour RGB is the albedo (sRGB), A roughness.
"""
import bisect, math, os, random, sys
import bpy, bmesh
from mathutils import Vector, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
import head as H

PALE = Vector((0.66, 0.59, 0.50)); TAN = Vector((0.50, 0.41, 0.32)); GROOVE = Vector((0.27, 0.195, 0.14))
ROOT = Vector((0.45, 0.375, 0.31)); TIP = Vector((0.34, 0.27, 0.20))
SEGS = 17
TURN = 0.73                  # turns of the coil


def smooth(a, b, x):
    x = min(1.0, max(0.0, (x - a) / (b - a)))
    return x * x * (3.0 - 2.0 * x)


def centre_line(side, t):
    """Up out of the poll, back, down behind the ear, and forward to a tip beside the cheek."""
    th = math.radians(38) + t * TURN * 2 * math.pi
    r = 9.3 - 3.3 * t
    out = 6.4 + 8.8 * smooth(0.0, 0.26, t) - 0.6 * t + 1.6 * smooth(0.80, 1.0, t)
    c = H.at(-2.0 + 1.6 * t, 0.0, 12.4)
    return c + (H.U * math.cos(th) * 1.05 + H.UP * math.sin(th)) * r + H.S * side * out


def rings(side):
    """Growth rings from root to tip as (start, end, depth): no two alike. Good years are broad and
    deep, lean ones come as a few shallow rings crowded together, and the old horn near the tip is worn smooth."""
    rng = random.Random(29 if side > 0 else 54)
    out, t, lean = [], 0.0, 0
    while t < 1.0:
        if lean == 0 and rng.random() < 0.22: lean = rng.randint(2, 4)
        if lean: wide, deep, lean = rng.uniform(0.006, 0.010), rng.uniform(0.25, 0.65), lean - 1
        else: wide, deep = rng.uniform(0.009, 0.021), rng.uniform(0.5, 1.4)
        wide *= 0.75 + 0.75 * t
        worn = (1.0 - smooth(0.34, 0.72, t)) ** 1.3 * (0.8 + 0.4 * rng.random())
        out.append((t, t + wide, deep * worn)); t += wide
    return out


def steps(table):
    """Rows of vertices along the horn: many across a deep ring, few on the smooth tip."""
    at = [0.0]
    for a, b, deep in table:
        n = max(2, min(10, round((b - a) / 0.0024))) if deep > 0.12 else 2
        at += [min(1.0, a + (b - a) * (k + 1) / n) for k in range(n)]
    return sorted(set(x for x in at if x < 0.985)) + [0.985, 0.990, 0.994, 0.997, 0.999, 1.0]


def horn(bm, cols, side):
    """A broad wrinkled band, as in the photographs: about a quarter as wide at the root as
    the head is long, flat on the outside, thinner toward the inside of the coil."""
    rows = []
    table = rings(side); starts = [r[0] for r in table]
    for t in steps(table):
        p = centre_line(side, t)
        along = (centre_line(side, min(1.0, t + 0.004)) - centre_line(side, max(0.0, t - 0.004))).normalized()
        out = (H.S * side - along * along.dot(H.S * side)).normalized()
        up = along.cross(out)
        mid = H.at(-2.0 + 1.6 * t, 0.0, 12.4) - p
        if up.dot(mid) > 0: up = -up                              # always away from the middle of the coil
        wide = 4.5 * (1.0 - t) ** 0.62 * (1.0 - 0.42 * smooth(0.55, 1.0, t)) + 0.16
        if t > 0.985: wide *= math.sqrt(max(0.0, 1.0 - ((t - 0.985) / 0.015) ** 2)) * 0.9 + 0.1
        crumple = 1.0 - smooth(0.05, 0.42, t)
        row = []
        for j in range(SEGS):
            a = 2.0 * math.pi * j / SEGS; ca, sa = math.cos(a), math.sin(a)
            # flat outside, a blunt keel along the outer rim, thin along the inner one
            x = math.copysign(abs(ca) ** 0.8, ca) * wide * 0.62 * (0.80 + 0.26 * sa) * (0.86 if ca > 0 else 1.0)
            y = math.copysign(abs(sa) ** 0.9, sa) * wide
            q = out * x + up * y
            n0 = q.normalized()
            # A ring is never quite square to the horn: it wanders as it goes round, and crumples at the root.
            u = t + 0.0085 * noise.noise(n0 * 1.1 + Vector((t * 9.0, side * 5.0, 0.0))) + 0.0065 * crumple * noise.noise(n0 * 3.4 + Vector((t * 26.0, 0, side)))
            r = min(len(table) - 1, max(0, bisect.bisect_right(starts, u) - 1)); a0, a1, strength = table[r]
            f = min(1.0, max(0.0, (u - a0) / (a1 - a0))); k = r + f
            ridge = (f / 0.70) ** 1.2 if f < 0.70 else max(0.0, 1.0 - (f - 0.70) / 0.30) ** 0.75   # rolls over and drops into the groove
            strength *= 0.72 + 0.75 * max(0.0, noise.noise(n0 * 0.9 + Vector((r * 1.7, side, 3.0))) + 0.35)   # fades in and out round the horn
            fine = 0.5 + 0.5 * math.sin(k * 2 * math.pi * 3.0)
            amp = 0.27 * strength * (0.55 + 0.45 * max(0.0, sa)) * (1.0 + 0.35 * crumple) * (0.45 + 0.55 * wide / 4.3)
            v = bm.verts.new(p + q + n0 * (amp * (ridge - 0.55)))
            blotch = 0.5 + 0.5 * noise.noise(p * 0.22 + n0 * 1.2)
            streak = 0.5 + 0.5 * noise.noise(Vector((a * 5.0 * side, t * 7.0, 4.0)))
            c = PALE.lerp(TAN, min(1.0, 0.75 * blotch + 0.35 * streak))
            c = c.lerp(ROOT, 0.65 * (1.0 - smooth(0.0, 0.24, t))).lerp(TIP, smooth(0.72, 1.0, t) * 0.75)
            dark = min(1.1, strength) * (1.0 - ridge) ** 2.4 * (0.45 + 0.6 * blotch)
            c = c.lerp(GROOVE, min(0.85, dark)) * (0.90 + 0.20 * fine * min(1.0, strength + 0.15) + 0.12 * streak)
            inner = smooth(0.1, -0.9, sa)
            c = c * (1.0 - 0.35 * inner)
            row.append(v); cols.append((c.x, c.y, c.z, 0.62 - 0.16 * smooth(0.45, 0.8, t)))   # the worn tip is polished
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

"""Builds the giant cloven hoof for Shear Size (world art direction v1, section 1).

Run headless:  python3 hoof.py <out.bytes>   (bpy as a module; written in world metres)
Blender axes: +X toward the toe, +Y to the sheep's left, +Z up; metres.
Two claws, each 5.5 m long, 2.6 m wide, 3.2 m tall at the coronet, splayed 6 degrees,
a narrow split between them that opens at the toe, and two dewclaws behind. Vertex colour R holds a 0-1 "ground" mask
(0 at the sole), G a cavity mask for the cleft, B the worn rim, used by the Hoof shader.
"""
import math, sys
import bpy, bmesh, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
from mathutils import Vector, Matrix

L, W, H = 5.5, 2.6, 3.2
HEEL_H = 1.7

def smoothstep(a, b, x):
    x = min(1.0, max(0.0, (x - a) / (b - a)))
    return x * x * (3.0 - 2.0 * x)

def width(t):
    """Width of one claw along its length (t 0 heel, 1 toe): full at the quarters, then an almost
    straight outer edge running in to a pointed toe."""
    return W * (0.80 + 0.20 * smoothstep(0.0, 0.3, t)) * (1.0 - max(0.0, (t - 0.38) / 0.62) ** 2.0) ** 0.85

def height(t):
    """Heel bulb, up to the coronet, then the straight dorsal wall down to the toe at 48 degrees."""
    if t < 0.5: return HEEL_H + (H - HEEL_H) * smoothstep(0.0, 0.5, t)
    return H + (0.5 - H) * (t - 0.5) / 0.5

# Half a cross-section, from the outer rim over the top to the cleft: (across, up), with
# firm corners at the coronet and along the dorsal edge.
SECTION = [(1.06, 0.0), (0.80, 0.80), (0.60, 0.965), (0.22, 1.0), (0.05, 0.93), (0.0, 0.0)]
_seg = [math.hypot((b[0] - a[0]) * 1.0, (b[1] - a[1]) * 1.2) for a, b in zip(SECTION, SECTION[1:])]

def section(s):
    d = s * sum(_seg)
    for (a, b), l in zip(zip(SECTION, SECTION[1:]), _seg):
        if d <= l: return a[0] + (b[0] - a[0]) * d / l, a[1] + (b[1] - a[1]) * d / l
        d -= l
    return SECTION[-1]

def claw(name, side):
    """One claw as a lofted shell: flat inner face along the cleft, a sloping outer wall that
    flares to a worn rim at the ground, and a firm edge where wall meets coronet."""
    bm = bmesh.new(); rows = []
    nx, ns = 64, 40
    for i in range(nx + 1):
        t = 0.992 * math.sin(0.5 * math.pi * i / nx)                    # rows crowd together round the toe
        w, h = max(0.05, width(t)), height(t)
        gap = 0.10 + 0.24 * smoothstep(0.55, 1.0, t)           # the split opens toward the toe
        row = []
        for j in range(ns + 1):
            # A little averaging along the section takes the knife edge off the corners.
            near = [section(min(1.0, max(0.0, j / ns + d))) for d in (-0.008, 0.0, 0.008)] if 0 < j < ns else [section(j / ns)]
            u, up = (sum(q[k] for q in near) / len(near) for k in (0, 1))
            y, z = gap + w * u, h * up
            x = t * L - 0.25 * up * smoothstep(0.6, 1.0, t)
            row.append(bm.verts.new((x, side * y, z)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for j in range(ns): bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
    bm.faces.new(rows[0]); bm.faces.new(rows[-1])
    for a, b in zip(rows, rows[1:]): bm.faces.new((a[0], b[0], b[-1], a[-1]))  # sole
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name); bm.to_mesh(me)
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    return ob

def dewclaw(name, loc):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.6, location=loc, segments=24, ring_count=12)
    ob = bpy.context.active_object; ob.name = name
    ob.scale = (1.0, 0.75, 1.3); ob.rotation_euler = (0.0, math.radians(-35), 0.0)
    return ob

def main(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    left = claw("ClawL", -1)
    right = claw("ClawR", +1)
    left.rotation_euler = (0, 0, math.radians(-3)); right.rotation_euler = (0, 0, math.radians(3))
    meshes = [left, right]
    meshes += [dewclaw("DewL", (-0.7, -1.1, 1.3)), dewclaw("DewR", (-0.7, 1.1, 1.3))]
    bpy.ops.object.select_all(action="DESELECT")
    for ob in meshes: ob.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    hoof = bpy.context.active_object; hoof.name = "Hoof"
    # Chip the ground edge and add growth ridges every 0.25 m on the wall.
    me = hoof.data
    for v in me.vertices:
        z = v.co.z
        n = v.normal
        side = max(0.0, 1.0 - abs(n.z))  # walls only
        # Growth ridges run parallel to the coronet, so they climb from toe to heel.
        ridge = 0.008 * math.sin((z + 0.22 * v.co.x) / 0.24 * 2 * math.pi + 0.9 * math.sin(v.co.x * 1.3 + v.co.y))
        coronet = 0.05 * math.exp(-((z / max(0.4, height(min(1.0, max(0.0, v.co.x / L)))) - 0.84) / 0.06) ** 2)
        chip = 0.0
        if z < 0.6:
            bite = max(0.0, math.sin(v.co.x * 5.1 + v.co.y * 3.7) * math.sin(v.co.x * 2.3 - v.co.y * 4.9))
            chip = -0.30 * bite * (1 - z / 0.6)
        ridge += coronet
        v.co += n * side * (ridge + chip)
        if v.co.z < 0: v.co.z = 0
    dec = hoof.modifiers.new("Decimate", "DECIMATE"); dec.ratio = 1.0
    bpy.ops.object.modifier_apply(modifier=dec.name)
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    if tris > 9000:
        dec = hoof.modifiers.new("Decimate", "DECIMATE"); dec.ratio = 9000 / tris
        bpy.ops.object.modifier_apply(modifier=dec.name)
    bpy.ops.object.shade_smooth()
    # Into world metres: heel 2.6 m behind the hoof centre (115, 45), toe 6 degrees toward camp.
    hoof.rotation_euler = (0, 0, math.radians(6)); hoof.location = (112.4, 45.0, 0.0)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bm = bmesh.new(); bm.from_mesh(hoof.data)              # firm corners stay firm
    bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if e.calc_face_angle(0) > math.radians(38)])
    bm.to_mesh(hoof.data); bm.free()
    heel = Vector((112.4, 45.0, 0.0))
    def colour(p, n):
        r = min(1.0, p.z / H)
        inner = max(0.0, 1.0 - abs(p.y - 45.0 - (p.x - heel.x) * math.tan(math.radians(6))) / 0.75)
        g = inner * (1.0 - 0.6 * smoothstep(0.6, 1.0, p.z / H)) if p.x > heel.x else 0.0
        return r, g, 1.0 - smoothstep(0.3, 0.75, p.z), 1.0
    nv, nt = meshbytes.write(hoof, out, colour)
    print(f"[hoof] {nv} verts, {nt} tris, bounds {[round(c, 2) for c in hoof.dimensions]}")

if __name__ == "__main__":
    main(sys.argv[-1] if sys.argv[-1].endswith(".bytes") else "/tmp/Hoof.bytes")

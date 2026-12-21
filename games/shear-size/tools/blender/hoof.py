"""Builds the giant cloven hoof for Shear Size (world art direction v1, section 1).

Run headless:  python3 hoof.py <out.bytes>   (bpy as a module; written in world metres)
Blender axes: +X toward the toe, +Y to the sheep's left, +Z up; metres.
Two claws, each 5.5 m long, 2.6 m wide, 3.2 m tall at the dorsal wall, splayed 8 degrees,
a 0.5 m cleft, and two dewclaws behind. Vertex colour R holds a 0-1 "ground" mask
(0 at the sole), G a cavity mask for the cleft, used by the Hoof shader.
"""
import math, sys
import bpy, bmesh, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
from mathutils import Vector, Matrix

L, W, H = 5.5, 2.6, 3.2
HEEL_H = 1.7

def width(t):
    """Half-width of the claw footprint along its length (t 0 heel, 1 toe)."""
    return 0.5 * W * math.sin(math.pi * min(1.0, 0.12 + 0.88 * t) ** 0.8) ** 0.7

def height(x):
    """Coronet line: low at the heel bulb, highest just behind the toe, then the dorsal wall."""
    peak = 3.4
    if x <= peak:
        return HEEL_H + (H - HEEL_H) * math.sin(0.5 * math.pi * x / peak)
    return H * max(0.08, (L - x) / (L - peak)) ** 0.8

def claw(name, side):
    """A chain of metaball ellipsoids, heel to toe, cut flat at the ground later.
    side -1 builds the claw on -Y, +1 on +Y; the inner (cleft) face is flatter."""
    mb = bpy.data.metaballs.new(name)
    mb.resolution = 0.12; mb.render_resolution = 0.12; mb.threshold = 0.6
    n = 22
    for i in range(n):
        t = i / (n - 1)
        x = t * L
        w = max(0.12, width(t)); h = max(0.15, height(x))
        e = mb.elements.new(); e.type = "ELLIPSOID"
        e.co = (x, side * (0.25 + w * 0.95), 0.0)
        e.radius = 1.0
        e.size_x = 0.7; e.size_y = w * 1.3; e.size_z = h * 1.15
        e.stiffness = 2.0
    ob = bpy.data.objects.new(name, mb); bpy.context.collection.objects.link(ob)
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
    left.rotation_euler = (0, 0, math.radians(-4)); right.rotation_euler = (0, 0, math.radians(4))
    meshes = []
    for ob in (left, right):
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True); bpy.context.view_layer.objects.active = ob
        bpy.ops.object.convert(target="MESH")
        meshes.append(bpy.context.active_object)
    meshes += [dewclaw("DewL", (-0.7, -1.1, 1.3)), dewclaw("DewR", (-0.7, 1.1, 1.3))]
    bpy.ops.object.select_all(action="DESELECT")
    for ob in meshes: ob.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    hoof = bpy.context.active_object; hoof.name = "Hoof"
    # Cut flat at the ground (the bottom halves of the ellipsoids go) and close the sole.
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.bisect(plane_co=(0, 0, 0), plane_no=(0, 0, 1), clear_inner=True, use_fill=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    # Fix normals, then make it one clean surface with a voxel remesh.
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode="OBJECT")
    hoof.data.remesh_voxel_size = 0.06
    bpy.ops.object.voxel_remesh()
    sm = hoof.modifiers.new("Smooth", "CORRECTIVE_SMOOTH"); sm.iterations = 12; sm.factor = 0.7
    bpy.ops.object.modifier_apply(modifier=sm.name)
    # Chip the ground edge and add growth ridges every 0.25 m on the wall.
    me = hoof.data
    for v in me.vertices:
        z = v.co.z
        n = v.normal
        side = max(0.0, 1.0 - abs(n.z))  # walls only
        ridge = 0.012 * math.sin(z / 0.25 * 2 * math.pi + 0.7 * math.sin(v.co.x * 1.3))
        chip = 0.0
        if z < 0.25:
            chip = -0.04 * (0.5 + 0.5 * math.sin(v.co.x * 9.1 + v.co.y * 7.7)) * (1 - z / 0.25)
        v.co += n * side * (ridge + chip)
        if v.co.z < 0: v.co.z = 0
    dec = hoof.modifiers.new("Decimate", "DECIMATE"); dec.ratio = 1.0
    bpy.ops.object.modifier_apply(modifier=dec.name)
    tris = sum(len(p.vertices) - 2 for p in me.polygons)
    if tris > 6000:
        dec = hoof.modifiers.new("Decimate", "DECIMATE"); dec.ratio = 6000 / tris
        bpy.ops.object.modifier_apply(modifier=dec.name)
    bpy.ops.object.shade_smooth()
    # Into world metres: heel 2.6 m behind the hoof centre (115, 45), toe 6 degrees toward camp.
    hoof.rotation_euler = (0, 0, math.radians(6)); hoof.location = (112.4, 45.0, 0.0)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    heel = Vector((112.4, 45.0, 0.0))
    def colour(p, n):
        r = min(1.0, p.z / H)
        g = max(0.0, 1.0 - abs(p.y - 45.0) / 0.6) * (1.0 if (p.x - heel.x) < L * 0.95 else 0.0)
        return r, g, 0.0, 1.0
    nv, nt = meshbytes.write(hoof, out, colour)
    print(f"[hoof] {nv} verts, {nt} tris, bounds {[round(c, 2) for c in hoof.dimensions]}")

if __name__ == "__main__":
    main(sys.argv[-1] if sys.argv[-1].endswith(".bytes") else "/tmp/Hoof.bytes")

"""Builds the sleeping sheep's head for Shear Size (world art direction v1, section 1).

Run headless:  python3 head.py <out.bytes>
Valais Blacknose type, chin on the grass, rolled 10 degrees onto its left cheek.
Poll at world (98, 2), muzzle tip at (136, 14): 40 m long, 24 m wide at the eyes,
22 m tall at the poll. Metaballs (positive for bone and flesh, negative for the eye
slits, nostrils and mouth), cut flat at the ground, voxel remeshed and decimated.
Vertex colour: R black face, G wool (forehead and back of the head), B cavity, A ear.
"""
import math, sys, os
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

P0 = Vector((98.0, 2.0, 0.0))
U = Vector((38.0, 12.0, 0.0)).normalized()      # along the head, toward the muzzle
S = Vector((-U.y, U.x, 0.0))                       # the sheep's left (toward camp)
ROLL = math.radians(10)
UP = Vector((0, 0, 1)) * math.cos(ROLL) + S * math.sin(ROLL)

def at(a, b, c):
    """Head frame (a along, b to the left, c up from the chin's ground line) to world."""
    return P0 + U * a + S * b + UP * c + Vector((0, 0, 0))

NEG = []  # cavities, for the vertex colour
EARS = []  # (root, tip) of each ear
LIDS = []  # lash roots on the closed lids

def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared))
    return (p - (a + ab * t)).length


def ball(mb, a, b, c, sa, sb, sc, negative=False, stiff=2.0):
    e = mb.elements.new(); e.type = "ELLIPSOID"
    e.co = at(a, b, c); e.radius = 1.0
    e.size_x, e.size_y, e.size_z = sa, sb, sc
    e.stiffness = stiff
    e.use_negative = negative
    # Orient the ellipsoid along the head frame.
    m = __import__("mathutils").Matrix((U, S, UP)).transposed()
    e.rotation = m.to_quaternion()
    if negative: NEG.append((at(a, b, c), max(sa, sb, sc)))
    return e

def top(a):
    """Side profile: height of the head's top above the grass, poll to nose (a Roman nose)."""
    t = min(1.0, max(0.0, a / 38.0))
    return 10.5 + 11.5 * (1.0 - t ** 1.6) * (0.75 + 0.25 * math.sin(math.pi * min(1.0, t * 3.0)))

def width(a):
    """Half-width: 12 m at the eyes, 6.5 m at the muzzle, rounded at the poll."""
    t = min(1.0, max(0.0, a / 38.0))
    back = math.sin(0.5 * math.pi * min(1.0, (a + 3.0) / 12.0)) ** 0.6
    return back * (12.0 - 5.5 * max(0.0, (t - 0.35) / 0.65) ** 0.9)

def build():
    mb = bpy.data.metaballs.new("Head"); mb.resolution = 0.35; mb.threshold = 0.5
    # A chain of overlapping ellipsoids along the head: smooth because each one is
    # much longer than the spacing.
    a = -1.0
    while a <= 37.0:
        h = top(a)
        ball(mb, a, 0, h * 0.5, 5.0, width(a) * 1.25, h * 0.62, stiff=1.2)
        # The jaw and cheeks: wider near the grass, where the head rests on them.
        if a < 30:
            ball(mb, a, 0, h * 0.22, 5.0, width(a) * 1.35, h * 0.3, stiff=1.2)
        a += 2.0
    for side in (-1, 1):
        ball(mb, 15.4, side * 11.6, 13.0, 2.6, 1.6, 0.4, negative=True, stiff=4.0)  # closed lid slit
        ball(mb, 38.6, side * 3.0, 6.0, 1.6, 0.9, 0.6, negative=True, stiff=4.0)    # nostril
    ball(mb, 34, 0, 2.2, 6.0, 8.0, 0.4, negative=True, stiff=4.0)  # mouth line

    ob = bpy.data.objects.new("Head", mb); bpy.context.collection.objects.link(ob)
    return ob

def ear(name, root, tip, width):
    mb = bpy.data.metaballs.new(name); mb.resolution = 0.25; mb.threshold = 0.6
    root, tip = Vector(root), Vector(tip)
    d = (tip - root)
    for i in range(6):
        t = i / 5
        e = mb.elements.new(); e.type = "ELLIPSOID"
        e.co = root + d * t
        w = width * math.sin(math.pi * (0.15 + 0.8 * t)) + 0.6
        e.size_x, e.size_y, e.size_z = d.length / 6, w, 0.7
        e.stiffness = 2.0
        fwd = d.normalized(); side = fwd.cross(Vector((0, 0, 1))).normalized(); up = side.cross(fwd)
        e.rotation = __import__("mathutils").Matrix((fwd, side, up)).transposed().to_quaternion()
    ob = bpy.data.objects.new(name, mb); bpy.context.collection.objects.link(ob)
    return ob

def to_mesh(ob):
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.convert(target="MESH")
    return bpy.context.active_object

def main(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    head = to_mesh(build())
    EARS[:] = [(at(4, 11, 12), at(9, 24, 0.6)), (at(3, -12, 13), at(8, -25, 0.6))]
    left = to_mesh(ear("EarL", EARS[0][0], EARS[0][1], 3.6))
    right = to_mesh(ear("EarR", EARS[1][0], EARS[1][1], 3.6))
    bpy.ops.object.select_all(action="DESELECT")
    for o in (head, left, right): o.select_set(True)
    bpy.context.view_layer.objects.active = head
    bpy.ops.object.join()
    head = bpy.context.active_object
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.bisect(plane_co=(0, 0, 0.0), plane_no=(0, 0, 1), clear_inner=True, use_fill=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    head.data.remesh_voxel_size = 0.18
    bpy.ops.object.voxel_remesh()
    sm = head.modifiers.new("Smooth", "CORRECTIVE_SMOOTH"); sm.iterations = 6; sm.factor = 0.5
    bpy.ops.object.modifier_apply(modifier=sm.name)
    tris = sum(len(p.vertices) - 2 for p in head.data.polygons)
    if tris > 30000:
        dec = head.modifiers.new("Decimate", "DECIMATE"); dec.ratio = 30000 / tris
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # Lashes: 60 short dark cards along each closed lid, drooping toward the cheek.
    import bmesh as _bm
    from mathutils.bvhtree import BVHTree
    bm = _bm.new(); bm.from_mesh(head.data)
    tree = BVHTree.FromBMesh(bm)
    LIDS.clear()
    for side in (-1, 1):
        for k in range(30):
            t = k / 29.0
            a = 15.4 - 2.3 + 4.6 * t
            probe = at(a, side * 30.0, 13.2 - 0.5 * math.sin(math.pi * t))
            hit = tree.ray_cast(probe, -S * side)
            if hit[0] is None: continue
            root = hit[0] - S * side * 0.05
            LIDS.append(root)
            drop = S * side * 0.55 + UP * -0.35 + U * 0.05
            w = U * 0.09
            v = [bm.verts.new(root - w), bm.verts.new(root + w), bm.verts.new(root + w + drop), bm.verts.new(root - w + drop)]
            bm.faces.new(v)
            bm.faces.new(list(reversed([bm.verts.new(x.co.copy()) for x in v])))
    bm.to_mesh(head.data); bm.free()

    def colour(p, n):
        rel = p - P0
        a = rel.dot(U); b = rel.dot(S); c = p.z
        # Lashes (thin cards out at the lid line) are black hair.
        if LIDS and min((p - q).length for q in LIDS) < 0.75: return 1.0, 0.0, 0.4, 0.0
        # Ears are anything beyond the skull's sides near the ground or behind the poll.
        ed = min(seg_dist(p, r, t) for r, t in EARS)
        is_ear = min(1.0, max(0.0, (5.2 - ed) / 1.6)) * min(1.0, max(0.0, (abs(b) - 8.0) / 2.0))
        # Valais Blacknose: black from the eyes forward and on the ears; wool topknot behind.
        black = max(is_ear, min(1.0, max(0.0, (a - 11.0) / 4.0)))
        wool = (1.0 - black) * min(1.0, max(0.0, (c - 4.0) / 4.0))
        cav = 0.0
        for q, r in NEG:
            cav = max(cav, 1.0 - min(1.0, (p - q).length / (r * 1.6)))
        return black, wool, cav, is_ear

    nv, nt = meshbytes.write(head, out, colour)
    print(f"[head] {nv} verts, {nt} tris, dims {[round(x, 1) for x in head.dimensions]}")

if __name__ == "__main__":
    main(sys.argv[-1] if sys.argv[-1].endswith(".bytes") else "/tmp/Head.bytes")

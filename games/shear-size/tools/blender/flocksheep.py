"""An ordinary ewe for the grazing flock (Life.cs), about 0.95 m to the top of the back.

Run headless:  python3 flocksheep.py [out-dir] [--render]
Writes FlockSheep.bytes (lumpy cream fleece body, tail and four dark legs; origin on the
ground under the middle of the body) and FlockSheepHead.bytes (woolly neck, dark Suffolk
face, ears and eyes; origin at the neck pivot, which Life.cs puts at HeadPivot below and
pitches down about 75 degrees to graze). Sheep frame: +Y forward (Unity +z), Z up.
Vertex colour RGB is the albedo (sRGB) and A the roughness, for Prop.shader (with _Grain 0).
With --render it also renders /tmp/life/flocksheep.png: three ewes, grazing, walking, looking up.
"""
import math, os, struct, sys
import bpy, bmesh
from mathutils import Vector, Matrix, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.join(HERE, "..", "..", "Assets", "Resources", "Models")

HEAD_PIVOT = Vector((0.0, 0.45, 0.48))  # keep in step with Life.HeadPivot (Unity x, y, z = 0, 0.48, 0.45)
FLEECE = (0.80, 0.77, 0.70)
FLEECE_DIRTY = (0.60, 0.53, 0.42)
FACE = (0.105, 0.088, 0.078)
NOSE = (0.045, 0.040, 0.038)
HOOF = (0.06, 0.055, 0.05)


def lumps(p):
    """Billowy fleece: clumps a hand across with smaller locks on them, 0..1."""
    big = 1.0 - abs(noise.noise(p * 7.0 + Vector((3.1, 7.7, 1.3))))
    small = 1.0 - abs(noise.noise(p * 19.0 + Vector((9.2, 1.4, 5.5))))
    return 0.65 * big + 0.35 * small


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def fleece_colour(p, n):
    l = lumps(p)
    c = tuple(x * (0.80 + 0.26 * l) for x in FLEECE)          # hollows between clumps darker
    tone = noise.noise(p * 2.3 + Vector((4.0, 2.0, 8.0)))
    c = tuple(x * (1.0 + 0.05 * tone) for x in c)
    under = (0.50 - p.z) / 0.2 + max(0.0, -n.z) * 0.5         # belly and dags pick up dirt
    rear = max(0.0, (-p.y - 0.45) / 0.15) * max(0.0, (0.62 - p.z) / 0.2)
    c = mix(c, FLEECE_DIRTY, max(under, rear) * 0.8)
    return (*c, 0.95)


LEGS = [(0.16, 0.33), (-0.16, 0.33), (0.15, -0.36), (-0.15, -0.36)]


def tube(bm, x, y, rings, segs=7):
    """A leg: rings of (height, radius) round a vertical axis, closed at the bottom."""
    loops = []
    for z, r in rings:
        loops.append([bm.verts.new((x + r * math.cos(a), y + r * math.sin(a), z))
                      for a in (2 * math.pi * k / segs for k in range(segs))])
    for lo, hi in zip(loops, loops[1:]):
        for k in range(segs):
            bm.faces.new((lo[k], lo[(k + 1) % segs], hi[(k + 1) % segs], hi[k]))
    bm.faces.new(list(reversed(loops[0])))


def body(out):
    bm = bmesh.new()
    # The barrel: an icosphere pushed into a ewe's shape, then lumped along its normals.
    ico = bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    centre = Vector((0.0, -0.02, 0.645))
    for v in ico["verts"]:
        u = v.co.normalized()
        s = Vector([math.copysign(abs(c) ** 0.80, c) for c in u])  # squarer than an egg: a level back, straight sides
        rx = 0.275 * (1.0 + 0.06 * -u.y)                       # broader over the hips
        ry = 0.56
        rz = 0.255 * (0.93 if u.z > 0 else 1.0)                 # a flatter back
        q = Vector((s.x * rx, s.y * ry, s.z * rz))
        q.z += 0.04 * max(0.0, u.y) * (1.0 - abs(u.z))         # deep chest
        p = centre + q
        normal = Vector((u.x / rx, u.y / ry, u.z / rz)).normalized()
        v.co = p + normal * (0.11 * (lumps(p) - 0.55))
    # Short docked tail, woolly.
    tail = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    for v in tail["verts"]:
        u = v.co.normalized()
        p = Vector((0.0, -0.58, 0.66)) + Vector((u.x * 0.07, u.y * 0.08, u.z * 0.11))
        v.co = p + u * 0.02 * (lumps(p) - 0.5)
    # Legs: thin and dark, knees a touch thicker, tops hidden in the fleece.
    for lx, ly in LEGS:
        tube(bm, lx, ly, [(0.0, 0.026), (0.05, 0.024), (0.16, 0.022), (0.24, 0.032), (0.33, 0.03), (0.48, 0.05)])
    me = bpy.data.meshes.new("FlockSheep"); bm.to_mesh(me); bm.free()
    for poly in me.polygons: poly.use_smooth = True
    ob = bpy.data.objects.new("FlockSheep", me); bpy.context.collection.objects.link(ob)

    def colour(p, n):
        for lx, ly in LEGS:
            if (p.x - lx) ** 2 + (p.y - ly) ** 2 < 0.06 ** 2 and p.z < 0.44:
                return (*HOOF, 0.55) if p.z < 0.06 else (*FACE, 0.8)
        return fleece_colour(p, n)
    nv, nt = meshbytes.write(ob, os.path.join(out, "FlockSheep.bytes"), colour)
    print(f"[flocksheep] FlockSheep: {nv} verts, {nt} tris")
    return nt


def head(out):
    """Neck and head about the neck pivot, at rest looking ahead and a little down."""
    spine = [(0, -0.10, 0.02), (0, 0.0, 0.0), (0, 0.07, 0.15), (0, 0.14, 0.28), (0, 0.25, 0.28), (0, 0.35, 0.20), (0, 0.43, 0.12)]
    radii = [(0.16, 0.16), (0.15, 0.15), (0.125, 0.125), (0.095, 0.10), (0.072, 0.082), (0.056, 0.068), (0.04, 0.048)]
    verts = list(spine); edges = [(i, i + 1) for i in range(len(spine) - 1)]
    for sx in (-1, 1):  # ears, out sideways and a little down, as a Suffolk carries them
        b = len(verts)
        verts += [(sx * 0.07, 0.20, 0.33), (sx * 0.15, 0.19, 0.30), (sx * 0.21, 0.20, 0.27)]
        radii += [(0.02, 0.012), (0.035, 0.01), (0.015, 0.006)]
        edges += [(4, b), (b, b + 1), (b + 1, b + 2)]
    me = bpy.data.meshes.new("FlockSheepHead"); me.from_pydata(verts, edges, []); me.update()
    ob = bpy.data.objects.new("FlockSheepHead", me); bpy.context.collection.objects.link(ob)
    sk = ob.modifiers.new("skin", "SKIN"); sk.use_smooth_shade = True
    for i, r in enumerate(radii): me.skin_vertices[0].data[i].radius = r
    me.skin_vertices[0].data[0].use_root = True
    sub = ob.modifiers.new("sub", "SUBSURF"); sub.levels = 1; sub.render_levels = 1
    sm = ob.modifiers.new("smooth", "SMOOTH"); sm.factor = 0.4; sm.iterations = 3
    # Bake the modifiers, then lump the woolly neck and add the eyes.
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new(); bm.from_mesh(ob.evaluated_get(dg).to_mesh()); bm.normal_update()
    for v in bm.verts:
        if woolly(v.co):
            v.co += v.normal * 0.035 * (lumps(v.co + HEAD_PIVOT) - 0.35)
    for sx in (-1, 1):
        bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=5, radius=0.016,
                                  matrix=Matrix.Translation((sx * 0.06, 0.28, 0.285)))
    me2 = bpy.data.meshes.new("FlockSheepHead2"); bm.to_mesh(me2); bm.free()
    for poly in me2.polygons: poly.use_smooth = True
    ob2 = bpy.data.objects.new("FlockSheepHead2", me2); bpy.context.collection.objects.link(ob2)
    bpy.data.objects.remove(ob)

    def colour(p, n):
        if abs(abs(p.x) - 0.06) < 0.02 and abs(p.y - 0.28) < 0.02 and abs(p.z - 0.285) < 0.02:
            return (0.03, 0.025, 0.02, 0.12)                    # wet dark eye
        if woolly(p):
            return fleece_colour(p + HEAD_PIVOT, n)
        if p.y > 0.43: return (*NOSE, 0.4)
        return (*FACE, 0.7)
    nv, nt = meshbytes.write(ob2, os.path.join(out, "FlockSheepHead.bytes"), colour)
    print(f"[flocksheep] FlockSheepHead: {nv} verts, {nt} tris")
    return nt


def woolly(p):
    """The neck and a cap of wool over the poll; the face and ears are bare."""
    if abs(p.x) > 0.09 and p.y > 0.15: return False             # ears
    return p.y < 0.12 or (p.y < 0.24 and p.z > 0.31)


def load(path, name):
    data = open(path, "rb").read(); nv, ni = struct.unpack_from("<ii", data, 0); o = 8
    verts, cols = [], []
    for i in range(nv):
        x, y, z, nx, ny, nz, r, g, b, a = struct.unpack_from("<6f4B", data, o); o += 28
        verts.append((x, z, y)); cols.append(((r / 255) ** 2.2, (g / 255) ** 2.2, (b / 255) ** 2.2, a / 255))
    idx = struct.unpack_from("<%di" % ni, data, o)
    faces = [(idx[i], idx[i + 2], idx[i + 1]) for i in range(0, ni, 3)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    for poly in me.polygons: poly.use_smooth = True
    attr = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for i, c in enumerate(cols): attr.data[i].color = c
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; p = nt.nodes["Principled BSDF"]
    vc = nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name = "Col"
    nt.links.new(vc.outputs["Color"], p.inputs["Base Color"]); nt.links.new(vc.outputs["Alpha"], p.inputs["Roughness"])
    me.materials.append(m)
    return me


def render(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body_me = load(os.path.join(out, "FlockSheep.bytes"), "Body")
    head_me = load(os.path.join(out, "FlockSheepHead.bytes"), "Head")
    poses = [((-1.9, 0.6, 0), math.radians(-70), math.radians(85), 0.0),   # grazing, three-quarter
             ((0.3, -0.4, 0), math.radians(90), math.radians(25), 0.2),    # walking, side on
             ((2.3, 0.8, 0), math.radians(150), math.radians(-12), -0.3)]  # looking up
    for k, (at, yaw, pitch, turn) in enumerate(poses):
        root = bpy.data.objects.new("Ewe%d" % k, None); bpy.context.collection.objects.link(root)
        root.location = at; root.rotation_euler = (0, 0, yaw)
        b = bpy.data.objects.new("B%d" % k, body_me); bpy.context.collection.objects.link(b); b.parent = root
        h = bpy.data.objects.new("H%d" % k, head_me); bpy.context.collection.objects.link(h); h.parent = root
        h.location = HEAD_PIVOT
        h.rotation_mode = "ZXY"; h.rotation_euler = (-pitch, 0, turn)   # Blender +X pitches the nose up
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
    g = bpy.data.materials.new("Grass"); g.use_nodes = True
    g.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.13, 0.22, 0.06, 1)
    bpy.context.active_object.data.materials.append(g)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); bpy.context.collection.objects.link(cam)
    cam.data.lens = 40; cam.location = (0.3, -6.0, 1.5)
    cam.rotation_euler = (Vector((0.35, 0.2, 0.45)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    s = bpy.context.scene; s.camera = cam
    w = bpy.data.worlds.new("Sky"); s.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.45, 0.6, 0.85, 1)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN")); bpy.context.collection.objects.link(sun)
    sun.data.energy = 4; sun.data.color = (1.0, 0.85, 0.66); sun.data.angle = math.radians(3)
    sun.rotation_euler = (math.radians(60), 0, math.radians(-35))
    s.render.engine = "CYCLES"; s.cycles.samples = 48; s.cycles.use_denoising = True; s.cycles.device = "CPU"
    s.render.resolution_x = 1200; s.render.resolution_y = 600
    s.view_settings.view_transform = "AgX"
    os.makedirs("/tmp/life", exist_ok=True)
    s.render.filepath = "/tmp/life/flocksheep.png"
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    out = args[-1] if args and os.path.isdir(args[-1]) else MODELS
    bpy.ops.wm.read_factory_settings(use_empty=True)
    tris = body(out) + head(out)
    print(f"[flocksheep] {tris} tris in all")
    if "--render" in sys.argv: render(out)

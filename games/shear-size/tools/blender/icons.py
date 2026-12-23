"""Shop and HUD icons for Shear Size (critique v1, P1: icons rendered from our own models).

Run headless:  python3 icons.py <out_dir> [samples]
Each icon is 256 px, transparent, three-quarter view, soft key light from the upper left,
so they read on the dark rounded panels. Models come from Assets/Resources/Models
(MeshBytes); things with no model yet are built here from a few primitives.
"""
import math, os, struct, sys
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
MODELS = os.path.normpath(os.path.join(HERE, "..", "..", "Assets", "Resources", "Models"))
OUT = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].endswith(".py") else "/tmp/icons"
SAMPLES = int(sys.argv[2]) if len(sys.argv) > 2 else 48


def lin(h):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def mat(name, colour, rough=0.55, metal=0.0, sheen=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = lin(colour) if isinstance(colour, str) else colour
    p.inputs["Roughness"].default_value = rough; p.inputs["Metallic"].default_value = metal
    if sheen: p.inputs["Sheen Weight"].default_value = sheen
    return m


def vc_mat(name, rough=0.5, metal_from_r=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; p = nt.nodes["Principled BSDF"]
    vc = nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name = "Col"
    nt.links.new(vc.outputs[0], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value = rough
    if metal_from_r:
        a = nt.nodes.new("ShaderNodeAttribute"); a.attribute_name = "Metal"
        nt.links.new(a.outputs["Fac"], p.inputs["Metallic"])
    return m


def load(name, colour_fn, kind="prop", offset=(0, 0, 0), tilt=0.0, yaw=0.0):
    """offset, tilt (degrees about x) and yaw (about y) are in Unity axes, as in ToolView."""
    path = os.path.join(MODELS, name + ".bytes")
    data = open(path, "rb").read(); nv, ni = struct.unpack_from("<ii", data, 0); o = 8
    verts, cols, metal, normals = [], [], [], []
    ct, st = math.cos(math.radians(tilt)), math.sin(math.radians(tilt)); cy, sy = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))

    def turn(x, y, z):
        y, z = y * ct - z * st, y * st + z * ct
        return x * cy + z * sy, y, -x * sy + z * cy
    for i in range(nv):
        x, y, z, nx, ny, nz, r, g, b, a = struct.unpack_from("<6f4B", data, o); o += 28
        x, y, z = turn(x, y, z); nx, ny, nz = turn(nx, ny, nz); normals.append((nx, nz, ny))
        verts.append((x + offset[0], z + offset[2], y + offset[1]))
        c, m = colour_fn(r / 255, g / 255, b / 255, a / 255)
        cols.append(c); metal.append(m)
    idx = struct.unpack_from("<%di" % ni, data, o)
    faces = [(idx[i], idx[i + 2], idx[i + 1]) for i in range(0, ni, 3)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    for poly in me.polygons: poly.use_smooth = True
    if kind == "tool": me.normals_split_custom_set_from_vertices(normals)   # the models carry weighted normals
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    col = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for i, c in enumerate(cols): col.data[i].color = c
    mt = me.attributes.new("Metal", "FLOAT", "POINT")
    for i, m in enumerate(metal): mt.data[i].value = m
    me.materials.append(vc_mat(name, 0.45 if kind == "tool" else 0.6, metal_from_r=True))
    return ob


def prop_colour(r, g, b, a):
    c = tuple(x ** 2.2 for x in (r, g, b)) + (1.0,)
    return c, 0.0


def bot_colour(r, g, b, a):
    """As in Bot.shader: alpha from 0.36 to 0.67 is bare steel."""
    return prop_colour(r, g, b, a)[0], 0.8 if 0.36 < a < 0.67 else 0.0


PAINT = lin("#C23B2E")


def tool_colour(r, g, b, a):
    """The same masks as Tool.shader: R steel, G black plastic, B brass, G and B together red paint."""
    paint = min(g, b); steel, plastic, brass = r, g - paint, b - paint
    base = [steel * 0.62 + plastic * 0.03 + brass * (0.78, 0.58, 0.28)[i] + paint * PAINT[i] for i in range(3)]
    return tuple(base) + (1.0,), min(1.0, steel + brass)


def prim(kind, loc, scale, m, rot=(0, 0, 0), **kw):
    ops = {"cube": bpy.ops.mesh.primitive_cube_add, "sphere": bpy.ops.mesh.primitive_uv_sphere_add,
           "cyl": bpy.ops.mesh.primitive_cylinder_add, "cone": bpy.ops.mesh.primitive_cone_add,
           "torus": bpy.ops.mesh.primitive_torus_add}
    ops[kind](location=loc, rotation=rot, **kw)
    ob = bpy.context.active_object; ob.scale = scale
    if kind != "torus": bpy.ops.object.shade_smooth()
    ob.data.materials.append(m)
    if kind == "cube":
        bv = ob.modifiers.new("b", "BEVEL"); bv.width = 0.06 * min(scale); bv.segments = 3
    return ob


# --- the icon list ------------------------------------------------------------------

def tool(a, b=None, boff=(0, 0, 0), tilt=0.0, spread=0.0):
    """boff and tilt place the moving part as ToolView does; spread opens scissor halves."""
    def f():
        load(a, tool_colour, "tool", yaw=spread)
        if b: load(b, tool_colour, "tool", boff, tilt, -spread)
    return f


def model(*names):
    def f():
        for n in names: load(n, prop_colour)
    return f


def lorry(name, rear, bales):
    """A lorry with its wheels and load (the numbers lorry.py prints), turned as it parks."""
    def f():
        yaw = 20.0; c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
        def put(part, x=0.0, y=0.0, z=0.0, turn=0.0): load(part, prop_colour, offset=(x * c + z * s, y, z * c - x * s), yaw=yaw + turn)
        put(name)
        for part, x, z in (("LorryWheelF", 1.70, 0.875), ("LorryWheelR", rear, 0.805)):
            put(part, x, 0.432, z); put(part, x, 0.432, -z, 180.0)
        for k in range(bales): put("Bale", -0.56 - 0.75 * k, 1.03, 0.0, 180.0 * (k % 2))
    return f


def sack():
    cloth = mat("hessian", "#B89A6A", 0.9, sheen=0.4)
    s = prim("sphere", (0, 0, 0.5), (0.55, 0.5, 0.6), cloth, segments=32, ring_count=16)
    prim("cyl", (0, 0, 1.12), (0.16, 0.16, 0.12), cloth)
    prim("torus", (0, 0, 1.08), (1, 1, 1), mat("cord", "#6B4A2A", 0.8), major_radius=0.18, minor_radius=0.04)
    prim("sphere", (0.05, 0, 1.28), (0.28, 0.22, 0.16), mat("wool", "#F2EDE2", 0.95, sheen=1.0))


def backpack():
    canvas = mat("canvas", "#4E6B3A", 0.85, sheen=0.3)
    prim("cube", (0, 0, 0.6), (0.45, 0.28, 0.6), canvas)
    prim("cube", (0, -0.3, 0.45), (0.33, 0.08, 0.28), canvas)
    prim("cube", (0, 0.02, 1.15), (0.46, 0.3, 0.1), mat("flap", "#3E5A2E", 0.85))
    prim("cube", (0, -0.31, 1.0), (0.06, 0.02, 0.18), mat("buckle", "#C9A13B", 0.3, 0.9))


def wheelbarrow():
    red = mat("paint", "#B23A2A", 0.45); dark = mat("tyre", "#1E1E1E", 0.8); wood = mat("wood", "#8A6236", 0.7)
    prim("cube", (0, 0, 0.75), (0.75, 0.5, 0.22), red)
    prim("torus", (0.85, 0, 0.32), (1, 1, 1), dark, rot=(math.pi / 2, 0, 0), major_radius=0.25, minor_radius=0.08)
    for y in (-0.3, 0.3):
        prim("cyl", (-0.5, y, 0.6), (0.04, 0.04, 0.75), wood, rot=(0, math.radians(80), 0))
        prim("cyl", (-0.2, y, 0.3), (0.035, 0.035, 0.35), wood)


def pockets():
    denim = mat("denim", "#3B5578", 0.9, sheen=0.3)
    prim("cube", (0, 0, 0.5), (0.5, 0.1, 0.55), denim)
    prim("cube", (0, -0.11, 0.85), (0.5, 0.02, 0.06), mat("stitch", "#C9A13B", 0.6))


def chute():
    steel = mat("galv", "#9AA3A8", 0.35, 0.9)
    prim("cube", (0, 0, 0.8), (1.2, 0.35, 0.05), steel, rot=(0, math.radians(-28), 0))
    for y in (-0.35, 0.35): prim("cube", (0, y, 0.92), (1.2, 0.03, 0.14), steel, rot=(0, math.radians(-28), 0))
    prim("sphere", (0.3, 0, 0.95), (0.25, 0.2, 0.14), mat("wool", "#F2EDE2", 0.95, sheen=1.0))


def sweater():
    knit = mat("knit", "#E9E1CF", 0.95, sheen=1.0); red = mat("rib", "#B5392B", 0.9, sheen=0.6)
    prim("cube", (0, 0, 0.6), (0.55, 0.18, 0.6), knit)
    for s in (-1, 1): prim("cube", (s * 0.75, 0, 0.75), (0.3, 0.16, 0.18), knit, rot=(0, s * math.radians(-35), 0))
    prim("cube", (0, 0, 0.02), (0.56, 0.19, 0.06), red)
    prim("cube", (0, 0, 1.18), (0.22, 0.2, 0.05), red)
    prim("cube", (0, -0.19, 0.75), (0.56, 0.01, 0.05), red)


def whetstone():
    prim("cube", (0, 0, 0.2), (0.9, 0.3, 0.16), mat("stone", "#7D7F7A", 0.85))
    prim("cube", (0, 0, 0.42), (0.9, 0.3, 0.06), mat("stone2", "#A9744F", 0.8))


def stitching():
    prim("cyl", (0, 0, 0.5), (0.35, 0.35, 0.45), mat("thread", "#B5392B", 0.8, sheen=0.5))
    for z in (0.02, 0.98): prim("cyl", (0, 0, z), (0.45, 0.45, 0.06), mat("spool", "#B88A55", 0.6))
    prim("cyl", (0.5, -0.3, 0.6), (0.025, 0.025, 0.7), mat("needle", "#C8CDD0", 0.2, 1.0), rot=(0, math.radians(30), 0))


def boots():
    leather = mat("leather", "#5A3A22", 0.55)
    prim("cube", (0, 0, 0.55), (0.3, 0.3, 0.5), leather)
    prim("cube", (0.3, 0, 0.14), (0.55, 0.3, 0.14), leather)
    prim("cube", (0.2, 0, 0.02), (0.65, 0.32, 0.04), mat("sole", "#1E1A16", 0.8))


def lanolin():
    prim("cyl", (0, 0, 0.55), (0.35, 0.35, 0.55), mat("glass", "#E8C66A", 0.15))
    prim("cyl", (0, 0, 1.2), (0.14, 0.14, 0.12), mat("glass2", "#E8C66A", 0.15))
    prim("cyl", (0, 0, 1.36), (0.16, 0.16, 0.06), mat("cork", "#8A6236", 0.8))
    prim("cube", (0, -0.34, 0.55), (0.25, 0.02, 0.22), mat("label", "#F2EDE2", 0.8))


def contract():
    prim("cube", (0, 0, 0.05), (0.6, 0.8, 0.02), mat("paper", "#F2EDE2", 0.8), rot=(0, 0, math.radians(12)))
    prim("cyl", (0.1, -0.2, 0.1), (0.16, 0.16, 0.04), mat("seal", "#B5392B", 0.4))
    for k in range(4): prim("cube", (0.05 * k - 0.1, 0.45 - 0.18 * k, 0.08), (0.4, 0.02, 0.005), mat("ink%d" % k, "#2B2B2B", 0.8), rot=(0, 0, math.radians(12)))


def press():
    model("Baler")()


def saddlebags():
    leather = mat("leather", "#7A4A28", 0.55)
    for s in (-1, 1): prim("cube", (0, s * 0.45, 0.4), (0.45, 0.18, 0.4), leather)
    prim("cube", (0, 0, 0.82), (0.45, 0.6, 0.05), mat("strap", "#5A3A22", 0.6))


def botblades():
    steel = mat("blade", "#C8CDD0", 0.25, 1.0)
    prim("cyl", (0, 0, 0.1), (0.7, 0.7, 0.03), steel)
    for k in range(4): prim("cube", (0, 0, 0.14), (0.75, 0.08, 0.02), steel, rot=(0, 0, k * math.pi / 4))
    prim("cyl", (0, 0, 0.2), (0.15, 0.15, 0.08), mat("hub", "#2B2B2B", 0.5))


def silo():
    prim("cyl", (0, 0, 1.0), (0.45, 0.45, 1.0), mat("silo", "#B9BFC2", 0.4, 0.8))
    prim("cone", (0, 0, 2.2), (0.48, 0.48, 0.25), mat("roof", "#B5392B", 0.5))


def sheepdog():
    load("Dog", prop_colour)


ICONS = {
    "tool0": tool("NailA", "NailB", spread=10), "tool1": tool("KitchenA", "KitchenB", spread=10), "tool2": tool("ShearsA", "ShearsB", spread=9),
    "tool3": tool("ClippersA", "ClippersB"), "tool4": tool("TrimmerA", "TrimmerB"),
    "tool5": tool("MowerA", "MowerB", (0, -0.57, 1.25)), "tool6": tool("RideOnA", "RideOnB", (0, 0.16, 0.62), tilt=55),
    "tool7": tool("CombineA", "CombineB", (0, -2.2, 4.6)),
    "shop": tool("ShearsA", "ShearsB", spread=9),
    "carry0": pockets, "carry1": sack, "carry2": backpack, "carry3": wheelbarrow, "bag": sack,
    "basket": model("Basket"), "baler": model("Baler"), "truck": lorry("LorrySmall", -1.45, 3),
    "carding": model("Carding"), "spinning": model("Spinning"), "loom": model("Loom"), "knitting": model("Knitting"),
    "chute": chute, "sweater": sweater,
    "whetstone": whetstone, "stitching": stitching, "boots": boots, "lanolin": lanolin, "contract": contract,
    "press": press, "truck2": lorry("LorryLong", -2.62, 5),
    "sheepdog": sheepdog, "saddlebags": saddlebags, "baabot": lambda: load("BaaBot", bot_colour, "tool"), "botblades": botblades, "silo": silo,
}


def render(name, build):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build()
    obs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    # Frame: centre the bounds, scale so the longest side is 2 units.
    lo = Vector((1e9,) * 3); hi = Vector((-1e9,) * 3)
    dg = bpy.context.evaluated_depsgraph_get()
    for o in obs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c); lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    centre = (lo + hi) / 2; size = max(hi - lo)
    root = bpy.data.objects.new("Root", None); bpy.context.collection.objects.link(root)
    for o in obs:
        o.location = o.location - centre
        o.parent = root
    root.scale = (2.0 / size,) * 3
    # Long thin things (hand tools) lie on the diagonal; the rest turn a little.
    ext = hi - lo
    thin = name.startswith("tool") and int(name[4:]) <= 4 or name == "shop"
    root.rotation_euler = (0, 0, math.radians(-20))
    if name == "sheepdog": root.rotation_euler = (0, 0, math.radians(-105))   # face and white ruff towards the camera
    if thin:
        # Long axis across the view (the camera looks along -53 degrees) and tilted up 35.
        if ext.x >= ext.y: root.rotation_euler = (0, math.radians(-35), math.radians(37))
        else: root.rotation_euler = (math.radians(35), 0, math.radians(-53))

    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True
    sc.render.resolution_x = sc.render.resolution_y = 256
    sc.render.film_transparent = True
    sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Punchy"
    world = bpy.data.worlds.new("W"); sc.world = world; world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.5, 0.45, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.6

    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam)
    cam.data.type = "ORTHO"; cam.data.ortho_scale = 2.25 if thin else 2.7
    d = Vector((2.4, -3.2, 2.2)); cam.location = d
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler(); sc.camera = cam
    # Fit the frame to the object as the camera sees it (8% margin), so every icon fills its tile.
    bpy.context.view_layer.update()
    inv = cam.matrix_world.inverted(); ex = 0.0
    for o in obs:
        for v in o.data.vertices:
            p = inv @ (o.matrix_world @ v.co); ex = max(ex, abs(p.x), abs(p.y))
    if ex > 0: cam.data.ortho_scale = 2 * ex * 1.08
    key = bpy.data.objects.new("Key", bpy.data.lights.new("Key", "AREA")); sc.collection.objects.link(key)
    key.data.energy = 900; key.data.size = 3; key.location = (-2.5, -3.0, 4.0)
    key.rotation_euler = (-key.location).to_track_quat("-Z", "Y").to_euler()
    rim = bpy.data.objects.new("Rim", bpy.data.lights.new("Rim", "AREA")); sc.collection.objects.link(rim)
    rim.data.energy = 1100; rim.data.size = 1.5; rim.data.color = (1.0, 0.85, 0.65); rim.location = (2.5, 3.0, 2.5)
    rim.rotation_euler = (-rim.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = os.path.join(OUT, name + ".png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    only = [a for a in sys.argv[3:]]
    for name, build in ICONS.items():
        if only and name not in only: continue
        render(name, build)
        print("[icon]", name)

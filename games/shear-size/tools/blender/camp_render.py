"""Preview renders of the camp, to judge the models without Unity.

Run headless:  python3 camp_render.py <models-dir> <out-dir> [shot-name ...]
Loads the camp's .bytes meshes, shades them roughly as the Prop shader does (vertex colour
as sRGB albedo, A as roughness, damp at the foot, bleached tops), stands them on a meadow
with the game's mud patch under the game's evening sun (18 degrees up), and renders 19.5:9
frames with the game's 55 degree lens from a 1.7 m eye at 4 m, 10 m and 25 m, and each prop
of the review list (REVIEW) from 3 m, 8 m and 20 m.
"""
import math, os, random, struct, sys
import bpy
from mathutils import Matrix, Vector

SUN_FORWARD = Vector((0.909, -0.278, -0.309))   # WorldBuilder.SunForward in Blender axes
W, H = 1560, 720


def load(path, name, grain=1.0, plain=None, weave=False, at=None):
    b = open(path, "rb").read()
    nv, ni = struct.unpack_from("<ii", b, 0)
    verts, nrm, cols = [], [], []
    for i in range(nv):
        x, y, z, nx, ny, nz, r, g, bl, a = struct.unpack_from("<6f4B", b, 8 + 28 * i)
        verts.append((x, z, y)); nrm.append((nx, nz, ny))
        c = [(v / 255.0) ** 2.2 for v in (r, g, bl)] if plain is None else list(plain)
        foot = min(1.0, max(0.0, (0.25 - y) / 0.25)) * 0.6
        c = [v * (1.0 - 0.45 * foot) for v in c]
        top = max(0.0, ny) * 0.25 * grain
        c = [v + (0.32 - v) * top for v in c]
        cols.append((*c, a / 255.0))
    idx = struct.unpack_from(f"<{ni}i", b, 8 + 28 * nv)
    faces = [(idx[i], idx[i + 2], idx[i + 1]) for i in range(0, ni, 3)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    attr = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    attr.data.foreach_set("color", [v for c in cols for v in c])
    for p in me.polygons: p.use_smooth = True
    me.normals_split_custom_set_from_vertices(nrm)
    ob = bpy.data.objects.new(name, me)
    if at: ob.matrix_world = at
    bpy.context.collection.objects.link(ob)
    mat = bpy.data.materials.new(name); mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    a = nt.nodes.new("ShaderNodeAttribute"); a.attribute_name = "Col"
    tex = nt.nodes.new("ShaderNodeTexNoise"); tex.inputs["Scale"].default_value = 9.0
    mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (0.15, 1.4, 1.4)
    co = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(co.outputs["Object"], mp.inputs["Vector"]); nt.links.new(mp.outputs["Vector"], tex.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeMapRange")
    ramp.inputs["From Min"].default_value = 0.3; ramp.inputs["From Max"].default_value = 0.7
    ramp.inputs["To Min"].default_value = 1.0 - 0.35 * grain; ramp.inputs["To Max"].default_value = 1.0 + 0.2 * grain
    nt.links.new(tex.outputs["Fac"], ramp.inputs["Value"])
    mul = nt.nodes.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs["Factor"].default_value = 1.0
    nt.links.new(a.outputs["Color"], mul.inputs["A"]); nt.links.new(ramp.outputs["Result"], mul.inputs["B"])
    colour = mul.outputs["Result"]
    detail = min(1.0, grain * 4.0)
    if detail > 0:   # the shader's blotches and fine tooth
        for scale, amount in ((3.1, 0.15), (85.0, 0.09)):
            nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = scale; nz.inputs["Detail"].default_value = 0.0
            nt.links.new(co.outputs["Object"], nz.inputs["Vector"])
            mr = nt.nodes.new("ShaderNodeMapRange")
            mr.inputs["From Min"].default_value = 0.25; mr.inputs["From Max"].default_value = 0.75
            mr.inputs["To Min"].default_value = 1.0 - amount * detail; mr.inputs["To Max"].default_value = 1.0 + amount * detail
            nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
            m2 = nt.nodes.new("ShaderNodeMix"); m2.data_type = "RGBA"; m2.blend_type = "MULTIPLY"; m2.inputs["Factor"].default_value = 1.0
            nt.links.new(colour, m2.inputs["A"]); nt.links.new(mr.outputs["Result"], m2.inputs["B"])
            colour = m2.outputs["Result"]
    if weave:        # the shader's 9 mm plain weave, laid on along the surface's main axis
        n = 64
        px = []
        for y in range(n):
            for x in range(n):
                u, v = x / (n / 2), y / (n / 2)
                over = (int(u) + int(v)) % 2
                across = ((u % 1.0) if over else (v % 1.0)) * 2.0 - 1.0
                k = 0.56 + 0.66 * (1.0 - across * across)
                px += [k * 0.75, k * 0.75, k * 0.75, 1.0]
        img = bpy.data.images.new("weave", n, n, alpha=False, float_buffer=True); img.colorspace_settings.name = "Non-Color"
        img.pixels.foreach_set(px)
        tex2 = nt.nodes.new("ShaderNodeTexImage"); tex2.image = img; tex2.projection = "BOX"; tex2.projection_blend = 0.0
        mp2 = nt.nodes.new("ShaderNodeMapping"); mp2.inputs["Scale"].default_value = (55.0, 55.0, 55.0)
        nt.links.new(co.outputs["Object"], mp2.inputs["Vector"]); nt.links.new(mp2.outputs["Vector"], tex2.inputs["Vector"])
        gain = nt.nodes.new("ShaderNodeMix"); gain.data_type = "RGBA"; gain.blend_type = "MULTIPLY"; gain.inputs["Factor"].default_value = 1.0
        up = nt.nodes.new("ShaderNodeVectorMath"); up.operation = "SCALE"; up.inputs["Scale"].default_value = 1.0 / 0.75
        nt.links.new(tex2.outputs["Color"], up.inputs[0])
        nt.links.new(colour, gain.inputs["A"]); nt.links.new(up.outputs["Vector"], gain.inputs["B"])
        colour = gain.outputs["Result"]
        bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.6; bump.inputs["Distance"].default_value = 0.002
        nt.links.new(tex2.outputs["Color"], bump.inputs["Height"]); nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(colour, bsdf.inputs["Base Color"])
    nt.links.new(a.outputs["Alpha"], bsdf.inputs["Roughness"])
    bsdf.inputs["Specular IOR Level"].default_value = 0.25
    if os.environ.get("CHECK"):   # Unity culls back faces: show any the camera can see in magenta
        geo = nt.nodes.new("ShaderNodeNewGeometry"); em = nt.nodes.new("ShaderNodeEmission"); mixs = nt.nodes.new("ShaderNodeMixShader")
        em.inputs["Color"].default_value = (1, 0, 1, 1); em.inputs["Strength"].default_value = 3.0
        outn = [n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"][0]
        nt.links.new(geo.outputs["Backfacing"], mixs.inputs["Fac"]); nt.links.new(bsdf.outputs["BSDF"], mixs.inputs[1]); nt.links.new(em.outputs["Emission"], mixs.inputs[2])
        nt.links.new(mixs.outputs["Shader"], outn.inputs["Surface"])
    me.materials.append(mat)
    return ob


def mud(x, z):
    """WorldBuilder.Mud."""
    c = lambda v: min(1.0, max(0.0, v))
    basket = c((3.2 - math.hypot(x - 118.0, z - 52.0)) / 1.4)
    ax, az, bx, bz = 118.0, 52.0, 116.5, 48.6
    t = c(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2))
    path = c((1.0 - math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t))) / 0.6) * 0.8
    return max(basket, path)


def meadow():
    random.seed(2)
    # Ground: a fine patch round the camp carrying the mud, on a wide green plane.
    x0, x1, z0, z1, step = 104.0, 140.0, 40.0, 66.0, 0.25
    nx, nz = int((x1 - x0) / step), int((z1 - z0) / step)
    verts = [(x0 + i * step, z0 + j * step, 0.0) for j in range(nz + 1) for i in range(nx + 1)]
    faces = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(nz) for i in range(nx)]
    far = len(verts)
    verts += [(-600, -600, -0.01), (800, -600, -0.01), (800, 700, -0.01), (-600, 700, -0.01)]
    faces.append((far, far + 1, far + 2, far + 3))
    cols = []
    for (x, z, _) in verts:
        m = mud(x, z); m = min(1.0, max(0.0, (m - 0.3) / 0.4))
        g = (0.085 + random.uniform(-0.01, 0.01), 0.15 + random.uniform(-0.02, 0.02), 0.03)
        d = (0.085, 0.060, 0.038)
        cols.append((*[g[k] + (d[k] - g[k]) * m for k in range(3)], 1.0))
    blades_v, blades_f, blades_c = [], [], []
    for _ in range(160000):
        x, z = random.uniform(x0, x1), random.uniform(z0, z1)
        if random.random() < mud(x, z) * 0.93: continue
        h = random.uniform(0.12, 0.3); a = random.uniform(0, 2 * math.pi); w = 0.012
        lean = Vector((random.uniform(-0.08, 0.08), random.uniform(-0.08, 0.08), h))
        b = len(blades_v)
        blades_v += [(x - w * math.cos(a), z - w * math.sin(a), 0), (x + w * math.cos(a), z + w * math.sin(a), 0), (x + lean.x, z + lean.y, lean.z)]
        blades_f.append((b, b + 1, b + 2))
        t = random.uniform(0.7, 1.3)
        blades_c += [(0.05 * t, 0.10 * t, 0.02, 1), (0.05 * t, 0.10 * t, 0.02, 1), (0.17 * t, 0.26 * t, 0.045, 1)]
    for name, v, f, c in (("Ground", verts, faces, cols), ("Blades", blades_v, blades_f, blades_c)):
        me = bpy.data.meshes.new(name); me.from_pydata(v, [], f)
        attr = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        attr.data.foreach_set("color", [q for cc in c for q in cc])
        ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
        mat = bpy.data.materials.new(name); mat.use_nodes = True
        a = mat.node_tree.nodes.new("ShaderNodeAttribute"); a.attribute_name = "Col"
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        mat.node_tree.links.new(a.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.9
        me.materials.append(mat)


def light():
    sun = bpy.data.lights.new("Sun", "SUN"); sun.energy = 4.2; sun.color = (1.0, 0.82, 0.62); sun.angle = math.radians(1.5)
    ob = bpy.data.objects.new("Sun", sun); bpy.context.collection.objects.link(ob)
    ob.rotation_euler = SUN_FORWARD.to_track_quat("-Z", "Y").to_euler()
    world = bpy.data.worlds.new("Sky"); world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes["Background"]
    co = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[0].color = (0.75, 0.72, 0.62, 1)
    ramp.color_ramp.elements[1].position = 0.45; ramp.color_ramp.elements[1].color = (0.25, 0.42, 0.75, 1)
    nt.links.new(co.outputs["Generated"], sep.inputs["Vector"]); nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"]); bg.inputs["Strength"].default_value = 1.0
    bpy.context.scene.world = world


SHOTS = {
    # name: (eye x, z, look-at x, height, z)
    "basket-4m": ((119.6, 48.4), (118.0, 0.35, 52.0)),
    "basket-2m": ((119.3, 50.4), (118.0, 0.3, 52.0)),
    "camp-10m": ((124.1, 44.1), (119.5, 0.8, 52.0)),
    "camp-25m": ((133.3, 32.2), (121.0, 1.0, 52.0)),
    "capture-view": ((114.5, 56.5), (121.5, 0.6, 49.5)),
    "awning-4m": ((124.9, 50.5), (127.0, 0.9, 53.8)),
    "awning-10m": ((121.0, 46.2), (126.0, 0.9, 53.8)),
    "table-2m": ((125.6, 51.3), (127.0, 0.75, 53.6)),
    "lantern-4m": ((117.0, 51.2), (119.3, 1.3, 54.4)),
    "sign-trough-4m": ((124.4, 47.9), (121.9, 0.7, 51.0)),
    "hurdles-4m": ((125.6, 60.6), (127.6, 0.6, 56.3)),
    "seat-bale-4m": ((119.0, 51.9), (116.2, 0.3, 54.6)),
    "sacks-4m": ((129.6, 50.2), (128.1, 0.5, 53.6)),
    "press-front": ((121.3, 53.4), (119.25, 0.95, 51.2)),
    "press-back": ((117.6, 49.4), (119.25, 0.95, 51.2)),
    "press-sun": ((117.2, 53.3), (119.25, 0.95, 51.2)),
    "press-door": ((119.7, 53.1), (119.2, 0.85, 51.3)),
    "press-15m": ((112.0, 64.3), (119.25, 1.0, 51.2)),
    "oak-25m": ((131.0, 44.0), (148.0, 6.0, 30.0)),
    "oak-60m": ((112.0, 78.0), (146.0, 6.0, 32.0)),
}

# The prop review (critique v4, item 5): each prop from 3, 8 and 20 m, the sun to one side.
# name: (look-at x, height, z), (direction from it to the eye, x and z)
REVIEW = {
    "sack": ((118.55, 0.4, 55.0), (-0.39, 0.92)),
    "sacks-awning": ((128.1, 0.4, 53.5), (0.40, -0.92)),
    "sign": ((121.0, 1.2, 49.9), (-0.2, 0.98)),
    "trough": ((122.4, 0.4, 51.6), (-0.2, -0.98)),
    "table": ((127.0, 0.7, 53.6), (-0.67, -0.74)),
    "post": ((119.2, 1.0, 54.4), (-0.75, -0.66)),
    "hurdles": ((127.6, 0.6, 56.3), (-0.42, 0.91)),
    "straw": ((118.9, 0.0, 50.6), (0.5, -0.87)),
}
for _name, (_at, _dir) in REVIEW.items():
    for _d in (3, 8, 20):
        _k = _d / math.hypot(*_dir)
        SHOTS[f"{_name}-{_d}m"] = ((_at[0] + _dir[0] * _k, _at[2] + _dir[1] * _k), _at)


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]   # under Blender, or as a module
    args = [a for a in argv if not a.endswith(".py")]
    models, out, only = args[0], args[1], args[2:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.samples = int(os.environ.get("SAMPLES", "48")); sc.cycles.use_denoising = not os.environ.get("CHECK")
    if os.environ.get("CHECK"): sc.cycles.max_bounces = 0       # or the magenta lights everything round it
    scale = float(os.environ.get("SCALE", "1"))
    sc.render.resolution_x, sc.render.resolution_y = int(W * scale), int(H * scale)
    sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 90
    sc.view_settings.view_transform = "Standard"
    here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Assets", "Resources", "Models")
    for name, grain in (("Basket", 1.0), ("CampTimber", 1.0), ("CampSoft", 0.15), ("CampSacks", 0.15), ("CampStraw", 0.15), ("Oak", 0.15), ("Baler", 1.0), ("Ladder", 1.0)):
        if name == "Baler" and not os.environ.get("BALER"): continue
        p = os.path.join(models, name + ".bytes")
        if not os.path.exists(p): p = os.path.join(here, name + ".bytes")
        if os.path.exists(p): load(p, name, grain, weave=name == "CampSacks").visible_shadow = name != "CampStraw"   # as CampDressing.cs
    if os.environ.get("BALER"):          # the parked lorry, put together as the numbers of lorry.py say
        park = Matrix.Translation((125.5, 46.5, 0)) @ Matrix.Rotation(math.radians(-20), 4, "Z"); half = Matrix.Rotation(math.pi, 4, "Z")
        parts = [("LorrySmall", Matrix())] + [("Bale", Matrix.Translation((-0.56 - 0.75 * k, 0, 1.03))) for k in range(3)]
        for w, x, y in (("LorryWheelF", 1.70, 0.875), ("LorryWheelR", -1.45, 0.805)): parts += [(w, Matrix.Translation((x, y, 0.432))), (w, Matrix.Translation((x, -y, 0.432)) @ half)]
        for name, m in parts:
            p = os.path.join(models, name + ".bytes")
            load(p if os.path.exists(p) else os.path.join(here, name + ".bytes"), name, 0.15, at=park @ m)
    p = os.path.join(here, "Hoof.bytes")
    if os.path.exists(p): load(p, "Hoof", 0.0, plain=(0.10, 0.09, 0.08))
    meadow(); light()
    cam = bpy.data.cameras.new("Cam"); cam.sensor_fit = "VERTICAL"; cam.angle_y = 2.0 * math.atan(math.tan(math.radians(27.5)) / float(os.environ.get("ZOOM", "1")));   # ZOOM=3: a closer look, for checking only cam.clip_start = 0.1; cam.clip_end = 2000
    ob = bpy.data.objects.new("Cam", cam); bpy.context.collection.objects.link(ob); sc.camera = ob
    os.makedirs(out, exist_ok=True)
    for name, (eye, at) in SHOTS.items():
        if only and name not in only: continue
        e = Vector((eye[0], eye[1], 2.0 if name == "capture-view" else 1.7))
        ob.location = e
        ob.rotation_euler = (Vector((at[0], at[2], at[1])) - e).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(out, name + ".jpg")
        bpy.ops.render.render(write_still=True)
        print("[render]", sc.render.filepath)


if __name__ == "__main__":
    main()

"""Preview renders of the lorry and baler tiers, to judge the models without Unity.

Run headless:  python3 tiers_render.py <models-dir> <out-dir> [shot-name ...]
Stands the three lorries (lorry.py, semi.py) and the three balers (press.py, balers.py) on a
meadow under the game's evening sun, put together as their scripts' numbers say, and renders
the SHOTS. Meshes that <models-dir> lacks are read from Assets/Resources/Models.
Materials/Lorry is imitated per vertex (what the class in A means, a little of its wear, the
baked occlusion); Materials/Prop is read as camp_render.py reads it, with a low grain for
steel. CHECK=1 shows in magenta any back face the camera can see.
"""
import math, os, struct, sys
import bpy
from mathutils import Matrix, Vector, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import camp_render

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Assets", "Resources", "Models")
SUN_FORWARD = Vector((0.909, -0.278, -0.309))
MODELS = "/tmp"


def path(name):
    p = os.path.join(MODELS, name + ".bytes")
    return p if os.path.exists(p) else os.path.join(HERE, name + ".bytes")


def lorry(name, at, lift=0.0):
    """A mesh for Materials/Lorry: class and wear in A, occlusion in the normal's length."""
    b = open(path(name), "rb").read()
    nv, ni = struct.unpack_from("<ii", b, 0)
    verts, nrm, cols, rough, metal = [], [], [], [], []
    rust, pale, dust = Vector((0.105, 0.040, 0.016)), Vector((0.155, 0.070, 0.032)), Vector((0.185, 0.155, 0.112))
    for i in range(nv):
        x, y, z, nx, ny, nz, r, g, bl, a = struct.unpack_from("<6f4B", b, 8 + 28 * i)
        p = Vector((x, z, y)); n = Vector((nx, nz, ny)); ln = n.length
        rolls = ln > 1.5; ao = min(1.0, ln - 2.0 if rolls else ln); n = n / max(ln, 1e-6)
        code = a + 0.2; kind = int(code // 32); w = min(1.0, (code - kind * 32) / 31.0)
        edge, seam = max(0.0, w * 2 - 1), max(0.0, 1 - w * 2)
        c = Vector([(v / 255.0) ** 2.2 for v in (r, g, bl)])
        broad = 0.5 + 0.5 * noise.noise(p * 2.3 + Vector((5, 5, 5))); mid = 0.5 + 0.5 * noise.noise(p * 14.0); fine = 0.5 + 0.5 * noise.noise(p * 50.0)
        h = (lift + 0.32 - math.hypot(p.x, p.z)) if rolls else p.z + lift
        up = 0.0 if rolls else max(0.0, n.z)
        ro, me = 0.6, 0.0
        if kind == 0:
            lum = c.dot(Vector((0.3, 0.59, 0.11))); fade = min(1.0, max(0.0, 0.2 + 0.65 * up + (broad - 0.5) * 1.1))
            c = c.lerp((Vector((lum, lum, lum)).lerp(c, 0.62)) * 1.75 + Vector((0.008, 0.008, 0.008)), fade * 0.55)
            rub = edge * (0.1 + 0.62 * broad) + (mid - 0.5) * 0.7 + (fine - 0.5) * 0.4
            low = 1.0 - min(1.0, max(0.0, (h - 0.64) / 0.26))
            wet = seam * 0.4 + low * 0.3 + (broad - 0.5) * 0.4 + (mid - 0.5) * 0.65 + (fine - 0.5) * 0.3
            ru = min(1.0, max(0.0, (wet - 0.34) / 0.16)); bare = min(1.0, max(0.0, (rub - 0.44) / 0.12))
            c = c.lerp(Vector((0.075, 0.035, 0.024)), bare * 0.8); c = c.lerp(rust.lerp(pale, fine), ru * 0.9)
            ro = 0.45 + 0.3 * fade + 0.3 * max(ru, bare)
        elif kind == 1:
            ru = min(1.0, max(0.0, (broad * 0.4 + mid * 0.35 + fine * 0.25 + (1 - w) * 0.1 - 0.42) / 0.24))
            c = c.lerp(rust.lerp(pale, fine) * 0.55, ru * 0.62); me = 0.5 * (1 - ru); ro = 0.5 + 0.38 * ru
        elif kind == 2: me, ro = 0.9, 0.28; c = c * 0.9
        elif kind == 3: c = c * (1.0 + 0.5 * edge) * (1 - 0.5 * seam); c = c.lerp(dust * 0.7, 0.15 + 0.18 * mid); ro = 0.88
        elif kind == 4: c = Vector((0.02, 0.022, 0.022)) + c * 0.25 * (1 - w); ro = 0.08
        elif kind == 5: c = c * (0.75 + 0.5 * mid) ; c = c.lerp(Vector((0.19, 0.185, 0.17)), 0.35 + 0.3 * up); ro = 0.85
        elif kind == 6: c = c * (0.85 + 0.3 * mid); ro = 0.95
        if kind != 4:                                               # dust on top, dried mud below
            c = c.lerp(dust, 0.30 * up * (0.5 + broad)); mud = max(0.0, min(1.0, (0.75 - h) / 0.6 + (broad - 0.5) * 0.6))
            c = c.lerp(Vector((0.150, 0.116, 0.078)), 0.55 * mud); ro = ro + (0.9 - ro) * 0.5 * mud
        c = c * (0.30 + 0.70 * ao)
        verts.append(tuple(p + n * 0.0015)); nrm.append(tuple(n)); cols.append((c.x, c.y, c.z, 1.0)); rough.append(min(1.0, ro)); metal.append(me)
    return mesh(name, b, nv, ni, verts, nrm, cols, rough, metal, at)


def mesh(name, b, nv, ni, verts, nrm, cols, rough, metal, at):
    idx = struct.unpack_from(f"<{ni}i", b, 8 + 28 * nv)
    faces = [(idx[i], idx[i + 2], idx[i + 1]) for i in range(0, ni, 3)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces)
    me.color_attributes.new("Col", "FLOAT_COLOR", "POINT").data.foreach_set("color", [v for c in cols for v in c])
    for nm, vals in (("Rough", rough), ("Metal", metal)): me.attributes.new(nm, "FLOAT", "POINT").data.foreach_set("value", vals)
    for p in me.polygons: p.use_smooth = True
    me.normals_split_custom_set_from_vertices(nrm)
    ob = bpy.data.objects.new(name, me); ob.matrix_world = at
    bpy.context.collection.objects.link(ob)
    mat = bpy.data.materials.get("Lorry")
    if mat is None:
        mat = bpy.data.materials.new("Lorry"); mat.use_nodes = True
        nt = mat.node_tree; bsdf = nt.nodes["Principled BSDF"]
        a = nt.nodes.new("ShaderNodeAttribute"); a.attribute_name = "Col"
        co = nt.nodes.new("ShaderNodeTexCoord"); nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 40.0; nz.inputs["Detail"].default_value = 3.0
        nt.links.new(co.outputs["Object"], nz.inputs["Vector"])
        mr = nt.nodes.new("ShaderNodeMapRange"); mr.inputs["From Min"].default_value = 0.3; mr.inputs["From Max"].default_value = 0.7; mr.inputs["To Min"].default_value = 0.86; mr.inputs["To Max"].default_value = 1.12
        nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
        mul = nt.nodes.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs["Factor"].default_value = 1.0
        nt.links.new(a.outputs["Color"], mul.inputs["A"]); nt.links.new(mr.outputs["Result"], mul.inputs["B"])
        nt.links.new(mul.outputs["Result"], bsdf.inputs["Base Color"])
        for nm, inp in (("Rough", "Roughness"), ("Metal", "Metallic")):
            q = nt.nodes.new("ShaderNodeAttribute"); q.attribute_name = nm; nt.links.new(q.outputs["Fac"], bsdf.inputs[inp])
        if os.environ.get("CHECK"):
            geo = nt.nodes.new("ShaderNodeNewGeometry"); em = nt.nodes.new("ShaderNodeEmission"); mixs = nt.nodes.new("ShaderNodeMixShader")
            em.inputs["Color"].default_value = (1, 0, 1, 1); em.inputs["Strength"].default_value = 3.0
            outn = [n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"][0]
            nt.links.new(geo.outputs["Backfacing"], mixs.inputs["Fac"]); nt.links.new(bsdf.outputs["BSDF"], mixs.inputs[1]); nt.links.new(em.outputs["Emission"], mixs.inputs[2])
            nt.links.new(mixs.outputs["Shader"], outn.inputs["Surface"])
        cull(mat)
    me.materials.append(mat)
    return ob


def cull(mat):
    """Unity draws no back faces: let the camera see through them, as it will there."""
    if os.environ.get("CHECK"): return
    nt = mat.node_tree; outn = [n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"][0]; was = outn.inputs["Surface"].links[0].from_socket
    geo = nt.nodes.new("ShaderNodeNewGeometry"); clear = nt.nodes.new("ShaderNodeBsdfTransparent"); mixs = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(geo.outputs["Backfacing"], mixs.inputs["Fac"]); nt.links.new(was, mixs.inputs[1]); nt.links.new(clear.outputs["BSDF"], mixs.inputs[2])
    nt.links.new(mixs.outputs["Shader"], outn.inputs["Surface"])


def prop(name, at, grain=0.12):
    ob = camp_render.load(path(name), name + "@", grain, at=at)
    cull(ob.data.materials[0])
    for v in ob.data.vertices: v.co += v.normal * 0.0015         # a sheet's two sides lie in one plane: part them for the ray tracer
    return ob


def ground():
    bpy.ops.mesh.primitive_plane_add(size=3000)
    g = bpy.data.materials.new("Grass"); g.use_nodes = True
    nt = g.node_tree; bsdf = nt.nodes["Principled BSDF"]; bsdf.inputs["Roughness"].default_value = 0.95
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 90.0; nz.inputs["Detail"].default_value = 8.0
    big = nt.nodes.new("ShaderNodeTexNoise"); big.inputs["Scale"].default_value = 0.6; big.inputs["Detail"].default_value = 3.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.045, 0.085, 0.02, 1); ramp.color_ramp.elements[1].color = (0.12, 0.19, 0.045, 1)
    mud = nt.nodes.new("ShaderNodeValToRGB"); mud.color_ramp.elements[0].position = 0.52; mud.color_ramp.elements[1].position = 0.62
    mud.color_ramp.elements[0].color = (0, 0, 0, 1); mud.color_ramp.elements[1].color = (1, 1, 1, 1)
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.inputs["B"].default_value = (0.085, 0.062, 0.04, 1)
    nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(big.outputs["Fac"], mud.inputs["Fac"])
    nt.links.new(mud.outputs["Color"], mix.inputs["Factor"]); nt.links.new(ramp.outputs["Color"], mix.inputs["A"]); nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.5; bump.inputs["Distance"].default_value = 0.05
    nt.links.new(nz.outputs["Fac"], bump.inputs["Height"]); nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bpy.context.object.data.materials.append(g)


T = Matrix.Translation
RZ = lambda deg: Matrix.Rotation(math.radians(deg), 4, "Z")
HALF = RZ(180)


def bales(at, first, floor, row, layers, short=0):
    n = row * layers - short
    for k in range(n):
        lorry("Bale", at @ T((first - 0.75 * (k % row), 0.03 * ((k * 5) % 3 - 1), floor + 0.68 * (k // row))) @ RZ(((k * 7) % 5 - 2) * 0.8))


def small_lorry(at, long=False, layers=1):
    rear = -2.62 if long else -1.45
    lorry("LorryLong" if long else "LorrySmall", at)
    if layers > 1: lorry("LorryLongStakes" if long else "LorrySmallStakes", at)
    for w, x, y in (("LorryWheelF", 1.70, 0.875), ("LorryWheelR", rear, 0.805)):
        lorry(w, at @ T((x, y, 0.432)), 0.432); lorry(w, at @ T((x, -y, 0.432)) @ HALF, 0.432)
    bales(at, -0.56, 1.03, 5 if long else 3, layers)


def semi(at, bend=0.0, layers=2, short=3):
    import semi as S
    lorry("SemiTractor", at)
    hitch = at @ T((S.KING, 0, 0)) @ RZ(bend)
    lorry("SemiTrailer", hitch)
    for w, x, y, m in [("SemiWheelF", S.FRONT, S.FRONT_Y, at), ("SemiWheelR", S.REAR, S.REAR_Y, at)] + [("SemiWheelR", x, S.REAR_Y, hitch) for x in S.AXLES]:
        lorry(w, m @ T((x, y, S.AXLE)) @ RZ(37 * x), S.AXLE); lorry(w, m @ T((x, -y, S.AXLE)) @ HALF, S.AXLE)
    if layers: bales(hitch, S.FIRST, S.FLOOR, S.PER_ROW, layers, short)


def baler(tier, at, stroke=0.5):
    if tier == 1:
        prop("Baler", at @ T((-119.15, -51.2, 0)), 1.0); prop("PressRam", at @ T((0, 0, 1.25)), 1.0)
        return
    import balers as B
    spec = B.TIERS[tier]
    prop(spec["body"], at)
    a, c = Vector(spec["ram_rest"]), Vector(spec["ram_end"])
    prop(spec["ram"], at @ T(a.lerp(c, stroke)))


def scene_semi(m): semi(m, 0.0)
def scene_semi_empty(m): semi(m, 0.0, 0)
def scene_semi_turn(m): semi(m, 28.0, 3, 5)
def scene_lorries(m):
    small_lorry(m @ T((0.5, 7.0, 0))); small_lorry(m @ T((1.0, 3.3, 0)), True, 2); semi(m @ T((2.0, -0.8, 0)))
def scene_baler2(m): baler(2, m)
def scene_baler3(m): baler(3, m)
def scene_balers(m):
    baler(1, m @ T((0, 3.6, 0))); baler(2, m @ T((0, 0.6, 0))); baler(3, m @ T((0, -3.4, 0)), 0.3)
    lorry("Bale", m @ T((-1.6, 3.6, 0)) @ RZ(20), 0)


# name: (scene, the scene's turn about z in degrees (the sun stays), eye and look-at in the scene's own axes, vertical field of view)
SHOTS = {
    "semi-front": (scene_semi, 140, (8.2, 5.6, 1.7), (-1.2, 0, 1.3), 34),
    "semi-rear": (scene_semi, -35, (-13.0, 6.0, 1.7), (-2.6, 0, 1.3), 34),
    "semi-side": (scene_semi, -60, (-2.0, 12.0, 1.7), (-2.0, 0, 1.4), 40),
    "semi-cab": (scene_semi, 140, (5.2, 2.9, 1.6), (1.9, 0, 1.45), 34),
    "semi-hitch": (scene_semi_empty, -60, (-0.4, 4.4, 2.3), (-0.2, 0, 1.2), 34),
    "semi-tail": (scene_semi_empty, -35, (-9.2, 3.4, 1.7), (-5.0, 0, 1.0), 34),
    "semi-above": (scene_semi_empty, -60, (2.5, 7.5, 6.0), (-2.2, 0, 1.0), 40),
    "lorries": (scene_lorries, 140, (13.5, 11.5, 1.9), (-1.0, 2.6, 1.2), 34),
    "baler2-front": (scene_baler2, None, (-3.4, 4.6, 1.7), (0.5, 0, 1.6), 40),
    "baler2-back": (scene_baler2, None, (4.6, -4.2, 1.7), (0.5, 0, 1.6), 40),
    "baler2-engine": (scene_baler2, None, (3.2, 2.6, 1.4), (0.9, 0.1, 0.8), 34),
    "baler2-door": (scene_baler2, None, (-1.2, 2.6, 1.5), (0.1, 0.2, 0.9), 34),
    "baler3-front": (scene_baler3, None, (-4.6, 5.6, 1.7), (1.0, 0, 1.0), 40),
    "baler3-back": (scene_baler3, None, (6.8, -4.8, 1.7), (1.3, 0, 1.0), 40),
    "baler3-pack": (scene_baler3, None, (5.4, 4.6, 1.6), (2.0, 0.4, 0.8), 36),
    "baler3-above": (scene_baler3, None, (-2.2, -4.2, 4.4), (0.9, 0, 0.8), 40),
    "baler3-door": (scene_baler3, None, (-3.6, 1.6, 1.5), (0.0, 0, 0.9), 36),
    "balers": (scene_balers, None, (-8.5, 7.5, 1.8), (0.9, 0.0, 1.2), 36),
}


def main():
    global MODELS
    args = [a for a in sys.argv[1:] if not a.endswith(".py")]
    MODELS, out, only = args[0], args[1], args[2:]
    os.makedirs(out, exist_ok=True)
    last = None
    for name, (build, yaw, eye, at, fov) in SHOTS.items():
        if only and name not in only: continue
        if yaw is None: yaw = 163 - math.degrees(math.atan2(eye[1] - at[1], eye[0] - at[0])) + 35      # the sun over the viewer's shoulder
        if (build, yaw) != last:
            bpy.ops.wm.read_factory_settings(use_empty=True)
            sc = bpy.context.scene
            sc.render.engine = "CYCLES"; sc.cycles.samples = int(os.environ.get("SAMPLES", "48")); sc.cycles.use_denoising = not os.environ.get("CHECK"); sc.cycles.transparent_max_bounces = 24
            if os.environ.get("CHECK"): sc.cycles.max_bounces = 0
            scale = float(os.environ.get("SCALE", "1"))
            sc.render.resolution_x, sc.render.resolution_y = int(1400 * scale), int(800 * scale)
            sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 90
            sc.view_settings.view_transform = "Standard"
            build(RZ(yaw)); ground(); camp_render.light()
            cam = bpy.data.cameras.new("Cam"); cam.sensor_fit = "VERTICAL"; cam.clip_start = 0.1; cam.clip_end = 2000
            ob = bpy.data.objects.new("Cam", cam); bpy.context.collection.objects.link(ob); sc.camera = ob
            last = (build, yaw)
        cam.angle_y = math.radians(fov)
        e = RZ(yaw) @ Vector(eye); ob.location = e
        ob.rotation_euler = (RZ(yaw) @ Vector(at) - e).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(out, name + ".jpg")
        bpy.ops.render.render(write_still=True)
        print("[render]", sc.render.filepath)


if __name__ == "__main__":
    main()

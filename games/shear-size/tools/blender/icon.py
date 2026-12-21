"""App icon for Shear Size (art direction: Fable icon brief, 2026-12-21).

A sleeping black-faced sheep too big for the frame and a small pair of red-handled nail
scissors held up in front of it. At home-screen size it reads as three shapes: the black
face, the cream mass running off the edges and the red handles.

Run headless:  python3 icon.py <out.png> [samples]
Blender axes: Z up, +X toward the head, the camera on the +Y side.
"""
import math, os, struct, sys
import bpy
from mathutils import Vector, Euler

OUT = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].endswith(".png") else "/tmp/icon.png"
SAMPLES = int(sys.argv[2]) if len(sys.argv) > 2 else 96


def hexc(h, a=1.0):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (a,)


def material(name, colour, rough=0.6, metal=0.0, sheen=0.0, bump=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; p = nt.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = colour
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if sheen:
        p.inputs["Sheen Weight"].default_value = sheen
    if bump:
        scale, strength, dark = bump
        tc = nt.nodes.new("ShaderNodeTexCoord")  # object space, so scale is per metre
        tex = nt.nodes.new("ShaderNodeTexVoronoi"); tex.inputs["Scale"].default_value = scale
        nt.links.new(tc.outputs["Object"], tex.inputs["Vector"])
        noise = nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = scale * 3; noise.inputs["Detail"].default_value = 8
        nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
        mix = nt.nodes.new("ShaderNodeMath"); mix.operation = "ADD"
        nt.links.new(tex.outputs["Distance"], mix.inputs[0]); nt.links.new(noise.outputs["Fac"], mix.inputs[1])
        b = nt.nodes.new("ShaderNodeBump"); b.inputs["Strength"].default_value = strength
        nt.links.new(mix.outputs[0], b.inputs["Height"]); nt.links.new(b.outputs["Normal"], p.inputs["Normal"])
        if dark:
            ramp = nt.nodes.new("ShaderNodeValToRGB")
            ramp.color_ramp.elements[0].color = dark; ramp.color_ramp.elements[1].color = colour
            ramp.color_ramp.elements[0].position = 0.15; ramp.color_ramp.elements[1].position = 0.6
            nt.links.new(tex.outputs["Distance"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], p.inputs["Base Color"])
    return m


def link(ob, mat):
    bpy.context.collection.objects.link(ob) if ob.name not in bpy.context.collection.objects else None
    ob.data.materials.append(mat)
    return ob


def displace(ob, size, strength, kind="CLOUDS", name="d"):
    t = bpy.data.textures.new(name, kind); t.noise_scale = size
    if kind == "VORONOI": t.distance_metric = "DISTANCE"
    m = ob.modifiers.new(name, "DISPLACE"); m.texture = t; m.strength = strength; m.texture_coords = "GLOBAL"


def ellipsoid(name, centre, radii, mat, subdiv=5, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=1, location=centre, rotation=rot)
    ob = bpy.context.active_object; ob.name = name; ob.scale = radii
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)  # displacement in metres
    ob.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return ob


def load_model(path, name, albedo):
    """A MeshBytes model (Unity axes, world metres) with its masks turned into albedo."""
    data = open(path, "rb").read(); nv, ni = struct.unpack_from("<ii", data, 0); o = 8
    verts, cols = [], []
    for i in range(nv):
        x, y, z, nx, ny, nz, r, g, b, a = struct.unpack_from("<6f4B", data, o); o += 28
        verts.append((x, z, y)); cols.append(albedo(r / 255, g / 255, b / 255, a / 255))
    idx = struct.unpack_from("<%di" % ni, data, o)
    faces = [(idx[i], idx[i + 2], idx[i + 1]) for i in range(0, ni, 3)]
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    for poly in me.polygons: poly.use_smooth = True
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    attr = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for i, c in enumerate(cols): attr.data[i].color = c
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; p = nt.nodes["Principled BSDF"]
    vc = nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name = "Col"
    nt.links.new(vc.outputs[0], p.inputs["Base Color"]); p.inputs["Roughness"].default_value = 0.7
    p.inputs["Sheen Weight"].default_value = 0.3
    me.materials.append(m)
    return ob


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    fleece = material("Fleece", hexc("#EFE9DC"), 0.9, sheen=0.5, bump=(0.8, 1.2, None))
    face = material("Face", hexc("#262220"), 0.6, bump=(2.0, 0.15, None))
    ear_in = material("EarIn", hexc("#E0B4A6"), 0.7)
    grass = material("Grass", hexc("#5E7F3A"), 0.95, bump=(6.0, 0.4, hexc("#3F5A26")))
    steel = material("Steel", (0.78, 0.77, 0.75, 1), 0.42, metal=1.0)
    red = material("Raddle", hexc("#B5392B"), 0.4)
    brass = material("Brass", hexc("#F2B632"), 0.3, metal=1.0)

    # The body: a lumpy cream dome, half buried, far too big for the frame.
    body = ellipsoid("Body", (25, -5, 0), (80, 52, 34), fleece, 6)
    displace(body, 14, 2.5, name="big"); displace(body, 2, 2.2, "VORONOI", "small")

    # The head and the hoof are the game's own models (head.py, hoof.py), so the icon
    # shows the sheep the player meets. Vertex colours there are masks: R face, G wool, B cavity.
    here = os.path.dirname(os.path.abspath(__file__))
    models = os.path.join(here, "..", "..", "Assets", "Resources", "Models")
    def masks_to_albedo(r, g, bl, a):
        if r > 0.5: c = hexc("#262220")
        elif g > 0.5: c = hexc("#EFE9DC")
        else: c = hexc("#3A3430")
        k = 1.0 - 0.55 * bl
        return (c[0] * k, c[1] * k, c[2] * k, 1.0)
    load_model(os.path.join(models, "Head.bytes"), "Head", masks_to_albedo)
    load_model(os.path.join(models, "Horns.bytes"), "Horns", lambda r, g, bl, a: hexc("#%02X%02X%02X" % (int(r * 255), int(g * 255), int(bl * 255))))
    load_model(os.path.join(models, "Hoof.bytes"), "Hoof", lambda r, g, bl, a: hexc("#262220") if r > 0.5 or g < 0.5 else hexc("#EFE9DC"))

    bpy.ops.mesh.primitive_plane_add(size=2000, location=(0, 0, 0))
    bpy.context.active_object.data.materials.append(grass)

    # Camera on the meadow, low, looking up at the face and the fleece wall.
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); bpy.context.collection.objects.link(cam)
    cam.data.lens = 40; cam.data.sensor_width = 36; cam.data.sensor_fit = "HORIZONTAL"
    cam.location = (152, 50, 7)
    aim = Vector((108, 8, 10))
    cam.rotation_euler = (aim - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam

    # Nail scissors 0.3 m in front of the lens, lower right, tips up-left toward the wool.
    rig = bpy.data.objects.new("Scissors", None); bpy.context.collection.objects.link(rig)
    rig.parent = cam
    rig.location = (0.045, -0.045, -0.24)
    rig.rotation_euler = (math.radians(-12), math.radians(-14), math.radians(38))
    for side in (-1, 1):
        half = bpy.data.objects.new("Half", None); bpy.context.collection.objects.link(half)
        half.parent = rig; half.rotation_euler = (0, 0, math.radians(15 * side))
        def part(op, loc, scale, mat, rot=(0, 0, 0), **kw):
            op(location=(0, 0, 0), **kw)
            o = bpy.context.active_object; o.parent = half; o.location = loc; o.scale = scale; o.rotation_euler = rot
            o.data.materials.append(mat); return o
        part(bpy.ops.mesh.primitive_cube_add, (0, 0.025, 0), (0.0035 * 0.9, 0.024, 0.0006), steel)          # blade
        part(bpy.ops.mesh.primitive_cube_add, (side * 0.0015, 0.052, 0), (0.0018, 0.006, 0.0005), steel, (0, 0, math.radians(-10 * side)))  # tip
        part(bpy.ops.mesh.primitive_cube_add, (side * 0.006, -0.012, 0), (0.0014, 0.012, 0.0012), steel, (0, 0, math.radians(25 * side)))  # shank
        part(bpy.ops.mesh.primitive_torus_add, (side * 0.014, -0.032, 0), (1, 1, 1), red, major_radius=0.011, minor_radius=0.0026)  # loop
    bpy.ops.mesh.primitive_cylinder_add(radius=0.0022, depth=0.0035, location=(0, 0, 0))
    screw = bpy.context.active_object; screw.parent = rig; screw.location = (0, 0, 0); screw.data.materials.append(brass)

    # Sky gradient and sun from the front left.
    w = bpy.data.worlds.new("Sky"); bpy.context.scene.world = w; w.use_nodes = True
    nt = w.node_tree; bg = nt.nodes["Background"]
    tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = hexc("#CFE2EE"); ramp.color_ramp.elements[1].color = hexc("#6FA3D8")
    ramp.color_ramp.elements[1].position = 0.45
    nt.links.new(tc.outputs["Generated"], sep.inputs[0]); nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"]); bg.inputs["Strength"].default_value = 1.0
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN")); bpy.context.collection.objects.link(sun)
    sun.data.energy = 4; sun.data.color = hexc("#FFF0DC")[:3]; sun.data.angle = math.radians(2)
    sun.rotation_euler = Euler((math.radians(50), 0, math.radians(200)))

    # Aerial haze so the sheep reads as far away and the scissors as near.
    s = bpy.context.scene
    vol = bpy.data.materials.new("Haze")
    s.render.engine = "CYCLES"; s.cycles.samples = SAMPLES; s.cycles.use_denoising = True
    s.render.resolution_x = s.render.resolution_y = 1024
    s.view_settings.view_transform = "AgX"; s.view_settings.look = "AgX - Medium High Contrast"
    s.render.film_transparent = False
    s.render.filepath = OUT


build()
bpy.ops.render.render(write_still=True)

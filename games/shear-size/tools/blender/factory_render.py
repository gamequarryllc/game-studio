"""Check renders of the factory ring (buildings.py, yard.py) under the game's evening sun.

Run headless:  python3 factory_render.py <out-dir> [view ...]
Three-quarter views from 80 m and 150 m at eye height, the sunlit side, and an aerial
from 40 m up, in the phone's 19.5:9 frame. Cycles on the CPU; vertex colours are read
the way Prop.shader reads them (sRGB albedo, roughness in alpha), without its grain.
"""
import math, os, sys
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import buildings, yard

SUN_FORWARD = Vector((0.909, -0.278, -0.309))   # WorldBuilder.SunForward, in Blender axes: 18 degrees up
VIEWS = {
    "80m-east": ((62, 34, 1.7), (2, 90, 7)),        # from the sheep's shoulder side, the way the camp sees it
    "150m-east": ((120, 10, 1.7), (-5, 90, 8)),
    "80m-west": ((-95, 20, 1.7), (-25, 90, 7)),     # the sunlit side
    "aerial-40m": ((55, 25, 40), (-10, 88, 3)),
    "yard-25m": ((44, 68, 1.7), (14, 90, 6)),
    "carding-45m": ((98, 58, 1.7), (58, 85, 3)),
    "front-60m": ((-25, 28, 1.7), (-25, 90, 7)),
}


def add(raw, name, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata(raw.P, [], raw.T)
    col = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    for i, c in enumerate(raw.C):
        col.data[i].color = (max(0, c[0]) ** 2.2, max(0, c[1]) ** 2.2, max(0, c[2]) ** 2.2, c[3])
    me.normals_split_custom_set_from_vertices(raw.N)
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples = 40; s.cycles.use_denoising = True; s.cycles.max_bounces = 3
    s.render.resolution_x, s.render.resolution_y = 1560, 720
    s.render.image_settings.file_format = "JPEG"; s.render.image_settings.quality = 90
    s.view_settings.view_transform = "Standard"
    mat = bpy.data.materials.new("Prop"); mat.use_nodes = True
    nt = mat.node_tree; bsdf = nt.nodes["Principled BSDF"]
    attr = nt.nodes.new("ShaderNodeAttribute"); attr.attribute_name = "Col"
    nt.links.new(attr.outputs["Color"], bsdf.inputs["Base Color"]); nt.links.new(attr.outputs["Alpha"], bsdf.inputs["Roughness"])
    for name, build in buildings.BUILDINGS + yard.YARDS: add(build(), name, mat)
    # Meadow: mown green with a little mottle.
    bpy.ops.mesh.primitive_plane_add(size=3000)
    g = bpy.data.materials.new("Grass"); g.use_nodes = True
    nt = g.node_tree; bsdf = nt.nodes["Principled BSDF"]; bsdf.inputs["Roughness"].default_value = 0.95
    noise = nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 60.0; noise.inputs["Detail"].default_value = 6.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.055, 0.115, 0.022, 1); ramp.color_ramp.elements[1].color = (0.13, 0.21, 0.045, 1)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bpy.context.object.data.materials.append(g)
    sun = bpy.data.lights.new("Sun", "SUN"); sun.energy = 4.2; sun.color = (1.0, 0.80, 0.57); sun.angle = math.radians(1.5)
    so = bpy.data.objects.new("Sun", sun); bpy.context.collection.objects.link(so)
    so.rotation_euler = SUN_FORWARD.to_track_quat("-Z", "Y").to_euler()
    w = bpy.data.worlds.new("Sky"); w.use_nodes = True; s.world = w
    bg = w.node_tree.nodes["Background"]; bg.inputs["Color"].default_value = (0.42, 0.56, 0.80, 1); bg.inputs["Strength"].default_value = 1.1
    cam = bpy.data.cameras.new("Cam"); cam.sensor_fit = "VERTICAL"; cam.angle_y = math.radians(55); cam.clip_end = 4000
    co = bpy.data.objects.new("Cam", cam); bpy.context.collection.objects.link(co); s.camera = co
    return s, co


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.endswith(".py")]
    out = args[0] if args else "/tmp/factory-renders"
    os.makedirs(out, exist_ok=True)
    s, cam = scene()
    for name in (args[1:] or VIEWS):
        eye, at = VIEWS[name]
        cam.location = eye
        cam.rotation_euler = (Vector(at) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        s.render.filepath = os.path.join(out, name + ".jpg")
        bpy.ops.render.render(write_still=True)
        print("[render]", s.render.filepath)

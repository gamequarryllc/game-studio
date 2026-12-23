"""Preview renders of the wool journey's machinery (journey.py, the big lorry of lorry.py),
stood in the camp where CAMP_JOURNEY.md suggests, to judge them without Unity.

Run headless:  python3 journey_render.py <models-dir> <out-dir> [--big] [shot-name ...]
Uses camp_render.py for the shading, the meadow and the sun. The parts are written in their
own axes, so this file also shows how they go together: PLACE is the layout, assemble() the
parenting. --big parks TruckBig in place of Truck. SAMPLES, SCALE and ZOOM as camp_render.
"""
import math, os, struct, sys
import bpy
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import camp_render, journey, lorry

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Assets", "Resources", "Models")
TMP = "/tmp/journey-render-tmp"


def at(x, y, yaw=0.0, z=0.0): return Matrix.Translation((x, y, z)) @ Matrix.Rotation(yaw, 4, "Z")


def put(models, name, m, grain=0.15, weave=False, tag=""):
    """Loads a part moved by m (Blender axes), through a copy of its file."""
    p = os.path.join(models, name + ".bytes")
    if not os.path.exists(p): p = os.path.join(HERE, name + ".bytes")
    b = bytearray(open(p, "rb").read()); nv, _ = struct.unpack_from("<ii", b, 0); r = m.to_3x3()
    for i in range(nv):
        x, y, z, nx, ny, nz = struct.unpack_from("<6f", b, 8 + 28 * i)
        q = m @ Vector((x, z, y)); n = r @ Vector((nx, nz, ny))
        struct.pack_into("<6f", b, 8 + 28 * i, q.x, q.z, q.y, n.x, n.z, n.y)
    os.makedirs(TMP, exist_ok=True); t = os.path.join(TMP, name + tag + ".bytes"); open(t, "wb").write(b)
    return camp_render.load(t, name + tag, grain, weave=weave)


FORE = Vector((math.cos(lorry.YAW), math.sin(lorry.YAW), 0)); LEFT = Vector((-FORE.y, FORE.x, 0))
LORRY = Vector((lorry.AT[0], lorry.AT[1], 0))
def by_lorry(x, y, z=0.0): return LORRY + FORE * x + LEFT * y + Vector((0, 0, z))

PLACE = {   # where each machine's origin goes: world x, world z, yaw about the up axis (Blender's, anticlockwise from above)
    "conveyor": (119.25, 46.75, 0.0),
    "crane": (121.2, 48.0, math.radians(45)),
    "ramp": (*by_lorry(-1.15, 1.175).to_2d(), lorry.YAW),
}
SLEW = {"lorry": None, "press": None}


def assemble(models, big=False, slew=None, drop=1.1):
    J = journey
    # The elevator: frame and belt share an origin; the pulley sits on the head shaft; the flights go round the belt.
    c = at(*PLACE["conveyor"])
    put(models, "ConveyorFrame", c); put(models, "ConveyorBelt", c)
    put(models, "ConveyorPulley", c @ Matrix.Translation((J.PULLEY_X, J.HEAD.y, J.HEAD.z)) @ Matrix.Rotation(0.4, 4, "X"))
    for i in range(J.CLEATS):
        p, t, n = J.belt_point(0.13 + i * J.BELT_ROUND / J.CLEATS)
        put(models, "ConveyorCleat", c @ J.frame(p, (1, 0, 0), t, n), tag=str(i))
    # The crane: base fixed; mast slewed about the up axis; jib on its pin; rope, hook, sling and bale hung from the tip.
    x, y, yaw = PLACE["crane"]; base = at(x, y, yaw)
    put(models, "CraneBase", base, 1.0)
    target = by_lorry(-1.9, 0.0) if slew is None else Vector(slew)
    a = math.atan2(target.y - y, target.x - x) - math.pi / 2          # the jib points along the mast's +Y
    mast = at(x, y, a)
    put(models, "CraneMast", mast); put(models, "CraneJib", mast @ Matrix.Translation(J.JIB_PIN))
    tip = mast @ J.HOOK_REST
    put(models, "CraneRope", Matrix.Translation(tip) @ Matrix.Diagonal((1, 1, drop, 1)))
    hook = Matrix.Translation(tip - Vector((0, 0, drop))) @ Matrix.Rotation(a + 0.5, 4, "Z")
    put(models, "CraneHook", hook); put(models, "CraneSling", hook)
    put(models, "WoolBale", hook @ Matrix.Translation((0, 0, -J.SLING_DROP - 2 * J.BALE[2] * 0.985)), weave=True, tag="-hung")
    # The loading stage against the lorry's near side, a bale on it and one at the foot of the ramp.
    if not big:                                                         # the crane has taken over by the time the six-wheeler comes
        x, y, yaw = PLACE["ramp"]; ramp = at(x, y, yaw)
        put(models, "LoadingRamp", ramp, 1.0)
        put(models, "WoolBale", ramp @ at(-0.2, 0.68, 0.25, J.STAGE_TOP), weave=True, tag="-deck")
        put(models, "WoolBale", ramp @ at(-J.STAGE_W / 2 - J.RAMP_RUN - 0.9, 0.7, 1.3), weave=True, tag="-foot")
    # The lorry: the short one with its near side down, or the six-wheeler moved forward so that its tail is where the short one's was.
    shift = Matrix.Translation(FORE * lorry.BIG_SHIFT) if big else Matrix.Identity(4)
    put(models, "TruckBig" if big else "TruckEmpty", shift)
    for i, (bx, by, bz, byaw) in enumerate(lorry.BIG_SLOTS[:7] if big else lorry.SLOTS[:2]):
        put(models, "WoolBale", shift @ at(LORRY.x, LORRY.y, lorry.YAW) @ at(bx, by, byaw, bz), weave=True, tag=f"-bed{i}")


SHOTS = {   # name: (eye x, z, height), (look-at x, height, z)
    "journey-wide": ((115.6, 43.4, 1.7), (121.8, 1.5, 49.0)),
    "journey-from-camp": ((120.6, 56.0, 1.7), (121.8, 1.6, 48.6)),
    "conveyor-side": ((115.3, 48.3, 1.7), (119.25, 1.1, 49.0)),
    "conveyor-hopper": ((117.1, 44.9, 1.7), (119.25, 0.75, 47.4)),
    "conveyor-head": ((121.6, 52.6, 1.7), (119.3, 1.7, 50.6)),
    "conveyor-engine": ((121.3, 48.2, 1.5), (119.4, 0.8, 49.2)),
    "crane-whole": ((117.6, 43.6, 1.7), (121.9, 2.5, 47.8)),
    "crane-winch": ((120.6, 45.6, 1.6), (121.2, 1.0, 48.0)),
    "crane-hook": ((121.6, 45.4, 1.7), (124.0, 2.3, 47.0)),
    "ramp": ((121.6, 51.6, 1.7), (125.2, 0.7, 49.6)),
    "ramp-side": ((128.3, 50.6, 1.7), (125.2, 0.7, 49.4)),
    "bale": ((119.3, 52.3, 1.3), (120.93, 0.4, 50.16)),
    "lorry-big": ((120.9, 42.6, 1.7), (125.6, 1.2, 46.6)),
    "lorry-big-rear": ((119.9, 49.6, 1.7), (125.0, 1.2, 46.9)),
    "lorry-big-side": ((129.3, 52.3, 1.7), (125.9, 1.2, 46.4)),
}


def main():
    args = [a for a in sys.argv[1:] if not a.endswith(".py")]
    big = "--big" in args; args = [a for a in args if a != "--big"]
    models, out, only = args[0], args[1], args[2:]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.samples = int(os.environ.get("SAMPLES", "48")); sc.cycles.use_denoising = not os.environ.get("CHECK")
    if os.environ.get("CHECK"): sc.cycles.max_bounces = 0
    scale = float(os.environ.get("SCALE", "1"))
    sc.render.resolution_x, sc.render.resolution_y = int(camp_render.W * scale), int(camp_render.H * scale)
    sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 90
    sc.view_settings.view_transform = "Standard"
    for name, grain in (("Basket", 1.0), ("CampTimber", 1.0), ("CampSoft", 0.15), ("CampSacks", 0.15), ("CampStraw", 0.15), ("Baler", 1.0)):
        camp_render.load(os.path.join(HERE, name + ".bytes"), name, grain, weave=name == "CampSacks").visible_shadow = name != "CampStraw"
    assemble(models, big)
    camp_render.meadow(); camp_render.light()
    cam = bpy.data.cameras.new("Cam"); cam.sensor_fit = "VERTICAL"; cam.angle_y = 2.0 * math.atan(math.tan(math.radians(27.5)) / float(os.environ.get("ZOOM", "1")))
    cam.clip_start = 0.1; cam.clip_end = 2000
    ob = bpy.data.objects.new("Cam", cam); bpy.context.collection.objects.link(ob); sc.camera = ob
    os.makedirs(out, exist_ok=True)
    if os.environ.get("TOP"):      # a plan of the camp, to lay things out by
        cam.type = "ORTHO"; cam.ortho_scale = 16.0; ob.location = (122.5, 49.5, 40); ob.rotation_euler = (0, 0, 0)
        sc.render.filepath = os.path.join(out, "plan.jpg"); bpy.ops.render.render(write_still=True); return
    for name, (eye, look) in SHOTS.items():
        if only and name not in only: continue
        if name.startswith("lorry-big") != big and not only: continue
        e = Vector(eye); ob.location = e
        ob.rotation_euler = (Vector((look[0], look[2], look[1])) - e).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = os.path.join(out, name + ".jpg")
        bpy.ops.render.render(write_still=True)
        print("[render]", sc.render.filepath)


if __name__ == "__main__":
    main()

"""The sheepdog (economy spec 4, helpers): a border collie, about 0.55 m at the shoulder.

Run headless:  python3 dog.py <out-dir>
Writes DogBody.bytes (torso, neck, head, ears, tail) and DogLeg.bytes (one leg,
origin at the hip, hanging down -Z, reused four times and swung by Dogs.cs).
Dog frame: origin on the ground under the middle of the body, +Y forward (Unity +z),
Z up. Vertex colour is sRGB albedo for Prop.shader (alpha = roughness).

Built as a union of ellipsoids (deep chest, ruff, britches and a bushy tail are
clumps of lumps, not a tube), voxel-remeshed into one skin, smoothed and decimated.
Coat: black saddle, white blaze and muzzle, white collar ruff and chest, white
socks and tail tip, tan cheeks.
"""
import math, os, sys
import bpy, bmesh
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

BLACK = (0.040, 0.037, 0.038, 0.72)
WHITE = (0.84, 0.82, 0.76, 0.85)
TAN = (0.50, 0.29, 0.13, 0.8)
NOSE = (0.02, 0.018, 0.018, 0.25)
EYE = (0.10, 0.05, 0.02, 0.2)
BODY_TRIS, LEG_TRIS = 4200, 400

# Where Dogs.cs hangs the legs (LegAt, Unity x, y, z = Blender x, z, y); keep the two in step. icons.py reads this.
LEG_AT = [(0.08, 0.42, 0.21), (-0.08, 0.42, 0.21), (0.08, 0.42, -0.25), (-0.08, 0.42, -0.25)]


class Blobs:
    def __init__(self): self.bm = bmesh.new()

    def ball(self, c, r, rot=None):
        """An ellipsoid at c with radii r = (rx, ry, rz) or one number, optionally turned by rot."""
        if not isinstance(r, (tuple, list)): r = (r, r, r)
        m = Matrix.Translation(c) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((r[0], r[1], r[2], 1.0))
        bmesh.ops.create_uvsphere(self.bm, u_segments=16, v_segments=10, radius=1.0, matrix=m)

    def tube(self, pts, radii, step=0.012, rot=None):
        """Ellipsoids strung along a polyline, radii blended between the points."""
        for (a, ra), (b, rb) in zip(zip(pts, radii), zip(pts[1:], radii[1:])):
            a, b = Vector(a), Vector(b); n = max(1, int((b - a).length / step))
            for i in range(n + 1):
                t = i / n
                self.ball(a.lerp(b, t), tuple(ra[k] + (rb[k] - ra[k]) * t for k in range(3)), rot)

    def mirror(self, c, r):
        self.ball(c, r); self.ball((-c[0], c[1], c[2]), r)

    def finish(self, name, tris, voxel=0.008, smooth=6):
        me = bpy.data.meshes.new(name + "Raw"); self.bm.to_mesh(me); self.bm.free()
        raw = bpy.data.objects.new(name + "Raw", me); bpy.context.collection.objects.link(raw)
        rm = raw.modifiers.new("remesh", "REMESH"); rm.mode = "VOXEL"; rm.voxel_size = voxel; rm.adaptivity = 0.0
        sm = raw.modifiers.new("smooth", "SMOOTH"); sm.factor = 0.5; sm.iterations = smooth
        dg = bpy.context.evaluated_depsgraph_get()
        skin = bpy.data.meshes.new_from_object(raw.evaluated_get(dg))
        bpy.data.objects.remove(raw)
        ob = bpy.data.objects.new(name, skin); bpy.context.collection.objects.link(ob)
        have = sum(len(p.vertices) - 2 for p in skin.polygons)
        dec = ob.modifiers.new("dec", "DECIMATE"); dec.ratio = min(1.0, tris / have)
        return ob


def jag(x, y, z, amp=0.012):
    """A little ragged offset so colour edges look like fur, not paint."""
    return amp * (math.sin(61 * x + 37 * z) + math.sin(53 * y - 29 * z + 1.3) + math.sin(47 * x - 71 * y)) / 3


HEAD = (0.03, -0.045)   # head offset (forward, up) from where it was first modelled


def head_colour(x, y, z):
    """Markings on the head, in the head's own frame; None behind the skull."""
    ax = abs(x); j = jag(x, y, z)
    if y < 0.385 or z < 0.59: return None
    if y > 0.612 and z > 0.624: return NOSE
    if 0.482 < y < 0.502 and 0.03 < ax < 0.052 and 0.668 < z < 0.70: return EYE
    if y > 0.525 + j * 0.5: return WHITE                                          # muzzle
    if z > 0.655 and ax < 0.012 + max(0.0, y - 0.43) * 0.36 and y > 0.39: return WHITE   # blaze
    if 0.455 < y and ax > 0.028 and z < 0.66 + j: return TAN                      # cheeks
    if 0.47 < y < 0.50 and 0.018 < ax < 0.04 and z > 0.706: return TAN            # eyebrow spots
    return None


def body(out):
    b = Blobs()
    # Torso: deep chest behind the elbows, tucked loin, level back at 0.55.
    b.tube([(0, -0.31, 0.445), (0, -0.22, 0.44), (0, -0.06, 0.44), (0, 0.10, 0.415), (0, 0.21, 0.405), (0, 0.29, 0.42)],
           [(0.085, 0.07, 0.095), (0.108, 0.09, 0.112), (0.10, 0.09, 0.112), (0.116, 0.10, 0.140), (0.118, 0.10, 0.150), (0.095, 0.08, 0.125)])
    # Shoulders and thighs: the muscle the legs swing out of.
    b.mirror((0.078, 0.21, 0.42), (0.066, 0.09, 0.11)); b.mirror((0.08, -0.24, 0.41), (0.062, 0.10, 0.115))
    # Neck, rising forward; thick with coat.
    b.tube([(0, 0.25, 0.49), (0, 0.34, 0.565), (0, 0.42, 0.615)],
           [(0.09, 0.08, 0.10), (0.078, 0.07, 0.082), (0.064, 0.06, 0.064)])
    # Ruff: a mane of lumps round the neck base and a bib down the chest.
    for c, r in [((0.0, 0.325, 0.40), (0.085, 0.07, 0.085)), ((0.0, 0.315, 0.33), (0.07, 0.055, 0.06)), ((0.0, 0.28, 0.26), (0.06, 0.06, 0.05)),
                 ((0.0, 0.355, 0.47), (0.07, 0.05, 0.07)), ((0.0, 0.40, 0.535), (0.055, 0.04, 0.055))]:
        b.ball(c, r)
    for c, r in [((0.062, 0.30, 0.455), 0.058), ((0.072, 0.275, 0.53), (0.048, 0.06, 0.065)), ((0.058, 0.345, 0.54), (0.045, 0.05, 0.06)),
                 ((0.05, 0.27, 0.59), (0.05, 0.06, 0.045)), ((0.05, 0.37, 0.60), (0.04, 0.045, 0.05)), ((0.07, 0.29, 0.36), 0.048)]:
        b.mirror(c, r)
    b.ball((0, 0.21, 0.565), (0.06, 0.08, 0.035))                       # withers
    # Belly feathering under the ribs.
    for y, z, r in [(0.20, 0.265, 0.045), (0.11, 0.275, 0.045), (0.02, 0.30, 0.04), (-0.08, 0.325, 0.035)]:
        b.ball((0, y, z), (r * 1.4, r * 1.6, r))
    # Britches: long fluff down the back of the thighs, under the tail.
    for c, r in [((0.065, -0.325, 0.39), (0.058, 0.06, 0.075)), ((0.07, -0.335, 0.31), (0.045, 0.05, 0.065)), ((0.06, -0.325, 0.25), (0.03, 0.035, 0.045))]:
        b.mirror(c, r)
    b.ball((0, -0.335, 0.36), (0.06, 0.05, 0.07))
    # Tail: set low, hanging to the hocks with an upward swirl, very bushy, feathered underneath.
    tail = [(0, -0.33, 0.475), (0, -0.44, 0.40), (0, -0.56, 0.31), (0, -0.67, 0.255), (0, -0.76, 0.25), (0, -0.83, 0.285), (0, -0.87, 0.33)]
    b.tube(tail, [(0.042, 0.04, 0.044), (0.056, 0.05, 0.064), (0.066, 0.06, 0.078), (0.064, 0.06, 0.074), (0.052, 0.05, 0.058), (0.036, 0.035, 0.04), (0.014, 0.016, 0.016)])
    for i, (y, z, r) in enumerate([(-0.47, 0.335, 0.042), (-0.545, 0.265, 0.046), (-0.625, 0.215, 0.046), (-0.70, 0.20, 0.04), (-0.775, 0.215, 0.03)]):
        b.ball(((0.012 if i % 2 else -0.012), y, z), (r * 0.9, r * 1.15, r))
    # Head: broad flat skull, clear stop, tapering muzzle about as long as the skull. Carried a little low.
    def h(x, y, z): return (x, y + HEAD[0], z + HEAD[1])
    b.ball(h(0, 0.425, 0.672), (0.07, 0.078, 0.062))
    b.mirror(h(0.056, 0.40, 0.642), (0.036, 0.048, 0.044))              # cheek fluff
    b.mirror(h(0.026, 0.47, 0.70), (0.024, 0.022, 0.016))               # brows
    b.tube([h(0, 0.475, 0.648), h(0, 0.545, 0.636), h(0, 0.615, 0.626)],
           [(0.048, 0.04, 0.045), (0.037, 0.03, 0.036), (0.028, 0.022, 0.027)])
    b.ball(h(0, 0.628, 0.636), (0.021, 0.016, 0.018))                   # nose
    # Ears: set wide, broad flat triangles standing three-quarters up, the top half folded forward and down over itself.
    for sx in (-1, 1):
        turn = Matrix.Rotation(math.radians(-32 * sx), 4, "Z") @ Matrix.Rotation(math.radians(18 * sx), 4, "Y")
        b.tube([h(sx * 0.048, 0.40, 0.695), h(sx * 0.062, 0.395, 0.735), h(sx * 0.070, 0.408, 0.750), h(sx * 0.079, 0.434, 0.738), h(sx * 0.085, 0.446, 0.706)],
               [(0.046, 0.02, 0.03), (0.04, 0.018, 0.026), (0.036, 0.020, 0.018), (0.030, 0.018, 0.020), (0.014, 0.012, 0.016)], step=0.006, rot=turn)
    ob = b.finish("DogBody", BODY_TRIS)

    def colour(p, n):
        c = head_colour(p.x, p.y - HEAD[0], p.z - HEAD[1])
        if c: return c
        x, y, z = p.x, p.y, p.z; ax = abs(x); j = jag(x, y, z)
        if y < -0.775 + j: return WHITE                                           # tail tip
        s = (y - 0.25) * 0.77 + (z - 0.49) * 0.64                                 # distance up the neck
        if z >= 0.47 and y > 0.16 and -0.035 + j < s < 0.10 + j and not (y < 0.25 and ax < 0.03 and z > 0.58): return WHITE   # collar ruff
        if y > 0.185 + j and z < 0.50: return WHITE                               # chest and bib
        if y > -0.02 and z < 0.335 + j and ax < 0.07: return WHITE                # underline
        # A faint brown cast where the long coat catches light, so the lumps read on black.
        k = 0.5 + 0.5 * math.sin(90 * x + 70 * z + 40 * y)
        return (BLACK[0] + 0.012 * k, BLACK[1] + 0.009 * k, BLACK[2] + 0.007 * k, BLACK[3])
    nv, nt = meshbytes.write(ob, os.path.join(out, "DogBody.bytes"), colour)
    print(f"[dog] DogBody: {nv} verts, {nt} tris")
    return nt


def leg(out):
    """One sturdy leg for all four corners: pivot at the origin (hip top), down -Z, paw forward +Y."""
    b = Blobs()
    b.tube([(0, 0, 0.02), (0, 0.0, -0.11), (0, -0.006, -0.225), (0, 0.0, -0.33), (0, 0.004, -0.385)],
           [(0.04, 0.06, 0.05), (0.046, 0.06, 0.05), (0.038, 0.046, 0.04), (0.03, 0.034, 0.03), (0.03, 0.033, 0.025)])
    b.ball((0, 0.022, -0.397), (0.037, 0.05, 0.025))                    # paw
    for z, r in [(-0.13, 0.03), (-0.2, 0.026), (-0.27, 0.02)]:          # feathering down the back
        b.ball((0, -0.042, z), (r * 0.7, r, r * 1.6))
    ob = b.finish("DogLeg", LEG_TRIS, voxel=0.006, smooth=4)

    def colour(p, n):
        return WHITE if p.z < -0.16 + jag(p.x, p.y, p.z, 0.03) else BLACK
    nv, nt = meshbytes.write(ob, os.path.join(out, "DogLeg.bytes"), colour)
    print(f"[dog] DogLeg: {nv} verts, {nt} tris")
    return nt


if __name__ == "__main__":
    out = sys.argv[-1] if len(sys.argv) > 1 and os.path.isdir(sys.argv[-1]) else \
        os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Assets", "Resources", "Models"))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    nb = body(out); nl = leg(out)
    print(f"[dog] total {nb + 4 * nl} tris -> {out}")

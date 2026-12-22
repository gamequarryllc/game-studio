"""Scale props for Shear Size (world art direction v1, section 2), in world metres.

Run headless:  python3 props.py <out-dir>
Writes Fence.bytes (post-and-rail fence along z = 74 with a five-bar gate, and the
branch fence down x = 100 that ends snapped under the foreleg), Ladder.bytes (a 2.4 m
wooden stepladder leaning on the hoof) and Flock.bytes (twelve ordinary 0.9 m sheep
grazing at x 140-170, z 60-90, the best scale cue there is).
Vertex colour RGB is the albedo (sRGB), A the roughness; the Prop shader adds grain.
"""
import math, os, random, sys
import bpy, bmesh
from mathutils import Vector, Matrix, Euler
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

# Blender (X, Y, Z) = world (x, z, up).
WOOD = (0.39, 0.355, 0.30, 0.87)       # weathered grey-brown: the evening sun adds the warmth
WOOD_DARK = (0.28, 0.25, 0.21, 0.9)
GALV = (0.55, 0.56, 0.55, 0.5)
FLEECE = (0.80, 0.75, 0.64, 0.95)
BLACK = (0.06, 0.055, 0.05, 0.7)

class Builder:
    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.verts.layers.float_color.new("Col")

    def box(self, centre, size, rot=(0, 0, 0), colour=WOOD, jitter=0.0):
        m = Matrix.Translation(Vector(centre)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1.0))
        res = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
        for v in res["verts"]:
            if jitter: v.co += Vector((random.uniform(-jitter, jitter) for _ in range(3)))
            v[self.col] = colour

    def beam(self, a, b, thick, colour=WOOD):
        a, b = Vector(a), Vector(b)
        d = b - a
        rot = d.to_track_quat("X", "Z").to_euler()
        self.box((a + b) / 2, (d.length, thick, thick), rot, colour, jitter=thick * 0.06)

    def ellipsoid(self, centre, radii, colour, rot=(0, 0, 0), segs=10, rings=7):
        m = Matrix.Translation(Vector(centre)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*radii, 1.0))
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings, radius=1.0, matrix=m)
        for v in res["verts"]: v[self.col] = colour

    def write(self, path, flat=True):
        if flat: bmesh.ops.split_edges(self.bm, edges=self.bm.edges[:])  # hard edges on sawn timber
        me = bpy.data.meshes.new("m"); self.bm.to_mesh(me)
        ob = bpy.data.objects.new("o", me); bpy.context.collection.objects.link(ob)
        attr = me.color_attributes["Col"]
        def colour(p, n, _cache={}):
            return (1, 1, 1, 1)
        # Per-vertex colours from the layer.
        cols = [tuple(attr.data[i].color) for i in range(len(me.vertices))]
        idx = {}
        for i, v in enumerate(me.vertices): idx[(round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4))] = cols[i]
        nv, nt = meshbytes.write(ob, path, lambda p, n: idx.get((round(p.x, 4), round(p.y, 4), round(p.z, 4)), (1, 1, 1, 1)))
        print(f"[props] {os.path.basename(path)}: {nv} verts, {nt} tris")

def fence(out):
    random.seed(7)
    b = Builder()
    x = 40.0
    while x <= 170.0:
        if not (124.0 < x < 129.0):  # leave the gateway
            lean = (random.uniform(-0.04, 0.04), random.uniform(-0.04, 0.04), random.uniform(-0.3, 0.3))
            b.box((x, 74.0, 0.6), (0.14, 0.14, 1.25), lean, WOOD_DARK, 0.01)
        nx = x + 2.5
        if nx <= 170.0 and not (x < 129.0 and nx > 124.0):
            for h in (0.55, 1.0):
                sag = random.uniform(-0.03, 0.03)
                b.beam((x, 74.0 + 0.09, h), (nx, 74.0 + 0.09, h + sag), 0.09)
        x = nx
    # Five-bar gate hung between x 124 and 129, swung well open: people walk through here.
    hinge = Vector((124.2, 74.0, 0.0))
    ang = math.radians(-78)
    dirv = Vector((math.cos(ang), math.sin(ang), 0))
    for i in range(5):
        h = 0.25 + i * 0.22
        b.beam(hinge + Vector((0, 0, h)), hinge + dirv * 4.6 + Vector((0, 0, h)), 0.07, GALV)
    b.beam(hinge + Vector((0, 0, 0.2)), hinge + Vector((0, 0, 1.2)), 0.08, GALV)
    b.beam(hinge + dirv * 4.6 + Vector((0, 0, 0.2)), hinge + dirv * 4.6 + Vector((0, 0, 1.2)), 0.08, GALV)
    b.beam(hinge + Vector((0, 0, 0.25)), hinge + dirv * 4.6 + Vector((0, 0, 1.13)), 0.06, GALV)
    # Branch fence from the field fence down x = 100 to the foreleg, last posts snapped.
    z = 74.0
    while z >= 50.0:
        snapped = z < 54.0
        tilt = (random.uniform(-0.05, 0.05), random.uniform(-0.25, 0.1) if snapped else random.uniform(-0.04, 0.04), 0)
        b.box((100.0, z, 0.35 if snapped else 0.6), (0.14, 0.14, 0.7 if snapped else 1.25), tilt, WOOD_DARK, 0.01)
        nz = z - 2.5
        if nz >= 50.0:
            if not snapped and nz >= 54.0:
                for h in (0.55, 1.0):
                    b.beam((100.09, z, h), (100.09, nz, h), 0.09)
            else:
                # Broken rails lying in the grass.
                b.beam((100.3, z, 0.06), (101.1, nz + 0.4, 0.05), 0.09)
        z = nz
    b.write(os.path.join(out, "Fence.bytes"))

def ladder(out):
    b = Builder()
    # Foot in the wool ring on the camp side, top resting on the side of the pastern 2.2 m up.
    foot = Vector((114.90, 48.15, 0.0)); top = Vector((114.25, 46.62, 2.25))
    side = Vector((0.222, -0.092, 0))
    for s in (-1, 1):
        b.beam(foot + side * s, top + side * s, 0.06)
    for i in range(1, 8):
        t = i / 8.0
        p = foot.lerp(top, t)
        b.beam(p - side, p + side, 0.045, WOOD_DARK)
    # The back legs folded flat against the front: the ladder is leaning, not standing.
    b.write(os.path.join(out, "Ladder.bytes"))

def flock(out):
    random.seed(11)
    b = Builder()
    for k in range(12):
        x = random.uniform(140, 170); z = random.uniform(60, 90)
        yaw = random.uniform(0, 2 * math.pi)
        grazing = random.random() < 0.7
        f = Vector((math.cos(yaw), math.sin(yaw), 0)); s = Vector((-f.y, f.x, 0))
        base = Vector((x, z, 0))
        tint = random.uniform(0.9, 1.05)
        fleece = tuple(c * tint for c in FLEECE[:3]) + (FLEECE[3],)
        rot = (0, 0, yaw)
        b.ellipsoid(base + Vector((0, 0, 0.62)), (0.62, 0.36, 0.33), fleece, rot)                  # body
        head = base + f * (0.62 if not grazing else 0.66) + Vector((0, 0, 0.2 if grazing else 0.78))
        b.ellipsoid(head, (0.17, 0.09, 0.11), BLACK, (0, math.radians(55 if grazing else 10), yaw))
        for e in (-1, 1):
            b.ellipsoid(head - f * 0.05 + s * e * 0.1 + Vector((0, 0, 0.06)), (0.08, 0.03, 0.015), BLACK, (0, 0, yaw + e * 0.9), 6, 4)
        for fx, sx in ((0.38, 0.17), (0.38, -0.17), (-0.38, 0.17), (-0.38, -0.17)):
            p = base + f * fx + s * sx
            b.box(p + Vector((0, 0, 0.2)), (0.05, 0.05, 0.42), rot, BLACK)
    b.write(os.path.join(out, "Flock.bytes"), flat=False)

if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    fence(out); ladder(out); flock(out)

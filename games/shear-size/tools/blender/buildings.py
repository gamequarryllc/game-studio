"""The factory ring along the sheep's left side (economy spec 2, stations).

Run headless:  python3 buildings.py <out-dir>
Writes Carding.bytes, Spinning.bytes, Loom.bytes, Knitting.bytes, each in world
metres at its spot, facing the sheep (-z). Vertex colour is sRGB albedo for
Prop.shader, alpha = roughness. Simple, honest farm-industrial shapes: a timber
carding shed, a stone spinning mill with a chimney, a brick loom hall with a
sawtooth roof, and the big knitting works with a washing line for the sweater.
"""
import math, os, sys
import bpy, bmesh
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

TIMBER = (0.42, 0.31, 0.20, 0.85)
TIMBER_DARK = (0.28, 0.20, 0.13, 0.9)
TIN = (0.47, 0.49, 0.50, 0.45)
RUST = (0.45, 0.27, 0.16, 0.7)
STONE = (0.56, 0.54, 0.50, 0.95)
BRICK = (0.50, 0.25, 0.18, 0.9)
SLATE = (0.20, 0.21, 0.23, 0.6)
GLASS = (0.10, 0.12, 0.13, 0.15)
WHITE = (0.82, 0.80, 0.74, 0.8)
ROPE = (0.60, 0.52, 0.38, 0.9)

class Builder:
    def __init__(self, origin, yaw=0.0):
        self.bm = bmesh.new()
        self.col = self.bm.verts.layers.float_color.new("Col")
        self.base = Matrix.Translation(origin) @ Matrix.Rotation(yaw, 4, "Z")

    def paint(self, verts, c):
        for v in verts: v[self.col] = c

    def box(self, c, size, colour, rot=0.0):
        m = self.base @ Matrix.Translation(c) @ Matrix.Rotation(rot, 4, "Y") @ Matrix.Diagonal((size[0], size[1], size[2], 1))
        res = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
        self.paint(res["verts"], colour)

    def prism_roof(self, c, length, width, rise, colour, overhang=0.4):
        """A pitched roof along x: ridge at c.z + rise."""
        L, W = length / 2 + overhang, width / 2 + overhang
        x, y, z = c
        pts = [(-L, -W, 0), (L, -W, 0), (L, W, 0), (-L, W, 0), (-L, 0, rise), (L, 0, rise)]
        vs = [self.bm.verts.new(self.base @ Vector((x + a, y + b, z + h))) for a, b, h in pts]
        for f in ((0, 1, 5, 4), (3, 4, 5, 2), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)):
            self.bm.faces.new([vs[i] for i in f])
        self.paint(vs, colour)

    def cylinder(self, c, r, h, colour, segs=16):
        m = self.base @ Matrix.Translation((c[0], c[1], c[2] + h / 2))
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=segs, radius1=r, radius2=r * 0.9, depth=h, matrix=m)
        self.paint(res["verts"], colour)

    def windows(self, x0, x1, y, z, n, w, h, colour=GLASS):
        for i in range(n):
            x = x0 + (x1 - x0) * (i + 0.5) / n
            self.box((x, y, z), (w, 0.12, h), colour)

    def write(self, path):
        bmesh.ops.split_edges(self.bm, edges=[e for e in self.bm.edges if e.calc_face_angle(0) > math.radians(30)])
        me = bpy.data.meshes.new("b"); self.bm.to_mesh(me)
        ob = bpy.data.objects.new("b", me); bpy.context.collection.objects.link(ob)
        attr = me.color_attributes["Col"]
        cols = [tuple(attr.data[i].color) for i in range(len(me.vertices))]
        lut = {(round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4)): cols[v.index] for v in me.vertices}
        nv, nt = meshbytes.write(ob, path, lambda p, n: lut.get((round(p.x, 4), round(p.y, 4), round(p.z, 4)), STONE))
        print(f"[buildings] {os.path.basename(path)}: {nv} verts, {nt} tris")

# Blender (X, Y) is Unity (x, z): the sheep is toward -Y from these spots.

def carding(out):
    b = Builder(Vector((60, 85, 0)))
    b.box((0, 0, 2.6), (18, 8, 5.2), TIMBER)                  # board-and-batten shed
    for k in range(19):
        b.box((-9 + k, -4.05, 2.6), (0.12, 0.1, 5.2), TIMBER_DARK)
    b.prism_roof((0, 0, 5.2), 18, 8, 2.4, TIN)
    b.box((-3, -4.1, 2.0), (4.0, 0.2, 4.0), TIMBER_DARK)      # big sliding door
    b.box((5.5, -4.1, 3.2), (3.0, 0.2, 1.4), GLASS)
    b.box((0, 0, 0.15), (19, 9, 0.3), STONE)                 # plinth
    b.box((10.5, -2, 1.2), (3, 3, 2.4), RUST)                # motor house
    b.write(os.path.join(out, "Carding.bytes"))

def spinning(out):
    b = Builder(Vector((20, 92, 0)))
    b.box((0, 0, 5.5), (22, 11, 11), STONE)                  # three storeys
    for z in (2.5, 6.0, 9.5):
        b.windows(-10, 10, -5.56, z, 8, 1.2, 1.8)
    b.prism_roof((0, 0, 11), 22, 11, 3.2, SLATE)
    b.cylinder((13, 3, 0), 1.3, 24, BRICK)                    # chimney
    b.box((13, 3, 24.2), (2.9, 2.9, 0.5), STONE)
    b.box((0, -5.7, 1.6), (3.4, 0.4, 3.2), TIMBER_DARK)       # doors
    b.write(os.path.join(out, "Spinning.bytes"))

def loom(out):
    b = Builder(Vector((-20, 92, 0)))
    b.box((0, 0, 4.0), (28, 16, 8), BRICK)
    # Sawtooth roof: five north-light teeth.
    for k in range(5):
        x = -11.2 + k * 5.6
        b.box((x - 1.0, 0, 9.4), (3.8, 16.4, 0.25), SLATE, rot=math.radians(-32))
        b.box((x + 1.6, 0, 9.3), (0.25, 16.2, 2.4), GLASS)
    b.windows(-13, 13, -8.06, 3.6, 10, 1.4, 2.6)
    b.box((0, -8.2, 1.8), (4, 0.4, 3.6), TIMBER_DARK)
    b.write(os.path.join(out, "Loom.bytes"))

def knitting(out):
    b = Builder(Vector((-60, 85, 0)))
    b.box((0, 0, 6.0), (30, 14, 12), BRICK)
    for z in (3.0, 8.0):
        b.windows(-14, 14, -7.06, z, 11, 1.3, 2.4)
    b.prism_roof((0, 0, 12), 30, 14, 3.6, SLATE)
    b.box((0, -7.3, 13.5), (9, 0.3, 1.6), WHITE)              # sign board
    b.box((0, -7.3, 2.0), (5, 0.4, 4.0), TIMBER_DARK)
    # The giant washing line behind it: two masts and a rope where the sweater will hang.
    for x in (-24, 24):
        b.cylinder((x, 14, 0), 0.5, 30, TIMBER_DARK)
    for k in range(48):
        x0 = -24 + k
        sag = 3.0 * (1 - ((x0 + 0.5) / 24) ** 2)
        b.box((x0 + 0.5, 14, 29.5 - sag), (1.02, 0.12, 0.12), ROPE)
    b.write(os.path.join(out, "Knitting.bytes"))

if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    carding(out); spinning(out); loom(out); knitting(out)

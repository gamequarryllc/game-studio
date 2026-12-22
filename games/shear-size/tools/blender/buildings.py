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
TIN = (0.50, 0.46, 0.40, 0.6)
RUST = (0.45, 0.27, 0.16, 0.7)
STONE = (0.52, 0.49, 0.43, 0.95)
DRESSED = (0.60, 0.57, 0.50, 0.9)
FOOTING = (0.33, 0.32, 0.29, 0.95)
BRICK = (0.44, 0.27, 0.21, 0.9)
BRICK_DARK = (0.33, 0.21, 0.17, 0.9)
SLATE = (0.27, 0.25, 0.225, 0.8)
GLASS = (0.10, 0.12, 0.13, 0.15)
BAR = (0.27, 0.26, 0.24, 0.8)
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

    def footing(self, x, y, w, d, top=0.55):
        """Rough stone base, half a metre into the ground, a hand wider than the wall."""
        self.box((x, y, (top - 0.5) / 2), (w + 0.5, d + 0.5, top + 0.5), FOOTING)

    def corners(self, w, d, h, colour, t=0.7):
        for sx in (-1, 1):
            for sy in (-1, 1):
                self.box((sx * (w / 2 - t / 2 + 0.1), sy * (d / 2 - t / 2 + 0.1), h / 2), (t, t, h), colour)

    def tooth(self, x0, x1, z, depth, rise, colour):
        """One sawtooth of a north-light roof: steep side at x1, extruded along y."""
        vs = [self.bm.verts.new(self.base @ Vector((x, y, h))) for y in (-depth / 2, depth / 2)
              for x, h in ((x0, z), (x1, z), (x1, z + rise))]
        for f in ((0, 1, 2), (3, 5, 4), (0, 2, 5, 3), (1, 4, 5, 2), (0, 3, 4, 1)):
            self.bm.faces.new([vs[i] for i in f])
        self.paint(vs, colour)

    def prism_roof(self, c, length, width, rise, colour, overhang=0.9):
        """A pitched roof along x: ridge at c.z + rise, on a thick eaves board."""
        self.box((c[0], c[1], c[2] - 0.12), (length + 2 * overhang - 0.1, width + 2 * overhang - 0.1, 0.36), TIMBER_DARK)
        self.box((c[0], c[1], c[2] + rise + 0.02), (length + 2 * overhang, 0.5, 0.22), TIMBER_DARK)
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

    def windows(self, x0, x1, y, z, n, w, h, colour=GLASS, trim=DRESSED):
        for i in range(n):
            x = x0 + (x1 - x0) * (i + 0.5) / n
            self.box((x, y, z), (w, 0.12, h), colour)
            self.box((x, y - 0.06, z - h / 2 - 0.12), (w + 0.5, 0.34, 0.24), trim)  # sill
            self.box((x, y - 0.03, z + h / 2 + 0.16), (w + 0.4, 0.22, 0.32), trim)  # lintel
            self.box((x, y - 0.03, z), (0.1, 0.14, h), BAR)                        # glazing bars
            self.box((x, y - 0.03, z + h * 0.12), (w, 0.14, 0.1), BAR)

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
    b.footing(0, 0, 18, 8); b.footing(10.5, -2, 3, 3, 0.35)
    b.corners(18, 8, 5.2, TIMBER_DARK, 0.4)
    b.box((10.5, -2, 1.2), (3, 3, 2.4), RUST)                # motor house
    b.write(os.path.join(out, "Carding.bytes"))

def spinning(out):
    b = Builder(Vector((20, 92, 0)))
    b.footing(0, 0, 22, 11); b.corners(22, 11, 11, DRESSED)
    b.box((0, 0, 4.25), (22.25, 11.25, 0.25), DRESSED)       # string courses between storeys
    b.box((0, 0, 7.75), (22.25, 11.25, 0.25), DRESSED)
    b.box((13, 3, 1.2), (3.6, 3.6, 3.4), BRICK_DARK)         # chimney base
    for z in (8.0, 16.0, 22.6): b.cylinder((13, 3, z), 1.36, 0.4, BRICK_DARK)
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
    b.footing(0, 0, 28, 16); b.corners(28, 16, 8, BRICK_DARK)
    b.box((0, 0, 7.95), (28.9, 16.9, 0.5), DRESSED)          # cornice
    for k in range(1, 10): b.box((-13 + k * 2.6, -8.08, 4.0), (0.5, 0.3, 7.6), BRICK_DARK)  # piers
    b.box((0, 0, 4.0), (28, 16, 8), BRICK)
    # Sawtooth roof: five north-light teeth.
    for k in range(5):
        x = -14.0 + k * 5.6
        b.tooth(x, x + 5.5, 8.2, 16.4, 2.7, SLATE)
        b.box((x + 5.52, 0, 9.5), (0.12, 15.4, 1.9), GLASS)
    b.windows(-13, 13, -8.06, 3.6, 10, 1.4, 2.6, trim=STONE)
    b.box((0, -8.2, 1.8), (4, 0.4, 3.6), TIMBER_DARK)
    b.write(os.path.join(out, "Loom.bytes"))

def knitting(out):
    b = Builder(Vector((-60, 85, 0)))
    b.footing(0, 0, 30, 14); b.corners(30, 14, 12, BRICK_DARK)
    b.box((0, 0, 5.5), (30.3, 14.3, 0.3), DRESSED)
    b.box((0, 0, 11.6), (30.4, 14.4, 0.35), DRESSED)
    b.box((0, 0, 6.0), (30, 14, 12), BRICK)
    for z in (3.0, 8.0):
        b.windows(-14, 14, -7.06, z, 9, 1.4, 2.4, trim=STONE)
    b.prism_roof((0, 0, 12), 30, 14, 3.6, SLATE)
    b.box((0, -7.6, 13.6), (9, 0.3, 1.6), WHITE)              # sign board
    for x in (-3.5, 3.5): b.box((x, -7.4, 12.7), (0.25, 0.25, 2.2), TIMBER_DARK)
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

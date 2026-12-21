"""The cutting tools held in first person (nail scissors, kitchen scissors, hand shears, clippers).

Run headless:  python3 tools.py <out-dir>
Each tool is written as two halves, <Tool>A.bytes and <Tool>B.bytes, in the pivot's
local frame in metres: the screw (or the shears' spring) at the origin, blades along
+z (Blender +Y), blade flats facing up (Blender +Z is Unity +y). ToolView rotates the
halves about the pivot to open and close them. Vertex colour: R steel, G black
handle plastic, B brass; A is a bevel/edge mask (1 on cutting edges) for sheen.
"""
import math, os, sys
import bpy, bmesh
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

STEEL = (1, 0, 0, 0); PLASTIC = (0, 1, 0, 0); BRASS = (0, 0, 1, 0)

class Half:
    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.verts.layers.float_color.new("Col")

    def slab(self, outline, z0, z1, colour, edge_side=None):
        """Extrudes a 2D outline (x, y) between heights z0 and z1."""
        bot = [self.bm.verts.new((x, y, z0)) for x, y in outline]
        top = [self.bm.verts.new((x, y, z1)) for x, y in outline]
        n = len(outline)
        for i in range(n):
            j = (i + 1) % n
            self.bm.faces.new((bot[i], bot[j], top[j], top[i]))
        self.bm.faces.new(list(reversed(bot))); self.bm.faces.new(top)
        for k, v in enumerate(bot + top):
            x, y = outline[k % n]
            e = 1.0 if (edge_side is not None and x * edge_side < 0.0008 * abs(edge_side)) else 0.0
            v[self.col] = colour[:3] + (e,)

    def ring(self, centre, rx, ry, tube, colour, z=0.0, segs=44):
        """An oval finger loop lying flat."""
        cx, cy = centre
        for i in range(segs):
            a0 = 2 * math.pi * i / segs; a1 = 2 * math.pi * (i + 1) / segs
            p0 = Vector((cx + rx * math.cos(a0), cy + ry * math.sin(a0), z))
            p1 = Vector((cx + rx * math.cos(a1), cy + ry * math.sin(a1), z))
            d = p1 - p0
            m = Matrix.Translation((p0 + p1) / 2) @ d.to_track_quat("X", "Z").to_matrix().to_4x4() @ Matrix.Diagonal((d.length * 1.08, tube, tube * 0.8, 1))
            res = bmesh.ops.create_cube(self.bm, size=1.0, matrix=m)
            for v in res["verts"]: v[self.col] = colour

    def disc(self, r, h, colour, z=0.0):
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=16, radius1=r, radius2=r, depth=h,
                                    matrix=Matrix.Translation((0, 0, z)))
        for v in res["verts"]: v[self.col] = colour

    def write(self, path):
        bmesh.ops.split_edges(self.bm, edges=[e for e in self.bm.edges if e.calc_face_angle(0) > math.radians(40)])
        me = bpy.data.meshes.new("m"); self.bm.to_mesh(me)
        ob = bpy.data.objects.new("o", me); bpy.context.collection.objects.link(ob)
        attr = me.color_attributes["Col"]
        cols = {i: tuple(attr.data[i].color) for i in range(len(me.vertices))}
        pos = {(round(v.co.x, 5), round(v.co.y, 5), round(v.co.z, 5)): cols[v.index] for v in me.vertices}
        nv, nt = meshbytes.write(ob, path, lambda p, n: pos.get((round(p.x, 5), round(p.y, 5), round(p.z, 5)), (1, 0, 0, 0)))
        print(f"[tools] {os.path.basename(path)}: {nv} verts, {nt} tris")

def blade_outline(length, root_w, tip_w, side, curve=0.0, steps=14):
    """Blade in front of the screw: the cutting edge runs along x = 0 (the side facing
    the other blade), the back curves; side +1 puts the blade body on +x."""
    edge, back = [], []
    for i in range(steps + 1):
        t = i / steps
        y = t * length
        bend = curve * length * t * t
        w = root_w + (tip_w - root_w) * t ** 0.9
        edge.append((side * (bend * 0.2), y))
        back.append((side * (w + bend * 0.2), y))
    return edge + list(reversed(back))

def handle_outline(length, w, side):
    return [(side * 0.002, 0.0), (side * w, 0.0), (side * w * 1.2, -length), (side * 0.002, -length)]

def nail(out):
    for side, name in ((1, "NailA"), (-1, "NailB")):
        h = Half()
        z0 = 0.0 if side > 0 else -0.0016
        h.slab(blade_outline(0.045, 0.0055, 0.0012, side, curve=0.18), z0, z0 + 0.0016, STEEL, edge_side=side)
        h.slab(handle_outline(0.022, 0.0035, side), z0, z0 + 0.0022, STEEL)
        h.ring((side * 0.012, -0.034), 0.010, 0.008, 0.0024, STEEL, z0 + 0.001)
        if side > 0: h.disc(0.0028, 0.0042, BRASS)
        h.write(os.path.join(out, name + ".bytes"))

def kitchen(out):
    for side, name in ((1, "KitchenA"), (-1, "KitchenB")):
        h = Half()
        z0 = 0.0 if side > 0 else -0.0022
        h.slab(blade_outline(0.095, 0.011, 0.003, side), z0, z0 + 0.0022, STEEL, edge_side=side)
        h.slab(handle_outline(0.03, 0.007, side), z0, z0 + 0.0024, STEEL)
        # Moulded black handles: a small loop for the thumb, a long one for three fingers.
        big = side < 0
        h.ring((side * 0.02, -0.058 if big else -0.05), 0.019 if big else 0.013, 0.03 if big else 0.016, 0.0065, PLASTIC, z0 + 0.0012)
        h.slab(handle_outline(0.03, 0.009, side), z0 - 0.002, z0 + 0.0045, PLASTIC)
        if side > 0: h.disc(0.0045, 0.006, STEEL)
        h.write(os.path.join(out, name + ".bytes"))

def shears(out):
    """Spring sheep shears: two long triangular blades on straight arms joined at the
    back by a steel bow. The pivot is at the bow, 0.16 m behind the blades."""
    for side, name in ((1, "ShearsA"), (-1, "ShearsB")):
        h = Half()
        z0 = 0.0 if side > 0 else -0.003
        # Arm from the bow (origin) forward to the blade root, splayed out to the side.
        arm = [(side * 0.004, 0.0), (side * 0.016, 0.0), (side * 0.03, 0.16), (side * 0.012, 0.16)]
        h.slab(arm, z0 - 0.002, z0 + 0.005, STEEL)
        # Blade: 0.15 m, broad at the root, pointed tip.
        bl = [(x + side * 0.012, y + 0.16) for x, y in blade_outline(0.15, 0.03, 0.002, side, curve=0.04)]
        h.slab(bl, z0, z0 + 0.003, STEEL, edge_side=side)
        # Half of the steel bow spring at the back.
        h.ring((side * 0.0, -0.022), 0.022, 0.024, 0.004, STEEL, z0 + 0.0015, segs=18)
        h.write(os.path.join(out, name + ".bytes"))

def clippers(out):
    """Electric sheep-shearing handpiece. A: the motor body (black grip, steel nose)
    running back along -y from the comb, and the comb itself, 76 mm wide with 13 long
    teeth pointing forward (+y). B: the four-tooth cutter that rides on the comb;
    ToolView shakes it sideways while cutting. Origin at the back edge of the comb."""
    a = Half()
    # Grip: an octagonal tube from the nose back 0.27 m, swelling in the middle.
    segs = 10
    rings = []
    for i, (y, r) in enumerate([(-0.02, 0.024), (-0.06, 0.028), (-0.14, 0.031), (-0.22, 0.029), (-0.29, 0.022), (-0.3, 0.0)]):
        rings.append([a.bm.verts.new((r * math.cos(2 * math.pi * k / segs), y, 0.018 + r * 0.8 * math.sin(2 * math.pi * k / segs))) for k in range(segs)])
    for i in range(len(rings) - 1):
        for k in range(segs):
            q = (rings[i][k], rings[i][(k + 1) % segs], rings[i + 1][(k + 1) % segs], rings[i + 1][k])
            a.bm.faces.new(q)
    a.bm.faces.new(list(reversed(rings[0])))
    for i, ring in enumerate(rings):
        col = STEEL if i == 0 else PLASTIC
        for v in ring: v[a.col] = col[:3] + (0.0,)
    # Nose: steel block joining grip to comb.
    a.slab([(-0.03, -0.03), (0.03, -0.03), (0.036, 0.0), (-0.036, 0.0)], 0.0, 0.03, STEEL)
    # Comb plate and teeth.
    a.slab([(-0.038, -0.004), (0.038, -0.004), (0.038, 0.018), (-0.038, 0.018)], 0.0, 0.003, STEEL)
    for k in range(13):
        x = -0.036 + k * 0.006
        a.slab([(x - 0.0019, 0.018), (x + 0.0019, 0.018), (x + 0.0009, 0.05), (x, 0.053), (x - 0.0009, 0.05)], 0.0, 0.0025, STEEL, edge_side=None)
    a.write(os.path.join(out, "ClippersA.bytes"))

    b = Half()
    b.slab([(-0.03, 0.004), (0.03, 0.004), (0.03, 0.02), (-0.03, 0.02)], 0.003, 0.0055, STEEL)
    for k in range(4):
        x = -0.0225 + k * 0.015
        b.slab([(x - 0.004, 0.02), (x + 0.004, 0.02), (x + 0.001, 0.036), (x - 0.001, 0.036)], 0.003, 0.005, STEEL, edge_side=1)
    # The fork that drives it, a brass pin on top.
    b.slab([(-0.006, -0.01), (0.006, -0.01), (0.006, 0.008), (-0.006, 0.008)], 0.0055, 0.012, STEEL)
    b.disc(0.003, 0.004, BRASS, z=0.014)
    b.write(os.path.join(out, "ClippersB.bytes"))

if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    nail(out); kitchen(out); shears(out); clippers(out)

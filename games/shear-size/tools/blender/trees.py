"""Conifers for scale (world art direction v1, section 2): a lone 18 m larch by camp
at (148, 30) and a copse of nine 20-26 m spruces behind the rump (x -150..-120,
z 40..80). Their tops reach about two thirds of the way up the sleeping sheep.

Run headless:  python3 trees.py <out-dir>   -> Trees.bytes (world metres)
Each branch is a drooping quad whose needles are cut out by the Tree shader.
Vertex colour: R, G = the quad's UV (0-1), B = part (0 bark, 1 foliage), A = random.
"""
import math, os, random, sys
import bpy, bmesh
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

class Tree:
    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.verts.layers.float_color.new("Col")

    def trunk(self, base, height, r0, segs=8):
        res = bmesh.ops.create_cone(self.bm, cap_ends=False, segments=segs, radius1=r0, radius2=r0 * 0.15, depth=height,
                                    matrix=Matrix.Translation(Vector(base) + Vector((0, 0, height / 2))))
        for v in res["verts"]:
            v[self.col] = ((math.atan2(v.co.y - base[1], v.co.x - base[0]) / (2 * math.pi)) % 1.0, (v.co.z - base[2]) / height, 0.0, random.random())

    def branch(self, root, direction, length, width, droop):
        d = Vector(direction).normalized()
        side = d.cross(Vector((0, 0, 1))).normalized()
        tip = root + d * length + Vector((0, 0, -droop))
        mid = root + d * (length * 0.5) + Vector((0, 0, -droop * 0.3))
        r = random.random()
        # Two quads (root to mid, mid to tip) so the branch bends down.
        pts = [(root, 0.0, 0.25), (mid, 0.5, 1.0), (tip, 1.0, 0.55)]
        verts = []
        for p, u, w in pts:
            for s in (-1, 1):
                v = self.bm.verts.new(p + side * s * width * 0.5 * w + Vector((0, 0, 0.15 * w)))
                v[self.col] = (u, 0.5 + 0.5 * s, 1.0, r)
                verts.append(v)
        for k in range(2):
            a, b, c, e = verts[2 * k], verts[2 * k + 1], verts[2 * k + 3], verts[2 * k + 2]
            self.bm.faces.new((a, b, c, e))

def spruce(t, base, height):
    t.trunk(base, height, height * 0.016)
    base = Vector(base)
    z = height * 0.12
    while z < height * 0.97:
        f = (z / height)
        reach = height * 0.24 * (1.0 - f) ** 0.95 + 0.4
        n = max(5, int(9 * (1.0 - f) + 4))
        off = random.uniform(0, 2 * math.pi)
        for k in range(n):
            a = off + 2 * math.pi * k / n + random.uniform(-0.2, 0.2)
            d = Vector((math.cos(a), math.sin(a), 0.05))
            t.branch(base + Vector((0, 0, z)), d, reach * random.uniform(0.85, 1.1), reach * 0.55 + 0.3, reach * 0.35)
        z += height * random.uniform(0.045, 0.06)

def larch(t, base, height):
    t.trunk(base, height, height * 0.02)
    base = Vector(base)
    z = height * 0.2
    while z < height * 0.96:
        f = z / height
        reach = height * 0.2 * (1.0 - f) ** 0.8 + 0.5
        n = 5
        for k in range(n):
            a = random.uniform(0, 2 * math.pi)
            d = Vector((math.cos(a), math.sin(a), 0.2))
            t.branch(base + Vector((0, 0, z)), d, reach, reach * 0.5 + 0.4, reach * 0.18)
        z += height * random.uniform(0.06, 0.09)

if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    random.seed(3)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    t = Tree()
    larch(t, (148.0, 30.0, 0.0), 18.0)
    for k in range(9):
        spruce(t, (random.uniform(-150, -120), random.uniform(40, 80), 0.0), random.uniform(20, 26))
    me = bpy.data.meshes.new("t"); t.bm.to_mesh(me)
    ob = bpy.data.objects.new("t", me); bpy.context.collection.objects.link(ob)
    attr = me.color_attributes["Col"]
    pos = {(round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4)): tuple(attr.data[v.index].color) for v in me.vertices}
    nv, nt = meshbytes.write(ob, os.path.join(out, "Trees.bytes"), lambda p, n: pos.get((round(p.x, 4), round(p.y, 4), round(p.z, 4)), (0, 0, 0, 0)))
    print(f"[trees] {nv} verts, {nt} tris")

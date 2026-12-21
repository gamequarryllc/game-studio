"""The Baa-bot (economy spec 4, helpers): a robot shearer that roams the fleece.

Run headless:  python3 bots.py <out-dir>
Writes BaaBot.bytes: a 0.9 m disc, 0.17 m tall, origin at the centre of its base,
+Y forward (Unity +z). Off-white shell, charcoal top panel, black rubber bumper,
a steel comb across the front and a green status light. Vertex colour is sRGB
albedo for Prop.shader, alpha = roughness.
"""
import math, os, sys
import bpy, bmesh
from mathutils import Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

SHELL = (0.78, 0.77, 0.74, 0.45)
PANEL = (0.10, 0.10, 0.11, 0.3)
RUBBER = (0.04, 0.04, 0.04, 0.9)
STEEL = (0.55, 0.56, 0.58, 0.25)
LED = (0.25, 0.95, 0.35, 0.2)

def build(out):
    bm = bmesh.new()
    col = bm.verts.layers.float_color.new("Col")
    def paint(verts, c):
        for v in verts: v[col] = c
    def cyl(r, h, z, c, segs=48):
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r, depth=h, matrix=Matrix.Translation((0, 0, z + h / 2)))
        paint(res["verts"], c)
    def cone(r1, r2, h, z, c, segs=48):
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r1, radius2=r2, depth=h, matrix=Matrix.Translation((0, 0, z + h / 2)))
        paint(res["verts"], c)
    def box(cx, cy, cz, sx, sy, sz, c):
        res = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1)))
        paint(res["verts"], c)
    cyl(0.45, 0.06, 0.02, RUBBER)            # bumper band
    cone(0.44, 0.40, 0.08, 0.08, SHELL)      # shell, sloping in
    cyl(0.30, 0.012, 0.16, PANEL)            # top panel
    cyl(0.025, 0.01, 0.172, LED, segs=16)    # status light
    box(0.0, 0.18, 0.176, 0.16, 0.02, 0.006, SHELL)   # grille on the panel
    # Comb across the front, under the nose, with teeth reaching forward.
    box(0.0, 0.40, 0.03, 0.62, 0.06, 0.02, STEEL)
    for k in range(21):
        x = -0.30 + k * 0.03
        box(x, 0.46, 0.025, 0.012, 0.07, 0.01, STEEL)
    # Wheels just showing at the sides.
    for sx in (-1, 1):
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.05, radius2=0.05, depth=0.03,
                                    matrix=Matrix.Translation((sx * 0.43, 0, 0.05)) @ Matrix.Rotation(math.pi / 2, 4, "Y"))
        paint(res["verts"], RUBBER)
    bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if e.calc_face_angle(0) > math.radians(35)])
    me = bpy.data.meshes.new("BaaBot"); bm.to_mesh(me)
    ob = bpy.data.objects.new("BaaBot", me); bpy.context.collection.objects.link(ob)
    attr = me.color_attributes["Col"]
    cols = [tuple(attr.data[i].color) for i in range(len(me.vertices))]
    lut = {(round(v.co.x, 5), round(v.co.y, 5), round(v.co.z, 5)): cols[v.index] for v in me.vertices}
    nv, nt = meshbytes.write(ob, os.path.join(out, "BaaBot.bytes"), lambda p, n: lut.get((round(p.x, 5), round(p.y, 5), round(p.z, 5)), SHELL))
    print(f"[bots] BaaBot: {nv} verts, {nt} tris")

if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build(out)

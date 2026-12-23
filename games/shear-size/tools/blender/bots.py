"""The Baa-bot (economy spec 4, helpers): a robot shearer that roams the fleece.

Run headless:  python3 bots.py <out-dir>
Writes BaaBot.bytes: a 1.1 m disc, 0.3 m tall with a 1.3 m antenna, origin at the centre
of its base, +Y forward (Unity +z). Blue enamel shell with a cream band, charcoal panel,
black rubber bumper, a steel comb across the front, a spout at the back that the wool flies
out of, and an amber lamp on the antenna. Vertex colour is sRGB albedo for Prop.shader,
alpha = roughness.
"""
import math, os, sys
import bpy, bmesh
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

PAINT = (0.07, 0.40, 0.80, 0.34)   # cornflower-blue enamel: neither wool, grass nor the red tools
CREAM = (0.90, 0.88, 0.80, 0.45)
LAMP = (1.0, 0.56, 0.12, 0.0)      # alpha 0 is what makes Prop.shader light it (_Lamp)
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
    def rod(a, b, r1, r2, c, segs=10):
        a, b = Vector(a), Vector(b); d = b - a
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r1, radius2=r2, depth=d.length,
                                    matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4())
        paint(res["verts"], c)
    cyl(0.55, 0.07, 0.025, RUBBER)           # bumper band
    cone(0.540, 0.525, 0.075, 0.096, PAINT)  # painted shell: side, a cream band, shoulder, crown
    cyl(0.5205, 0.022, 0.1712, CREAM)
    cone(0.515, 0.440, 0.055, 0.1935, PAINT)
    cone(0.4395, 0.300, 0.035, 0.2487, PAINT)
    cyl(0.255, 0.014, 0.2838, PANEL)         # top panel
    cyl(0.03, 0.012, 0.298, LED, segs=16)    # status light
    box(0.0, 0.15, 0.300, 0.20, 0.025, 0.006, CREAM)   # grille on the panel
    # The blower's spout at the back, where the wool flies out.
    rod((0.0, -0.30, 0.20), (0.0, -0.53, 0.36), 0.085, 0.075, PANEL, 20)
    rod((0.0, -0.525, 0.357), (0.0, -0.545, 0.371), 0.092, 0.092, RUBBER, 20)
    # A whip antenna with a warning lamp, to find it by over the wool.
    rod((0.30, -0.22, 0.24), (0.30, -0.22, 0.31), 0.030, 0.022, RUBBER, 14)
    rod((0.30, -0.22, 0.305), (0.30, -0.24, 1.26), 0.011, 0.007, STEEL, 8)
    res = bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=9, radius=0.048, matrix=Matrix.Translation((0.30, -0.24, 1.29)))
    paint(res["verts"], LAMP)
    # Comb across the front, under the nose, with teeth reaching forward.
    box(0.0, 0.49, 0.035, 0.76, 0.07, 0.024, STEEL)
    for k in range(25):
        x = -0.36 + k * 0.03
        box(x, 0.56, 0.028, 0.012, 0.09, 0.011, STEEL)
    # Wheels just showing at the sides.
    for sx in (-1, 1):
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.06, radius2=0.06, depth=0.036,
                                    matrix=Matrix.Translation((sx * 0.53, 0, 0.06)) @ Matrix.Rotation(math.pi / 2, 4, "Y"))
        paint(res["verts"], RUBBER)
    bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if e.calc_face_angle(0) > math.radians(35)])
    me = bpy.data.meshes.new("BaaBot"); bm.to_mesh(me)
    ob = bpy.data.objects.new("BaaBot", me); bpy.context.collection.objects.link(ob)
    attr = me.color_attributes["Col"]
    cols = [tuple(attr.data[i].color) for i in range(len(me.vertices))]
    lut = {(round(v.co.x, 5), round(v.co.y, 5), round(v.co.z, 5)): cols[v.index] for v in me.vertices}
    nv, nt = meshbytes.write(ob, os.path.join(out, "BaaBot.bytes"), lambda p, n: lut.get((round(p.x, 5), round(p.y, 5), round(p.z, 5)), PAINT))
    print(f"[bots] BaaBot: {nv} verts, {nt} tris")

if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build(out)

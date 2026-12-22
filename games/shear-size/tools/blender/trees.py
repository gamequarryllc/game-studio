"""Trees for scale (world art direction v1, section 2): a copse of nine 20-26 m spruces
behind the rump (x -150..-120, z 40..80), their tops about two thirds of the way up the
sleeping sheep, and a hedgerow oak by the camp at (148, 30), where a lone larch stood until
critique v3 (a conifer alone in an English pasture looked planted by a toymaker).

Run headless:  python3 trees.py <out-dir>   -> Trees.bytes, Oak.bytes (world metres)
Spruces: each branch is a drooping quad whose needles are cut out by the Tree shader.
Vertex colour: R, G = the quad's UV (0-1), B = part (0 bark, 1 foliage), A = random.
The oak is a Prop-shader mesh like the camp: vertex colour RGB albedo, A roughness.
"""
import math, os, random, sys
import bpy, bmesh
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
from campkit import Kit, tint, mix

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

BARK = (0.31, 0.27, 0.21, 0.95)
LEAF_DARK = (0.12, 0.20, 0.075, 0.9)
LEAF_LIGHT = (0.37, 0.46, 0.15, 0.85)

def oak(out, at=(148.0, 30.0)):
    """An open-grown English oak, 13.5 m high and wider than it is tall: a short thick bole
    forking at 3.4 m into heavy crooked limbs, and a domed crown of two dozen leafy masses,
    each shingled with sprays of leaves so the outline is ragged, not a row of balloons."""
    k = Kit(seed=9)
    k.place(at[0], at[1])
    rnd = k.rng
    def bark(i, j): return tint(mix(BARK, (0.30, 0.33, 0.20, 0.95), 0.35 if j in (0, 1) and i < 3 else 0.0), rnd.uniform(0.8, 1.1))
    k.tube([(0, 0, -0.1), (0.02, 0, 0.35), (0.05, 0.02, 1.2), (0.0, 0.06, 2.5), (-0.03, 0.02, 3.5)], [1.0, 0.68, 0.55, 0.5, 0.56], 9, bark, caps=False)
    for q in range(5):   # root buttresses
        a = 2 * math.pi * q / 5 + 0.3
        k.tube([(0.5 * math.cos(a), 0.5 * math.sin(a), 0.75), (0.85 * math.cos(a), 0.85 * math.sin(a), 0.2), (1.25 * math.cos(a), 1.25 * math.sin(a), -0.08)],
               [0.16, 0.2, 0.1], 5, bark, caps=False)
    crown_c, crown_r = Vector((0.0, 0.0, 8.3)), Vector((5.5, 5.5, 4.0))
    limbs = []
    for q in range(7):
        a = 2 * math.pi * q / 7 + rnd.uniform(-0.3, 0.3)
        up = rnd.uniform(0.55, 1.0) if q < 6 else 3.0
        d = Vector((math.cos(a), math.sin(a), up)).normalized()
        ln = rnd.uniform(4.6, 6.0)
        p0 = Vector((0.15 * math.cos(a), 0.15 * math.sin(a), 3.2))
        bend = Vector((-math.sin(a), math.cos(a), 0)) * rnd.uniform(-0.8, 0.8)
        pts = [p0, p0 + d * ln * 0.3 + bend * 0.5 + Vector((0, 0, -0.15)), p0 + d * ln * 0.65 + bend + Vector((0, 0, 0.25)), p0 + d * ln + bend * 0.6 + Vector((0, 0, 0.9))]
        k.tube(pts, [0.32, 0.23, 0.15, 0.06], 6, bark, caps=False)
        limbs.append(pts)
        side = pts[1] + (pts[2] - pts[1]) * 0.4
        k.tube([side, side + bend.normalized() * 1.2 + Vector((0, 0, 0.9)), side + bend.normalized() * 2.2 + Vector((0, 0, 2.2))], [0.12, 0.08, 0.03], 5, bark, caps=False)
    # The crown: masses spread over a dome, lit from above, dark underneath.
    lumps = []
    n = 25
    for q in range(n):
        zf = -0.42 + 1.42 * (q + 0.5) / n          # low skirt to top
        a = q * 2.39996 + rnd.uniform(-0.25, 0.25)
        ring = math.sqrt(max(0.0, 1.0 - max(0.0, zf) ** 2)) * (1.0 if zf > 0 else 1.0 - 0.35 * zf * zf)
        c = crown_c + Vector((crown_r.x * ring * math.cos(a), crown_r.y * ring * math.sin(a), crown_r.z * zf))
        c += Vector((rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5), rnd.uniform(-0.3, 0.3)))
        r = Vector((rnd.uniform(2.1, 2.9), rnd.uniform(2.1, 2.9), rnd.uniform(1.45, 1.95)))
        lumps.append((c, r))
    for q, (c, r) in enumerate(lumps):   # the shaded heart of each mass
        hf = (c.z - 5.0) / 8.0
        def leaf(p, j, hf=hf):
            return mix(tint(LEAF_DARK, 0.85), tint(LEAF_DARK, 1.2), min(1.0, max(0.0, 0.2 * p + 0.3 * hf)))
        k.blob(c, r * 0.86, leaf, rot=(0, 0, rnd.uniform(0, 3.0)), sides=7, rings=4, lump=0.15, seed=q * 1.7)
    # Sprays of leaves shingled over every mass: ragged kites lying on its surface with their
    # outer edges lifted, lit by the mass's own roundness rather than each kite's tilt.
    verts, nrm, cols, tris = [], [], [], []
    for c, r in lumps:
        for _ in range(60):
            d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0.3, 1))).normalized()
            surf = c + Vector((d.x * r.x, d.y * r.y, d.z * r.z))
            crown_d = (surf - crown_c)
            if crown_d.length < 3.6: continue          # buried inside the crown
            crown_d.normalize()
            t1 = d.cross(Vector((0, 0, 1)))
            if t1.length < 0.1: t1 = Vector((1, 0, 0))
            t1.normalize(); t2 = d.cross(t1)
            spin = rnd.uniform(0, 2 * math.pi)
            u = t1 * math.cos(spin) + t2 * math.sin(spin); w = d.cross(u)
            size = rnd.uniform(0.75, 1.3)
            lift = rnd.uniform(0.1, 0.4)
            tri = [surf - u * size * 0.5 - w * size * rnd.uniform(0.3, 0.5) - d * 0.12,
                   surf - u * size * 0.3 + w * size * rnd.uniform(0.3, 0.5) - d * 0.05,
                   surf + u * size * rnd.uniform(0.5, 0.8) + d * lift + Vector((0, 0, -0.1))]
            b = len(verts)
            verts += tri
            nn = (d * 0.5 + crown_d * 0.5 + Vector((0, 0, 0.15))).normalized()
            nrm += [nn] * 3
            t = min(1.0, max(0.0, 0.3 + 0.3 * crown_d.z + 0.25 * (surf.z - 5.0) / 8.0 + rnd.uniform(-0.1, 0.1)))
            base = mix(LEAF_DARK, LEAF_LIGHT, t)
            cols += [tint(base, 0.8), tint(base, 0.92), tint(base, 1.12)]
            tris += [(b, b + 1, b + 2), (b, b + 2, b + 1)]   # both faces: the Prop shader culls backs, and the outline is all edge-on sprays
    k.raw(verts, tris, nrm, cols)
    k.write(os.path.join(out, "Oak.bytes"), "trees")


if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    random.seed(3)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    larch(Tree(), (148.0, 30.0, 0.0), 18.0)   # not written: it only keeps the spruces' random numbers as they were
    t = Tree()
    for k in range(9):
        spruce(t, (random.uniform(-150, -120), random.uniform(40, 80), 0.0), random.uniform(20, 26))
    me = bpy.data.meshes.new("t"); t.bm.to_mesh(me)
    ob = bpy.data.objects.new("t", me); bpy.context.collection.objects.link(ob)
    attr = me.color_attributes["Col"]
    pos = {(round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4)): tuple(attr.data[v.index].color) for v in me.vertices}
    nv, nt = meshbytes.write(ob, os.path.join(out, "Trees.bytes"), lambda p, n: pos.get((round(p.x, 4), round(p.y, 4), round(p.z, 4)), (0, 0, 0, 0)))
    print(f"[trees] {nv} verts, {nt} tris")
    oak(out)

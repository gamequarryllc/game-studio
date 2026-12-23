"""Trees for scale (world art direction v1, section 2): a copse of nine 20-26 m spruces
beyond the rump (x -169..-127, z 78..102), their tops about two thirds of the way up the
sleeping sheep, and a hedgerow oak by the camp at (148, 30), where a lone larch stood until
critique v3 (a conifer alone in an English pasture looked planted by a toymaker).

Run headless:  blender --background --python trees.py -- <out-dir>   -> Trees.bytes, Oak.bytes (world metres)
Drawn by Tree.shader. Vertex colour, spruces: R, G = the place on Trees.png (treesheet.py), A = how much
light gets there, B = part: 0 bark, 0.92 the dark heart, 0.94 to 1 a bough and its own tint.
The oak: B = 0.8 a spray of leaves (R, G its corners), 0.65 the crown's dark heart, A = light.
"""
import math, os, sys
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from campkit import Kit
from treesheet import uv

# x, z and height, all outside the wall north of the knoll: further south the evening sun lays their shadows on
# the sheep, and from the camp they stand against her rump.
SPRUCES = [(-150.40, 86.20, 22.3), (-168.40, 97.20, 25.6), (-143.60, 83.90, 24.8), (-127.69, 78.27, 22.9), (-157.30, 91.60, 19.4),
           (-148.20, 94.90, 23.5), (-156.10, 101.30, 23.0), (-162.80, 83.70, 25.5), (-130.53, 79.35, 25.2)]
CLEAR = 1.95    # metres: sheep browse the skirts to this height, and what hangs lower would stop a walker (Solids)


def spruce(k, at, height):
    """A Norway spruce: a tapering stem, a dark heart that no sky shows through, and tiers of boughs that
    sag from the stem and lift at the tip. Each bough is a flat spray folded along its twig like a low roof,
    with a comb of hanging twigs under it."""
    k.place(at[0], at[1]); rnd = k.rng; R = height * rnd.uniform(0.175, 0.205); lean = Vector((rnd.uniform(-.25, .25), rnd.uniform(-.25, .25), 0))
    axis = lambda z: lean * (z / height) ** 2 + Vector((0, 0, z))
    k.tube([axis(z) for z in (-0.4, 0.5, height * 0.5, height)], [height * 0.019, height * 0.0145, height * 0.009, 0.015], 7, lambda i, j: (0.5, 0.5, 0.0, rnd.random()), caps=False)
    def reach(f): return R * (1.0 - f) ** 0.82 + 0.22
    rings, sides = 6, 7; verts, nrm, cols, tris = [], [], [], []
    for i in range(rings):
        f = 0.15 + 0.80 * i / (rings - 1); r = reach(f) * (0.33 if i else 0.08)
        for j in range(sides): a = 2 * math.pi * (j + 0.5 * i) / sides; d = Vector((math.cos(a), math.sin(a), 0)); verts.append(axis(f * height) + d * r); nrm.append(d + Vector((0, 0, 0.3))); cols.append((0.5, 0.5, 0.92, 0.12))
    for i in range(rings - 1):
        for j in range(sides): a, b = i * sides + j, i * sides + (j + 1) % sides; tris += [(a, b, a + sides), (b, b + sides, a + sides)]
    k.raw(verts, tris, nrm, cols)
    # Boughs wind up the stem, each at a height of its own: in even tiers the tree looks like a pagoda.
    n = 165
    for q in range(n):
        f = 0.135 + 0.845 * (q / (n - 1)) ** 0.80; z = height * f; a = q * 2.39996 + rnd.uniform(-.35, .35)
        d = Vector((math.cos(a), math.sin(a), 0)); side = Vector((-d.y, d.x, 0)); ln = reach(f) * rnd.uniform(0.76, 1.16); root = axis(z); shade = 0.945 + 0.05 * rnd.random(); half = ln * 0.34 + 0.08
        sag = 0.62 * (1 - f) ** 0.8 - 0.45 * f * f * f         # old boughs hang, young ones at the top reach up
        sag = min(sag, max(0.0, z - CLEAR - 0.35) / (0.86 * ln))
        line = lambda u: root + d * ln * u * (1 - 0.10 * u) + Vector((0, 0, ln * sag * (-1.5 * u + 0.65 * u * u)))
        def put(rows, cell, lift):
            verts, nrm, cols, tris = [], [], [], []; w = len(rows[0])
            for i, row in enumerate(rows):
                for j, (p, u, v) in enumerate(row):
                    p = Vector(p); p.z = max(p.z, CLEAR); verts.append(p); x, y = uv(cell, u, v)
                    nrm.append(d * 0.75 + side * (v - 0.5) * (0.7 if cell == "bough" else 0) + Vector((0, 0, lift))); cols.append((x, y, shade, min(1.0, (0.16 + 0.84 * u) * (1.0 if cell == "bough" else 0.55 + 0.35 * v))))
            for i in range(len(rows) - 1):
                for j in range(w - 1): c = i * w + j; tris += [(c, c + w, c + 1), (c + 1, c + w, c + w + 1)]
            k.raw(verts, tris, nrm, cols)
        put([[(line(u) + side * s * half + Vector((0, 0, -abs(s) * half * 0.62)), u, 0.5 + 0.5 * s) for s in (-1, 0, 1)] for u in (0.0, 0.5, 1.0)], "bough", 0.55)
        if f < 0.93:
            fall = ln * 0.50 + 0.15
            put([[(line(u) + side * 0.06 * ln + Vector((0, 0, (v - 0.93) * fall)), u, v) for v in (0.0, 1.0)] for u in (0.05, 0.55, 1.0)], "curtain", 0.15)


def oak(out, at=(148.0, 30.0)):
    """An open-grown English oak, 13.5 m high and wider than it is tall: a short thick bole
    forking at 3.4 m into heavy crooked limbs, and a domed crown of two dozen leafy masses,
    each covered in small sprays of leaves."""
    k = Kit(seed=9)
    k.place(at[0], at[1])
    rnd = k.rng
    def bark(i, j): return (0.5, 0.5, 0.0, rnd.random())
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
        def leaf(p, j): return (0.5, 0.5, 0.65, 0.08)
        k.blob(c, r * 0.74, leaf, rot=(0, 0, rnd.uniform(0, 3.0)), sides=7, rings=4, lump=0.15, seed=q * 1.7)
    # Sprays of leaves over every mass and just inside it: small cards, each cut into a dozen
    # leaves by the Tree shader, lit by the crown's roundness and not by the card's own tilt.
    verts, nrm, cols, tris = [], [], [], []
    for c, r in lumps:
        for _ in range(230):
            d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0.25, 1))).normalized()
            deep = rnd.uniform(0.80, 1.14)
            surf = c + Vector((d.x * r.x, d.y * r.y, d.z * r.z)) * deep
            crown_d = surf - crown_c
            if crown_d.length < 3.6: continue          # buried inside the crown
            crown_d.normalize()
            face = (d + Vector((rnd.gauss(0, 0.55), rnd.gauss(0, 0.55), rnd.gauss(0, 0.55)))).normalized()
            u = face.cross(Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1)))).normalized(); w = face.cross(u)
            h = rnd.uniform(0.42, 0.68)
            nn = (d * 0.55 + crown_d * 0.45 + Vector((0, 0, 0.12))).normalized()
            t = min(1.0, max(0.0, 0.34 + 0.26 * d.z + 0.16 * crown_d.z + 1.1 * (deep - 0.97) + rnd.uniform(-0.13, 0.13)))
            b = len(verts)
            verts += [surf - u * h - w * h, surf + u * h - w * h, surf + u * h + w * h, surf - u * h + w * h]
            nrm += [nn] * 4
            cols += [(0.0, 0.0, 0.8, t), (1.0, 0.0, 0.8, t), (1.0, 1.0, 0.8, t), (0.0, 1.0, 0.8, t)]
            tris += [(b, b + 1, b + 2), (b, b + 2, b + 3)]
    k.raw(verts, tris, nrm, cols)
    k.write(os.path.join(out, "Oak.bytes"), "trees")


if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    k = Kit(seed=3)
    for x, z, high in SPRUCES: spruce(k, (x, z), high)
    k.write(os.path.join(out, "Trees.bytes"), "trees")
    oak(out)

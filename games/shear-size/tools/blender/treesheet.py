"""Trees.png: whole trees as they look from the far fells, and the boughs of the spruces.

Each tree is built here twig by twig and looked at from the side by Cycles. The sheet holds no colour:
R, G are the leaves' own normal (right, up; the rest points at the eye), B how much of the sky gets
to them, A the cut-out. So FarTree.shader can light a card with the real sun, from any side, and give
every tree its own green. trees.py cuts the spruces' boughs from it (Tree.shader), World/FarTrees.cs
stands the far copses up from it; both read the places below, so keep them in step.

Run headless:  blender --background --python treesheet.py -- <textures-dir>
"""
import math, os, random, sys

SIZE = 1024
# Left, bottom, side, in pixels.
CELLS = {
    "oak": (0, 0, 256), "sycamore": (256, 0, 256), "ash": (512, 0, 256), "beech": (768, 0, 256),
    "thicket": (0, 256, 256), "pine": (256, 256, 256), "spruce": (512, 256, 256), "larch": (768, 256, 256),
    "bough": (0, 512, 512), "curtain": (512, 512, 512),
}
MARGIN = 0.03   # of a cell, kept clear on every side; a tree's foot stands on it


def uv(name, u, v):
    """The place on the sheet of (u, v), 0 to 1 across what is drawn in a cell."""
    x, y, s = CELLS[name]
    return ((x + s * (MARGIN + u * (1 - 2 * MARGIN))) / SIZE, (y + s * (MARGIN + v * (1 - 2 * MARGIN))) / SIZE)


if __name__ == "__main__":
    import bpy
    import numpy as np
    from mathutils import Vector, Matrix

    class Board:
        """Faces in cell units (0 to 1, z towards the eye), each with a normal of its own."""
        def __init__(self): self.v, self.f, self.n, self.k = [], [], [], []

        def cell(self, name):
            self.x, self.y, s = CELLS[name]; self.s = s * (1 - 2 * MARGIN); self.x += s * MARGIN; self.y += s * MARGIN
            self.lo, self.hi = -MARGIN * 0.8, 1 + MARGIN * 0.8; random.seed(name)

        def face(self, pts, n, tone=1.0):
            if any(not (self.lo < p[0] < self.hi and self.lo < p[1] < self.hi) for p in pts): return
            b = len(self.v); self.v += [((self.x + p[0] * self.s) / SIZE, (self.y + p[1] * self.s) / SIZE, p[2] * self.s / SIZE) for p in pts]
            self.f.append(tuple(range(b, b + len(pts)))); self.n += [tuple(n)] * len(pts); self.k += [tone] * len(pts)

        def stick(self, a, b, r0, r1, tone=0.5):
            """A limb: a flat strip turned to the eye, its two halves lit as a round one is."""
            a, b = Vector(a), Vector(b); d = b - a; s = Vector((-d.y, d.x, 0))
            if s.length < 1e-6: return
            s.normalize()
            for q in (-1, 1): self.face([a, b, b + s * q * r1, a + s * q * r0], (s * q * 0.7 + Vector((0, 0, 0.7))).normalized(), tone)

        def leaf(self, at, size, n, tone=1.0):
            """A clump of leaves: a ragged scrap facing about where it likes."""
            f = (n + Vector((random.gauss(0, .5), random.gauss(0, .5), random.gauss(0, .5)))).normalized(); u = f.cross(Vector((random.gauss(0, 1), random.gauss(0, 1), random.gauss(0, 1)))).normalized(); w = f.cross(u)
            self.face([Vector(at) + u * size * math.cos(a) * r + w * size * math.sin(a) * r for a, r in ((0.2, 1), (1.5, .6), (2.9, 1), (4.3, .65))], (n * 0.9 + f * 0.28 * (1 if f.dot(n) > 0 else -1)).normalized(), tone)

    b = Board()

    def ball():
        while True:
            d = Vector([random.gauss(0, 1) for _ in range(3)])
            if d.length > 0.01: return d.normalized()

    def crown(middle, radii, lumps, small, leaves, size, bole=None, thick=0.02, flat=0.75, low=-0.6, gap=0.0, limbs=True, first=None):
        """A broadleaf crown: masses over a dome, leaves in the skin of each, limbs from the bole to them."""
        middle, radii = Vector(middle), Vector(radii); masses = []
        for q in range(lumps):
            zf = low + (0.98 - low) * (q + 0.5) / lumps; a = q * 2.39996 + random.uniform(-0.5, 0.5); ring = math.sqrt(max(0.10, 1 - zf * zf)) * random.uniform(0.70, 1.12)
            # Few big masses and many small ones, no two alike, so that the outline is broken and there is shade between them.
            k = small[0] + (small[1] - small[0]) * random.random() ** 1.6; c = middle + Vector((radii.x * ring * math.cos(a), radii.y * zf * random.uniform(0.88, 1.08), radii.z * ring * math.sin(a))) * (1 - k * 0.72)
            masses.append((c, Vector((k * radii.x * random.uniform(1, 1.35), k * radii.x * flat, k * radii.x))))
        if bole:
            fork = Vector((bole[0], bole[1], 0)); mid = Vector((bole[0] + random.uniform(-.008, .008), bole[1] * 0.5, 0)); b.stick((bole[0], -0.02, 0), mid, thick * 1.35, thick); b.stick(mid, fork, thick, thick * 0.9)
            if limbs:
                for c, r in masses:
                    bend = fork.lerp(c, 0.5) + Vector((random.uniform(-.02, .02), -0.02, 0)); b.stick(fork, bend, thick * 0.55, thick * 0.33); b.stick(bend, c, thick * 0.33, thick * 0.1)
        total = sum(r.x * r.y for _, r in masses)
        for c, r in masses:
            for _ in range(int(leaves * r.x * r.y / total)):
                d = ball(); d.y = d.y + 0.25; deep = random.uniform(0.75, 1.03) if random.random() < 0.9 else random.uniform(1.0, 1.16); p = c + Vector((d.x * r.x, d.y * r.y, d.z * r.z)) * deep
                if gap and math.sin(p.x * 41 + c.x * 90) * math.sin(p.y * 47 + c.y * 70) > 1 - gap: continue
                o = p - middle; o = Vector((o.x / radii.x, o.y / radii.y, o.z / radii.z)); n = (d.normalized() * 0.85 + (o.normalized() if o.length > 1e-3 else d) * 0.4 + Vector((0, 0.08, 0))).normalized()
                b.leaf(p, size * random.uniform(0.7, 1.3), n)

    def conifer(half, tiers, droop, dense, size, bare=0.05, ragged=0.15, power=0.85, curl=0.0):
        """A spire: tiers of boughs out from the stem, each a fringe that hangs from its twig."""
        b.stick((0.5, -0.02, 0), (0.5, 0.97, 0), 0.013, 0.002)
        for t in range(tiers):
            f = bare + (0.985 - bare) * (t / tiers) ** 0.94; reach = half * (1 - f) ** power * random.uniform(1 - ragged, 1 + ragged * 0.6) + 0.008; n = max(6, int(13 * (1 - f) + 5)); off = random.uniform(0, 6.28)
            for q in range(n):
                a = off + 2 * math.pi * q / n + random.uniform(-.15, .15); ln = reach * random.uniform(0.75, 1.08); d = Vector((math.cos(a), 0, math.sin(a))); root = Vector((0.5, f, 0))
                line = lambda u: root + d * ln * u + Vector((0, ln * (-droop * u + curl * u * u), 0))
                b.stick(root, line(0.8), 0.003, 0.001, 0.35)
                for _ in range(int(dense * ln / half) + 5):
                    u = random.random() ** 0.7; wide = ln * 0.30 * (1.1 - u); side = Vector((-d.z, 0, d.x)) * random.uniform(-wide, wide); p = line(u) + side + Vector((0, -random.random() ** 1.6 * size * 2.2, 0))
                    nn = (d * 0.8 + side.normalized() * 0.25 + Vector((0, 0.5, 0))).normalized(); hang = Vector((d.x * 0.5 + random.gauss(0, .3), -0.9, d.z * 0.5 + random.gauss(0, .3))).normalized() * size * random.uniform(0.7, 1.5)
                    s = hang.cross(ball()).normalized() * size * 0.32; b.face([p - s, p + s, p + hang + s * 0.2, p + hang - s * 0.2], (nn + ball() * 0.3).normalized(), 0.45 + 0.6 * u)

    b.cell("oak"); crown((0.5, 0.55, 0), (0.455, 0.40, 0.42), 15, (0.24, 0.50), 26000, 0.0115, bole=(0.48, 0.25), thick=0.026, low=-0.55, flat=0.66)
    b.cell("sycamore"); crown((0.5, 0.53, 0), (0.40, 0.46, 0.38), 17, (0.26, 0.54), 27000, 0.0110, bole=(0.51, 0.2), thick=0.019, low=-0.85, flat=0.78)
    b.cell("ash"); crown((0.5, 0.58, 0), (0.42, 0.42, 0.36), 13, (0.20, 0.42), 15000, 0.0105, bole=(0.5, 0.32), thick=0.017, low=-0.75, flat=0.85)
    b.cell("beech"); crown((0.49, 0.50, 0), (0.47, 0.49, 0.42), 23, (0.20, 0.50), 30000, 0.0105, bole=(0.5, 0.14), thick=0.024, low=-0.92, flat=0.58)
    b.cell("thicket")   # thorn, hazel and saplings along the foot of a wood: wide and low, down to the grass
    for q in range(9): x = 0.12 + 0.76 * q / 8; h = (0.11, 0.17, 0.24, 0.15, 0.20, 0.27, 0.16, 0.19, 0.10)[q]; crown((x, h * 0.8, random.uniform(-.12, .12)), (random.uniform(.10, .15), h, .12), 6, (0.55, 0.80), 3400, 0.011, low=-0.95)
    b.cell("pine")      # an old Scots pine: a long bare stem and flat plates of needles
    stem = [Vector(p) for p in ((0.46, -0.02, 0), (0.48, 0.3, 0), (0.52, 0.6, 0), (0.50, 0.88, 0))]
    for i in range(3): b.stick(stem[i], stem[i + 1], 0.021 - 0.005 * i, 0.016 - 0.005 * i, 0.8)
    for q in range(15):
        t = q / 14; a = q * 2.4; y = 0.50 + 0.42 * t; r = 0.33 * math.sin(math.pi * (0.28 + 0.66 * t)); c = Vector((0.5 + math.cos(a) * r * 0.75, y + random.uniform(-.02, .02), math.sin(a) * r * 0.75)); b.stick((0.51, y - 0.08, 0), c, 0.007, 0.003, 0.7)
        for _ in range(1000):
            d = ball(); p = c + Vector((d.x * 0.125, d.y * 0.048, d.z * 0.12)) * random.uniform(0.6, 1.1); b.leaf(p, 0.0095, (d * 0.7 + Vector((0, 0.5, 0))).normalized())
    b.cell("spruce"); conifer(0.225, 27, 0.50, 60, 0.017, bare=0.035, ragged=0.28, curl=0.18)
    b.cell("larch"); conifer(0.215, 24, 0.12, 26, 0.017, bare=0.14, ragged=0.42, power=0.75, curl=0.12)

    def needles(p0, p1, length, step, wide, tone, flat=False):
        p0, p1 = Vector(p0), Vector(p1); d = p1 - p0; ln = d.length; d.normalize(); s = Vector((-d.y, d.x, 0)); b.stick(p0, p1, 0.0024, 0.0012, tone * 0.55)
        for k in range(max(2, int(ln / step))):
            t = (k + random.random()) * step / ln; p = p0 + (p1 - p0) * min(t, 1.0)
            for q in (-1, 1):
                w = (d * random.uniform(0.6, 1.0) + s * q * random.uniform(0.5, 1.0) + Vector((0, 0, random.uniform(0.0, 0.5)))).normalized(); e = p + w * length * random.uniform(0.75, 1.15) * (1 - 0.35 * t); c = w.cross(Vector((0, 0, 1))).normalized() * wide
                b.face([p - c, p + c, e + c * 0.3, e - c * 0.3], (Vector((w.x * 0.45, w.y * 0.45, 0.8))).normalized(), tone * random.uniform(0.8, 1.1))

    # One flat spray of a spruce from above: the stem at the left, the tip at the right.
    b.cell("bough"); needles((0, 0.5, 0.02), (0.98, 0.5, 0.02), 0.026, 0.0035, 0.0035, 0.95)
    for k in range(15):
        t = k / 14; x = 0.02 + 0.90 * t; reach = 0.47 * min(1.0, 0.55 + 1.6 * t) * (1 - t) ** 0.62 + 0.03
        for q in (-1, 1):
            a = q * random.uniform(0.72, 0.95); ln = reach * random.uniform(0.62, 1.12) / math.sin(abs(a)); ln = min(ln, (0.985 - x) / math.cos(a)); p = Vector((x + random.uniform(-.01, .01), 0.5, random.uniform(-.03, .01))); d = Vector((math.cos(a), math.sin(a), -0.05)); e = p + d * ln
            needles(p, e, 0.026, 0.0040, 0.0034, 0.55 + 0.45 * t)
            for j in range(1, int(ln / 0.050)):
                u = j * 0.050 / ln; l2 = (0.12 * (1 - u) + 0.025) * random.uniform(0.6, 1.15)
                for q2 in (-1, 1):
                    a2 = a + q2 * random.uniform(0.6, 0.85); o = p + d * ln * u; needles(o, o + Vector((math.cos(a2), math.sin(a2), -0.1)) * l2, 0.023, 0.0045, 0.0034, 0.75 + 0.3 * u)
    # The same from the side: twigs hanging from the branch like a comb, longest a third of the way out.
    b.cell("curtain"); needles((0, 0.93, 0.05), (0.98, 0.93, 0.05), 0.030, 0.0035, 0.0035, 1.0)
    for k in range(62):
        x = 0.005 + 0.96 * (k + random.random()) / 62; ln = (0.86 * min(1.0, 0.5 + 1.6 * x) * (1 - x) ** 0.55 + 0.06) * random.uniform(0.35, 1.05); z = random.uniform(-0.12, 0.04); lean = random.uniform(-0.02, 0.10); p = Vector((x, 0.93, z)); m = p + Vector((lean * 0.4, -ln * 0.5, 0)); e = p + Vector((lean + 0.03, -ln, 0))
        e.x = min(e.x, 0.99); tone = 0.45 + 0.55 * (z + 0.12) / 0.16; needles(p, m, 0.027, 0.0046, 0.0036, tone); needles(m, e, 0.024, 0.0046, 0.0034, tone * 1.05)

    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    me = bpy.data.meshes.new("board"); me.from_pydata(b.v, [], b.f); ob = bpy.data.objects.new("board", me); sc.collection.objects.link(ob)
    n = np.array(b.n, np.float32); at = me.attributes.new("N", "FLOAT_COLOR", "POINT"); at.data.foreach_set("color", np.concatenate([n[:, :2] * 0.5 + 0.5, np.array(b.k, np.float32)[:, None], np.ones((len(n), 1), np.float32)], 1).ravel())

    def material(name, attribute):
        m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); end = t.nodes.new("ShaderNodeOutputMaterial")
        if attribute: a = t.nodes.new("ShaderNodeAttribute"); a.attribute_name = "N"; s = t.nodes.new("ShaderNodeEmission"); t.links.new(a.outputs[0], s.inputs[0])
        else: s = t.nodes.new("ShaderNodeBsdfDiffuse"); s.inputs[0].default_value = (0.4, 0.4, 0.4, 1)
        t.links.new(s.outputs[0], end.inputs[0]); return m
    own, white = material("own", True), material("white", False); me.materials.append(own)
    w = bpy.data.worlds.new("w"); w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.55; sc.world = w
    sun = bpy.data.lights.new("s", "SUN"); sun.energy = 5.0; sun.angle = 1.2; so = bpy.data.objects.new("s", sun); so.rotation_euler = (math.radians(-55), 0, 0); sc.collection.objects.link(so)   # the bright top of the sky (up is +Y here)
    cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"; cam.ortho_scale = 1.0; co = bpy.data.objects.new("c", cam); co.location = (0.5, 0.5, 5); sc.collection.objects.link(co); sc.camera = co
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 64; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 3; sc.cycles.filter_width = 1.0
    sc.render.film_transparent = True; sc.view_settings.view_transform = "Standard"; sc.render.resolution_x = sc.render.resolution_y = SIZE; sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.image_settings.color_mode = "RGBA"; sc.render.image_settings.color_depth = "32"

    def shoot(m):
        me.materials[0] = m; tmp = os.path.join(bpy.app.tempdir, m.name + ".exr"); sc.render.filepath = tmp; bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(tmp); px = np.empty(SIZE * SIZE * 4, np.float32); im.pixels.foreach_get(px); return px.reshape(SIZE, SIZE, 4)
    data, light = shoot(own), shoot(white); a = data[..., 3:4]; rgb = data[..., :3].copy(); rgb[..., 2] *= light[..., 1] / np.maximum(a[..., 0], 1e-4)   # premultiplied
    for name, (cx, cy, k) in CELLS.items():
        s = np.s_[cy:cy + k, cx:cx + k]; bright = np.percentile((rgb[s][..., 2] / np.maximum(a[s][..., 0], 1e-4))[a[s][..., 0] > 0.6], 96); rgb[s][..., 2] /= bright
        # Spread outward what is there, or small mips would get rims.
        levels = [(rgb[s].copy(), a[s].copy())]
        while levels[-1][0].shape[0] > 1: c, m = levels[-1]; h = c.shape[0] // 2; levels.append((c.reshape(h, 2, h, 2, 3).mean((1, 3)), m.reshape(h, 2, h, 2, 1).mean((1, 3))))
        c, m = levels[-1]; back = c / np.maximum(m, 1e-6)
        for c, m in reversed(levels[:-1]): back = np.repeat(np.repeat(back, 2, 0), 2, 1); g = np.clip(m * 4, 0, 1); back = back * (1 - g) + g * c / np.maximum(m, 1e-4)
        rgb[s] = back; print(f"[treesheet] {name}: cover {float(a[s].mean()):.2f}")
    img = bpy.data.images.new("Trees", SIZE, SIZE, alpha=True); img.colorspace_settings.name = "Non-Color"; img.alpha_mode = "CHANNEL_PACKED"; img.pixels.foreach_set(np.clip(np.concatenate([rgb, a], 2), 0, 1).astype(np.float32).ravel()); img.file_format = "PNG"; img.filepath_raw = os.path.join(sys.argv[-1], "Trees.png"); img.save()
    print("[treesheet]", len(b.f), "faces")

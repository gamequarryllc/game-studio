"""A small mesh kit for the camp models: boxes, swept tubes, lathed shapes and sheets, with
smooth or flat normals, written straight to the .bytes format (meshbytes.write_raw).

Blender axes: (X, Y, Z) = world (x, z, up). Faces are counter-clockwise seen from outside.
Vertex colour RGB is the albedo (sRGB), A the roughness, as the Prop shader reads them.
"""
import math, os, random
from mathutils import Vector, Matrix, Euler, noise
import meshbytes


def tint(colour, k, rough=None):
    return (colour[0] * k, colour[1] * k, colour[2] * k, colour[3] if rough is None else rough)


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(4))


class Kit:
    def __init__(self, seed=1):
        self.P, self.N, self.C, self.T = [], [], [], []
        self.rng = random.Random(seed)
        self.M = Matrix.Identity(4)

    def place(self, x=0.0, y=0.0, z=0.0, yaw=0.0, tilt=(0.0, 0.0)):
        """Sets where the next parts go: local axes turned by yaw (radians) about Z at (x, y, z)."""
        self.M = Matrix.Translation((x, y, z)) @ Euler((tilt[0], tilt[1], yaw)).to_matrix().to_4x4()
        return self

    def raw(self, verts, tris, normals, cols):
        """Triangles with the caller's own normals (foliage, straw)."""
        base = len(self.P); r = self.M.to_3x3()
        for v, n, c in zip(verts, normals, cols):
            self.P.append(tuple(self.M @ Vector(v))); self.N.append(tuple((r @ Vector(n)).normalized())); self.C.append(c)
        self.T += [(base + a, base + b, base + c) for a, b, c in tris]

    # ---- core -------------------------------------------------------------------------
    def add(self, verts, faces, cols, smooth=False):
        """verts: Vectors; faces: 3 or 4 indices each; cols: one colour or one per vertex."""
        if not isinstance(cols, list): cols = [cols] * len(verts)
        verts = [self.M @ Vector(v) for v in verts]
        if smooth:
            tris = []
            for f in faces:
                tris.append((f[0], f[1], f[2]))
                if len(f) == 4: tris.append((f[0], f[2], f[3]))
            nrm = [Vector((0, 0, 0)) for _ in verts]
            keep = []
            for a, b, c in tris:
                n = (verts[b] - verts[a]).cross(verts[c] - verts[a])
                if n.length < 1e-10: continue
                nrm[a] += n; nrm[b] += n; nrm[c] += n
                keep.append((a, b, c))
            base = len(self.P)
            for v, n, c in zip(verts, nrm, cols):
                self.P.append(tuple(v)); self.C.append(c)
                self.N.append(tuple(n.normalized()) if n.length > 1e-12 else (0.0, 0.0, 1.0))
            self.T += [(base + a, base + b, base + c) for a, b, c in keep]
        else:
            for f in faces:
                p = [verts[i] for i in f]
                n = (p[1] - p[0]).cross(p[2] - p[0]) if len(f) == 3 else (p[2] - p[0]).cross(p[3] - p[1])
                if n.length < 1e-10: continue
                n = tuple(n.normalized())
                base = len(self.P)
                for i in f:
                    self.P.append(tuple(verts[i])); self.N.append(n); self.C.append(cols[i])
                self.T.append((base, base + 1, base + 2))
                if len(f) == 4: self.T.append((base, base + 2, base + 3))

    def write(self, path, tag="camp"):
        nv, nt = meshbytes.write_raw(path, self.P, self.N, self.C, self.T)
        print(f"[{tag}] {os.path.basename(path)}: {nv} verts, {nt} tris")
        return nt

    # ---- solids -----------------------------------------------------------------------
    def box(self, centre, size, rot=(0, 0, 0), colour=(1, 1, 1, 1), jitter=0.0, cols=None):
        r = rot if isinstance(rot, Matrix) else Euler(rot).to_matrix()
        c = Vector(centre)
        verts = []
        for sz in (-0.5, 0.5):
            for sy in (-0.5, 0.5):
                for sx in (-0.5, 0.5):
                    v = c + r @ Vector((sx * size[0], sy * size[1], sz * size[2]))
                    if jitter: v += Vector([self.rng.uniform(-jitter, jitter) for _ in range(3)])
                    verts.append(v)
        faces = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
        self.add(verts, faces, cols if cols else colour)

    def beam(self, a, b, w, h=None, colour=(1, 1, 1, 1), jitter=None, extend=0.0):
        """A sawn bar from a to b, w wide (sideways) and h high."""
        a, b = Vector(a), Vector(b)
        d = b - a
        r = d.to_track_quat("X", "Z").to_matrix()
        self.box((a + b) / 2, (d.length + extend, w, h if h else w), r, colour, w * 0.05 if jitter is None else jitter)

    def tube(self, pts, radius, sides=6, colour=(1, 1, 1, 1), smooth=True, caps=True, flat=1.0, up=(0, 0, 1), spin=0.0, twist=0.0):
        """Sweeps a ring along pts. radius and colour may be lists (one per point); a colour
        may also be a function (i, j) -> colour. flat squashes the ring along its second axis."""
        pts = [Vector(p) for p in pts]
        n = len(pts)
        rad = radius if isinstance(radius, (list, tuple)) else [radius] * n
        tang = []
        for i in range(n):
            t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)])
            tang.append(t.normalized() if t.length > 1e-9 else Vector((0, 0, 1)))
        upv = Vector(up)
        n1 = tang[0].cross(upv)
        if n1.length < 1e-4: n1 = tang[0].cross(Vector((1, 0, 0)))
        n1.normalize()
        verts, cols = [], []
        for i in range(n):
            t = tang[i]
            n1 = (n1 - t * n1.dot(t))
            if n1.length < 1e-6: n1 = t.cross(Vector((1, 0, 0)))
            n1.normalize()
            n2 = t.cross(n1)
            for j in range(sides):
                a = spin + twist * i + 2 * math.pi * j / sides
                verts.append(pts[i] + n1 * math.cos(a) * rad[i] + n2 * math.sin(a) * rad[i] * flat)
                cols.append(colour(i, j) if callable(colour) else colour[i] if isinstance(colour, list) else colour)
        faces = []
        for i in range(n - 1):
            for j in range(sides):
                k = (j + 1) % sides
                faces.append((i * sides + j, i * sides + k, (i + 1) * sides + k, (i + 1) * sides + j))
        self.add(verts, faces, cols, smooth)
        if caps:
            for i, flip in ((0, True), (n - 1, False)):
                if rad[i] < 1e-5: continue
                ring = [verts[i * sides + j] for j in range(sides)]
                rc = [cols[i * sides + j] for j in range(sides)]
                centre = sum(ring, Vector((0, 0, 0))) / sides
                cc = rc[0]
                fs = [((j + 1) % sides, j, sides) if flip else (j, (j + 1) % sides, sides) for j in range(sides)]
                self.add(ring + [centre], fs, rc + [cc], False)

    def lathe(self, profile, centre=(0, 0, 0), sides=12, colour=(1, 1, 1, 1), smooth=True, matrix=None, squash=(1, 1), deform=None, spin=0.0):
        """Turns a profile of (r, z) about Z. The surface faces to the right of the way the
        profile runs (run up for an outer wall, down for an inner one, inward for a top).
        colour: one, a list per profile point, or a function (k, j) -> colour."""
        c = Vector(centre)
        verts, cols = [], []
        for k, (r, z) in enumerate(profile):
            for j in range(sides):
                a = spin + 2 * math.pi * j / sides
                v = Vector((r * math.cos(a) * squash[0], r * math.sin(a) * squash[1], z))
                if deform: v = deform(v, k, j)
                v = (matrix @ v) if matrix else v
                verts.append(c + v)
                cols.append(colour(k, j) if callable(colour) else colour[k] if isinstance(colour, list) else colour)
        faces = []
        for k in range(len(profile) - 1):
            for j in range(sides):
                m = (j + 1) % sides
                faces.append((k * sides + j, k * sides + m, (k + 1) * sides + m, (k + 1) * sides + j))
        self.add(verts, faces, cols, smooth)

    def sheet(self, fn, nu, nv, colour, double=True, smooth=True):
        """A grid of fn(i, j) for i in 0..nu, j in 0..nv; colour(i, j) or one colour."""
        verts = [Vector(fn(i, j)) for j in range(nv + 1) for i in range(nu + 1)]
        cols = [colour(i, j) if callable(colour) else colour for j in range(nv + 1) for i in range(nu + 1)]
        w = nu + 1
        faces = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for j in range(nv) for i in range(nu)]
        self.add(verts, faces, cols, smooth)
        if double: self.add(verts, [f[::-1] for f in faces], cols, smooth)

    def blob(self, centre, radii, colour, rot=(0, 0, 0), sides=8, rings=5, lump=0.0, smooth=True, seed=0.0):
        """A lumpy ellipsoid (fleece, twine ball, stuffed sack tops)."""
        r = rot if isinstance(rot, Matrix) else Euler(rot).to_matrix()
        prof = [(math.sin(math.pi * k / rings), -math.cos(math.pi * k / rings)) for k in range(rings + 1)]
        def deform(v, k, j):
            s = 1.0 + lump * (math.sin(seed + j * 2.3 + k * 1.7) * 0.6 + math.sin(seed * 1.3 + j * 0.9 - k * 2.9) * 0.4) if 0 < k < rings else 1.0
            return Vector((v.x * radii[0] * s, v.y * radii[1] * s, v.z * radii[2] * s))
        self.lathe(prof, centre, sides, colour, smooth, r.to_4x4(), deform=deform)


# ---- weathered timber ---------------------------------------------------------------------
MOSS = (0.21, 0.25, 0.12, 0.95)
DIRT = (0.19, 0.155, 0.11, 0.95)
SILVER = (0.47, 0.465, 0.44, 0.9)      # what years of rain leave of any sawn face


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else hi if v > hi else v


def ground(c, z, k=0.0, moss=1.0):
    """Green creeping a hand's breadth up from the grass, and damp earth below it. z is the
    height above the ground in metres, k a noise value that makes the line ragged."""
    m = clamp(1.0 - z / (0.30 + 0.16 * k))
    c = mix(c, MOSS, clamp(m * m * (0.8 + 0.6 * k)) * 0.7 * moss)
    return mix(c, DIRT, clamp(1.0 - z / 0.08) * 0.8)


def grain(base, u, v, seed=0.0, wear=1.0):
    """Weathered timber u metres along the grain and v metres across it: dark and pale
    streaks, a finer figure, silvered patches, and here and there a check that has opened."""
    g = noise.noise(Vector((u * 1.3 + seed, v * 62.0, seed * 1.7)))
    f = noise.noise(Vector((u * 5.0 - seed, v * 120.0, 3.0 + seed)))
    s = noise.noise(Vector((u * 2.2 + 9.0, v * 7.0, seed * 0.6)))
    c = mix(base, SILVER, clamp(0.35 + 1.2 * s) * 0.5 * wear)
    k = 1.0 + 0.75 * g + 0.3 * f
    if g < -0.25: k *= 0.62
    return tint(c, clamp(k, 0.42, 1.4))


def _plank(self, a, b, w, h, colour, ns=3, nl=4, bevel=0.006, seed=None, moss=1.0, wear=1.0, roll=0.0, end=0.5, bow=0.0):
    """A sawn timber from a to b, w wide and h high, with worn arrises (a chamfer that the
    smooth normals round off), grain painted down every face in ns strips and nl lengths,
    dark end grain, and moss and earth where it meets the ground."""
    a, b = Vector(a), Vector(b)
    d = b - a; L = d.length
    r = d.to_track_quat("X", "Z").to_matrix() @ Matrix.Rotation(roll, 3, "X")
    mid = (a + b) / 2
    if seed is None: seed = self.rng.uniform(0.0, 60.0)
    c = min(bevel, w * 0.3, h * 0.3)
    hw, hh = w / 2, h / 2
    ring = []
    def side(p0, p1, face):
        for s in range(ns + 1):
            t = s / ns
            ring.append((p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, face, s))
    side((hw, -hh + c), (hw, hh - c), 0)
    side((hw - c, hh), (-hw + c, hh), 1)
    side((-hw, hh - c), (-hw, -hh + c), 2)
    side((-hw + c, -hh), (hw - c, -hh), 3)
    n = len(ring)
    verts, cols = [], []
    for l in range(nl + 1):
        x = -L / 2 + L * l / nl
        sway = bow * math.sin(math.pi * l / nl)
        for (y, z, face, s) in ring:
            p = mid + r @ Vector((x, y + sway, z))
            pw = self.M @ p
            across = face * 0.37 + (y if face in (1, 3) else z)
            col = grain(colour, x, across + seed * 0.13, seed, wear)
            if s in (0, ns): col = tint(col, 1.12)                  # the arris, rubbed pale
            if l in (0, nl): col = tint(col, 0.8)
            if moss: col = ground(col, pw.z, noise.noise(pw * 3.0), moss)
            verts.append(p); cols.append(col)
    faces = [(l * n + j, l * n + (j + 1) % n, (l + 1) * n + (j + 1) % n, (l + 1) * n + j) for l in range(nl) for j in range(n)]
    self.add(verts, faces, cols, True)
    for l, flip in ((0, True), (nl, False)):
        loop = [verts[l * n + j] for j in range(n)]
        centre = sum(loop, Vector((0, 0, 0))) / n
        cc = []
        for j, p in enumerate(loop + [centre]):
            k = end * (0.8 + 0.45 * abs(math.sin(j * 1.9 + seed))) if j < n else end * 0.7
            q = tint(colour, k)
            if moss: q = ground(q, (self.M @ p).z, 0.0, moss)
            cc.append(q)
        fs = [((j + 1) % n, j, n) if flip else (j, (j + 1) % n, n) for j in range(n)]
        self.add(loop + [centre], fs, cc, False)


def _batten(self, a, b, w, h=None, colour=(1, 1, 1, 1), moss=1.0, end=0.62, extend=0.0):
    """A thin lath or rail as a plain box whose corners carry the weather: each end its own
    tone, the cut ends darker, moss and earth by height."""
    a, b = Vector(a), Vector(b)
    d = b - a; h = h if h else w
    r = d.to_track_quat("X", "Z").to_matrix()
    c = (a + b) / 2
    ends = [self.rng.uniform(0.8, 1.15), self.rng.uniform(0.8, 1.15)]
    verts, cols = [], []
    for sz in (-0.5, 0.5):
        for sy in (-0.5, 0.5):
            for i, sx in enumerate((-0.5, 0.5)):
                v = c + r @ Vector((sx * (d.length + extend), sy * w, sz * h))
                v += Vector([self.rng.uniform(-w, w) * 0.05 for _ in range(3)])
                col = tint(mix(colour, SILVER, 0.25 * (sz + 0.5)), ends[i] * (1.06 if sz > 0 else 0.9))
                if moss: col = ground(col, (self.M @ v).z, self.rng.uniform(-0.3, 0.6), moss)
                verts.append(v); cols.append(col)
    faces = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    self.add(verts, faces[:4], cols)
    for f in faces[4:]:   # end grain
        self.add([verts[i] for i in f], [(0, 1, 2, 3)], [tint(cols[i], end) for i in f])


Kit.plank = _plank
Kit.batten = _batten

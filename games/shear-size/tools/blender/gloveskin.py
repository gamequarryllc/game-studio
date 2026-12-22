"""The leather of the gloved hand: one continuous skin over a posed hand (see hand.py).

The shape is a distance field (fingers, palm, thumb, gathered wrist and flared cuff blended
together), meshed with OpenVDB, then folded and stained like a worn cowhide driver's glove:
creases inside each bent joint, puckers fanning out from the elastic at the wrist, rolled
seams along the fingers, a double seam down the index side, brown in the folds and pale on
the high points. Every vertex also gets a second position, for the pose with the blades shut.
Runs inside Blender (needs numpy, openvdb and bpy).
"""
import math
import numpy as np

PALE = np.array([0.86, 0.73, 0.52]); BROWN = np.array([0.56, 0.36, 0.17]); GREY = np.array([0.47, 0.39, 0.31])
THREAD = np.array([0.90, 0.85, 0.72]); CLOTH = np.array([0.20, 0.25, 0.33])


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)

def bump(x, w): return np.exp(-(x / w) ** 2)

_rng = np.random.RandomState(7); _LAT = _rng.rand(32, 32, 32)
def vnoise(p):
    """Smooth value noise, 0..1, one cell per unit."""
    i = np.floor(p).astype(int); f = p - i; f = f * f * (3 - 2 * f); i &= 31; j = (i + 1) & 31
    x0, y0, z0, x1, y1, z1 = i[:, 0], i[:, 1], i[:, 2], j[:, 0], j[:, 1], j[:, 2]
    def l(a, b, t): return a + (b - a) * t
    c = _LAT
    return l(l(l(c[x0, y0, z0], c[x1, y0, z0], f[:, 0]), l(c[x0, y1, z0], c[x1, y1, z0], f[:, 0]), f[:, 1]),
             l(l(c[x0, y0, z1], c[x1, y0, z1], f[:, 0]), l(c[x0, y1, z1], c[x1, y1, z1], f[:, 0]), f[:, 1]), f[:, 2])
def fbm(p, n=3):
    s = 0; a = 0.5
    for _ in range(n): s = s + a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5
    return s / (1 - 0.5 ** n)


class Tube:
    """A finger: stations (4x4 frame, radius), the joints' positions along it and their bend."""
    def __init__(self, st, joints, name, flat=0.93):
        self.name = name; self.F = np.array([s[0] for s in st]); self.C = self.F[:, :3, 3]; self.R = np.array([s[1] for s in st])
        self.S = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(self.C, axis=0), axis=1))]); self.joints = joints; self.flat = flat
        self.move = None
    def near(self, p):
        """distance to the skin, segment index, place on the segment"""
        best = np.full(len(p), 1e9); seg = np.zeros(len(p), int); tt = np.zeros(len(p))
        for i in range(len(self.C) - 1):
            a, b = self.C[i], self.C[i + 1]; ab = b - a; q = p - a
            t = np.clip(q @ ab / max(1e-12, ab @ ab), 0, 1); d = np.linalg.norm(q - t[:, None] * ab, axis=1) - (self.R[i] + (self.R[i + 1] - self.R[i]) * t)
            m = d < best; best[m] = d[m]; seg[m] = i; tt[m] = t[m]
        return best, seg, tt
    def coords(self, p):
        d, i, t = self.near(p); T = t[:, None]
        c = self.C[i] * (1 - T) + self.C[i + 1] * T
        x = self.F[i, :3, 0] * (1 - T) + self.F[i + 1, :3, 0] * T; z = self.F[i, :3, 2] * (1 - T) + self.F[i + 1, :3, 2] * T
        q = p - c; s = self.S[i] * (1 - t) + self.S[i + 1] * t
        last = (i == len(self.C) - 2) & (t >= 1); y = self.F[-1, :3, 1]
        s = s + np.where(last, q @ y, 0)
        return d, s, np.arctan2(np.sum(q * z, 1), np.sum(q * x, 1)), self.R[i] * (1 - t) + self.R[i + 1] * t
    def carried(self, p):
        """Where p goes when the blades shut."""
        d, i, t = self.near(p); h = np.c_[p, np.ones(len(p))]
        a = np.einsum('nij,nj->ni', self.move[i], h)[:, :3]; b = np.einsum('nij,nj->ni', self.move[i + 1], h)[:, :3]
        return d, a + (b - a) * t[:, None]


class Glove:
    CUFF = 0.078
    def __init__(self, H, tubes, thumb, forearm, knuckles, sleeve):
        self.H = H; self.Hi = np.linalg.inv(H); self.tubes = tubes; self.thumb = thumb; self.sleeve = sleeve; self.knuckles = knuckles
        f = np.asarray(forearm, float); f /= np.linalg.norm(f); self.f = f
        self.W = H[:3, :3] @ np.array([0.0, 0.012, -0.001]) + H[:3, 3]
        e = H[:3, 0] - f * (H[:3, 0] @ f); self.e1 = e / np.linalg.norm(e); self.e2 = np.cross(self.e1, f) * 1.0
        if self.e2 @ H[:3, 2] < 0: self.e2 = -self.e2
        # the wrist inside the glove, bending from the hand to the forearm
        self.base = [((0, 0.022, -0.002), 0.0235)]

    def hand(self, p): return p @ self.Hi[:3, :3].T + self.Hi[:3, 3]
    def cuffco(self, p):
        q = p - self.W; a = q @ self.f; return a, q @ self.e1, q @ self.e2
    def cufflen(self, x, z):
        ang = np.arctan2(z, x); return self.CUFF + 0.007 * np.sin(ang) - 0.006 * np.abs(np.cos(ang))

    def palm(self, q):
        """The hand without its fingers, in the hand's own frame."""
        d = np.full(len(q), 1e9)
        def cone(a, b, ra, rb, k, fz=1.0):
            nonlocal d
            a = np.array(a, float); b = np.array(b, float); s = np.array([1, 1, 1 / fz]); A = a * s; B = b * s; Q = q * s
            ab = B - A; t = np.clip((Q - A) @ ab / (ab @ ab), 0, 1)
            e = (np.linalg.norm(Q - A - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)) * min(1, fz)
            d = smin(d, e, k) if k else np.minimum(d, e)
        for (x, y, z), r in self.knuckles:
            cone((x * 0.62, 0.010, -0.001), (x, y - 0.004, z - 0.001), 0.0165, r * 1.12, 0.013)
        cone((-0.016, 0.022, -0.010), (-0.030, 0.056, -0.010), 0.0165, 0.0135, 0.012)       # ball of the thumb
        cone((0.022, 0.020, -0.009), (0.028, 0.060, -0.008), 0.0145, 0.0120, 0.012)         # heel of the hand
        return d

    def cuff(self, p):
        a, x, z = self.cuffco(p); s = np.clip(a, -0.03, 0.2)
        k = smooth(0.0, 0.075, s)
        rx = 0.0335 + 0.0135 * k + 0.003 * smooth(0.0, -0.025, s); rz = 0.0235 + 0.0135 * k + 0.001 * smooth(0.0, -0.025, s)
        d = (np.sqrt((x / rx) ** 2 + (z / rz) ** 2) - 1) * np.minimum(rx, rz) * 1.12
        L = self.cufflen(x, z)
        body = np.maximum(d, -a - 0.014)
        body = np.maximum(body, a - L)
        hollow = np.maximum(-(d + 0.0030), 0.030 - a)
        body = np.maximum(body, -np.maximum(d + 0.0030, 0.030 - a))
        hem = np.sqrt((d + 0.0012) ** 2 + (a - L) ** 2) - 0.0027
        return smin(body, hem, 0.0015), d

    def field(self, p):
        q = self.hand(p); d = self.palm(q)
        c, _ = self.cuff(p); d = smin(d, c, 0.010)
        fing = np.full(len(p), 1e9)
        for t in self.tubes: fing = smin(fing, t.near(p)[0], 0.0016)       # fingers press together but stay apart
        d = smin(d, fing, 0.0065)
        th = self.thumb.near(p)[0]
        return smin(d, th, np.where(self.hand(p)[:, 1] < 0.075, 0.009, 0.0025))

    def normal(self, p, e=0.0007):
        g = np.stack([self.field(p + np.eye(3)[k] * e) - self.field(p - np.eye(3)[k] * e) for k in range(3)], 1)
        return g / np.maximum(1e-9, np.linalg.norm(g, axis=1, keepdims=True))

    def detail(self, p, n):
        """Returns (height along the normal, how deep in a fold 0..1, seam 0..1, parts)."""
        q = self.hand(p); h = np.zeros(len(p)); fold = np.zeros(len(p)); seam = np.zeros(len(p))
        warp = fbm(p * 90) - 0.5
        ds = [t.coords(p) for t in self.tubes] + [self.thumb.coords(p)]
        D = np.stack([d[0] for d in ds], 1); who = D.argmin(1); near = D.min(1)
        onf = 1 - smooth(0.0005, 0.005, near); start = np.zeros(len(p)); wrinkle_all = np.zeros(len(p))
        for k, t in enumerate(self.tubes + [self.thumb]):
            d, s, a, r = ds[k]; w = onf * (who == k); base = 0.030 if k < 4 else 0.026
            w = w * smooth(base - 0.012, base + 0.004, s)
            inner = smooth(0.35, -0.55, np.sin(a)); outer = 1 - inner
            for sj, bend in t.joints:
                b = np.clip(abs(bend) / 70.0, 0, 1.15); x = s - sj + 0.0035 * warp
                # leather bunches inside the bend: three or four sharp folds, dying out round the sides
                wave = np.abs(np.sin(math.pi * x / 0.0052 + 1.2 * warp)) ** 0.6 - 0.62
                g = bump(x, 0.0095) * b
                h += w * g * (0.0017 * inner + 0.00035 * outer) * wave
                fold += w * g * np.clip(-wave * 1.7, 0, 1) * (0.25 + 0.75 * inner)
            # slack leather: soft lengthwise ripples and dents
            ps = np.c_[s / 0.017, a * r / 0.007, np.full(len(s), k * 7.3)]
            m = fbm(ps, 2) - 0.5; h += w * 0.0016 * m; fold += w * np.clip(-m * 1.2, 0, 0.4)
            ps = np.c_[s / 0.0045 + 0.8 * warp, a * r / 0.012, np.full(len(s), k * 3.1)]
            m = np.abs(vnoise(ps) - 0.5) * 2; h -= w * 0.00030 * (1 - smooth(0, 0.25, m))
            fold += w * 0.12 * (1 - smooth(0, 0.22, m))
            # rolled seams where the back of the finger meets its sides
            for a0 in ((0.42, math.pi - 0.42) if k < 4 else (0.1, math.pi - 0.35)):
                x = (np.angle(np.exp(1j * (a - a0)))) * r
                h += w * (0.00085 * bump(x, 0.0008) - 0.0007 * bump(np.abs(x) - 0.0019, 0.0008)); seam += w * bump(np.abs(x) - 0.0016, 0.0008)
        palmw = (1 - onf * smooth(0.02, 0.034, np.choose(who, [d[1] for d in ds])))
        a, cx, cz = self.cuffco(p); cw = smooth(-0.012, 0.012, a); back = smooth(-0.15, 0.45, cz / 0.025 * 1.0)
        # puckers fanning out from the elastic
        fan = cx / (1 + 9.0 * np.abs(a)) if False else cx * (1 - 0.35 * smooth(0.0, 0.05, np.abs(a)))
        ph = fan / 0.0078 + 0.9 * (vnoise(np.c_[cx / 0.012, np.full(len(p), 3.3), cz / 0.03]) - 0.5)
        wv = np.abs(np.sin(math.pi * ph)) ** 0.75 - 0.6
        reach = (0.55 + 0.9 * vnoise(np.c_[np.floor(ph) * 1.7 + 0.5, np.full(len(p), 9.1), np.zeros(len(p))]))
        g = np.exp(-np.abs(a) / (0.017 * reach)) * (0.25 + 0.75 * back) * np.maximum(palmw, cw)
        h += 0.0030 * g * wv; fold += g * np.clip(-wv * 1.9, 0, 1)
        h -= 0.0016 * bump(a, 0.0030) * (0.3 + 0.7 * back)
        # big soft folds over the back of the hand and the cuff
        m = fbm(np.c_[(q[:, 0] + 0.10 * q[:, 1] * np.sign(q[:, 0])) / 0.013, q[:, 1] / 0.055, q[:, 2] / 0.04], 2) - 0.5
        h += palmw * 0.0042 * m; fold += palmw * np.clip(-m * 2.4, 0, 0.7)
        # valleys running back from between the knuckles, as in the photographs
        for (x0, _, _), (x1, _, _) in zip([k for k, _ in self.knuckles], [k for k, _ in self.knuckles][1:]):
            v = bump(q[:, 0] - (x0 + x1) / 2 * (0.72 + 3.0 * np.clip(q[:, 1], 0, 0.1)), 0.0042) * smooth(0.030, 0.085, q[:, 1]) * smooth(0, 0.6, n @ self.H[:3, 2]) * palmw
            h -= 0.0016 * v; fold += 0.55 * v
        m = np.abs(vnoise(np.c_[q[:, 0] / 0.009 + warp, q[:, 1] / 0.0065, q[:, 2] / 0.012]) - 0.5) * 2
        h -= palmw * 0.00022 * (1 - smooth(0, 0.22, m)); fold += palmw * 0.07 * (1 - smooth(0, 0.2, m))
        # the double seam from the index finger down to the hem, and the one round the thumb
        line = -0.0255 - 0.004 * smooth(0.02, 0.09, q[:, 1]); lx = np.where(a > 0, cx + 0.0255 + 0.1 * np.clip(a, 0, 1), q[:, 0] - line)
        bw = palmw * smooth(0.0, 0.3, np.where(a > 0, cz / 0.024, n @ self.H[:3, 2]))
        h += bw * (0.0012 * smooth(-0.0012, 0.0004, lx) * smooth(0.012, 0.004, lx) - 0.0009 * bump(lx + 0.0014, 0.0009)); seam += bw * bump(lx + 0.0012, 0.0011)
        d, s, ang, r = ds[4]; x = s - 0.021 - 0.004 * np.cos(ang); tw = smooth(0.010, 0.003, d)
        h += tw * (0.0009 * bump(x, 0.0010) - 0.0008 * bump(x - 0.0022, 0.0009)); seam += tw * bump(x - 0.002, 0.0010)
        return h, np.clip(fold, 0, 1), np.clip(seam, 0, 1), (a, cx, cz, q, who, onf, ds)

    def skin(self, p):
        """Full surface point: the field's zero, pushed out by the folds."""
        for _ in range(3):
            n = self.normal(p); p = p - n * np.clip(self.field(p), -0.002, 0.002)[:, None]
        n = self.normal(p); h, fold, seam, parts = self.detail(p, n)
        a = parts[0]; inside = (a > 0.026) & (self.cuff(p)[1] < -0.002); h = np.where(inside, 0, h)
        return p + n * h[:, None], n, h, fold, seam, inside, parts

    def light(self, p, n, extra):
        """How open the skin is to the sky, 0..1: the glove itself, and the tool it holds."""
        occ = 0
        for d, w in ((0.003, 1.0), (0.007, 0.8), (0.015, 0.6), (0.028, 0.45)):
            f = self.field(p + n * d)
            for (x0, x1, r) in extra:
                ab = x1 - x0; q = p + n * d - x0; t = np.clip(q @ ab / (ab @ ab), 0, 1); f = np.minimum(f, np.linalg.norm(q - t[:, None] * ab, axis=1) - r)
            occ = occ + w * np.clip((d - f) / d, 0, 1)
        return np.clip(1 - occ / 2.0, 0.18, 1)

    def colour(self, p, n, h, fold, seam, inside, parts, ao):
        a, cx, cz, q, who, onf, ds = parts
        big = fbm(p * 26 + 5, 2); mid = fbm(p * 150 + 2)
        stain = np.clip(1.15 * fold + 1.5 * (big - 0.5) + 0.35 * (mid - 0.5) + 0.30 + 0.35 * (1 - ao) - 180 * np.clip(h, 0, 0.002), 0, 1)
        stain = stain * (1 - 0.55 * smooth(0.012, 0.04, a))               # the cuff stays cleaner
        c = PALE * (1 - stain[:, None]) + BROWN * stain[:, None]
        s = np.choose(who, [d[1] for d in ds]); end = np.array([t.S[-1] for t in self.tubes + [self.thumb]])[who]
        palmar = smooth(0.2, -0.6, n @ self.H[:3, 2])
        grime = np.clip(onf * smooth(end - 0.028, end + 0.004, s) * (0.35 + 0.9 * mid) + 0.35 * palmar * mid, 0, 0.8)
        c = c * (1 - grime[:, None]) + GREY * grime[:, None]
        c = c * (1 - 0.45 * seam[:, None]) * (0.90 + 0.2 * mid[:, None])
        c = np.where(inside[:, None], GREY * 0.55, c)
        c = c * (0.30 + 0.70 * ao[:, None])
        return np.c_[c, 0.35 + 0.65 * np.clip(1 - stain, 0, 1) * np.where(inside, 0, 1)]

    def shut(self, p):
        """The same points with the blades closed: each finger carries its own leather."""
        if self.tubes[0].move is None: return p.copy()
        num = p * 0; den = np.zeros(len(p)); q = self.hand(p)
        rest = np.minimum(self.palm(q), self.cuff(p)[0])
        w = np.exp(-np.clip(rest, 0, 0.05) / 0.0022); num += p * w[:, None]; den += w
        for t in self.tubes + [self.thumb]:
            d, m = t.carried(p); w = np.exp(-np.clip(d, 0, 0.05) / 0.0022); num += m * w[:, None]; den += w
        return num / den[:, None]


def mesh_field(g, h=0.0015):
    import openvdb
    pts = np.concatenate([t.C for t in g.tubes] + [g.thumb.C, [g.W, g.W + g.f * 0.1], [g.H[:3, :3] @ np.array(k) + g.H[:3, 3] for k, r in g.knuckles]])
    lo = pts.min(0) - 0.05; hi = pts.max(0) + 0.05; n = np.ceil((hi - lo) / h).astype(int)
    c = [lo[k] + h * np.arange(n[k]) for k in range(3)]; vol = np.zeros(n, np.float32)
    # a coarse pass finds the blocks near the skin, so only those are worked out in full
    B = 8
    for i in range(0, n[0], B):
        X, Y, Z = np.meshgrid(c[0][i:i + B], c[1], c[2], indexing='ij'); P = np.stack([X, Y, Z], -1).reshape(-1, 3)
        co = P.reshape(X.shape + (3,))[X.shape[0] // 2, ::4, ::4].reshape(-1, 3); f = g.field(co).reshape(len(c[1][::4]), len(c[2][::4]))
        near = np.repeat(np.repeat(f, 4, 0), 4, 1)[:n[1], :n[2]]; sel = np.broadcast_to(np.abs(near) < 0.013, X.shape).reshape(-1)
        out = np.broadcast_to(np.where(near > 0, 0.02, -0.02), X.shape).reshape(-1).copy()
        if sel.any(): out[sel] = g.field(P[sel])
        vol[i:i + B] = out.reshape(X.shape)
    grid = openvdb.FloatGrid(0.02); grid.copyFromArray(vol); grid.transform = openvdb.createLinearTransform(voxelSize=h)
    v, q = grid.convertToQuads(isovalue=0.0)
    return np.asarray(v, float) + lo, np.asarray(q)


def stitches(g):
    """Rows of real thread: down both sides of the index seam, round the wrist and along the hem."""
    rows = []
    H = g.H; R = H[:3, :3]
    def project(p):
        for _ in range(6): p = p - g.normal(p) * np.clip(g.field(p), -0.004, 0.004)[:, None]
        return g.skin(p)[:2]
    y = np.arange(0.018, 0.098, 0.0004)
    for off in (0.0022, 0.0062): rows.append(np.c_[-0.0255 - 0.004 * smooth(0.02, 0.09, y) + off, y, np.full(len(y), 0.030)] @ R.T + H[:3, 3])
    al = np.arange(math.radians(8), math.radians(172), 0.010)
    rows.append(g.W + np.outer(np.cos(al) * 0.036, g.e1) + np.outer(np.sin(al) * 0.027, g.e2))
    al = np.arange(0, 2 * math.pi, 0.008); L = g.cufflen(np.cos(al) * 0.047, np.sin(al) * 0.037) - 0.0058
    rows.append(g.W + np.outer(L, g.f) + np.outer(np.cos(al) * 0.0475, g.e1) + np.outer(np.sin(al) * 0.0375, g.e2))
    out = []
    for r in rows:
        p, n = project(r); s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        for s0 in np.arange(0.001, s[-1] - 0.004, 0.0038):
            i, j = np.searchsorted(s, (s0, s0 + 0.0026)); j = min(j, len(p) - 1)
            if j <= i or np.linalg.norm(p[j] - p[i]) > 0.006: continue
            out.append((p[i], p[j], n[(i + j) // 2]))
    return out


def build(g, tool_caps, tris=15000):
    """Returns positions, shut positions, normals, colours (0..1) and triangles."""
    import bpy
    v, q = mesh_field(g)
    P = g.skin(v)[0]
    me = bpy.data.meshes.new("g"); me.from_pydata(P.tolist(), [], q.tolist()); me.update(); ob = bpy.data.objects.new("g", me); bpy.context.collection.objects.link(ob)
    m = ob.modifiers.new("s", 'SMOOTH'); m.factor = 0.35; m.iterations = 1
    m = ob.modifiers.new("t", 'TRIANGULATE')
    m = ob.modifiers.new("d", 'DECIMATE'); m.ratio = min(1.0, tris / (2.0 * len(q)))
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    V = np.array([x.co[:] for x in ev.vertices]); N = np.array([x.normal[:] for x in ev.vertices]); F = np.array([t.vertices[:] for t in ev.polygons])
    vol = np.einsum('ij,ij->', V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]]))
    if vol < 0: F = F[:, ::-1]; N = -N
    base = V.copy()
    for _ in range(4): base = base - g.normal(base) * np.clip(g.field(base), -0.003, 0.003)[:, None]
    n0 = g.normal(base); h, fold, seam, parts = g.detail(base, n0); inside = (parts[0] > 0.026) & (g.cuff(base)[1] < -0.002)
    ao = g.light(V, N, tool_caps); C = g.colour(base, n0, h, fold, seam, inside, parts, ao)
    S = g.shut(V)
    pos, shut, nrm, col, tri = [V], [S], [N], [C], [F]; at = len(V)
    # thread
    st = stitches(g); a = []; sn = []; tr = []
    for p0, p1, n in st:
        d = p1 - p0; d /= np.linalg.norm(d); s = np.cross(d, n); s /= max(1e-9, np.linalg.norm(s)); w = 0.00042; m = (p0 + p1) / 2; i = at + len(a)
        a += [p0 - n * 0.0002, m + s * w + n * 0.0002, m + n * 0.00075, m - s * w + n * 0.0002, p1 - n * 0.0002]; sn += [n, s * 0.8 + n * 0.6, n, -s * 0.8 + n * 0.6, n]
        tr += [(i, i + 1, i + 2), (i, i + 2, i + 3), (i + 4, i + 2, i + 1), (i + 4, i + 3, i + 2)]
    a = np.array(a); tr = np.array(tr)
    fn = np.cross(a[tr[:, 1] - at] - a[tr[:, 0] - at], a[tr[:, 2] - at] - a[tr[:, 0] - at]); wrong = np.sum(fn * np.array(sn)[tr[:, 2] - at], 1) < 0; tr[wrong] = tr[wrong][:, ::-1]
    pos.append(a); shut.append(g.shut(a)); nrm.append(np.array(sn)); col.append(np.tile(np.r_[THREAD, 0.2], (len(a), 1)) * np.r_[1, 1, 1, 1]); tri.append(tr); at += len(a)
    # the shirt sleeve, coming out of the cuff
    NS = 28; rings = []
    for s in np.concatenate([np.linspace(0.028, 0.16, 26), np.linspace(0.17, 0.10 + g.sleeve, 14)]):
        al = 2 * math.pi * np.arange(NS) / NS; k = smooth(0.03, 0.3, s)
        c = np.stack([np.cos(al), np.sin(al)], 1); pq = np.c_[c * 2.2, np.full(NS, s / 0.024)]
        w = 1 + 0.10 * (fbm(pq + 3) - 0.5) + 0.05 * np.sin(s / 0.0058 + 2.4 * vnoise(np.c_[c * 1.3, np.full(NS, s / 0.05)]))
        rings.append(g.W + g.f * s + np.outer(c[:, 0] * w * (0.0300 + 0.013 * k), g.e1) + np.outer(c[:, 1] * w * (0.0235 + 0.017 * k), g.e2))
    A = np.concatenate(rings); T = []
    for i in range(len(rings) - 1):
        for k in range(NS): j = (k + 1) % NS; T += [(i * NS + k, i * NS + j, i * NS + NS + j), (i * NS + k, i * NS + NS + j, i * NS + NS + k)]
    T = np.array(T); fn = np.cross(A[T[:, 1]] - A[T[:, 0]], A[T[:, 2]] - A[T[:, 0]]); ctr = g.W + np.outer((A[T[:, 0]] - g.W) @ g.f, g.f)
    if np.sum(fn * (A[T[:, 0]] - ctr)) < 0: T = T[:, ::-1]; fn = -fn
    nn = np.zeros_like(A); [np.add.at(nn, T[:, k], fn) for k in range(3)]; nn /= np.linalg.norm(nn, axis=1, keepdims=True)
    s = (A - g.W) @ g.f; k = 0.35 + 0.65 * smooth(0.055, 0.10, s); k = k * (0.86 + 0.28 * fbm(A * 160))
    pos.append(A); shut.append(A); nrm.append(nn); col.append(np.c_[CLOTH * k[:, None], np.zeros(len(A))]); tri.append(T + at)
    bpy.data.objects.remove(ob)
    return np.concatenate(pos), np.concatenate(shut), np.concatenate(nrm), np.clip(np.concatenate(col), 0, 1), np.concatenate(tri)

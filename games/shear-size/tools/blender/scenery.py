"""What stands on the land round the sheep: dry-stone wall, hawthorn hedge, brook fence, field gate,
the lane's bridge, limestone, gorse, brambles, waterside plants and hedgerow trees.

Run headless:  blender --background --python scenery.py -- <models-dir>   -> Scenery.bytes
One file holds every model, one after the other, each as meshbytes.py lays a mesh out with its name
(16 bytes) in front. World/Scenery.cs reads it, bends the edge modules along the farm's boundary and
merges the lot. A name may end in "+" (cut-out leaves, drawn from Leaves.png by Leaves.shader) and in
"~" (the cheap version for far off).

Edge modules are 4 m long: x runs along the boundary, y points into the farm, z is up from the ground.
Solid parts (Scenery.shader): RGB albedo with its own soft shade, A below 0.5 stone, twice A its moss;
above 0.5 timber and iron. Leaves: R, G the place on the sheet, B its tint, A how much light gets there.
"""
import math, os, random, struct, sys
from mathutils import Vector, Matrix, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from campkit import Kit, tint, mix, clamp
from leaves import TILES, CELLS

LIME = [(0.60, 0.59, 0.55), (0.53, 0.53, 0.50), (0.66, 0.65, 0.60), (0.57, 0.545, 0.49), (0.48, 0.48, 0.46), (0.62, 0.59, 0.52)]
WOOD, POST = (0.375, 0.35, 0.305, 0.9), (0.32, 0.295, 0.255, 0.9)
IRON = (0.20, 0.17, 0.15, 0.7)
MODULE = 4.0
parts = {}


def part(name, seed=1):
    k = Kit(seed); parts[name] = k
    return k


def upright(k, start):
    """Marks everything added since as timber whose grain stands."""
    k.C[start:] = [(c[0], c[1], c[2], 0.7) for c in k.C[start:]]


def n3(x, y, z): return noise.noise(Vector((x, y, z)))


def lime(rnd, k=1.0):
    c = rnd.choice(LIME); v = rnd.uniform(0.86, 1.12) * k
    return (c[0] * v, c[1] * v, c[2] * v)


# ---- stone ---------------------------------------------------------------------------------

def stone(k, fn, ring, depth, tone, moss=0.0, sink=0.055, gap=0.017, dark=0.22, uneven=0.016):
    """One face stone. `ring` is its cell on the wall's face, (u, v) corners; fn(u, v, d) is the point d
    metres proud of the face. The rim lies deep and dark in the joint, the face stands forward, and
    normals that lean outwards round it off."""
    rnd = k.rng; n = len(ring)
    cu, cv = sum(p[0] for p in ring) / n, sum(p[1] for p in ring) / n
    centre = fn(cu, cv, depth); e = 0.01
    face = (fn(cu + e, cv, depth) - fn(cu, cv, depth)).cross(fn(cu, cv + e, depth) - fn(cu, cv, depth))
    if face.dot(fn(cu, cv, depth + e) - centre) < 0: face = -face
    face.normalize()
    P, N, C = [], [], []
    for u, v in ring:
        p = fn(u, v, -sink); out = (p - centre); out -= face * out.dot(face); out.normalize()
        P.append(p); N.append(face * 0.35 + out); C.append((tone[0] * dark, tone[1] * dark, tone[2] * dark * 0.95, moss * 0.5))
    for u, v in ring:
        du, dv = cu - u, cv - v; ln = math.hypot(du, dv) or 1.0; g = min(gap * rnd.uniform(0.6, 1.9), ln * 0.3)
        q = fn(u + du / ln * g * 1.3, v + dv / ln * g, depth + rnd.uniform(-uneven, uneven)); out = q - centre; out -= face * out.dot(face); out.normalize()
        up = 1.0 + 0.10 * out.z; s = up * rnd.uniform(0.94, 1.06)
        P.append(q); N.append(face + out * 0.55); C.append((tone[0] * s, tone[1] * s, tone[2] * s, clamp(moss * (0.7 + 0.6 * max(0.0, out.z))) * 0.5))
    T = []
    for i in range(n):
        j = (i + 1) % n; T += [(i, j, n + j), (i, n + j, n + i)]
    T += [(n, n + i, n + i + 1) for i in range(1, n - 1)]
    a, b, c = T[0]; w = (P[b] - P[a]).cross(P[c] - P[a])
    if w.dot(N[a] + N[c]) < 0: T = [(a, c, b) for a, b, c in T]
    k.raw(P, T, N, C)


def courses(k, fn, lines, u0, u1, length, shift=None, depth=(0.0, 0.03), moss=0.0, skip=None, tone=None, hexes=0.32):
    """Lays stones in courses between the lines (functions of u). shift[i] staggers the ends, so that
    a stretch and its neighbour interlock like the rest of the wall."""
    rnd = k.rng
    for i in range(len(lines) - 1):
        lo, hi = lines[i], lines[i + 1]; s = shift[i] if shift else 0.0
        a, b = (u0(i) if callable(u0) else u0) + s, (u1(i) if callable(u1) else u1) + s
        if b - a < 0.08: continue
        high = hi((a + b) / 2) - lo((a + b) / 2); us = [a]
        while us[-1] < b - 1e-6:
            step = length * rnd.uniform(0.55, 1.6) * (0.75 + high * 2.0)
            us.append(b if us[-1] + step * 1.5 > b else us[-1] + step)
        leans = [0.0] + [rnd.uniform(-0.28, 0.28) * high for _ in us[2:]] + [0.0]
        for j in range(len(us) - 1):
            ua, ub = us[j], us[j + 1]
            if skip and skip((ua + ub) / 2, (lo(ua) + hi(ub)) / 2): continue
            la, lb = leans[j], leans[j + 1]; mid = (ua + ub) / 2 + rnd.uniform(-0.04, 0.04)
            ring = [(ua - la, lo(ua - la)), (ub - lb, lo(ub - lb)), (ub + lb, hi(ub + lb)), (ua + la, hi(ua + la))]
            if ub - ua > hexes:
                ring = [ring[0], (mid, lo(mid)), ring[1], ring[2], (mid, hi(mid) + rnd.uniform(-0.01, 0.008)), ring[3]]
            zc = (lo(mid) + hi(mid)) / 2
            stone(k, fn, ring, rnd.uniform(*depth), tone(rnd, mid, zc) if tone else lime(rnd), moss(mid, zc) if callable(moss) else moss)


# Where the course lines meet the end of every stretch, and how far each course's last joint is shifted.
BEDS = [-0.36, 0.04, 0.22, 0.37, 0.50, 0.62, 0.74, 0.84, 0.94, 1.03]
SHIFT = [0.0, 0.10, -0.08, 0.14, -0.12, 0.07, -0.10, 0.12, -0.05]
def half(z): return 0.35 - 0.125 * clamp(z / 1.03)


def wall(v):
    k = part(f"wall{v}", 100 + v); far = part(f"wall{v}~", 200 + v); rnd = k.rng
    def line(i, seed):
        if i in (0, len(BEDS) - 1): return lambda u: BEDS[i]
        return lambda u: BEDS[i] + math.sin(math.pi * clamp(u / MODULE)) ** 0.5 * (0.10 * n3(u * 1.1, i * 3.7, seed + v * 9.1) + 0.05 * n3(u * 4.3, i * 5.1, seed + v))
    def tone(r, u, z):
        c = lime(r); foot = clamp(1.0 - z / 0.35); warm = 0.5 + n3(u * 0.8, z, v * 5.0)
        c = (c[0] * (1 - 0.10 * warm), c[1] * (1 - 0.13 * warm), c[2] * (1 - 0.20 * warm))
        return (c[0] * (1 - 0.35 * foot), c[1] * (1 - 0.30 * foot), c[2] * (1 - 0.40 * foot))
    moss = lambda u, z: clamp(0.18 + 0.9 * n3(u * 0.9 + 7, z * 1.2, v * 3.0) + 0.45 * clamp(1 - z / 0.4))
    for side in (1, -1):
        lines = [line(i, side * 2.0) for i in range(len(BEDS))]; sh = SHIFT
        if side < 0: lines = [lines[i] for i in (0, 1, 4, 7, 9)]; sh = SHIFT[:4]      # the far face is never seen close to
        fn = lambda u, z, d, side=side: Vector((u, side * (half(z) + d), z))
        courses(k, fn, lines, 0.0, MODULE, 0.27 if side > 0 else 0.40, sh, (-0.022, 0.042), moss, tone=tone, hexes=0.30 if side > 0 else 9)
        # Dark heart, so no daylight comes through a joint.
        P = [Vector((MODULE * i / 4, side * (half(z) - 0.06), z)) for i in range(5) for z in (-0.36, 1.08)]
        T = [t for i in range(4) for t in ((2 * i, 2 * i + 2, 2 * i + 3), (2 * i, 2 * i + 3, 2 * i + 1))]
        if side > 0: T = [(a, c, b) for a, b, c in T]
        k.raw(P, T, [Vector((0, side, 0))] * 10, [(0.075, 0.07, 0.06, 0.1)] * 10)
        if side > 0:    # throughstones: long flat slabs that tie the two faces together
            for u in (0.75 + 0.3 * rnd.random(), 2.05 + 0.4 * rnd.random(), 3.3 + 0.3 * rnd.random()):
                w = rnd.uniform(0.15, 0.24); slab(k, u, 0.575, w, 0.085, half(0.57) + rnd.uniform(0.07, 0.12), lime(rnd, 1.05), 0.35)
    # Cope stones on edge along the top, each leaning a little on the next.
    u = 0.0; stones = []
    while u < MODULE - 0.02:
        w = rnd.uniform(0.08, 0.21)
        if u + w > MODULE - 0.10: w = MODULE - u
        stones.append((u, w, rnd.uniform(0.15, 0.30))); u += w
    for u, w, h in stones: cope(k, u, w, h, lime(rnd, 1.02), clamp(0.35 + 0.8 * n3(u * 1.3, 4.0, v * 7.0)))
    # Far off: the same tones in coarse blocks.
    for side in (1, -1):
        for i, (za, zb) in enumerate(((-0.4, 0.33), (0.33, 0.72), (0.72, 1.04))):
            for j in range(6):
                ua, ub = MODULE * j / 6, MODULE * (j + 1) / 6; c = tone(far.rng, ua, 0.6 if i else 0.2); s = 0.76 * far.rng.uniform(0.93, 1.06); m = sum(c) / 3 * 0.45 + 0.55 * 0.545; c = tuple(m * q for q in (1.03, 1.01, 0.94)); c = (c[0] * s, c[1] * s, c[2] * s, 0.12)
                P = [Vector((x, side * half(z), z)) for x, z in ((ua, za), (ub, za), (ub, zb), (ua, zb))]
                far.raw(P, [(0, 2, 1), (0, 3, 2)] if side > 0 else [(0, 1, 2), (0, 2, 3)], [Vector((0, side, 0.12))] * 4, [c] * 4)
    for j in range(9):
        ua, ub = MODULE * j / 9, MODULE * (j + 1) / 9; h = 1.04 + far.rng.uniform(0.16, 0.25); s = far.rng.uniform(0.8, 1.02); c = lime(far.rng, s); c = (*c, 0.2)
        P = [Vector(p) for p in ((ua, 0.23, 1.02), (ub, 0.23, 1.02), (ub, 0.13, h), (ua, 0.13, h), (ua, -0.23, 1.02), (ub, -0.23, 1.02), (ub, -0.13, h), (ua, -0.13, h))]
        far.raw(P, [(0, 2, 1), (0, 3, 2), (4, 5, 6), (4, 6, 7), (3, 6, 2), (3, 7, 6)], [Vector((0, 1, .3))] * 2 + [Vector((0, .5, 1))] * 2 + [Vector((0, -1, .3))] * 2 + [Vector((0, -.5, 1))] * 2, [tint(c, 0.7, c[3])] * 2 + [c] * 2 + [tint(c, 0.7, c[3])] * 2 + [c] * 2)


def cope(k, u, w, h, tone, moss):
    """An upright slab across the wall top: a rounded, rough outline pushed along the wall."""
    rnd = k.rng; lean = rnd.uniform(0.02, 0.13); hw = rnd.uniform(0.18, 0.28); z0 = 1.0
    out = [(-hw, z0), (-hw * rnd.uniform(0.95, 1.1), z0 + h * rnd.uniform(0.5, 0.75)), (-hw * rnd.uniform(0.3, 0.6), z0 + h * rnd.uniform(0.92, 1.05)),
           (hw * rnd.uniform(0.3, 0.6), z0 + h * rnd.uniform(0.92, 1.05)), (hw * rnd.uniform(0.95, 1.1), z0 + h * rnd.uniform(0.5, 0.75)), (hw, z0)]
    P, N, C = [], [], []; n = len(out); g = 0.012
    for s in (0, 1):
        for y, z in out:
            x = u + (g if s == 0 else w - g) + lean * (z - z0) / 0.25 + (rnd.uniform(-0.02, 0.02) if z > z0 else 0); z += rnd.uniform(-0.015, 0.02) if z > z0 else 0
            P.append(Vector((x, y, z))); N.append(Vector((-0.8 if s == 0 else 0.8, y / hw * 0.8, (z - z0 - h * 0.35) / h * 1.5)))
            up = clamp((z - z0) / h); q = 0.36 + 0.66 * up; C.append((tone[0] * q, tone[1] * q, tone[2] * q, moss * (0.3 + 0.7 * up) * 0.5))
    T = [t for i in range(n - 1) for t in ((i, i + 1, n + i + 1), (i, n + i + 1, n + i))]
    T += [(0, i + 1, i) for i in range(1, n - 1)] + [(n, n + i, n + i + 1) for i in range(1, n - 1)]
    a, b, c = T[0]
    if (P[b] - P[a]).cross(P[c] - P[a]).dot(N[a]+N[b]) < 0: T = [(a, c, b) for a, b, c in T]
    k.raw(P, T, N, C)


def slab(k, u, z, w, h, reach, tone, moss):
    P = [Vector((u + sx * w / 2 * (0.9 if sy else 1), 0.2 if sy == 0 else reach, z + sz * h / 2)) for sy in (0, 1) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    N = [Vector((sx * 0.7, 0.6 if sy else 0, sz * 0.8)) for sy in (0, 1) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    q = [0.25] * 4 + [0.7, 0.7, 1.05, 1.05]
    T = []
    for i in range(4):
        j = (i + 1) % 4; T += [(i, 4 + j, j), (i, 4 + i, 4 + j)]
    T += [(4, 6, 5), (4, 7, 6)]
    k.raw(P, T, N, [(tone[0] * s, tone[1] * s, tone[2] * s, moss * 0.5) for s in q])


def clip(poly, px, py, nx, ny):
    """Keeps the part of a polygon where (p - (px, py)) . n <= 0."""
    out = []
    for i, a in enumerate(poly):
        b = poly[(i + 1) % len(poly)]
        da, db = (a[0] - px) * nx + (a[1] - py) * ny, (b[0] - px) * nx + (b[1] - py) * ny
        if da <= 0: out.append(a)
        if (da < 0 < db) or (db < 0 < da): t = da / (da - db); out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def around(poly, n):
    """n points evenly round a polygon, so every block has the same rings."""
    ln = [math.dist(poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly))]; total = sum(ln); out = []
    i, start = 0, 0.0
    for q in range(n):
        s = total * q / n
        while s > start + ln[i] + 1e-9 and i < len(poly) - 1: start += ln[i]; i += 1
        t = (s - start) / max(ln[i], 1e-9); a, b = poly[i], poly[(i + 1) % len(poly)]; out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    return out


def block(k, poly, z0, z1, tone, n=10, levels=None, bevel=0.10, rough=0.09, moss=0.4, dark=0.45, dome=0.05, warp=None, flat=False):
    """A weathered block of limestone: a plan polygon carried up through rings, notched along its
    bedding, its top edge worn round. Shaded darker towards its foot, where its neighbours crowd it."""
    pts = around(poly, n); cx, cy = sum(p[0] for p in pts) / n, sum(p[1] for p in pts) / n
    size = sum(math.dist(p, (cx, cy)) for p in pts) / n; h = z1 - z0; b = min(bevel, size * 0.4, h * 0.45); seed = k.rng.uniform(0, 90)
    levels = levels or [(0.0, 0.02), (0.30, -0.02), (0.38, 0.03), (0.68, -0.01), (0.92, 0.10), (1.0, 1.0)]
    P, C, F = [], [], []
    for t, inset in levels:
        z = z0 + h * t - (b * 0.9 if 0.85 < t < 1.0 else 0.0)
        for x, y in pts:
            d = math.dist((x, y), (cx, cy)) or 1.0; ux, uy = (x - cx) / d, (y - cy) / d
            r = d - b * inset + rough * (n3(x * 1.6 + seed, y * 1.6, z * 2.2) + 0.5 * n3(x * 4.5, y * 4.5 + seed, z * 7.0)) * min(1.0, size * 2)
            p = Vector((cx + ux * r, cy + uy * r, z + rough * 0.6 * n3(x * 2, y * 2, seed + z)))
            P.append(p); m = clamp(moss * (0.2 + 1.1 * t) + 0.5 * n3(p.x * 1.3, p.y * 1.3, p.z + seed) * (0.4 + t))
            s = dark + (1.0 - dark) * clamp(t * 1.35) + 0.10 * n3(p.x * 2.5, p.y * 2.5, p.z * 5); C.append((tone[0] * s, tone[1] * s, tone[2] * s, m * 0.5))
    P.append(Vector((cx, cy, z1 + dome * size))); C.append((tone[0] * 1.03, tone[1] * 1.03, tone[2] * 1.0, clamp(moss + 0.4 * n3(cx, cy, seed)) * 0.5))
    m = len(levels)
    for l in range(m - 1):
        for i in range(n): j = (i + 1) % n; F.append((l * n + i, l * n + j, (l + 1) * n + j, (l + 1) * n + i))
    F += [((m - 1) * n + i, (m - 1) * n + (i + 1) % n, m * n) for i in range(n)]
    if warp: P = [warp(p) for p in P]
    k.add(P, F, C, not flat)


CHEAP = [(0.0, 0.0), (0.80, 0.05), (1.0, 0.9)]


def rock(name, beds, seed, tone=1.0, dip=(0.05, 0.03), gap=0.05, moss=0.45, rough=0.09, lost=0.0):
    """Limestone as it lies: beds one on the other, each parted by joints into blocks. A bed is
    (x, y, half length, half width, bottom, top, blocks, shape power)."""
    rnd = random.Random(seed); near, far = part(name, seed), part(name + "~", seed)
    warp = lambda p: Vector((p.x, p.y, p.z + p.x * dip[0] + p.y * dip[1]))
    plans = []
    for q, (cx, cy, rx, ry, z0, z1, cells, power) in enumerate(beds):
        out = []
        for i in range(28):
            a = 2 * math.pi * i / 28; c, s = math.cos(a), math.sin(a); r = (abs(c) ** power + abs(s) ** power) ** (-1 / power) * (1 + 0.42 * n3(c * 1.5 + seed, s * 1.5, q * 1.9))
            out.append((cx + rx * r * c, cy + ry * r * s))
        plans.append(out)
    for q, (cx, cy, rx, ry, z0, z1, cells, power) in enumerate(beds):
        seeds = []; tries = 0
        while len(seeds) < cells and tries < 4000:
            tries += 1; p = (cx + rnd.uniform(-1.05, 1.05) * rx, cy + rnd.uniform(-1.05, 1.05) * ry)
            if all(math.dist(p, s) > 1.05 * math.sqrt(rx * ry / cells) * (1.0 if tries < 2000 else 0.7) for s in seeds): seeds.append(p)
        for a in seeds:
            poly = plans[q]
            for b in seeds:
                if b != a and len(poly) > 2:
                    d = math.dist(a, b); poly = clip(poly, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (b[0] - a[0]) / d, (b[1] - a[1]) / d)
            if len(poly) < 3: continue
            mx, my = sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly); size = sum(math.dist(p, (mx, my)) for p in poly) / len(poly)
            if size < 0.16: continue
            if q + 1 < len(beds):     # wholly under the next bed: nobody will ever see it
                nx, ny, nrx, nry = beds[q + 1][:4]
                if all(((p[0] - nx) / nrx) ** 2 + ((p[1] - ny) / nry) ** 2 < 0.55 for p in poly): continue
            rim = math.hypot((mx - cx) / rx, (my - cy) / ry)
            if q and rim > 0.55 and rnd.random() < lost: continue      # fallen: it lies in the grass below
            s = max(0.6, 1 - gap * rnd.uniform(0.6, 1.8) / size); poly = [(mx + (p[0] - mx) * s, my + (p[1] - my) * s) for p in poly]
            t1 = z1 + rnd.uniform(-0.30, 0.10) * (z1 - z0) * (0.3 + rim); c = lime(rnd, tone); m = clamp(moss + rnd.uniform(-0.25, 0.25))
            block(near, poly, z0, t1, c, n=7 if size < 0.35 else 9 if size < 0.8 else 12, moss=m, rough=rough, dark=0.50, warp=warp)
            block(far, poly, z0, t1, tint((*c, 1), 0.94)[:3], n=5 if size < 0.6 else 7, levels=CHEAP, moss=m, rough=rough, dark=0.50, warp=warp, flat=True)


def rocks():
    rock("tor", [(0.2, 0.1, 4.1, 2.9, -0.9, 0.50, 20, 2.3), (-0.2, 0.55, 3.35, 2.25, 0.42, 1.02, 13, 2.4), (-0.75, 0.75, 2.6, 1.75, 0.96, 1.86, 9, 2.4),
                 (-1.15, 0.95, 1.95, 1.25, 1.80, 2.30, 6, 2.4), (-1.35, 0.85, 1.25, 0.95, 2.24, 3.10, 3, 2.6)], 11, lost=0.22, rough=0.13)
    rock("ledge", [(0.0, 0.0, 2.9, 1.7, -0.8, 0.34, 13, 2.3), (0.1, 0.55, 2.2, 1.1, 0.28, 0.92, 8, 2.4), (0.5, 0.75, 1.4, 0.8, 0.86, 1.20, 4, 2.6)], 23, lost=0.2, rough=0.12)
    rock("clints", [(0.0, 0.0, 3.4, 2.1, -0.55, 0.20, 26, 2.2)], 37, gap=0.075, dip=(0.02, -0.03), rough=0.06, lost=0.12)
    lumps = [(0.75, 0.55, 0.8), (0.55, 0.42, 0.52), (0.95, 0.62, 0.95), (0.34, 0.27, 0.30)]
    for i, (rx, ry, h) in enumerate(lumps):
        near, far = part(f"boulder{i}", 40 + i), part(f"boulder{i}~", 40 + i); rnd = random.Random(60 + i); c = lime(rnd, 1.02)
        poly = [(rx * math.cos(a) * rnd.uniform(0.80, 1.2), ry * math.sin(a) * rnd.uniform(0.80, 1.2)) for a in [2 * math.pi * j / 5 + rnd.uniform(-0.35, 0.35) for j in range(5)]]
        lv = [(0.0, 0.1), (0.34, -0.25), (0.42, 0.10), (0.80, 0.25), (0.93, 0.9), (1.0, 2.3)]; tilt = lambda p, i=i, rx=rx: Vector((p.x, p.y, p.z + p.x * (0.28, -0.35, 0.22, 0.4)[i] * clamp(p.z / rx)))
        block(near, poly, -0.35 * h, h, c, n=13, levels=lv, bevel=0.15 * rx / 0.75, rough=0.17 * rx, moss=0.35, dome=0.03, dark=0.5, warp=tilt)
        block(far, poly, -0.35 * h, h, c, n=6, levels=[(0.0, 0.1), (0.75, 0.2), (1.0, 2.0)], bevel=0.15 * rx / 0.75, rough=0.14 * rx, moss=0.35, dome=0.03, dark=0.5, warp=tilt, flat=True)
    near, far = part("stones", 71), part("stones~", 71); rnd = random.Random(72)     # brookside cobbles
    for i in range(9):
        a, d, r = rnd.uniform(0, 6.28), rnd.uniform(0.0, 1.3), rnd.uniform(0.09, 0.27); x, y = math.cos(a) * d * 1.3, math.sin(a) * d
        poly = [(x + r * math.cos(b) * rnd.uniform(0.85, 1.2), y + r * 0.75 * math.sin(b)) for b in [2 * math.pi * j / 6 for j in range(6)]]; c = lime(rnd, rnd.uniform(0.45, 0.80))
        block(near, poly, -0.10, r * rnd.uniform(0.7, 1.0), c, n=7, levels=[(0.0, 0.1), (0.5, 0.0), (0.8, 0.5), (1.0, 1.3)], bevel=r * 0.42, rough=r * 0.45, moss=0.3, dome=0.05)
        if r > 0.15: block(far, poly, -0.10, r * 0.85, c, n=5, levels=[(0.0, 0.1), (1.0, 0.8)], bevel=r * 0.5, rough=r * 0.3, moss=0.3, dome=0.1, flat=True)


# ---- leaves ----------------------------------------------------------------------------------

def card(k, at, u, v, tile, normal, light=(0.6, 0.6), tone=None, upright=False):
    """A cut-out from the sheet: at is its middle (or its foot, when upright), u and v half its
    width and its height. light: at its bottom and top."""
    at, u, v = Vector(at), Vector(u), Vector(v); q = TILES.index(tile); cu, cv = q % CELLS, q // CELLS; e = 0.012; rnd = k.rng
    lo, hi = (0.0, 1.0) if upright else (-0.5, 0.5)
    P = [at - u + v * lo, at + u + v * lo, at + u + v * hi, at - u + v * hi]
    a, b = (e, 1 - e) if rnd.random() < 0.5 else (1 - e, e); t = rnd.random() if tone is None else tone
    uv = [(a, e), (b, e), (b, 1 - e), (a, 1 - e)]; L = [light[0]] * 2 + [light[1]] * 2
    k.raw(P, [(0, 1, 2), (0, 2, 3)], [Vector(normal)] * 4, [((cu + x) / CELLS, (cv + y) / CELLS, t, clamp(l)) for (x, y), l in zip(uv, L)])


def facing(rnd, d, spread):
    f = (d + Vector([rnd.gauss(0, spread) for _ in range(3)])).normalized(); a = f.cross(Vector([rnd.gauss(0, 1) for _ in range(3)])).normalized()
    return a, f.cross(a)


def heart(k, centre, radii, light=0.12, sides=7, rings=4, half_only=True, seed=0.0, size=1.0):
    """The dark leafy inside of a bush or crown: a lumpy ball covered with the sheet's solid leaves."""
    c, r = Vector(centre), Vector(radii); q = TILES.index("fill"); cu, cv = q % CELLS, q // CELLS
    def p(i, j):
        a, b = 2 * math.pi * (i % sides) / sides, math.pi * (j / rings - 0.5); d = Vector((math.cos(a) * math.cos(b), math.sin(a) * math.cos(b), math.sin(b)))
        return d, c + Vector((d.x * r.x, d.y * r.y, d.z * r.z)) * (1 + 0.16 * n3(d.x * 2 + seed, d.y * 2, d.z * 2) if 0 < j < rings else 1)
    for j in range(rings):
        for i in range(sides):
            qd = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)]
            uv = [(0.03, 0.03), (0.97, 0.03), (0.97, 0.97), (0.03, 0.97)]
            k.raw([a[1] for a in qd], [(0, 1, 2), (0, 2, 3)], [a[0] + Vector((0, 0, 0.15)) for a in qd], [((cu + x) / CELLS, (cv + y) / CELLS, 0.35, clamp(light + 0.16 * a[0].z)) for (x, y), a in zip(uv, qd)])


def bush(k, lobes, tiles, count, size, bottom=0.25, spread=0.6, bright=0.0, lift=0.25, out=False):
    """Sprays all over a few lobes (centre, radii), lit by the lobe's roundness."""
    rnd = k.rng; area = sum(r[0] * r[2] for _, r in lobes); mid = sum((Vector(c) for c, _ in lobes), Vector()) / len(lobes)
    for c, r in lobes:
        c, r = Vector(c), Vector(r)
        for _ in range(int(count * r.x * r.z / area)):
            d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0.35, 0.9))).normalized(); deep = rnd.uniform(0.80, 1.08); p = c + Vector((d.x * r.x, d.y * r.y, d.z * r.z)) * deep
            if p.z < bottom: continue
            if any(((p.x - o[0]) / q[0]) ** 2 + ((p.y - o[1]) / q[1]) ** 2 + ((p.z - o[2]) / q[2]) ** 2 < 0.45 for o, q in lobes): continue
            s = size * rnd.uniform(0.75, 1.2); u, v = facing(rnd, d, spread)
            if v.z < 0: v = -v
            n = d * 0.7 + (p - mid).normalized() * 0.3 + Vector((0, 0, lift)); l = 0.42 + 0.30 * d.z + 1.2 * (deep - 0.95) + bright + rnd.uniform(-0.1, 0.1)
            tile = tiles(p) if callable(tiles) else rnd.choice(tiles)
            if out:      # growing outward and up, foot in the bush
                g = (d + Vector((rnd.gauss(0, 0.25), rnd.gauss(0, 0.25), 0.55 + rnd.gauss(0, 0.25)))).normalized(); u = g.cross(Vector([rnd.gauss(0, 1) for _ in range(3)])).normalized()
                card(k, p - g * s * 0.55, u * s * 0.5, g * s, tile, n, (l - 0.30, l + 0.12), upright=True); continue
            card(k, p, u * s / 2, v * s, tile, n, (l - 0.05, l + 0.07))


def tuft(k, x, y, w, h, tile, z=0.0, light=(0.25, 0.8), cards=2, lean=0.12, normal=(0, 0, 1)):
    a = k.rng.uniform(0, math.pi)
    for c in range(cards):
        b = a + math.pi * c / cards + k.rng.uniform(-0.2, 0.2); s = k.rng.uniform(0.85, 1.15)
        card(k, (x, y, z), (math.cos(b) * w / 2, math.sin(b) * w / 2, 0), (k.rng.uniform(-lean, lean) * h, k.rng.uniform(-lean, lean) * h, h * s), tile, Vector(normal) + Vector((0, 0, 0.6)), light, upright=True)


def fronds(k, x, y, n, length, z=0.0, tile="fern"):
    """A shuttlecock of ferns: every frond a card bent over in the middle."""
    rnd = k.rng; q = TILES.index(tile); cu, cv = q % CELLS, q // CELLS; a0 = rnd.uniform(0, 6.28)
    for i in range(n):
        a = a0 + 2 * math.pi * i / n + rnd.uniform(-0.3, 0.3); ln = length * rnd.uniform(0.75, 1.15); d = Vector((math.cos(a), math.sin(a), 0)); s = Vector((-d.y, d.x, 0)) * ln * 0.44
        up = rnd.uniform(0.75, 1.05); at = Vector((x, y, z)); line = [at, at + d * ln * 0.38 + Vector((0, 0, ln * 0.55 * up)), at + d * ln * 0.88 + Vector((0, 0, ln * 0.62 * up))]
        P, N, C = [], [], []; t = rnd.random()
        for j, p in enumerate(line):
            for e, w in ((0.012, -1), (0.988, 1)):
                P.append(p + s * w + Vector((0, 0, -0.05 * ln))); N.append(Vector((0, 0, 1)) + d * 0.5 * j); C.append(((cu + e) / CELLS, (cv + 0.012 + 0.976 * j / 2) / CELLS, t, (0.25, 0.6, 0.8)[j]))
        k.raw(P, [(0, 1, 3), (0, 3, 2), (2, 3, 5), (2, 5, 4)], N, C)


def wallfoot(v):
    """What grows against the wall, on the side you see: long grass the sheep leave, ferns, foxgloves."""
    k = part(f"wall{v}+", 300 + v); rnd = k.rng
    for i in range(9):
        x = (i + rnd.uniform(0.1, 0.9)) * MODULE / 9; h = rnd.uniform(0.28, 0.55)
        card(k, (x, 0.37 + rnd.uniform(0, 0.10), -0.03), (0.30, rnd.uniform(-0.06, 0.06), 0), (0, 0.10, h), "grass", (0, 0.5, 1), (0.25, 0.75), upright=True)
    if v in (0, 2): fronds(k, 1.1 + v * 0.7, 0.45, 7, 0.62)
    if v == 1: tuft(k, 2.6, 0.5, 0.8, 1.05, "foxglove", light=(0.45, 0.85))
    if v == 3: tuft(k, 1.4, 0.5, 1.0, 1.0, "parsley", light=(0.4, 0.85)); fronds(k, 3.2, 0.44, 6, 0.55)


def hedge(v):
    k = part(f"hedge{v}+", 400 + v); far = part(f"hedge{v}+~", 500 + v); rnd = k.rng
    win = lambda x: math.sin(math.pi * clamp(x / MODULE)) ** 0.6 if 0 < x < MODULE else 0.0
    top = lambda x: 1.95 + 0.55 * win(x) * n3(x * 0.8, v * 4.0, 1.0)
    wide = lambda x, s: 0.56 + 0.30 * win(x) * n3(x * 0.9, v * 6.0, s * 3.0)
    def around_(x, a, grow=1.0):
        """The hedge's outline across x: a = 0 at the inner foot, over the top at 1, down to the outer foot at 2."""
        s = 1 if a < 1 else -1; t = a if a < 1 else 2 - a; h = top(x); w = wide(x, s)
        z = 0.30 + (h - 0.30) * math.sin(t * math.pi / 2) ** 0.8; y = s * w * (math.cos(t * math.pi / 2) ** 0.45) * (0.80 + 0.35 * math.sin(math.pi * min(1, t * 1.3)))
        return Vector((x, y * grow, 0.30 + (z - 0.30) * grow)), Vector((0, s * math.cos(t * math.pi / 2), math.sin(t * math.pi / 2) + 0.1))
    q = TILES.index("fill"); cu, cv = q % CELLS, q // CELLS
    for kit, nx, na, grow in ((k, 5, 6, 0.74), (far, 3, 4, 0.92)):
        for i in range(nx):
            for j in range(na):
                pt = [(MODULE * i / nx, 2 * j / na), (MODULE * (i + 1) / nx, 2 * j / na), (MODULE * (i + 1) / nx, 2 * (j + 1) / na), (MODULE * i / nx, 2 * (j + 1) / na)]
                pn = [around_(x, a, grow) for x, a in pt]; uv = [(0.02, 0.02), (0.98, 0.02), (0.98, 0.98), (0.02, 0.98)]; dim = 0.10 if kit is k else 0.34
                kit.raw([p for p, _ in pn], [(0, 2, 1), (0, 3, 2)], [n for _, n in pn], [((cu + x) / CELLS, (cv + y) / CELLS, 0.4, clamp(dim + 0.24 * n.z)) for (x, y), (_, n) in zip(uv, pn)])
        # Under the leaves: the shade between the stems.
    tiles = ["thorn"] * 9 + ["haws"] * (3 if v != 1 else 6) + (["rose"] * 3 if v == 2 else ["rose"] if v == 0 else [])
    def cover(kit, count, size, inner):
        for i in range(count):
            r = kit.rng; x = (i + r.random()) * MODULE / count; a = r.uniform(0.0, 1.25) if r.random() < inner else r.uniform(1.25, 2.0)
            deep = r.uniform(0.9, 1.10); p, n = around_(x, a, deep); u, w = facing(r, n, 0.45); s = size * r.uniform(0.8, 1.2)
            if w.z < 0: w = -w
            l = 0.36 + 0.34 * n.z + 1.3 * (deep - 0.98) + 0.12 * (p.z / 2 - 0.5) + r.uniform(-0.12, 0.12)
            card(kit, p, u * s / 2, w * s, r.choice(tiles), n + Vector((r.uniform(-0.3, 0.3), 0, 0.1)), (l - 0.06, l + 0.08))
    cover(k, 360, 0.44, 0.78); cover(far, 40, 0.9, 0.72)
    for _ in range(9):     # this year's shoots, standing clear of the top
        x = rnd.uniform(0.1, 3.9); tuft(k, x, rnd.uniform(-0.25, 0.3), 0.36, rnd.uniform(0.40, 0.62), "thorn", z=top(x) - 0.12, light=(0.6, 0.95), cards=1, lean=0.35)
    for i in range(4):     # and at the foot the old laid stems
        x = i + 0.5; card(k, (x, 0.40, -0.06), (0.52, 0, 0), (0, 0.16, 0.95), "twigs", (0, 0.9, 0.4), (0.30, 0.42), upright=True)
        card(k, (x, -0.40, -0.06), (0.52, 0, 0), (0, -0.16, 0.95), "twigs", (0, -0.9, 0.4), (0.30, 0.42), upright=True)
        card(k, (x, 0.05, -0.06), (0.52, 0, 0), (0, 0, 0.8), "twigs", (0, 0.9, 0.4), (0.04, 0.10), upright=True)
    for i in range(8):
        x = (i + rnd.uniform(0.1, 0.9)) / 2; card(k, (x, 0.52 + rnd.uniform(-0.08, 0.12), -0.03), (0.32, rnd.uniform(-0.08, 0.08), 0), (0, 0.10, rnd.uniform(0.3, 0.6)), "grass", (0, 0.5, 1), (0.25, 0.75), upright=True)
    if v == 0:
        for x in (0.9, 1.5): tuft(k, x, 0.62, 1.0, rnd.uniform(0.95, 1.2), "parsley", light=(0.4, 0.9))
    if v == 1: bush(k, [((2.4, 0.45, 0.25), (0.8, 0.42, 0.5))], ["bramble"], 26, 0.5, bottom=0.05, bright=0.12)
    if v == 2: tuft(k, 1.0, 0.66, 0.8, 1.2, "foxglove", light=(0.45, 0.9)); fronds(k, 3.0, 0.6, 6, 0.6)


def bushes():
    for i, (w, h, seed) in enumerate(((0.62, 0.85, 1), (1.0, 1.3, 2), (1.35, 1.8, 3))):
        # Lopsided on purpose: a tall crown off to one side, humps of every size trailing away from it.
        rnd = random.Random(seed + 80); lobes = [((-w * 0.22, w * 0.08, h * 0.44), (w * 0.60, w * 0.50, h * 0.54))]
        for q in range(4 + i):
            a = 2 * math.pi * q / (4 + i) + rnd.uniform(-0.6, 0.6); d = w * rnd.uniform(0.40, 0.85); hh = h * rnd.uniform(0.32, 0.82); wide = w * rnd.uniform(0.24, 0.50)
            lobes.append(((math.cos(a) * d * 1.2, math.sin(a) * d * 0.8, hh * 0.42), (wide * rnd.uniform(0.9, 1.3), wide * rnd.uniform(0.8, 1.1), hh * 0.58)))
        near, far = part(f"gorse{i}+", 600 + i), part(f"gorse{i}+~", 610 + i); 
        # In flower by patches, more towards the top; the rest is dark green spines.
        mixt = lambda p, i=i, h=h: "gorse" if 0.30 + 0.35 * p.z / h + 1.5 * n3(p.x * 1.9 + i * 7, p.y * 1.9, p.z * 1.9) + rnd.uniform(-0.12, 0.12) > 0.5 else "spines"
        for q, (c, r) in enumerate(lobes):
            heart(near, c, [x * 0.52 for x in r], 0.05, 6, 3, seed=q); heart(far, c, [x * 0.66 for x in r], 0.12, 5, 3, seed=q)
        bush(near, lobes, mixt, (150, 260, 380)[i], 0.42, bottom=0.10, bright=0.10, out=True); bush(far, lobes, mixt, (20, 30, 42)[i], 0.80, bottom=0.15, bright=0.10, out=True)
        for q in range(9 + 4 * i):    # bare green skirts and long grass round its foot
            a = near.rng.uniform(0, 6.28); d = w * near.rng.uniform(0.72, 0.98); x, y = math.cos(a) * d, math.sin(a) * d
            card(near, (x * 0.85, y * 0.85, -0.05), (-math.sin(a) * 0.3, math.cos(a) * 0.3, 0), (math.cos(a) * 0.22, math.sin(a) * 0.22, 0.5), "spines" if q % 3 else "grass", (math.cos(a), math.sin(a), 0.5), (0.12, 0.50), upright=True)
    for i, (w, h) in enumerate(((1.3, 0.75), (1.9, 1.0))):
        near, far = part(f"bramble{i}+", 620 + i), part(f"bramble{i}+~", 630 + i); rnd = near.rng
        lobes = [((0, 0, h * 0.3), (w * 0.7, w * 0.5, h * 0.62)), ((w * 0.62, 0.25, h * 0.16), (w * 0.52, w * 0.34, h * 0.36)), ((-w * 0.45, -0.3, h * 0.24), (w * 0.42, w * 0.50, h * 0.56)), ((w * 1.05, 0.05, h * 0.08), (w * 0.30, w * 0.24, h * 0.24))]
        for q, (c, r) in enumerate(lobes): heart(near, c, [x * 0.8 for x in r], 0.05, 6, 3, seed=q); heart(far, c, [x * 0.88 for x in r], 0.14, 5, 3, seed=q)
        bush(near, lobes, ["bramble"], (90, 150)[i], 0.55, bottom=0.05, bright=0.06); bush(far, lobes, ["bramble"], (12, 18)[i], 0.95, bottom=0.1, bright=0.06)
        for _ in range(6 + 3 * i):     # canes that arch out and root again
            a = rnd.uniform(0, 6.28); d = Vector((math.cos(a), math.sin(a), 0)); p = Vector((0, 0, h * 0.7)) + d * w * 0.45
            card(near, p + d * 0.35 + Vector((0, 0, 0.05)), Vector((-d.y, d.x, 0)) * 0.25, d * 0.75 + Vector((0, 0, -0.35)), "bramble", d + Vector((0, 0, 1)), (0.8, 0.6))
    for i in range(3):
        near, far = part(f"reeds{i}+", 640 + i), part(f"reeds{i}+~", 650 + i); rnd = near.rng; r = (0.7, 1.0, 1.3)[i]
        for kit, n, w in ((near, (12, 18, 26)[i], 0.95), (far, (3, 4, 5)[i], 1.5)):
            for _ in range(n):
                a, d = kit.rng.uniform(0, 6.28), r * math.sqrt(kit.rng.random()); x, y = math.cos(a) * d * 1.3, math.sin(a) * d * 0.8
                tuft(kit, x, y, w, kit.rng.uniform(1.25, 1.9) * (1 - 0.25 * d / r), "bulrush" if kit.rng.random() < 0.35 and i != 1 else "reeds", z=-0.32, cards=1, lean=0.10, light=(0.1, 0.9), normal=(math.cos(a) * 0.6, math.sin(a) * 0.6, 0.6))
    k = part("lilies+", 660)
    for x, y, a in ((0, 0, 0.3), (1.0, 0.5, 1.9), (-0.8, 0.8, 4.0)):
        card(k, (x, y, 0.015 + 0.006 * x), (math.cos(a) * 0.55, math.sin(a) * 0.55, 0), (-math.sin(a) * 1.1, math.cos(a) * 1.1, 0), "lily", (0, 0, 1), (0.75, 0.75))
    k = part("fern+", 670); fronds(k, 0, 0, 9, 0.85); fronds(k, 0.5, 0.25, 6, 0.6)
    k = part("foxglove+", 671)
    for x, y in ((0, 0), (0.35, 0.15), (0.75, 0.5), (-0.6, -0.2)): tuft(k, x, y, 0.8, k.rng.uniform(0.70, 1.40), "foxglove", light=(0.45, 0.9))
    k = part("parsley+", 672)
    for x, y in ((0, 0), (0.5, 0.15), (1.2, 0.45), (0.3, -0.6), (-0.8, -0.25)): tuft(k, x, y, 1.0, k.rng.uniform(0.65, 1.30), "parsley", light=(0.4, 0.9))
    k = part("rough+", 673)     # a drift of long pale grass
    for _ in range(10): a, d = k.rng.uniform(0, 6.28), 0.8 * math.sqrt(k.rng.random()); tuft(k, math.cos(a) * d, math.sin(a) * d, 0.6, k.rng.uniform(0.35, 0.7), "grass", z=-0.03, light=(0.25, 0.85), cards=2)


def tree(name, seed, high, bole, crown, lobes, tiles, sprays, size, lean=0.0):
    """A hedgerow tree: crooked bole and limbs, and a crown of leafy masses with sky between them."""
    rnd = random.Random(seed); solid, leaf, far, leaf_far = part(name, seed), part(name + "+", seed), part(name + "~", seed), part(name + "+~", seed)
    def bark(p, k=1.0):
        s = k * (0.85 + 0.5 * n3(p[0] * 5, p[1] * 5, p[2] * 1.5)); return (0.30 * s, 0.265 * s, 0.215 * s, 0.7)
    r0 = high * 0.032; trunk = [Vector((lean * t * t * bole + 0.12 * n3(t * 2, seed, 0), 0.12 * n3(t * 2, seed, 5), -0.4 + (bole + 0.4) * t)) for t in (0, 0.12, 0.35, 0.7, 1.0)]
    solid.tube(trunk, [r0 * 1.9, r0 * 1.5, r0 * 1.05, r0 * 0.95, r0 * 0.9], 8, [bark(p, 0.8) for p in trunk], caps=False); far.tube(trunk[::2], [r0 * 1.7, r0, r0 * 0.9], 4, [bark(p, 0.8) for p in trunk[::2]], caps=False)
    fork = trunk[-1]; centre = Vector((lean * high * 0.55, 0, bole + (high - bole) * 0.52)); masses = []
    for q in range(lobes):
        t = (q + 0.5) / lobes; zf = -0.62 + 1.5 * t; ring = math.sqrt(max(0.05, 1 - min(1, abs(zf)) ** 2)); a = q * 2.39996 + rnd.uniform(-0.3, 0.3)
        c = centre + Vector((crown * 0.62 * ring * math.cos(a), crown * 0.62 * ring * math.sin(a), (high - bole) * 0.36 * zf)); c += Vector([rnd.uniform(-0.13, 0.13) * crown for _ in range(3)]); r = crown * rnd.uniform(0.30, 0.52); masses.append((tuple(c), (r, r, r * rnd.uniform(0.62, 0.80))))
    for q, (c, r) in enumerate(masses):
        end = Vector(c); mid = fork.lerp(end, 0.5) + Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), -0.1 * high * 0.3)); 
        if q % 2 == 0 or q < 5: solid.tube([fork - Vector((0, 0, 0.2)), mid, end], [r0 * 0.55, r0 * 0.36, r0 * 0.12], 5, [bark(fork, 0.7), bark(mid, 0.7), bark(end, 0.6)], caps=False)
        heart(leaf, c, [x * 0.32 for x in r], 0.16, 6, 3, seed=q); heart(leaf_far, c, [x * 0.62 for x in r], 0.10, 5, 3, seed=q)
        if q % 4 == 0: far.tube([fork, end], [r0 * 0.5, r0 * 0.15], 3, (0.2, 0.17, 0.14, 0.7), caps=False)
    bush(leaf, masses, tiles, sprays, size, bottom=bole * 0.7, spread=0.55, lift=0.15); bush(leaf_far, masses, tiles, sprays // 7, size * 2.0, bottom=bole * 0.7, spread=0.5, lift=0.15)


# ---- timber and iron -----------------------------------------------------------------------------

def solid_wood(c): return (c[0], c[1], c[2], 0.9)


def fence():
    for v in range(2):
        k, far = part(f"fence{v}", 700 + v), part(f"fence{v}~", 710 + v); rnd = k.rng
        for i in range(2):
            x = i * 2.0; tx, ty, h = (rnd.uniform(-0.03, 0.03), rnd.uniform(-0.03, 0.03), 1.22 + rnd.uniform(-0.04, 0.05)) if i else (0, 0, 1.22); s = rnd.uniform(0.85, 1.1)
            m, mf = len(k.C), len(far.C); k.plank((x, 0, -0.45), (x + tx, ty, h), 0.13, 0.13, tint(POST, s, 0.9), ns=2, nl=3, bevel=0.012, moss=0.9)
            far.beam((x, 0, -0.4), (x + tx, ty, h), 0.13, colour=tint(POST, s * 0.95, 0.9)); upright(k, m); upright(far, mf)
            for z in (0.50, 0.98):
                a, b = Vector((x - 0.02, 0.09, z + rnd.uniform(-0.02, 0.02))), Vector((x + 2.02, 0.09, z + rnd.uniform(-0.02, 0.02))); s = rnd.uniform(0.85, 1.15)
                k.plank(a, b, 0.045, 0.105, tint(WOOD, s, 0.9), ns=2, nl=3, bevel=0.008, moss=0, bow=rnd.uniform(-0.012, 0.012)); far.beam(a, b, 0.045, 0.105, tint(WOOD, s, 0.9))
                for e in (a + Vector((0.06, 0.024, 0)), b + Vector((-0.06, 0.024, 0))): k.box(e, (0.016, 0.01, 0.016), colour=(0.16, 0.12, 0.10, 0.7))
            for z in (0.25, 0.74):      # two strands of wire, stapled to the posts
                k.tube([(x, 0.075, z), (x + 1, 0.075, z - 0.025), (x + 2, 0.075, z)], 0.0042, 3, (0.42, 0.40, 0.37, 0.6), caps=False); k.box((x, 0.075, z), (0.03, 0.014, 0.012), colour=(0.35, 0.33, 0.31, 0.6))
        g = part(f"fence{v}+", 720 + v)
        for i in range(7): card(g, ((i + g.rng.random()) * 4 / 7, 0.05 + g.rng.uniform(-0.12, 0.12), -0.03), (0.32, g.rng.uniform(-0.1, 0.1), 0), (0, 0.05, g.rng.uniform(0.3, 0.6)), "grass", (0, 0.3, 1), (0.25, 0.75), upright=True)
        if v == 0: tuft(g, 2.0, 0.1, 0.9, 0.95, "parsley", light=(0.4, 0.9))
        if v == 1: fronds(g, 3.0, -0.2, 6, 0.6)


STROKES = {
    "P": [[(0, 0), (0, 1), (0.6, 0.95), (0.62, 0.55), (0, 0.48)]], "L": [[(0, 1), (0, 0), (0.6, 0.02)]], "E": [[(0.6, 1), (0, 1), (0, 0), (0.62, 0)], [(0, 0.52), (0.48, 0.52)]],
    "A": [[(0, 0), (0.33, 1), (0.68, 0)], [(0.13, 0.36), (0.55, 0.36)]], "S": [[(0.6, 0.86), (0.3, 1), (0.02, 0.8), (0.12, 0.56), (0.5, 0.45), (0.6, 0.2), (0.3, 0), (0, 0.14)]],
    "H": [[(0, 0), (0, 1)], [(0.6, 0), (0.6, 1)], [(0, 0.5), (0.6, 0.5)]], "U": [[(0, 1), (0.02, 0.2), (0.3, 0), (0.58, 0.2), (0.6, 1)]], "T": [[(0, 1), (0.66, 1)], [(0.33, 1), (0.33, 0)]],
    "G": [[(0.6, 0.84), (0.32, 1), (0.02, 0.7), (0.04, 0.25), (0.34, 0), (0.62, 0.2), (0.62, 0.45), (0.38, 0.45)]]}


def letters(k, text, x, z, high, step, y, colour):
    """Brushed letters on a board that faces +y; they run towards -x, which is how you read them from there."""
    for ch in text:
        for line in STROKES.get(ch, []):
            pts = [Vector((x - px * high * 0.72, y, z + pz * high + k.rng.uniform(-0.002, 0.002))) for px, pz in line]
            for a, b in zip(pts, pts[1:]):
                d = (b - a).normalized(); s = Vector((-d.z, 0, d.x)) * high * k.rng.uniform(0.085, 0.115); e = d * high * 0.05; q = [a - s - e, b - s + e, b + s + e, a + s - e]
                w = (q[1] - q[0]).cross(q[2] - q[0]); k.raw(q, [(0, 1, 2), (0, 2, 3)] if w.y > 0 else [(0, 2, 1), (0, 3, 2)], [Vector((0, 1, 0))] * 4, [tint(colour, k.rng.uniform(0.85, 1.25), 0.9)] * 4)
        x -= step


def gate():
    """Five bars between stone stoops 3.8 m apart, chained and padlocked, with a painted board."""
    k, far = part("gate", 730), part("gate~", 731); rnd = k.rng; oak = (0.43, 0.395, 0.335, 0.9)
    for x in (0.0, 3.8):
        s = 1 if x == 0 else -1
        for kit, n, lv in ((k, 12, [(0.0, 0.0), (0.25, 0.0), (0.5, 0.05), (0.75, 0.0), (0.93, 0.15), (1.0, 1.0)]), (far, 5, CHEAP)):
            block(kit, [(x - 0.19, -0.16), (x + 0.19, -0.15), (x + 0.18, 0.16), (x - 0.18, 0.17)], -0.5, 1.55 if s > 0 else 1.48, (0.55, 0.54, 0.495), n=n, levels=lv, bevel=0.06, rough=0.03, moss=0.45, dark=0.62)
    a, b, y = 0.30, 3.50, 0.0
    bars = [0.30, 0.50, 0.71, 0.94, 1.19]
    for i, z in enumerate(bars):
        h = 0.085 if i < 4 else 0.105; k.plank((a, y, z), (b, y, z + rnd.uniform(-0.008, 0.004)), 0.032, h, tint(oak, rnd.uniform(0.88, 1.1), 0.9), ns=2, nl=5, bevel=0.006, moss=0); far.beam((a, y, z), (b, y, z), 0.035, h, tint(oak, 0.95, 0.9))
    for kit in (k, far):
        put = (lambda p, q, w, h: k.plank(p, q, w, h, tint(oak, rnd.uniform(0.85, 1.05), 0.9), ns=2, nl=3, bevel=0.007, moss=0)) if kit is k else (lambda p, q, w, h: far.beam(p, q, w, h, tint(oak, 0.92, 0.9)))
        m = len(kit.C); put((a + 0.05, 0, 0.18), (a + 0.05, 0, 1.38), 0.095, 0.075); put((b - 0.04, 0, 0.20), (b - 0.04, 0, 1.30), 0.075, 0.07); upright(kit, m)
        put((a + 0.10, -0.032, 0.30), (2.0, -0.032, 1.17), 0.028, 0.08); put((2.0, -0.032, 0.26), (2.0, -0.032, 1.22), 0.028, 0.08)
    for z in (0.42, 1.10):    # hinges on iron pins let into the stone
        k.box((a + 0.22, 0.045, z), (0.50, 0.010, 0.045), colour=IRON); k.tube([(0.17, 0.02, z), (a - 0.02, 0.02, z)], 0.016, 6, IRON); k.tube([(a - 0.04, 0.02, z - 0.06), (a - 0.04, 0.02, z + 0.07)], 0.018, 6, IRON)
    ring = 26     # the chain: links round stoop and gate end, each turned a quarter against the last
    P = [Vector((3.60 + 0.26 * math.cos(2 * math.pi * i / ring), 0.23 * math.sin(2 * math.pi * i / ring), 0.97 - 0.05 * math.sin(2 * math.pi * i / ring) - (0.05 if math.cos(2 * math.pi * i / ring) < 0 else 0))) for i in range(ring)]
    for i in range(ring):
        p, d = P[i], (P[(i + 1) % ring] - P[i]); side = Vector((0, 0, 1)) if i % 2 else d.normalized().cross(Vector((0, 0, 1))).normalized(); l = d * 0.68; w = side * 0.015
        loop = [p - l * 0.55 + w * 0.7, p + l * 0.55 + w * 0.7, p + l + w * 0, p + l * 0.55 - w * 0.7, p - l * 0.55 - w * 0.7, p - l]
        k.tube(loop + [loop[0]], 0.0052, 4, (0.36, 0.345, 0.32, 0.6), caps=False)
    lock = Vector((3.34, 0.10, 0.80)); k.box(lock, (0.062, 0.026, 0.055), colour=(0.55, 0.43, 0.16, 0.6)); k.box(lock + Vector((0, 0.0135, -0.008)), (0.012, 0.002, 0.02), colour=(0.06, 0.05, 0.04, 0.8))
    k.tube([lock + Vector((-0.02, 0, 0.025)), lock + Vector((-0.02, 0, 0.058)), lock + Vector((0, 0, 0.075)), lock + Vector((0.02, 0, 0.058)), lock + Vector((0.02, 0, 0.025))], 0.0052, 6, (0.60, 0.60, 0.58, 0.6))
    cream = (0.90, 0.87, 0.74, 0.9); mid = 1.72     # the board, wired to the bars
    for i in range(2): k.plank((mid - 0.42, 0.045, 0.80 + i * 0.165), (mid + 0.42, 0.045, 0.80 + i * 0.165 + 0.006 * (1 - 2 * i)), 0.018, 0.16, tint(cream, 0.98 + 0.05 * i, 0.9), ns=2, nl=4, bevel=0.004, moss=0, wear=0.35)
    far.box((mid, 0.045, 0.88), (0.84, 0.02, 0.33), colour=tint(cream, 0.92, 0.9))
    ink = (0.10, 0.13, 0.10, 0.9); letters(k, "PLEASE SHUT", mid + 0.375, 0.905, 0.090, 0.0695, 0.0565, ink); letters(k, "THE GATE", mid + 0.335, 0.752, 0.105, 0.086, 0.0565, ink)
    for x in (mid - 0.37, mid + 0.37): k.tube([(x, 0.058, 0.99), (x + 0.004, 0.062, 1.10), (x, 0.03, 1.25), (x, -0.03, 1.25), (x, -0.03, 1.1)], 0.003, 4, (0.45, 0.42, 0.38, 0.6), caps=False)
    g = part("gate+", 732)
    for x in (-0.05, 0.25, 3.55, 3.9): tuft(g, x, 0.2, 0.5, g.rng.uniform(0.35, 0.6), "grass", z=-0.03, light=(0.25, 0.75))


def stile():
    """Step planks through the wall with a post to hold on to. Walls have them; this one's far side is nettles."""
    k, far = part("stile", 740), part("stile~", 741)
    for kit in (k, far):
        put = (lambda p, q, w, h: k.plank(p, q, w, h, tint(WOOD, k.rng.uniform(0.9, 1.15), 0.9), ns=3, nl=3, bevel=0.01, moss=0.7)) if kit is k else (lambda p, q, w, h: far.beam(p, q, w, h, WOOD))
        m = len(kit.C)
        for x in (0.0, 0.62): put((x, 0.42, -0.4), (x, 0.42, 1.62 if x == 0 else 0.34), 0.11, 0.11); put((x, 0.86, -0.4), (x, 0.86, 0.34), 0.10, 0.10) if x else put((x, 0.86, -0.4), (x, 0.86, 0.34), 0.10, 0.10)
        upright(kit, m)
        put((-0.12, 0.66, 0.37), (0.78, 0.66, 0.38), 0.27, 0.055); put((0.31, -0.45, 0.78), (0.31, 0.62, 0.77), 0.27, 0.055)


def log():
    k, far, g = part("log", 750), part("log~", 751), part("log+", 752); rnd = k.rng
    line = [Vector((-2.1 + 4.2 * t, 0.25 * math.sin(t * 2.6), 0.20 + 0.05 * math.sin(t * 5))) for t in (0, 0.2, 0.4, 0.6, 0.8, 1)]; R = [0.30, 0.285, 0.265, 0.25, 0.225, 0.20]
    def bark(i, j, n): a = 2 * math.pi * j / n; s = 0.75 + 0.35 * abs(n3(i * 1.7, j * 2.1, 3.0)); return (0.30 * s, 0.26 * s, 0.205 * s, 0.9)
    k.tube(line, R, 11, lambda i, j: bark(i, j, 11), caps=False); far.tube(line[::5], [0.29, 0.2], 6, (0.27, 0.235, 0.185, 0.9))
    for i, s in ((0, -1), (5, 1)):
        n = 11; c = line[i] + Vector((s * -0.04, 0, 0)); P = [c]; C = [(0.36, 0.27, 0.17, 0.9)]
        for r in (0.55, 1.0):
            for j in range(n): a = 2 * math.pi * j / n; P.append(line[i] + Vector((s * 0.02 * n3(j, r, i), math.cos(a) * R[i] * r * 0.99, math.sin(a) * R[i] * r * 0.99))); C.append((0.47, 0.37, 0.24, 0.9) if r < 1 else (0.24, 0.20, 0.155, 0.9))
        F = [(0, 1 + j, 1 + (j + 1) % n) for j in range(n)] + [(1 + j, 1 + n + j, 1 + n + (j + 1) % n, 1 + (j + 1) % n) for j in range(n)]
        k.add(P, F if s > 0 else [f[::-1] for f in F], C)
    for x, a, ln in ((0.5, 1.0, 0.55), (-0.7, 2.2, 0.35), (1.3, 0.5, 0.8)): p = Vector((x, 0.2, 0.22)); d = Vector((0.4, math.cos(a), math.sin(a))); k.tube([p, p + d * ln * 0.6, p + d * ln + Vector((0.1, 0, 0))], [0.075, 0.05, 0.03], 6, (0.27, 0.235, 0.19, 0.9))
    for x, y in ((-1.4, 0.35), (0.3, -0.3), (1.7, 0.4)): fronds(g, x, y, 6, 0.55)
    for _ in range(7): tuft(g, rnd.uniform(-2, 2), rnd.choice((-0.22, 0.42)), 0.5, rnd.uniform(0.25, 0.45), "grass", z=-0.03, light=(0.2, 0.75))


# ---- the bridge ------------------------------------------------------------------------------------

HUMP, REACH, SPAN = 0.80, 6.6, 3.55         # rise of the deck, where it meets the lane, half the arch
def deck(x): return HUMP * (0.5 + 0.5 * math.cos(math.pi * clamp(abs(x) / REACH))) + 0.02
SPRING, CROWN = -1.0, 0.38
def arch(z): return SPAN * math.sqrt(max(0.0, 1 - ((z - SPRING) / (CROWN - SPRING)) ** 2)) if z > SPRING else SPAN


def bridge():
    """A hump-backed packhorse bridge for a 3 m lane: x along the lane, 0 the middle of the brook."""
    k, far = part("bridge", 800), part("bridge~", 801); rnd = k.rng; OUT, IN, TOP = 1.95, 1.55, 0.72; ring = 0.36; END = 6.3
    def tone(r, x, z): c = lime(r, 0.97); w = clamp((z + 0.95) / 0.5); s = 0.45 + 0.55 * w; return (c[0] * s, c[1] * s * (1.03 - 0.03 * w), c[2] * s * 0.96)
    moss = lambda x, z: clamp(0.25 + 0.9 * n3(x * 0.7, z * 1.1, 5.0) + 0.5 * clamp(1 - (z + 0.6) / 0.8))
    def edge(z):    # where the arch stones end at this height
        zz = (z - SPRING) / (CROWN + ring - SPRING); return 0.0 if zz >= 1 else (SPAN + ring) * math.sqrt(1 - max(0.0, zz) ** 2)
    beds = [-2.0, -1.45, -1.05, -0.78, -0.55, -0.32, -0.10, 0.10, 0.28, 0.43, 0.56, 0.66, 0.84]
    for s in (1, -1):
        fn = lambda u, z, d, s=s: Vector((u, s * (OUT + d), z))
        for i in range(len(beds) - 1):
            for e in (-1, 1):
                a = edge(beds[i]); b = END; us = [a]
                while us[-1] < b - 1e-6: st = rnd.uniform(0.26, 0.62) if len(us) > 1 else rnd.uniform(0.16, 0.30); us.append(b if us[-1] + st * 1.5 > b else us[-1] + st)
                for j in range(len(us) - 1):
                    q = []
                    for u, z in ((us[j], beds[i]), (us[j + 1], beds[i]), (us[j + 1], beds[i + 1]), (us[j], beds[i + 1])):
                        if j == 0 and u == us[0]: u = edge(z)
                        q.append((e * u, min(z, deck(u) + 0.02)))
                    if j == 0 and edge(beds[i + 1]) == 0:      # over the crown: its lower side follows the arch stones
                        for x in (0.0, a * 0.4, a * 0.75): q.append((e * x, SPRING + (CROWN + ring - SPRING) * math.sqrt(1 - (x / (SPAN + ring)) ** 2)))
                    if max(p[1] for p in q[2:]) - min(p[1] for p in q[:2]) < 0.05: continue
                    q = [p for n, p in enumerate(q) if n == 0 or math.dist(p, q[n - 1]) > 0.02]
                    if len(q) < 3: continue
                    m = (us[j] + us[j + 1]) / 2 * e; zc = (q[0][1] + q[-1][1]) / 2; stone(k, fn, q, rnd.uniform(0.0, 0.03), tone(rnd, m, zc), moss(m, zc))
        # Arch stones, on edge round the opening.
        n = 25
        def rim(t, r): a = math.pi * t; return ((SPAN + r) * math.cos(a), SPRING + (CROWN - SPRING + r) * math.sin(a))
        for i in range(n):
            c = lime(rnd, 1.08); q = [rim(i / n, 0), rim(i / n, ring), rim((i + 1) / n, ring), rim((i + 1) / n, 0)]; zc = q[0][1]; w = 0.5 + 0.5 * clamp((zc + 0.9) / 0.5)
            stone(k, fn, q, rnd.uniform(0.035, 0.06), (c[0] * w, c[1] * w, c[2] * w), 0.25, gap=0.012)
        for t in (1, -1):    # its legs down into the bed
            for i in range(3): z = -2.0 + i / 3; stone(k, fn, [(t * SPAN, z), (t * (SPAN + ring + 0.02), z), (t * (SPAN + ring + 0.02), z + 1 / 3), (t * SPAN, z + 1 / 3)], 0.04, (0.27, 0.27, 0.24), 0.5)
        # Parapet: outside, inside and the flat stones along the top.
        lines = [lambda u: deck(u) + 0.0, lambda u: deck(u) + 0.21, lambda u: deck(u) + 0.40, lambda u: deck(u) + 0.57]
        courses(k, fn, lines, -END, END, 0.36, [0, 0, 0], (0.0, 0.03), moss, tone=tone, hexes=9)
        inner = lambda u, z, d, s=s: Vector((u, s * (IN - d), z)); courses(k, inner, [lambda u: deck(u) - 0.08] + lines[1:], -END, END, 0.33, [0, 0, 0], (0.0, 0.025), moss, tone=tone, hexes=9)
        u = -END - 0.05
        while u < END:
            w = min(rnd.uniform(0.45, 0.85), END + 0.05 - u); w = END + 0.05 - u if END + 0.05 - u - w < 0.3 else w; c = lime(rnd, 1.08); o = u; ln = w
            block(k, [(0, -0.26), (ln - 0.02, -0.26), (ln - 0.02, 0.26), (0, 0.26)], 0.0, 0.15, c, n=8, levels=[(0.0, 0.1), (0.7, 0.0), (1.0, 0.8)], bevel=0.04, rough=0.018, moss=0.5, dark=0.6, dome=0.01,
                  warp=lambda p, o=o, s=s: Vector((o + p.x, s * (OUT + IN) / 2 + p.y, deck(o + p.x) + 0.56 + p.z)))
            u += w
        for e in (-1, 1):    # end pillars
            block(k, [(e * END - 0.27, s * 1.75 - 0.29), (e * END + 0.27, s * 1.75 - 0.29), (e * END + 0.27, s * 1.75 + 0.29), (e * END - 0.27, s * 1.75 + 0.29)], -0.7, 0.98, lime(rnd, 1.0), n=12, bevel=0.07, rough=0.04, moss=0.5, dark=0.55)
            block(far, [(e * END - 0.27, s * 1.75 - 0.29), (e * END + 0.27, s * 1.75 - 0.29), (e * END + 0.27, s * 1.75 + 0.29), (e * END - 0.27, s * 1.75 + 0.29)], -0.7, 0.98, (0.52, 0.51, 0.47), n=4, levels=CHEAP, bevel=0.07, rough=0.0, moss=0.5)
        # Dark backing behind the joints, and the far version's faces.
        N = 26
        for kit, back, c in ((k, 0.055, (0.07, 0.065, 0.055, 0.1)), (far, 0.0, None)):
            for i in range(N):
                x0, x1 = -END + 2 * END * i / N, -END + 2 * END * (i + 1) / N
                def under(x): return SPRING + (CROWN - SPRING) * math.sqrt(max(0.0, 1 - (x / SPAN) ** 2)) if abs(x) < SPAN else -2.0
                cc = c or (*tone(far.rng, 0, 0.5), 0.15); cc = cc if c else tint(cc, 0.80 * far.rng.uniform(0.85, 1.12), 0.15)
                q = [(x0, under(x0)), (x1, under(x1)), (x1, deck(x1) + (0.57 if c else 0.70)), (x0, deck(x0) + (0.57 if c else 0.70))]; P = [Vector((x, s * (OUT - back), z)) for x, z in q]
                kit.raw(P, [(0, 2, 1), (0, 3, 2)] if s > 0 else [(0, 1, 2), (0, 2, 3)], [Vector((0, s, 0.05))] * 4, [tint(cc, 0.55, cc[3])] * 2 + [cc] * 2)
                P = [Vector((x, s * (IN + back), z)) for x, z in ((x0, deck(x0) - 0.1), (x1, deck(x1) - 0.1), q[2], q[3])]; kit.raw(P, [(0, 1, 2), (0, 2, 3)] if s > 0 else [(0, 2, 1), (0, 3, 2)], [Vector((0, -s, 0.05))] * 4, [tint(cc, 0.6, cc[3])] * 2 + [cc] * 2)
                if not c: far.raw([Vector((x, y, deck(x) + 0.70)) for x, y in ((x0, s * IN), (x1, s * IN), (x1, s * OUT), (x0, s * OUT))], [(0, 1, 2), (0, 2, 3)] if s > 0 else [(0, 2, 1), (0, 3, 2)], [Vector((0, 0, 1))] * 4, [tint(cc, 1.25, 0.25)] * 4)
    # The barrel of the arch, seen from the bank: long stones side by side, dark towards the water.
    for i in range(18):
        a, b = math.pi * i / 18, math.pi * (i + 1) / 18; pa, pb = [(SPAN * math.cos(t), SPRING + (CROWN - SPRING) * math.sin(t)) for t in (a, b)]; mid = (a + b) / 2; nrm = Vector((-math.cos(mid), 0, -math.sin(mid)))
        cuts = [-OUT - 0.03, -1.2, -0.4, 0.45, 1.15, OUT + 0.03]
        for j in range(5):
            c = lime(rnd, 0.62 * rnd.uniform(0.85, 1.1)); c = (c[0] * 0.92, c[1] * 0.95, c[2] * 0.85, 0.15); P = [Vector((pa[0], cuts[j], pa[1])), Vector((pb[0], cuts[j], pb[1])), Vector((pb[0], cuts[j + 1], pb[1])), Vector((pa[0], cuts[j + 1], pa[1]))]
            k.raw(P, [(0, 1, 2), (0, 2, 3)], [nrm] * 4, [c] * 4)
        far.raw([Vector((pa[0], -OUT, pa[1])), Vector((pb[0], -OUT, pb[1])), Vector((pb[0], OUT, pb[1])), Vector((pa[0], OUT, pa[1]))], [(0, 1, 2), (0, 2, 3)], [nrm] * 4, [(0.30, 0.30, 0.26, 0.1)] * 4)
    for e in (-1, 1): 
        P = [Vector((e * SPAN, y, z)) for y, z in ((-OUT, -2.0), (OUT, -2.0), (OUT, SPRING), (-OUT, SPRING))]; k.raw(P, [(0, 1, 2), (0, 2, 3)] if e < 0 else [(0, 2, 1), (0, 3, 2)], [Vector((-e, 0, 0))] * 4, [(0.22, 0.22, 0.19, 0.2)] * 4)
    # The road over it: rolled stone and earth, two wheel tracks and a worn green middle.
    def road(x, y):
        rut = math.exp(-((abs(y) - 0.72) / 0.26) ** 2); g = n3(x * 1.6, y * 2.2, 2.0); green = clamp((1 - abs(y) / 0.42) * 1.2 + g) * 0.55 + clamp((abs(y) - 1.2) / 0.3) * 0.4
        c = mix((0.40, 0.355, 0.285, 0), (0.50, 0.46, 0.385, 0), clamp(rut + 0.3 * g)); c = mix(c, (0.25, 0.27, 0.13, 0), clamp(green)); return (c[0], c[1], c[2], 0.05)
    k.sheet(lambda i, j: (-REACH - 0.6 + (2 * REACH + 1.2) * i / 30, -1.6 + 3.2 * j / 12, deck(-REACH - 0.6 + (2 * REACH + 1.2) * i / 30) - 0.03 * math.exp(-((abs(-1.6 + 3.2 * j / 12) - 0.72) / 0.26) ** 2) + 0.012 * n3(i * 1.3, j * 1.7, 0)), 30, 12, lambda i, j: road(-7.2 + 14.4 * i / 30, -1.6 + 3.2 * j / 12), double=False)
    far.sheet(lambda i, j: (-REACH - 0.6 + (2 * REACH + 1.2) * i / 12, -1.6 + 3.2 * j / 2, deck(-REACH - 0.6 + (2 * REACH + 1.2) * i / 12) - 0.02), 12, 2, lambda i, j: road(0, -1.6 + 3.2 * j / 2), double=False)
    g = part("bridge+", 802)
    for e in (-1, 1):
        for s in (-1, 1):
            for _ in range(5): tuft(g, e * g.rng.uniform(4.6, 6.6), s * g.rng.uniform(2.1, 2.7), 0.6, g.rng.uniform(0.3, 0.6), "grass", z=-0.05 , light=(0.25, 0.8))
        fronds(g, e * 5.6, 2.5, 7, 0.7); fronds(g, e * 5.0, -2.4, 7, 0.7)


def wallend():
    """A squared pillar of big stones where a wall stops."""
    k, far = part("wallend", 760), part("wallend~", 761); z = -0.4
    for i, h in enumerate((0.42, 0.30, 0.25, 0.27, 0.22, 0.20)):
        w, d = 0.30 - 0.012 * i, 0.42 - 0.02 * i; c = lime(k.rng, 1.0 if i else 0.7); r = k.rng.uniform(-0.02, 0.02)
        for kit, n, lv in ((k, 12, [(0.0, 0.25), (0.25, 0.0), (0.75, 0.0), (1.0, 0.7)]), (far, 4, [(0.0, 0.0), (1.0, 0.1)])): block(kit, [(-w + r, -d), (w + r, -d), (w + r, d), (-w + r, d)], z, z + h, c, n=n, levels=lv, bevel=0.035, rough=0.03, moss=0.35, dark=0.6, dome=0.0)
        z += h - 0.008
    block(k, [(-0.36, -0.46), (0.36, -0.44), (0.35, 0.46), (-0.35, 0.44)], z, z + 0.13, lime(k.rng, 1.1), n=12, bevel=0.04, rough=0.03, moss=0.6, dark=0.7); block(far, [(-0.36, -0.46), (0.36, -0.44), (0.35, 0.46), (-0.35, 0.44)], z, z + 0.13, (0.6, 0.59, 0.55), n=4, levels=CHEAP, bevel=0.04, rough=0, moss=0.5)


def build():
    for v in range(4): wall(v); wallfoot(v)
    for v in range(3): hedge(v)
    wallend(); fence(); gate(); stile(); log(); bridge(); rocks(); bushes()
    tree("thorn", 21, 5.4, 1.5, 2.5, 9, ["thorn"] * 4 + ["haws"], 760, 0.56, lean=0.10)
    tree("ash", 33, 10.5, 2.7, 4.1, 14, ["broad"], 1150, 0.95, lean=0.03)


def write(path):
    out = bytearray(struct.pack("<i", len(parts)))
    for name, k in parts.items():
        out += name.encode().ljust(16, b"\0") + struct.pack("<ii", len(k.P), len(k.T) * 3)
        for p, n, c in zip(k.P, k.N, k.C): out += struct.pack("<6f4B", p[0], p[2], p[1], n[0], n[2], n[1], *(int(clamp(x) * 255 + 0.5) for x in c))
        for a, b, c in k.T: out += struct.pack("<3i", a, c, b)
        print(f"[scenery] {name:12s} {len(k.P):6d} verts {len(k.T):6d} tris")
    with open(path, "wb") as fh: fh.write(out)
    print(f"[scenery] {len(parts)} models, {len(out) // 1024} kB")


if __name__ == "__main__":
    build(); write(os.path.join(sys.argv[-1], "Scenery.bytes"))

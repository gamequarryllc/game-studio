"""Spiral horns for the sleeping sheep's head (Valais Blacknose: both ewes and rams carry
them). The curl is the strongest "sheep" cue in silhouette, from the meadow and on the icon.

Run headless:  blender --background --python horns.py -- <out-dir>
Writes Horns.bytes in world metres, rooted at the poll in head.py's frame, and HornGrain.png. Each horn is
one swept surface that rises, curls back and down past the ear and turns forward by the cheek,
tightening as it goes. Matched to photographs of rams: growth rings are real ridges, crowded
and crumpled at the root, uneven in width and depth, pale tan with brown in the grooves, wearing smooth at the tip.
The rows of the mesh follow the rings wherever they wander, so every ridge has its crest and its groove.
Vertex colour RGB is the albedo (sRGB), A how much sky the point sees past the coil, the head and the neck.
After the usual mesh come a texture coordinate (tiles along, tiles round) and the way along the horn, for
Horn.shader, which lays HornGrain.png over it: growth lines, fibres, hairline cracks and pits.
"""
import math, os, random, struct, sys, zlib
import numpy as np
import bpy
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
import head as H

PALE = Vector((0.68, 0.625, 0.545)); TAN = Vector((0.55, 0.475, 0.39)); GROOVE = Vector((0.33, 0.26, 0.20))
ROOT = Vector((0.45, 0.375, 0.31)); TIP = Vector((0.34, 0.27, 0.20))
SEGS = 28
TILES = 9                    # of the grain round the horn, everywhere: it narrows with the horn, as the fibres do
TURN = 0.73                  # turns of the coil


def smooth(a, b, x):
    x = min(1.0, max(0.0, (x - a) / (b - a)))
    return x * x * (3.0 - 2.0 * x)


def centre_line(side, t):
    """Up out of the poll, back, down behind the ear, and forward to a tip beside the cheek."""
    th = math.radians(38) + t * TURN * 2 * math.pi
    r = 9.3 - 3.3 * t
    out = 6.4 + 8.8 * smooth(0.0, 0.26, t) - 0.6 * t + 1.6 * smooth(0.80, 1.0, t)
    c = H.at(-2.0 + 1.6 * t, 0.0, 12.4)
    return c + (H.U * math.cos(th) * 1.05 + H.UP * math.sin(th)) * r + H.S * side * out


def rings(side):
    """Growth rings from root to tip as (start, end, depth): no two alike. Good years are broad and
    deep, lean ones come as a few shallow rings crowded together, and the old horn near the tip is worn smooth."""
    rng = random.Random(29 if side > 0 else 54)
    out, t, lean = [], 0.0, 0
    while t < 1.0:
        if lean == 0 and rng.random() < 0.22: lean = rng.randint(2, 4)
        if lean: wide, deep, lean = rng.uniform(0.006, 0.010), rng.uniform(0.25, 0.65), lean - 1
        else: wide, deep = rng.uniform(0.009, 0.021), rng.uniform(0.5, 1.4)
        wide *= 0.75 + 0.75 * t
        worn = (1.0 - smooth(0.34, 0.72, t)) ** 1.3 * (0.8 + 0.4 * rng.random())
        out.append((t, t + wide, deep * worn)); t += wide
    return out


def steps(table):
    """Rows of vertices along the horn as (t, ring, share of the ring): most where a deep ring rolls over, few on the smooth tip."""
    at = [(0.0, 0, 0.0)]
    for k, (a, b, deep) in enumerate(table):
        for f in (0.22, 0.44, 0.62, 0.76, 0.89, 1.0) if deep > 0.35 else (0.42, 0.72, 1.0) if deep > 0.12 else (1.0,):
            if a + (b - a) * f < 0.985: at.append((a + (b - a) * f, k, f))
    return at + [(t, len(table) - 1, 0.5) for t in (0.985, 0.990, 0.994, 0.997, 0.999, 1.0)]


def frame(side, t):
    """The middle of the horn at t, the way along it, outward from the head and away from the middle of the coil."""
    p = centre_line(side, t)
    along = (centre_line(side, min(1.0, t + 0.004)) - centre_line(side, max(0.0, t - 0.004))).normalized()
    out = (H.S * side - along * along.dot(H.S * side)).normalized()
    up = along.cross(out)
    if up.dot(H.at(-2.0 + 1.6 * t, 0.0, 12.4) - p) > 0: up = -up
    return p, along, out, up


def half_width(t):
    wide = 4.5 * (1.0 - t) ** 0.62 * (1.0 - 0.42 * smooth(0.55, 1.0, t)) + 0.16
    return wide * (math.sqrt(max(0.0, 1.0 - ((t - 0.985) / 0.015) ** 2)) * 0.9 + 0.1) if t > 0.985 else wide


def horn(side):
    """A broad wrinkled band, as in the photographs: about a quarter as wide at the root as
    the head is long, flat on the outside, thinner toward the inside of the coil."""
    pos, col, uv, way = [], [], [], []
    table = rings(side); tile = 0.0; last = None
    for t, r, f in steps(table):
        wide = half_width(t); crumple = 1.0 - smooth(0.05, 0.42, t); mid = centre_line(side, t)
        if last is not None: tile += (mid - last).length / (5.2 * max(half_width(min(t, 0.96)), 0.3) / TILES)  # 5.2 half widths round it
        last = mid
        ridge = math.sin(math.pi / 2 * f / 0.66) ** 1.15 if f < 0.66 else max(0.0, math.cos(math.pi / 2 * (f - 0.66) / 0.34)) ** 0.9   # a round crest that rolls over and drops into the groove: a sharp one is a saw along the outline
        for j in range(SEGS + 1):
            a = 2.0 * math.pi * (j % SEGS) / SEGS; ca, sa = math.cos(a), math.sin(a)
            # A ring is never quite square to the horn: it wanders as it goes round, and crumples at the root.
            n1 = Vector((ca * 0.7, sa, 0.0))
            wander = 0.0085 * noise.noise(n1 * 1.1 + Vector((3.0, side * 5.0, t * 9.0))) + 0.0065 * crumple * noise.noise(n1 * 3.0 + Vector((0.0, side, t * 26.0)))
            tv = min(1.0, max(0.0, t + wander * smooth(0.0, 0.03, t) * (1.0 - smooth(0.90, 0.985, t))))
            p, along, out, up = frame(side, tv)
            # flat outside, a blunt keel along the outer rim, thin along the inner one
            x = math.copysign(abs(ca) ** 0.8, ca) * wide * 0.62 * (0.80 + 0.26 * sa) * (0.86 if ca > 0 else 1.0)
            y = math.copysign(abs(sa) ** 0.9, sa) * wide
            q = out * x + up * y; n0 = q.normalized()
            strength = table[r][2] * (0.72 + 0.75 * max(0.0, noise.noise(n1 * 0.9 + Vector((r * 1.7, side, 3.0))) + 0.35))   # fades in and out round the horn
            amp = 0.27 * strength * (0.58 + 0.42 * max(0.0, sa) + 0.33 * min(0.0, sa)) * (1.0 + 0.35 * crumple) * (0.45 + 0.55 * wide / 4.3)
            # (inside the curl the rings are crowded, and lower with it, or they come to points)
            pos.append(p + q + n0 * (amp * (ridge - 0.55)))
            blotch = 0.5 + 0.5 * noise.noise(p * 0.22 + n1 * 1.2)
            streak = 0.5 + 0.5 * noise.noise(Vector((ca * 2.5 * side, sa * 2.5, t * 7.0)))
            c = PALE.lerp(TAN, min(1.0, 0.75 * blotch + 0.35 * streak))
            c = c.lerp(ROOT, 0.65 * (1.0 - smooth(0.0, 0.24, t))).lerp(TIP, smooth(0.72, 1.0, t) * 0.75)
            dark = min(1.1, strength) * (1.0 - ridge) ** 2.4 * (0.45 + 0.6 * blotch)
            c = c.lerp(GROOVE, min(0.85, dark)) * (0.94 + 0.16 * streak)
            col.append((c.x, c.y, c.z)); uv.append((tile + (tv - t) * 40.0 / (5.2 * wide / TILES), j * TILES / SEGS)); way.append(along)
    n = SEGS + 1; rows = len(pos) // n; tris = []
    for i in range(rows - 1):
        for j in range(SEGS):
            a, b, c, d = i * n + j, i * n + j + 1, (i + 1) * n + j, (i + 1) * n + j + 1
            tris += [(a, b, d), (a, d, c)]
    tris += [((rows - 1) * n, (rows - 1) * n + j, (rows - 1) * n + j + 1) for j in range(1, SEGS - 1)]
    pos = np.array(pos); tris = np.array(tris)
    fn = np.cross(pos[tris[:, 1]] - pos[tris[:, 0]], pos[tris[:, 2]] - pos[tris[:, 0]])
    middle = pos.reshape(rows, n, 3)[:, :-1].mean(1)
    if ((pos[tris].mean(1) - middle[tris[:, 0] // n]) * fn).sum() < 0: tris = tris[:, [0, 2, 1]]; fn = -fn
    nrm = np.zeros_like(pos)
    for k in range(3): np.add.at(nrm, tris[:, k], fn)
    grid = nrm.reshape(rows, n, 3); grid[:, 0] += grid[:, -1]; grid[:, -1] = grid[:, 0]    # the first and the last column are one
    nrm /= np.linalg.norm(nrm, axis=1)[:, None] + 1e-9
    return pos, nrm, np.array(col), np.array(uv), np.array([tuple(w) for w in way]), tris


def neck():
    """SheepShape.Neck and a metre of wool, roughly: it keeps the sky off the roots."""
    xs, zs = np.linspace(66, 104, 39), np.linspace(-17, 19, 37); v, f = [], []
    for z in zs:
        for x in xs:
            q = math.hypot((x - 80) / 24, (z - 1) / 17); v.append((x, z, 19.0 * (1 - q * q) + 1.0 if q < 1 else -1.0))
    for j in range(36):
        for i in range(38): a = j * 39 + i; f += [(a, a + 1, a + 40), (a, a + 40, a + 39)]
    return v, f


def sky_seen(parts, head):
    """How open every point is, 0 to 1: rays over the half sphere about its normal against the horns, the head and the neck."""
    v, f = neck()
    b = open(head, "rb").read(); nv, ni = struct.unpack("<ii", b[:8])
    h = np.frombuffer(b, np.float32, nv * 7, 8).reshape(-1, 7)[:, [0, 2, 1]]; base = len(v)
    v += [tuple(p) for p in h.tolist()]; f += [tuple(base + k for k in t) for t in np.frombuffer(b, np.int32, ni, 8 + nv * 28).reshape(-1, 3).tolist()]
    for pos, _, _, _, _, tris in parts: base = len(v); v += [tuple(p) for p in pos.tolist()]; f += (tris + base).tolist()
    tree = BVHTree.FromPolygons(v, f); N = 40; out = []
    k = (np.arange(N) + 0.5) / N; ring = np.sqrt(k); turn = np.arange(N) * 2.39996
    for pos, nrm, *_ in parts:
        seen = []
        for p, n in zip(pos, nrm):
            n = Vector(n); t = n.orthogonal().normalized(); s = n.cross(t); o = Vector(p) + n * 0.12; hit = 0.0
            for i in range(N):
                d = t * (ring[i] * math.cos(turn[i])) + s * (ring[i] * math.sin(turn[i])) + n * math.sqrt(1 - k[i])
                at = tree.ray_cast(o, d, 18.0)[3]
                if at is not None: hit += 1.0 - 0.5 * at / 18.0
            seen.append(1.0 - hit / N)
        g = np.array(seen).reshape(-1, SEGS + 1); g[:, -1] = g[:, 0]; out.append(g.reshape(-1))
    return out


def grain(path, N=512):
    """The surface of old horn, tileable, u along it: R, G slope along and round (0.5 flat), B height, A tone."""
    rng = np.random.default_rng(12); fy, fx = np.meshgrid(np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N, indexing="ij")
    def cloud(u, v):
        """Smooth noise with features about 1/u of the tile along and 1/v of it round."""
        r = np.sqrt((fx / u) ** 2 + (fy / v) ** 2); a = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * r ** 0.5 * np.exp(-r * r)))
        return a / a.std()
    y, x = np.meshgrid(np.arange(N) / N, np.arange(N) / N, indexing="ij")
    # Growth lines: each thin plate laps over the one before, some proud and some worn away.
    lines = np.sort((np.arange(19) + rng.uniform(-0.36, 0.36, 19)) / 19.0 % 1.0); height = np.zeros((N, N))
    u = (x + 0.011 * cloud(2.5, 2.5) + 0.0022 * cloud(9, 12)) % 1.0
    k = np.searchsorted(lines, u) % 19; a = lines[k - 1]; wide = (lines[k] - a) % 1.0; f = ((u - a) % 1.0) / wide
    deep = rng.uniform(0.25, 1.0, 19)[k] * np.clip(0.75 + 0.45 * cloud(3, 5), 0.1, 1.5) * np.minimum(wide * 19, 1.3)
    height += 0.50 * deep * np.where(f < 0.80, (f / 0.80) ** 1.4, np.clip(1 - (f - 0.80) / 0.20, 0, 1) ** 0.8)
    height += 0.040 * cloud(45, 6) + 0.035 * cloud(14, 14)
    # Fibres run along the horn; here and there one has split into a hairline crack. Pits where it is weathered.
    height += 0.016 * cloud(5, 50) + 0.010 * cloud(9, 120)
    crack = np.zeros((N, N))
    for _ in range(26):
        u0, v0, long, thick = rng.random(), rng.random(), rng.uniform(0.05, 0.20), rng.uniform(0.0012, 0.0026)
        du, dv = (x - u0 + 0.5) % 1.0 - 0.5, (y - v0 + 0.5) % 1.0 - 0.5
        crack = np.maximum(crack, np.clip(1 - np.abs(dv) / (thick * np.sqrt(np.clip(1 - (du / long) ** 2, 1e-6, 1))), 0, 1) * rng.uniform(0.4, 1.0))
    pit = np.clip(cloud(45, 45) - 1.7, 0, 1) * np.clip(0.6 + cloud(3, 3), 0, 1)
    height -= 0.30 * crack + 0.22 * pit
    height = (height - np.percentile(height, 0.5)) / (np.percentile(height, 99.5) - np.percentile(height, 0.5))
    tone = 0.5 + 0.06 * cloud(4, 5) + 0.05 * cloud(22, 5) + 0.022 * cloud(5, 60) + 0.16 * (height - 0.4) - 0.35 * crack - 0.2 * pit
    # Nothing in it runs quite straight.
    su, sv = (x * N + N * 0.005 * cloud(3, 3)) % N, (y * N + N * 0.010 * cloud(3, 3)) % N
    iu, iv = su.astype(int), sv.astype(int); fu, fv = su - iu, sv - iv
    bend = lambda a: (a[iv, iu] * (1 - fu) + a[iv, (iu + 1) % N] * fu) * (1 - fv) + (a[(iv + 1) % N, iu] * (1 - fu) + a[(iv + 1) % N, (iu + 1) % N] * fu) * fv
    iu %= N; iv %= N; height, tone = bend(height), bend(tone)
    slope = lambda axis: np.clip(0.5 + (np.roll(height, -1, axis) - np.roll(height, 1, axis)) * 0.5 * N * 0.018 / 3.0, 0, 1)    # 0..1 covers -1.5..1.5; it stands 1.8% of a tile
    p = np.stack([slope(1), slope(0), height, tone], -1); p = (np.clip(p, 0, 1) * 255 + 0.5).astype(np.uint8)
    raw = np.concatenate([np.zeros((N, 1), np.uint8), p[::-1].reshape(N, N * 4)], axis=1).tobytes()
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", N, N, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))
    print("[grain] slope rms %.2f, height %.2f, tone %.2f" % (np.std(p[..., 0] / 255.0) * 3, p[..., 2].mean() / 255, p[..., 3].mean() / 255))


def main(out):
    grain(os.path.join(out, "HornGrain.png"))
    parts = [horn(1), horn(-1)]
    seen = sky_seen(parts, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../Assets/Resources/Models/Head.bytes"))
    first = np.cumsum([0] + [len(p[0]) for p in parts])
    join = lambda k: np.concatenate([p[k] for p in parts])
    colours = np.concatenate([join(2), np.concatenate(seen)[:, None]], axis=1)
    path = os.path.join(out, "Horns.bytes")
    nv, nt = meshbytes.write_raw(path, join(0).tolist(), join(1).tolist(), colours.tolist(), np.concatenate([p[5] + first[i] for i, p in enumerate(parts)]).tolist())
    with open(path, "ab") as fh:
        fh.write(np.concatenate([join(3), join(4)[:, [0, 2, 1]]], axis=1).astype("<f4").tobytes())
    u = parts[0][3][:, 0]
    print(f"[horns] {nv} verts, {nt} tris, {u.max():.1f} tiles long, sky {np.concatenate(seen).mean():.2f}")


if __name__ == "__main__":
    main(sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp")

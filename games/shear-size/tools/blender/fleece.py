"""The fleece textures: curled, overlapping wool locks, tileable.

  FleeceLocks.png  1024 x 1024: R, G = slope of the surface along u, v (0.5 = flat),
                   B = height (0 deep between locks, 1 on top), A = tone (per lock, and fibres).
                   At its near scale the tile is 0.64 m, so a lock is 4-6 cm wide.
  FleeceFringe.png 512 x 128: A = a strip of lock tips for the outline of the fleece, RGB = fibre tone.

Run: blender --background --factory-startup --python tools/blender/fleece.py -- <out folder>
"""
import math, os, struct, sys, zlib
import numpy as np

OUT = sys.argv[sys.argv.index("--") + 1]
rng = np.random.default_rng(23)


def png(path, a):
    h, w, c = a.shape
    raw = np.concatenate([np.zeros((h, 1), np.uint8), a[::-1].reshape(h, w * c)], axis=1).tobytes()
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, {3: 2, 4: 6}[c], 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def curve(length, start, curl, n=36):
    """A lock's centre line from root to tip: nearly straight, then hooking round at the tip."""
    s = np.linspace(0, 1, n)
    ang = start + curl * s ** 2.2
    x = np.concatenate([[0], np.cumsum(np.cos(ang[:-1]))]) * length / (n - 1)
    y = np.concatenate([[0], np.cumsum(np.sin(ang[:-1]))]) * length / (n - 1)
    return s, x, y, ang


def fibres(u, seed):
    """Fine strands across a lock, u in -1..1."""
    r = np.random.default_rng(seed)
    v = np.zeros_like(u)
    for f, a in ((2.2, 0.55), (4.6, 0.30), (8.5, 0.15)):
        v += a * np.sin(u * f * math.pi * r.uniform(0.85, 1.15) + r.uniform(0, 6.28))
    return v


def lock(px, py, length, width, start, curl, seed):
    """Dome height, position along, and fibre tone of one lock on a grid of points."""
    s, cx, cy, ang = curve(length, start, curl)
    cx, cy = cx.astype(np.float32), cy.astype(np.float32)
    d2 = (px[..., None] - cx) ** 2 + (py[..., None] - cy) ** 2
    w = width * (0.80 + 0.35 * np.sin(np.clip(s * 1.15, 0, 1) * math.pi)) * (1 - 0.35 * s)
    k = np.argmin(d2 / w ** 2, axis=-1)
    dx, dy = px - cx[k], py - cy[k]
    across = (-np.sin(ang[k]) * dx + np.cos(ang[k]) * dy) / w[k]
    q = d2[np.arange(k.shape[0])[:, None], np.arange(k.shape[1]), k] / w[k] ** 2
    dome = np.sqrt(np.clip(1 - q, 0, 1))
    crimp = 0.07 * np.sin(s[k] * length / width * 5.0 + seed)
    return dome, s[k], fibres(across + crimp, seed)


def locks(N=1024, count=900):
    height = np.full((N, N), -1.0); tone = np.zeros((N, N))
    for i in range(count):
        width = N * rng.uniform(0.031, 0.046); length = width * rng.uniform(2.6, 3.9)
        start = -math.pi / 2 + rng.normal(0, 0.55)
        curl = rng.choice([-1, 1]) * rng.uniform(1.2, 4.2)
        ox, oy = rng.uniform(0, N, 2)
        R = int(length * 1.15 + width * 1.3)
        gx, gy = np.meshgrid(np.arange(-R, R), np.arange(-R, R))
        dome, s, f = lock(gx.astype(np.float32), gy.astype(np.float32), length, width, start, curl, i)
        h = rng.uniform(0, 0.30) + dome * 0.46 + 0.20 * s + 0.035 * f * dome
        h = np.where(dome > 0, h, -1)
        ix, iy = (gx + int(ox)) % N, (gy + int(oy)) % N
        over = h > height[iy, ix]
        yy, xx = iy[over], ix[over]
        height[yy, xx] = h[over]
        tone[yy, xx] = (rng.uniform(-1, 1) * 0.6 + 0.40 * f)[over]
    lo, hi = np.percentile(height, 1), np.percentile(height, 99.7)
    height = np.clip((height - lo) / (hi - lo), 0, 1)
    # Soften: wool has no hard edges.
    F = np.fft.fft2(height); fx = np.fft.fftfreq(N); g = np.exp(-2 * (math.pi * 1.7) ** 2 * (fx[:, None] ** 2 + fx[None] ** 2))
    height = np.clip(np.real(np.fft.ifft2(F * g)), 0, 1)
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5
    scale = N * 0.07  # the locks stand 7% of the tile's width: 4.5 cm on 0.64 m
    # Encoded so that 0..1 covers a slope of -2.5..2.5.
    enc = lambda s: np.clip(0.5 + s * scale / 5.0, 0, 1)
    a = np.stack([enc(dx), enc(dy), height, np.clip(0.5 + 0.5 * tone, 0, 1)], -1)
    print("height mean %.3f, slope rms %.2f, tone mean %.3f" % (height.mean(), np.sqrt(((dx * scale) ** 2).mean()), a[..., 3].mean()))
    return (a * 255 + 0.5).astype(np.uint8)


def fringe(W=512, H=128):
    alpha = np.zeros((H, W)); tone = np.full((H, W), 0.5)
    gx, gy = np.meshgrid(np.arange(W, dtype=float), np.arange(H, dtype=float))
    for i in range(70):
        width = rng.uniform(8, 13); x0 = (i + rng.uniform(0, 1)) * W / 70
        length = rng.uniform(40, 108)
        for shift in (-W, 0, W):
            dome, s, f = lock(gx - x0 - shift, gy + 6, length, width, math.pi / 2 + 0.35 * math.sin(i * 2.4), (1 if i % 2 else -1) * (0.3 + 1.5 * ((i * 0.618) % 1)), i + 900)
            a = np.clip(dome * 1.6 + 0.12 * f, 0, 1) * (dome > 0)
            over = a > alpha
            alpha = np.maximum(alpha, a); tone = np.where(over, 0.5 + 0.35 * f, tone)
    alpha = np.maximum(alpha, np.clip((26 - gy) / 6, 0, 1))
    t = np.clip(tone, 0, 1)
    return (np.stack([t, t, t, alpha], -1) * 255 + 0.5).astype(np.uint8)


a = locks(); png(os.path.join(OUT, "FleeceLocks.png"), a)
b = fringe(); png(os.path.join(OUT, "FleeceFringe.png"), b)

"""The short dark hair of the sleeping sheep's face, tileable.

  FaceHair.png  512 x 512: hairs lying along u with their tips toward u = 0, each lapping over the
                next. R, G = slope of the surface along u, v (0.5 = flat), B = height, A = tone per hair.
  FaceFuzz.png  512 x 128: A = a strip of fine short hairs for the outline of the face and the
                rim of the ears, roots at the bottom; RGB = tone per hair.

Run: blender --background --factory-startup --python tools/blender/facehair.py -- <out folder>
"""
import math, os, struct, sys, zlib
import numpy as np

OUT = sys.argv[sys.argv.index("--") + 1]
rng = np.random.default_rng(41)


def png(path, a):
    a = np.clip(np.round(a * 255), 0, 255).astype(np.uint8); h, w, c = a.shape
    raw = np.concatenate([np.zeros((h, 1), np.uint8), a[::-1].reshape(h, w * c)], axis=1).tobytes()
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def waves(u, v, seed, top):
    """Smooth tileable noise, about -1..1."""
    r = np.random.default_rng(seed); s = 0.0
    for _ in range(7):
        a, b = r.integers(0, top, 2)
        s = s + np.sin(2 * math.pi * (a * u + (b + 1) * v) + r.uniform(0, 6.28))
    return s / 3.2


def hair(N=512, count=15000):
    height = np.full((N, N), -1.0); tone = np.zeros((N, N))
    for _ in range(count):
        u0, v0 = rng.uniform(0, 1, 2)
        length = N * rng.uniform(0.05, 0.13); half = rng.uniform(1.1, 2.4)
        # Hairs gather into wisps: neighbours lean the same way, and each tip is drawn to its wisp.
        lean = 0.17 * waves(u0, v0, 1, 3) + rng.normal(0, 0.10)
        wisp = v0 * 26.0 + 0.8 * waves(u0, v0, 2, 4)
        pull = (round(wisp) - wisp) / 26.0 * N * 0.55
        curl = rng.normal(0, 2.5)
        R = int(half + abs(lean) * length + abs(pull) + abs(curl) + 3)
        gu, gv = np.meshgrid(np.arange(0, int(length) + 1), np.arange(-R, R + 1))
        s = gu / length                                   # 0 root, 1 tip; the tip is toward u = 0
        mid = lean * gu + (pull + curl) * s * s
        w = half * np.clip(1.15 - s ** 2.5, 0.12, 1.0)
        q = (gv - mid) / w
        dome = np.sqrt(np.clip(1 - q * q, 0, 1))
        h = np.where(dome > 0, rng.uniform(0, 0.42) + 0.34 * dome + 0.24 * np.sin(np.minimum(s * 1.25, 1) * math.pi * 0.5), -1)
        iu, iv = (int(u0 * N) - gu) % N, (int(v0 * N) + gv) % N
        over = h > height[iv, iu]
        height[iv[over], iu[over]] = h[over]
        tone[iv[over], iu[over]] = rng.uniform(0, 1) * 0.75 + 0.25 * s[over]
    lo, hi = np.percentile(height, 1), np.percentile(height, 99.5)
    height = np.clip((height - lo) / (hi - lo), 0, 1)
    F = np.fft.fft2(height); f = np.fft.fftfreq(N); g = np.exp(-2 * (math.pi * 0.75) ** 2 * (f[:, None] ** 2 + f[None] ** 2))
    height = np.clip(np.real(np.fft.ifft2(F * g)), 0, 1)
    du = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5; dv = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5
    print("slopes", np.abs(du).mean(), np.abs(dv).mean(), "height", height.mean(), "tone", tone.mean())
    return np.stack([0.5 + du * 2.2, 0.5 + dv * 2.2, height, tone], axis=-1)


def fuzz(W=512, H=128, count=560):
    alpha = np.zeros((H, W)); tone = np.full((H, W), 0.35)
    y = np.arange(H, dtype=np.float64)
    for i in range(count):
        tall = H * min(0.97, rng.uniform(0.38, 0.80) + 0.16 * math.sin(i * 0.9)); x0 = rng.uniform(0, W)
        lean, curl = rng.normal(0.16, 0.16), rng.normal(0, 14)
        shade = rng.uniform(0.1, 1.0); w0 = rng.uniform(1.5, 2.6)
        for k in range(int(tall)):
            s = k / tall; mid = x0 + lean * k + curl * s * s; w = w0 * (1.0 - 0.72 * s ** 1.6)
            xs = np.arange(int(mid - w - 1), int(mid + w + 2))
            cover = np.clip(w + 0.5 - np.abs(xs - mid), 0, 1); ix = xs % W
            tone[k, ix] = tone[k, ix] * (1 - cover) + (shade * (0.55 + 0.45 * s)) * cover
            alpha[k, ix] = np.maximum(alpha[k, ix], cover)
    alpha[:8] = 1.0
    return np.stack([tone, tone, tone, alpha], axis=-1)


png(os.path.join(OUT, "FaceHair.png"), hair())
png(os.path.join(OUT, "FaceFuzz.png"), fuzz())

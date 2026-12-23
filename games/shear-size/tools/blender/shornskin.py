"""The shorn skin of the sheep, tileable (the pattern runs along u, the way the comb went).

  ShornSkin.png  1024 x 1024, 0.7 m: R, G = slope along u, v (0.5 = flat, 0..1 covers -2.5..2.5),
                 B = how much of the skin the stubble hides, A = tone (hair by hair, and the skin's grain).
                 No waves longer than a quarter of the tile, so it does not show as a grid from afar.
  ShornBroad.png 512 x 512, 11 m: R, G = slope of soft folds and of the comb's tracks (0..1 covers -0.5..0.5),
                 B = how pink the skin is (blotches and veins), A = which way the stubble of a track lies.

Run: blender --background --factory-startup --python tools/blender/shornskin.py -- <out folder>
"""
import math, os, struct, sys, zlib
import numpy as np

OUT = sys.argv[sys.argv.index("--") + 1]
rng = np.random.default_rng(41)


def png(path, a):
    h, w, c = a.shape
    raw = np.concatenate([np.zeros((h, 1), np.uint8), a[::-1].reshape(h, w * c)], axis=1).tobytes()
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def waves(N):
    f = np.fft.fftfreq(N) * N
    return f[None, :], f[:, None]  # cycles a tile along u, v


def noise(N, cu, cv):
    """Smooth periodic noise, about cu by cv lumps a tile; spread 1 about 0."""
    fu, fv = waves(N)
    g = np.exp(-0.5 * ((fu / cu) ** 2 + (fv / cv) ** 2)); g[0, 0] = 0
    a = np.real(np.fft.ifft2(np.fft.fft2(rng.standard_normal((N, N))) * g))
    return a / a.std()


def soften(a, px):
    fu, fv = waves(a.shape[0]); N = a.shape[0]
    return np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * (math.pi * px / N) ** 2 * (fu ** 2 + fv ** 2))))


def no_long_waves(a, least):
    fu, fv = waves(a.shape[0]); r = np.sqrt(fu ** 2 + fv ** 2)
    k = np.clip((r - least * 0.6) / (least * 0.8), 0, 1); k[0, 0] = 1
    return np.real(np.fft.ifft2(np.fft.fft2(a) * k))


def slopes(h, scale):
    return (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * scale, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * scale


byte = lambda *c: (np.clip(np.stack(c, -1), 0, 1) * 255 + 0.5).astype(np.uint8)


def skin(N=1024, metres=0.7, count=11500, rows=46):
    height = np.zeros((N, N)); tone = np.zeros((N, N))
    grain = noise(N, 60, 60) * 0.5 + noise(N, 20, 28) * 0.5
    px = N / metres
    for i in range(count):
        length, width = px * rng.uniform(0.016, 0.034), px * rng.uniform(0.0016, 0.0027)
        ang = rng.normal(0, 0.36); bend = rng.normal(0, 0.35)
        ou = rng.uniform(0, N)
        # The teeth of the comb: a little more hair on some lines than between them. Any more, and it is woven like canvas.
        row = rng.integers(rows)
        ov = (row + 0.5 + rng.normal(0, 0.62)) * N / rows + 5.0 * math.sin(ou / N * 2 * math.pi + row * 1.9)
        R = int(length * 0.55 + width + 3)
        gx, gy = np.meshgrid(np.arange(-R, R + 1), np.arange(-R, R + 1))
        s = np.clip((gx * math.cos(ang) + gy * math.sin(ang)) / length + 0.5, 0, 1)      # 0 root, 1 clipped tip
        cx = (s - 0.5) * length; cy = bend * length * 0.35 * (s - 0.5) ** 2
        x = gx * math.cos(ang) + gy * math.sin(ang) - cx; y = -gx * math.sin(ang) + gy * math.cos(ang) - cy
        d = np.sqrt(x * x + y * y) / (width * (1.1 - 0.35 * s))
        h = np.where(d < 1, np.sqrt(np.clip(1 - d * d, 0, 1)) * (0.45 + 0.35 * s) + 0.25 * rng.uniform(), 0)
        iy, ix = (gy + int(ov)) % N, (gx + int(ou)) % N
        over = h > height[iy, ix]
        height[iy[over], ix[over]] = h[over]
        tone[iy[over], ix[over]] = (rng.uniform(-1, 1) * 0.55 + (s - 0.55) * 0.9)[over]
    cover = soften(np.clip(height * 1.25, 0, 1), 0.8)
    tone = np.where(height > 0, tone, grain * 0.35)
    height = soften(height + grain * 0.03, 1.0)
    su, sv = slopes(height, 0.0045 * px)
    cover = no_long_waves(cover, 5); tone = no_long_waves(soften(tone, 0.7), 5)
    print("skin: cover mean %.3f, slope rms %.2f, tone mean %.3f" % (cover.mean(), np.sqrt((sv ** 2).mean()), tone.mean()))
    return byte(0.5 + su / 5, 0.5 + sv / 5, cover, 0.5 + 0.5 * (tone - tone.mean()))


def broad(N=512, metres=11.0, tracks=20):
    v, u = np.meshgrid(np.arange(N) / N, np.arange(N) / N, indexing="ij")
    # Tracks of the comb, side by side, never quite straight and not all as wide.
    at = v * tracks + 0.22 * noise(N, 1.6, 1.6) + 0.10 * noise(N, 5, 3)
    row = np.floor(at) % tracks; f = at - np.floor(at)
    lies = np.where(np.arange(tracks) % 2 == 0, 1.0, -1.0) * rng.uniform(0.45, 1.0, tracks)
    lean = soften(lies[row.astype(int)], 3.5)
    ridge = np.exp(-(np.minimum(f, 1 - f) / 0.075) ** 2) * np.clip(0.70 + 0.45 * noise(N, 7, 3), 0, 1.3)
    teeth = np.sin(2 * math.pi * 5 * at) * np.clip(0.6 + 0.4 * noise(N, 5, 12), 0, 1.2)  # what the comb left between, a hand apart
    # The skin lies in soft folds across the tracks, a few together, and dimples between.
    folds = 1.0 - np.abs(np.clip(noise(N, 5.5, 1.8), -2, 2)) ** 0.8
    lumps = noise(N, 3.0, 3.0)
    h = 0.013 * soften(folds, 3.0) * np.clip(0.55 + 0.5 * noise(N, 2, 2), 0.1, 1.2) + 0.034 * lumps + 0.011 * soften(ridge, 1.0) + 0.0016 * teeth
    su, sv = slopes(h, N / metres)
    blotch = 0.60 * noise(N, 4, 4) + 0.35 * noise(N, 11, 9) + 0.15 * noise(N, 30, 30)
    line = noise(N, 6, 4.5) + 0.10 * noise(N, 22, 22)
    veins = np.exp(-(line / 0.085) ** 2) * np.clip(noise(N, 2.4, 2.4) - 0.35, 0, 1)
    pink = 0.40 + 0.075 * blotch + 0.08 * soften(veins, 1.0) - 0.26 * ridge - 0.10 * teeth
    print("broad: pink mean %.3f, slope rms %.3f %.3f" % (pink.mean(), su.std(), sv.std()))
    return byte(0.5 + su, 0.5 + sv, pink, 0.5 + 0.5 * lean)


png(os.path.join(OUT, "ShornSkin.png"), skin())
png(os.path.join(OUT, "ShornBroad.png"), broad())

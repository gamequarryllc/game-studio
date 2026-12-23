"""Builds the giant sweater of the ending (Ending.cs) for Shear Size.

Run headless:  python3 sweater.py <out.bytes>

A taut knitted shell over the lying sheep's body, neck, left foreleg, tucked hind leg and
right knee, in world metres. It clears the full fleece everywhere (1.15 x the wool depth,
its lumps and the fringe cards), so nothing pokes through, shorn or not. Three openings,
each cut on a plane across the body so the edge is clean: the hem low round the rump (x = -87),
the neck (x = 78, short of the horns, which come down to the wool from x = 81) and the left cuff at the hoof's hair (x = 106). Each has a band of ribbing
behind it and ends in a rolled welt with real thickness (a tube): the roll collar is 4.5 m
through. Everywhere else the shell runs into the meadow, with a narrow border in the trim colour along the grass.

The knit itself is drawn by Sweater.shader from the mesh's UVs, in metres:
  u  across the stitches, round the girth (arc length from the spine),
  v  up the stitches, from the hem to the collar (arc length along the top line, so rows
     are flat rings round the body, the way a sweater is knitted in the round).
Vertex colour: R ribbing, G shade (hollows, the ground line, inside the openings),
B the rolled welts (trim colour), A the metres in from the shell's edge, 0.25 + d / 8: Sweater.shader cuts
it off there while it hangs in the air, and draws the border along it.

The file is not the meshbytes layout (that has no UVs or tangents). Little endian:
int32 vertexCount, int32 indexCount, then whole arrays: float32 positions (xyz, Unity
axes), normals (xyz), tangents (xyzw, +u), uvs (uv), uint8 colours (rgba), int32 indices.
"""
import math, struct, sys
import numpy as np

STEP = 1.0
X0, X1, Z0, Z1 = -94.0, 122.0, -66.0, 66.0
HEM_X, COLLAR_X, CUFF_X = -87.0, 78.0, 106.0
RIB = {"hem": 9.0, "collar": 9.0, "cuff": 7.0}       # metres of ribbing behind each opening
ROLL = {"hem": 1.7, "collar": 2.25, "cuff": 1.25}     # radius of each rolled welt

# ---------------------------------------------------------------- SheepShape.cs, ported

def smooth(t): return t * t * (3 - 2 * t)
def clamp01(t): return np.clip(t, 0.0, 1.0)
def gauss(x, z, cx, cz, sx, sz): return np.exp(-0.5 * (((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2))

def dome(x, z):
    r = np.sqrt((x / 90) ** 2 + (z / 60) ** 2)
    return np.where(r < 1, 34 * (1 - np.minimum(r, 1) ** 2.5), 0.0)

def body(x, z):
    d = dome(x, z)
    m = clamp01(d / 12)
    bumps = (5 * gauss(x, z, 42, 0, 20, 16) + 4 * gauss(x, z, -48, 20, 15, 15)
             + 4 * gauss(x, z, -48, -20, 15, 15) - 3 * gauss(x, z, 0, 0, 25, 20))
    haunch = 6 * gauss(x, z, -48, 38, 22, 14) * clamp01(d / 2)
    return np.where(d > 0, d + m * bumps + haunch, 0.0)

def neck(x, z):
    q = np.sqrt(((x - 80) / 24) ** 2 + ((z - 1) / 17) ** 2)
    return np.where(q < 1, 19 * (1 - np.minimum(q, 1) ** 2), 0.0)

def leg(x, z):
    half = 6 * (1 + (0.75 - 1) * clamp01((x - 106) / 5))
    dz = np.abs(z - 45) / half
    profile = 0.5 + 0.5 * np.cos(np.minimum(dz, 1) * math.pi)
    joints = 2 * np.exp(-(x - 84) ** 2 / 72) + np.exp(-(x - 104) ** 2 / 18)
    h = (5 + joints) * profile * smooth(clamp01((115 - x) / 6)) * smooth(clamp01((x - 59) / 6))
    return np.where((dz >= 1) | (x < 59) | (x > 115), 0.0, h)

def hind_cannon(x, z):
    ax, az, bx, bz = -50.0, 58.0, -18.0, 62.0
    abx, abz = bx - ax, bz - az
    t = clamp01(((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz))
    dist = np.hypot(x - (ax + abx * t), z - (az + abz * t)) / 3.5
    ends = smooth(clamp01(t * 6)) * smooth(clamp01((1 - t) * 4))
    return np.where(dist >= 1, 0.0, 4 * (0.5 + 0.5 * np.cos(np.minimum(dist, 1) * math.pi)) * np.maximum(ends, 0.35))

def smooth_max(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.maximum(a, b) + h * h * k * 0.25 * clamp01(np.minimum(a, b) / 2)

def knee(x, z):
    t = clamp01(((x - 60) * 30 + (z + 32) * -9) / 981.0)
    dist = np.minimum(np.hypot(x - (60 + 30 * t), z - (-32 - 9 * t)) / (11 - 3 * t), 1)
    return (5.6 + 1.2 * np.exp(-(t - 0.9) ** 2 / 0.035)) * (0.5 + 0.5 * np.cos(dist ** 2 * math.pi))

def skin(x, z):
    h = smooth_max(body(x, z), neck(x, z), 12)
    h = smooth_max(h, leg(x, z), 6)
    h = smooth_max(h, hind_cannon(x, z), 6)
    h = smooth_max(h, knee(x, z), 6)
    return np.maximum(0, h)

def body_depth(x, z):
    b, n = body(x, z), neck(x, z)
    ruff = smooth(clamp01((n - b) / 3 + 0.5))
    u, v = x / 90, z / 60
    r = np.sqrt(u * u + v * v)
    side = np.where(u > 0.45, 3.0 + (1.8 - 3.0) * smooth(clamp01((u - 0.45) / 0.3)),
                    np.where(u < -0.5, 3.0 + 0.6 * smooth(clamp01((-u - 0.5) / 0.3)), 3.0))
    top = np.where(u > 0.45, 4.8 + (2.4 - 4.8) * smooth(clamp01((u - 0.45) / 0.35)), 4.8)
    d = side + (top - side) * smooth(clamp01((0.62 - r) / 0.3))
    bib = smooth(clamp01((u - 0.7) / 0.2)) * smooth(clamp01((r - 0.75) / 0.15))
    d = np.where(u > 0.7, d + (0.9 - d) * bib, d)
    return d + (2.4 - d) * ruff

def wool_depth(x, z):
    """The region's wool depth before noise, lumps and the soft edge (RegionAt and BaseDepth)."""
    l, b, n = leg(x, z), body(x, z), neck(x, z)
    foreleg = (l > 0.05) & (l >= b)
    is_body = ~foreleg & ((b > 0) | (n > 0))
    other = ~foreleg & ~is_body & ((hind_cannon(x, z) > 0.05) | (knee(x, z) > 0.05))
    return np.where(is_body, body_depth(x, z), np.where(foreleg | other, np.where(other & (x > 0), 1.6, 0.4), 0.0))

# ---------------------------------------------------------------- the shell

def blur(a, sigma):
    """Gaussian blur on the grid, edges held."""
    r = int(sigma * 3 + 1)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2); k /= k.sum()
    p = np.pad(a, r, mode="edge")
    p = np.apply_along_axis(lambda m: np.convolve(m, k, mode="valid"), 0, p)
    return np.apply_along_axis(lambda m: np.convolve(m, k, mode="valid"), 1, p)

def collar_x(z):
    """Where the neck is cut. On the right it runs out forward, past the bent knee, which stays covered."""
    return COLLAR_X + 17.0 * smooth(clamp01((-20.0 - z) / 9.0))

def grow(a, r):
    out = a.copy()
    for dj in range(-r, r + 1):
        for di in range(-r, r + 1):
            if di * di + dj * dj <= r * r:
                out = np.maximum(out, np.roll(np.roll(a, dj, 0), di, 1))
    return out

def build():
    xs = np.arange(X0, X1 + 0.5 * STEP, STEP); zs = np.arange(Z0, Z1 + 0.5 * STEP, STEP)
    X, Z = np.meshgrid(xs, zs)                         # [j (z), i (x)]
    nz, nx = X.shape
    S = skin(X, Z)
    # Clear of the fleece at its deepest (+15%), both sizes of lump and the fringe cards.
    d = blur(grow(wool_depth(X, Z), 2), 2.0 / STEP)
    clear = 1.15 * d + np.minimum(0.22 * d, 1.1) + np.minimum(0.06 + 0.14 * d, 0.62) + 0.6
    edge = smooth(clamp01(S / 4))                      # the fleece tucks under the same way
    # The fleece at its fullest. The thin wool of the legs stands up at once at their edge.
    full = S + np.maximum((clear - 0.6) * edge, np.minimum(clear - 0.6, 1.1) * clamp01(S / 0.4))
    G = full + 1.0 * clamp01(S / 0.6)                 # and the fringe cards along the outline
    # Drape. It lies in soft swells over the wool, and where the body meets the meadow the
    # slack bunches into a roll or two that wander up and down.
    rng = np.random.default_rng(11)
    def cloud(sigma):
        a = blur(rng.standard_normal(S.shape), sigma / STEP)
        return (a - a.min()) / (a.max() - a.min())
    on_body = blur(((body(X, Z) > 0) | (neck(X, Z) > 0)).astype(float), 2.0 / STEP)
    G += 0.7 * cloud(5.0) * edge
    low = 4.0 + 3.0 * cloud(9.0)
    G += on_body * (2.0 * np.exp(-((S - low) / 1.6) ** 2) + 1.3 * cloud(7.0) * np.exp(-((S - low - 6.0) / 1.4) ** 2))
    # Its foot spreads a metre or two onto the grass, rounded, and the big shapes join
    # without creases.
    foot = blur(np.maximum(G, 0), 1.5 / STEP) - 0.45
    G = foot + (blur(G, 1.2 / STEP) - foot) * smooth(clamp01(S / 3.0))
    G = np.maximum(G, np.where(S > 0.05, full + 0.45, -9.0))
    G += (blur(G, 1.0 / STEP) - G) * smooth(clamp01(S / 2.0))
    G = np.maximum(G, np.where(S > 0.05, full + 0.3, -9.0))
    worst = np.where(S > 0.05, G - full, 9).min()
    print("least clearance over the fleece at its fullest: %.2f m" % worst)

    # The openings, as metres inside each cutting plane (negative: outside the sweater).
    zone_leg = Z > 30
    zone_neck = (Z <= 30) & (Z >= -20)
    zone_cut = (Z <= 30) & (Z >= -29)
    s_open = X - HEM_X
    s_open = np.where(zone_leg, np.minimum(s_open, CUFF_X - X), s_open)
    s_open = np.where(zone_cut, np.minimum(s_open, collar_x(Z) - X), s_open)
    inside = smooth(clamp01(s_open / STEP))
    Y = (S - 0.9) + (G - (S - 0.9)) * inside           # outside, the shell dives under the skin
    Y = np.where(s_open < -STEP, -0.9, Y)

    rib = np.zeros_like(X)
    rib = np.maximum(rib, 1 - smooth(clamp01((X - HEM_X - RIB["hem"]) / STEP + 0.5)))
    rib = np.maximum(rib, np.where(zone_leg, 1 - smooth(clamp01((CUFF_X - RIB["cuff"] - X) / STEP + 0.5)), 0))
    rib = np.maximum(rib, np.where(zone_cut, 1 - smooth(clamp01((collar_x(Z) - RIB["collar"] - X) / STEP + 0.5)), 0))

    # Shade: hollows (the armpit, behind the neck), the line along the grass, inside the openings.
    hollow = clamp01((blur(G, 4.0 / STEP) - G) / 2.5)
    shade = (1 - 0.55 * hollow) * (0.55 + 0.45 * smooth(clamp01(S / 3.0))) * (0.25 + 0.75 * inside)

    # How far in from the edge, by the slope of the foot where it runs into the grass.
    ey, ex = np.gradient(blur(G, 1.0 / STEP), STEP)
    rim = np.minimum(s_open, (G + 0.3) / np.clip(blur(np.hypot(ex, ey), 1.5 / STEP), 0.25, 3.0))
    rim = clamp01(0.25 + rim / 8.0)

    # v: arc length along the top line, from the hem. One value per x, so rows are flat rings.
    top = blur(np.max(np.where(zone_neck | (np.abs(Z) < 30), G, 0), axis=0)[None, :], 3.0 / STEP)[0]
    v_of_x = np.concatenate([[0], np.cumsum(np.hypot(STEP, np.diff(top)))])
    v_of_x -= np.interp(HEM_X, xs, v_of_x)
    V = np.broadcast_to(v_of_x[None, :], X.shape).copy()

    # u: arc length across, from the spine. Over bare ground it counts flat metres.
    covered = G > 0
    seg = np.where(covered[1:] | covered[:-1], np.hypot(STEP, np.diff(np.maximum(G, 0), axis=0)), STEP)
    U = np.concatenate([np.zeros((1, nx)), np.cumsum(seg, axis=0)], axis=0)
    j0 = int(round((0 - Z0) / STEP))
    U -= U[j0][None, :]
    # The sleeve is its own tube: its wales run straight down the leg, not wherever the
    # width of the chest beside it would send them. Blended in over the armpit.
    j45 = int(round((45 - Z0) / STEP)); i62 = int(round((62 - X0) / STEP))
    w = smooth(clamp01((X - 56) / 12)) * smooth(clamp01((Z - 30) / 8))
    U -= w * (U[j45][None, :] - U[j45, i62])

    gz, gx = np.gradient(Y, STEP)
    N = np.stack([-gx, np.ones_like(Y), -gz], -1); N /= np.linalg.norm(N, axis=-1, keepdims=True)
    T = np.stack([np.zeros_like(Y), gz, np.ones_like(Y)], -1); T /= np.linalg.norm(T, axis=-1, keepdims=True)

    keep = (Y > -0.45)
    pos, nrm, tan, uv, col, tris = [], [], [], [], [], []
    index = -np.ones((nz, nx), np.int64)
    cell = keep[:-1, :-1] | keep[1:, :-1] | keep[:-1, 1:] | keep[1:, 1:]
    used = np.zeros((nz, nx), bool)
    used[:-1, :-1] |= cell; used[1:, :-1] |= cell; used[:-1, 1:] |= cell; used[1:, 1:] |= cell
    jj, ii = np.nonzero(used)
    index[jj, ii] = np.arange(len(jj))
    pos = np.stack([X[jj, ii], Y[jj, ii], Z[jj, ii]], -1)
    nrm = N[jj, ii]; tan = T[jj, ii]
    uv = np.stack([U[jj, ii], V[jj, ii]], -1)
    col = np.stack([rib[jj, ii], shade[jj, ii], np.zeros(len(jj)), rim[jj, ii]], -1)
    cj, ci = np.nonzero(cell)
    a, b, c, e = index[cj, ci], index[cj, ci + 1], index[cj + 1, ci], index[cj + 1, ci + 1]
    tris = np.concatenate([np.stack([a, c, b], -1), np.stack([b, c, e], -1)])
    parts = [(pos, nrm, tan, uv, col, tris)]

    def column(x): return int(round((x - X0) / STEP))
    def roll(name, x, zmin, zmax, radius, around=14):
        """A rolled welt: a tube along the top of the shell where the plane x cuts it."""
        zz = np.arange(zmin, zmax + 0.01, 0.5)
        at = collar_x(zz) if name == "collar" else np.full_like(zz, x)
        back = at + (1 if name == "hem" else -1) * 2 * STEP
        j = np.clip(np.round((zz - Z0) / STEP).astype(int), 0, nz - 1); c = np.clip((back - X0) / STEP, 0, nx - 2); c0 = c.astype(int)
        g = G[j, c0] * (1 - (c - c0)) + G[j, c0 + 1] * (c - c0)
        on = g > 0.3
        k = np.nonzero(on)[0]
        zz, g, at = zz[k[0]:k[-1] + 1], g[k[0]:k[-1] + 1], at[k[0]:k[-1] + 1]
        path = np.stack([at, g - 0.62 * radius, zz], -1)
        # Run each end on into the ground.
        lead = path[0] + np.array([0, -2.5 * radius, -0.6 * radius]); tail = path[-1] + np.array([0, -2.5 * radius, 0.6 * radius])
        path = np.concatenate([lead[None], path, tail[None]])
        for _ in range(3):                             # round off the corners of the path
            path[1:-1] = 0.25 * path[:-2] + 0.5 * path[1:-1] + 0.25 * path[2:]
        tng = np.gradient(path, axis=0); tng /= np.linalg.norm(tng, axis=-1, keepdims=True)
        arc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=-1))])
        n1 = np.array([1.0, 0, 0])[None] - tng * tng[:, :1]; n1 /= np.linalg.norm(n1, axis=-1, keepdims=True)
        n2 = np.cross(tng, n1)
        th = np.linspace(0, 2 * math.pi, around + 1)
        out = np.cos(th)[None, :, None] * n1[:, None] + np.sin(th)[None, :, None] * n2[:, None]
        p = path[:, None] + radius * out
        t = tng[:, None].repeat(around + 1, 1)
        # Stitches run round the roll: u along the welt, v round it (cross(n, t) is -d/dtheta).
        tuv = np.stack([arc[:, None].repeat(around + 1, 1), -radius * th[None].repeat(len(path), 0)], -1)
        # Darker underneath and where it lies against the shell.
        low = 0.62 + 0.38 * clamp01(out[..., 1] * 0.8 + 0.6)
        tcol = np.stack([np.ones_like(low), low, np.ones_like(low), np.ones_like(low)], -1)
        m = around + 1
        q = (np.arange(len(path) - 1)[:, None] * m + np.arange(around)[None]).ravel()
        tt = np.concatenate([np.stack([q, q + 1, q + m], -1), np.stack([q + 1, q + m + 1, q + m], -1)])
        parts.append((p.reshape(-1, 3), out.reshape(-1, 3), t.reshape(-1, 3), tuv.reshape(-1, 2), tcol.reshape(-1, 4), tt))

    roll("hem", HEM_X, -40, 40, ROLL["hem"])
    roll("collar", COLLAR_X, -27, 30, ROLL["collar"], around=18)
    roll("cuff", CUFF_X, 36, 54, ROLL["cuff"], around=12)

    P, Nn, Tt, UV, C, I = [], [], [], [], [], []
    base = 0
    for p, n, t, u2, c, tr in parts:
        # Unity front faces: cross(b - a, c - a) along the normal.
        fn = np.cross(p[tr[:, 1]] - p[tr[:, 0]], p[tr[:, 2]] - p[tr[:, 0]])
        flip = (fn * n[tr[:, 0]]).sum(-1) < 0
        tr = np.where(flip[:, None], tr[:, [0, 2, 1]], tr)
        P.append(p); Nn.append(n); Tt.append(t); UV.append(u2); C.append(c); I.append(tr + base)
        base += len(p)
    P, Nn, Tt, UV, C, I = (np.concatenate(a) for a in (P, Nn, Tt, UV, C, I))
    info = {"v_at": lambda x: float(np.interp(x, xs, v_of_x)), "top": top, "xs": xs}
    return P, Nn, Tt, UV, C, I, info


def write(path, P, N, T, UV, C, I):
    tan4 = np.concatenate([T, np.ones((len(T), 1))], -1)
    with open(path, "wb") as f:
        f.write(struct.pack("<ii", len(P), I.size))
        for a in (P, N, tan4, UV): f.write(np.ascontiguousarray(a, "<f4").tobytes())
        f.write((np.clip(C, 0, 1) * 255 + 0.5).astype(np.uint8).tobytes())
        f.write(np.ascontiguousarray(I, "<i4").tobytes())


if __name__ == "__main__":
    P, N, T, UV, C, I, info = build()
    write(sys.argv[1], P, N, T, UV, C, I)
    print("sweater: %d vertices, %d triangles" % (len(P), len(I)))
    print("u %.1f..%.1f m, v %.1f..%.1f m" % (UV[:, 0].min(), UV[:, 0].max(), UV[:, 1].min(), UV[:, 1].max()))
    for name, x in (("end of hem rib", HEM_X + RIB["hem"]), ("yoke from", 44.0), ("yoke to", 66.0), ("collar rib from", COLLAR_X - RIB["collar"]), ("collar", COLLAR_X)):
        print("v at %s (x = %.0f): %.1f m" % (name, x, info["v_at"](x)))

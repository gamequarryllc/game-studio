"""The wool line round the hand press: the slatted elevator that carries fleece up into the
press, the press's moving follower, the small farm crane that lifts bales onto the lorry, the
greasy skid that came before it, and the sleeper platform where bales wait. For Materials/Prop
(wood grain 1).

Run headless:  blender --background --python woolline.py -- <out-dir>

Each file has its own local axes (metres, z up; Blender (X, Y, Z) = Unity (x, z, y)), because
the game places and moves the parts:
  Elevator       ground under the foot; +x the way the wool travels; the belt's surface runs
                 from BELT_A to BELT_B
  ElevatorSlat   its centre on the belt's surface; x along the travel, z up from the belt
  PressRam       middle of the block's underside; x and y as in press.py
  CraneBase      ground on the post's axis
  CraneJib       the same point; +x the way the jib points. Its slewing frame hangs down both
                 sides of the post to the lower collar and stays clear of it all the way round
  CraneTrolley   where the hoist rope leaves it, 0.13 below the jib's underside
  CraneHook      where the rope arrives; the bales' top is at z = -0.55, the slings reach -0.75
  Skid           ground end; the planks' upper face runs from (0, 0) to (2.3, 1.10)
  Dock           centre, on the ground
Timber, iron, bolts, paint wear and the baked occlusion are the press's own (press.py).
"""
import math, os, sys
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from campkit import Kit, tint, mix, grain, ground, clamp
from press import timber, rusty, bolt, rod, cord, lock, paint, n3, step, occlude, hidden
from press import RED, TIMBER, ROPE, WOOL, WOOL_GREASE

V = Vector
TAR = (0.215, 0.175, 0.14, 0.86)         # creosoted sleeper
OAK = (0.36, 0.30, 0.235, 0.9)           # sawn post and trestle, never painted
GREASE = (0.10, 0.082, 0.062, 0.34)
GREEN = (0.17, 0.245, 0.17, 0.62)        # engine enamel, faded
SLATE = (0.215, 0.255, 0.265, 0.68)      # the jib's old blue-grey
OCHRE = (0.45, 0.35, 0.13, 0.65)         # hook block and spreader, to be seen coming
TIN = (0.40, 0.405, 0.39, 0.55)
CANVAS = (0.145, 0.122, 0.095, 0.93)
STONE = (0.42, 0.41, 0.375, 0.93)
MUD = (0.20, 0.155, 0.105, 0.9)
DRIED = (0.36, 0.295, 0.21, 0.96)


# ---- shapes the press did not need --------------------------------------------------------------
def frame(a, b, up):
    x = (V(b) - V(a)).normalized(); u = V(up)
    y = u.cross(x)
    if y.length < 1e-3: y = V((0, 1, 0)).cross(x)
    y.normalize()
    return x, y, x.cross(y)


def metal(p, base=None, amount=0.0, seed=0.0):
    """Paint over iron: rust where it has broken through, in patches with a worn fringe."""
    if base is None: return rusty(p, 0.45 + amount)
    f = n3(p.x * 7.0 + seed, p.y * 7.0, p.z * 7.0) + 0.55 * n3(p.x * 23.0, p.y * 23.0 + seed, p.z * 23.0)
    c = tint(base, 1.0 + 0.28 * n3(p.x * 3.0, p.y * 3.0 + 5.0, p.z * 3.0 + seed) + 0.12 * n3(p.x * 50.0, p.y * 50.0, p.z * 50.0))
    return mix(c, rusty(p, 0.6), step(0.12, 0.34, f + amount))


def extrude(k, a, b, outline, up=(0, 0, 1), nl=1, col=None, base=None, amount=0.0, caps=True, edge=0.12):
    """A rolled section: outline (y, z), anticlockwise, run from a to b."""
    a, b = V(a), V(b); x, y, z = frame(a, b, up); n = len(outline); seed = k.rng.uniform(0, 40)
    col = col or (lambda p, i: metal(p, base, amount + k.rng.uniform(-0.05, edge), seed))
    verts = [a.lerp(b, l / nl) + y * o[0] + z * o[1] for l in range(nl + 1) for o in outline]
    cols = [col(p, i % n) for i, p in enumerate(verts)]
    k.add(verts, [(l * n + i, l * n + (i + 1) % n, (l + 1) * n + (i + 1) % n, (l + 1) * n + i) for l in range(nl) for i in range(n)], cols, False)
    if caps:
        tris = tessellate_polygon([[V((o[0], o[1], 0)) for o in outline]])
        for l, want in ((0, -1), (nl, 1)):
            ring = verts[l * n:l * n + n]; fs = []
            for t in tris:
                q = tuple(t); s = (ring[q[1]] - ring[q[0]]).cross(ring[q[2]] - ring[q[0]]).dot(x) * want
                fs.append(q if s > 0 else q[::-1])
            k.add(ring, fs, [tint(c, 0.85) for c in cols[l * n:l * n + n]], False)


def stick(k, a, b, w, h, painted=0.6, base=TIMBER, foot=0.0, nl=1, roll=None):
    """A lesser timber: four faces with the paint, the weather and the mud of the big ones, but
    no chamfer; the arris is only rubbed pale."""
    a, b = V(a), V(b); ax, y, z = frame(a, b, roll or (0, 0, 1)); L = (b - a).length; seed = k.rng.uniform(0, 60); tone = k.rng.uniform(0.85, 1.12)
    for n, t, hw, hh in ((z, y, w / 2, h / 2), (-z, -y, w / 2, h / 2), (y, -z, h / 2, w / 2), (-y, z, h / 2, w / 2)):
        verts, cols = [], []
        for l in range(nl + 1):
            for s in (-1, 1):
                p = a.lerp(b, l / nl) + n * hh + t * hw * s
                c = grain(base, L * l / nl, s * hw * 3.0 + hh, seed, 0.8)
                if painted > 0: c = mix(c, tint(RED, 0.8 + 0.3 * n3(l * 1.7, s, seed)), clamp(painted - 0.3 * max(0.0, n.z) - 0.25 * (l in (0, nl)) + 0.5 * n3(l * 2.1, s * 1.3 + hh, seed)))
                c = tint(c, tone * (1.1 if n.z > 0.5 else 0.95))
                verts.append(p); cols.append(ground(c, p.z, n3(p.x * 4.0, p.y * 4.0, seed), foot) if foot else c)
        k.add(verts, [(l * 2, l * 2 + 1, l * 2 + 3, l * 2 + 2) for l in range(nl)] if t.cross(ax).dot(n) > 0 else [(l * 2 + 1, l * 2, l * 2 + 2, l * 2 + 3) for l in range(nl)], cols, False)
    for e, d in ((a, -ax), (b, ax)):                                         # the sawn ends
        v = [e + y * w / 2 * i + z * h / 2 * j for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        c = [tint(base, 0.6 * k.rng.uniform(0.8, 1.1)) for _ in v]
        k.add(v, [(0, 1, 2, 3) if d.dot(ax) > 0 else (3, 2, 1, 0)], [ground(q, p.z, 0.0, foot) if foot else q for p, q in zip(v, c)], False)


def rivet(k, p, N, size=0.012, amount=0.5):
    """A small bolt or rivet head as it reads from two paces: a low four-sided boss."""
    p, N = V(p), V(N).normalized(); u = N.orthogonal().normalized(); w = N.cross(u); t = k.rng.uniform(0, 1.5)
    v = [p + (u * math.cos(t + math.pi / 2 * i) + w * math.sin(t + math.pi / 2 * i)) * size * 1.15 for i in range(4)] + [p + N * size * 0.8]
    k.add(v, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], [tint(rusty(q, amount), 0.7 if i < 4 else 1.25) for i, q in enumerate(v)], False)


def bar(k, a, b, w, t, N, base=None, amount=0.0, nl=1):
    """Flat iron lying on something, its face toward N: the back is never seen."""
    a, b, N = V(a), V(b), V(N).normalized(); x = (b - a).normalized(); s = N.cross(x).normalized(); N = x.cross(s); n = nl + 1
    verts = [a.lerp(b, l / nl) + s * w / 2 * q + N * t / 2 * h for q, h in ((-1, -1), (-1, 1), (1, 1), (1, -1)) for l in range(n)]
    cols = [metal(p, base, amount + k.rng.uniform(-0.06, 0.12)) for p in verts]
    k.add(verts, [(q * n + l, q * n + l + 1, q * n + n + l + 1, q * n + n + l) for q in range(3) for l in range(nl)] +
          [(0, n, 2 * n, 3 * n), (3 * n + nl, 2 * n + nl, n + nl, nl)], cols, False)


def rect(w, h): return [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]


def angle(w, t=0.006, sy=1, sz=1):
    """Angle iron with its corner at (0, 0) and its legs toward sy, sz."""
    o = [(y * sy, z * sz) for y, z in ((0, 0), (w, 0), (w, t), (t, t), (t, w), (0, w))]
    return o if sy * sz > 0 else o[::-1]


def flat(k, a, b, w, t, up, **q): extrude(k, a, b, rect(w, t), up, **q)


def plate(k, pts, normal, t, base=None, amount=0.0):
    """Sheet iron of any outline, seen from both sides."""
    N = V(normal).normalized(); pts = [V(p) for p in pts]
    area = sum(((pts[i] - pts[0]).cross(pts[i + 1] - pts[0]) for i in range(1, len(pts) - 1)), V((0, 0, 0)))
    if area.dot(N) < 0: pts.reverse()
    n = len(pts); u = N.orthogonal().normalized(); w = N.cross(u)
    verts = [p + N * t / 2 for p in pts] + [p - N * t / 2 for p in pts]
    fs = []
    for q in tessellate_polygon([[V((p.dot(u), p.dot(w), 0)) for p in pts]]):
        q = tuple(q)
        if (pts[q[1]] - pts[q[0]]).cross(pts[q[2]] - pts[q[0]]).dot(N) < 0: q = q[::-1]
        fs += [q, tuple(i + n for i in q[::-1])]
    fs += [(n + i, n + (i + 1) % n, (i + 1) % n, i) for i in range(n)]
    k.add(verts, fs, [metal(p, base, amount + k.rng.uniform(-0.1, 0.15)) for p in verts], False)


def panel(k, c00, c10, c11, c01, t, n=2, nl=3, wear=0.0, sun=0.4, gap=0.004, back=True):
    """Painted boards filling a four-cornered side: they run c00 to c10 and lie one above the
    other toward c01. The outside is where (c10 - c00) x (c01 - c00) points."""
    c00, c10, c11, c01 = map(V, (c00, c10, c11, c01))
    N = ((c10 - c00).cross(c01 - c00).normalized() + (c01 - c11).cross(c10 - c11).normalized()).normalized()
    H = ((c01 - c00).length + (c11 - c10).length) / 2; L = (c10 - c00).length
    at = lambda u, v: c00.lerp(c10, u).lerp(c01.lerp(c11, u), v)
    for i in range(n):
        seed = k.rng.uniform(0, 60); g = gap / H; tone = k.rng.uniform(0.84, 1.14); off = k.rng.uniform(-0.002, 0.002)
        v0, v1 = i / n + g, (i + 1) / n - g
        vs = (v0, (v0 + v1) / 2, v1); W = []; C = []
        for d in (0.0, -t):
            for v in vs:
                for l in range(nl + 1):
                    w = wear + (0.13 if v != vs[1] else 0.0) + (0.22 if i == n - 1 and v == v1 else 0.0) + (0.12 if d else 0.0) + (0.1 if l in (0, nl) else 0.0)
                    c = paint(v * H, l / nl * L, seed, sun, w)
                    if d: c = mix(c, WOOL_GREASE, 0.25)
                    W.append(at(l / nl, v) + N * (d + off)); C.append(tint(c, tone))
        m = nl + 1; r = 3 * m
        fs = [(j * m + l, j * m + l + 1, (j + 1) * m + l + 1, (j + 1) * m + l) for j in range(2) for l in range(nl)]
        if back: fs += [tuple(r + q for q in f[::-1]) for f in fs]
        k.add(W, fs, C, False)
        E = [tint(mix(c, TIMBER, 0.55), 0.85) for c in C]                    # sawn edges
        k.add(W, [(2 * m + l, 2 * m + l + 1, r + 2 * m + l + 1, r + 2 * m + l) for l in range(nl)] +
              [(l + 1, l, r + l, r + l + 1) for l in range(nl)] +
              [(0, 2 * m, r + 2 * m, r), (2 * m + nl, nl, r + nl, r + 2 * m + nl)], E, False)


def cast(k, c, size, bevel, base, amount=0.0, top=1.0):
    """A cast lump: a box with every upright and level edge taken off."""
    c = V(c); hx, hy, h = size[0] / 2, size[1] / 2, size[2]
    rings = []
    for z, inset in ((0.0, bevel * 0.4), (bevel, 0.0), (h - bevel, 0.0), (h, bevel)):
        s = 1.0 + (top - 1.0) * z / h; x, y, b = hx * s - inset, hy * s - inset, bevel
        rings += [V((px, py, z)) + c for px, py in ((x, -y + b), (x, y - b), (x - b, y), (-x + b, y), (-x, y - b), (-x, -y + b), (-x + b, -y), (x - b, -y))]
    cols = [metal(p, base, amount + (0.12 if 8 <= i < 24 and i % 2 else 0.0)) for i, p in enumerate(rings)]
    k.add(rings, [(l * 8 + i, l * 8 + (i + 1) % 8, l * 8 + 8 + (i + 1) % 8, l * 8 + 8 + i) for l in range(3) for i in range(8)] + [(24, 24 + i, 25 + i) for i in range(1, 7)], cols, False)


def turned(k, a, b, profile, sides=10, base=None, amount=0.0, smooth=False, col=None):
    """A lathed part about the line a-b: profile of (radius, 0..1 along it)."""
    a, b = V(a), V(b); d = b - a
    m = d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    f = col or (lambda i, j: metal(a + d * profile[i][1] + V((j * 0.031, j * 0.017, profile[i][0])), base, amount))
    k.lathe([(r, t * d.length) for r, t in profile], a, sides, f, smooth, m)


def disc(r): return [(0.0, 0), (r, 0), (r, 1), (0.0, 1)]


def stone(k, p, r, seed, rings=4):
    rnd = k.rng; tone = rnd.uniform(0.72, 1.18); warm = rnd.uniform(0, 0.4)
    def col(i, j):
        c = tint(mix(STONE, (0.40, 0.34, 0.25, 0.93), warm), tone * (0.8 + 0.09 * i + 0.25 * n3(i * 0.9, j * 1.3, seed)))
        return mix(c, (0.38, 0.40, 0.22, 0.95), 0.5 * clamp(2.0 * n3(i * 0.6 + 4.0, j * 0.8, seed)))
    k.blob(p, (r * rnd.uniform(0.95, 1.3), r * rnd.uniform(0.8, 1.05), r * rnd.uniform(0.62, 0.85)), col, (rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), rnd.uniform(0, 6)), 6, rings, 0.15, False, seed)


def rawwood(k, a, b, w, h, base=OAK, foot=0.0, **q):
    q.setdefault("scars", 1.5); q.setdefault("dusty", 0.25)
    timber(k, a, b, w, h, -3.0, base=base, foot=foot, **q)


def open_below(k, t0):
    """Drops the faces laid on the ground or on another timber, that nobody can see."""
    def down(t): a, b, c = (V(k.P[i]) for i in t); return (b - a).cross(c - a).normalized().z < -0.9
    k.T[t0:] = [t for t in k.T[t0:] if not down(t)]


def streak(k, pts, col):
    """A stain or a clod trodden flat: a ragged facet just proud of what it lies on."""
    k.add(pts, [(0, i, i + 1) for i in range(1, len(pts) - 1)], [tint(col, k.rng.uniform(0.75, 1.2)) for _ in pts], False)


def links(k, a, b, w=0.017, pitch=0.034):
    """Chain seen from a few paces: flat links, each a quarter turn from the last."""
    a, b = V(a), V(b); n = max(2, round((b - a).length / pitch)); x, y, z = frame(a, b, (1, 0.2, 0.1))
    for q in range(n):
        c = a.lerp(b, (q + 0.5) / n); l = (b - a).length / n * 0.66
        s, t = (y, z) if q % 2 else (z, -y)
        v = [c - x * l, c + s * w * 0.62, c + x * l, c - s * w * 0.62, c + t * 0.0055, c - t * 0.0055]
        k.add(v, [(1, 0, 4), (2, 1, 4), (3, 2, 4), (0, 3, 4), (0, 1, 5), (1, 2, 5), (2, 3, 5), (3, 0, 5)],
              [tint(rusty(p, 0.4), 0.55 if i > 3 else 1.15) for i, p in enumerate(v)], False)


# ---- the elevator ---------------------------------------------------------------------------------
BELT_A, BELT_B = V((0.15, 0, 0.42)), V((2.62, 0, 2.02))
RUN = (BELT_B - BELT_A).length
ALONG = (BELT_B - BELT_A).normalized()
OUT = V((-ALONG.z, 0, ALONG.x))
DRUM = 0.05


def B(s, y, h): return BELT_A + ALONG * s + OUT * h + V((0, y, 0))


def belt(k):
    """The canvas band, both runs and round both drums, one closed strip."""
    path = [(B(RUN * i / 16, 0, 0), OUT) for i in range(17)]
    c1, c0 = B(RUN, 0, -DRUM), B(0, 0, -DRUM)
    for q in range(1, 5): a = math.pi * q / 5; d = OUT * math.cos(a) + ALONG * math.sin(a); path.append((c1 + d * DRUM, d))
    for i in range(9): s = 1 - i / 8; path.append((B(RUN * s, 0, -2 * DRUM - 0.012 * math.sin(math.pi * s)), -OUT))
    for q in range(1, 5): a = math.pi * q / 5; d = -OUT * math.cos(a) - ALONG * math.sin(a); path.append((c0 + d * DRUM, d))
    ys = (-0.212, -0.15, 0.0, 0.15, 0.212); m, n = len(ys), len(path); W, N, C, T = [], [], [], []
    for i, (p, nn) in enumerate(path):
        for j, y in enumerate(ys):
            W.append(p + V((0, y, 0))); N.append(nn)
            c = tint(CANVAS, 1.0 + 0.45 * n3(i * 0.7, y * 9.0, 3.0) + 0.18 * (-1) ** i)
            c = mix(c, WOOL_GREASE, clamp(0.10 + 0.5 * n3(i * 0.45, y * 6.0, 9.0)) * (0.9 if j in (1, 2, 3) else 0.3))   # polished by greasy wool
            C.append(tint(c, 0.72) if j in (0, 4) else c)
    for i in range(n):
        for j in range(m - 1):
            a, b, c, d = i * m + j, ((i + 1) % n) * m + j, ((i + 1) % n) * m + j + 1, i * m + j + 1
            T += [(a, b, c), (a, c, d)]
    k.raw(W, T, N, C)
    for s in (0.0, RUN):
        c = B(s, 0, -DRUM)
        turned(k, c - V((0, 0.226, 0)), c + V((0, 0.226, 0)), disc(DRUM - 0.004), 8, None, -0.15)


def wheel(k, c, R):
    """A light spoked implement wheel, a finger's depth of mud still on the rim."""
    c = V(c); w = 0.034; A = V((0, 1, 0))
    m = Matrix.Rotation(-math.pi / 2, 4, "X")
    def col(i, j):
        t = 2 * math.pi * j / 20
        return ground(mix(rusty(c + V((R * math.cos(t), i * 0.01, R * math.sin(t))), 0.55), MUD, 0.25), c.z - R * math.sin(t), 0.3, 1.0)
    k.lathe([(R - 0.011, w), (R - 0.011, -w), (R, -w), (R, w), (R - 0.011, w)], c, 20, col, False, m)
    turned(k, c - A * 0.055, c + A * 0.055, [(0.0, 0), (0.036, 0), (0.036, 1), (0.0, 1)], 7, None, 0.1)
    for q in range(10):
        a = 2 * math.pi * q / 10 + 0.1; d = V((math.cos(a), 0, math.sin(a)))
        rod(k, [c + d * 0.03 + A * (0.04 if q % 2 else -0.04), c + d * (R - 0.006)], 0.0085, 0.5, 3, caps=False)


def engine(k):
    """A little hooded petrol engine on two bearers, and the guard over its belt."""
    x, y = 0.82, 0.62
    for bx in (0.66, 0.98): stick(k, (bx, -0.335, 0.332), (bx, 0.80, 0.332), 0.062, 0.052, 0.45, nl=4)
    cast(k, (x, y, 0.358), (0.36, 0.25, 0.115), 0.016, GREEN, 0.0)
    for sx in (-1, 1):
        for sy in (-1, 1): rivet(k, (x + sx * 0.16, y + sy * 0.137, 0.358), (0, 0, 1), 0.016)
    # The hood: bent tin, louvred down both sides, its ends closed with gauze.
    hw, z0 = 0.15, 0.473
    arch = [(-hw, 0.0), (hw, 0.0), (hw, 0.185)] + [(hw - 0.05 + 0.05 * math.cos(a), 0.185 + 0.05 * math.sin(a)) for a in (0.52, 1.05)] + [(hw - 0.05, 0.245), (0, 0.258), (-hw + 0.05, 0.245)] + [(-hw + 0.05 + 0.05 * math.cos(a), 0.185 + 0.05 * math.sin(a)) for a in (2.09, 2.62)] + [(-hw, 0.185)]
    X0, X1 = x - 0.215, x + 0.215
    extrude(k, (X0, y, z0), (X1, y, z0), arch, nl=4, base=GREEN, amount=-0.02)
    for sx, xx in ((-1, X0 - 0.003), (1, X1 + 0.003)):
        g = [V((xx, y + a * 0.82, z0 + 0.02 + b * 0.82)) for a, b in arch]
        if sx < 0: g.reverse()
        streak(k, g, (0.075, 0.075, 0.068, 0.7))
        for zz in (0.07, 0.13, 0.19): bar(k, (xx + sx * 0.003, y - 0.125, z0 + zz), (xx + sx * 0.003, y + 0.125, z0 + zz), 0.010, 0.004, (sx, 0, 0), base=GREEN)
    for q in range(6):
        lx = X0 + 0.055 + q * 0.064
        for s in (1, -1):
            v = [V((lx + u, y + s * (hw + 0.002), z0 + h)) for u, h in ((0, 0.05), (0.034, 0.05), (0.034, 0.155), (0, 0.155))]
            w = [v[0], v[1] + V((0, s * 0.012, 0)), v[2] + V((0, s * 0.012, 0)), v[3]]
            f = (3, 2, 1, 0) if s > 0 else (0, 1, 2, 3); lip = metal(v[1], tint(GREEN, 1.25), 0.05)
            k.add(w, [f], [tint(GREEN, 0.3), lip, lip, tint(GREEN, 0.3)], False)
            k.add([v[1], v[2], w[2], w[1]], [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], tint(GREEN, 0.4), False)
    turned(k, (x - 0.09, y, z0 + 0.25), (x - 0.09, y, z0 + 0.285), [(0.026, 0), (0.028, 0.6), (0.022, 1), (0, 1)], 8, TIN)
    px = X1 - 0.05
    rod(k, [(px, y - 0.05, z0 + 0.24), (px, y - 0.05, z0 + 0.36), (px + 0.02, y - 0.05, z0 + 0.42), (px + 0.075, y - 0.05, z0 + 0.45)], 0.017, 0.75, 6)
    turned(k, (px, y - 0.05, z0 + 0.27), (px, y - 0.05, z0 + 0.35), disc(0.036), 8, None, 0.35)
    # Flywheel with its starting groove, on the side away from the belt.
    f = V((x, y + 0.125, 0.455))
    rod(k, [f, f + V((0, 0.10, 0))], 0.017, 0.2, 6)
    turned(k, f + V((0, 0.045, 0)), f + V((0, 0.090, 0)), [(0.105, 0), (0.105, 1), (0.082, 1), (0.075, 0.6), (0.0, 0.6)], 12, None, -0.1)
    # Guard: a tin case round engine pulley and foot drum, and the shafts that enter it.
    a, b, ra, rb = B(0, 0, -DRUM), V((x, 0, 0.455)), 0.095, 0.078
    d = (b - a).normalized(); up = V((-d.z, 0, d.x)); ring = []
    for q in range(7): t = math.pi / 2 + math.pi * q / 6; ring.append(a + (d * math.cos(t) + up * math.sin(t)) * ra)
    for q in range(7): t = -math.pi / 2 + math.pi * q / 6; ring.append(b + (d * math.cos(t) + up * math.sin(t)) * rb)
    n = len(ring); y0, y1 = 0.338, 0.402
    c1 = [metal(p, tint(RED, 1.1), 0.03 + k.rng.uniform(-0.1, 0.1)) for p in ring]
    outer = [p + V((0, y1, 0)) for p in ring]; inner = [p + V((0, y0, 0)) for p in ring]
    # The ring runs anticlockwise seen from -y.
    k.add(outer + inner, [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)], [tint(c, 0.9) for c in c1] * 2, False)
    k.add(outer, [(n - 1 - i, n - 2 - i, i + 1, i) for i in range(n // 2 - 1)], c1, False)
    k.add(inner, [(i, i + 1, n - 2 - i, n - 1 - i) for i in range(n // 2 - 1)], [tint(c, 0.6) for c in c1], False)
    bar(k, a.lerp(b, 0.14) + V((0, y1 + 0.003, 0)), a.lerp(b, 0.90) + V((0, y1 + 0.003, 0)), 0.022, 0.006, (0, 1, 0), base=RED, nl=2)
    for p in (a, b): bolt(k, p + V((0, y1, 0)), (0, 1, 0), 0.016, 0.03)
    rod(k, [a + V((0, 0.24, 0)), a + V((0, y0 + 0.01, 0))], 0.016, 0.2, 6)
    rod(k, [b + V((0, y0 + 0.01, 0)), b + V((0, y - 0.12, 0))], 0.016, 0.2, 6)


def elevator():
    k = Kit(seed=61); k.place(); rnd = k.rng
    belt(k)
    # The trough: two boards a side, angle-iron stringers under them, straps across the joint.
    for s in (-1, 1):
        y = s * 0.2425
        timber(k, B(-0.02, y, 0.066), B(RUN - 0.10, y, 0.066), 0.025, 0.124, 0.56, nl=8, bevel=0.005, foot=0, scars=9)
        stick(k, B(-0.02, y, -0.057), B(RUN - 0.10, y, -0.057), 0.025, 0.124, 0.66, nl=14, roll=OUT)
        extrude(k, B(-0.03, s * 0.257, -0.128), B(RUN - 0.08, s * 0.257, -0.128), angle(0.046, 0.006, s, 1), OUT, 5, amount=0.05)
        for q in range(6):
            a = 0.16 + (RUN - 0.46) * q / 5
            bar(k, B(a, s * 0.258, -0.12), B(a, s * 0.258, 0.115), 0.030, 0.006, (0, s, 0), amount=0.05)
            for h in (-0.03, 0.085): rivet(k, B(a, s * 0.261, h), (0, s, 0), 0.0105)
    for q in range(5):                                                       # ties below the return run
        a = 0.30 + (RUN - 0.62) * q / 4
        extrude(k, B(a, -0.30, -0.165), B(a, 0.30, -0.165), angle(0.036, 0.005), OUT, 1, amount=0.1)
    for q in range(4):                                                       # lacing between them
        a = 0.30 + (RUN - 0.62) * q / 4; f = 1 if q % 2 else -1
        rod(k, [B(a, -0.27 * f, -0.170), B(a + (RUN - 0.62) / 4, 0.27 * f, -0.170)], 0.006, 0.5, 4, caps=False)
    # Head: iron cheeks carry the top drum, a tin lip turns the wool down into the press.
    H = B(RUN, 0, -DRUM); lip0, lip1 = B(RUN - 0.10, 0, -0.165), V((2.70, 0, 1.735))
    for s in (-1, 1):
        y = s * 0.262
        plate(k, [B(RUN - 0.26, y, 0.075), B(RUN - 0.05, y, 0.075), V((2.700, y, 2.030)), V((2.712, y, 1.95)), lip1 + V((0, y, 0)), lip0 + V((0, y, 0)), B(RUN - 0.26, y, -0.12)], (0, 1, 0), 0.006, TIN, 0.02)
        turned(k, H + V((0, s * 0.265, 0)), H + V((0, s * 0.305, 0)), [(0.032, 0), (0.026, 1), (0, 1)], 8)
        bolt(k, H + V((0, s * 0.300, 0)), (0, s, 0), 0.013)
        flat(k, H + V((0, s * 0.268, 0)) - ALONG * 0.25, H + V((0, s * 0.268, 0)), 0.030, 0.007, (0, s, 0))      # the belt's tightener
        rod(k, [H + V((0, s * 0.28, 0)) - ALONG * 0.30, H + V((0, s * 0.28, 0)) - ALONG * 0.02], 0.007, 0.35, 4)
        for h in (0.045, -0.085): rivet(k, B(RUN - 0.215, s * 0.266, h), (0, s, 0), 0.012)
    plate(k, [lip0 + V((0, -0.26, 0)), lip0 + V((0, 0.26, 0)), lip1 + V((0, 0.25, 0)), lip1 + V((0, -0.25, 0))], (0.8, 0, 0.6), 0.004, TIN, -0.05)
    rod(k, [lip1 + V((0, -0.262, 0)), lip1 + V((0, 0.262, 0))], 0.007, 0.3, 4)

    # Undercarriage: runners, posts, low side rails out to the axle, raking legs up to the trough.
    AX = V((1.45, 0, 0.32)); L1, L2 = B(1.16, 0, -0.108), B(2.02, 0, -0.108)
    for s in (-1, 1):
        y = s * 0.30
        t0 = len(k.T); timber(k, (-0.52, y, 0.029), (0.36, y, 0.029), 0.09, 0.086, 0.1, nl=3, bevel=0.012, foot=1.0, scars=3); open_below(k, t0)
        timber(k, (-0.45, y, 0.268), (1.55, y, 0.268), 0.050, 0.074, 0.6, nl=4, foot=0.6, scars=4)
        stick(k, (-0.36, y - s * 0.006, 0.06), (-0.36, y - s * 0.006, 0.455), 0.055, 0.05, 0.7, foot=1.0, nl=3)
        stick(k, (0.115, y - s * 0.004, 0.06), (0.115, y - s * 0.004, 0.39), 0.055, 0.05, 0.7, foot=1.0, nl=3)
        for x in (-0.36, 0.115): bolt(k, (x, y + s * 0.0275, 0.268), (0, s, 0), 0.014, 0.024)
        for top, dx in ((L1, -0.02), (L2, 0.02)):                            # angle-iron legs
            top = top + V((0, s * 0.309, 0)); foot = AX + V((dx, s * 0.331, -0.03))
            extrude(k, foot, top, angle(0.040, 0.006, s, 1), (0, s, 0), 2, amount=0.05)
            bolt(k, top - (top - foot).normalized() * 0.03 + V((0, s * 0.008, 0)), (0, s, 0), 0.013)
        a, b = AX.lerp(L1, 0.55), AX.lerp(L2, 0.40)
        flat(k, a + V((0, s * 0.322, 0)), b + V((0, s * 0.322, 0)), 0.030, 0.006, (0, s, 0), amount=0.1)
        for p in (a, b): rivet(k, p + V((0, s * 0.324, 0)), (0, s, 0), 0.013)
        rod(k, [AX + V((-0.04, y, -0.055)), AX + V((-0.035, y, 0.02)), AX + V((0.035, y, 0.02)), AX + V((0.04, y, -0.055))], 0.007, 0.4, 4)  # U-bolt
        wheel(k, (AX.x, s * 0.435, AX.z), 0.32)
        bolt(k, (AX.x, s * 0.492, AX.z), (0, s, 0), 0.018)
        cast(k, B(0, s * 0.268, -DRUM) + V((0, 0, -0.045)), (0.10, 0.03, 0.085), 0.008, None, 0.0)     # the foot drum's bearing
    rod(k, [AX + V((0, -0.49, 0)), AX + V((0, 0.49, 0))], 0.017, 0.35, 6)
    q0, q1 = AX.lerp(L2, 0.12), AX.lerp(L2, 0.88)
    for f in (-1, 1): rod(k, [q0 + V((0, -0.31 * f, 0)), q1 + V((0, 0.31 * f, 0))], 0.0065, 0.5, 4, caps=False)   # sway braces
    stick(k, (-0.36, -0.33, 0.105), (-0.36, 0.33, 0.105), 0.05, 0.05, 0.5, foot=1.0, nl=2)

    # The hopper tray: a floor that slopes to the belt, sides splayed to catch an armful.
    F0, F1 = -0.42, 0.122
    zf = lambda x: 0.505 + (0.408 - 0.505) * (x - F0) / (F1 - F0)
    panel(k, (F0, -0.245, zf(F0)), (F1, -0.245, zf(F1)), (F1, 0.245, zf(F1)), (F0, 0.245, zf(F0)), 0.02, 3, 3, 0.18, 0.2)
    for x in (-0.36, 0.09): stick(k, (x, -0.335, zf(x) - 0.042), (x, 0.335, zf(x) - 0.042), 0.045, 0.04, 0.6, nl=2)
    ty, bz = 0.42, 0.77
    J = V((0.075, ty, 0.80)); K1 = B(0.66, 0.257, 0.122); K2 = B(0.60, 0.345, 0.285)
    for s in (-1, 1):
        P = lambda p: V((p[0], p[1] * s, p[2]))
        for quad in ([(F0, 0.247, zf(F0)), (F1, 0.247, zf(F1)), J, (F0 - 0.11, ty, bz)], [B(-0.02, 0.257, 0.11), K1, K2, J]):
            q = [P(p) for p in quad]
            if s > 0: q = [q[1], q[0], q[3], q[2]]                           # the outside faces out
            panel(k, *q, 0.019, 2, 4, 0.15, 0.6 if s < 0 else 0.4)
        for a, b in (((F1 - 0.01, 0.252, zf(F1)), J + V((0, 0.004, 0))), ((F0, 0.252, zf(F0)), (F0 - 0.11, ty + 0.004, bz)), (K1, K2)):
            a, b = P(a), P(b); flat(k, a, b, 0.034, 0.006, (0, s, -0.6), amount=0.1)
            for t in (0.25, 0.75): rivet(k, a.lerp(b, t) + V((0, s * 0.004, -0.002)), (0, s, -0.6), 0.012)
        rod(k, [P((-0.36, 0.33, 0.30)), P((-0.30, 0.375, 0.62))], 0.009, 0.4, 5)     # stay to the runner post
    panel(k, (F0, 0.247, zf(F0)), (F0, -0.247, zf(F0)), (F0 - 0.11, -ty, bz), (F0 - 0.11, ty, bz), 0.019, 2, 5, 0.12, 0.8)
    engine(k)
    # Wool caught on splinters and in the joints.
    for p, n, d in ((B(0.655, -0.262, 0.13), (0, -1, 0.2), (0.1, 0, -1)), (B(0.655, -0.262, 0.12), (0, -1, 0.2), (-0.4, 0, -1)), ((F0 - 0.105, 0.10, bz), (-1, 0, 0.3), (0, 0.2, -1)), ((F0 - 0.105, 0.13, bz - 0.01), (-1, 0, 0.3), (0, -0.3, -1)),
                    ((0.09, -ty, J.z), (0, -1, 0.2), (0.2, 0, -1)), (B(1.62, -0.258, 0.128), (0, -1, 0.3), (0.3, 0, -1)), (B(1.60, 0.258, 0.128), (0, 1, 0.3), (-0.2, 0, -1)), (lip1 + V((0, 0.1, -0.004)), (1, 0, 0), (0.1, 0.1, -1)), (lip1 + V((0, 0.13, -0.004)), (1, 0, 0), (0.1, -0.3, -1))):
        lock(k, V(p), d, rnd.uniform(0.05, 0.10), rnd.uniform(0.009, 0.015), V(n).normalized())
    return k


def slat():
    k = Kit(seed=8); k.place(); w, h = 0.044, 0.026
    o = [(-w / 2, 0), (w / 2, 0), (w / 2 - 0.002, h - 0.005), (w / 2 - 0.008, h), (-w / 2 + 0.008, h), (-w / 2 + 0.002, h - 0.005)]
    def col(p, i):
        c = tint(mix(OAK, WOOL_GREASE, 0.3), 1.0 + 0.5 * n3(p.y * 9.0, i * 1.7, 2.0))
        return tint(c, 0.55 if i < 2 else 1.18 if i in (3, 4) else 0.9)
    extrude(k, (0, 0.22, 0), (0, -0.22, 0), o, nl=2, col=col)
    for y in (-0.165, 0.165): k.box((0, y, (h + 0.004) / 2), (w + 0.007, 0.024, h + 0.004), cols=[rusty(V((q * 0.05, y, q * 0.03)), 0.35) for q in range(8)])
    open_below(k, 0)
    return k


# ---- the press's follower ---------------------------------------------------------------------------
def ram():
    k = Kit(seed=23); k.place(); q = dict(foot=0, bevel=0.009)
    for i in range(3): timber(k, (-0.30, -0.167 + 0.167 * i, 0.036), (0.30, -0.167 + 0.167 * i, 0.036), 0.163, 0.072, 0.35, nl=2, dusty=0.2, scars=0, **q)
    for x in (-0.19, 0.19): timber(k, (x, -0.245, 0.106), (x, 0.245, 0.106), 0.12, 0.068, 0.55, nl=1, dusty=0.4, scars=0, **q)
    stick(k, (-0.13, 0, 0.106), (0.13, 0, 0.106), 0.19, 0.066, 0.6)
    for x in (-0.19, 0.19):                                                  # straps over the cleats and down the ends
        bar(k, (x, -0.252, 0.1435), (x, 0.252, 0.1435), 0.045, 0.007, (0, 0, 1), nl=2)
        for s in (-1, 1): bar(k, (x, s * 0.2535, 0.012), (x, s * 0.2535, 0.147), 0.045, 0.007, (0, s, 0)); rivet(k, (x, s * 0.165, 0.147), (0, 0, 1), 0.018)
    turned(k, (0, 0, 0.139), (0, 0, 0.225), [(0.085, 0), (0.085, 0.16), (0.045, 0.3), (0.040, 1)], 6)
    # the draw shaft, bright where it slides, black with grease lower down
    k.tube([(0, 0, z) for z in (0.215, 0.33, 0.50, 0.66, 0.76)], 0.025, 7,
           lambda i, j: mix(rusty(V((j * 0.03, 0, i * 0.09)), -0.25), GREASE, (0.85, 0.75, 0.45, 0.15, 0.3)[i]), caps=False)
    turned(k, (0, 0, 0.757), (0, 0, 0.805), [(0.020, 0), (0.036, 0), (0.036, 0.75), (0.0, 1)], 6)
    rod(k, [(0.045 * math.sin(t), 0, 0.845 - 0.045 * math.cos(t)) for t in [2 * math.pi * i / 7 for i in range(8)]], 0.012, 0.3, 4, caps=False)
    return k


# ---- the crane: loads three bales high pass under it ------------------------------------------------------
POST, COLLAR = 4.45, 1.30                                    # top bearing, lower collar
JIB0, JIB1, ZB, ZT, KING = -1.20, 4.70, 4.60, 4.80, 5.45     # tail, tip, underside, top, king post


def crane_base():
    k = Kit(seed=77); k.place(); rnd = k.rng
    t0 = len(k.T)
    rawwood(k, (-0.80, 0, 0.058), (0.80, 0, 0.058), 0.24, 0.148, TAR, 0.9, ns=1, nl=5, bevel=0.014, scars=0)
    for s in (-1, 1): rawwood(k, (0, s * 0.122, 0.056), (0, s * 0.80, 0.056), 0.24, 0.144, TAR, 0.9, ns=1, nl=3, bevel=0.014, scars=0)
    open_below(k, t0)
    rawwood(k, (0, 0, 0.10), (0, 0, POST - 0.04), 0.235, 0.235, OAK, 0.7, ns=1, nl=12, bevel=0.030, scars=2)
    hoops = (2.25, 3.30)
    for a in range(4):
        d = V(((1, 0, 0), (0, 1, 0), (-1, 0, 0), (0, -1, 0))[a]); side = V((-d.y, d.x, 0)); up = lambda z: V((0, 0, z))
        rawwood(k, d * 0.70 + up(0.115), d * 0.09 + up(1.12), 0.095, 0.095, OAK, 0.6, nl=4, bevel=0.010, scars=1.5)
        # an iron shoe at each foot, and a strap round the sleeper's end against splitting
        plate(k, [d * r + side * q + up(0.135) for r, q in ((0.60, 0.09), (0.78, 0.09), (0.78, -0.09), (0.60, -0.09))], (0, 0, 1), 0.008)
        for s in (-1, 1):
            rivet(k, d * 0.745 + side * 0.068 * s + up(0.139), (0, 0, 1), 0.018)
            bar(k, d * 0.775 + side * 0.1225 * s + up(0.01), d * 0.775 + side * 0.1225 * s + up(0.120), 0.04, 0.006, side * s, amount=0.1)
            bar(k, d * 0.121 + up(0.95) + side * 0.070 * s, d * 0.121 + up(1.18) + side * 0.070 * s, 0.034, 0.007, d, amount=0.05)
            for z in (0.99, 1.15): rivet(k, d * 0.124 + side * 0.070 * s + up(z), d, 0.015)      # coach bolts beside each brace
        for z in hoops:                                                      # hoops where the post has begun to split
            bar(k, d * 0.1205 - side * 0.10 + up(z), d * 0.1205 + side * 0.10 + up(z), 0.034, 0.006, d, amount=0.05)
            bar(k, d * 0.1205 + side * 0.0995 + up(z), side * 0.1205 + d * 0.0995 + up(z), 0.034, 0.006, d + side, amount=0.05)
    for z in hoops: bolt(k, (0.123, 0.0, z), (1, 0, 0), 0.013)
    # Lower collar: a cast shelf that the slewing ring rides; greased on top.
    g = lambda i, j: mix(rusty(V((i * 0.05, j * 0.04, 1.2)), 0.35), GREASE, 0.8 if i in (3, 4) else 0.0)
    k.lathe([(r, COLLAR + z) for r, z in ((0.12, -0.085), (0.172, -0.078), (0.232, -0.040), (0.232, 0.0), (0.120, 0.0))], (0, 0, 0), 14, g, False)
    # Top: an iron cap, its bearing face and the pin the jib turns on.
    k.lathe([(r, POST + z) for r, z in ((0.110, -0.165), (0.172, -0.17), (0.172, -0.025), (0.150, -0.005), (0.034, 0.0), (0.034, 0.10))], (0, 0, 0), 12,
            lambda i, j: mix(rusty(V((i * 0.05, j * 0.04, 3.3)), 0.4), GREASE, 0.75 if i >= 4 else 0.0), False)
    for a in range(4): t = math.pi / 4 + a * math.pi / 2; bolt(k, (0.170 * math.cos(t), 0.170 * math.sin(t), POST - 0.10), (math.cos(t), math.sin(t), 0), 0.014)
    for a, l in enumerate((0.55, 0.30, 0.45, 0.38)):                         # grease that has run down from the top bearing
        d = V((math.cos(a * math.pi / 2), math.sin(a * math.pi / 2), 0)); s = V((-d.y, d.x, 0)); u = rnd.uniform(-0.05, 0.05)
        streak(k, [d * 0.1195 + s * (u + x) + V((0, 0, POST - 0.172 - y * l)) for x, y in ((0.030, 0), (-0.028, 0), (-0.018, 0.4), (-0.006, 1.0), (0.004, 0.8), (0.012, 0.45))], GREASE)
    # Ballast: field stones heaped in the four corners, and two old cast weights.
    for q in range(4):
        a = math.pi / 4 + q * math.pi / 2
        for i, (r, da, sz, z) in enumerate(((0.36, 0.0, 0.135, 0.085), (0.58, 0.30, 0.115, 0.07), (0.58, -0.30, 0.12, 0.075), (0.44, 0.08, 0.10, 0.215))):
            if q == 3 and i in (1, 2): continue
            stone(k, (r * math.cos(a + da), r * math.sin(a + da), z), sz * rnd.uniform(0.9, 1.05), q * 7.0 + i * 2.3)
    for s in (-1, 1):
        k.place(0.46 + 0.095 * s, -0.46 + 0.095 * s, 0.0, math.pi / 4)
        cast(k, (0, 0, 0.0), (0.18, 0.22, 0.15), 0.022, None, -0.35, 0.92)
        rod(k, [(0, -0.05, 0.14), (0, -0.045, 0.178), (0, 0.045, 0.178), (0, 0.05, 0.14)], 0.010, 0.4, 5)
    k.place()
    return k


def crane_jib():
    k = Kit(seed=91); k.place(); rnd = k.rng
    I = [(-0.06, 0), (0.06, 0), (0.06, 0.012), (0.006, 0.020), (0.006, 0.180), (0.06, 0.188), (0.06, 0.2), (-0.06, 0.2), (-0.06, 0.188), (-0.006, 0.180), (-0.006, 0.020), (-0.06, 0.012)]
    def paintwork(p, i):
        c = metal(p, SLATE, (0.10 if i in (0, 1, 2, 11) else 0.0) + rnd.uniform(-0.06, 0.10), 3.0)
        return mix(c, GREASE, 0.55) if i in (2, 3, 10, 11) else c               # the trolley's path
    extrude(k, (JIB0, 0, ZB), (JIB1, 0, ZB), I, nl=7, col=paintwork)
    for x in (JIB1 - 0.02, 0.42):                                            # stops for the trolley
        for s in (-1, 1): flat(k, (x, s * 0.010, ZB + 0.045), (x, s * 0.060, ZB + 0.045), 0.030, 0.06, (0, 0, 1))
    # Slewing head: plate, socket over the pin, and two channels down to the ring on the lower collar.
    k.box((0, 0, ZB - 0.010), (0.30, 0.56, 0.020), cols=[metal(V((q * 0.1, 0, q * 0.07)), SLATE, 0.05) for q in range(8)])
    k.lathe([(0.038, ZB - 0.02), (0.038, ZB - 0.115), (0.075, ZB - 0.115), (0.075, ZB - 0.02)], (0, 0, 0), 8, lambda i, j: mix(rusty(V((i * 0.05, j * 0.05, 3.4)), 0.3), GREASE, 0.5 if i < 3 else 0.1), False)
    C = [(-0.05, 0), (0.05, 0), (0.05, 0.032), (0.043, 0.032), (0.043, 0.006), (-0.043, 0.006), (-0.043, 0.032), (-0.05, 0.032)]
    for s in (-1, 1):
        extrude(k, (0, s * 0.236, COLLAR + 0.025), (0, s * 0.236, ZB - 0.02), C, (0, s, 0), 3, base=SLATE, amount=0.02)
        for x in (-1, 1):
            plate(k, [(x * 0.05, s * 0.25, ZB - 0.02), (x * 0.14, s * 0.25, ZB - 0.02), (x * 0.05, s * 0.25, ZB - 0.16)], (0, 1, 0), 0.008, SLATE)
            bolt(k, (x * 0.11, s * 0.095, ZB), (0, 0, 1), 0.014, 0.024)
        for z in (0.06, 0.13): rivet(k, (0, s * 0.236, COLLAR + z), (0, s, 0), 0.018)
        flat(k, (0, s * 0.232, COLLAR + 0.032), (0, s * 0.232, COLLAR + 0.17), 0.13, 0.008, (0, s, 0), amount=0.05)
    k.lathe([(0.188, COLLAR + 0.062), (0.188, COLLAR + 0.006), (0.232, COLLAR + 0.006), (0.232, COLLAR + 0.062), (0.188, COLLAR + 0.062)], (0, 0, 0), 12, lambda i, j: mix(rusty(V((i * 0.05, j * 0.05, 1.2)), 0.3), GREASE, 0.55 if i in (1, 2) else 0.1), False)
    # King post: two angles to a pin, struts, tie rods with bottle screws.
    top = V((0, 0, KING - 0.03))
    for s in (-1, 1):
        extrude(k, (0, s * 0.052, ZT), (0, s * 0.020, KING), angle(0.05, 0.007, -1, 1), (0, s, 0), 1, base=SLATE)
        for x in (-0.17, 0.17): flat(k, (x, s * 0.045, ZT + 0.004), (0, s * 0.040, ZT + 0.32), 0.032, 0.007, (0, s, 0), base=SLATE)
        for x in (-0.19, 0.19): rivet(k, (x, s * 0.042, ZT + 0.012), (0, 0, 1), 0.016)
    k.box((0, 0, ZT + 0.006), (0.44, 0.13, 0.012), cols=[metal(V((q * 0.1, 0, q * 0.07)), SLATE, 0.1) for q in range(8)])
    turned(k, top + V((0, -0.055, 0)), top + V((0, 0.055, 0)), disc(0.026), 8)
    for x1 in (4.36, 2.35, -1.08):
        a, b = top + V((0.02 if x1 > 0 else -0.02, 0, 0.012 if x1 > 3 else -0.012)), V((x1, 0, ZT + 0.05)); d = (b - a).normalized()
        m = a.lerp(b, 0.80 if x1 > 0 else 0.55)
        rod(k, [a, b], 0.0125, 0.5, 4, caps=False)
        flat(k, m - d * 0.09, m + d * 0.09, 0.034, 0.030, (0, 0, 1), amount=-0.05)
        plate(k, [(x1 - 0.06, 0, ZT - 0.002), (x1 + 0.06, 0, ZT - 0.002), (x1 + 0.025, 0, ZT + 0.085), (x1 - 0.025, 0, ZT + 0.085)], (0, 1, 0), 0.012)
        for s in (-1, 1): rivet(k, b + V((0, 0.012 * s, 0)), (0, s, 0), 0.020)
    # Counterweight: a box of field stones slung under the tail.
    X0, X1, hy, Z0, Z1 = JIB0, JIB0 + 0.54, 0.26, ZB - 0.45, ZB - 0.13
    for s in (-1, 1):
        q = [(X0, s * hy, Z0), (X1, s * hy, Z0), (X1, s * hy, Z1), (X0, s * hy, Z1)]
        panel(k, *(q if s < 0 else [q[1], q[0], q[3], q[2]]), 0.028, 2, 2, 0.02, 0.4)
        x = X0 + 0.004 if s < 0 else X1 - 0.004
        q = [(x, -hy + 0.028, Z0), (x, hy - 0.028, Z0), (x, hy - 0.028, Z1 - 0.01), (x, -hy + 0.028, Z1 - 0.01)]
        panel(k, *(q if s > 0 else [q[1], q[0], q[3], q[2]]), 0.028, 2, 1, 0.02, 0.4)
    panel(k, (X0, hy, Z0), (X1, hy, Z0), (X1, -hy, Z0), (X0, -hy, Z0), 0.03, 2, 2, 0.0, 0.0, back=False)
    for x in (X0 + 0.12, X1 - 0.12):                                         # two stirrups over the beam
        for s in (-1, 1):
            y = s * (hy + 0.005)
            bar(k, (x, y, Z0), (x, y, Z1 - 0.02), 0.042, 0.007, (0, s, 0), amount=0.1)
            flat(k, (x, y, Z1 - 0.024), (x, s * 0.055, ZT + 0.006), 0.042, 0.007, (0, s, 0.7), amount=0.1)
            for z in (Z0 + 0.08, Z1 - 0.08): rivet(k, (x, y + s * 0.003, z), (0, s, 0), 0.016)
        flat(k, (x, -hy - 0.008, Z0 - 0.034), (x, hy + 0.008, Z0 - 0.034), 0.042, 0.007, (0, 0, 1), amount=0.1)
        flat(k, (x, -0.06, ZT + 0.006), (x, 0.06, ZT + 0.006), 0.042, 0.008, (0, 0, 1), amount=0.1)
    for i, (x, y, r) in enumerate(((0.13, 0.13, 0.115), (0.13, -0.13, 0.12), (0.31, 0.14, 0.11), (0.30, -0.13, 0.105), (0.44, 0.12, 0.085), (0.43, -0.12, 0.09))):
        stone(k, (X0 + x, y, ZB - 0.095), r, i * 3.7 + 1.0, 3)
    # The winch, on two brackets behind the post at a man's chest (heights from the collar).
    k.place(0, 0, COLLAR)
    for s in (-1, 1):
        y = s * 0.262
        extrude(k, (0.06, y, 0.20), (-0.70, y, 0.20), angle(0.045, 0.007, s, 1), (0, 0, 1), 1, base=SLATE, amount=0.02)
        flat(k, (-0.04, y, 0.75), (-0.62, y, 0.23), 0.034, 0.008, (0, s, 0), base=SLATE)
        for p in ((0.0, 0.22), (-0.05, 0.74), (-0.60, 0.23)): rivet(k, (p[0], y + s * 0.005, p[1]), (0, s, 0), 0.016)
    for x in (-0.33, -0.63): stick(k, (x, -0.31, 0.27), (x, 0.31, 0.27), 0.085, 0.05, 0.5, nl=2)
    dr = V((-0.36, 0, 0.43)); Y = lambda v: V((0, v, 0))
    for s in (-1, 1):                                                        # side frames of the drum
        y = s * 0.155
        plate(k, [(-0.47, y, 0.295), (-0.25, y, 0.295), (-0.31, y, 0.49), (-0.41, y, 0.49)], (0, 1, 0), 0.016, GREEN, 0.02)
        turned(k, dr + Y(-0.006 + s * 0.134), dr + Y(0.006 + s * 0.134), disc(0.108), 10)
        bolt(k, dr + Y(s * 0.163), (0, s, 0), 0.022)
    turned(k, dr - Y(0.13), dr + Y(0.13), [(0.076 if q % 2 else 0.086, q / 7) for q in range(8)], 8, col=lambda i, j: tint(ROPE, (0.5 if i % 2 else 0.92) + 0.1 * (j % 2)))
    gy = 0.205; mo = V((-0.545, 0, 0.415))                                   # gear wheel and pinion, then the motor
    turned(k, dr + Y(gy - 0.014), dr + Y(gy + 0.014), [(0.10, 0.0), (0.128, 0), (0.128, 1), (0.10, 1), (0.10, 0.7), (0.0, 0.7)], 12,
           col=lambda i, j: mix(rusty(V((j * 0.05, i * 0.03, 0)), 0.15), GREASE, 0.6 if i in (3, 4) and j % 2 else 0.25))
    rod(k, [dr + Y(0.15), dr + Y(0.235)], 0.020, 0.2, 6)
    turned(k, mo + Y(gy - 0.016), mo + Y(gy + 0.016), disc(0.055), 9, None, -0.2)
    rod(k, [mo + Y(0.10), mo + Y(0.24)], 0.014, 0.2, 6)
    turned(k, mo - Y(0.17), mo + Y(0.13), [(0.0, 0), (0.060, 0), (0.082, 0.10), (0.082, 0.28), (0.092, 0.30), (0.092, 0.80), (0.060, 1), (0, 1)], 8, GREEN, 0.0, True)
    cast(k, mo + V((-0.03, -0.02, -0.120)), (0.17, 0.20, 0.045), 0.008, GREEN)
    cast(k, mo + V((0.0, -0.02, 0.078)), (0.09, 0.11, 0.055), 0.010, GREEN)
    rod(k, [dr + V((0.02, -0.17, -0.07)), dr + V((0.05, -0.20, 0.10)), dr + V((0.08, -0.20, 0.34))], [0.010, 0.010, 0.012], 0.3, 5)       # brake lever
    k.blob(dr + V((0.082, -0.20, 0.355)), (0.02, 0.02, 0.024), (0.10, 0.08, 0.07, 0.4), sides=6, rings=4)
    k.place()
    mo.z += COLLAR
    rod(k, [mo + V((0, -0.06, 0.12)), mo + V((0.05, -0.12, 0.24)), V((-0.10, -0.222, 2.09)), V((-0.058, -0.222, 2.4)), V((-0.058, -0.222, ZB - 0.02))], 0.008, 0.0, 4)      # cable in its conduit
    # Rope: up behind the post, over a sheave at the beam, along its side to the tip.
    zs = ZB + 0.11; sh = V((-0.36, 0.115, zs)); r = 0.066; tip = V((JIB1 - 0.14, 0.115, zs))
    for c in (sh, tip):
        turned(k, c - Y(0.014), c + Y(0.014), [(0.0, 0), (r, 0), (r - 0.014, 0.5), (r, 1), (0.0, 1)], 9)
        rod(k, [c - Y(0.115), c + Y(0.026)], 0.013, 0.3, 5)
        plate(k, [c + V((x, 0.020, z)) for x, z in ((-0.03, -0.03), (0.03, -0.03), (0.022, 0.095), (-0.022, 0.095))], (0, 1, 0), 0.006, SLATE)
        flat(k, c + V((0, 0.023, 0.09)), V((c.x, 0.03, ZT + 0.004)), 0.044, 0.007, (0, 0, 1), base=SLATE)
    x = sh.x - r - 0.004; t = lambda c, a, b, y=0.115: V((c.x + a, y, c.z + b))
    cord(k, [V((x - 0.012, 0.03, COLLAR + 0.46)), V((x - 0.004, 0.06, 2.9)), t(sh, -r - 0.004, -0.05, 0.113), t(sh, -r - 0.004, 0.01), t(sh, -0.045, 0.052), t(sh, 0, r + 0.003)] +
            [V((q, 0.115, zs + h)) for q, h in ((0.9, 0.062), (2.1, 0.055), (3.3, 0.062))] + [t(tip, 0, r + 0.003), t(tip, 0.052, 0.045), t(tip, r + 0.004, 0), t(tip, 0.045, -0.050), t(tip, 0, -r, 0.10)], 0.0085)
    return k


def trolley():
    k = Kit(seed=12); k.place()
    zc = 0.147 + 0.032                                                       # the wheels stand on the flange
    for s in (-1, 1):
        y = s * 0.073
        plate(k, [(-0.115, y, 0.205), (-0.115, y, 0.140), (-0.075, y, 0.010), (0.045, y, 0.010), (0.115, y, 0.140), (0.115, y, 0.205)], (0, 1, 0), 0.009, SLATE, 0.05)
        for x in (-0.072, 0.072):
            turned(k, (x, s * 0.026, zc), (x, s * 0.054, zc), [(0.031, 0), (0.032, 0.65), (0.042, 0.75), (0.042, 1)], 7, None, -0.1)
            rivet(k, (x, s * 0.0775, zc), (0, s, 0), 0.019)
    c = V((-0.052, 0, 0.055))
    turned(k, c - V((0, 0.022, 0)), c + V((0, 0.022, 0)), [(0, 0), (0.058, 0), (0.047, 0.5), (0.058, 1), (0, 1)], 6)
    rod(k, [c - V((0, 0.088, 0)), c + V((0, 0.088, 0))], 0.013, 0.3, 4)
    flat(k, (0.075, -0.07, 0.075), (0.075, 0.07, 0.075), 0.022, 0.022, (0, 0, 1))
    cord(k, [V((-0.004, 0, 0.06)), V((0, 0, 0.0))], 0.0095)
    return k


def hook():
    k = Kit(seed=33); k.place()
    turned(k, (0, 0, -0.045), (0, 0, 0.0), [(0.0, 0), (0.024, 0), (0.020, 0.7), (0.011, 1), (0, 1)], 6)      # rope socket
    for s in (-1, 1):
        plate(k, [(x, s * 0.026, z) for x, z in ((-0.028, -0.035), (0.028, -0.035), (0.060, -0.095), (0.036, -0.185), (-0.036, -0.185), (-0.060, -0.095))], (0, 1, 0), 0.010, OCHRE, 0.08)
        bolt(k, (0, s * 0.031, -0.10), (0, s, 0), 0.016)
    turned(k, (0, -0.018, -0.10), (0, 0.018, -0.10), [(0.058, 0), (0.046, 0.5), (0.058, 1)], 8)
    k.box((0, 0, -0.178), (0.05, 0.056, 0.026), cols=[rusty(V((q * 0.1, 0, 0)), 0.3) for q in range(8)])
    pts = [(0, 0, -0.185), (0, 0, -0.225), (-0.030, 0, -0.245), (-0.040, 0, -0.278), (-0.018, 0, -0.308), (0.020, 0, -0.305), (0.040, 0, -0.276), (0.036, 0, -0.252)]
    rod(k, pts, [0.013, 0.013, 0.015, 0.018, 0.019, 0.017, 0.012, 0.006], 0.25, 4)
    zb = -0.515; c = V((0, 0, -0.292))
    for y in (-0.42, -0.15, 0.15, 0.42):
        links(k, c + V((0, 0.012 if y > 0 else -0.012, 0)), (0, y, zb + 0.036), 0.020, 0.048)
        turned(k, (0, y, zb + 0.012), (0, y, zb + 0.042), [(0.018, 0), (0.0, 1)], 5)
    tee = [(-0.030, -0.024), (0.030, -0.024), (0.030, -0.016), (0.006, -0.016), (0.006, 0.020), (-0.006, 0.020), (-0.006, -0.016), (-0.030, -0.016)]
    extrude(k, (0, -0.45, zb), (0, 0.45, zb), tee, (0, 0, 1), 2, base=OCHRE, amount=0.06)
    # Rope slings: from the bar's ends over the bundle's top to its corners, and down the sides
    # to dogs that bite the hessian. The bundle is 1.45 by 1.32.
    for sx in (-1, 1):
        for sy in (-1, 1):
            p = lambda x, y, z: V((sx * x, sy * y, z))
            cord(k, [p(0.012, 0.435, -0.500), p(0.045, 0.450, -0.532), p(0.40, 0.560, -0.537), p(0.720, 0.656, -0.541), p(0.739, 0.669, -0.720)], 0.010)
            rod(k, [p(0.739, 0.669, -0.705), p(0.741, 0.671, -0.738), p(0.726, 0.660, -0.750)], [0.013, 0.010, 0.005], 0.25, 3, caps=False)
    return k


# ---- before the crane, and beside it ------------------------------------------------------------------------
def skid():
    k = Kit(seed=45); k.place()
    d = V((2.3, 0, 1.10)); L = d.length; d.normalize(); n = V((-d.z, 0, d.x)); T = 0.065
    S = lambda s, y, h: d * s + n * h + V((0, y, 0))
    w = 0.35
    for y in (-0.300, 0.300):
        b0 = len(k.P)
        rawwood(k, S(0.0, y, -T / 2), S(L, y, -T / 2), w, T, OAK, 0.7, ns=2, nl=6, bevel=0.010, dusty=0.0, scars=0)
        for i in range(b0, len(k.P)):                                        # the slick the bales have left
            p, nn = V(k.P[i]), V(k.N[i])
            if nn.dot(n) > 0.8:
                s = p.dot(d); k.C[i] = mix(k.C[i], GREASE, clamp(0.72 - abs(p.y - y) * 1.6 + 0.5 * n3(s * 2.2, p.y * 7.0, 4.0)) * step(0.0, 0.4, s))
        bar(k, S(L - 0.17, y, 0.0), S(L - 0.002, y, 0.0), w - 0.05, 0.006, n)          # iron nose, bolted through
        for q in (-0.10, 0.10): rivet(k, S(L - 0.12, y + q, 0.003), n, 0.012)
    for q in range(5):                                                       # battens nailed across underneath
        s = 0.36 + (L - 0.52) * q / 4
        stick(k, S(s, -0.475, -T - 0.0225), S(s, 0.475, -T - 0.0225), 0.075, 0.045, 0, OAK, 0.6, 2, n)
    # Trestle: splayed legs under a head, rails between them.
    x = 1.36; hz = S((x) / d.x, 0, -T - 0.045).z - 0.055
    rawwood(k, (x, -0.46, hz), (x, 0.46, hz), 0.085, 0.085, OAK, 0, nl=2, bevel=0.009, scars=0)
    for sy in (-1, 1):
        for sx in (-1, 1): stick(k, (x + sx * 0.20, sy * 0.44, 0.0), (x + sx * 0.035, sy * 0.36, hz - 0.01), 0.058, 0.05, 0, OAK, 1.0, 2, (1, 0, 0))
        k.batten((x - 0.17, sy * 0.40, 0.16), (x + 0.17, sy * 0.40, 0.16), 0.028, 0.06, OAK, 0.6)
    k.batten((x, -0.42, 0.205), (x, 0.42, 0.205), 0.05, 0.035, OAK, 0.6)
    for s, y in ((1.7, -0.125), (0.9, 0.475)): lock(k, S(s, y, 0.0), V((0, 0.2 if y < 0 else -0.1, -1)), 0.08, 0.012, V((0, 1 if y > 0 else 0.6, 0)))
    return k


def dock():
    k = Kit(seed=52); k.place(); rnd = k.rng; X, Y, Z = 2.6, 1.7, 0.16
    n = 10; w = X / n; tops = []
    for i in range(n):
        x = -X / 2 + w * (i + 0.5); e0, e1 = rnd.uniform(0, 0.035), rnd.uniform(0, 0.035); z1 = Z - rnd.uniform(0.0, 0.010); tops.append(z1)
        rawwood(k, (x, -Y / 2 + e0, z1 - 0.082), (x + rnd.uniform(-0.004, 0.004), Y / 2 - e1, z1 - 0.082), w - 0.014, 0.164, tint(TAR, rnd.uniform(0.85, 1.35)), 0.55, ns=1, nl=2, bevel=0.013, dusty=0.15, scars=0)
    open_below(k, 0)
    zat = lambda x: tops[min(n - 1, max(0, int((x + X / 2) / w)))]
    for q in range(11):                                                      # mud off boots and barrow
        x = -X / 2 + w * (rnd.randrange(n) + 0.5) + rnd.uniform(-0.03, 0.03); y = rnd.uniform(-0.72, 0.72); r = rnd.uniform(0.05, 0.085); a0 = rnd.uniform(0, 6)
        streak(k, [V((x + r * rnd.uniform(0.6, 1.0) * math.cos(a0 + a), y + 1.9 * r * rnd.uniform(0.6, 1.1) * math.sin(a0 + a), zat(x) + 0.0020 + 0.0004 * q)) for a in [2 * math.pi * j / 6 for j in range(6)]], tint(DRIED, rnd.uniform(0.75, 1.15)))
    for x in (-X / 2 + w * 0.5, X / 2 - w * 0.5):
        for y in (-0.62, 0.62): bolt(k, (x, y, zat(x)), (0, 0, 1), 0.016, 0.034)
    for x, y, r in ((-0.93, 0.58, 0.050), (0.45, -0.66, 0.042), (1.03, 0.30, 0.035)):
        k.blob((x, y, zat(x) + r * 0.35), (r * 1.6, r, r * 0.55), lambda p, j: tint(mix(WOOL, WOOL_GREASE, 0.25), 0.72 + 0.3 * ((p * 3 + j) % 3) / 2), (0, 0, x * 5), 6, 3, 0.28, seed=x * 9)
        for q in range(2): lock(k, V((x + 0.05 * q, y - 0.04 * q, zat(x) + 0.012)), (rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0.0), rnd.uniform(0.08, 0.13), 0.011, V((0, 0, 1)))
    return k


PARTS = (("Elevator", elevator, 5000, True), ("ElevatorSlat", slat, 60, False), ("PressRam", ram, 500, False), ("CraneBase", crane_base, 2200, True), ("CraneJib", crane_jib, 2600, True),
         ("CraneTrolley", trolley, 300, False), ("CraneHook", hook, 700, False), ("Skid", skid, 700, True), ("Dock", dock, 700, True))


def build(out):
    for name, make, budget, grounded in PARTS:
        k = make()
        lift = 0.0 if grounded else 10.0                                     # what hangs has no ground under it
        k.P = [(p[0], p[1], p[2] + lift) for p in k.P]
        occlude(k)
        if name != "ElevatorSlat": hidden(k, (0, 0))
        k.P = [(p[0], p[1], p[2] - lift) for p in k.P]
        k.C = [(*c[:3], clamp(c[3], 0.2, 1.0)) for c in k.C]                 # alpha near 0 would be a lamp
        nt = k.write(os.path.join(out, name + ".bytes"), "woolline")
        lo, hi = ([round(f(p[a] for p in k.P), 3) for a in range(3)] for f in (min, max))
        print(f"[woolline] {name}: {nt} of {budget} triangles, bounds {lo} {hi}{'' if nt <= budget else '  OVER BUDGET'}")


if __name__ == "__main__":
    build(sys.argv[-1])

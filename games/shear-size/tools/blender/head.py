"""Builds the sleeping sheep's head for Shear Size (world art direction v1, section 1).

Run headless:  python3 head.py <out.bytes>      (add --voxel 0.3 for a quick draft)
Valais Blacknose type, chin on the grass, rolled 10 degrees onto its left cheek.
Poll at world (98, 2), muzzle tip at (136, 14): 40 m long, 24 m wide at the eyes,
22 m tall at the poll.

Construction: one signed-distance field, evaluated with numpy in the head's own frame
(x poll to muzzle, y to the sheep's left, z up through the skull) and meshed with
surface nets, then decimated. The anatomy is layered so that nothing can come loose:
  1. a lofted skull (top line, chin line, half-width, cross-section shape per station):
     domed poll, dished forehead, Roman nose, narrowing muzzle;
  2. bone and muscle smooth-unioned onto it from inside the surface: orbital rims and
     brows, cheekbones (facial crests), masseters, the lower jaw;
  3. closed eyes: an eyeball under the rim with a heavy upper lid;
  4. wool as an inflation of the skull behind the face (topknot, cheeks), in long overlapping locks;
  5. leaf-shaped drooping ears swept along a curve;
  6. grooves cut along curves projected onto the surface: comma nostrils, the philtrum
     and split upper lip, the mouth line, the lid line, the tear pit.
Vertex colour: R black face, G wool (forehead and back of the head), B cavity (and the dark between
locks), A ear. Also writes HeadFuzz.bytes, the hair and lock tips along the outline, beside it.
"""
import math, sys, os
import numpy as np
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

P0 = Vector((98.0, 2.0, 0.0))
U = Vector((38.0, 12.0, 0.0)).normalized()      # along the head, toward the muzzle
S = Vector((-U.y, U.x, 0.0))                       # the sheep's left (toward camp)
ROLL = math.radians(10)
UP = Vector((0, 0, 1)) * math.cos(ROLL) + S * math.sin(ROLL)
# The skull's own left: S rolled down toward the grass, square to UP.
LEFT = S * math.cos(ROLL) - Vector((0, 0, 1)) * math.sin(ROLL)
TRIS = 38000
SINK = 0.6       # how far the chin line settles into the grass, metres

def at(a, b, c):
    """Head frame (a along, b to the left, c up from the chin's ground line) to world.
    Kept for horns.py: b runs along the ground here, not along the rolled skull."""
    return P0 + U * a + S * b + UP * c + Vector((0, 0, 0))

_U, _L, _UP = (np.array(v, dtype=np.float64) for v in (U, LEFT, UP))
_O = np.array(P0, dtype=np.float64) - np.array((0, 0, SINK))

def to_world(p):
    """Skull frame (n, 3) to world metres."""
    return _O + p[:, 0:1] * _U + p[:, 1:2] * _L + p[:, 2:3] * _UP

def world_z(p):
    return _O[2] + p[:, 1] * _L[2] + p[:, 2] * _UP[2]

# ---------------------------------------------------------------- field helpers

def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b + (a - b) * h - k * h * (1.0 - h)

def smax(a, b, k):
    return -smin(-a, -b, k)

def sstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)

def ellipsoid(p, c, r):
    q = (p - np.asarray(c)) / np.asarray(r)
    k0 = np.sqrt((q * q).sum(-1))
    k1 = np.sqrt(((q / np.asarray(r)) ** 2).sum(-1)) + 1e-9
    return k0 * (k0 - 1.0) / k1

def capsule(p, a, b, ra, rb):
    a = np.asarray(a, dtype=np.float64); b = np.asarray(b, dtype=np.float64)
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0.0, 1.0)
    d = p - (a + t[:, None] * ab)
    return np.sqrt((d * d).sum(-1)) - (ra + (rb - ra) * t)

def tube(p, pts, radii):
    """Distance to a chain of capsules through pts."""
    d = np.full(len(p), 1e9)
    for i in range(len(pts) - 1):
        d = np.minimum(d, capsule(p, pts[i], pts[i + 1], radii[i], radii[i + 1]))
    return d

def mirror(p):
    q = p.copy(); q[:, 1] = np.abs(q[:, 1]); return q

def spline(xs, ys):
    """Smooth curve through keys (Catmull-Rom on a fine table)."""
    xs = np.asarray(xs, dtype=np.float64); ys = np.asarray(ys, dtype=np.float64)
    m = np.gradient(ys, xs)
    fx = np.linspace(xs[0], xs[-1], 2001)
    i = np.clip(np.searchsorted(xs, fx) - 1, 0, len(xs) - 2)
    h = xs[i + 1] - xs[i]; t = (fx - xs[i]) / h
    fy = ((2 * t**3 - 3 * t**2 + 1) * ys[i] + (t**3 - 2 * t**2 + t) * h * m[i]
          + (-2 * t**3 + 3 * t**2) * ys[i + 1] + (t**3 - t**2) * h * m[i + 1])
    return lambda x: np.interp(x, fx, fy)

# ---------------------------------------------------------------- 1. the skull loft
# Stations along the head. TOP is the profile seen from the side: the poll, the dish
# of the forehead in front of the eyes (x 14-17), then the convex Roman nose.
KX  = [-8.0, -4.0,  0.0,  4.0,  8.0, 11.0, 14.0, 17.0, 20.0, 23.0, 26.0, 29.0, 32.0, 35.0, 38.0, 40.0]
TOP = [16.5, 19.0, 20.3, 20.8, 20.4, 19.4, 18.1, 17.5, 17.4, 16.9, 15.8, 14.2, 12.2, 10.2,  8.6,  7.8]
BOT = [-2.0, -2.0, -2.0, -2.0, -2.0, -2.0, -1.8, -1.5, -1.2, -1.0, -0.8, -0.5, -0.2,  0.3,  0.9,  1.3]
WID = [ 8.0,  9.6, 10.6, 11.2, 11.5, 11.5, 11.2,  9.7,  8.0,  6.7,  5.8,  5.2,  4.7,  4.3,  4.0,  3.8]
# Cross-section: TAPER > 0 is wider above the middle (the broad forehead over a
# narrower jaw), < 0 is narrower above (the nasal bridge over full lips).
TAP = [ 0.00, 0.00, 0.04, 0.08, 0.12, 0.14, 0.10, 0.00,-0.14,-0.24,-0.28,-0.24,-0.16,-0.08,-0.04,-0.04]
# Squareness: 2 is an ellipse, higher is boxier.
SQR = [ 2.2,  2.3,  2.4,  2.6,  2.8,  2.9,  2.8,  2.5,  2.3,  2.2,  2.2,  2.3,  2.4,  2.6,  2.7,  2.7]
f_top, f_bot, f_wid, f_tap, f_sqr = (spline(KX, k) for k in (TOP, BOT, WID, TAP, SQR))
NOSE_FROM, NOSE_TIP, NOSE_Z = 31.0, 40.0, 5.4    # the muzzle rounds off over these 7 m
POLL_FROM, POLL_END = -1.0, -9.0

def loft(p):
    x, y, z = p[:, 0], np.abs(p[:, 1]), p[:, 2]
    xc = np.clip(x, POLL_END + 0.02, NOSE_TIP - 0.02)
    top, bot, w, tap, n = f_top(xc), f_bot(xc), f_wid(xc), f_tap(xc), f_sqr(xc)
    zc = 0.5 * (top + bot); h = 0.5 * (top - bot)
    # Round the two ends: every section shrinks toward a point on the centre line.
    s = np.clip((xc - NOSE_FROM) / (NOSE_TIP - NOSE_FROM), 0.0, 1.0)
    g = (1.0 - s ** 2.5) ** (1.0 / 2.3)
    zc = zc + (NOSE_Z - zc) * (1.0 - g) * 0.9
    r = np.clip((POLL_FROM - xc) / (POLL_FROM - POLL_END), 0.0, 1.0)
    g = g * (1.0 - r ** 2.4) ** (1.0 / 2.4)
    h = h * g; w = w * g
    zn = (z - zc) / h
    we = w * (1.0 + tap * np.clip(zn, -1.0, 1.0))
    f = ((y / we) ** n + np.abs(zn) ** n) ** (1.0 / n)
    d = (f - 1.0) * np.minimum(we, h)
    # Past the ends the sections stop: add the overshoot so the field keeps growing.
    return d + np.abs(x - xc)

# ---------------------------------------------------------------- 2-3. bone, muscle, eyes
EYE = np.array((15.4, 11.3, 13.0))       # spec: left eye near world (109, 13, 17)
EYE_OUT = np.array((0.16, 0.95, 0.27)); EYE_OUT /= np.linalg.norm(EYE_OUT)
_f = np.array((1.0, 0, 0)) - EYE_OUT * EYE_OUT[0]
EYE_FWD = _f / np.linalg.norm(_f)        # along the lid, toward the nose
EYE_UP = np.cross(EYE_FWD, EYE_OUT)      # y is mirrored, so this serves both eyes
if EYE_UP[2] < 0: EYE_UP = -EYE_UP
LID_HALF = 2.25                          # a 4.5 m closed lid

def eye_frame(p):
    q = p - EYE
    return q @ EYE_FWD, q @ EYE_UP, q @ EYE_OUT

def lid_line(s):
    """Height of the closed lid line across the eye: low, sagging in the middle."""
    return -0.75 + 0.55 * s * s

def bones(p, d):
    """Everything is centred under the skin, so it can only swell the surface."""
    m = mirror(p)
    # Masseter: the flat round cheek muscle below and behind the eye.
    d = smin(d, ellipsoid(m, (10.5, 8.6, 5.6), (6.2, 2.9, 5.6)), 2.0)
    # Lower jaw: a bar from the angle of the jaw to the chin, resting on the grass.
    jaw = [(8.0, 9.2, 2.6), (17.0, 8.0, 2.0), (26.0, 5.0, 1.8), (33.0, 2.9, 1.7), (36.7, 1.2, 1.9)]
    d = smin(d, tube(m, jaw, [2.6, 2.2, 1.7, 1.5, 1.45]), 1.5)
    # Cheekbone: the facial crest runs from under the eye toward the nose.
    # Hollows above and below it, so that the planes of the face read from across the meadow.
    def hollow(c, r): return np.exp(-(((m[:, [0, 2]] - np.array(c)) / np.array(r)) ** 2).sum(-1))
    d = d + 1.25 * hollow((20.5, 5.3), (7.0, 2.1)) + 1.05 * hollow((22.5, 12.6), (5.0, 2.2)) + 0.5 * hollow((30.5, 6.8), (4.0, 2.0))
    crest = [(11.0, 9.9, 9.0), (17.5, 8.9, 8.9), (23.0, 6.7, 9.0), (28.5, 4.8, 9.2)]
    d = smin(d, tube(m, crest, [1.9, 2.1, 1.7, 1.0]), 1.7)
    # Orbit: a bony ring round the eye, tilted to look a little forward and up.
    u, v, o = eye_frame(m)
    ring = np.sqrt((np.sqrt((u / 3.3) ** 2 + (v / 2.8) ** 2) - 1.0) ** 2 * 9.0
                   + (o + 1.35 + 0.5 * np.clip(-v / 2.8, 0.0, 1.0)) ** 2) - 0.75   # fades out under the eye
    d = smin(d, ring, 3.6)
    # Brow: the upper rim is heavier and runs back toward the horn base.
    brow = [EYE + EYE_FWD * 3.4 + EYE_UP * 1.6 - EYE_OUT * 1.3,
            EYE + EYE_FWD * 1.2 + EYE_UP * 2.9 - EYE_OUT * 0.8,
            EYE - EYE_FWD * 1.6 + EYE_UP * 3.0 - EYE_OUT * 0.75,
            EYE - EYE_FWD * 4.0 + EYE_UP * 1.9 - EYE_OUT * 1.2,
            np.array((7.0, 8.5, 16.0))]
    d = smin(d, tube(m, brow, [0.45, 0.8, 0.85, 0.8, 1.3]), 3.2)
    # Nostril wings: the soft swell over each nostril at the end of the nose.
    d = smin(d, ellipsoid(m, (36.6, 2.0, 6.3), (2.2, 1.6, 1.6)), 1.3)
    # Upper lip pads either side of the split, and the chin below them.
    d = smin(d, ellipsoid(m, (37.3, 1.5, 4.0), (2.0, 1.45, 1.35)), 0.8)
    # Closed eye: the ball under the lids, and the upper lid lapping over the lower.
    ball = ellipsoid(m, EYE - EYE_OUT * 1.8, (2.7, 2.5, 2.35))
    d = smin(d, ball, 0.5)
    upper = smax(ball - 0.34, lid_line(u / LID_HALF) - v, 0.12)
    upper = smax(upper, np.abs(u) - (LID_HALF + 0.35), 0.4)
    d = smin(d, upper, 0.12)
    return d

# ---------------------------------------------------------------- 4. wool
# The topknot is long locks, as on the body, not balls: they fall from a whorl at the back of
# the poll, forward over the brow and down the cheeks, each lapping over the next.
WHORL = -7.0
ROW, COLS = 2.2, 46           # metres between rows of roots; locks round the whole whorl

def lock_height(p):
    """0 between locks to 1 on top of one."""
    dx, dy = p[:, 0] - WHORL, p[:, 1]
    # A lazy sway, so the locks do not run like the ribs of an umbrella.
    down = np.sqrt(dx * dx + dy * dy) + 0.9 * np.clip(19.5 - p[:, 2], 0.0, None)
    turn = np.arctan2(dy, dx) / (2 * math.pi) * COLS + 1.0 * np.sin(down * 0.42 + 1.0) + 0.7 * np.sin(p[:, 1] * 0.8 + p[:, 2] * 0.5)
    row0, col0 = np.floor(down / ROW), np.floor(turn)
    best = np.zeros(len(p))
    def rnd(a, b, k):
        v = np.sin(a * 127.1 + np.mod(b, COLS) * 311.7 + k * 74.7) * 43758.5453
        return v - np.floor(v)
    for i in range(-2, 1):
        for c in range(-1, 2):
            r, k = row0 + i, col0 + c
            root = (r + 0.8 * rnd(r, k, 1)) * ROW
            long = 2.6 + 2.4 * rnd(r, k, 2)
            t = (down - root) / long
            live = (t > 0) & (t < 1)
            if not live.any(): continue
            tc = np.clip(t, 0, 1)
            mid = k + 0.5 + 0.7 * (rnd(r, k, 3) - 0.5) + 1.8 * (rnd(r, k, 4) - 0.5) * tc * tc
            half = (0.52 + 0.34 * rnd(r, k, 5)) * (1.0 - 0.75 * tc ** 2.4)
            q = (turn - mid) / half
            dome = np.sqrt(np.clip(1.0 - q * q, 0.0, 1.0)) * np.clip(tc * 5.0, 0, 1) * np.sqrt(np.clip((1.0 - tc) * 3.5, 0, 1))
            best = np.maximum(best, live * dome * (0.42 + 0.33 * tc + 0.25 * rnd(r, k, 6)))
    return best

def swell(p):
    """Broad unevenness of the whole topknot, -1..1."""
    return (np.sin(p[:, 0] * 0.55 + 1.3 * np.sin(p[:, 1] * 0.31)) + np.sin(p[:, 1] * 0.47 + p[:, 2] * 0.36 + 2.0) + np.sin(p[:, 0] * 0.23 - p[:, 1] * 0.71 + p[:, 2] * 0.2)) / 3.0

def wool_edge(p, lock=None):
    """Wool lies behind this x: the forelock reaches between the eyes, the cheeks stay bare."""
    y, z = np.abs(p[:, 1]), p[:, 2]
    crown = sstep(13.5, 18.0, z) * (1.0 - sstep(5.5, 10.5, y))
    # The locks reach over the edge by their own lengths, so it is not a ruled line across the cheek.
    if lock is None: lock = lock_height(p)
    return 9.0 + 7.4 * crown + 1.8 * sstep(8.0, 3.0, z) + 2.0 * (lock - 0.45) + 0.7 * swell(p)

def wool_mask(p, lock=None):
    return sstep(0.7, -0.9, p[:, 0] - wool_edge(p, lock))

def wool(p, d):
    near = (np.abs(d) < 6.0) & (p[:, 0] < 22.0)
    if not near.any(): return d
    q = p[near]; lock = lock_height(q)
    thick = 1.35 + 1.9 * sstep(12.0, 19.0, q[:, 2])      # deepest on the topknot
    out = d.copy()
    out[near] -= wool_mask(q, lock) * (thick * (0.80 + 0.22 * swell(q)) + (0.45 + 0.25 * thick) * lock)
    return out

# ---------------------------------------------------------------- 5. ears
def _bezier(a, b, c, n):
    t = np.linspace(0, 1, n)[:, None]
    return (1 - t) ** 2 * np.asarray(a) + 2 * t * (1 - t) * np.asarray(b) + t * t * np.asarray(c)

class Ear:
    """A leaf swept along a drooping curve: a rolled stalk at the skull, broadest at
    the middle, pointed at the tip, cupped along its length."""
    def __init__(self, root, mid, tip, twist):
        self.c = _bezier(root, mid, tip, 90)
        t = np.gradient(self.c, axis=0); self.t = t / np.linalg.norm(t, axis=1)[:, None]
        w = np.array((1.0, 0, 0)) - self.t * self.t[:, 0:1]
        w /= np.linalg.norm(w, axis=1)[:, None]
        n = np.cross(self.t, w)
        ca, sa = math.cos(twist), math.sin(twist)
        self.w = w * ca + n * sa; self.n = n * ca - w * sa
        s = np.linspace(0, 1, len(self.c))
        self.half = 1.15 * np.sqrt(1.0 - s) + 3.0 * np.sin(math.pi * np.clip(s, 0, 1) ** 1.15) ** 0.75   # a stalk, then 8 m across, soft at the tip
        self.rad = 0.55 - 0.2 * s
        self.cup = 0.42 - 0.34 * s
        self.lo = self.c.min(0) - 5.0; self.hi = self.c.max(0) + 5.0

    def dist(self, p):
        out = np.full(len(p), 9.0)
        box = np.all((p > self.lo) & (p < self.hi), axis=1)
        if not box.any(): return out
        q = p[box]
        best = np.full(len(q), 1e9); idx = np.zeros(len(q), dtype=np.int64)
        for i, c in enumerate(self.c):
            dd = ((q - c) ** 2).sum(-1)
            closer = dd < best
            best[closer] = dd[closer]; idx[closer] = i
        r = q - self.c[idx]
        u = (r * self.w[idx]).sum(-1); v = (r * self.n[idx]).sum(-1); l = (r * self.t[idx]).sum(-1)
        last = len(self.c) - 1
        l = np.where(((idx == 0) & (l < 0)) | ((idx == last) & (l > 0)), l, 0.0)
        half, rad = self.half[idx], self.rad[idx]
        v = v - self.cup[idx] * u * u / np.maximum(half, 0.5)
        e = np.maximum(np.abs(u) - np.maximum(half - rad, 0.0), 0.0)
        out[box] = np.sqrt(e * e + v * v + l * l) - np.minimum(rad, half + 0.15)
        return out

# The left ear droops onto the grass on the cheek the head lies on; the right one hangs.
EAR_L = Ear((5.0, 7.0, 14.6), (4.2, 15.2, 17.0), (5.6, 17.6, 6.2), math.radians(42))
EAR_R = Ear((5.0, -7.0, 14.6), (4.2, -14.8, 16.5), (5.6, -16.8, 5.4), math.radians(-42))

def ears(p):
    return np.minimum(EAR_L.dist(p), EAR_R.dist(p))

# ---------------------------------------------------------------- 6. grooves
def flesh(p):
    """The head before anything is cut into it."""
    d = bones(p, loft(p))
    return wool(p, d)

def project(origins, direction, field=flesh):
    """March each origin along direction until it lands on the surface."""
    p = np.array(origins, dtype=np.float64)
    direction = np.asarray(direction, dtype=np.float64)
    for _ in range(160):
        p += direction * np.clip(field(p), -1.0, 1.0)[:, None] * 0.5
    return p

def normal(p, field=flesh, e=0.15):
    """Outward surface normal at each point, from the field's gradient."""
    g = np.stack([field(p + np.eye(3)[i] * e) - field(p - np.eye(3)[i] * e) for i in range(3)], axis=1)
    return g / np.linalg.norm(g, axis=1)[:, None]

GROOVES = []   # (points, radii, depth of shade 0..1), all in the skull frame, y >= 0

def plan_grooves():
    """Lay the face's lines on the finished surface, so they follow it wherever it moves."""
    GROOVES.clear()
    front = lambda yz: project([(52.0, y, z) for y, z in yz], (-1, 0, 0))
    side = lambda xz: project([(x, 40.0, z) for x, z in xz], (0, -1, 0))
    # Nostril: a comma. A thin tail rises from the philtrum, widening up and out to a
    # round head that hooks back along the side of the nose.
    nos = front([(0.6, 4.9), (0.95, 5.5), (1.4, 6.1), (1.9, 6.6), (2.45, 6.85), (2.9, 6.5)])
    # It is cut straight down into the skin (along the surface normal), so the slit
    # stays a slit where the nose slopes away.
    inward = -normal(nos)
    inward[:, 0] -= 0.35; inward /= np.linalg.norm(inward, axis=1)[:, None]
    # Deep enough to hold its own shadow; keep_weight() saves triangles for it, or it turns ragged.
    GROOVES.append((nos + inward * np.array([0.05, 0.15, 0.32, 0.52, 0.62, 0.34])[:, None], np.array([0.18, 0.28, 0.44, 0.64, 0.74, 0.46]), 1.0))
    # Philtrum: the groove from between the nostrils down through the upper lip.
    GROOVES.append((front([(0.0, 5.5), (0.0, 4.8), (0.0, 4.1), (0.0, 3.5)]), np.array([0.16, 0.24, 0.32, 0.4]), 0.8))
    # Mouth: from the notch under the philtrum, round the lips and back along the cheek.
    lip = np.vstack([front([(0.0, 3.5), (0.8, 2.95), (1.8, 2.6), (2.9, 2.55)]),
                     side([(36.6, 2.75), (34.0, 3.1), (31.5, 3.5), (29.3, 4.0), (27.6, 4.7)])])
    GROOVES.append((lip, np.array([0.4, 0.34, 0.32, 0.32, 0.32, 0.3, 0.28, 0.22, 0.14]), 0.9))
    # Lid line: where the heavy upper lid meets the lower one.
    ss = np.linspace(-1, 1, 9)
    lid = project([EYE + EYE_FWD * s * LID_HALF + EYE_UP * (lid_line(s) - 0.1) + EYE_OUT * 6.0 for s in ss], -EYE_OUT)
    GROOVES.append((lid, np.full(9, 0.2) * (1.0 - 0.45 * ss ** 2), 1.0))
    # The fold above the closed lid, and a fainter one under it.
    for lift, bow, r, shade in ((1.35, 0.75, 0.19, 0.55), (-0.85, -0.25, 0.15, 0.35)):
        fold = project([EYE + EYE_FWD * s * LID_HALF * 1.08 + EYE_UP * (lid_line(s) + lift - bow * s * s) + EYE_OUT * 6.0 for s in ss], -EYE_OUT)
        GROOVES.append((fold, np.full(9, r) * (1.0 - 0.5 * ss ** 2), shade))
    # Tear pit: the gland groove running from the inner corner of the eye toward the nose.
    tear = project([EYE + EYE_FWD * a + EYE_UP * b + EYE_OUT * 6.0 for a, b in ((3.0, -0.7), (4.3, -1.3), (5.7, -2.1))], -EYE_OUT)
    GROOVES.append((tear, np.array([0.2, 0.28, 0.14]), 0.5))
    return lid

def groove_dist(p):
    """Distance into the nearest groove (negative inside), and its shade."""
    m = mirror(p)
    d = np.full(len(p), 9.0); shade = np.zeros(len(p))
    box = (m[:, 0] > 11.0) & (m[:, 2] < 17.0)
    if box.any():
        q = m[box]; dq = np.full(len(q), 9.0); sq = np.zeros(len(q))
        for pts, radii, depth in GROOVES:
            g = tube(q, pts, radii)
            dq = np.minimum(dq, g)
            sq = np.maximum(sq, depth * np.clip(1.15 - (g + radii.max()) / (radii.max() * 2.4), 0.0, 1.0))
        d[box] = dq; shade[box] = sq
    return d, shade

def field(p):
    d = flesh(p)
    # The lower lip and chin sit back under the upper lip.
    under = sstep(3.0, 2.2, p[:, 2]) * sstep(33.0, 37.0, p[:, 0])
    d = d + 0.45 * under
    d = smin(d, ears(p), 1.1)
    g, _ = groove_dist(p)
    d = smax(d, -g, 0.22)
    return np.maximum(d, -world_z(p))        # cut flat at the grass

# ---------------------------------------------------------------- meshing
def surface_nets(lo, hi, h):
    """Mesh field() = 0 inside the box: one vertex per crossing cell, one quad per
    crossing grid edge. Returns (verts in the skull frame, quads)."""
    ax = [np.arange(lo[i], hi[i] + h, h) for i in range(3)]
    nx, ny, nz = (len(a) for a in ax)
    vol = np.empty((nx, ny, nz), dtype=np.float32)
    Y, Z = np.meshgrid(ax[1], ax[2], indexing="ij")
    yz = np.stack([Y.ravel(), Z.ravel()], axis=1)
    for i0 in range(0, nx, 8):
        xs = ax[0][i0:i0 + 8]
        p = np.empty((len(xs) * len(yz), 3))
        p[:, 0] = np.repeat(xs, len(yz)); p[:, 1:] = np.tile(yz, (len(xs), 1))
        vol[i0:i0 + len(xs)] = field(p).reshape(len(xs), ny, nz)
    inside = vol < 0
    corners = [(i, j, k) for i in (0, 1) for j in (0, 1) for k in (0, 1)]
    def cut(a, c): return a[c[0]:nx - 1 + c[0], c[1]:ny - 1 + c[1], c[2]:nz - 1 + c[2]]
    count = sum(cut(inside, c).astype(np.int8) for c in corners)
    cells = np.argwhere((count > 0) & (count < 8))
    index = np.full((nx - 1, ny - 1, nz - 1), -1, dtype=np.int64)
    index[cells[:, 0], cells[:, 1], cells[:, 2]] = np.arange(len(cells))
    val = np.stack([vol[cells[:, 0] + c[0], cells[:, 1] + c[1], cells[:, 2] + c[2]] for c in corners], axis=1).astype(np.float64)
    acc = np.zeros((len(cells), 3)); n = np.zeros(len(cells))
    for a in range(8):
        for b in range(a + 1, 8):
            ca, cb = np.array(corners[a]), np.array(corners[b])
            if np.abs(ca - cb).sum() != 1: continue
            va, vb = val[:, a], val[:, b]
            x = (va < 0) != (vb < 0)
            t = np.where(x, va / np.where(x, va - vb, 1.0), 0.0)
            acc += x[:, None] * (ca + t[:, None] * (cb - ca)); n += x
    verts = (cells + acc / n[:, None]) * h + np.array(lo)
    quads = []
    for axis in range(3):
        o1, o2 = [(1, 2), (2, 0), (0, 1)][axis]
        sl = [slice(None)] * 3; sl[axis] = slice(0, -1); sh = [slice(None)] * 3; sh[axis] = slice(1, None)
        a, b = inside[tuple(sl)], inside[tuple(sh)]
        e = np.argwhere(a != b)
        e = e[(e[:, o1] > 0) & (e[:, o2] > 0) & (e[:, o1] < index.shape[o1]) & (e[:, o2] < index.shape[o2])]
        def cell(d1, d2):
            c = e.copy(); c[:, o1] -= d1; c[:, o2] -= d2
            return index[c[:, 0], c[:, 1], c[:, 2]]
        q = np.stack([cell(1, 1), cell(0, 1), cell(0, 0), cell(1, 0)], axis=1)
        flip = ~a[e[:, 0], e[:, 1], e[:, 2]]
        q[flip] = q[flip][:, ::-1]
        quads.append(q)
    return verts, np.vstack(quads)

def colours(p):
    """Per-vertex (black, wool, cavity, ear) for points in the skull frame."""
    body = flesh(p)
    ear_d = ears(p)
    is_ear = np.clip((0.6 - ear_d) / 0.5, 0, 1) * np.clip((body - 0.15) / 0.7, 0, 1)
    woolly = wool_mask(p) * (1.0 - is_ear)
    # Valais Blacknose: black from the eyes forward and on the ears; a short brown
    # band of thinning hair where the wool starts.
    black = np.maximum(is_ear, sstep(-0.3, 1.5, p[:, 0] - wool_edge(p)))
    _, cav = groove_dist(p)
    # Between the locks it is dark: the same masks darken the wool there.
    cav = np.maximum(cav, woolly * 0.45 * np.clip(1.0 - lock_height(p) / 0.55, 0.0, 1.0) ** 1.2)
    # The hollow of each ear is shaded a little, like the other cavities.
    for e in (EAR_L, EAR_R):
        d2 = ((p[:, None, :] - e.c[None, ::6, :]) ** 2).sum(-1)
        i = d2.argmin(1) * 6
        r = p - e.c[i]
        v = (r * e.n[i]).sum(-1) - e.cup[i] * (r * e.w[i]).sum(-1) ** 2 / np.maximum(e.half[i], 0.5)
        cav = np.maximum(cav, 0.35 * is_ear * (v > 0.1) * (d2.min(1) < 30))
    return np.stack([black, woolly, cav, is_ear], axis=1)

def keep_weight(p):
    """Where decimation should spend triangles: the face, least of all what the neck hides."""
    m = mirror(p)
    w = 0.25 + 0.30 * sstep(-3.0, 3.0, p[:, 0]) + 0.15 * sstep(4.0, 12.0, p[:, 0])
    w += 0.3 * np.clip(1.0 - np.linalg.norm(m - EYE, axis=1) / 6.0, 0, 1)
    w += 0.3 * np.clip(1.0 - np.linalg.norm(m - np.array((38.0, 2.5, 5.5)), axis=1) / 7.0, 0, 1) * 1.7
    return np.clip(w, 0.0, 1.0)

def round_off_by_horns(me):
    """The decimated mesh keeps a lock as a peak or two. Seen from an arm's length, where one can stand by the horns,
    those are bare spikes against the horn, so the wool within 5 m of them is smoothed until it is round."""
    import horns
    from mathutils.kdtree import KDTree
    pts = np.concatenate([horns.horn(side)[0] for side in (1, -1)]); kd = KDTree(len(pts))
    for i, p in enumerate(pts): kd.insert(p, i)
    kd.balance()
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    e = np.empty(len(me.edges) * 2, dtype=np.int64); me.edges.foreach_get("vertices", e); e = e.reshape(-1, 2)
    near = np.array([kd.find(p)[2] for p in co])
    w = sstep(5.0, 2.5, near) * colours(np.stack([(co - _O) @ _U, (co - _O) @ _L, (co - _O) @ _UP], axis=1))[:, 1]
    count = np.maximum(np.bincount(e.ravel(), minlength=len(co)), 1)
    for k in range(10):
        mean = np.zeros_like(co)
        for a, b in ((0, 1), (1, 0)): np.add.at(mean, e[:, a], co[e[:, b]])
        co += (mean / count[:, None] - co) * (w * (0.55 if k % 2 == 0 else -0.50))[:, None]    # there and nearly back, so it does not shrink
    me.vertices.foreach_set("co", co.ravel()); me.update()

def main(out, voxel=0.2):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    lid = plan_grooves()
    verts, quads = surface_nets((-11.0, -24.0, -6.0), (42.0, 27.0, 27.0), voxel)
    world = to_world(verts)
    me = bpy.data.meshes.new("Head")
    me.vertices.add(len(world)); me.vertices.foreach_set("co", world.ravel())
    me.loops.add(quads.size); me.loops.foreach_set("vertex_index", quads.ravel())
    me.polygons.add(len(quads))
    me.polygons.foreach_set("loop_start", np.arange(0, quads.size, 4))
    me.polygons.foreach_set("loop_total", np.full(len(quads), 4))
    me.polygons.foreach_set("use_smooth", np.ones(len(quads), dtype=bool))
    me.update(); me.validate()
    head = bpy.data.objects.new("Head", me); bpy.context.collection.objects.link(head)
    bpy.context.view_layer.objects.active = head; head.select_set(True)
    vg = head.vertex_groups.new(name="keep")
    for i, w in enumerate(keep_weight(verts)): vg.add([i], float(w), "REPLACE")
    lashes = 92 * 6
    dec = head.modifiers.new("Decimate", "DECIMATE")
    dec.ratio = (TRIS - lashes - 60) / (len(quads) * 2)
    dec.vertex_group = "keep"; dec.invert_vertex_group = True; dec.vertex_group_factor = 2.5
    bpy.ops.object.modifier_apply(modifier=dec.name)

    round_off_by_horns(head.data)

    # Lashes: 46 tapering dark cards along each closed lid, fanning out over the cheek.
    import bmesh as _bm
    from mathutils.bvhtree import BVHTree
    bm = _bm.new(); bm.from_mesh(head.data)
    tree = BVHTree.FromBMesh(bm)
    roots = []; extra = []   # extra: colours of the cards, in the order their vertices are made
    rng = np.random.default_rng(3)
    def card(root, w, bend, end, rgba):
        """A tapering two-sided hair card: root, a bend, a point."""
        ring = [root - w, root + w, root + bend + w * 0.6, root + bend - w * 0.6]
        tip = root + bend + end
        for back in (False, True):
            v = [bm.verts.new(x) for x in ring] + [bm.verts.new(tip)]
            extra.extend([rgba] * 5)
            for f in ((0, 1, 2, 3), (3, 2, 4)):
                bm.faces.new([v[i] for i in (reversed(f) if back else f)])
    solid = len(bm.verts)
    for side in (1, -1):
        flip = np.array((1.0, side, 1.0))
        out_w = Vector(to_world((EYE_OUT * flip)[None])[0] - _O)
        fwd_w = Vector(to_world((EYE_FWD * flip)[None])[0] - _O)
        up_w = Vector(to_world((EYE_UP * flip)[None])[0] - _O)
        for k in range(46):
            s = -1.0 + 2.0 * k / 45.0
            eye = EYE + EYE_FWD * s * (LID_HALF - 0.1) + EYE_UP * (lid_line(s) + 0.12) + EYE_OUT * 6.0
            probe = Vector(to_world((eye * flip)[None])[0])
            hit = tree.ray_cast(probe, -out_w)
            if hit[0] is None: continue
            root = hit[0] - out_w * 0.05
            roots.append(np.array(root))
            long = (0.75 + 0.35 * float(rng.random())) * (1.0 - 0.35 * s * s)
            fan = fwd_w * (0.30 * s + 0.12 * float(rng.normal()))
            card(root, fwd_w * 0.055, (out_w * 0.45 - up_w * 0.30 + fan * 0.4) * long, (out_w * 0.42 - up_w * 0.10 + fan * 0.6) * long, (1.0, 0.0, 0.7, 0.0))
    bm.to_mesh(head.data); bm.free()

    # Colour every vertex from the same field the surface came from.
    co = np.empty(len(head.data.vertices) * 3); head.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    rel = co - _O
    local = np.stack([rel @ _U, rel @ _L, rel @ _UP], axis=1)
    rgba = colours(local)
    if extra: rgba[solid:] = np.array(extra)    # the cards know their own colours
    # Normals come from the field too: they keep the shape of locks and creases the triangles are too few for.
    me = head.data
    nrm = np.empty(len(me.vertices) * 3); me.vertices.foreach_get("normal", nrm); nrm = nrm.reshape(-1, 3)
    g = normal(local[:solid], field, 0.12); wide = normal(local[:solid], field, 0.5); soft = rgba[:solid, 1:2]
    g = g * (1.0 - soft) + wide * soft; g /= np.linalg.norm(g, axis=1)[:, None]      # wool has no hard creases
    g = g[:, 0:1] * _U + g[:, 1:2] * _L + g[:, 2:3] * _UP
    fine = (g * nrm[:solid]).sum(-1) > 0.3
    nrm[:solid][fine] = g[fine]
    me.calc_loop_triangles()
    tris = np.empty(len(me.loop_triangles) * 3, dtype=np.int64); me.loop_triangles.foreach_get("vertices", tris); tris = tris.reshape(-1, 3)
    nv, nt = meshbytes.write_raw(out, co.tolist(), nrm.tolist(), rgba.tolist(), tris.tolist())
    print(f"[head] {nv} verts, {nt} tris, dims {[round(x, 1) for x in head.dimensions]}")
    fuzz(os.path.join(os.path.dirname(out), "HeadFuzz.bytes"), co, nrm, rgba, tris[(tris < solid).all(1)])
    outline()

# ---------------------------------------------------------------- fuzz
FACE, EAR, WOOL, LAP = 0, 1, 2, 3    # what a card is (HeadFuzz.shader)

def fuzz(out, co, nrm, rgba, tris):
    """Roots of the cards of hair and lock tips that soften the head's outline (HeadFuzz.shader
    stands them up). Four vertices each at the same point: the normal is the way the card points,
    colour R which corner, G random, B length / 1.6 m, A what it is."""
    rng = np.random.default_rng(11)
    cards = []       # position, direction, length, kind
    a, b, c = (co[tris[:, k]] for k in range(3))
    area = 0.5 * np.linalg.norm(np.cross(b - a, c - a), axis=1)
    def scatter(n, weight, rng=rng):
        """n even-ish points over the surface, as (position, normal, colour)."""
        w = area * weight(rgba[tris].mean(1), co[tris].mean(1)); cum = np.cumsum(w)
        at = np.searchsorted(cum, (np.arange(n) + rng.random(n)) / n * cum[-1]).clip(0, len(w) - 1)
        u, v = rng.random(n), rng.random(n); flip = u + v > 1; u[flip], v[flip] = 1 - u[flip], 1 - v[flip]
        k = np.stack([1 - u - v, u, v], axis=1)[:, :, None]
        n3 = (nrm[tris[at]] * k).sum(1); n3 /= np.linalg.norm(n3, axis=1)[:, None]
        return (co[tris[at]] * k).sum(1), n3, (rgba[tris[at]] * k).sum(1)
    local = lambda q: np.stack([(q - _O) @ _U, (q - _O) @ _L, (q - _O) @ _UP], axis=1)
    # The face and the backs of the ears: very short, seen only along the outline.
    p, n, k = scatter(1500, lambda m, q: (m[:, 0] > 0.9) * (m[:, 2] < 0.3) * (q[:, 2] > 0.8))
    cards += [(p[i], n[i], 0.22 + 0.16 * rng.random(), FACE) for i in range(len(p)) if local(p[i:i + 1])[0, 0] < 35.0 or n[i, 2] > 0.3]
    # Lock tips over the topknot and the cheeks, along the outline.
    p, n, k = scatter(900, lambda m, q: (m[:, 1] > 0.6) * (local(q)[:, 0] > -7.0) * (q[:, 2] > 0.5))
    cards += [(p[i], n[i], 0.45 + 0.4 * rng.random(), WOOL) for i in range(len(p))]
    # Locks that hang over the edge of the wool onto the dark hair.
    edge = lambda m, q: (np.abs(m[:, 1] - 0.45) < 0.25) * (m[:, 3] < 0.05) * (q[:, 2] > 0.6)
    p, n, k = scatter(460, edge)
    q = local(p); e = 0.3
    slope = (lock_down(q + np.array((e, 0, 0))) - lock_down(q), lock_down(q + np.array((0, e, 0))) - lock_down(q), lock_down(q + np.array((0, 0, e))) - lock_down(q))
    way = slope[0][:, None] * _U + slope[1][:, None] * _L + slope[2][:, None] * _UP
    way -= n * (way * n).sum(1)[:, None]; way /= np.linalg.norm(way, axis=1)[:, None] + 1e-6
    way = way + n * 0.12; way /= np.linalg.norm(way, axis=1)[:, None]
    cards += [(p[i] - way[i] * 0.25, way[i], 0.50 + 0.45 * rng.random(), LAP) for i in range(len(p))]
    # The rim of each ear: soft hair standing out all round, in three sprays that melt together.
    for ear in (EAR_L, EAR_R):
        for i in range(330):
            t = 0.10 + 0.90 * ((i // 2) + rng.random()) / 165.0
            j = min(len(ear.c) - 1, int(t * (len(ear.c) - 1))); side = 1.0 if i % 2 else -1.0
            h = max(0.0, ear.half[j] - ear.rad[j] * 0.75)
            at_edge = ear.c[j] + ear.w[j] * side * h + ear.n[j] * ear.cup[j] * h * h / max(ear.half[j], 0.5)
            spray = rng.uniform(-0.75, 0.75)
            d = ear.w[j] * side * (1.0 - 0.75 * t ** 6) + ear.n[j] * spray + ear.t[j] * (0.45 + 0.9 * t ** 3)
            d = d @ np.stack([_U, _L, _UP]); d /= np.linalg.norm(d)
            cards.append((to_world(at_edge[None])[0], d, 0.42 + 0.30 * rng.random(), EAR))
    # Up close those tips are as wide as a door, so a second, much finer set takes their place (HeadFuzz.shader knows
    # it by its length). Most of them stand where one can: at the back of the head and round the horns.
    fine = np.random.default_rng(41)
    p, n, k = scatter(1500, lambda m, q: (m[:, 1] > 0.6) * (local(q)[:, 0] > -9.0) * (q[:, 2] > 6.0) * np.where(local(q)[:, 0] < 4.0, 4.0, 1.0), fine)
    cards += [(p[i], n[i], 0.10 + 0.07 * fine.random(), WOOL) for i in range(len(p))]
    # A collar of locks where each horn comes out of the wool, lying along it: no hard line between the two.
    import horns
    for side in (1, -1):
        skin, out_n, _, _, way, _ = horns.horn(side); m = horns.SEGS + 1; skin, out_n, way = (x.reshape(-1, m, 3) for x in (skin, out_n, way))
        for i in range(170):
            j = i / 170.0 * horns.SEGS; f = j % 1.0; j = int(j)
            line = skin[:200, j] * (1 - f) + skin[:200, j + 1] * f; q = line - _O
            clear = np.nonzero(flesh(np.stack([q @ _U, q @ _L, q @ _UP], axis=1)) > 0.05)[0]
            if not len(clear) or line[clear[0], 2] < 6.0: continue
            r = clear[0]; d = way[r, j] * 0.75 + out_n[r, j] * (0.16 + 0.5 * fine.random() ** 2) + np.cross(way[r, j], out_n[r, j]) * fine.uniform(-0.45, 0.45)
            d /= np.linalg.norm(d); cards.append((line[r] - d * 0.22 + out_n[r, j] * 0.03, d, 0.45 + 0.45 * fine.random(), LAP))
    order = rng.permutation(len(cards)); pos, dirs, cols, quads = [], [], [], []
    for i in order:
        at, d, long, kind = cards[i]; r = float(rng.random()); v = len(pos)
        for corner in range(4):
            pos.append(tuple(at)); dirs.append(tuple(d)); cols.append((corner / 3.0 + 0.001, r, long / 1.6, kind / 3.0 + 0.001))
        quads += [(v, v + 2, v + 1), (v + 1, v + 2, v + 3)]
    nv, nt = meshbytes.write_raw(out, pos, dirs, cols, quads)
    print(f"[fuzz] {len(cards)} cards, {nt} tris")

def lock_down(p):
    return np.sqrt((p[:, 0] - WHORL) ** 2 + p[:, 1] ** 2) + 0.9 * np.clip(19.5 - p[:, 2], 0.0, None)

def outline():
    """Where the head meets the grass, for HeadGround.cs: metres along, and out to each side."""
    rows = []
    for a in np.arange(0.0, 41.0, 1.0):
        b = np.arange(-16.0, 16.0, 0.05)
        w = np.array(P0) + a * np.array(U) + b[:, None] * np.array(S) + np.array((0, 0, 0.12)); q = w - _O
        d = np.maximum(flesh(np.stack([q @ _U, q @ _L, q @ _UP], axis=1)), 0); inside = b[d <= 0]
        if len(inside): rows.append((a, inside.min(), inside.max()))
    print("[outline]", ", ".join(f"{{ {a:.0f}f, {l:.1f}f, {r:.1f}f }}" for a, l, r in rows))

if __name__ == "__main__":
    vox = float(sys.argv[sys.argv.index("--voxel") + 1]) if "--voxel" in sys.argv else 0.2
    outs = [a for a in sys.argv[1:] if a.endswith(".bytes")]
    main(outs[-1] if outs else "/tmp/Head.bytes", vox)

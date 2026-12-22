"""The gloved right hand that holds each hand tool (tools 0-4) in first person.

Run headless:  python3 hand.py [out-dir]     (default: Assets/Resources/Models)
A worn tan leather work glove with darker seams, a flared cuff and a dark sleeve that runs
off the bottom of the screen. One procedural hand, posed once per tool and written in that
tool's model space (tools.py: metres, Blender axes, pivot at the origin, scissors OPEN as
ToolView rests them), so ToolView parents the parts to the tool's holder with no offset:
  Hand<Tool>P   palm, cuff, sleeve and whatever does not move
  Hand<Tool>F   the fingers that ride on one blade     (scissors and shears only)
  Hand<Tool>T   the thumb that rides on the other      (scissors only)
ToolView moves F and T with the blades: each part turns about a hinge (knuckles, thumb
base) so that one tracked point stays on its blade. The hinges and tracked points are
printed as C# at the end; paste them into ToolView's HandFollow, HandPoint and HandHinge.
Vertex colour is the glove's own colour (sRGB) for Glove.shader; alpha is leather sheen
(0 = cloth sleeve).
The hand frame: origin at the wrist, +Y to the fingertips, +Z out of the back of the
hand, thumb on -X.
"""
import math, os, sys, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

TAN = np.array([0.78, 0.57, 0.29]); SEAM = np.array([0.27, 0.16, 0.08]); CUFF = np.array([0.72, 0.64, 0.49])
HEM = np.array([0.27, 0.17, 0.10]); CLOTH = np.array([0.15, 0.17, 0.20]); GRIME = np.array([0.43, 0.33, 0.24])
OPEN = 14.0   # degrees each scissor half swings open (ToolView.Open)


# --- small maths ---------------------------------------------------------------------

def Rx(d):
    a = math.radians(d); c, s = math.cos(a), math.sin(a); return np.array([[1, 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1.0]])
def Ry(d):
    a = math.radians(d); c, s = math.cos(a), math.sin(a); return np.array([[c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1.0]])
def Rz(d):
    a = math.radians(d); c, s = math.cos(a), math.sin(a); return np.array([[c, -s, 0, 0], [s, c, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1.0]])
def T(x, y=None, z=None):
    m = np.eye(4); m[:3, 3] = (x, y, z) if y is not None else x; return m
def unit(v):
    v = np.asarray(v, float); return v / max(1e-12, np.linalg.norm(v))
def frame(origin, y, z):
    """Hand frame from the fingertip direction and (roughly) the back-of-hand direction."""
    y = unit(y); z = unit(np.asarray(z, float) - y * np.dot(z, y)); x = np.cross(y, z)
    m = np.eye(4); m[:3, 0] = x; m[:3, 1] = y; m[:3, 2] = z; m[:3, 3] = origin; return m
def xf(m, p): return m[:3, :3] @ np.asarray(p, float) + m[:3, 3]
def blade(p, side):
    """A point on half A (side +1) or B (-1) of a closed scissor model, moved to the open pose."""
    a = math.radians(OPEN * side); c, s = math.cos(a), math.sin(a)
    return np.array([p[0] * c + p[1] * s, -p[0] * s + p[1] * c, p[2] if len(p) > 2 else 0.0])
def noise(p):
    return 0.5 + 0.5 * math.sin(p[0] * 311.0 + math.sin(p[1] * 173.0) * 2.1 + p[2] * 257.0) * math.sin(p[1] * 419.0 + p[2] * 97.0 + 1.3)


class Mesh:
    def __init__(self): self.pos = []; self.col = []; self.tris = []
    def ring(self, pts, cols):
        i = len(self.pos); self.pos += [tuple(p) for p in pts]; self.col += [tuple(c) for c in cols]; return list(range(i, i + len(pts)))
    def join(self, a, b):
        n = len(a)
        for k in range(n):
            j = (k + 1) % n
            if len(b) == 1: self.tris.append((a[k], a[j], b[0]))
            else: self.tris += [(a[k], a[j], b[j]), (a[k], b[j], b[k])]
    def loft(self, rings, cap0=False, cap1=True):
        """rings: [(points, colours)]. A one-point ring is a pole."""
        ids = [self.ring(*r) for r in rings]
        for a, b in zip(ids, ids[1:]): self.join(a, b)
        if cap0: self.join(list(reversed(ids[0])), self.ring([np.mean(rings[0][0], axis=0)], [rings[0][1][0]]))
        return ids
    def normals(self):
        p = np.array(self.pos); n = np.zeros_like(p)
        for a, b, c in self.tris:
            fn = np.cross(p[b] - p[a], p[c] - p[a]); n[a] += fn; n[b] += fn; n[c] += fn
        ln = np.linalg.norm(n, axis=1, keepdims=True)
        return n / np.maximum(ln, 1e-12)


def shade(base, p, k=1.0, sheen=1.0):
    c = np.asarray(base) * k * (0.93 + 0.12 * noise(p))
    return (c[0], c[1], c[2], sheen)


# --- fingers ---------------------------------------------------------------------------

ANG = [math.radians(a) for a in (0, 17, 52, 90, 128, 163, 180, 197, 232, 270, 308, 343)]   # 0 and 180 are the side seams

def chain(F0, lens, r, flex, taper=0.86, bury=0.014):
    """Walks a finger from its knuckle frame. flex: degrees of curl at each joint (toward
    the palm, -Z). Returns stations: (frame, radius, crease 0..1, u 0..1, bone)."""
    st = []; total = sum(lens); done = 0.0; F = F0.copy()
    st.append((F @ T(0, -bury, 0), r, 0.0, 0.0, 0))
    n = len(lens); arcs = []
    for i in range(n):
        th = flex[i]; k = max(1, int(math.ceil(abs(th) / 30.0))) if abs(th) > 1 else 0
        arcs.append((th, k, (r * 0.9) * math.tan(math.radians(abs(th)) / (2 * k)) if k else 0.0))
    for i in range(n):
        th, k, d = arcs[i]; rr = r * (1 - (1 - taper) * done / total)
        if k == 0: st.append((F.copy(), rr * 1.03, 0.0, done / total, i))
        for j in range(k):
            F = F @ T(0, d, 0) @ Rx(-th / k) @ T(0, d, 0)
            st.append((F.copy(), rr * 1.04, min(1.0, abs(th) / 70.0) if 0 < j + 1 < k or k == 1 else 0.5 * min(1.0, abs(th) / 70.0), done / total, i))
        nxt = arcs[i + 1] if i + 1 < n else (0, 0, 0.0)
        tipr = r * taper if i == n - 1 else 0.0
        straight = max(0.25 * lens[i], lens[i] - k * d - nxt[1] * nxt[2] - tipr)
        for s in (0.5, 1.0):
            F = F @ T(0, straight * 0.5, 0); done += lens[i] * 0.5
            rr = r * (1 - (1 - taper) * done / total)
            st.append((F.copy(), rr, 0.0, done / total, i))
    return st

def centre(st): return [s[0][:3, 3] for s in st]

def finger_mesh(mesh, st, flat=0.92, tip_wear=0.8, colour=TAN):
    rings = []
    for F, r, crease, u, bone in st:
        pts, cols = [], []
        for k, a in enumerate(ANG):
            seam = k in (0, 6); palmar = k >= 7
            rr = r * (1.05 if seam else 1.0)
            p = xf(F, (rr * math.cos(a), 0, rr * flat * math.sin(a)))
            kk = 1.0
            if palmar: kk *= 0.9 - 0.3 * crease * (1.0 if k in (8, 9, 10) else 0.4)
            elif k in (2, 3, 4): kk *= 1.0 + 0.06 * crease      # stretched pale over the knuckle
            if u > 0.82: kk *= tip_wear + (1 - tip_wear) * (1 - (u - 0.82) / 0.18)
            kk *= 0.66 + 0.34 * min(1.0, u / 0.16)               # darker where it is sewn to the palm
            base = SEAM if seam else (colour * 0.7 + GRIME * 0.3 if palmar else colour)
            pts.append(p); cols.append(shade(base, p, kk))
        rings.append((pts, cols))
    F, r = st[-1][0], st[-1][1]
    for ph in (38, 66):
        s, c = math.sin(math.radians(ph)), math.cos(math.radians(ph)); pts, cols = [], []
        for k, a in enumerate(ANG):
            p = xf(F, (r * c * math.cos(a), r * s, r * flat * c * math.sin(a)))
            pts.append(p); cols.append(shade(SEAM if k in (0, 6) else colour * 0.75 + GRIME * 0.25, p, tip_wear))
        rings.append((pts, cols))
    p = xf(F, (0, r * 0.98, 0)); rings.append(([p], [shade(SEAM, p, 1.0)]))
    mesh.loft(rings, cap0=True)


def fit(x0, lo, hi, cost, steps=(20, 10, 5, 2.5, 1.0), rounds=3):
    x = list(x0); best = cost(x)
    for st in steps:
        for _ in range(rounds):
            moved = False
            for i in range(len(x)):
                for d in (st, -st):
                    y = list(x); y[i] = min(hi[i], max(lo[i], y[i] + d))
                    c = cost(y)
                    if c < best - 1e-12: x, best, moved = y, c, True
            if not moved: break
    return x, best

def seg_dist(p, a, b):
    ab = b - a; t = np.clip(np.dot(p - a, ab) / max(1e-12, np.dot(ab, ab)), 0, 1); return np.linalg.norm(p - (a + ab * t))

def surface(p, caps):
    """Signed distance from p to the nearest capsule (a, b, radius)."""
    return min(seg_dist(p, np.asarray(a, float), np.asarray(b, float)) - r for a, b, r in caps)


# --- the hand ---------------------------------------------------------------------------

FINGERS = {  # knuckle (hand frame), bone lengths, glove radius
    "index":  ((-0.0325, 0.094, 0.000), (0.046, 0.027, 0.024), 0.0112),
    "middle": ((-0.0105, 0.100, 0.002), (0.050, 0.031, 0.025), 0.0115),
    "ring":   (( 0.0115, 0.096, 0.000), (0.046, 0.029, 0.025), 0.0108),
    "pinky":  (( 0.0320, 0.086, -0.003), (0.037, 0.022, 0.023), 0.0098),
}
THUMB = ((-0.027, 0.024, -0.010), (0.044, 0.034, 0.030), 0.0150)
PALM = [(-0.014, 0.0300, 0.0205), (0.0, 0.0315, 0.0210), (0.02, 0.0375, 0.0200), (0.045, 0.0435, 0.0188), (0.07, 0.0462, 0.0178),
        (0.09, 0.0468, 0.0168), (0.102, 0.0452, 0.0142), (0.110, 0.0405, 0.0092)]
PALM_N = 22

def palm_point(a, y, w, t, slant=1.0):
    c, s = math.cos(a), math.sin(a); e = 0.72
    x = w * math.copysign(abs(c) ** e, c); z = t * math.copysign(abs(s) ** e, s)
    k = min(1.0, max(0.0, y / 0.09))
    yy = y - 0.115 * x * k * slant + 0.006 * k * (1 - min(1.0, (x / w) ** 2))   # the knuckle line slants back toward the little finger and arches
    # the ball of the thumb and the heel of the hand
    g = math.exp(-(((x + 0.028) / 0.02) ** 2 + ((y - 0.035) / 0.03) ** 2))
    h = math.exp(-(((x - 0.028) / 0.018) ** 2 + ((y - 0.03) / 0.03) ** 2))
    if z < 0: z -= 0.011 * g + 0.005 * h
    x -= 0.006 * g * (1 if z < 0.005 else 0.3)
    return np.array([x, yy, z])

def finger_frame(H, name, spread=0.0):
    k, lens, r = FINGERS[name]
    return H @ T(*k) @ Rz(spread)

def thumb_frame(H, a, b, c):
    """a swings the thumb out to the side, b drops it under the palm, c rolls it to face the fingers."""
    return H @ T(*THUMB[0]) @ Rz(a) @ Rx(-b) @ Ry(c)


def build(H, pose, parts):
    """pose: {finger: (spread, f1, f2, f3)}, thumb: (a, b, c, f1, f2), forearm: direction
    to the elbow (model axes), sleeve: metres. parts: {finger or 'thumb': 'F' or 'T'}.
    Returns {part: Mesh}."""
    out = {}
    def M(k):
        k = parts.get(k, "P")
        if k not in out: out[k] = Mesh()
        return out[k]
    for name, (k, lens, r) in FINGERS.items():
        sp, f1, f2, f3 = pose[name]
        finger_mesh(M(name), chain(finger_frame(H, name, sp), lens, r, (f1, f2, f3)))
    a, b, c, f1, f2 = pose["thumb"]
    finger_mesh(M("thumb"), chain(thumb_frame(H, a, b, c), THUMB[1], THUMB[2], (0, f1, f2), taper=0.78, bury=0.006), flat=0.9)

    m = M("palm")
    rings = []
    for y, w, t in PALM:
        pts, cols = [], []
        for k in range(PALM_N):
            al = 2 * math.pi * k / PALM_N; q = palm_point(al, y, w, t); p = xf(H, q)
            back = math.sin(al) > 0.15
            kk = 1.0 if back else 0.86
            if y > 0.1: kk *= 0.8                      # the seam where the fingers are sewn on
            if y < 0.004: kk *= 0.8
            pts.append(p); cols.append(shade(TAN if back else TAN * 0.65 + GRIME * 0.35, p, kk))
        rings.append((pts, cols))
    p = xf(H, (0, 0.1135, 0)); rings.append(([p], [shade(SEAM, p)]))
    m.loft(rings, cap0=True)
    # three stitched darts on the back of the hand, and a welt across the knuckles
    for al, y0, y1 in ((62, 0.03, 0.088), (90, 0.026, 0.092), (118, 0.03, 0.088)):
        pts = []
        for i in range(6):
            y = y0 + (y1 - y0) * i / 5
            w, t = np.interp(y, [s[0] for s in PALM], [s[1] for s in PALM]), np.interp(y, [s[0] for s in PALM], [s[2] for s in PALM])
            pts.append(xf(H, palm_point(math.radians(al), y, w, t) + np.array([0, 0, 0.0006])))
        welt(m, pts, 0.0011, H[:3, 2])
    pts = []
    for i in range(9):                                  # the strap across the knuckles
        al = math.radians(28 + 124 * i / 8); y = 0.079
        w, t = np.interp(y, [s[0] for s in PALM], [s[1] for s in PALM]), np.interp(y, [s[0] for s in PALM], [s[2] for s in PALM])
        pts.append(xf(H, palm_point(al, y, w, t) * np.array([1.012, 1, 1.03])))
    welt(m, pts, 0.0042, None, H[:3, 1])
    # cuff: gathered at the wrist, flaring to a bound hem; then the sleeve
    f = unit(pose["forearm"]); d0 = -H[:3, 1]; e1 = H[:3, 0].copy(); p = xf(H, (0, 0.014, 0)); path = []
    stations = [0.0, 0.012, 0.022, 0.032, 0.044, 0.058, 0.074, 0.090, 0.104]
    rad = [(0.0385, 0.0232), (0.0362, 0.0236), (0.0346, 0.0240), (0.0340, 0.0246), (0.0346, 0.0262), (0.0358, 0.0284), (0.0376, 0.0306), (0.0392, 0.0324), (0.0402, 0.0334)]
    s_prev = 0.0; frames = []
    for s in stations:
        t = min(1.0, s / 0.036); t = t * t * (3 - 2 * t)
        d = unit(d0 * (1 - t) + f * t)
        p = p + d * (s - s_prev); s_prev = s
        e1 = unit(e1 - d * np.dot(e1, d)); e2 = np.cross(d, e1)
        frames.append((p.copy(), d.copy(), e1.copy(), e2.copy()))
    NC = 16
    def cring(fr, rx, rz, colour, k=1.0, sheen=1.0, n=NC):
        pts, cols = [], []
        for i in range(n):
            al = 2 * math.pi * i / n
            q = fr[0] + fr[2] * (rx * math.cos(al)) + fr[3] * (rz * math.sin(al))
            seam = (i == 0) and sheen > 0
            pts.append(q); cols.append(shade(SEAM if seam else colour, q, k, sheen))
        return pts, cols
    rings = []
    for i, (fr, (rx, rz)) in enumerate(zip(frames, rad)):
        gathered = i in (2, 3)
        rings.append(cring(fr, rx, rz, TAN * 0.9 if i < 2 else SEAM * 1.5 if gathered else CUFF, 0.85 if gathered else 1.0, 1.0 if i < 4 else 0.35))
    end = frames[-1]; rx, rz = rad[-1]
    def at(ds): return (end[0] + end[1] * ds, end[1], end[2], end[3])
    rings.append(cring(at(0.002), rx + 0.0022, rz + 0.0022, HEM))
    rings.append(cring(at(0.009), rx + 0.0022, rz + 0.0022, HEM))
    rings.append(cring(at(0.011), rx - 0.001, rz - 0.001, HEM, 0.8))
    rings.append(cring(at(0.004), rx - 0.006, rz - 0.006, HEM, 0.45))
    m.loft(rings, cap0=False)
    wf = frames[3]
    def ats(ds): return (wf[0] + f * ds, f, end[2], end[3])
    L = pose.get("sleeve", 0.42)
    rings = [cring(ats(0.0), 0.029, 0.023, CLOTH, 0.7, 0.0, 12), cring(ats(0.07), 0.0335, 0.028, CLOTH, 0.8, 0.0, 12),
             cring(ats(0.07 + L * 0.5), 0.0365, 0.032, CLOTH, 1.0, 0.0, 12), cring(ats(0.07 + L), 0.040, 0.036, CLOTH, 1.0, 0.0, 12)]
    ids = m.loft(rings, cap0=True)
    q = wf[0] + f * (0.07 + L); m.join(ids[-1], m.ring([q], [shade(CLOTH, q, 1.0, 0.0)]))
    elbow = wf[0] + f * (0.07 + L)
    return out, elbow

def welt(mesh, pts, r, up, side=None):
    """A raised seam along pts. With side given it is a flat strap r wide to each side."""
    rings = []
    for i, p in enumerate(pts):
        d = unit(pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])
        if side is not None: s = unit(side - d * np.dot(side, d)); u = np.cross(s, d); thick = 0.0014 / r
        else: s = unit(np.cross(d, up)); u = np.cross(s, d); thick = 1.0
        rr = r * (0.4 if i in (0, len(pts) - 1) and side is None else 1.0)
        ring = [p + s * rr * 1.5, p + u * rr * thick, p - s * rr * 1.5, p - u * rr * 0.2 * thick]
        rings.append((ring, [shade(SEAM, q, 1.0) for q in ring]))
    mesh.loft(rings)


# --- grips ------------------------------------------------------------------------------

def wrap(H, name, caps, guess, spread=0.0, lo=(0, 0, 0), hi=(95, 110, 80)):
    """Curls one finger until its pads rest on the capsules."""
    k, lens, r = FINGERS[name] if name != "thumb" else THUMB
    def cost(x):
        st = chain(finger_frame(H, name, spread), lens, r, x)
        c = 0.0
        for F, rr, _, u, bone in st[2:]:
            sd = surface(F[:3, 3], caps) - rr * 0.92
            c += (sd * sd) * (12.0 if sd < 0 else 1.0 if bone > 0 else 0.25)
        return c + 2e-8 * (x[2] - 0.6 * x[1]) ** 2
    x, c = fit(guess, lo, hi, cost)
    return (spread, x[0], x[1], x[2])

def reach(H, name, target, direction, guess, spread=0.0, lo=(-10, 0, 0), hi=(95, 110, 80), bone=1, w_dir=0.0004, caps=None):
    """Curls one finger so the middle of a bone sits on target, pointing along direction."""
    k, lens, r = FINGERS[name]
    def cost(x):
        st = chain(finger_frame(H, name, spread), lens, r, x)
        pts = [s for s in st if s[4] == bone]; F = pts[len(pts) // 2 + (0 if len(pts) % 2 else 0)][0]
        c = np.sum((F[:3, 3] - target) ** 2) + w_dir * (1 - np.dot(F[:3, 1], direction))
        if caps:
            for G, rr, _, u, b in st[2:]:
                sd = surface(G[:3, 3], caps) - rr * 0.9
                if sd < 0: c += 4 * sd * sd
        return c + 2e-8 * (x[2] - 0.6 * x[1]) ** 2
    x, c = fit(guess, lo, hi, cost)
    return (spread, x[0], x[1], x[2])

def thumb_reach(H, target, direction, guess, lo=(-20, -10, -60, 0, 0), hi=(80, 90, 90, 60, 80), w_dir=0.0004, caps=None, tip=True, hug=0.0):
    def cost(x):
        st = chain(thumb_frame(H, x[0], x[1], x[2]), THUMB[1], THUMB[2], (0, x[3], x[4]), taper=0.78, bury=0.006)
        F = st[-1][0] if tip else [s for s in st if s[4] == 2][0][0]
        c = np.sum((F[:3, 3] - target) ** 2) + w_dir * (1 - np.dot(F[:3, 1], direction))
        if caps:
            for G, rr, _, u, b in st[2:]:
                sd = surface(G[:3, 3], caps) - rr * 0.9
                if sd < 0: c += 4 * sd * sd
                elif b > 0: c += hug * sd * sd
        return c + 1e-8 * sum((v - g) ** 2 for v, g in zip(x, guess))
    x, c = fit(guess, lo, hi, cost)
    return tuple(x)

def ellipse_caps(c, rx, ry, r, side, n=14):
    """A scissor loop (closed-model centre and radii) as capsules in the open pose."""
    pts = [blade((c[0] + rx * math.cos(2 * math.pi * k / n), c[1] + ry * math.sin(2 * math.pi * k / n), c[2] if len(c) > 2 else 0.0), side) for k in range(n)]
    return [(pts[k], pts[(k + 1) % n], r) for k in range(n)]

def seat(Hr, q, target):
    """Moves a hand frame (rotation only) so its point q lands on target."""
    H = Hr.copy(); H[:3, 3] = 0; H[:3, 3] = np.asarray(target, float) - H[:3, :3] @ np.asarray(q, float); return H

def forearm(H, ulnar=0.0, extend=0.0):
    """Direction to the elbow for a wrist bent toward the little finger and/or back."""
    a, e = math.radians(ulnar), math.radians(extend)
    return unit(-H[:3, 1] * math.cos(a) * math.cos(e) + H[:3, 0] * math.sin(a) + H[:3, 2] * math.sin(e))

def barrel_grip(axis_pt, R, psi, oblique, q=(0.0, 0.074, -0.0205), thumb=None, ulnar=25.0, extend=0.0, caps=None, sleeve=0.42, fingers=None):
    """A fist round a handle that runs along +Y: thumb toward the front, palm on the right
    of the handle and rolled psi degrees over the top, the handle crossing the palm at
    `oblique` degrees (a sabre grip, so the forearm can come from behind)."""
    H0 = np.eye(4); H0[:3, 0] = (0, -1, 0); H0[:3, 1] = (0, 0, -1); H0[:3, 2] = (1, 0, 0)
    H = Ry(-psi) @ H0 @ Rz(oblique)
    H = seat(H, (q[0], q[1], q[2] - R), axis_pt)
    pose = {}
    for name in FINGERS:
        pose[name] = wrap(H, name, caps, (60, 70, 40)) if not fingers or name not in fingers else fingers[name]
    pose["thumb"] = thumb(H) if callable(thumb) else thumb
    pose["forearm"] = forearm(H, ulnar, extend); pose["sleeve"] = sleeve
    return H, pose


# ToolView's holder rotations (Unity Euler degrees), so a forearm can be aimed in camera space.
VIEW = {"Nail": (-12, -48, 62), "Kitchen": (-12, -48, 62), "Shears": (-12, -48, 62), "Clippers": (-28, -22, 0), "Trimmer": (-6, -10, 0)}

def from_camera(tool, v):
    """A camera-space direction (Unity: x right, y up, z forward) in the tool's model axes."""
    x, y, z = VIEW[tool]
    R = (Ry(y) @ Rx(x) @ Rz(z))[:3, :3]          # Unity's order; these matrices match Unity's for column vectors
    m = R.T @ unit(v)
    return np.array([m[0], m[2], m[1]])

def bend(H, f):
    return math.degrees(math.acos(max(-1, min(1, np.dot(unit(f), -H[:3, 1])))))


def clippers():
    R = 0.0285
    caps = [((0, -0.30, 0.019), (0, -0.05, 0.019), R)]
    def thumb(H):
        return thumb_reach(H, np.array([-0.012, -0.072, 0.019 + R + 0.008]), np.array([0, 1, 0]), (30, 30, 40, 15, 20), caps=caps, hug=0.5)
    H, pose = barrel_grip((0, -0.13, 0.019), R, 42, 28, thumb=thumb, caps=caps, ulnar=28, extend=14)
    pose["forearm"] = unit(pose["forearm"] + 0.4 * from_camera("Clippers", (0, -1, 0)))
    return H, pose, {}, {}


def trimmer():
    """Palm down on the top right of the front loop handle, like a handlebar."""
    loop = [(-0.056, -0.02, -0.03), (-0.092, -0.02, 0.025), (-0.088, -0.02, 0.095), (-0.052, -0.02, 0.138), (0, -0.02, 0.148),
            (0.052, -0.02, 0.138), (0.088, -0.02, 0.095), (0.092, -0.02, 0.025), (0.056, -0.02, -0.03)]
    caps = [(loop[k], loop[k + 1], 0.0125) for k in range(len(loop) - 1)]
    H = Ry(24) @ Rx(16)
    H = seat(H, (0.0, 0.088, -0.0205 - 0.0125), (0.040, -0.02, 0.1405))
    pose = {n: wrap(H, n, caps, (70, 80, 50)) for n in FINGERS}
    pose["thumb"] = thumb_reach(H, np.array([0.0, -0.012, 0.118]), np.array([0.3, 1, 0]), (20, 60, 40, 30, 30), caps=caps, hug=0.5)
    pose["forearm"] = from_camera("Trimmer", (0.42, -0.62, -0.66))
    return H, pose, {}, {}


def loops(cA, rA, cB, rB, tube):
    return ellipse_caps(cA, rA[0], rA[1], tube, 1), ellipse_caps(cB, rB[0], rB[1], tube, -1)

def kitchen():
    """Back of the hand to the camera: thumb down through the small loop (A), middle and
    ring fingers through the long loop (B), index and little finger resting outside it."""
    cA = (-0.0187, -0.058, 0.0031); cB = (0.0217, -0.072, -0.0031)
    capsA, capsB = loops(cA, (0.0156, 0.0196), cB, (0.0186, 0.0321), 0.0048)
    oA = blade(cA, 1); oB = blade(cB, -1); axis = blade((0, 1, 0), -1)        # the long loop's long axis
    caps = capsA + capsB + [(blade((0.004, -0.02, 0), -1), blade((0.012, -0.045, 0), -1), 0.006)]
    H = frame((0, 0, 0), (axis[1], -axis[0], 0), (0, 0, 1)) @ Rx(-24)
    mid = oB + axis * 0.0115 + np.array([0, 0, 0.004]); rng = oB - axis * 0.0118 + np.array([0, 0, 0.004])
    H = seat(H, FINGERS["middle"][0], mid - H[:3, 1] * 0.047 + np.array([0, 0, 0.026]))
    down = unit((0.25, 0, -1))
    pose = {"middle": reach(H, "middle", mid, down, (10, 60, 40), caps=caps), "ring": reach(H, "ring", rng, down, (10, 60, 40), caps=caps)}
    pose["index"] = wrap(H, "index", caps, (10, 50, 30), spread=4)
    pose["pinky"] = wrap(H, "pinky", caps, (30, 60, 40), spread=-3)
    pose["thumb"] = thumb_reach(H, oA + np.array([0, 0, -0.006]), unit((0.3, 0, -1)), (10, 50, 30, 20, 40), caps=capsA, w_dir=0.0002)
    pose["forearm"] = forearm(H, 26, 14)
    k = np.mean([xf(H, FINGERS[n][0]) for n in FINGERS], axis=0)
    return H, pose, {n: "F" for n in FINGERS} | {"thumb": "T"}, {"F": ("B", oB, k), "T": ("A", oA, xf(H, THUMB[0]))}


def nail():
    """Too small for a glove: the tips of the thumb (A) and the index finger (B) sit in the
    loops, the other fingers are curled out of the way."""
    cA = (-0.0138, -0.0375, 0.0012); cB = (0.0138, -0.0375, -0.0012)
    capsA, capsB = loops(cA, (0.011, 0.0094), cB, (0.011, 0.0094), 0.0028)
    oA = blade(cA, 1); oB = blade(cB, -1)
    H = frame((0, 0, 0), (0.94, 0.34, 0), (0, 0, 1)) @ Rx(-34)
    tip = oB + np.array([0.001, 0, 0.0065])
    H = seat(H, FINGERS["index"][0], tip - unit((0.94, 0.34, 0)) * 0.050 + np.array([0, 0, 0.058]))
    k, lens, r = FINGERS["index"]
    def cost(x):
        st = chain(finger_frame(H, "index", 3), lens, r, x); F = st[-1][0]
        return np.sum((F[:3, 3] - tip) ** 2) + 0.0002 * (1 - np.dot(F[:3, 1], unit((0.2, 0, -1)))) + 2e-8 * (x[2] - 0.6 * x[1]) ** 2
    x, _ = fit((20, 40, 25), (-10, 0, 0), (90, 100, 70), cost)
    pose = {"index": (3, x[0], x[1], x[2]), "middle": (0, 62, 88, 55), "ring": (0, 70, 92, 58), "pinky": (-2, 76, 92, 58)}
    pose["thumb"] = thumb_reach(H, oA + np.array([-0.001, 0, 0.0085]), unit((0.35, 0.1, -1)), (10, 50, 30, 20, 40), w_dir=0.0002)
    pose["forearm"] = forearm(H, 22, 16)
    return H, pose, {"index": "F", "thumb": "T"}, {"F": ("B", oB, xf(H, FINGERS["index"][0])), "T": ("A", oA, xf(H, THUMB[0]))}


def shears():
    """Palm down across both grips: the fingers hook over the far grip (A), the heel of the
    hand sits on the near one (B) with the thumb lying along it."""
    a0, a1 = blade((0.0165, 0.078, 0), 1), blade((0.0165, 0.172, 0), 1)
    b0, b1 = blade((-0.0165, 0.078, 0), -1), blade((-0.0165, 0.172, 0), -1)
    capsA = [(a0, a1, 0.0098)]; capsB = [(b0, b1, 0.0098)]
    H = frame((0, 0, 0), (0.995, 0.10, 0), (0, 0, 1)) @ Rx(-6)
    H = seat(H, (0.0, 0.103, -0.0205 - 0.0098), (a0 + a1) / 2 + np.array([0, 0.004, 0]))
    pose = {n: wrap(H, n, capsA, (60, 80, 50)) for n in FINGERS}
    pose["thumb"] = thumb_reach(H, b0 + (b1 - b0) * 0.92 + np.array([0.004, 0, 0.018]), unit(b1 - b0), (40, 20, 30, 10, 15), caps=capsB, hug=0.4)
    pose["forearm"] = forearm(H, 27, 12)
    far = (a0 + a1) / 2 - H[:3, 1] * 2.0     # far behind the wrist: the fingers slide straight in as the grips close
    return H, pose, {n: "F" for n in FINGERS}, {"F": ("A", (a0 + a1) / 2, far)}   # the near grip slides under the palm


GRIPS = {"Nail": nail, "Kitchen": kitchen, "Shears": shears, "Clippers": clippers, "Trimmer": trimmer}

def write(mesh, path):
    import meshbytes
    n = mesh.normals()
    return meshbytes.write_raw(path, mesh.pos, [tuple(v) for v in n], mesh.col, mesh.tris)

def unity(p): return [round(float(p[0]), 4), round(float(p[2]), 4), round(float(p[1]), 4)]

if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dump = next((a[7:] for a in sys.argv[1:] if a.startswith("--json=")), None)   # for preview scripts
    out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Assets", "Resources", "Models"))
    if args and os.path.isdir(args[-1]): out = args.pop()
    table = {}
    for tool, grip in GRIPS.items():
        if args and tool not in args: continue
        H, pose, parts, track = grip()
        meshes, elbow = build(H, pose, parts)
        total = 0; table[tool] = {}
        for part in "PFT":
            if part not in meshes: continue
            nv, nt = write(meshes[part], os.path.join(out, f"Hand{tool}{part}.bytes")); total += nt
            follow, c, k = track.get(part, ("", (0, 0, 0), (0, 0, 0)))
            table[tool][part] = {"follow": follow, "c": unity(c), "k": unity(k)}
        print(f"[hand] {tool}: {total} tris, wrist bent {bend(H, pose['forearm']):.0f} deg; "
              + "; ".join(f"{k} {tuple(round(float(v), 1) for v in pose[k])}" for k in ("index", "middle", "ring", "pinky", "thumb")))
    if dump:
        old = json.load(open(dump)) if os.path.exists(dump) else {}
        old.update(table); json.dump(old, open(dump, "w"), indent=1)
    # ToolView.cs tables (Unity axes), one row per tool, columns P, F, T
    def v3(p): return "Vector3.zero" if not any(p) else f"new Vector3({p[0]}f, {p[1]}f, {p[2]}f)"
    rows = {"HandFollow": [], "HandPoint": [], "HandHinge": []}
    for tool in GRIPS:
        g = table.get(tool, {})
        rows["HandFollow"].append("{ " + ", ".join({"": "0", "A": "1", "B": "-1"}[g.get(p, {}).get("follow", "")] for p in "PFT") + " }")
        rows["HandPoint"].append("{ " + ", ".join(v3(g.get(p, {}).get("c", (0, 0, 0))) for p in "PFT") + " }")
        rows["HandHinge"].append("{ " + ", ".join(v3(g.get(p, {}).get("k", (0, 0, 0))) for p in "PFT") + " }")
    for name, r in rows.items(): print(f"{name} = {{\n            " + ",\n            ".join(r) + " };")

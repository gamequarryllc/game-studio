"""The gloved right hand that holds each hand tool (tools 0-4) in first person.

Run in Blender:  blender --background --factory-startup --python hand.py -- [Tool ...] [out-dir]
A worn cowhide driver's glove, matched to photographs. One hand, posed once per tool and
written in that tool's model space (tools.py: metres, Blender axes, pivot at the origin,
scissors OPEN as ToolView rests them), so ToolView hangs it on the tool's holder:
  Hand<Tool>.bytes      the glove, blades open (or simply holding the tool)
  Hand<Tool>Shut.bytes  the same vertices with the blades shut (scissors and shears), which
                        ToolView blends to as they close, so the leather bends with the fingers
This file holds the skeleton and the grips; gloveskin.py makes the leather.
Vertex colour is the glove's own colour (sRGB); alpha is leather sheen (0 = cloth sleeve).
The hand frame: origin at the wrist, +Y to the fingertips, +Z out of the back of the
hand, thumb on -X.
"""
import math, os, sys, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

OPEN = 14.0   # degrees each scissor half swings open (ToolView.OpenAngle)
HELD = None   # set while solving the shut pose: the hand stays where the open pose put it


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
# --- fingers ---------------------------------------------------------------------------

def chain(F0, lens, r, flex, taper=0.86, bury=0.014):
    """Walks a finger from its knuckle frame. flex: degrees of curl at each joint (toward
    the palm, -Z). Returns stations: (frame, radius, crease 0..1, u 0..1, bone)."""
    st = []; total = sum(lens); done = 0.0; F = F0.copy()
    st.append((F @ T(0, -bury, 0), r, 0.0, 0.0, 0))
    n = len(lens); arcs = []
    for i in range(n):
        th = flex[i]; k = 3      # always the same count, so the open and shut poses match station for station
        arcs.append((th, k, (r * 0.9) * math.tan(math.radians(abs(th)) / (2 * k))))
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
    "index":  ((-0.0325, 0.094, 0.000), (0.046, 0.027, 0.024), 0.0123),
    "middle": ((-0.0105, 0.100, 0.002), (0.050, 0.031, 0.025), 0.0126),
    "ring":   (( 0.0115, 0.096, 0.000), (0.046, 0.029, 0.025), 0.0121),
    "pinky":  (( 0.0320, 0.086, -0.003), (0.037, 0.022, 0.023), 0.0110),
}
THUMB = ((-0.027, 0.024, -0.010), (0.044, 0.034, 0.030), 0.0150)
def finger_frame(H, name, spread=0.0):
    k, lens, r = FINGERS[name]
    return H @ T(*k) @ Rz(spread)

def thumb_frame(H, a, b, c):
    """a swings the thumb out to the side, b drops it under the palm, c rolls it to face the fingers."""
    return H @ T(*THUMB[0]) @ Rz(a) @ Rx(-b) @ Ry(c)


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
    if HELD is not None: return HELD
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
    return H, pose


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
    return H, pose


def loops(cA, rA, cB, rB, tube):
    return ellipse_caps(cA, rA[0], rA[1], tube, 1), ellipse_caps(cB, rB[0], rB[1], tube, -1)

def kitchen():
    """Back of the hand to the camera: thumb down through the small loop (A), middle and
    ring fingers through the long loop (B), index and little finger resting outside it."""
    cA = (-0.0187, -0.058, 0.0031); cB = (0.0217, -0.072, -0.0031)
    capsA, capsB = loops(cA, (0.0156, 0.0196), cB, (0.0186, 0.0321), 0.0048)
    oA = blade(cA, 1); oB = blade(cB, -1); axis = blade((0, 1, 0), -1)        # the long loop's long axis
    caps = capsA + capsB + [(blade((0.004, -0.02, 0), -1), blade((0.012, -0.045, 0), -1), 0.006)]
    across = np.array([axis[1], -axis[0], 0])
    H = frame((0, 0, 0), across * 0.84 + axis * 0.54, (0, 0, 1)) @ Rx(-24)        # slanted, so the arm comes in from the lower right
    mid = oB + axis * 0.0115 + np.array([0, 0, 0.004]); rng = oB - axis * 0.0118 + np.array([0, 0, 0.004])
    H = seat(H, FINGERS["middle"][0], mid - H[:3, 1] * 0.047 + np.array([0, 0, 0.026]))
    down = unit((0.25, 0, -1))
    pose = {"middle": reach(H, "middle", mid, down, (10, 60, 40), caps=caps), "ring": reach(H, "ring", rng, down, (10, 60, 40), caps=caps)}
    pose["index"] = wrap(H, "index", caps, (10, 50, 30), spread=4)
    pose["pinky"] = wrap(H, "pinky", caps, (30, 60, 40), spread=-3)
    pose["thumb"] = thumb_reach(H, oA + np.array([0, 0, -0.006]), unit((0.3, 0, -1)), (10, 50, 30, 20, 40), caps=capsA, w_dir=0.0002)
    pose["forearm"] = forearm(H, 26, 14)
    return H, pose


def nail():
    """Too small for a glove: the tips of the thumb (A) and the index finger (B) sit in the
    loops, the other fingers are curled out of the way."""
    cA = (-0.0138, -0.0375, 0.0012); cB = (0.0138, -0.0375, -0.0012)
    capsA, capsB = loops(cA, (0.011, 0.0094), cB, (0.011, 0.0094), 0.0028)
    oA = blade(cA, 1); oB = blade(cB, -1)
    along = unit((0.72, 0.69, 0)); H = frame((0, 0, 0), along, (0, 0, 1)) @ Rx(-34)
    tip = oB + np.array([0.001, 0, 0.0065])
    H = seat(H, FINGERS["index"][0], tip - along * 0.050 + np.array([0, 0, 0.058]))
    k, lens, r = FINGERS["index"]
    def cost(x):
        st = chain(finger_frame(H, "index", 3), lens, r, x); F = st[-1][0]
        return np.sum((F[:3, 3] - tip) ** 2) + 0.0002 * (1 - np.dot(F[:3, 1], unit((0.2, 0, -1)))) + 2e-8 * (x[2] - 0.6 * x[1]) ** 2
    x, _ = fit((20, 40, 25), (-10, 0, 0), (90, 100, 70), cost)
    pose = {"index": (3, x[0], x[1], x[2]), "middle": (0, 62, 88, 55), "ring": (0, 70, 92, 58), "pinky": (-2, 76, 92, 58)}
    pose["thumb"] = thumb_reach(H, oA + np.array([-0.001, 0, 0.0085]), unit((0.35, 0.1, -1)), (10, 50, 30, 20, 40), w_dir=0.0002)
    pose["forearm"] = forearm(H, 22, 16)
    return H, pose


def shears():
    """Palm down across both grips: the fingers hook over the far grip (A), the heel of the
    hand sits on the near one (B) with the thumb lying along it."""
    a0, a1 = blade((0.0165, 0.078, 0), 1), blade((0.0165, 0.172, 0), 1)
    b0, b1 = blade((-0.0165, 0.078, 0), -1), blade((-0.0165, 0.172, 0), -1)
    capsA = [(a0, a1, 0.0098)]; capsB = [(b0, b1, 0.0098)]
    H = frame((0, 0, 0), (0.93, 0.37, 0), (0, 0, 1)) @ Rx(-6)
    H = seat(H, (0.0, 0.103, -0.0205 - 0.0098), (a0 + a1) / 2 + np.array([0, 0.004, 0]))
    pose = {n: wrap(H, n, capsA, (60, 80, 50)) for n in FINGERS}
    pose["thumb"] = thumb_reach(H, b0 + (b1 - b0) * 0.92 + np.array([0.004, 0, 0.018]), unit(b1 - b0), (40, 20, 30, 10, 15), caps=capsB, hug=0.4)
    pose["forearm"] = unit(forearm(H, 27, 12) + 0.7 * from_camera("Shears", (0.75, -0.6, -0.3)))
    return H, pose


GRIPS = {"Nail": nail, "Kitchen": kitchen, "Shears": shears, "Clippers": clippers, "Trimmer": trimmer}

SHUTS = ("Nail", "Kitchen", "Shears")

def tubes(H, pose):
    """The posed fingers and thumb as gloveskin tubes."""
    import gloveskin as gs
    out = []
    for name, (k, lens, r) in FINGERS.items():
        sp, *f = pose[name]; st = chain(finger_frame(H, name, sp), lens, r, f)
        out.append(gs.Tube(st, [(0.014 + sum(lens[:i]), f[i]) for i in range(3)], name))
    a, b, c, f1, f2 = pose["thumb"]; lens = THUMB[1]
    st = chain(thumb_frame(H, a, b, c), lens, THUMB[2], (0, f1, f2), taper=0.84, bury=0.006)
    return out, gs.Tube(st, [(0.006 + lens[0], f1), (0.006 + lens[0] + lens[1], f2)], "thumb")

def make(tool):
    """(open mesh, shut positions or None, tool capsules used for the shade under the hand)"""
    global OPEN, HELD
    import gloveskin as gs
    OPEN = 14.0; HELD = None
    H, pose = GRIPS[tool]()
    fingers, thumb = tubes(H, pose)
    if tool in SHUTS:
        OPEN = 0.0; HELD = H
        f2, t2 = tubes(*GRIPS[tool]())
        for a, b in zip(fingers + [thumb], f2 + [t2]): a.move = b.F @ np.linalg.inv(a.F)
        OPEN = 14.0; HELD = None
    g = gs.Glove(H, fingers, thumb, pose["forearm"], [(k, r) for k, _, r in FINGERS.values()], pose.get("sleeve", 0.42))
    print(f"[hand] {tool}: wrist bent {bend(H, pose['forearm']):.0f} deg; " + "; ".join(f"{k} {tuple(round(float(v)) for v in pose[k])}" for k in (*FINGERS, "thumb")))
    return g

if __name__ == "__main__":
    import meshbytes, gloveskin as gs
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Assets", "Resources", "Models"))
    if args and os.path.isdir(args[-1]): out = args.pop()
    for tool in args or GRIPS:
        g = make(tool); pos, shut, nrm, col, tri = gs.build(g, [])
        nv, nt = meshbytes.write_raw(os.path.join(out, f"Hand{tool}.bytes"), pos.tolist(), nrm.tolist(), col.tolist(), tri.tolist())
        if tool in SHUTS: meshbytes.write_raw(os.path.join(out, f"Hand{tool}Shut.bytes"), shut.tolist(), nrm.tolist(), col.tolist(), tri.tolist())
        print(f"[hand] {tool}: {nv} vertices, {nt} triangles")

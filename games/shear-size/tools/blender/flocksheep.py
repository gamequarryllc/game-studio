"""An ordinary ewe for the grazing flock (World/Flock.cs), 0.83 m to the top of her back in full wool.

Run headless:  blender --background --factory-startup --python flocksheep.py -- [out-dir]
Writes Ewe.bytes (near), EweFar.bytes (beyond about 30 m) and EweRig.bytes (the skeleton both
share, how each vertex follows it, and how much sky each vertex sees; read by EweRig.cs).

She is the giant's breed: white fleece, black face, ears and legs, a cap of wool over the poll.
Proportions are matched to photographs of black-faced ewes in the field: a deep barrel two
thirds of her height, a level back, wool down to the knees and hocks, thin cannons, two claws to
a foot, a roman nose, eyes at the sides and ears held out sideways. The fleece and the face are
distance fields meshed with OpenVDB, and staples of wool swell the fleece, so its outline is
lumpy too. Ewe.shader adds the locks and, close by, two thin shells of loose wool.

Blender axes: +Y forward (Unity +z), Z up, origin on the ground under the middle of the body.
Vertex colour: rgb sRGB albedo, a = what it is: wool 0.95, hair 0.7, hoof 0.55, nose 0.4, eye 0.1.
"""
import math, os, struct, sys
import numpy as np
import bpy, bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
from dog import cone, fold, surface, gradient
from gloveskin import smooth, smin, fbm

HEAD_PITCH = math.radians(36)           # how far the nose hangs in the standing pose
HEAD_SIZE = 1.12
POLL = np.array([0, .570, .800])
C, S = math.cos(HEAD_PITCH), math.sin(HEAD_PITCH)

def out_of_head(p):                     # the head's own frame: +y to the nose, z up from the poll
    p = np.asarray(p, float) * HEAD_SIZE; return np.stack([p[..., 0], POLL[1] + p[..., 1] * C + p[..., 2] * S, POLL[2] - p[..., 1] * S + p[..., 2] * C], -1)
def into_head(p):
    y, z = p[..., 1] - POLL[1], p[..., 2] - POLL[2]; return np.stack([p[..., 0], y * C - z * S, y * S + z * C], -1) / HEAD_SIZE

# name, parent, pivot, tip. Legs: joints in the order the leg hangs, then the toe on the ground.
# Flock.cs solves the legs from these: nothing else holds their lengths.
FORE = [(.098, .335, .585), (.098, .240, .455), (.098, .275, .262), (.098, .270, .085), (.098, .335, 0)]
HIND = [(.104, -.300, .655), (.104, -.210, .470), (.104, -.405, .295), (.104, -.374, .085), (.104, -.309, 0)]
BONES = [("body", -1, (0, 0, .60), (0, .3, .60)), ("neck", 0, (0, .300, .655), (0, .440, .730)), ("crest", 1, (0, .440, .730), tuple(POLL)),
         ("head", 2, tuple(POLL), tuple(out_of_head((0, .270, -.075)))), ("jaw", 3, tuple(out_of_head((0, .045, -.045))), tuple(out_of_head((0, .24, -.080)))),
         ("ear+", 3, tuple(out_of_head((.050, .034, .026))), tuple(out_of_head((.175, -.010, .016)))), ("ear-", 3, tuple(out_of_head((-.050, .034, .026))), tuple(out_of_head((-.175, -.010, .016)))),
         ("tail", 0, (0, -.520, .720), (0, -.585, .50))]
LEGS = []
for joints in (FORE, HIND):
    for side in (1, -1):
        j = [np.array(q) * (side, 1, 1) for q in joints]; first = len(BONES); LEGS.append((first, j, side))
        for k in range(4): BONES.append((f"leg{first}.{k}", 0 if k == 0 else first + k - 1, tuple(j[k]), tuple(j[k + 1])))
BODY, NECK, CREST, HEAD, JAW, EAR, TAIL = 0, 1, 2, 3, 4, 5, 7

# ---- shapes ----

def barrel(p):
    d = cone(p, (0, .265, .580), (0, 0, .568), .220, .242, .95)
    d = smin(d, cone(p, (0, 0, .568), (0, -.325, .605), .242, .212, .98), .05)
    d = smin(d, cone(p, (0, .335, .520), (0, .345, .470), .155, .115, 1.0), .06)         # brisket
    return -smin(-d, -(p[:, 2] - .826), .045)                                             # a level back

NECKLINE = [((0, .300, .650), .168), ((0, .430, .720), .126), ((0, .525, .785), .092), ((0, .553, .803), .078)]
def neck(p):
    d = np.full(len(p), 1e9)
    for (a, ra), (b, rb) in zip(NECKLINE, NECKLINE[1:]): d = smin(d, cone(p, a, b, ra, rb, .92), .03)
    return d

def cap(p):
    """Wool over the poll, between the ears and down on to the forehead, and a ruff behind the cheeks."""
    q = into_head(p); m = fold(q)
    d = cone(q, (0, -.026, .020), (0, .062, .050), .068, .033, 1.0)
    return smin(d, cone(m, (.026, -.026, .0), (.022, -.020, -.055), .056, .042), .03) * HEAD_SIZE

def limb(p, k):
    m = fold(p)
    if k == 0:
        d = cone(m, (.112, .310, .560), (.100, .255, .430), .115, .074)
        return smin(d, cone(m, (.100, .255, .430), (.098, .273, .300), .070, .0365), .03)
    d = cone(m, (.105, -.300, .600), (.118, -.245, .470), .165, .112)
    return smin(d, cone(m, (.114, -.262, .455), (.104, -.392, .330), .096, .0465), .05)

def tail(p): return smin(cone(p, (0, -.505, .730), (0, -.572, .640), .052, .052, .9), cone(p, (0, -.572, .640), (0, -.588, .520), .052, .034, .9), .02)

_r = np.random.RandomState(9); _JIT = _r.rand(24, 24, 24, 3)
def staples(p, size):
    """Tight rounded staples of wool with partings between them, 0..1."""
    q = p / size; b = np.floor(q).astype(int); best = np.full(len(p), 9.0)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for k in (-1, 0, 1):
                c = b + (i, j, k); w = c % 24
                best = np.minimum(best, ((q - c - .1 - .8 * _JIT[w[:, 0], w[:, 1], w[:, 2]]) ** 2).sum(1))
    return np.clip(1 - best / .75, 0, 1)

def smooth_wool(p):
    d = smin(barrel(p), neck(p), .06)
    d = smin(d, limb(p, 0), .035); d = smin(d, limb(p, 1), .05)
    return smin(smin(d, tail(p), .012), cap(p), .035)

def wool(p):
    d = smooth_wool(p); near = np.abs(d) < .05; q = p[near]
    # staples hang: a little longer down the side than across; broad folds under them
    s = .65 * staples(q * (1, 1, .75), .072) + .35 * staples(q * (1, 1, .8) + 3.3, .040)
    thin = .35 + .65 * smooth(.30, .44, q[:, 2]) * smooth(.045, .13, np.linalg.norm(q - out_of_head((0, .08, .03)), axis=1))
    d = d.copy(); d[near] -= ((s - .42) * .042 + (fbm(q * 7 + 3, 2) - .5) * .026) * thin
    return d

EYE = np.array([.0525, .116, .010])
def face(p):
    q = into_head(p); m = fold(q)
    d = cone(q, (0, .020, .002), (0, .105, .004), .062, .057, 1.0)
    d = smin(d, cone(q, (0, .105, .010), (0, .175, -.008), .050, .0425, .92), .025)     # the roman nose
    d = smin(d, cone(q, (0, .175, -.008), (0, .245, -.036), .0425, .031, .95), .02)
    d = smin(d, cone(q, (0, .238, -.044), (0, .262, -.052), .034, .027, 1.12), .012)     # muzzle
    d = smin(d, cone(q, (0, .060, -.060), (0, .225, -.071), .040, .0215, .80), .022)     # jaw
    d = smin(d, cone(m, (.026, .055, -.038), (.021, .105, -.042), .042, .034), .02)      # cheeks
    d = smin(d, cone(m, (.043, .090, .030), (.042, .128, .027), .0180, .0135), .012)      # brow
    e = np.linalg.norm(m - EYE, axis=1); d = d + .0045 * smooth(.019, .007, e)             # the eye's hollow
    n = np.linalg.norm((m - (.0125, .283, -.038)) * (1, 1, 1.6), axis=1); d = d + .008 * smooth(.011, .003, n)  # nostril
    line = mouth(q); return (d + .0045 * smooth(.0045, .0005, np.abs(line)) * smooth(.150, .175, q[:, 1])) * HEAD_SIZE
def mouth(q): return q[:, 2] + .067 + .10 * np.clip(.262 - q[:, 1], 0, 1) * -.55 - .012 * smooth(.20, .15, q[:, 1])

# ---- which bone carries what ----

def pack(W):
    top = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, top, 1); w /= w.sum(1, keepdims=True)
    b = np.round(w * 255).astype(int); b[:, 0] += 255 - b.sum(1); return top, b

def past(p, joint, before, after, r):
    """0 before a joint, 1 beyond it, easing over r metres either side."""
    a = np.asarray(joint) - before; a /= np.linalg.norm(a); b = np.asarray(after) - joint; b /= np.linalg.norm(b); d = a + b; d /= np.linalg.norm(d)
    return smooth(-r, r, (p - joint) @ d)

def along_leg(p, leg, r):
    first, j, side = leg; w = np.zeros((len(p), 4)); w[:, 0] = 1
    for k in range(1, 4):
        t = past(p, j[k], j[k - 1], j[k + 1], r[k - 1]); w[:, k] = w[:, k - 1] * t; w[:, k - 1] *= 1 - t
    return w

def follow_wool(p):
    W = np.zeros((len(p), len(BONES))); W[:, BODY] = 1
    def take(share, bones):
        W[:] *= (1 - share)[:, None]
        for b, w in bones: W[:, b] += share * w
    db = barrel(p)
    n1 = smooth(-.08, .10, (p - BONES[NECK][2]) @ (.88 * np.array([0, 1, 0]) + .47 * np.array([0, 0, 1]))) * smooth(-.05, .05, db - np.minimum(neck(p), cap(p)))
    n2 = past(p, np.array(BONES[CREST][2]), np.array(BONES[NECK][2]), POLL, .06)
    n3 = np.maximum(past(p, POLL, np.array(BONES[CREST][2]), out_of_head((0, .1, 0)), .045), smooth(-.02, .012, neck(p) - cap(p)))
    take(n1, [(NECK, 1 - n2), (CREST, n2 * (1 - n3)), (HEAD, n2 * n3)])
    for leg in LEGS:
        share = smooth(-.055, .060, np.minimum(db, neck(p)) - limb(p, 0 if leg[1][0][1] > 0 else 1)) * smooth(-.02, .03, p[:, 0] * leg[2])
        w = along_leg(p, leg, (.07, .045, .03)); take(share, [(leg[0] + k, w[:, k]) for k in range(4)])
    take(smooth(-.02, .02, smin(db, limb(p, 1), .03) - tail(p)) * smooth(-.49, -.53, p[:, 1]), [(TAIL, 1)])
    return pack(W)

# ---- colours ----

FLEECE, DINGY = np.array([.850, .828, .772]), np.array([.72, .675, .59])
HAIR, BROWN, NOSE, HOOF = np.array([.078, .073, .073]), np.array([.116, .099, .089]), np.array([.135, .125, .125]), np.array([.155, .140, .122])

def fleece_colour(p):
    # Only a little darker low down and behind; hollows are shaded, not painted.
    dirt = .55 * smooth(.42, .28, p[:, 2]) + .25 * smooth(-.44, -.56, p[:, 1]) * smooth(.62, .45, p[:, 2])
    tone = 1 + (fbm(p * 3.1 + 5, 2) - .5) * .06
    return np.c_[(FLEECE * (1 - dirt[:, None]) + DINGY * dirt[:, None]) * tone[:, None], np.full(len(p), .95)]

def face_colour(p):
    q = into_head(p); m = fold(q); k = np.clip((fbm(p * (60, 30, 60)) - .3) * 1.3, 0, 1)[:, None] * .55
    c = HAIR * (1 - k) + BROWN * k; a = np.full(len(p), .7)
    pad = smooth(.264, .272, q[:, 1] + .25 * (q[:, 2] + .045)) * smooth(-.066, -.058, q[:, 2])
    c = c * (1 - pad[:, None]) + NOSE * pad[:, None]; a -= .3 * pad
    grey = smooth(.225, .262, q[:, 1])[:, None] * .35 * (1 - pad[:, None]); c = c * (1 - grey) + np.array([.24, .215, .20]) * grey      # paler hairs round the lips
    dark = np.maximum(smooth(.010, .004, np.linalg.norm((m - (.0125, .281, -.038)) * (1, 1, 1.6), axis=1)), smooth(.004, .001, np.abs(mouth(q))) * smooth(.155, .18, q[:, 1]))
    dark = np.maximum(dark, smooth(.019, .014, np.linalg.norm(m - EYE, axis=1)) * .7)
    return np.c_[c * (1 - .75 * dark[:, None]), a]

# ---- the parts made vertex by vertex ----

class Parts:
    def __init__(self): self.P, self.N, self.C, self.T, self.I, self.W, self.n = [], [], [], [], [], [], 0
    def add(self, p, n, c, t, i, w):
        self.P.append(np.asarray(p, float)); self.N.append(np.asarray(n, float)); self.C.append(np.asarray(c, float)); self.T.append(np.asarray(t, int).reshape(-1, 3) + self.n)
        self.I.append(i); self.W.append(w); self.n += len(p)
    def shell(self, p, t, colour, weights, out=None):
        """A closed little shape: outward faces and smooth normals from the faces themselves."""
        p = np.asarray(p, float); t = np.asarray(t, int).reshape(-1, 3); g = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
        away = p[t].mean(1) - (p.mean(0) if out is None else out(p[t].mean(1)))
        flip = (g * away).sum(1) < 0; t[flip] = t[flip][:, ::-1]; g[flip] *= -1
        n = np.zeros_like(p); [np.add.at(n, t[:, k], g) for k in range(3)]
        self.add(p, n / np.maximum(1e-12, np.linalg.norm(n, axis=1, keepdims=True)), colour, t, *weights)

# y, z, half width, half depth, down the leg from inside the wool to the crown of the hoof.
FORE_RINGS = [(.264, .350, .022, .026), (.274, .296, .0265, .0305), (.279, .262, .0315, .0360), (.272, .228, .0255, .0295), (.269, .170, .0198, .0250), (.268, .112, .0208, .0265),
              (.266, .084, .0245, .0300), (.284, .056, .0205, .0235), (.297, .036, .0265, .0320)]
HIND_RINGS = [(-.380, .375, .022, .028), (-.400, .324, .0265, .0360), (-.407, .292, .0290, .0410), (-.396, .250, .0240, .0325), (-.387, .185, .0198, .0260), (-.377, .114, .0208, .0268),
              (-.378, .084, .0245, .0300), (-.360, .056, .0205, .0235), (-.347, .036, .0265, .0320)]

def legs(parts, far):
    for leg in LEGS:
        first, j, side = leg; rings = FORE_RINGS if j[0][1] > 0 else HIND_RINGS; toe = j[4][1]
        if far: rings = [rings[k] for k in (0, 2, 4, 8)]
        seg = 4 if far else 8; a = np.arange(seg) * 2 * math.pi / seg + (math.pi / 4 if far else math.pi / 8)
        p = np.array([(j[0][0] + rx * math.cos(t), y + ry * math.sin(t), z) for y, z, rx, ry in rings for t in a])
        t = [q for r in range(len(rings) - 1) for k in range(seg) for q in ((r * seg + k, r * seg + (k + 1) % seg, (r + 1) * seg + k), (r * seg + (k + 1) % seg, (r + 1) * seg + (k + 1) % seg, (r + 1) * seg + k))]
        k = np.clip((fbm(p * (50, 50, 22)) - .3) * 1.3, 0, 1)[:, None] * .5; col = np.c_[HAIR * (1 - k) + BROWN * k, np.full(len(p), .7)]
        mid = lambda c: np.stack([np.full(len(c), j[0][0]), np.interp(-c[:, 2], [-r[1] for r in rings], [r[0] for r in rings]), c[:, 2]], 1)
        def weights(p):
            W = np.zeros((len(p), len(BONES))); W[:, first:first + 4] = along_leg(p, leg, (.05, .022, .016)); return pack(W)
        parts.shell(p, t, col, weights(p), mid)
        # Two claws, pointed at the toe, a narrow cleft between them.
        for s in ((0,) if far else (-1, 1)):
            x = j[0][0] + s * .0145; w = .029 if far else .0135
            top = [(x + w * cx, toe - .038 + .033 * cy, .038) for cx, cy in ((-1, .3), (-.5, .95), (.5, .95), (1, .3), (.9, -.8), (-.9, -.8))]
            sole = [(x + w * 1.08 * cx - s * .003 * (cy > .8), toe - .034 + .035 * cy, 0) for cx, cy in ((-1, .3), (-.35, .97), (.35, .97), (1, .3), (.95, -.9), (-.95, -.9))]
            q = np.array(top + sole); f = [v for i in range(6) for v in ((i, (i + 1) % 6, 6 + i), ((i + 1) % 6, 6 + (i + 1) % 6, 6 + i))] + [(6, 6 + i, 7 + i) for i in range(1, 5)]
            W = np.zeros((12, len(BONES))); W[:, first + 3] = 1
            parts.shell(q, f, np.tile(np.r_[HOOF, .55], (12, 1)) * np.r_[np.full(6, 1.15), np.full(6, .85)][:, None] ** np.array([1, 1, 1, 0]), pack(W))

def ears(parts, far):
    """Leaves held out sideways and a little down, hollow side forward."""
    v = np.array([0, .5, 1]) if far else np.array([0, .18, .42, .68, .88, 1]); u = np.array([-1, 1]) if far else np.array([-1, 0, 1])
    for bone, side in ((EAR, 1), (EAR + 1, -1)):
        root, out = np.array([.040, .036, .026]), np.array([.142, -.050, -.012]); up = np.array([.10, -.42, .90]); ahead = np.array([.36, .84, .36])
        w = .033 * np.sin(math.pi * np.clip(v * .82 + .20, 0, 1)) ** .8 + .001
        spine = root + v[:, None] * out + (up * .016)[None] * np.sin(v * math.pi)[:, None]
        pts = []
        for thick in (1, 0):        # hollow front, then the back
            for i in range(len(v)):
                for a in u: pts.append(spine[i] + up * a * w[i] + ahead * ((.012 * a * a * (1 - v[i])) - (.0 if thick else .0065 * (1 - .6 * v[i]))))
        pts = out_of_head(np.array(pts) * (side, 1, 1)); m, nu = len(v), len(u); t = []
        for layer in (0, 1):
            for i in range(m - 1):
                for a in range(nu - 1):
                    q = [layer * m * nu + i * nu + a, layer * m * nu + i * nu + a + 1, layer * m * nu + (i + 1) * nu + a + 1, layer * m * nu + (i + 1) * nu + a]
                    q = q if (layer == 0) == (side > 0) else q[::-1]; t += [(q[0], q[1], q[2]), (q[0], q[2], q[3])]
        for i in range(m - 1):       # the rims
            for a in (0, nu - 1):
                q = [i * nu + a, (i + 1) * nu + a, m * nu + (i + 1) * nu + a, m * nu + i * nu + a]; q = q if (a == 0) == (side > 0) else q[::-1]; t += [(q[0], q[1], q[2]), (q[0], q[2], q[3])]
        t = np.array(t); g = np.cross(pts[t[:, 1]] - pts[t[:, 0]], pts[t[:, 2]] - pts[t[:, 0]]); n = np.zeros_like(pts); [np.add.at(n, t[:, k], g) for k in range(3)]
        n /= np.maximum(1e-12, np.linalg.norm(n, axis=1, keepdims=True)); front = into_head(n + POLL)[:m * nu, 1].mean()
        if front < 0: n = -n; t = t[:, ::-1]
        inner = np.r_[np.tile(np.abs(u) < .5, m), np.zeros(m * nu, bool)]; col = np.tile(np.r_[HAIR, .7], (len(pts), 1)); col[inner, :3] = (.165, .130, .122)
        W = np.zeros((len(pts), len(BONES))); s = np.tile(np.repeat(smooth(0, .22, v), nu), 2); W[:, bone] = s; W[:, HEAD] = 1 - s
        parts.add(pts, n, col, t, *pack(W))

def eyes(parts):
    """Amber, with the sheep's level slot of a pupil."""
    a = [0, .42, .75, 1.15]; b = np.arange(8) * math.pi / 4
    for side in (1, -1):
        look = np.array([.84 * side, .52, .10]); look /= np.linalg.norm(look); e1 = np.cross((0, 0, 1), look); e1 /= np.linalg.norm(e1); e2 = np.cross(look, e1)
        d, col = [look], [(.02, .018, .018, .1)]
        for r in a[1:]:
            for t in b:
                h, v = math.sin(r) * math.cos(t), math.sin(r) * math.sin(t); d.append(math.cos(r) * look + h * e1 + v * e2)
                slot = r < .5 and abs(math.sin(t)) < .5
                col.append((.02, .018, .018, .1) if slot or r > 1 else (.56, .39, .17, .1))
        d = np.array(d); tri = [(0, 1 + k, 1 + (k + 1) % 8) for k in range(8)]
        for r in range(2):
            for k in range(8): o = 1 + r * 8; tri += [(o + k, o + 8 + k, o + (k + 1) % 8), (o + (k + 1) % 8, o + 8 + k, o + 8 + (k + 1) % 8)]
        centre = EYE * (side, 1, 1) - look * .0030; W = np.zeros((len(d), len(BONES))); W[:, HEAD] = 1
        p = out_of_head(centre + d * .0138); parts.shell(p, tri, col, pack(W), lambda c, q=out_of_head(centre): q)

def tidy(P, N, T, f):
    """Thinning leaves a few faces folded over or turned round: smooth those out and face them all outward."""
    P = P.copy()
    for _ in range(12):
        g = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); g /= np.maximum(1e-12, np.linalg.norm(g, axis=1, keepdims=True))
        mean = np.zeros_like(P); [np.add.at(mean, T[:, k], g) for k in range(3)]; mean /= np.maximum(1e-9, np.linalg.norm(mean, axis=1, keepdims=True))
        bad = np.unique(T[((mean[T] * g[:, None]).sum(2).min(1) < .15)])
        if len(bad) == 0: break
        total, near = np.zeros_like(P), np.zeros(len(P))
        for k in range(3):
            for o in (1, 2): np.add.at(total, T[:, k], P[T[:, (k + o) % 3]]); np.add.at(near, T[:, k], 1)
        P[bad] = .4 * P[bad] + .6 * total[bad] / near[bad][:, None]
    bm = bmesh.new(); v = [bm.verts.new(p) for p in P]; kept = []
    for t in T:
        try: bm.faces.new([v[i] for i in t])
        except ValueError: pass                       # the same face twice
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.verts.index_update(); T = np.array([[q.index for q in face.verts] for face in bm.faces]); bm.free()
    c = P[T].mean(1); g = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    if (g * gradient(f, c)).sum() < 0: T = T[:, ::-1]
    return P, gradient(f, P), T

def light(P, N, T):
    """How much of the sky round it each vertex sees past the rest of her, 0..1."""
    tree = BVHTree.FromPolygons([Vector(v) for v in P], T.tolist()); rng = np.random.RandomState(1); out = np.zeros(len(P)); rays = 56
    k = np.arange(rays) + .5; z = np.sqrt(1 - k / rays); a = k * 2.39996; r = np.sqrt(1 - z * z); base = np.stack([r * np.cos(a), r * np.sin(a), z], 1)
    for i, (p, n) in enumerate(zip(P, N)):
        h = np.array([1.0, 0, 0]) if abs(n[0]) < .7 else np.array([0, 1.0, 0]); u = np.cross(n, h); u /= np.linalg.norm(u); w = np.cross(n, u)
        o = Vector(p + n * .012); seen = 0
        for d in base @ np.stack([u, w, n]):
            hit = tree.ray_cast(o, Vector(d), .45); seen += 1 if hit[0] is None else min(1, hit[3] / .45) ** .7 * .8
        out[i] = seen / rays
    for _ in range(2):                                 # no single black pits
        total, near = out * 2, np.full(len(P), 2.0)
        for k in range(3):
            for o in (1, 2): np.add.at(total, T[:, k], out[T[:, (k + o) % 3]]); np.add.at(near, T[:, k], 1)
        out = total / near
    return out

def build(far):
    parts = Parts()
    if far: body_tris, voxel, head_tris, head_voxel = 700, .016, 240, .008
    else: body_tris, voxel, head_tris, head_voxel = 4100, .008, 1150, .0040
    P, N, T = surface(wool, (-.32, -.68, .22), (.32, .76, .98), voxel, body_tris); P, N, T = tidy(P, N, T, wool); parts.add(P, N, fleece_colour(P), T, *follow_wool(P))
    lo = out_of_head((0, .30, -.13)); P, N, T = tidy(*surface(face, (-.12, .50, float(lo[2]) - .02), (.12, .90, .92), head_voxel, head_tris), face)
    q = into_head(P); keep = (q[T][:, :, 1] > .012).all(1); T = T[keep]; used, T = np.unique(T, return_inverse=True); P, N, q = P[used], N[used], q[used]      # what the wool hides
    W = np.zeros((len(P), len(BONES))); W[:, JAW] = smooth(-.001, .006, -mouth(q)) * smooth(.035, .10, q[:, 1]); W[:, HEAD] = 1 - W[:, JAW]
    parts.add(P, N, face_colour(P), T.reshape(-1, 3), *pack(W)); ears(parts, far); legs(parts, far)
    if not far: eyes(parts)
    P, N, Col, T, I, W = (np.concatenate(k) for k in (parts.P, parts.N, parts.C, parts.T, parts.I, parts.W))
    return P, N, Col, T, I, W, light(P, N, T)

def main(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    b = bytearray(struct.pack("<i", len(BONES)))
    for name, parent, p, tip in BONES: b += struct.pack("<i6f", parent, p[0], p[2], p[1], tip[0], tip[2], tip[1])
    for name in ("Ewe", "EweFar"):
        P, N, Col, T, I, W, sky = build(name == "EweFar")
        nv, nt = meshbytes.write_raw(os.path.join(out, name + ".bytes"), P.tolist(), N.tolist(), np.clip(Col, 0, 1).tolist(), T.tolist())
        b += struct.pack("<i", nv)
        for i in range(nv): b += struct.pack("<9B", *I[i], *W[i], int(round(255 * min(1, sky[i]))))
        print(f"[flocksheep] {name}: {nv} verts, {nt} tris, {P.min(0).round(3)} to {P.max(0).round(3)}")
    with open(os.path.join(out, "EweRig.bytes"), "wb") as fh: fh.write(b)

if __name__ == "__main__":
    main(sys.argv[-1] if os.path.isdir(sys.argv[-1]) else os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Assets", "Resources", "Models")))

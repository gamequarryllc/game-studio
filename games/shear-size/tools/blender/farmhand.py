"""The farmhand who works the wool at the camp until machines do: flat cap, kerchief, checked shirt
with the sleeves rolled, tweed waistcoat, moleskins, wellies, leather gloves like the player's own,
and a hay fork.

Run headless:  blender --background --factory-startup --python farmhand.py -- <out-dir> [render-dir]
Writes Farmhand.bytes (standing straight, arms down) and FarmhandRig.bytes (the skeleton and how each
vertex follows it, read by World/HandRig.cs): copy both together.

Every garment is a distance field of its own, meshed with OpenVDB and thinned out, so the borders
between them are clean and nothing stretches at a shoulder. Shade comes from the fields as well.
Blender axes: +Y forward (Unity +z), +X his right, Z up, origin on the ground between the feet.
Vertex colour: rgb sRGB albedo, a = what it is made of (KIND, repeated in Farmhand.shader).
"""
import math, os, struct, sys
import numpy as np
import bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
from gloveskin import smooth, smin, fbm

KIND = dict(skin=.05, shirt=.15, tweed=.25, mole=.35, leather=.45, rubber=.55, hair=.65, wood=.75, steel=.85, eye=.95)
# name, parent, pivot, tip. The right side is +X.
SPINE = [("hips", -1, (0, 0, .95), (0, 0, 1.06)), ("spine", 0, (0, 0, 1.06), (0, 0, 1.22)), ("chest", 1, (0, 0, 1.22), (0, 0, 1.45)),
         ("neck", 2, (0, -.005, 1.445), (0, .014, 1.53)), ("head", 3, (0, .014, 1.53), (0, .018, 1.76))]
def arm(s): return [("clavicle", 2, (.03 * s, 0, 1.405), (.195 * s, -.004, 1.395)), ("upperarm", 0, (.195 * s, -.004, 1.395), (.200 * s, -.012, 1.110)),
                    ("forearm", 0, (.200 * s, -.012, 1.110), (.200 * s, .0, .852)), ("hand", 0, (.200 * s, .0, .852), (.200 * s, .0, .767))]
def leg(s): return [("thigh", 0, (.092 * s, 0, .92), (.098 * s, .012, .495)), ("shin", 0, (.098 * s, .012, .495), (.100 * s, -.012, .098)), ("foot", 0, (.100 * s, -.012, .098), (.112 * s, .15, .0))]
BONES = list(SPINE)
for s in (1, -1):
    b = len(BONES); BONES += [(n, 2 if i == 0 else b + i - 1, p, t) for i, (n, _, p, t) in enumerate(arm(s))]
for s in (1, -1):
    b = len(BONES); BONES += [(n, 0 if i == 0 else b + i - 1, p, t) for i, (n, _, p, t) in enumerate(leg(s))]
FORK = len(BONES); BONES.append(("fork", -1, (0, 0, 0), (0, 1.5, 0)))
CLAV, UPPER, FORE, HAND, THIGH, SHIN, FOOT = 5, 6, 7, 8, 13, 14, 15      # + 4 for the left arm, + 3 for the left leg

def cone(p, a, b, ra, rb, sx=1.0, sy=1.0):
    s = np.array([1 / sx, 1 / sy, 1]); q = p * s; a = np.array(a, float) * s; b = np.array(b, float) * s
    ab = b - a; t = np.clip((q - a) @ ab / max(1e-12, ab @ ab), 0, 1)
    return (np.linalg.norm(q - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)) * min(1.0, sx, sy)
def egg(p, c, r):
    r = np.array(r, float); q = (p - np.array(c, float)) / r; k = np.linalg.norm(q, axis=1)
    return (k - 1) * k / np.maximum(1e-6, np.linalg.norm(q / r, axis=1))
def chain(p, pts, k=.006):
    d = None
    for (a, ra), (b, rb) in zip(pts, pts[1:]):
        e = cone(p, a, b, ra, rb); d = e if d is None else smin(d, e, k)
    return d
def fold(p): return np.c_[np.abs(p[:, 0]), p[:, 1:]]
def tilt(p, c, deg):
    """About the X axis through c, positive tips the front down."""
    a = math.radians(deg); q = p - np.array(c); ca, sa = math.cos(a), math.sin(a)
    return np.c_[q[:, 0], q[:, 1] * ca - q[:, 2] * sa, q[:, 1] * sa + q[:, 2] * ca]
def crease(p, scale, deep): return (fbm(p * np.array(scale) + 3.7) - .5) * deep

# ---- the clothes ------------------------------------------------------------------------------------------
def trunk(p):
    d = cone(p, (0, .004, 1.30), (0, .012, 1.09), .122, .128, 1.34, 1.0)
    d = smin(d, cone(p, (0, .018, 1.10), (0, .012, 1.02), .130, .124, 1.24, 1.0), .05)     # he likes his dinner
    d = smin(d, cone(fold(p), (.075, -.010, 1.365), (.148, -.008, 1.372), .080, .060), .05)
    return smin(d, cone(p, (0, -.012, 1.40), (0, -.004, 1.47), .088, .062), .05)
def neckline(p):
    """Positive inside the V of the waistcoat."""
    return np.minimum(.004 + .52 * (p[:, 2] - 1.225) - np.abs(p[:, 0]) * 1.25, p[:, 1] - .0)
def shirt(p):
    return np.maximum(trunk(p) + .004, 1.17 - p[:, 2])
def waistcoat(p):
    d = trunk(p) - .011 + crease(p, (16, 16, 9), .010)
    d = np.maximum(d, neckline(p) * .8)                                                     # the V
    m = fold(p); d = np.maximum(d, -(np.linalg.norm((m - np.array([.226, -.004, 1.372])) * np.array([1, .92, .80]), axis=1) - .086))    # armholes
    hem = .945 - .030 * smooth(.10, .015, np.abs(np.abs(p[:, 0]) - .045)) * smooth(.0, .08, p[:, 1])
    d = np.maximum(d, hem - p[:, 2])
    d = np.maximum(d, p[:, 2] - 1.445 - .02 * smooth(.02, -.06, p[:, 1]))
    return d
def trousers(p):
    m = fold(p)
    d = cone(p, (0, .002, 1.03), (0, -.006, .955), .118, .122, 1.30, 1.0)
    d = smin(d, cone(m, (.080, -.030, .925), (.085, -.030, .90), .098, .092), .05)
    leg_ = cone(m, (.090, 0, .90), (.098, .012, .50), .096, .071)
    leg_ = smin(leg_, cone(m, (.098, .012, .50), (.100, -.006, .30), .070, .062), .02)
    d = smin(d, leg_, .03)
    knee = smooth(.17, .03, np.abs(m[:, 2] - .49)); low = smooth(.46, .36, m[:, 2])
    d = d + np.sin(m[:, 2] * 105 + 5 * fbm(p * 11)) * .0040 * (knee * smooth(.02, -.03, m[:, 1]) + low) + crease(p, (13, 13, 8), .014)
    return np.maximum(np.maximum(d, .27 - p[:, 2]), p[:, 2] - 1.07)
def sleeve(p):                                                                               # of the right arm, rolled over the elbow
    d = cone(p, (.192, -.004, 1.368), (.200, -.012, 1.115), .068, .057)
    d = smin(d, cone(p, (.200, -.012, 1.115), (.200, -.008, 1.065), .058, .053), .02)
    near = smooth(.10, .02, np.abs(p[:, 2] - 1.12))
    d = d + np.sin(p[:, 2] * 120 + 6 * fbm(p * 13)) * .0032 * near + crease(p, (17, 17, 9), .012)
    roll = np.maximum(cone(p, (.200, -.008, 1.092), (.200, -.007, 1.050), .063, .061), np.maximum(1.046 - p[:, 2], p[:, 2] - 1.098))
    return np.maximum(smin(d, roll, .004), 1.044 - p[:, 2])
def forearm(p):
    return np.maximum(cone(p, (.200, -.010, 1.05), (.200, -.001, .87), .0445, .030, 1.0, 1.06), np.maximum(.858 - p[:, 2], p[:, 2] - 1.085))
G = np.array([.200, 0, .767])                                                                # the middle of the grip
def glove(p):
    q = (p - G) / 1.10
    d = cone(q, (.006, 0, .062), (.014, 0, .022), .026, .031, 1.0, 1.28)
    for j in range(4):
        y = -.0345 + .023 * j; r = (.0112, .0122, .0126, .0118)[j]; k = (0, .002, .003, .001)[j]
        f = chain(q, [((.022, y, .014), r * 1.1), ((.030, y, -.020 - k), r * 1.05), ((.004, y, -.038 - k), r), ((-.024, y, -.022), r * .95), ((-.025, y, .001), r * .88)], .004)
        d = smin(d, f, .0045)
    d = smin(d, chain(q, [((.004, .024, .046), .016), ((-.018, .040, .024), .0145), ((-.032, .030, .004), .0125)], .006), .008)
    cuff = np.maximum(cone(q, (.0, 0, .064), (.0, 0, .118), .030, .043), np.maximum(q[:, 2] - .112, .060 - q[:, 2]))
    d = smin(d, cuff, .010)
    return d + crease(p, (42, 42, 42), .0035)
def welly(p):                                                                                # the right boot
    d = cone(p, (.099, -.004, .335), (.100, -.012, .13), .076, .056)
    d = smin(d, cone(p, (.100, -.022, .075), (.107, .080, .050), .050, .049), .035)
    d = smin(d, cone(p, (.107, .080, .046), (.114, .158, .040), .050, .041, 1.06), .02)
    d = d + np.sin(p[:, 2] * 95 + 3 * fbm(p * 12)) * .0022 * smooth(.09, .02, np.abs(p[:, 2] - .155))
    lip = np.maximum(cone(p, (.099, -.004, .37), (.099, -.004, .33), .0815, .0800), np.maximum(p[:, 2] - .358, .338 - p[:, 2]))
    d = np.minimum(np.maximum(d, p[:, 2] - .356), lip)
    foot = np.minimum(cone(p, (.100, -.030, .0), (.107, .070, .0), .054, .0555), cone(p, (.107, .070, .0), (.114, .162, .0), .0555, .0475))
    sole = np.maximum(foot, np.maximum(p[:, 2] - .024, -p[:, 2]))
    return np.maximum(np.minimum(np.maximum(d, .004 - p[:, 2]), sole), -p[:, 2])

# ---- the head ---------------------------------------------------------------------------------------------
HEAD_UP, HEAD_AT = 1.055, np.array([0, .018, 1.530])          # how much bigger than modelled, and where (0, .012, 1.55) comes to
def H(p): return (p - HEAD_AT) / HEAD_UP + np.array([0, .012, 1.55])
def face(p):
    p = H(p); m = fold(p)
    d = cone(p, (0, -.018, 1.682), (0, .012, 1.688), .090, .084, .93)
    d = smin(d, cone(p, (0, .032, 1.655), (0, .040, 1.590), .068, .050), .03)
    d = smin(d, cone(p, (0, -.022, 1.62), (0, -.004, 1.47), .062, .058), .03)                # neck
    d = smin(d, cone(m, (.034, .060, 1.632), (.046, .040, 1.628), .0245, .026), .018)         # cheeks
    d = smin(d, cone(m, (.012, .088, 1.690), (.048, .066, 1.690), .0135, .015), .012)         # brow
    d = -smin(-d, np.linalg.norm(m - np.array([.032, .113, 1.6665]), axis=1) - .0205, .012)   # eye sockets
    d = smin(d, cone(p, (0, .088, 1.680), (0, .117, 1.640), .0090, .0165), .010)              # a good nose
    d = smin(d, np.linalg.norm(m - np.array([.0135, .103, 1.6345]), axis=1) - .0098, .007)
    ear = np.maximum(egg(m, (.084, -.010, 1.652), (.012, .021, .033)), -(np.linalg.norm((m - np.array([.098, -.004, 1.655])) * np.array([1, 1, .7]), axis=1) - .0125))
    return smin(d, ear, .008)
def beard(p):
    q = H(p); m = fold(q)
    d = chain(m, [((.072, .004, 1.640), .010), ((.062, .028, 1.592), .022), ((.036, .062, 1.560), .030), ((0, .078, 1.548), .034)], .02)
    d = smin(d, cone(q, (0, .076, 1.555), (0, .066, 1.515), .034, .020), .02)
    d = smin(d, chain(m, [((0, .1125, 1.6165), .0125), ((.022, .107, 1.609), .0130), ((.044, .088, 1.590), .0085)], .006), .005)     # moustache
    d = np.minimum(d, chain(m, [((.0125, .1035, 1.6905), .0055), ((.030, .0985, 1.6985), .0072), ((.051, .080, 1.6925), .0045)], .004))  # brows
    back = np.maximum(cone(q, (0, -.018, 1.682), (0, .012, 1.688), .0955, .089, .945), np.maximum(q[:, 1] - .012 - .3 * (q[:, 2] - 1.64), 1.615 - q[:, 2]))
    d = np.minimum(d, back)
    return d + (fbm(q * np.array([85, 60, 38.])) - .5) * .0090
def cap(p):
    q = H(p); t = tilt(q, (0, -.004, 1.728), 7)
    d = egg(t, (0, -.008, .010), (.108, .128, .044)); d = np.maximum(d, -.012 - t[:, 2])
    d = smin(d, np.maximum(cone(q, (0, -.018, 1.694), (0, .008, 1.700), .0965, .0935, .945), np.maximum(1.700 - .10 * q[:, 1] - q[:, 2], q[:, 2] - 1.742)), .006)     # band
    top = egg(t, (0, .085, .006), (.082, .058, .028)); d = smin(d, top, .012)                 # pulled down over the peak
    e = tilt(q, (0, .108, 1.7085), 14); e[:, 2] += e[:, 0] ** 2 * 4.2
    d = smin(d, egg(e, (0, .002, 0), (.076, .052, .0082)), .003)
    return d + crease(p, (24, 24, 30), .0055)
def kerchief(p):
    m = fold(p); a = np.arctan2(p[:, 0], p[:, 1]); r = np.hypot(p[:, 0], (p[:, 1] + .004) * 1.02)
    z = 1.462 - .030 * np.cos(a); d = np.hypot((r - .073) * .9, (p[:, 2] - z) * .62) - .0165 + np.sin(a * 9 + p[:, 2] * 90) * .0022
    d = smin(d, egg(p, (.004, .084, 1.425), (.019, .015, .016)), .005)
    for s, l in ((1, 1.0), (-1, .8)):
        a_, b_ = np.array([.006 * s, .088, 1.420]), np.array([.032 * s, .106 + .004 * s, 1.420 - .055 * l]); q = p - a_; ab = b_ - a_; t = np.clip(q @ ab / (ab @ ab), 0, 1)
        o = q - t[:, None] * ab; d = smin(d, np.hypot(np.hypot(o[:, 0], o[:, 2]) / (.8 + 1.2 * t) * 1.0 - .0, o[:, 1] * 2.2) - .0095, .005)
    return d

def gradient(f, p, e=.0012):
    g = np.stack([f(p + np.eye(3)[k] * e) - f(p - np.eye(3)[k] * e) for k in range(3)], 1)
    return g / np.maximum(1e-9, np.linalg.norm(g, axis=1, keepdims=True))

def surface(f, lo, hi, h, tris):
    """Mesh a field and thin it out to about the wanted number of triangles."""
    import openvdb
    lo = np.array(lo, float); n = np.ceil((np.array(hi) - lo) / h).astype(int)
    c = [lo[k] + h * np.arange(n[k]) for k in range(3)]; vol = np.zeros(n, np.float32)
    for i in range(0, n[0], 16):
        X = np.stack(np.meshgrid(c[0][i:i + 16], c[1], c[2], indexing="ij"), -1)
        vol[i:i + 16] = np.clip(f(X.reshape(-1, 3)), -3 * h, 3 * h).reshape(X.shape[:3])
    grid = openvdb.FloatGrid(3 * h); grid.copyFromArray(vol); grid.transform = openvdb.createLinearTransform(voxelSize=h)
    v, q = grid.convertToQuads(isovalue=0.0); v = np.asarray(v, float) + lo; q = np.asarray(q)
    me = bpy.data.meshes.new("skin"); me.from_pydata(v.tolist(), [], q.tolist()); me.update()
    ob = bpy.data.objects.new("skin", me); bpy.context.collection.objects.link(ob)
    dec = ob.modifiers.new("dec", "DECIMATE"); dec.ratio = min(1.0, tris / (2 * len(q)))
    out = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); out.calc_loop_triangles()
    P = np.array([x.co[:] for x in out.vertices]); T = np.array([t.vertices[:] for t in out.loop_triangles])
    bpy.data.objects.remove(ob)
    n = gradient(f, P); g = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    flip = (g * n[T].sum(1)).sum(1) < 0; T[flip] = T[flip][:, ::-1]
    return P, n, T

# ---- how it follows the bones ----------------------------------------------------------------------------
def follow(p, bones, soft=.022):
    """Weights by the distance to each of these bones, blended over about `soft` metres at a joint."""
    D = np.stack([cone(p, BONES[b][2], BONES[b][3], .001, .001) for b in bones], 1)
    W = np.exp(-(D - D.min(1, keepdims=True)) / soft)
    return finish(np.tile(np.array(bones), (len(p), 1)), W)
def finish(idx, W):
    n = len(W)
    if W.shape[1] < 4: idx = np.c_[idx, np.zeros((n, 4 - W.shape[1]), int)]; W = np.c_[W, np.zeros((n, 4 - W.shape[1]))]
    top = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, top, 1); i = np.take_along_axis(idx, top, 1); w = w / w.sum(1, keepdims=True)
    b = np.round(w * 255).astype(int); b[:, 0] += 255 - b.sum(1); i = np.where(b > 0, i, 0)
    return i, b
def along(p, bones, stops, axis=2, soft=.03):
    """Weights by height alone: bones from the bottom up, `stops` the heights of the joints between them."""
    z = p[:, axis]; W = np.ones((len(p), len(bones)))
    for k, s in enumerate(stops):
        u = smooth(s - soft, s + soft, z)
        for j in range(len(bones)): W[:, j] *= u if j > k else 1 - u
    return finish(np.tile(np.array(bones), (len(p), 1)), W)
def legs(p):
    """The two thighs share the cloth between them, so that it doesn't split in a long stride."""
    z = p[:, 2]; hip = smooth(.985, .85, z); right = smooth(-.028, .028, p[:, 0]); knee = smooth(.55, .43, z); shin = np.where(p[:, 0] > 0, SHIN, SHIN + 3)
    return finish(np.stack([np.zeros(len(p), int), np.full(len(p), THIGH), np.full(len(p), THIGH + 3), shin], 1), np.stack([1 - hip, hip * right * (1 - knee), hip * (1 - right) * (1 - knee), hip * knee], 1))

# ---- colours ------------------------------------------------------------------------------------------------
C = lambda *c: np.array(c, float)
SKIN, RUDDY = C(.80, .575, .445), C(.77, .42, .335)
BODY = lambda p: np.minimum(trunk(p) - .011, trousers(p))
ALL = [lambda p: trunk(p) - .008, trousers, face, beard, cap, lambda p: sleeve(fold(p)), lambda p: welly(fold(p)), lambda p: glove(fold(p)), lambda p: forearm(fold(p)), kerchief]

def shade(p, n):
    """Open sky or a fold: how far the clothes are, a little way out along the normal."""
    o = np.ones(len(p))
    for h, k in ((.012, .45), (.035, .40), (.09, .40)):
        q = p + n * h; d = np.full(len(p), 9.)
        for f in ALL: d = np.minimum(d, f(q))
        o *= 1 - k * np.clip(1 - d / h, 0, 1)
    return np.clip(o, .25, 1)

def main(out, shots=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    parts = []
    def flat(rgb): return lambda p, n: np.tile(C(*rgb), (len(p), 1))
    def add(name, f, lo, hi, h, tris, kind, colour, weights, both=False, hide=(), lit=None):
        P, n, T = surface(f, lo, hi, h, tris)
        if lit: n = gradient(lit, P)                                         # a cut edge is lit like the cloth it ends
        for g, deep in hide:                                                # what a garment over it covers for good
            under = g(P) < -deep; T = T[~under[T].all(1)]
        used = np.unique(T); new = np.full(len(P), -1); new[used] = np.arange(len(used)); P, n, T = P[used], n[used], new[T]
        c = colour(P, n); i, w = weights(P); parts.append((name, P, n, T, c, KIND[kind], i, w, False))
        if both:
            m = np.array([-1, 1, 1]); j = np.where(i >= THIGH, i + 3, np.where(i >= CLAV, i + 4, i)); j = np.where(w > 0, j, 0)
            parts.append((name + "'", P * m, n * m, T[:, ::-1], c, KIND[kind], j, w, False))
    def mud(c, p, top, much, tone=(.34, .27, .19)):
        k = (np.clip(smooth(top, .0, p[:, 2]) * 1.2 - (1 - fbm(p * 26)) * .9 + .25, 0, 1) * much)[:, None]; return c * (1 - k) + C(*tone) * k
    trunk_w = lambda p: along(p, (0, 1, 2), (1.06, 1.22), soft=.055)
    def coat_c(p, n):
        c = np.tile(C(.355, .285, .205), (len(p), 1)); front = (n[:, 1] > .2)
        gap = smooth(.0065, .001, np.abs(p[:, 0] - .002)) * front * (p[:, 2] < 1.235); c = c * (1 - .55 * gap[:, None])
        return c * (.92 + .16 * fbm(p * 9))[:, None]
    def leg_c(p, n):
        c = np.tile(C(.445, .375, .275), (len(p), 1)) * (.86 + .28 * fbm(p * 7))[:, None]
        worn = (smooth(.09, .02, np.linalg.norm((fold(p) - C(.098, .08, .50)) * C(1, .8, .8), axis=1)) * .25)[:, None]
        return mud(c * (1 - worn) + C(.60, .53, .42) * worn, p, .62, .45)
    def boot_c(p, n):
        c = np.where((p[:, 2] < .0255)[:, None], C(.16, .13, .10), C(.165, .235, .135)); c = np.where(((p[:, 2] > .3365))[:, None], C(.20, .27, .16), c)
        return mud(c, p, .20, .85)
    def face_c(p, n):
        q = H(p); m = fold(q); c = np.tile(SKIN, (len(p), 1)) * (.94 + .12 * fbm(p * 40))[:, None]
        red = np.clip(smooth(.040, .008, np.linalg.norm(m - C(.043, .075, 1.635), axis=1)) * .75 + smooth(.030, .010, np.linalg.norm(q - C(0, .125, 1.638), axis=1)) * .85 + (m[:, 0] > .080) * .6, 0, 1)[:, None] * .8
        c = c * (1 - red) + RUDDY * red
        lid = smooth(.0205, .012, np.linalg.norm(m - EYE, axis=1))[:, None] * .45; return c * (1 - lid) + C(.50, .30, .23) * lid
    def beard_c(p, n):
        k = fbm(H(p) * np.array([95, 70, 30.])); return C(.63, .585, .52) * (.62 + .72 * k)[:, None]
    def glove_c(p, n):
        k = np.clip(fbm(p * 30) * 1.3 - .2, 0, 1)[:, None]; return C(.80, .64, .42) * k + C(.60, .42, .24) * (1 - k)
    q = np.array([[.040, .150, 1.668]]); d = np.array([[-.10, -.99, -.0]]); d /= np.linalg.norm(d)
    raw = lambda p: face((p - C(0, .012, 1.55)) * HEAD_UP + HEAD_AT)
    for _ in range(80): q = q + d * np.maximum(0, raw(q))[:, None] * .7
    EYE = q[0] + d[0] * .0072
    add("trousers", trousers, (-.26, -.18, .24), (.26, .18, 1.10), .0075, 470, "mole", leg_c, legs, hide=[(lambda p: trunk(p) - .008 + 9 * (p[:, 2] < .985), .004), (lambda p: welly(fold(p)) + 9 * (p[:, 2] > .33), .004)])
    add("shirt", shirt, (-.25, -.16, 1.14), (.25, .18, 1.50), .0075, 330, "shirt", flat((.80, .76, .68)), trunk_w, hide=[(waistcoat, .002)], lit=trunk)
    add("waistcoat", waistcoat, (-.27, -.17, .88), (.27, .19, 1.50), .0055, 560, "tweed", coat_c, trunk_w, hide=[(shirt, .003)], lit=trunk)
    add("sleeve", sleeve, (.10, -.10, 1.02), (.30, .10, 1.47), .006, 210, "shirt", flat((.80, .76, .68)), lambda p: along(p, (FORE, UPPER), (1.110,), soft=.04), True)
    add("forearm", forearm, (.13, -.07, .84), (.27, .07, 1.10), .005, 56, "skin", lambda p, n: np.tile(SKIN * .96, (len(p), 1)), lambda p: finish(np.full((len(p), 1), FORE), np.ones((len(p), 1))), True)
    add("glove", glove, (.12, -.08, .70), (.28, .08, .91), .0032, 290, "leather", glove_c, lambda p: finish(np.full((len(p), 1), HAND), np.ones((len(p), 1))), True)
    add("welly", welly, (.0, -.12, -.01), (.21, .24, .39), .005, 215, "rubber", boot_c, lambda p: along(p, (FOOT, SHIN), (.125,), soft=.045), True)
    rigid = lambda b: lambda p: finish(np.full((len(p), 1), b), np.ones((len(p), 1)))
    add("face", face, (-.13, -.13, 1.42), (.13, .17, 1.80), .0035, 600, "skin", face_c, lambda p: along(p, (3, 4), (1.525,), soft=.03), hide=[(cap, .004), (kerchief, .003), (lambda p: trunk(p) - .0, .003)])
    add("beard", beard, (-.13, -.13, 1.46), (.13, .15, 1.76), .0035, 340, "hair", beard_c, rigid(4), hide=[(face, .003), (cap, .004)])
    add("cap", cap, (-.14, -.17, 1.66), (.14, .20, 1.83), .0045, 260, "tweed", lambda p, n: np.tile(C(.40, .375, .325), (len(p), 1)), rigid(4), hide=[(face, .004)])
    add("kerchief", kerchief, (-.12, -.12, 1.33), (.12, .15, 1.53), .0045, 180, "mole", lambda p, n: np.tile(C(.62, .13, .10), (len(p), 1)) * (.85 + .3 * fbm(p * 30))[:, None], lambda p: along(p, (2, 3), (1.45,), soft=.04), hide=[(face, .004), (trunk, .004)])

    def solid(name, P, N, T, c, kind, bone):
        P = np.array(P, float); parts.append((name, P, np.array(N, float), np.array(T), np.broadcast_to(np.array(c, float), (len(P), 3)).copy(), KIND[kind], np.tile([bone, 0, 0, 0], (len(P), 1)), np.tile([255, 0, 0, 0], (len(P), 1)), bone == FORK))
    def ball(c, r, look, rows, sides, colour, kind, bone, half=math.pi, squash=1.0):
        look = np.array(look, float); look /= np.linalg.norm(look); up = np.array([0, 0, 1.0]) if abs(look[2]) < .9 else np.array([1.0, 0, 0]); e1 = np.cross(look, up); e1 /= np.linalg.norm(e1); e2 = np.cross(e1, look)
        P, N, Cc, T = [], [], [], []
        for i in range(rows + 1):
            a = half * i / rows
            for k in range(sides):
                b = 2 * math.pi * k / sides; n = look * math.cos(a) + (e1 * math.cos(b) + e2 * math.sin(b)) * math.sin(a); P.append(np.array(c) + (n - look * (n @ look) * (1 - squash)) * r); N.append(n); Cc.append(colour(a, n))
        for i in range(rows):
            for k in range(sides):
                a, b, c_, d_ = i * sides + k, (i + 1) * sides + k, (i + 1) * sides + (k + 1) % sides, i * sides + (k + 1) % sides; T += ([(a, b, c_)] if i == 0 else [(a, b, c_), (a, c_, d_)])
        T = np.array(T); P_ = np.array(P); g = np.cross(P_[T[:, 1]] - P_[T[:, 0]], P_[T[:, 2]] - P_[T[:, 0]]); f = (g * np.array(N)[T].sum(1)).sum(1) < 0; T[f] = T[f][:, ::-1]
        solid("ball", P, N, T, Cc, kind, bone)
    def rod(pts, r, sides, c, kind, bone, caps=True):
        P, N, T = [], [], []; pts = [np.array(q, float) for q in pts]; r = r if isinstance(r, (list, tuple)) else [r] * len(pts); e = None
        for i, q in enumerate(pts):
            t = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]; t /= np.linalg.norm(t); e = np.cross(t, [0, 0, 1.0]) if e is None else e - t * (e @ t); e /= np.linalg.norm(e); g = np.cross(t, e)
            for k in range(sides): n = e * math.cos(2 * math.pi * k / sides) + g * math.sin(2 * math.pi * k / sides); P.append(q + n * r[i]); N.append(n)
        for i in range(len(pts) - 1):
            for k in range(sides): a, b = i * sides + k, i * sides + (k + 1) % sides; T += [(a, b, b + sides), (a, b + sides, a + sides)]
        if caps:
            for i, s in ((0, -1), (len(pts) - 1, 1)):
                t = pts[1] - pts[0] if i == 0 else pts[-1] - pts[-2]; t = t / np.linalg.norm(t) * s; o = len(P)
                for k in range(sides): P.append(P[i * sides + k]); N.append(t)
                for k in range(1, sides - 1): T.append((o, o + k, o + k + 1) if s > 0 else (o, o + k + 1, o + k))
        T = np.array(T); P_ = np.array(P); g = np.cross(P_[T[:, 1]] - P_[T[:, 0]], P_[T[:, 2]] - P_[T[:, 0]]); f = (g * np.array(N)[T].sum(1)).sum(1) < 0; T[f] = T[f][:, ::-1]
        solid("rod", P, N, T, c, kind, bone)
    out_of = lambda v: (np.array(v) - C(0, .012, 1.55)) * HEAD_UP + HEAD_AT
    for s in (1, -1):
        ball(out_of(EYE * C(s, 1, 1)), .0118, (.06 * s, 1, -.10), 5, 10, lambda a, n: (.62, .40, .31) if n[2] > .34 or n[2] < -.72 else (.03, .03, .035) if a < .45 else (.20, .25, .28) if a < .85 else (.74, .70, .64), "eye", 4, half=2.0)
    for z in (1.20, 1.135, 1.07, 1.005):                                    # waistcoat buttons
        q = np.array([[.004, .30, z]])
        for _ in range(60): q[:, 1] -= np.maximum(0, waistcoat(q)) * .8
        n = gradient(waistcoat, q)[0]; ball(q[0] - n * .001, .0085, n, 2, 6, lambda a, n: (.16, .11, .07), "leather", 1 if z > 1.06 else 0, half=math.pi / 2, squash=.5)
    # The fork lies along +Y, its butt at .14 (HandRig.Butt): an ash shaft, a socket, three tines that sweep up a little.
    rod([(0, .14, 0), (0, .152, 0), (0, .50, 0), (0, 1.18, 0)], [.012, .0165, .0160, .0155], 7, (.62, .47, .29), "wood", FORK)
    rod([(0, 1.10, 0), (0, 1.13, 0), (0, 1.235, 0)], [.0195, .0200, .0125], 7, (.30, .29, .28), "steel", FORK)
    for s in (-1, 0, 1): rod([(0, 1.215, 0), (.055 * s, 1.250, -.006), (.088 * s, 1.300, -.016), (.094 * s, 1.41, -.018), (.090 * s, 1.545, .012)], [.0075, .0075, .0072, .0062, .0020], 5, (.40, .395, .39), "steel", FORK, caps=False)

    V, N, CC, T, BI, BW = [], [], [], [], [], []; count = 0; tally = {}
    for name, p, n, t, c, kind, i, w, bare in parts:
        o = np.ones(len(p)) if bare or name == "ball" else shade(p, n)
        V.append(p); N.append(n * o[:, None]); CC.append(np.c_[np.clip(c, 0, 1), np.full(len(p), kind)]); T.append(np.asarray(t) + count); BI.append(i); BW.append(w); count += len(p); tally[name] = tally.get(name, 0) + len(t)
    V, N, CC, T, BI, BW = (np.concatenate(k) for k in (V, N, CC, T, BI, BW))
    meshbytes.write_raw(os.path.join(out, "Farmhand.bytes"), V.tolist(), N.tolist(), CC.tolist(), T.tolist())      # the normal's length is the shade
    b = bytearray(struct.pack("<i", len(BONES)))
    for name, parent, p, tip in BONES: b += struct.pack("<i6f", parent, p[0], p[2], p[1], tip[0], tip[2], tip[1])
    b += struct.pack("<i", len(V))
    for i in range(len(V)): b += struct.pack("<8B", *BI[i], *BW[i])
    with open(os.path.join(out, "FarmhandRig.bytes"), "wb") as fh: fh.write(b)
    print(f"[farmhand] {len(V)} verts, {len(T)} tris, {len(BONES)} bones; {tally}")
    if shots: render(V, N, CC, T, shots)

def render(V, N, CC, T, to):
    sc = bpy.context.scene; me = bpy.data.meshes.new("m"); me.from_pydata(V.tolist(), [], T.tolist()); at = me.color_attributes.new("c", "FLOAT_COLOR", "POINT")
    o = np.linalg.norm(N, axis=1); at.data.foreach_set("color", np.c_[(CC[:, :3] ** 2.2) * o[:, None], np.ones(len(V))].ravel())
    me.normals_split_custom_set_from_vertices((N / o[:, None]).tolist()); ob = bpy.data.objects.new("m", me); sc.collection.objects.link(ob)
    mt = bpy.data.materials.new("m"); mt.use_nodes = True; nt = mt.node_tree; a = nt.nodes.new("ShaderNodeVertexColor"); a.layer_name = "c"; nt.links.new(a.outputs[0], nt.nodes["Principled BSDF"].inputs["Base Color"]); nt.nodes["Principled BSDF"].inputs["Roughness"].default_value = .8; me.materials.append(mt)
    sun = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN")); sun.data.energy = 3.2; sun.data.angle = .02; sun.rotation_euler = (.85, .1, 2.4); sc.collection.objects.link(sun)
    sc.world = bpy.data.worlds.new("w"); sc.world.use_nodes = True; sc.world.node_tree.nodes["Background"].inputs[0].default_value = (.55, .68, .85, 1); sc.world.node_tree.nodes["Background"].inputs[1].default_value = .75
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera = cam; sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 24; sc.view_settings.view_transform = "Standard"
    from mathutils import Vector
    for name, eye, look, fov, size in (("front", (.9, 4, 1.5), (0, 0, .92), 28, (560, 1000)), ("back", (-2, -3.6, 1.6), (0, 0, .92), 28, (560, 1000)), ("side", (4.1, .2, 1.3), (0, 0, .92), 28, (560, 1000)), ("face", (.45, 1.1, 1.66), (0, .02, 1.60), 24, (800, 800)), ("hand", (.9, .5, .95), (.2, 0, .80), 22, (500, 500))):
        cam.location = eye; cam.rotation_euler = (Vector(look) - Vector(eye)).to_track_quat("-Z", "Y").to_euler(); cam.data.angle = math.radians(fov); cam.data.sensor_fit = "VERTICAL"
        sc.render.resolution_x, sc.render.resolution_y = size; sc.render.filepath = os.path.join(to, name + ".png"); bpy.ops.render.render(write_still=True)

if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:]; main(a[0], a[1] if len(a) > 1 else None)

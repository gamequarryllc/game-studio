"""The sheepdog (economy spec 4, helpers): a border collie, about 0.54 m at the shoulder.

Run headless:  blender --background --factory-startup --python dog.py -- <out-dir>
Writes Dog.bytes (one continuous skin with its coat, standing) and DogRig.bytes (the skeleton
and how each vertex follows it, read by DogRig.cs).

Proportions and markings are matched to photographs of working collies: a deep chest and
tucked loin, a white ruff, bib and forelegs, a black saddle, a white blaze and muzzle, ears
that stand and tip over, britches and a low plumed tail. The body is a distance field meshed
with OpenVDB; over it lie some thousands of tapered locks of hair that follow the lie of the
coat, short on the face and legs, long on the ruff, britches and tail.

Blender axes: +Y forward (Unity +z), Z up, origin on the ground under the middle of the body.
Vertex colour: rgb sRGB albedo, a = place along a lock (0 root .. 0.8 tip; 1 = wet: eye, nose).
"""
import math, os, struct, sys
import numpy as np
import bpy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes
from gloveskin import smooth, smin, fbm

BODY_TRIS, HEAD_TRIS, LOCKS = 5400, 4200, 5300
UP = np.array([0, 0, 1.0])

# name, parent, pivot, tip, rough radius. The legs are listed for the +X side and mirrored.
SPINE = [("hips", -1, (0, -.20, .44), (0, -.04, .44), .10), ("chest", 0, (0, -.04, .44), (0, .20, .42), .11),
         ("neck", 1, (0, .21, .47), (0, .335, .61), .075), ("head", 2, (0, .340, .625), (0, .53, .625), .05),
         ("tail", 0, (0, -.295, .445), (0, -.405, .315), .045), ("tailend", 4, (0, -.405, .315), (0, -.475, .155), .045)]
LEG = [("foreupper", 1, (.072, .195, .385), (.076, .145, .280), .042), ("forelower", 6, (.076, .145, .280), (.070, .165, .118), .028),
       ("forepaw", 7, (.070, .165, .118), (.070, .205, .020), .024),
       ("thigh", 0, (.068, -.215, .410), (.080, -.160, .270), .060), ("shin", 9, (.080, -.160, .270), (.074, -.285, .155), .036),
       ("hindpaw", 10, (.074, -.285, .155), (.074, -.255, .020), .024)]
BONES = list(SPINE)
for side in (1, -1):
    base = len(BONES)
    for name, parent, a, b, r in LEG:
        BONES.append((name, parent if parent < 6 else base + parent - 6, (a[0] * side, a[1], a[2]), (b[0] * side, b[1], b[2]), r))


def cone(p, a, b, ra, rb, sx=1.0):
    """Distance to a rounded cone, squashed sideways by sx."""
    s = np.array([1 / sx, 1, 1]); q = p * s; a = np.array(a, float) * s; b = np.array(b, float) * s
    ab = b - a; t = np.clip((q - a) @ ab / max(1e-12, ab @ ab), 0, 1)
    return (np.linalg.norm(q - a - t[:, None] * ab, axis=1) - (ra + (rb - ra) * t)) * min(1.0, sx)

def fold(p): return np.c_[np.abs(p[:, 0]), p[:, 1:]]        # both sides at once

TAIL = [((0, -.27, .455), .036), ((0, -.345, .395), .046), ((0, -.405, .315), .054), ((0, -.445, .235), .050), ((0, -.480, .165), .034), ((0, -.520, .125), .010)]

def body(p):
    m = fold(p)
    d = cone(p, (0, .165, .405), (0, .02, .425), .128, .112, .80)
    d = smin(d, cone(p, (0, .02, .428), (0, -.20, .438), .106, .096, .88), .05)
    d = smin(d, cone(p, (0, -.20, .438), (0, -.27, .415), .098, .080, .95), .04)
    d = smin(d, cone(m, (.052, .195, .425), (.068, .150, .315), .062, .046), .035)
    d = smin(d, cone(m, (.058, -.205, .405), (.076, -.170, .295), .074, .050), .035)
    d = smin(d, cone(p, (0, .19, .475), (0, .335, .600), .098, .066, .95), .05)
    d = smin(d, cone(p, (0, .245, .43), (0, .235, .325), .078, .056, .95), .045)       # bib
    d = smin(d, cone(m, (.050, -.292, .385), (.062, -.292, .245), .050, .026), .03)     # britches
    leg = cone(m, (.072, .180, .345), (.076, .145, .270), .046, .034)
    leg = smin(leg, cone(m, (.076, .145, .270), (.070, .165, .118), .032, .022), .015)
    leg = smin(leg, cone(m, (.070, .165, .118), (.070, .188, .040), .022, .021), .012)
    leg = smin(leg, cone(m, (.070, .182, .027), (.070, .216, .021), .025, .019, 1.05), .012)
    hind = smin(cone(m, (.080, -.165, .285), (.076, -.262, .180), .050, .028), cone(m, (.075, -.282, .158), (.074, -.268, .040), .023, .021), .02)
    hind = smin(hind, cone(m, (.074, -.272, .026), (.074, -.238, .021), .024, .019, 1.05), .012)
    d = smin(smin(d, leg, .022), hind, .022)
    tail = np.full(len(p), 1e9)
    for (a, ra), (b, rb) in zip(TAIL, TAIL[1:]): tail = smin(tail, cone(p, a, b, ra, rb, .85), .012)
    d = smin(d, tail, .018)
    return np.maximum(d, -p[:, 2])

def leaf():
    """Points over one ear: it stands up and out, then the top third tips forward and down."""
    v = np.linspace(0, 1, 15); c = np.array([(.044, .350, .684), (.054, .344, .708), (.063, .342, .730), (.068, .343, .745), (.074, .350, .755), (.081, .364, .753)])
    k = np.linspace(0, 1, len(c)); C = np.stack([np.interp(v, k, c[:, i]) for i in range(3)], 1)
    C[1:-1] = (C[:-2] + 2 * C[1:-1] + C[2:]) / 4
    wide = np.array([.64, -.75, -.14]); wide /= np.linalg.norm(wide)
    w = .034 * np.clip(1 - v, 0, 1) ** .62 + .003
    out = []
    for u in np.linspace(-1, 1, 11):
        out.append(C + wide * (u * w)[:, None] + np.array([.52, .85, .0]) * (.030 * u * u * (1 - .75 * v))[:, None])     # a deep cup, open to the front
    return np.concatenate(out)
EAR = leaf()

def ear(p):
    m = fold(p); d = np.full(len(p), .05)
    near = np.where((np.abs(m[:, 0] - .06) < .055) & (np.abs(m[:, 1] - .36) < .075) & (np.abs(m[:, 2] - .73) < .07))[0]
    for i in range(0, len(near), 20000):
        q = m[near[i:i + 20000]]
        d[near[i:i + 20000]] = np.sqrt(((q[:, None] - EAR[None]) ** 2).sum(2).min(1)) - .0058
    return d

def skull(p):
    m = fold(p)
    d = cone(p, (0, .355, .652), (0, .402, .658), .061, .053, 1.10)
    d = smin(d, cone(p, (0, .335, .615), (0, .345, .640), .062, .058, 1.0), .03)
    d = smin(d, cone(m, (.040, .360, .628), (.036, .405, .632), .034, .024), .02)       # cheeks
    d = smin(d, cone(m, (.021, .420, .678), (.030, .412, .676), .0165, .014), .014)     # brows
    d = smin(d, cone(p, (0, .425, .641), (0, .503, .627), .039, .0270, .92), .016)      # muzzle, below a clear stop
    d = smin(d, cone(m, (.010, .455, .627), (.011, .501, .618), .024, .0175), .008)     # lips
    return d

def jaw(p): return cone(p, (0, .400, .606), (0, .490, .598), .027, .0145, .95)

def head(p):
    d = smin(skull(p), jaw(p), .0035)
    d = smin(d, cone(p, (0, .520, .638), (0, .5275, .637), .0130, .0115, 1.12), .004)   # nose
    return smin(d, ear(p), .012)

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
    flip = (g * n[T[:, 0]]).sum(1) < 0; T[flip] = T[flip][:, ::-1]
    return P, n, T


def follow(p, is_head):
    """Four bone indices and weights for each point."""
    n = len(BONES); D = np.zeros((len(p), n))
    for i, (name, parent, a, b, r) in enumerate(BONES):
        D[:, i] = cone(p, a, b, r, r)
        if i >= 6: D[:, i] += np.where(p[:, 0] * a[0] < 0, 1.0, 0.0)           # never the other side's leg
        if i in (4, 5): D[:, i] += np.where(p[:, 1] > -.285, .2, 0)
    W = np.exp(-(D - D.min(1, keepdims=True)) / .013)
    if is_head: W[:] = 0; W[:, 3] = 1
    else: W[:, 3] *= .3
    top = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, top, 1); w /= w.sum(1, keepdims=True)
    b = np.round(w * 255).astype(int); b[:, 0] += 255 - b.sum(1)
    return top, b, D.argmin(1)

def lie(p, n, bone, is_head):
    """Which way the coat lies, along the skin."""
    f = np.tile(np.array([0, -1.0, -.45]), (len(p), 1))
    f[:, 2] -= .8 * smooth(.46, .34, p[:, 2])
    front = smooth(.17, .27, p[:, 1]); f = f * (1 - front)[:, None] + np.array([0, -.30, -1.0]) * front[:, None]
    bib = front * smooth(.50, .42, p[:, 2]); f = f * (1 - bib)[:, None] + np.array([0, .10, -1.0]) * bib[:, None]
    if is_head:
        f = np.tile(np.array([0, -1.0, .12]), (len(p), 1)); f[:, 0] = np.sign(p[:, 0]) * .25
        cheek = smooth(.665, .625, p[:, 2]) * smooth(.45, .39, p[:, 1]); f += np.array([0, .1, -1.1]) * cheek[:, None]
        e = ear(p) < .006; f[e] = np.c_[np.sign(p[e, 0]) * .35, np.zeros(e.sum()), np.ones(e.sum())]
    for i, (name, parent, a, b, r) in enumerate(BONES):
        if i < 4: continue
        d = np.array(b) - np.array(a); d /= np.linalg.norm(d); f[bone == i] = d
    back = np.isin(bone, (9, 15)); f[back] = np.array([0, -.65, -1.0])
    f = f / np.linalg.norm(f, axis=1, keepdims=True)
    f = f - n * (f * n).sum(1, keepdims=True) * .9
    return f / np.maximum(1e-6, np.linalg.norm(f, axis=1, keepdims=True))

BLACK, BROWN = np.array([.062, .060, .063]), np.array([.125, .105, .092])
WHITE, CREAM = np.array([.87, .855, .815]), np.array([.72, .67, .59])

def coat(p, bone, is_head, eye):
    """Returns colour, and how white each point is."""
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]
    j = (fbm(p * 45 + 5) - .5) * .040; fine = fbm(p * np.array([150, 60, 90.]))
    def past(v, w=.006): return smooth(-w, w, v)
    if is_head:
        blaze = past(.0075 + .034 * smooth(.405, .455, y) + .004 * smooth(.40, .33, y) - x + j * .16, .003) * past(z - .640, .006)
        muzzle = past(y - .447 + j * .3 + .10 * (x - .02), .005)
        w = np.maximum(np.maximum(blaze, muzzle), past(.592 - z + j * .5))
        w *= 1 - past(.006 - ear(p), .003)
        w *= 1 - past(.026 + j * .2 - np.linalg.norm((fold(p) - eye) * np.array([1.25, .85, 1]), axis=1), .003) * past(x - .015, .003)      # dark round the eyes
    else:
        up = (y - .25) * .70 + (z - .49) * .71                                     # distance up the neck
        collar = past(up + .035 + j) * past(.105 - up + j) * past(z - .42, .02)
        chest = past(y - .185 + j) * past(.50 - z + j)
        belly = past(.335 - z + j) * past(y + .04, .02) * past(.07 - x, .01)
        w = np.maximum(np.maximum(collar, chest), belly)
        w = np.maximum(w, np.isin(bone, (6, 7, 8, 12, 13, 14)) * past(.315 - z + j))
        w = np.maximum(w, np.isin(bone, (10, 11, 16, 17)) * past(.135 - z + j))
        w = np.maximum(w, (bone == 5) * past(.205 - z + j))
    k = np.clip((fine - .35) * 1.6, 0, 1)[:, None]
    dark = BLACK * (1 - k * .35) + BROWN * k * .35
    pale = WHITE * (1 - k * .35) + CREAM * k * .35
    dirt = (smooth(.16, .01, z) * .30)[:, None] * (0 if is_head else 1); pale = pale * (1 - dirt) + np.array([.52, .42, .29]) * dirt
    return dark * (1 - w[:, None]) + pale * w[:, None], w

def build():
    rng = np.random.RandomState(4)
    # The eyes sit in the skin either side of the stop: find it, looking in from the front.
    p = np.array([[.044, .475, .668]]); d = np.array([[-.42, -.90, -.06]]); d /= np.linalg.norm(d)
    for _ in range(60): p = p + d * np.maximum(0, skull(p))[:, None] * .8
    eye = p[0] + d[0] * .0078
    parts = [(body, *surface(body, (-.17, -.55, -.01), (.17, .40, .69), .006, BODY_TRIS), False),
             (head, *surface(head, (-.12, .26, .54), (.12, .56, .79), .0032, HEAD_TRIS), True)]
    V, N, C, T, F, A, BI, BW = [], [], [], [], [], [], [], []
    count = 0
    def add(p, n, c, t, f, a, bi, bw):
        nonlocal count
        V.append(p); N.append(n); C.append(c); T.append(np.asarray(t) + count); F.append(f); A.append(a); BI.append(bi); BW.append(bw); count += len(p)
    for f, P, n, t, is_head in parts:
        bi, bw, bone = follow(P, is_head); flow = lie(P, n, bone, is_head); rgb, w = coat(P, bone, is_head, eye)
        a = np.full(len(P), .30)
        if is_head:
            m = fold(P); e = np.linalg.norm(m - eye, axis=1)
            rim = smooth(.0185, .0135, e)[:, None]; rgb = rgb * (1 - rim) + np.array([.05, .045, .045]) * rim
            nose = (P[:, 1] > .5185) & (P[:, 2] > .6235); rgb[nose] = (.055, .05, .052); a[nose] = 1
            lip = smooth(.0032, .0012, np.abs(skull(P) - jaw(P))) * smooth(.425, .45, P[:, 1]); rgb = rgb * (1 - .9 * lip[:, None])
            inner = (ear(P) < .002) & (n[:, 1] > .45); rgb[inner] = rgb[inner] * .5 + np.array([.30, .19, .17]) * .5
        # the coat's own soft lumps, so the skin between the locks is not smooth
        if not is_head: P = P + n * ((fbm(P * np.array([55, 24, 34.]) + 3) - .5) * .014 * smooth(.10, .30, P[:, 2]))[:, None]
        add(P, n, np.c_[rgb, a], t, flow, np.full(len(P), 255), bi, bw)
        # Locks, scattered by area and by how long the coat is there.
        tri = P[t]; area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
        c = tri.mean(1); cb = follow(c, is_head)[2]
        def length(q, b):
            if is_head:
                L = np.full(len(q), .011); L += .030 * smooth(.395, .335, q[:, 1]) + .014 * smooth(.63, .60, q[:, 2]) * smooth(.45, .40, q[:, 1])
                L = np.where(q[:, 1] > .44, .0, L); L = np.where(ear(q) < .004, .012, L)
                return np.where(np.linalg.norm(fold(q) - eye, axis=1) < .021, 0, L)
            L = np.full(len(q), .046) + .040 * smooth(.16, .25, q[:, 1]) + .016 * smooth(.36, .29, q[:, 2])
            L = np.where(np.isin(b, (7, 8, 13, 14, 10, 11, 16, 17)), .016, L)
            L = np.where(np.isin(b, (6, 7, 12, 13)) & (q[:, 1] < .150), .040, L)          # feathers down the back of the forelegs
            L = np.where(np.isin(b, (9, 15)) | ((q[:, 1] < -.25) & np.isin(b, (0,))), .050 + .035 * smooth(-.24, -.31, q[:, 1]), L)
            L = np.where(np.isin(b, (4, 5)), .085, L)
            return np.where(q[:, 2] < .035, 0, L)
        L = length(c, cb); want = area * np.where(L > 0, 1, 0) * np.clip(.030 / np.maximum(L, .012), .55, 2.0)
        number = int(LOCKS * (.24 if is_head else .76)); pick = rng.choice(len(t), number, p=want / want.sum())
        u = rng.rand(number, 2); s = np.sqrt(u[:, 0]); bary = np.stack([1 - s, s * (1 - u[:, 1]), s * u[:, 1]], 1)
        q = (tri[pick] * bary[:, :, None]).sum(1); qn = gradient(f, q)
        bi, bw, bone = follow(q, is_head); fl = lie(q, qn, bone, is_head); L = np.maximum(.008, length(q, bone)) * rng.uniform(.7, 1.25, number)
        # neighbouring locks lean together into clumps
        lean = np.stack([fbm(q * 28 + 9 * k) - .5 for k in range(3)], 1) * .9 + rng.normal(0, .07, (number, 3))
        fl = fl + lean; fl = fl - qn * (fl * qn).sum(1, keepdims=True); fl /= np.linalg.norm(fl, axis=1, keepdims=True)
        rgb, w = coat(q, bone, is_head, eye); tone = rng.uniform(.82, 1.18, number)[:, None]
        across = np.cross(fl, qn); wide = np.clip(L * .115, .0026, .0074) * rng.uniform(.8, 1.2, number)
        lift = rng.uniform(.08, .24, number) * L
        l1 = q + fl * (L * .5)[:, None] + qn * lift[:, None]
        l2 = q + fl * L[:, None] + qn * (lift * .75)[:, None] - UP * (L * .16)[:, None]
        r0 = q - qn * .003
        pts = np.stack([r0 - across * (wide * .7)[:, None], r0 + across * (wide * .7)[:, None], l1 + across * wide[:, None], l1 - across * wide[:, None], l2], 1)
        nn = np.stack([qn - across * .35, qn + across * .35, qn + across * .35, qn - across * .35, qn + fl * .25], 1); nn /= np.linalg.norm(nn, axis=2, keepdims=True)
        tip = rgb * tone + (1 - w[:, None]) * np.array([.014, .010, .008]) * rng.rand(number, 1)
        col = np.stack([rgb * tone * .86] * 2 + [rgb * tone] * 2 + [tip], 1); al = np.array([0, 0, .42, .42, .8])
        cols = np.concatenate([col, np.broadcast_to(al[None, :, None], (number, 5, 1))], 2)
        base = np.arange(number)[:, None] * 5
        tris = np.concatenate([base + np.array([0, 1, 2]), base + np.array([0, 2, 3]), base + np.array([3, 2, 4])])
        five = lambda v: np.repeat(v, 5, 0)
        add(pts.reshape(-1, 3), nn.reshape(-1, 3), cols.reshape(-1, 4), tris, five(fl), np.tile([0, 200, 200, 0, 100], number), five(bi), five(bw))
    # Eyes: amber iris, dark pupil, wet.
    for side in (1, -1):
        c = eye * np.array([side, 1, 1]); look = np.array([.50 * side, .86, .06]); look /= np.linalg.norm(look)
        a, b = np.meshgrid(np.linspace(0, math.pi, 9), np.linspace(0, 2 * math.pi, 13)[:-1], indexing="ij")
        e1 = np.cross(look, UP); e1 /= np.linalg.norm(e1); e2 = np.cross(e1, look)
        d = np.cos(a).reshape(-1, 1) * look + (np.sin(a) * np.cos(b)).reshape(-1, 1) * e1 + (np.sin(a) * np.sin(b)).reshape(-1, 1) * e2
        ang = a.reshape(-1); col = np.where((ang < .42)[:, None], [.02, .02, .02], np.where((ang < .95)[:, None], [.33, .17, .07], [.05, .04, .04]))
        tris = [t for i in range(8) for k in range(12) for t in ((i * 12 + k, (i + 1) * 12 + k, (i + 1) * 12 + (k + 1) % 12), (i * 12 + k, (i + 1) * 12 + (k + 1) % 12, i * 12 + (k + 1) % 12))]
        n = len(d); add(c + d * .0105, d, np.c_[col, np.ones(n)], tris, np.tile(UP, (n, 1)), np.full(n, 255), np.tile([3, 0, 0, 0], (n, 1)), np.tile([255, 0, 0, 0], (n, 1)))
    return [np.concatenate(k) for k in (V, N, C, T, F, A, BI, BW)]

def main(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    V, N, C, T, F, A, BI, BW = build()
    nv, nt = meshbytes.write_raw(os.path.join(out, "Dog.bytes"), V.tolist(), N.tolist(), np.clip(C, 0, 1).tolist(), T.tolist()) or (len(V), len(T))
    b = bytearray(struct.pack("<i", len(BONES)))
    for name, parent, p, tip, r in BONES: b += struct.pack("<i6f", parent, p[0], p[2], p[1], tip[0], tip[2], tip[1])
    b += struct.pack("<i", len(V)); f = np.clip(np.round(F * 127), -127, 127).astype(int)
    for i in range(len(V)): b += struct.pack("<8B3bB", *BI[i], *BW[i], f[i, 0], f[i, 2], f[i, 1], int(A[i]))
    with open(os.path.join(out, "DogRig.bytes"), "wb") as fh: fh.write(b)
    print(f"[dog] {nv} verts, {nt} tris, {len(BONES)} bones, {V.min(0).round(3)} to {V.max(0).round(3)}")

if __name__ == "__main__":
    main(sys.argv[-1] if os.path.isdir(sys.argv[-1]) else os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "Assets", "Resources", "Models")))

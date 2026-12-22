"""The shepherd's shearing camp round the wool basket (critique v3: the camp was a basket on
bare mud). Everything is modelled in place in world metres; CampDressing.cs loads it.

Run headless:  python3 campdressing.py <out-dir>
Writes CampTimber.bytes (awning poles and pegs, trestle table, stool, lantern post, signpost,
trough bearers, hazel and gate hurdles, a crook), CampSoft.bytes (canvas lean-to and guy
ropes, hay bales, wool sacks, enamel bucket, hurricane lantern, galvanised trough, the tools
on the table) and CampStraw.bytes (straw and trodden grass lying over the mud).
Vertex colour RGB is the albedo (sRGB), A the roughness, for the Prop shader: the timber takes
the full wood grain, the soft things and the straw the fainter grain of the Plastic material.

Plan (world x, z), kept clear of the basket's ring (118, 52), the wool pile west of it, the
dogs' row along z = 53.4, the baler, the truck and the walks from the start and to the hoof:
  awning 127.0, 53.8 opening south-west  |  hurdles behind it  |  trough 122.4, 51.6
  signpost 121.0, 49.9  |  lantern post 119.2, 54.4  |  seat bale 116.2, 54.6
"""
import math, os, sys
import bpy
from mathutils import Vector, Matrix, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from campkit import Kit, tint, mix

ASH = (0.56, 0.47, 0.33, 0.8)          # peeled poles, table and stool
OAK = (0.40, 0.33, 0.24, 0.85)         # weathered sawn timber
OAK_DARK = (0.28, 0.23, 0.17, 0.9)
HAZEL = (0.37, 0.30, 0.22, 0.9)        # bark side of a split rod
HAZEL_SPLIT = (0.63, 0.53, 0.36, 0.85) # its pale cleft face
CANVAS = (0.80, 0.75, 0.61, 0.92)
CANVAS_DIRT = (0.52, 0.47, 0.35, 0.95)
ROPE = (0.64, 0.55, 0.37, 0.95)
STRAW = (0.80, 0.68, 0.42, 0.95)
HAY = (0.58, 0.55, 0.34, 0.97)
HESSIAN = (0.54, 0.455, 0.325, 0.98)
WOOL = (0.88, 0.84, 0.74, 0.97)
ENAMEL = (0.91, 0.90, 0.85, 0.22)
NAVY = (0.08, 0.11, 0.24, 0.25)
RUST = (0.33, 0.17, 0.09, 0.8)
GALV = (0.60, 0.62, 0.62, 0.38)
IRON = (0.13, 0.12, 0.12, 0.5)
STEEL = (0.42, 0.43, 0.45, 0.3)
LAMP_RED = (0.56, 0.13, 0.09, 0.4)
GLASS = (0.80, 0.78, 0.66, 0.08)
WATER = (0.10, 0.14, 0.15, 0.05)
PAINT = (0.86, 0.83, 0.72, 0.7)        # limewashed board
LETTER = (0.36, 0.08, 0.06, 0.7)       # raddle red, brushed on

AWNING = (127.0, 53.8, math.radians(-30.0))   # x, z, yaw: its open front faces local -Y
BASKET = Vector((118.0, 52.0, 0.0))


def awning_fs(x, y):
    """Awning-local (x across, y back) to world (x, z)."""
    c, s = math.cos(AWNING[2]), math.sin(AWNING[2])
    return AWNING[0] + c * x - s * y, AWNING[1] + s * x + c * y


def canvas_height(y, u=0.5):
    v = (y + 1.2) / 2.4
    return 2.03 - v * 1.46 - 0.07 * math.sin(math.pi * v) * (0.55 + 0.45 * math.sin(math.pi * u))


# ---- the lean-to ----------------------------------------------------------------------------
def awning(T, S):
    for k in (T, S): k.place(AWNING[0], AWNING[1], 0.0, AWNING[2])
    rnd = S.rng
    # Canvas: a sheet from the ridge pole back down to a low rail, sagging between them, with
    # sewn seams every 85 cm, a scalloped valance over the front and a short drop at each side.
    us = [-0.014]
    for q in range(17):
        u = q / 16.0
        if q in (4, 8, 12): us += [u - 0.004, u + 0.004]
        else: us.append(u)
    us.append(1.014)
    seams = {i for i, u in enumerate(us) if any(abs(u - s) < 0.006 for s in (0.25, 0.5, 0.75))}
    vs = [-0.13, -0.06, -0.012] + [q / 8.0 for q in range(9)] + [1.03]
    def canvas(i, j):
        u, v = us[i], vs[j]
        uc = min(1.0, max(0.0, u))
        x = (uc - 0.5) * 3.5
        if v < 0.0:  # the valance, hanging in front of the ridge pole
            drop = {-0.13: 0.25, -0.06: 0.12, -0.012: 0.0}[v]
            scallop = 0.045 * abs(math.sin(math.pi * uc * 7.0)) if v < -0.1 else 0.0
            p = Vector((x, -1.2 - 0.05 - 0.035 * (drop > 0.2), 2.045 - drop + scallop))
        else:
            y = -1.2 + min(v, 1.0) * 2.4
            z = canvas_height(y, uc) + 0.012 * math.sin(uc * 23.0 + v * 5.0)
            if v > 1.0: y += 0.07; z -= 0.05      # the hem tucked round the rail
            p = Vector((x, y, z))
        if u < 0.0: p += Vector((-0.045, 0, -0.16 - 0.03 * math.sin(v * 9.0)))
        if u > 1.0: p += Vector((0.045, 0, -0.16 - 0.03 * math.cos(v * 7.0)))
        return p
    def canvas_col(i, j):
        u, v = us[i], vs[j]
        stain = noise.noise(Vector((u * 3.1, v * 2.3, 1.7))) * 0.5 + noise.noise(Vector((u * 9.0, v * 7.0, 4.0))) * 0.25
        c = tint(CANVAS, 0.93 + 0.16 * stain)
        c = mix(c, CANVAS_DIRT, min(1.0, max(0.0, (v - 0.72) / 0.3)) * 0.6 + (0.25 if v < -0.1 else 0.0))
        if i in seams: c = tint(c, 0.74)
        if u < 0.0 or u > 1.0: c = tint(c, 0.86)
        return c
    S.sheet(canvas, len(us) - 1, len(vs) - 1, canvas_col)

    # Timber: two front poles and the ridge pole lashed across them, three short stakes
    # carrying the back rail, and a peg for every rope.
    def pole(a, b, r, sides=6, taper=0.8):
        a, b = Vector(a), Vector(b)
        n = 4
        pts = [a.lerp(b, q / n) + Vector((0.012 * math.sin(q * 2.1 + a.x), 0.01 * math.cos(q * 1.7 + a.y), 0)) * (0 < q < n) for q in range(n + 1)]
        T.tube(pts, [r * (1.0 - (1.0 - taper) * q / n) for q in range(n + 1)], sides,
               [tint(ASH, 0.8 + 0.25 * rnd.random()) for _ in range(n + 1)])
    tops = []
    for sx in (-1, 1):
        foot, top = (sx * 1.78, -1.22, 0.0), (sx * 1.72, -1.2, 2.16)
        pole(foot, top, 0.042)
        tops.append(Vector((sx * 1.72, -1.2, 2.0)))
    pole((-1.98, -1.2, 1.985), (1.98, -1.2, 2.0), 0.034)
    pole((-1.9, 1.24, 0.52), (1.9, 1.24, 0.53), 0.027)
    for x in (-1.72, 0.0, 1.72):
        pole((x, 1.3, 0.0), (x * 1.01, 1.27, 0.66), 0.032, 5)
    def lash(p, axis, r):
        p, axis = Vector(p), Vector(axis).normalized()
        S.tube([p - axis * 0.045, p - axis * 0.015, p + axis * 0.015, p + axis * 0.045], [r * 0.9, r, r, r * 0.9], 6,
               lambda i, j: tint(ROPE, 0.75 + 0.3 * ((i + j) % 2)))
    for sx in (-1, 1):
        lash((sx * 1.725, -1.2, 2.0), (0, 0, 1), 0.058)
        lash((sx * 1.72, 1.255, 0.53), (0, 0, 1), 0.044)
    lash((0.0, 1.255, 0.53), (0, 0, 1), 0.044)

    def rope(a, b, sag=0.05, r=0.0075):
        a, b = Vector(a), Vector(b)
        pts = [a.lerp(b, q / 5.0) - Vector((0, 0, sag * math.sin(math.pi * q / 5.0))) for q in range(6)]
        S.tube(pts, r, 3, lambda i, j: tint(ROPE, 0.8 + 0.25 * ((i * 2 + j) % 3 == 0)), smooth=False, caps=False, twist=0.9)
    def peg(at, away):
        at = Vector((at[0], at[1], 0.0)); away = Vector((away[0], away[1], 0.0)).normalized()
        T.beam(at + away * 0.07 + Vector((0, 0, -0.04)), at - away * 0.05 + Vector((0, 0, 0.2)), 0.035, 0.03, tint(ASH, 0.85))
        return at - away * 0.03 + Vector((0, 0, 0.13))
    for sx, top in zip((-1, 1), tops):
        for end in ((sx * 2.75, -2.25), (sx * 2.95, -0.75)):
            away = Vector((end[0] - top.x, end[1] - top.y, 0))
            rope(top + Vector((0, 0, 0.03)), peg(end, away), 0.07)
        back = Vector((sx * 1.74, 1.25, 0.53))
        rope(back, peg((sx * 2.25, 1.75), (sx, 1.0, 0)), 0.015)
    # Ties from the canvas hem to the back rail, and a crook leaning on the front pole.
    crook = [(-1.47, -1.62, 0.0), (-1.62, -1.32, 1.3), (-1.64, -1.27, 1.52), (-1.63, -1.3, 1.6), (-1.6, -1.36, 1.63),
             (-1.57, -1.42, 1.6), (-1.56, -1.44, 1.53), (-1.58, -1.41, 1.49)]
    T.tube(crook, [0.016, 0.014, 0.013, 0.013, 0.012, 0.012, 0.011, 0.012], 5, [tint(HAZEL, 1.0 + 0.05 * q) for q in range(8)])


def table(T, S):
    """A trestle table under the awning: four boards on two sawhorses, with the day's kit."""
    for k in (T, S): k.place(AWNING[0], AWNING[1], 0.0, AWNING[2])
    rnd = T.rng
    cx, cy, top = 0.05, -0.45, 0.76
    for q in range(4):
        y = cy + (q - 1.5) * 0.158
        T.box((cx + rnd.uniform(-0.03, 0.03), y, top), (1.66 + rnd.uniform(-0.05, 0.05), 0.15, 0.034),
              (rnd.uniform(-0.01, 0.01), 0, rnd.uniform(-0.006, 0.006)), tint(ASH, rnd.uniform(0.78, 1.0)), 0.003)
    for sx in (-1, 1):
        x = cx + sx * 0.56
        T.box((x, cy, top - 0.055), (0.075, 0.7, 0.075), colour=OAK)
        for sy in (-1, 1):
            for lean in (-1, 1):
                T.beam((x + lean * 0.03, cy + sy * 0.28, top - 0.07), (x + lean * 0.24, cy + sy * 0.33, 0.0), 0.05, 0.035, tint(OAK, rnd.uniform(0.85, 1.05)))
            T.beam((x - 0.14, cy + sy * 0.31, 0.3), (x + 0.14, cy + sy * 0.31, 0.3), 0.045, 0.02, OAK_DARK)
    z = top + 0.017
    # Hand shears: two blades on a sprung steel bow.
    def at(x, y, yaw):
        return Matrix.Translation((cx + x, cy + y, z)) @ Matrix.Rotation(yaw, 4, "Z")
    m = at(-0.5, 0.02, math.radians(28))
    for sy in (-1, 1):
        b = Matrix.Rotation(sy * 0.1, 4, "Z")
        pts = [m @ b @ Vector(p) for p in ((0, sy * 0.004, 0.003), (0.17, sy * 0.012, 0.003), (0.01, sy * 0.04, 0.003),
                                           (0, sy * 0.004, 0.009), (0.17, sy * 0.012, 0.009), (0.01, sy * 0.04, 0.009))]
        f = [(0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)]
        S.add(pts, f if sy > 0 else [x[::-1] for x in f], [STEEL, tint(STEEL, 1.5), STEEL, STEEL, tint(STEEL, 1.5), tint(STEEL, 0.8)])
    bow = [(0.01, 0.03), (-0.07, 0.042), (-0.13, 0.034), (-0.16, 0.0), (-0.13, -0.034), (-0.07, -0.042), (0.01, -0.03)]
    S.tube([m @ Vector((x, y, 0.008)) for x, y in bow], 0.0065, 4, tint(IRON, 1.6), flat=0.6)
    # Whetstone, a tin mug of tea, an oil can, a ball of twine, a pot of raddle and a fleece.
    S.box((cx - 0.12, cy + 0.14, z + 0.013), (0.2, 0.05, 0.026), (0, 0, 0.5), (0.43, 0.42, 0.40, 0.8))
    S.lathe([(0.034, 0.0), (0.04, 0.085), (0.037, 0.087), (0.035, 0.062), (0.0, 0.062)], (cx + 0.05, cy - 0.16, z), 8,
            [ENAMEL, NAVY, NAVY, (0.30, 0.17, 0.08, 0.1), (0.30, 0.17, 0.08, 0.1)])
    S.tube([(cx + 0.088, cy - 0.16, z + 0.07), (cx + 0.115, cy - 0.16, z + 0.06), (cx + 0.115, cy - 0.16, z + 0.03), (cx + 0.09, cy - 0.16, z + 0.02)], 0.006, 3, ENAMEL)
    can = (0.42, 0.25, 0.12, 0.35)
    S.lathe([(0.045, 0.0), (0.047, 0.05), (0.014, 0.1), (0.007, 0.115), (0.0, 0.115)], (cx + 0.3, cy + 0.12, z), 8, [tint(can, 0.7), can, can, tint(can, 1.2), can])
    S.tube([(cx + 0.31, cy + 0.12, z + 0.1), (cx + 0.37, cy + 0.1, z + 0.14), (cx + 0.43, cy + 0.08, z + 0.15)], [0.006, 0.004, 0.003], 3, can)
    S.blob((cx + 0.28, cy - 0.12, z + 0.05), (0.055, 0.055, 0.05), lambda p, j: tint(ROPE, 0.8 + 0.3 * ((p + j) % 2)), sides=8, rings=5)
    S.lathe([(0.05, 0.0), (0.052, 0.075), (0.046, 0.075), (0.046, 0.055), (0.0, 0.055)], (cx + 0.55, cy - 0.05, z), 8,
            [tint(GALV, 0.7), GALV, GALV, LETTER, LETTER])
    T.beam((cx + 0.55, cy - 0.05, z + 0.05), (cx + 0.63, cy - 0.16, z + 0.19), 0.012, colour=tint(ASH, 0.8))
    S.blob((cx - 0.55, cy - 0.12, z + 0.075), (0.2, 0.15, 0.085), lambda p, j: tint(WOOL, 0.82 + 0.2 * ((p * 3 + j) % 3) / 2.0), rot=(0, 0, 0.3), sides=9, rings=5, lump=0.16, seed=2.0)


def stool(T, x, y, yaw):
    T.place(x, y, 0.0, yaw)
    T.lathe([(0.0, 0.40), (0.15, 0.40), (0.168, 0.412), (0.168, 0.436), (0.155, 0.447), (0.07, 0.441), (0.0, 0.438)], sides=12,
            colour=[OAK_DARK, OAK_DARK, tint(ASH, 0.8), ASH, tint(ASH, 1.08), tint(ASH, 0.9), tint(ASH, 0.8)])
    for q in range(3):
        a = 2 * math.pi * q / 3 + 0.4
        T.tube([(0.085 * math.cos(a), 0.085 * math.sin(a), 0.41), (0.15 * math.cos(a), 0.15 * math.sin(a), 0.2), (0.215 * math.cos(a), 0.215 * math.sin(a), 0.0)],
               [0.021, 0.024, 0.017], 6, [tint(ASH, 0.75), tint(ASH, 0.9), tint(ASH, 0.7)])


def bucket(S, x, y, yaw):
    """A white enamel pail with a navy rim, chipped to the iron round the foot, half full."""
    S.place(x, y, 0.0, yaw)
    rnd = S.rng
    chips = {rnd.randrange(14) for _ in range(4)}
    def col(p, j):
        base = [ENAMEL, ENAMEL, ENAMEL, ENAMEL, NAVY, NAVY, tint(ENAMEL, 0.85), tint(ENAMEL, 0.7), WATER, WATER][p]
        if p <= 1 and j in chips: return RUST
        if p == 3 and (j * 5) % 14 in chips: return mix(ENAMEL, IRON, 0.7)
        return base
    S.lathe([(0.104, 0.0), (0.115, 0.014), (0.132, 0.15), (0.15, 0.30), (0.159, 0.306), (0.152, 0.313), (0.144, 0.30), (0.13, 0.19), (0.128, 0.185), (0.0, 0.185)],
            sides=14, colour=col)
    tilt = math.radians(24)
    arc = [(0.156 * math.cos(t), 0.156 * math.sin(t) * math.cos(tilt), 0.285 + 0.156 * math.sin(t) * math.sin(tilt)) for t in [math.pi * q / 8 for q in range(9)]]
    S.tube(arc, [0.004, 0.004, 0.004, 0.011, 0.012, 0.011, 0.004, 0.004, 0.004], 4,
           [IRON, IRON, IRON, ASH, ASH, ASH, IRON, IRON, IRON])
    for sx in (-1, 1): S.box((sx * 0.155, 0, 0.285), (0.012, 0.03, 0.035), colour=tint(IRON, 1.5))


def lantern(S, hook):
    """A hurricane lantern hanging by its bail from hook: fount, burner, glass globe in its
    two side tubes, and the chimney cap."""
    S.place(hook[0], hook[1], hook[2] - 0.41, 0.6)
    red, dark = LAMP_RED, mix(LAMP_RED, RUST, 0.6)
    prof = [(0.066, 0.0), (0.078, 0.012), (0.078, 0.046), (0.06, 0.063), (0.036, 0.068), (0.036, 0.086), (0.044, 0.09),   # fount and burner
            (0.04, 0.094), (0.056, 0.125), (0.059, 0.158), (0.047, 0.192), (0.035, 0.205),                                # globe
            (0.041, 0.209), (0.041, 0.236), (0.03, 0.25), (0.03, 0.268), (0.038, 0.274), (0.022, 0.29), (0.0, 0.292)]    # crown and cap
    cols = [dark, dark, red, red, tint(STEEL, 0.8), tint(STEEL, 0.8), red,
            GLASS, GLASS, tint(GLASS, 1.05), tint(GLASS, 0.85), tint(GLASS, 0.6),
            red, red, dark, red, red, dark, dark]
    S.lathe(prof, sides=9, colour=cols)
    S.blob((0, 0, 0.115), (0.012, 0.006, 0.02), (0.98, 0.75, 0.3, 0.3), sides=4, rings=3)   # the wick's flame, unlit amber
    for sx in (-1, 1):
        S.tube([(sx * 0.068, 0, 0.04), (sx * 0.089, 0, 0.075), (sx * 0.091, 0, 0.2), (sx * 0.08, 0, 0.243), (sx * 0.038, 0, 0.262)], 0.0085, 4, red)
    S.tube([(-0.091, 0, 0.2)] + [(0.091 * math.cos(t), 0, 0.2 + 0.21 * math.sin(t)) for t in [math.pi * (1 - q / 8) for q in range(1, 8)]] + [(0.091, 0, 0.2)],
           0.0032, 3, IRON, caps=False)
    S.tube([(0.059 * math.cos(t), 0.059 * math.sin(t), 0.15) for t in [2 * math.pi * q / 9 for q in range(10)]], 0.0028, 3, IRON, caps=False)


def lantern_post(T, S, x, y, yaw):
    for k in (T, S): k.place(x, y, 0.0, yaw, (0.03, -0.04))
    T.box((0, 0, 0.97), (0.09, 0.09, 1.98), colour=OAK, jitter=0.004)
    T.box((0, 0, 1.975), (0.13, 0.13, 0.03), colour=OAK_DARK)
    # Wrought-iron bracket: an arm curling out to a hook, and a scroll brace under it.
    S.tube([(0.04, 0, 1.72), (0.16, 0, 1.8), (0.29, 0, 1.87), (0.37, 0, 1.84), (0.395, 0, 1.76), (0.385, 0, 1.71), (0.36, 0, 1.7), (0.35, 0, 1.73)],
           0.008, 4, IRON)
    S.tube([(0.045, 0, 1.48), (0.1, 0, 1.5), (0.17, 0, 1.62), (0.2, 0, 1.78), (0.17, 0, 1.83)], 0.006, 4, IRON)
    S.box((0.047, 0, 1.6), (0.008, 0.03, 0.34), colour=IRON)
    hook = S.M @ Vector((0.378, 0, 1.712))
    S.place()
    lantern(S, hook)
    # A coil of rope over a nail on the other side.
    S.place(x, y, 0.0, yaw, (0.03, -0.04))
    coil = [(-0.055 - 0.012 * (q % 3), 0.11 * math.sin(a), 1.32 + 0.17 * math.cos(a)) for q, a in enumerate([2 * math.pi * q / 12 * 1.0 for q in range(31)])]
    S.tube(coil, 0.011, 4, lambda i, j: tint(ROPE, 0.75 + 0.3 * ((i + j) % 2)), caps=False)


def signpost(T, S, x, y, yaw):
    """A leaning post with a pointed, limewashed board: WOOL, brushed on in raddle."""
    for k in (T, S): k.place(x, y, 0.0, yaw, (0.035, 0.05))
    rnd = S.rng
    T.box((0, 0, 0.8), (0.085, 0.075, 1.66), colour=OAK, jitter=0.004)
    for half, (z0, z1) in enumerate(((1.17, 1.33), (1.33, 1.49))):
        zm = 1.33
        for side in (1, -1):
            yb = side * 0.052
            # Outline of the plank, pointed toward +X, then its face and edges.
            tip = 0.56
            if half == 0: pts = [(-0.52, z0), (0.36, z0), (tip, zm), (-0.52, zm - 0.004)]
            else: pts = [(-0.5, zm + 0.004), (tip, zm), (0.36, z1), (-0.5, z1)]
            mid = Vector((sum(p[0] for p in pts) / 4 - 0.05, yb, sum(p[1] for p in pts) / 4))
            verts = [Vector((px, yb, pz)) for px, pz in pts] + [mid]
            cols = [tint(PAINT, rnd.uniform(0.62, 0.9)) for _ in pts] + [tint(PAINT, 1.04)]
            f = [(q, (q + 1) % 4, 4) for q in range(4)]
            S.add(verts, f if side < 0 else [t[::-1] for t in f], cols, False)
        ring = [(-0.52, z0), (0.36, z0), (0.56, zm), (-0.52, zm - 0.004)] if half == 0 else [(-0.5, zm + 0.004), (0.56, zm), (0.36, z1), (-0.5, z1)]
        for q in range(4):
            a, b = ring[q], ring[(q + 1) % 4]
            S.add([Vector((a[0], -0.052, a[1])), Vector((b[0], -0.052, b[1])), Vector((b[0], 0.052, b[1])), Vector((a[0], 0.052, a[1]))],
                  [(3, 2, 1, 0)], tint(OAK, 1.1), False)
    # Letters: strokes of paint, a touch uneven, on both faces.
    glyphs = {"W": [((0, 1), (0.25, 0)), ((0.25, 0), (0.5, 0.62)), ((0.5, 0.62), (0.75, 0)), ((0.75, 0), (1, 1))],
              "O": [((0.28, 0), (0.72, 0)), ((0.72, 0), (1, 0.3)), ((1, 0.3), (1, 0.7)), ((1, 0.7), (0.72, 1)), ((0.72, 1), (0.28, 1)),
                    ((0.28, 1), (0, 0.7)), ((0, 0.7), (0, 0.3)), ((0, 0.3), (0.28, 0))],
              "L": [((0, 1), (0, 0)), ((0, 0), (0.8, 0))]}
    for side in (1, -1):
        pen = -0.44
        for ch in "WOOL":
            w, hgt = (0.17 if ch == "W" else 0.13), 0.19
            for (a, b) in glyphs[ch]:
                p0 = Vector((pen + a[0] * w, 0, 1.235 + a[1] * hgt)); p1 = Vector((pen + b[0] * w, 0, 1.235 + b[1] * hgt))
                p0.x += rnd.uniform(-0.004, 0.004); p1.z += rnd.uniform(-0.004, 0.004)
                d = (p1 - p0).normalized(); nrm = Vector((-d.z, 0, d.x)) * 0.011
                p0 -= d * 0.01; p1 += d * 0.01
                q = [p0 - nrm, p1 - nrm, p1 + nrm, p0 + nrm]
                if side > 0: q = [Vector((-0.17 - v.x, 0, v.z)) for v in q]   # seen from +Y, +X runs to the left
                yb = side * 0.057
                q = [Vector((v.x, yb, v.z)) for v in q]
                order = (0, 1, 2, 3)
                n = (q[2] - q[0]).cross(q[3] - q[1])
                if n.y * side < 0: order = (3, 2, 1, 0)
                S.add(q, [order], tint(LETTER, rnd.uniform(0.85, 1.15)), False)
            pen += w + 0.05
    for px in (-0.02, 0.02):
        for pz in (1.2, 1.46):
            S.box((px * 0.0, 0.056, pz), (0.016, 0.01, 0.016), colour=IRON)


def bale(S, x, y, z=0.0, yaw=0.0, tilt=(0, 0), hay=False, seed=0):
    """A small square bale, 0.9 x 0.45 x 0.36 m: ragged faces, two strings, stalks poking out."""
    S.place(x, y, z, yaw, tilt)
    rnd = S.rng
    L, W, H = 0.9, 0.45, 0.36
    nx, ny, nz = 9, 3, 3
    base = HAY if hay else STRAW
    def node(i, j, k):
        p = Vector((-L / 2 + L * i / nx, -W / 2 + W * j / ny, H * k / nz))
        edges = (i in (0, nx)) + (j in (0, ny)) + (k in (0, nz))
        h = noise.noise(Vector((i * 1.7 + seed, j * 2.3, k * 3.1 + seed * 0.37)))
        g = noise.noise(Vector((i * 0.9 + seed * 2.0, j * 1.1 + 7.0, k * 1.3)))
        centre = Vector((0, 0, H / 2))
        if edges >= 2: p += (centre - p).normalized() * 0.02 * (edges - 1)
        p += (p - centre).normalized() * 0.024 * h
        if i in (0, nx): p.x += 0.02 * g     # the cut ends are the ragged ones
        c = tint(base, (0.8 + 0.3 * g + 0.14 * h) * (1.06 if i % 2 else 0.86) * (1.0 if 0 < k < nz or j in (0, ny) else 0.93))
        if k == 0: c = tint(c, 0.75)
        return p, c
    def face(fn, n1, n2, flip):
        verts, cols = [], []
        for b in range(n2 + 1):
            for a in range(n1 + 1):
                p, c = fn(a, b); verts.append(p); cols.append(c)
        w = n1 + 1
        fs = [(b * w + a, b * w + a + 1, (b + 1) * w + a + 1, (b + 1) * w + a) for b in range(n2) for a in range(n1)]
        S.add(verts, [f[::-1] for f in fs] if flip else fs, cols, False)
    face(lambda a, b: node(a, b, nz), nx, ny, False)      # top
    face(lambda a, b: node(a, 0, b), nx, nz, False)       # -y side
    face(lambda a, b: node(a, ny, b), nx, nz, True)       # +y side
    face(lambda a, b: node(0, a, b), ny, nz, True)        # -x end
    face(lambda a, b: node(nx, a, b), ny, nz, False)      # +x end
    for sx in (-0.22, 0.22):  # baler twine
        S.tube([(sx, -W / 2 - 0.004, 0.01), (sx, -W / 2 - 0.006, H * 0.5), (sx, -W / 2 + 0.01, H + 0.004), (sx, W / 2 - 0.01, H + 0.004), (sx, W / 2 + 0.006, H * 0.5), (sx, W / 2 + 0.004, 0.01)],
               0.006, 3, (0.30, 0.42, 0.62, 0.8) if not hay else tint(ROPE, 0.6), caps=False)
    # Stalks sticking out of the cut ends and the edges.
    verts, nrm, cols, tris = [], [], [], []
    for q in range(40):
        end = rnd.choice((-1, 1))
        p = Vector((end * L / 2 * rnd.uniform(0.9, 1.0), rnd.uniform(-W / 2, W / 2), rnd.uniform(0.03, H)))
        d = Vector((end * rnd.uniform(0.5, 1.0), rnd.uniform(-0.6, 0.6), rnd.uniform(-0.5, 0.5))).normalized()
        side = d.cross(Vector((0, 0, 1))).normalized() * 0.006
        ln = rnd.uniform(0.06, 0.18)
        b = len(verts)
        verts += [p - side, p + side, p + d * ln]
        n = Vector((end, 0, 0.6)).normalized()
        nrm += [n, n, n]; cols += [tint(base, rnd.uniform(0.9, 1.15))] * 3
        tris += [(b, b + 1, b + 2), (b, b + 2, b + 1)]
    # Loose stalks lying on the faces, light and dark, so no face is a flat block of colour.
    for q in range(260):
        n = Vector(rnd.choice(((0, 0, 1), (0, 0, 1), (0, -1, 0), (0, 1, 0), (-1, 0, 0), (1, 0, 0))))
        p = Vector((rnd.uniform(-L / 2, L / 2), rnd.uniform(-W / 2, W / 2), rnd.uniform(0.02, H)))
        p = Vector((n.x * (L / 2 + 0.022) if n.x else p.x, n.y * (W / 2 + 0.018) if n.y else p.y, H + 0.018 if n.z else p.z))
        d = Vector((rnd.uniform(-0.5, 0.5), rnd.gauss(0, 1), rnd.gauss(0, 1))) if n.x else Vector((rnd.gauss(0, 0.6), rnd.gauss(0, 1), rnd.gauss(0, 1)))
        d = (d - n * d.dot(n)).normalized()
        side = d.cross(n).normalized() * rnd.uniform(0.003, 0.006); ln = rnd.uniform(0.07, 0.2)
        b = len(verts); up = n * rnd.uniform(0.0, 0.03)
        verts += [p - side, p + side, p + d * ln + side + up, p + d * ln - side + up]
        nrm += [(n + d * 0.2).normalized()] * 4; cols += [tint(base, rnd.uniform(0.5, 1.2))] * 4
        tris += [(b, b + 1, b + 2), (b, b + 2, b + 3), (b, b + 2, b + 1), (b, b + 3, b + 2)]
    S.raw(verts, tris, nrm, cols)


def sack(S, x, y, yaw=0.0, h=0.82, r=0.26, tilt=(0, 0), z=0.0, open_top=False, seed=0.0):
    """A hessian woolsack, stuffed tight and tied at the neck (or open and brimming)."""
    S.place(x, y, z, yaw, tilt)
    def lumpy(v, k, j):
        s = 1.0 + 0.07 * math.sin(seed + j * 1.9 + k * 1.3) + 0.05 * math.sin(seed * 2.0 + j * 0.7 - k * 2.1)
        return Vector((v.x * s, v.y * s * 0.84, v.z))
    def col(p, j):
        c = tint(HESSIAN, 0.84 + 0.2 * (0.5 + 0.5 * math.sin(seed * 3.0 + j * 2.4 + p * 1.9)) + 0.06 * ((p + j) % 2))
        if j in (2, 3) and 1 <= p <= 4: c = mix(c, (0.20, 0.27, 0.40, 0.95), 0.75 if j == 2 else 0.3)   # the merchant's stripe
        if p == 0: c = tint(c, 0.7)
        return c
    if open_top:
        prof = [(r * 0.78, 0.0), (r, 0.06), (r * 1.06, h * 0.35), (r * 1.0, h * 0.7), (r * 0.95, h * 0.86), (r * 1.02, h * 0.9), (r * 0.9, h * 0.88), (r * 0.8, h * 0.8)]
        S.lathe(prof, sides=10, colour=col, deform=lumpy)
        S.blob((0.0, 0.0, h * 0.86), (r * 0.86, r * 0.74, r * 0.5), lambda p, j: tint(WOOL, 0.8 + 0.22 * ((p * 2 + j) % 3) / 2.0), sides=9, rings=5, lump=0.14, seed=seed)
    else:
        prof = [(r * 0.78, 0.0), (r, 0.06), (r * 1.06, h * 0.32), (r * 1.0, h * 0.62), (r * 0.82, h * 0.82), (r * 0.36, h * 0.905), (r * 0.3, h * 0.93),
                (r * 0.56, h * 1.0), (r * 0.3, h * 0.945), (0.0, h * 0.945)]
        S.lathe(prof, sides=10, colour=col, deform=lumpy)
        S.tube([(r * 0.34 * math.cos(t), r * 0.29 * math.sin(t), h * 0.918) for t in [2 * math.pi * q / 8 for q in range(9)]], 0.012, 4, tint(ROPE, 0.7), caps=False)


def trough(T, S, x, y, yaw):
    """A half-round galvanised water trough on two oak bearers."""
    for k in (T, S): k.place(x, y, 0.0, yaw)
    L, R, cz = 1.7, 0.27, 0.45
    def skin(i, j):
        a = math.pi + math.pi * j / 8.0
        return (-L / 2 + L * i / 4.0, R * math.cos(a), cz + R * math.sin(a))
    def skin_col(i, j):
        low = math.sin(math.pi * j / 8.0)
        c = tint(GALV, 0.92 + 0.14 * noise.noise(Vector((i * 1.3, j * 0.9, 2.0))))
        return mix(c, (0.36, 0.38, 0.36, 0.6), 0.45 * low)
    S.sheet(skin, 4, 8, skin_col)
    for sx in (-1, 1):
        verts = [Vector((sx * L / 2, R * math.cos(math.pi + math.pi * j / 8.0), cz + R * math.sin(math.pi + math.pi * j / 8.0))) for j in range(9)] + [Vector((sx * L / 2, 0, cz))]
        f = [(j, j + 1, 9) for j in range(8)]
        cols = [tint(GALV, 0.95)] * 9 + [GALV]
        S.add(verts, f, cols, False); S.add(verts, [t[::-1] for t in f], cols, False)
    rim = [(-L / 2, -R, cz), (L / 2, -R, cz), (L / 2, R, cz), (-L / 2, R, cz), (-L / 2, -R, cz)]
    S.tube(rim, 0.014, 4, [GALV, mix(GALV, RUST, 0.5), GALV, mix(GALV, RUST, 0.3), GALV], smooth=False, caps=False)
    wy = math.sqrt(R * R - 0.07 * 0.07) - 0.004
    S.add([Vector((-L / 2 + 0.003, -wy, cz - 0.07)), Vector((L / 2 - 0.003, -wy, cz - 0.07)), Vector((L / 2 - 0.003, wy, cz - 0.07)), Vector((-L / 2 + 0.003, wy, cz - 0.07))],
          [(0, 1, 2, 3)], [WATER, tint(WATER, 1.5), WATER, tint(WATER, 1.3)], False)
    for sx in (-0.55, 0.55):
        T.box((sx, 0, 0.095), (0.12, 0.66, 0.19), colour=OAK_DARK, jitter=0.006)
        for sy in (-1, 1): T.box((sx, sy * 0.25, 0.25), (0.11, 0.1, 0.14), (sy * 0.5, 0, 0), OAK, 0.004)


def hurdle(T, x, y, yaw, tilt=(0, 0), seed=0):
    """A wattle hurdle, 1.8 m by 1.05 m: split hazel rods woven round eight upright zales."""
    T.place(x, y, 0.0, yaw, tilt)
    rnd = T.rng
    L, H, zales, rows = 1.8, 1.05, 8, 13
    xs = [-L / 2 + L * i / (zales - 1) for i in range(zales)]
    for i, zx in enumerate(xs):
        end = i in (0, zales - 1)
        r = 0.023 if end else 0.016
        top = H + (0.13 if end else rnd.uniform(0.02, 0.07))
        T.tube([(zx, 0, -0.12 if end else 0.02), (zx + rnd.uniform(-0.008, 0.008), 0, top * 0.5), (zx, 0, top)], [r * 0.5, r, r * 0.85], 5,
               tint(HAZEL, rnd.uniform(0.8, 1.05)))
    for row in range(rows):
        z = 0.14 + row * (H - 0.17) / (rows - 1)
        split = rnd.random() < 0.45
        c = tint(HAZEL_SPLIT if split else HAZEL, rnd.uniform(0.85, 1.1))
        pts = []
        for i, zx in enumerate(xs):
            side = 1 if (i + row) % 2 == 0 else -1
            off = 0.027 if i not in (0, zales - 1) else 0.034
            pts.append((zx, side * off, z + rnd.uniform(-0.006, 0.006)))
        pts[0] = (pts[0][0] - rnd.uniform(0.03, 0.09), pts[0][1] * 0.6, pts[0][2])
        pts[-1] = (pts[-1][0] + rnd.uniform(0.03, 0.09), pts[-1][1] * 0.6, pts[-1][2])
        T.tube(pts, 0.012, 4, lambda i, j: tint(c, (1.0, 0.72, 0.55, 0.9)[j] if not split else (1.0, 0.8, 0.6, 1.0)[j]), smooth=False, flat=2.6)


def gate_hurdle(T, x, y, yaw, tilt=(0, 0)):
    """A cleft-wood gate hurdle: two pointed heads, six rails closer together low down,
    an upright and two braces."""
    T.place(x, y, 0.0, yaw, tilt)
    rnd = T.rng
    L, H = 1.8, 1.1
    for sx in (-1, 1):
        T.box((sx * L / 2, 0, H / 2 - 0.02), (0.07, 0.045, H + 0.2), colour=tint(OAK, rnd.uniform(0.9, 1.1)), jitter=0.004)
    zs = [0.16, 0.3, 0.45, 0.62, 0.81, 1.02]
    for z in zs:
        T.beam((-L / 2 - 0.04, 0.004, z + rnd.uniform(-0.01, 0.01)), (L / 2 + 0.04, 0.004, z + rnd.uniform(-0.01, 0.01)), 0.022, 0.065, tint(HAZEL_SPLIT, rnd.uniform(0.7, 0.95)))
    T.beam((0, 0.03, 0.12), (0, 0.03, 1.06), 0.022, 0.06, OAK)
    for sx in (-1, 1):
        T.beam((sx * 0.06, 0.03, 1.04), (sx * (L / 2 - 0.12), 0.03, 0.16), 0.022, 0.055, tint(OAK, 0.9))


def straw(K):
    """Straw and trodden grass over the mud: thick round the basket, down the walk to the
    hoof, across the awning's floor and where the seat bale has burst."""
    K.place()
    rnd = K.rng
    verts, nrm, cols, tris = [], [], [], []
    def stalk(x, y, zlift=0.0):
        yaw = rnd.uniform(0, math.pi)
        ln, w = rnd.uniform(0.2, 0.5), rnd.uniform(0.011, 0.019)
        d = Vector((math.cos(yaw), math.sin(yaw), 0)); s = Vector((-d.y, d.x, 0)) * w * 0.5
        z0, z1 = zlift + rnd.uniform(0.012, 0.05), zlift + rnd.uniform(0.012, 0.07)
        a = Vector((x, y, z0)) - d * ln * 0.5; b = Vector((x, y, z1)) + d * ln * 0.5
        base = len(verts)
        verts.extend([a - s, a + s, b + s, b - s])
        n = Vector((rnd.uniform(-0.25, 0.25), rnd.uniform(-0.25, 0.25), 1)).normalized()
        nrm.extend([n] * 4)
        c = tint(mix(STRAW, HAY, rnd.random() * 0.5), rnd.uniform(0.95, 1.3))
        cols.extend([c, c, tint(c, 0.9), tint(c, 0.9)])
        tris.extend([(base, base + 2, base + 1), (base, base + 3, base + 2)])
    def tuft(x, y):
        yaw0 = rnd.uniform(0, 2 * math.pi)
        for q in range(3):
            yaw = yaw0 + rnd.uniform(-0.5, 0.5)
            ln, w = rnd.uniform(0.14, 0.3), rnd.uniform(0.018, 0.03)
            d = Vector((math.cos(yaw), math.sin(yaw), 0)); s = Vector((-d.y, d.x, 0)) * w * 0.5
            p = Vector((x + rnd.uniform(-0.05, 0.05), y + rnd.uniform(-0.05, 0.05), 0.015))
            base = len(verts)
            verts.extend([p - s, p + s, p + d * ln + Vector((0, 0, rnd.uniform(0.02, 0.07)))])
            nrm.extend([Vector((0, 0, 1))] * 3)
            c = mix((0.46, 0.52, 0.20, 0.9), (0.66, 0.62, 0.30, 0.9), rnd.random())
            cols.extend([tint(c, 0.8), tint(c, 0.8), tint(c, 1.15)])
            tris.append((base, base + 2, base + 1))
    hoof_walk = (Vector((118.0, 52.0, 0)), Vector((116.5, 48.6, 0)))
    n = 0
    while n < 900:   # round the basket, thickest a pace or two out
        a, r = rnd.uniform(0, 2 * math.pi), 0.6 + 2.9 * rnd.random() ** 1.25
        if r < 0.62: continue
        stalk(118.0 + r * math.cos(a), 52.0 + r * math.sin(a)); n += 1
    for _ in range(220):  # the walk to the hoof
        t = rnd.random(); p = hoof_walk[0].lerp(hoof_walk[1], t)
        stalk(p.x + rnd.gauss(0, 0.45), p.y + rnd.gauss(0, 0.45))
    for _ in range(420):  # the awning's floor, spilling out of its front
        x, y = awning_fs(rnd.uniform(-1.9, 1.9), rnd.uniform(-2.2, 1.2) if rnd.random() < 0.3 else rnd.uniform(-1.3, 1.2))
        stalk(x, y)
    for _ in range(90):   # the burst end of the seat bale
        stalk(116.2 + rnd.gauss(0.0, 0.55), 54.6 + rnd.gauss(0, 0.45))
    for _ in range(60):   # under the trough and the lantern post
        stalk(122.4 + rnd.gauss(0, 0.7), 51.6 + rnd.gauss(0, 0.5))
    for _ in range(330):  # the trodden edge, where the grass lies flat
        a, r = rnd.uniform(0, 2 * math.pi), rnd.uniform(1.6, 4.2)
        tuft(118.0 + r * math.cos(a), 52.0 + r * math.sin(a))
    K.raw(verts, tris, nrm, cols)


def build(out):
    T, S, K = Kit(seed=5), Kit(seed=6), Kit(seed=7)
    awning(T, S)
    table(T, S)
    ax, ay = awning_fs(-0.35, -1.3); stool(T, ax, ay, 0.5)
    yaw = AWNING[2]
    # Hay under the low back of the awning, a seat bale by the basket, sacks at the open end.
    for (x, y, z, dy, hay, sd) in ((-1.15, 0.26, 0.0, 0.03, True, 1), (-1.17, 0.74, 0.0, -0.04, True, 2), (-1.1, 0.5, 0.37, 0.12, False, 3)):
        wx, wy = awning_fs(x, y); bale(T, wx, wy, z, yaw + dy, hay=hay, seed=sd)
    bale(T, 116.2, 54.6, 0.0, math.radians(35), seed=4)
    wx, wy = awning_fs(-2.55, -1.75); bale(T, wx, wy, 0.0, yaw + 0.5, seed=5)
    for (x, y, dy, h, r, tilt, z, op, sd) in ((1.32, 0.05, 0.3, 0.84, 0.26, (0.04, -0.05), 0.0, False, 1.0), (1.2, 0.62, 1.2, 0.72, 0.25, (-0.06, 0.03), 0.0, False, 2.3),
                                               (1.38, -0.62, 2.0, 0.7, 0.27, (0.0, 0.03), 0.0, True, 3.1), (0.5, 0.82, 0.2, 0.8, 0.24, (0.0, math.radians(82)), 0.2, False, 4.4)):
        wx, wy = awning_fs(x, y); sack(T, wx, wy, yaw + dy, h, r, tilt, z, op, sd)
    sack(T, 118.55, 55.0, 0.7, 0.8, 0.25, (0.05, 0.04), 0.0, False, 5.2)
    lantern_post(T, S, 119.2, 54.4, math.radians(-70))
    signpost(T, S, 121.0, 49.9, math.radians(162.5))
    trough(T, S, 122.4, 51.6, math.radians(-50))
    bucket(S, 121.45, 50.95, 0.8)
    # A windbreak of three wattle hurdles behind the awning, a gate hurdle closing its
    # windward end and another leaning on the bale by the ropes.
    for (x, y, dy, sd) in ((-2.15, 2.0, 0.14, 1), (-0.25, 2.2, -0.04, 2), (1.65, 2.02, -0.16, 3)):
        wx, wy = awning_fs(x, y); hurdle(T, wx, wy, yaw + dy, (math.radians(4 * (sd - 2)), 0), sd)
    wx, wy = awning_fs(2.85, 1.05); gate_hurdle(T, wx, wy, yaw + math.radians(82), (math.radians(-5), 0))
    wx, wy = awning_fs(-2.62, -1.42); gate_hurdle(T, wx, wy, yaw + 0.5, (math.radians(-24), 0))
    straw(K)
    total = T.write(os.path.join(out, "CampTimber.bytes")) + S.write(os.path.join(out, "CampSoft.bytes")) + K.write(os.path.join(out, "CampStraw.bytes"))
    print(f"[camp] dressing total {total} tris")


if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build(out)

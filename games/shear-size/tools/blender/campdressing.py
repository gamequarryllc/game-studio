"""The shepherd's shearing camp round the wool basket (critique v3: the camp was a basket on
bare mud). Everything is modelled in place in world metres; CampDressing.cs loads it.

Run headless:  python3 campdressing.py <out-dir>
Writes CampTimber.bytes (awning poles and pegs, trestle table, stool, lantern post, signpost,
trough bearers, hazel and gate hurdles, a crook, hay and straw bales), CampSoft.bytes (canvas
lean-to and guy ropes, enamel bucket, hurricane lantern, galvanised trough, the sign's boards,
the tools on the table), CampSacks.bytes (the hessian woolsacks, drawn with the Prop shader's
weave) and CampStraw.bytes (straw and trodden grass lying over the mud).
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
from campkit import Kit, tint, mix, grain, ground, clamp, SILVER

ASH = (0.50, 0.455, 0.37, 0.82)       # peeled poles, table and stool, a few summers grey
OAK = (0.375, 0.34, 0.29, 0.88)       # weathered sawn timber: grey-brown, not orange under the evening sun
OAK_DARK = (0.25, 0.23, 0.20, 0.92)
HAZEL = (0.34, 0.30, 0.245, 0.9)     # bark side of a split rod
HAZEL_SPLIT = (0.55, 0.50, 0.41, 0.88) # its cleft face, weathered
CANVAS = (0.80, 0.75, 0.61, 0.92)
CANVAS_DIRT = (0.52, 0.47, 0.35, 0.95)
ROPE = (0.64, 0.55, 0.37, 0.95)
STRAW = (0.68, 0.585, 0.37, 0.95)      # baled straw
LITTER = (0.78, 0.68, 0.43, 0.96)      # straw lying out: golden-grey, darker than the grass tips
LITTER_DARK = (0.54, 0.46, 0.29, 0.97)
LITTER_PALE = (0.88, 0.79, 0.54, 0.95)
HAY = (0.58, 0.55, 0.34, 0.97)
HESSIAN = (0.455, 0.405, 0.31, 0.98)
HESSIAN_DIRT = (0.29, 0.245, 0.175, 0.98)
TWINE = (0.66, 0.58, 0.41, 0.95)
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
PAINT = (0.80, 0.78, 0.70, 0.75)       # limewash, weathered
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
    """A trestle table under the awning: four weathered boards on two sawhorses, with the day's kit."""
    for k in (T, S): k.place(AWNING[0], AWNING[1], 0.0, AWNING[2])
    rnd = T.rng
    cx, cy, top = 0.05, -0.45, 0.76
    for q in range(4):
        y = cy + (q - 1.5) * 0.158
        x0 = cx + rnd.uniform(-0.03, 0.03); half = 0.83 + rnd.uniform(-0.025, 0.025)
        skew = rnd.uniform(-0.005, 0.005)
        T.plank((x0 - half, y - skew, top + rnd.uniform(-0.003, 0.003)), (x0 + half, y + skew, top + rnd.uniform(-0.003, 0.003)), 0.15, 0.034,
                tint(ASH, rnd.uniform(0.8, 1.02)), ns=3, nl=4, bevel=0.005, moss=0.0, wear=rnd.uniform(0.7, 1.2), end=0.55)
    for sx in (-1, 1):
        x = cx + sx * 0.56
        T.batten((x, cy - 0.35, top - 0.055), (x, cy + 0.35, top - 0.055), 0.075, 0.075, OAK)
        for sy in (-1, 1):
            for lean in (-1, 1):
                T.batten((x + lean * 0.03, cy + sy * 0.28, top - 0.07), (x + lean * 0.24, cy + sy * 0.33, 0.0), 0.05, 0.035, tint(OAK, rnd.uniform(0.9, 1.1)))
            T.batten((x - 0.14, cy + sy * 0.31, 0.3), (x + 0.14, cy + sy * 0.31, 0.3), 0.045, 0.02, OAK_DARK)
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
    T.plank((0, 0, -0.02), (0, 0, 1.96), 0.09, 0.09, OAK, ns=5, nl=6, bevel=0.009, seed=23.0, wear=1.1)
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
    """A leaning post with a pointed board nailed to each side of it: two planks, limewash
    flaking off the grain, and WOOL with an arrow brushed on in raddle."""
    for k in (T, S): k.place(x, y, 0.0, yaw, (0.035, 0.05))
    rnd = S.rng
    T.plank((0, 0, -0.03), (0, 0, 1.63), 0.075, 0.085, OAK, ns=4, nl=6, bevel=0.008, seed=11.0)
    zm, half, tip, shoulder = 1.33, 0.16, 0.56, 0.36
    y_in, y_out = 0.04, 0.062
    def right(z): return shoulder + (tip - shoulder) * (1.0 - abs(z - zm) / half)
    planks = ((-0.52, [1.17, 1.18, 1.20, 1.222, 1.244, 1.266, 1.288, 1.31, zm - 0.004]), (-0.50, [zm + 0.004, 1.35, 1.372, 1.394, 1.416, 1.438, 1.46, 1.48, 1.49]))
    nu = 30
    for side in (1, -1):
        for pi, (x0, zs) in enumerate(planks):
            sd = 3.0 + pi * 7.0 + side * 2.0
            def node(i, j):
                z = zs[j]; t = i / nu
                return Vector((x0 + (right(z) - x0) * t, side * (y_out - (0.004 if j in (0, len(zs) - 1) else 0.0)), z))
            def colour(i, j):
                p = node(i, j)
                wood = grain(OAK, p.x, p.z, sd, 1.2)
                flake = 0.55 * noise.noise(Vector((p.x * 7.0, p.z * 14.0, sd))) + 0.7 * noise.noise(Vector((p.x * 24.0, p.z * 45.0, sd + 4.0)))
                edge = max(0.0, 1.0 - min(i, nu - i) / 2.5) + (0.8 if j in (0, len(zs) - 1) else 0.0)
                wash = tint(PAINT, 0.84 + 0.2 * noise.noise(Vector((p.x * 3.0, p.z * 30.0, sd + 9.0))))
                return mix(tint(wood, 1.25), wash, clamp(0.90 + 1.1 * flake - 0.55 * edge))
            fn = node if side < 0 else (lambda i, j, node=node: node(nu - i, j))
            cf = colour if side < 0 else (lambda i, j, colour=colour: colour(nu - i, j))
            S.sheet(fn, nu, len(zs) - 1, cf, double=False, smooth=False)
            # The plank's sawn edges, and the face against the post.
            z0, z1 = zs[0], zs[-1]
            ring = [(x0, z0), (right(z0), z0), (right(z1), z1), (x0, z1)]
            for q in range(4):
                a, b = ring[q], ring[(q + 1) % 4]
                quad = [Vector((a[0], side * y_in, a[1])), Vector((b[0], side * y_in, b[1])), Vector((b[0], side * y_out, b[1])), Vector((a[0], side * y_out, a[1]))]
                dark = tint(OAK, 0.55 if q in (1, 3) else 0.85)
                S.add(quad, [(3, 2, 1, 0) if side > 0 else (0, 1, 2, 3)], [dark, tint(dark, 1.2), tint(dark, 1.2), dark], False)
            back = [Vector((px, side * y_in, pz)) for px, pz in ring]
            S.add(back, [(0, 1, 2, 3) if side > 0 else (3, 2, 1, 0)], tint(OAK_DARK, 0.7), False)
    # Letters: raddle laid on with a flat brush held at a slant, so the strokes swell and thin
    # as they turn, load at the start and run dry at the end.
    def brush(side, pts, wide=0.020, slant=0.6):
        """pts: (u, z) along one stroke on the face as its reader sees it, u running left to right."""
        path = []
        for a, b in zip(pts, pts[1:]):
            n = max(1, round(math.hypot(b[0] - a[0], b[1] - a[1]) / 0.016))
            path += [(a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n) for q in range(n)]
        path.append(pts[-1])
        m = len(path) - 1; sd = rnd.uniform(0, 50); V, C, F = [], [], []
        for q, (u, z) in enumerate(path):
            (u0, z0), (u1, z1) = path[max(0, q - 1)], path[min(m, q + 1)]
            l = math.hypot(u1 - u0, z1 - z0) or 1.0; du, dz = (u1 - u0) / l, (z1 - z0) / l
            f = q / m
            half = wide * (0.62 + 0.38 * abs(math.sin(math.atan2(dz, du) - slant))) * (0.80 if q in (0, m) else 1.0) * (1.06 - 0.16 * f)
            for e in (-1, 0, 1):
                w = half * e * (1.0 + 0.16 * noise.noise(Vector((q * 0.55, e * 3.0, sd))))
                x = u - dz * w; V.append(Vector((x if side < 0 else -x, side * (y_out + 0.003), z + du * w)))
                dry = clamp(1.5 * noise.noise(Vector((x * 9.0, z * 60.0, sd))) + 0.55 * f - 0.12)      # the grain shows through a dry brush
                C.append(mix(tint(LETTER, 0.86 + 0.22 * (e != 0) + 0.25 * noise.noise(Vector((x * 20.0, z * 20.0, 1.0)))), PAINT, 0.5 * dry))
        for q in range(m):
            for e in (0, 1): F.append((q * 3 + e, q * 3 + e + 1, q * 3 + e + 4, q * 3 + e + 3))
        a, b, c = V[F[0][0]], V[F[0][1]], V[F[0][2]]
        if (b - a).cross(c - a).y * side < 0: F = [t[::-1] for t in F]
        S.add(V, F, C, False)
    ring = [(0.5 - 0.5 * math.sin(2 * math.pi * q / 18), 0.5 + 0.52 * math.cos(2 * math.pi * q / 18)) for q in range(20)]     # closed a little past where it began
    glyphs = {"W": [[(0, 1), (0.27, 0)], [(0.27, 0), (0.5, 0.80)], [(0.5, 0.80), (0.73, 0)], [(0.73, 0), (1, 1.03)]],
              "O": [ring], "L": [[(0, 1), (0.02, 0), (0.85, 0.03)]]}
    for side in (-1, 1):
        pen = -0.465 if side < 0 else -0.205
        for ci, ch in enumerate("WOOL"):
            w, hgt = {"W": 0.19, "O": 0.135, "L": 0.10}[ch], 0.185 + 0.012 * math.sin(ci * 2.3)
            z0 = 1.238 + 0.006 * math.sin(ci * 1.7 + 1.0)
            for line in glyphs[ch]:
                brush(side, [(pen + u * w, z0 + z * hgt) for u, z in line])
            pen += w + 0.036
        s = 1 if side < 0 else -1      # the arrow runs on toward the board's point
        brush(side, [(s * 0.245, zm), (s * 0.36, zm + 0.004), (s * 0.475, zm)], 0.013, 1.2)
        for e in (-1, 1): brush(side, [(s * 0.482, zm), (s * 0.405, zm + e * 0.052)], 0.013, 0.2 * e)
        for pz in (1.2, 1.46):
            S.box((0.0, side * (y_out + 0.002), pz), (0.016, 0.008, 0.016), colour=IRON)
            S.add([Vector((-0.006, side * (y_out + 0.001), pz)), Vector((0.006, side * (y_out + 0.001), pz)), Vector((0.004, side * (y_out + 0.001), pz - 0.07)), Vector((-0.004, side * (y_out + 0.001), pz - 0.07))],
                  [(0, 1, 2, 3) if side > 0 else (3, 2, 1, 0)], [RUST, RUST, mix(RUST, PAINT, 0.8), mix(RUST, PAINT, 0.8)], False)   # a rust tear under each nail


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
    for q in range(30):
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
    for q in range(90):
        n = Vector(rnd.choice(((0, 0, 1), (0, 0, 1), (0, -1, 0), (0, 1, 0), (-1, 0, 0), (1, 0, 0))))
        p = Vector((rnd.uniform(-L / 2, L / 2), rnd.uniform(-W / 2, W / 2), rnd.uniform(0.02, H)))
        p = Vector((n.x * (L / 2 + 0.022) if n.x else p.x, n.y * (W / 2 + 0.018) if n.y else p.y, H + 0.018 if n.z else p.z))
        d = Vector((rnd.uniform(-0.5, 0.5), rnd.gauss(0, 1), rnd.gauss(0, 1))) if n.x else Vector((rnd.gauss(0, 0.6), rnd.gauss(0, 1), rnd.gauss(0, 1)))
        d = (d - n * d.dot(n)).normalized()
        side = d.cross(n).normalized() * rnd.uniform(0.003, 0.006); ln = rnd.uniform(0.07, 0.2)
        b = len(verts); up = n * rnd.uniform(0.0, 0.03)
        verts += [p - side, p + side, p + d * ln + side + up, p + d * ln - side + up]
        nrm += [(n + d * 0.2).normalized()] * 4; cols += [tint(base, rnd.uniform(0.5, 1.2))] * 4
        tris += [(b, b + 1, b + 2), (b, b + 2, b + 3)]      # they lie on the bale: one side is all anyone sees
    S.raw(verts, tris, nrm, cols)


def sack(S, W, x, y, yaw=0.0, h=0.82, r=0.26, tilt=(0, 0), z=0.0, open_top=False, seed=0.0):
    """A hessian woolsack: a sewn bag slumped on its own weight, the corners of its bottom
    seam sticking out, gathered into pleats at a neck tied with twine (or rolled open and
    brimming), a merchant's stripe woven down it, and wool working out wherever it can.
    The weave itself is the Prop shader's (_Weave); here are the shape, folds and stains.
    The wool goes to W, a kit drawn without the weave."""
    for k in (S, W): k.place(x, y, z, yaw, tilt)
    rnd = S.rng
    if open_top:
        prof = [(0.0, 0.72), (0.035, 0.93), (0.11, 1.06), (0.22, 1.09), (0.35, 1.07), (0.5, 1.03), (0.65, 1.0), (0.78, 0.98),
                (0.86, 1.0), (0.9, 1.05), (0.885, 1.12), (0.82, 1.1)]
    else:
        prof = [(0.0, 0.72), (0.035, 0.93), (0.11, 1.06), (0.22, 1.09), (0.35, 1.07), (0.53, 1.0), (0.72, 0.87),
                (0.80, 0.70), (0.855, 0.45), (0.89, 0.27), (0.92, 0.31), (0.96, 0.47), (1.0, 0.58)]
    # Twice as many rows below the neck, so the cloth can crease.
    neck = 9 if open_top else 8
    prof = [p for a, b in zip(prof[:neck], prof[1:neck + 1]) for p in (a, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.006))] + prof[neck:]
    stripe = 1.25 + 0.5 * math.sin(seed * 1.3)
    ths = [2 * math.pi * q / 32 for q in range(32) if abs(2 * math.pi * q / 32 - stripe) > 0.11]
    ths = sorted(ths + [stripe - 0.085, stripe - 0.068, stripe + 0.068, stripe + 0.085]) + [2 * math.pi]
    nu, nv = len(ths) - 1, len(prof) - 1
    la = seed * 1.7
    def smooth(a, b, v):
        t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t)
    def pleat(th): return math.sin(5 * th + seed * 2.0 + 1.5 * math.sin(th + seed))
    def crease(th, t):
        """Slack cloth over soft wool: sharp slanting folds where the belly sags, 1 on a ridge, -1 in a fold."""
        cx, sy = math.cos(th), math.sin(th)
        bend = 1.6 * noise.noise(Vector((cx * 1.5 + seed, sy * 1.5, t * 2.0)))
        a = 1.0 - 2.0 * abs(math.sin(t * 10.5 + 1.3 * math.sin(th * 2.0 + seed) + bend + seed)) ** 0.7
        where = clamp(0.35 + 1.5 * noise.noise(Vector((cx * 1.9 + 7.0, sy * 1.9 + seed, t * 3.1))))
        return -a * where * clamp(t / 0.08) * (1.0 - clamp((t - 0.62) / 0.2))
    def gather(t): return 0.0 if open_top else smooth(0.5, 0.86, t)
    def shape(th, t, pr):
        cx, sy = math.cos(th), math.sin(th)
        n = 2.0 + 1.4 * clamp(1.0 - t / 0.3)
        sup = (abs(cx) ** n + abs(sy) ** n) ** (-1.0 / n)
        ear = 0.14 * math.exp(-(min(th, 2 * math.pi - th, abs(th - math.pi)) / 0.3) ** 2) * clamp(1.0 - t / 0.13)
        bulge = 0.12 * noise.noise(Vector((cx * 1.2 + seed, sy * 1.2, t * 2.4 + seed * 0.7))) + 0.05 * noise.noise(Vector((cx * 2.9, sy * 2.9 + seed, t * 5.0 + 3.0)))
        g = gather(t)
        fold = (0.14 + (0.1 if t > 0.9 else 0.0)) * g * pleat(th)
        if open_top and t > 0.8: fold = 0.035 * math.sin(7 * th + seed)
        rr = r * pr * sup * (1.0 + ear + bulge * (1.0 - 0.6 * g) + fold + 0.085 * crease(th, t))
        if th < 1e-6 or th > 2 * math.pi - 1e-6: rr += 0.007           # the side seam, oversewn
        lean = 0.065 * t * t - 0.035 * math.sin(math.pi * min(1.0, t / 0.7)) + (max(0.0, t - 0.86) * 0.32 if not open_top else 0.0)   # the belly sags one way, the neck flops the other
        pz = h * t
        if not open_top and t > 0.9:
            pz += -(t - 0.9) * h * 0.3 * (1.0 + math.cos(th - la)) + (t - 0.9) * 0.16 * math.sin(4 * th + seed)
        return Vector((rr * cx + math.cos(la) * lean, rr * sy * 0.84 + math.sin(la) * lean * 0.84, pz))
    stripe_cols = {i for i, th in enumerate(ths) if abs(th - stripe) < 0.075}
    def colour(i, j, inside=False):
        th, (t, pr) = ths[i], prof[j]
        cx, sy = math.cos(th), math.sin(th)
        k = 0.95 + 0.3 * noise.noise(Vector((cx * 1.6 + seed * 2.0, sy * 1.6, t * 3.0))) + 0.13 * noise.noise(Vector((cx * 5.0, sy * 5.0, t * 9.0 + seed)))
        c = tint(HESSIAN, k)
        g = gather(t); pl = pleat(th)
        c = tint(c, 1.0 - 0.38 * g * max(0.0, -pl) + 0.1 * g * max(0.0, pl))          # the folds hold their own shade
        cr = crease(th, t); c = tint(c, 1.0 + (0.50 if cr < 0 else 0.12) * cr)
        if noise.noise(Vector((cx * 2.3 + 5.0, sy * 2.3, t * 4.0 + seed * 3.0))) > 0.28: c = mix(c, (0.33, 0.265, 0.17, 0.9), 0.4)   # lanolin
        if i in stripe_cols: c = mix(c, (0.20, 0.255, 0.36, 0.97), clamp(0.5 - 0.2 * g + 0.5 * noise.noise(Vector((seed, t * 6.0, 2.0)))))   # dyed in, and faded
        if i in (0, nu): c = tint(c, 0.68)
        wz = (S.M @ shape(th, t, pr)).z
        c = mix(c, HESSIAN_DIRT, clamp(1.0 - wz / 0.15) * 0.8)
        if not open_top and abs(t - 0.89) < 0.02: c = tint(c, 0.7)      # pinched under the twine
        return tint(c, 0.85) if inside else c
    w = nu + 1
    verts = [shape(ths[i], *prof[j]) for j in range(nv + 1) for i in range(w)]
    cols = [colour(i, j) for j in range(nv + 1) for i in range(w)]
    faces = [(j * w + i, j * w + i + 1, (j + 1) * w + i + 1, (j + 1) * w + i) for j in range(nv) for i in range(nu)]
    S.add(verts, faces, cols, True)
    # The frill above the tie is seen from inside too; on the open sack the rim is rolled
    # over and down, so there the same rows turned round are its outside.
    j0 = 9 + neck
    sub = [verts[j * w + i] for j in range(j0, nv + 1) for i in range(w)]
    subc = [colour(i, j, not open_top) for j in range(j0, nv + 1) for i in range(w)]
    S.add(sub, [((j + 1) * w + i, (j + 1) * w + i + 1, j * w + i + 1, j * w + i) for j in range(nv - j0) for i in range(nu)], subc, True)
    foot = verts[:w] + [Vector((0, 0, 0.004))]
    S.add(foot, [(i + 1, i, w) for i in range(nu)], [tint(HESSIAN_DIRT, 0.9)] * w + [tint(HESSIAN_DIRT, 0.6)], False)
    def prf(t):
        for (t0, r0), (t1, r1) in zip(prof, prof[1:]):
            if t0 <= t <= t1: return r0 + (r1 - r0) * (t - t0) / max(1e-6, t1 - t0)
        return prof[-1][1]
    # Sacking twine whipped over the side seam.
    for q in range(12):
        t = 0.07 + q * 0.062 + rnd.uniform(-0.008, 0.008)
        if t > (0.8 if open_top else 0.76): break
        p = shape(0.0, t, prf(t)) + Vector((0.005, 0, 0))
        a, b = p + Vector((0, -0.017, -0.009)), p + Vector((0, 0.017, 0.009))
        u = Vector((0, -0.004, 0.007))
        kc = tint(TWINE, rnd.uniform(0.75, 1.05))
        S.add([a - u, b - u, b + u, a + u], [(0, 1, 2, 3)], [tint(kc, 0.7), kc, kc, tint(kc, 0.7)], False)
    def wool(centre, size, n, sd, sides=7, rings=4):
        """A handful of locks: a few lumps crowded together, shaded in their hollows."""
        for q in range(n):
            a = sd * 3.0 + q * 2.4
            off = Vector((math.cos(a), math.sin(a), 0.25 * (q % 2))) * size * 0.5 * (q > 0)
            W.blob(Vector(centre) + off, (size * (0.8 - 0.12 * q), size * 0.66, size * (0.6 - 0.06 * q)),
                   lambda p, j: tint(WOOL, (0.74 + 0.3 * (0.5 + 0.5 * math.sin(p * 2.3 + j * 1.7 + sd + q))) * (0.8 + 0.2 * p / rings)),
                   rot=(0.2 * q, 0, a), sides=sides, rings=rings, lump=0.13, seed=sd + q * 1.9)
    top = Vector((math.cos(la), math.sin(la) * 0.84, 0)) * 0.05
    if open_top:
        W.blob(top * 0.6 + Vector((0, 0, h * 0.86)), (r * 0.95, r * 0.8, r * 0.42),
               lambda p, j: tint(WOOL, 0.72 + 0.3 * (0.5 + 0.5 * math.sin(p * 2.9 + j * 1.3 + seed))), sides=10, rings=5, lump=0.1, seed=seed)
        wool(top * 0.6 + Vector((0.02, -0.01, h * 0.86 + r * 0.3)), r * 0.5, 3, seed + 4.0)     # the last armfuls, heaped on
        for q in range(3):   # locks hanging over the rolled rim
            a = seed + q * 2.2
            wool(Vector((r * 1.04 * math.cos(a), r * 0.88 * math.sin(a), h * (0.87 - 0.02 * q))) + top * 0.6, 0.085, 1, seed + q, 6, 4)
    else:
        # Twine: a turn and a half round the neck, a knot and two tails.
        rn = r * 0.27 * 1.17 + 0.006
        c = shape(0.0, 0.89, 0.0)
        helix = [Vector((c.x + rn * math.cos(seed + 2 * math.pi * q / 11), c.y + rn * 0.84 * math.sin(seed + 2 * math.pi * q / 11), h * (0.878 + 0.0014 * q))) for q in range(17)]
        S.tube(helix, 0.0075, 3, lambda i, j: tint(TWINE, 0.7 + 0.35 * ((i + j) % 2)), smooth=False, caps=False, twist=0.8)
        kn = helix[-1]; out = Vector((kn.x - c.x, kn.y - c.y, 0)).normalized()
        S.blob(kn + out * 0.006, (0.017, 0.017, 0.014), tint(TWINE, 0.85), sides=5, rings=3)
        for q, sgn in enumerate((-1, 1)):
            side = Vector((-out.y, out.x, 0)) * sgn
            S.tube([kn + out * 0.01, kn + out * 0.045 + side * 0.03 - Vector((0, 0, 0.03)), kn + out * (0.075 + 0.02 * q) + side * 0.045 - Vector((0, 0, 0.1 + 0.04 * q))],
                   [0.006, 0.0055, 0.004], 3, [tint(TWINE, 0.8), TWINE, tint(TWINE, 1.1)], caps=False)
        # Wool crowding out of the neck, and through a split in the seam.
        # A teased-out tuft: many small locks, dulled by the grease and the shade of the cloth.
        for q in range(9):
            a = seed + q * 2.4; d = r * 0.20 * math.sqrt(q / 9.0)
            p = shape(0.0, 0.93, 0.0) + Vector((math.cos(a) * d, math.sin(a) * d, r * (0.10 - 0.02 * q / 3.0)))
            kt = 0.62 + 0.05 * (q * 5 % 7)
            W.blob(p, (r * 0.15, r * 0.055, r * 0.075), lambda i, j, kt=kt: tint(WOOL, kt * (0.75 + 0.3 * ((i + j) % 2))), rot=(0.5 * math.sin(q * 1.9), 0.6 * math.cos(q * 2.7), a), sides=5, rings=4, lump=0.28, seed=seed + q)
        if int(seed * 10) % 3 != 1:
            t = 0.4 + 0.1 * math.sin(seed)
            wool(shape(0.0, t, prf(t)) - Vector((0.02, 0, 0)), 0.07, 1, seed * 2.0, 6, 4)


def trough(T, S, x, y, yaw):
    """A half-round galvanised water trough on two oak bearers: swaged ribs, a rolled rim
    gone to rust at the corners, spangle dulled to grey, splashed mud below and a green tide
    line inside."""
    for k in (T, S): k.place(x, y, 0.0, yaw)
    L, R, cz = 1.7, 0.27, 0.45
    us = [0.0, 0.07, 0.15, 0.17, 0.19, 0.34, 0.48, 0.50, 0.52, 0.66, 0.81, 0.83, 0.85, 0.93, 1.0]
    ribs = {3, 7, 11}
    na = 8
    def skin(i, j, inner=False):
        a = math.pi + math.pi * j / na
        rr = R + (0.009 if i in ribs else 0.0) - (0.004 if inner else 0.0)
        dent = 0.012 * max(0.0, noise.noise(Vector((us[i] * 3.0, j * 0.35, 8.0))) - 0.25)
        return (-L / 2 + L * us[i], (rr - dent) * math.cos(a), cz + (rr - dent) * math.sin(a))
    def skin_col(i, j):
        u = us[i]; low = math.sin(math.pi * j / na)
        c = tint(GALV, 0.86 + 0.3 * noise.noise(Vector((u * 9.0, j * 1.1, 2.0))) + 0.12 * noise.noise(Vector((u * 31.0, j * 3.0, 5.0))))
        c = mix(c, (0.40, 0.42, 0.42, 0.62), 0.5 * noise.noise(Vector((u * 2.0, j * 0.3, 7.0))) + 0.35)        # zinc gone dull
        run = noise.noise(Vector((u * 14.0, 0.0, 3.0)))
        if run > 0.18: c = mix(c, RUST, clamp((run - 0.18) * 3.5) * (1.0 - low) ** 0.6 * 0.8)                   # rust weeping from the rim
        if i in ribs: c = tint(c, 1.15)
        elif i - 1 in ribs or i + 1 in ribs: c = tint(c, 0.8)
        return mix(c, (0.25, 0.22, 0.15, 0.9), clamp(low * 1.5 - 0.75 + 0.4 * noise.noise(Vector((u * 6.0, 1.0, 1.0)))) * 0.8)   # mud thrown up from below
    last = len(us) - 1
    S.sheet(lambda i, j: skin(last - i, j), last, na, lambda i, j: skin_col(last - i, j), double=False)   # facing out
    def inner(i, j): return skin(i, j, True)
    def inner_col(i, j):
        low = math.sin(math.pi * j / na)
        c = mix(tint(GALV, 0.7), (0.30, 0.34, 0.22, 0.7), clamp(low * 2.2 - 0.5))
        return mix(c, (0.74, 0.74, 0.68, 0.8), 0.6 if j in (1, na - 1) else 0.0)                              # limescale at the old waterline
    S.sheet(inner, last, na, inner_col, double=False)
    for sx in (-1, 1):
        ang = [math.pi + math.pi * j / na for j in range(na + 1)]
        verts = [Vector((sx * L / 2, R * math.cos(a), cz + R * math.sin(a))) for a in ang] + [Vector((sx * (L / 2 + 0.012), 0, cz - R * 0.42))]
        f = [(j, j + 1, na + 1) for j in range(na)]
        cols = [mix(tint(GALV, 0.85), (0.25, 0.22, 0.15, 0.9), 0.75 * math.sin(math.pi * j / na) ** 2) for j in range(na + 1)] + [tint(GALV, 1.08)]
        cols[0] = cols[-2] = mix(GALV, RUST, 0.6)
        S.add(verts, f, cols, True); S.add(verts, [t[::-1] for t in f], [mix(tint(GALV, 0.65), (0.30, 0.34, 0.22, 0.7), clamp(2.2 * math.sin(math.pi * j / na) - 0.5)) for j in range(na + 1)] + [(0.30, 0.34, 0.22, 0.7)], False)
    rim = [(-L / 2, -R, cz), (0, -R - 0.004, cz), (L / 2, -R, cz), (L / 2, R, cz), (0, R + 0.004, cz), (-L / 2, R, cz), (-L / 2, -R, cz)]
    S.tube(rim, 0.015, 5, [mix(GALV, RUST, 0.7), tint(GALV, 1.05), mix(GALV, RUST, 0.5), mix(GALV, RUST, 0.75), GALV, mix(GALV, RUST, 0.35), mix(GALV, RUST, 0.7)], smooth=True, caps=False)
    wy = math.sqrt(R * R - 0.07 * 0.07) - 0.006
    water = (0.17, 0.21, 0.20, 0.05)
    S.add([Vector((-L / 2 + 0.003, -wy, cz - 0.07)), Vector((L / 2 - 0.003, -wy, cz - 0.07)), Vector((L / 2 - 0.003, wy, cz - 0.07)), Vector((-L / 2 + 0.003, wy, cz - 0.07))],
          [(0, 1, 2, 3)], [water, tint(water, 1.5), water, tint(water, 1.3)], False)
    S.lathe([(0.0, 0.0), (0.022, 0.0), (0.022, 0.03), (0.0, 0.03)], (L / 2 + 0.004, 0, cz - R * 0.78), 6, tint(IRON, 1.4),
            matrix=Matrix.Rotation(math.pi / 2, 4, "Y"))                                                         # the drain bung
    for sx in (-0.55, 0.55):
        T.plank((sx, -0.33, 0.095), (sx, 0.33, 0.095), 0.12, 0.19, OAK_DARK, ns=2, nl=3, bevel=0.01, wear=0.8, end=0.6)
        for sy in (-1, 1): T.box((sx, sy * 0.25, 0.25), (0.11, 0.1, 0.14), (sy * 0.5, 0, 0), tint(OAK, 0.95 + 0.1 * sy), 0.004)


def hurdle(T, x, y, yaw, tilt=(0, 0), seed=0):
    """A wattle hurdle, 1.8 m by 1.05 m: split hazel rods woven round eight upright zales,
    gone grey in the weather and green where the grass reaches."""
    T.place(x, y, 0.0, yaw, tilt)
    rnd = T.rng
    L, H, zales, rows = 1.8, 1.05, 8, 13
    xs = [-L / 2 + L * i / (zales - 1) for i in range(zales)]
    for i, zx in enumerate(xs):
        end = i in (0, zales - 1)
        r = 0.023 if end else 0.016
        top = H + (0.13 if end else rnd.uniform(0.02, 0.07))
        c = tint(HAZEL, rnd.uniform(0.8, 1.05))
        T.tube([(zx, 0, -0.12 if end else 0.02), (zx + rnd.uniform(-0.008, 0.008), 0, top * 0.5), (zx, 0, top)], [r * 0.5, r, r * 0.85], 5,
               [ground(c, 0.0, 0.3), c, mix(c, SILVER, 0.45)])
    for row in range(rows):
        z = 0.14 + row * (H - 0.17) / (rows - 1)
        split = rnd.random() < 0.45
        c = tint(HAZEL_SPLIT if split else HAZEL, rnd.uniform(0.8, 1.1))
        c = ground(mix(c, SILVER, rnd.uniform(0.0, 0.4)), z, rnd.uniform(-0.2, 0.8), 1.1)
        pts = []
        for i, zx in enumerate(xs):
            side = 1 if (i + row) % 2 == 0 else -1
            off = 0.027 if i not in (0, zales - 1) else 0.034
            pts.append((zx, side * off, z + rnd.uniform(-0.006, 0.006)))
        pts[0] = (pts[0][0] - rnd.uniform(0.03, 0.09), pts[0][1] * 0.6, pts[0][2])
        pts[-1] = (pts[-1][0] + rnd.uniform(0.03, 0.09), pts[-1][1] * 0.6, pts[-1][2])
        along = [rnd.uniform(0.82, 1.15) for _ in pts]
        T.tube(pts, 0.012, 4, lambda i, j: tint(c, along[i] * ((1.0, 0.72, 0.55, 0.9)[j] if not split else (1.0, 0.8, 0.6, 1.0)[j])), smooth=False, flat=2.6)


def gate_hurdle(T, x, y, yaw, tilt=(0, 0)):
    """A cleft-wood gate hurdle: two pointed heads, six rails closer together low down,
    an upright and two braces."""
    T.place(x, y, 0.0, yaw, tilt)
    rnd = T.rng
    L, H = 1.8, 1.1
    for sx in (-1, 1):
        T.plank((sx * L / 2, 0, -0.12), (sx * L / 2, 0, H + 0.08), 0.045, 0.07, tint(OAK, rnd.uniform(0.9, 1.1)), ns=1, nl=4, bevel=0.007)
    zs = [0.16, 0.3, 0.45, 0.62, 0.81, 1.02]
    for z in zs:
        T.batten((-L / 2 - 0.04, 0.004, z + rnd.uniform(-0.01, 0.01)), (L / 2 + 0.04, 0.004, z + rnd.uniform(-0.01, 0.01)), 0.022, 0.065, tint(HAZEL_SPLIT, rnd.uniform(0.75, 1.0)))
    T.batten((0, 0.03, 0.12), (0, 0.03, 1.06), 0.022, 0.06, OAK)
    for sx in (-1, 1):
        T.batten((sx * 0.06, 0.03, 1.04), (sx * (L / 2 - 0.12), 0.03, 0.16), 0.022, 0.055, tint(OAK, 0.9))


def straw(K):
    """Straw trodden into the mud: thin stalks in small clumps, each clump lying one way,
    most of them flat enough for the grass to close over, a few kicked up. Thick round the
    basket, down the walk to the hoof, across the awning's floor and where the seat bale
    has burst."""
    K.place()
    rnd = K.rng
    verts, nrm, cols, tris = [], [], [], []
    def strand(x, y, yaw, ln, up=0.0):
        w = rnd.uniform(0.010, 0.017) * 0.5
        d = Vector((math.cos(yaw), math.sin(yaw), 0)); s = Vector((-d.y, d.x, 0))
        curved = ln > 0.26 and rnd.random() < 0.5
        bend = rnd.uniform(-0.11, 0.11) * ln if curved else 0.0
        arch = rnd.uniform(0.004, 0.03)
        z0, z1 = rnd.uniform(0.006, 0.02), rnd.uniform(0.006, 0.02) + up
        roll = rnd.uniform(-0.5, 0.5)
        pick = rnd.random()
        c = mix(LITTER, LITTER_PALE, rnd.random()) if pick < 0.2 else mix(LITTER, LITTER_DARK, rnd.random() ** 1.5)
        ts = (0.0, 0.5, 1.0) if curved else (0.0, 1.0)
        base = len(verts)
        for q, t in enumerate(ts):
            hump = 1.0 - (2 * t - 1) ** 2
            p = Vector((x, y, z0 + (z1 - z0) * t + arch * hump)) + d * ln * (t - 0.5) + s * bend * hump
            ww = w * (0.6 if t == 1.0 else 1.0)
            verts.extend([p - s * ww, p + s * ww])
            n = (Vector((0, 0, 1)) + s * roll + d * (0.5 - t) * 0.5).normalized()
            nrm.extend([n, n])
            k = (0.78 if t in (0.0, 1.0) else 1.0) * rnd.uniform(0.9, 1.1)
            cols.extend([tint(c, k * 0.85), tint(c, k)])
            if q: tris.extend([(base + q * 2 - 2, base + q * 2 + 1, base + q * 2 - 1), (base + q * 2 - 2, base + q * 2, base + q * 2 + 1)])
    def clump(x, y, n=None, spread=0.07):
        yaw0 = rnd.uniform(0, math.pi)
        for _ in range(n or rnd.randint(2, 5)):
            strand(x + rnd.gauss(0, spread), y + rnd.gauss(0, spread), yaw0 + rnd.gauss(0, 0.4), rnd.uniform(0.14, 0.44),
                   rnd.uniform(0.03, 0.09) if rnd.random() < 0.08 else 0.0)
    def tuft(x, y):
        yaw0 = rnd.uniform(0, 2 * math.pi)
        for q in range(3):
            yaw = yaw0 + rnd.uniform(-0.5, 0.5)
            ln, w = rnd.uniform(0.14, 0.3), rnd.uniform(0.012, 0.02)
            d = Vector((math.cos(yaw), math.sin(yaw), 0)); s = Vector((-d.y, d.x, 0)) * w * 0.5
            p = Vector((x + rnd.uniform(-0.05, 0.05), y + rnd.uniform(-0.05, 0.05), 0.012))
            base = len(verts)
            verts.extend([p - s, p + s, p + d * ln + Vector((0, 0, rnd.uniform(0.02, 0.06)))])
            nrm.extend([Vector((0, 0, 1))] * 3)
            c = mix((0.30, 0.36, 0.15, 0.9), (0.47, 0.45, 0.23, 0.9), rnd.random())
            cols.extend([tint(c, 0.75), tint(c, 0.75), tint(c, 1.1)])
            tris.append((base, base + 2, base + 1))
    hoof_walk = (Vector((118.0, 52.0, 0)), Vector((116.5, 48.6, 0)))
    n = 0
    while n < 430:   # round the basket, thickest a pace or two out
        a, r = rnd.uniform(0, 2 * math.pi), 0.6 + 2.9 * rnd.random() ** 1.25
        if r < 0.66: continue
        clump(118.0 + r * math.cos(a), 52.0 + r * math.sin(a)); n += 1
    for _ in range(75):   # the walk to the hoof
        t = rnd.random(); p = hoof_walk[0].lerp(hoof_walk[1], t)
        clump(p.x + rnd.gauss(0, 0.45), p.y + rnd.gauss(0, 0.45))
    for _ in range(135):  # the awning's floor, spilling out of its front
        x, y = awning_fs(rnd.uniform(-1.9, 1.9), rnd.uniform(-2.2, 1.2) if rnd.random() < 0.3 else rnd.uniform(-1.3, 1.2))
        clump(x, y)
    for _ in range(34):   # the burst end of the seat bale
        clump(116.2 + rnd.gauss(0.0, 0.55), 54.6 + rnd.gauss(0, 0.45), spread=0.1)
    for _ in range(15):   # under the trough and the lantern post
        clump(122.4 + rnd.gauss(0, 0.7), 51.6 + rnd.gauss(0, 0.5))
    for _ in range(40):   # the trodden edge, where the grass lies flat
        a, r = rnd.uniform(0, 2 * math.pi), rnd.uniform(1.6, 4.2)
        tuft(118.0 + r * math.cos(a), 52.0 + r * math.sin(a))
    K.raw(verts, tris, nrm, cols)


def build(out):
    T, S, K, B = Kit(seed=5), Kit(seed=6), Kit(seed=7), Kit(seed=8)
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
        wx, wy = awning_fs(x, y); sack(B, S, wx, wy, yaw + dy, h, r, tilt, z, op, sd)
    sack(B, S, 118.55, 55.0, 0.7, 0.8, 0.25, (0.05, 0.04), 0.0, False, 5.2)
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
    total = (T.write(os.path.join(out, "CampTimber.bytes")) + S.write(os.path.join(out, "CampSoft.bytes")) + K.write(os.path.join(out, "CampStraw.bytes"))
             + B.write(os.path.join(out, "CampSacks.bytes")))
    print(f"[camp] dressing total {total} tris")


if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build(out)

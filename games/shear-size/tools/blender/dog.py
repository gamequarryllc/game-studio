"""The sheepdog (economy spec 4, helpers): a border collie, about 0.55 m at the shoulder.

Run headless:  python3 dog.py <out-dir>
Writes DogBody.bytes (torso, neck, head, ears, tail) and DogLeg.bytes (one leg,
origin at the shoulder, hanging down -Z, reused four times and swung by Dog.cs).
Dog frame: origin on the ground under the middle of the body, +Y forward (Unity +z),
Z up. Vertex colour is sRGB albedo for Prop.shader (alpha = roughness):
black coat with the collie's white blaze, collar, chest, socks and tail tip.
"""
import math, os, sys
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshbytes

BLACK = (0.035, 0.032, 0.033, 0.75)
WHITE = (0.80, 0.78, 0.72, 0.8)
NOSE = (0.02, 0.018, 0.018, 0.25)

def skinned(name, verts, edges, radii, subdiv=2):
    """A skin-modifier body: a skeleton of points and edges, each point with (rx, ry)."""
    me = bpy.data.meshes.new(name); me.from_pydata(verts, edges, []); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    sk = ob.modifiers.new("skin", "SKIN"); sk.use_smooth_shade = True
    for i, r in enumerate(radii):
        me.skin_vertices[0].data[i].radius = r
    me.skin_vertices[0].data[0].use_root = True
    sub = ob.modifiers.new("sub", "SUBSURF"); sub.levels = subdiv; sub.render_levels = subdiv
    sm = ob.modifiers.new("smooth", "SMOOTH"); sm.factor = 0.4; sm.iterations = 3
    return ob

def body(out):
    # Spine from the tail tip to the nose (dog frame, metres).
    spine = [(0, -0.66, 0.40), (0, -0.58, 0.33), (0, -0.47, 0.36), (0, -0.37, 0.46),   # tail, low with a sweep
             (0, -0.27, 0.53), (0, -0.12, 0.54), (0, 0.04, 0.53), (0, 0.19, 0.53),     # hips, back, withers
             (0, 0.30, 0.62), (0, 0.37, 0.71), (0, 0.44, 0.77), (0, 0.52, 0.75), (0, 0.60, 0.72)]  # neck, skull, muzzle
    radii = [(0.03, 0.03), (0.04, 0.045), (0.045, 0.05), (0.045, 0.045),
             (0.12, 0.12), (0.12, 0.12), (0.13, 0.13), (0.14, 0.15),
             (0.085, 0.095), (0.07, 0.075), (0.075, 0.075), (0.045, 0.04), (0.03, 0.028)]
    verts = list(spine); edges = [(i, i + 1) for i in range(len(spine) - 1)]
    # Ears: up from the skull, tips folding forward.
    for sx in (-1, 1):
        base = len(verts)
        verts += [(sx * 0.045, 0.43, 0.82), (sx * 0.055, 0.43, 0.88), (sx * 0.06, 0.45, 0.91)]
        radii += [(0.025, 0.012), (0.02, 0.008), (0.008, 0.005)]
        edges += [(10, base), (base, base + 1), (base + 1, base + 2)]
    # Chest: a hang below the withers, white bib.
    base = len(verts); verts += [(0, 0.24, 0.42)]; radii += [(0.10, 0.09)]; edges += [(7, base)]
    ob = skinned("DogBody", verts, edges, radii)

    def colour(p, n):
        x, y, z = p.x, p.y, p.z
        if y > 0.615: return NOSE
        if y > 0.53 and z < 0.77: return WHITE                      # muzzle
        if y > 0.40 and abs(x) < 0.02 and z > 0.76: return WHITE    # blaze
        if 0.29 < y < 0.38 and z < 0.70: return WHITE              # collar
        if y > 0.12 and z < 0.50: return WHITE                      # chest
        if y < -0.60: return WHITE                                  # tail tip
        return BLACK
    nv, nt = meshbytes.write(ob, os.path.join(out, "DogBody.bytes"), colour)
    print(f"[dog] DogBody: {nv} verts, {nt} tris")

def leg(out):
    verts = [(0, 0, 0.02), (0, 0.0, -0.14), (0, -0.01, -0.28), (0, 0.0, -0.40), (0, 0.03, -0.44)]
    radii = [(0.05, 0.055), (0.035, 0.04), (0.024, 0.026), (0.022, 0.024), (0.028, 0.035)]
    ob = skinned("DogLeg", verts, [(i, i + 1) for i in range(4)], radii)
    def colour(p, n):
        return WHITE if p.z < -0.24 else BLACK
    nv, nt = meshbytes.write(ob, os.path.join(out, "DogLeg.bytes"), colour)
    print(f"[dog] DogLeg: {nv} verts, {nt} tris")

if __name__ == "__main__":
    out = sys.argv[-1] if os.path.isdir(sys.argv[-1]) else "/tmp"
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body(out); leg(out)

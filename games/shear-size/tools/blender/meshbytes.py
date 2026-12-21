"""Writes a Blender mesh object as Shear Size's tiny mesh format (read by MeshBytes.cs).

Blender (X, Y, Z) is Unity (x, z, y): build in world metres with Z up and Y = Unity z.
Layout (little endian): int32 vertexCount, int32 indexCount, then per vertex
float32 x, y, z, nx, ny, nz, uint8 r, g, b, a; then int32 indices (Unity winding).
"""
import struct
import bpy, bmesh

def write(ob, path, color_fn):
    dg = bpy.context.evaluated_depsgraph_get()
    me = ob.evaluated_get(dg).to_mesh()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.normal_update()
    verts = list(bm.verts)
    out = bytearray()
    tris = [f for f in bm.faces]
    out += struct.pack("<ii", len(verts), len(tris) * 3)
    for v in verts:
        p = ob.matrix_world @ v.co
        n = (ob.matrix_world.to_3x3() @ v.normal).normalized()
        r, g, b, a = color_fn(p, n)
        out += struct.pack("<6f4B", p.x, p.z, p.y, n.x, n.z, n.y,
                           int(max(0, min(1, r)) * 255), int(max(0, min(1, g)) * 255),
                           int(max(0, min(1, b)) * 255), int(max(0, min(1, a)) * 255))
    for f in tris:
        a, b, c = (v.index for v in f.verts)
        out += struct.pack("<3i", a, c, b)  # swapping Y and Z flips handedness
    with open(path, "wb") as fh:
        fh.write(out)
    bm.free()
    return len(verts), len(tris)

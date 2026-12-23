using System;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>
    /// Reads the small mesh format written by tools/blender/meshbytes.py: positions in
    /// world metres, normals, vertex colours (masks for the shader) and indices.
    /// No importer and no axis conversion to get wrong.
    /// </summary>
    public static class MeshBytes
    {
        public static Mesh Load(string resource)
        {
            var asset = Resources.Load<TextAsset>(resource);
            if (asset == null) return null;
            var b = asset.bytes;
            int o = 0;
            int nv = BitConverter.ToInt32(b, o); o += 4;
            int ni = BitConverter.ToInt32(b, o); o += 4;
            var pos = new Vector3[nv]; var nrm = new Vector3[nv]; var col = new Color32[nv];
            for (int i = 0; i < nv; i++)
            {
                pos[i] = new Vector3(BitConverter.ToSingle(b, o), BitConverter.ToSingle(b, o + 4), BitConverter.ToSingle(b, o + 8));
                nrm[i] = new Vector3(BitConverter.ToSingle(b, o + 12), BitConverter.ToSingle(b, o + 16), BitConverter.ToSingle(b, o + 20));
                col[i] = new Color32(b[o + 24], b[o + 25], b[o + 26], b[o + 27]);
                o += 28;
            }
            var idx = new int[ni];
            Buffer.BlockCopy(b, o, idx, 0, ni * 4);
            var mesh = new Mesh { name = resource, indexFormat = nv > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
            mesh.vertices = pos; mesh.normals = nrm; mesh.colors32 = col;
            mesh.SetTriangles(idx, 0);
            o += ni * 4;
            if (b.Length - o >= nv * 20) // a press ends in 12 bytes about its door instead: see SwingDoor
            {
                // Some models (horns.py) carry on with a texture coordinate and a direction along the surface per vertex.
                var uv = new Vector2[nv]; var along = new Vector4[nv];
                for (int i = 0; i < nv; i++, o += 20)
                {
                    uv[i] = new Vector2(BitConverter.ToSingle(b, o), BitConverter.ToSingle(b, o + 4));
                    along[i] = new Vector4(BitConverter.ToSingle(b, o + 8), BitConverter.ToSingle(b, o + 12), BitConverter.ToSingle(b, o + 16), 1f);
                }
                mesh.uv = uv; mesh.tangents = along;
            }
            mesh.RecalculateBounds();
            return mesh;
        }
    }
}

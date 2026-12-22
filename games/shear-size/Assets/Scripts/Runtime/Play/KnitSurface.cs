using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// The top of the giant sweater as a height map, so feet can stand on it. The shell is a
    /// height field on whole metres (tools/blender/sweater.py); the rolled welts are tubes laid
    /// along its openings, and only their upper side counts.
    /// </summary>
    public sealed class KnitSurface
    {
        const float Cell = 0.5f, None = -1f; // under every ground there is: no knit here
        readonly float[] top;
        readonly int w, h;
        readonly float x0, z0;

        public KnitSurface(Mesh mesh)
        {
            var b = mesh.bounds;
            x0 = Mathf.Floor(b.min.x) - 1f; z0 = Mathf.Floor(b.min.z) - 1f;
            w = Mathf.CeilToInt((b.max.x + 1f - x0) / Cell) + 1; h = Mathf.CeilToInt((b.max.z + 1f - z0) / Cell) + 1;
            top = new float[w * h];
            for (int k = 0; k < top.Length; k++) top[k] = None;
            var v = mesh.vertices; var t = mesh.triangles;
            for (int i = 0; i < t.Length; i += 3) Raster(v[t[i]], v[t[i + 1]], v[t[i + 2]]);
        }

        /// <summary>Raises every grid point under the triangle to it.</summary>
        void Raster(Vector3 a, Vector3 b, Vector3 c)
        {
            float area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
            if (Mathf.Abs(area) < 1e-7f) return;
            int i0 = Mathf.CeilToInt((Mathf.Min(a.x, Mathf.Min(b.x, c.x)) - x0) / Cell - 1e-3f), i1 = Mathf.FloorToInt((Mathf.Max(a.x, Mathf.Max(b.x, c.x)) - x0) / Cell + 1e-3f);
            int j0 = Mathf.CeilToInt((Mathf.Min(a.z, Mathf.Min(b.z, c.z)) - z0) / Cell - 1e-3f), j1 = Mathf.FloorToInt((Mathf.Max(a.z, Mathf.Max(b.z, c.z)) - z0) / Cell + 1e-3f);
            for (int j = j0; j <= j1; j++)
            for (int i = i0; i <= i1; i++)
            {
                float px = x0 + i * Cell, pz = z0 + j * Cell;
                float u = ((px - a.x) * (c.z - a.z) - (c.x - a.x) * (pz - a.z)) / area;
                float s = ((b.x - a.x) * (pz - a.z) - (px - a.x) * (b.z - a.z)) / area;
                if (u < -1e-3f || s < -1e-3f || u + s > 1.001f) continue;
                int k = j * w + i;
                top[k] = Mathf.Max(top[k], a.y + u * (b.y - a.y) + s * (c.y - a.y));
            }
        }

        /// <summary>The knit's height at (x, z); -1 where there is none.</summary>
        public float Height(float x, float z)
        {
            float fx = (x - x0) / Cell, fz = (z - z0) / Cell;
            int i = Mathf.FloorToInt(fx), j = Mathf.FloorToInt(fz);
            if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) return None;
            fx -= i; fz -= j;
            int k = j * w + i;
            return Mathf.Lerp(Mathf.Lerp(top[k], top[k + 1], fx), Mathf.Lerp(top[k + w], top[k + w + 1], fx), fz);
        }
    }
}

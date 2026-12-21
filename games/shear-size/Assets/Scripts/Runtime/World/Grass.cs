using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>
    /// Instanced meadow grass round the camera (art direction v1, section 2): clumps of
    /// three crossed blade cards, 25 per m² within 12 m and 4 per m² out to 40 m, never
    /// under the sheep, thinned on the trodden mud. Placement is a hash of 4 m tiles,
    /// so it is the same every time, and is rebuilt only when the camera crosses a tile.
    /// </summary>
    public sealed class Grass : MonoBehaviour
    {
        const float TileSize = 4f, NearR = 12f, FarR = 40f;
        Transform cam;
        Mesh clump;
        Material mat;
        Vector2Int lastTile = new Vector2Int(int.MinValue, 0);
        readonly List<Matrix4x4[]> batches = new List<Matrix4x4[]>();
        readonly List<int> counts = new List<int>();
        RenderParams rp;

        public static Grass Create(Transform parent, Transform camera)
        {
            var go = new GameObject("Grass");
            go.transform.SetParent(parent, false);
            var g = go.AddComponent<Grass>();
            g.cam = camera;
            g.clump = BuildClump();
            g.mat = Resources.Load<Material>("Materials/Grass");
            g.rp = new RenderParams(g.mat) { shadowCastingMode = ShadowCastingMode.Off, receiveShadows = true };
            return g;
        }

        /// <summary>Three crossed quads, 1 m wide and 1 m tall before scaling; uv.y is height.</summary>
        static Mesh BuildClump()
        {
            var v = new List<Vector3>(); var uv = new List<Vector2>(); var n = new List<Vector3>(); var t = new List<int>();
            for (int k = 0; k < 3; k++)
            {
                float a = k * Mathf.PI / 3f;
                var d = new Vector3(Mathf.Cos(a), 0, Mathf.Sin(a)) * 0.5f;
                int b = v.Count;
                v.Add(-d); v.Add(d); v.Add(d + Vector3.up); v.Add(-d + Vector3.up);
                uv.Add(new Vector2(0, 0)); uv.Add(new Vector2(1, 0)); uv.Add(new Vector2(1, 1)); uv.Add(new Vector2(0, 1));
                for (int i = 0; i < 4; i++) n.Add(Vector3.up);
                t.AddRange(new[] { b, b + 2, b + 1, b, b + 3, b + 2 });
            }
            var m = new Mesh { name = "GrassClump" };
            m.SetVertices(v); m.SetUVs(0, uv); m.SetNormals(n); m.SetTriangles(t, 0);
            m.bounds = new Bounds(Vector3.up * 0.5f, Vector3.one * 2f);
            return m;
        }

        void LateUpdate() => Draw();

        /// <summary>Queues the grass for this frame's render (also called by the feel capture).</summary>
        public void Draw()
        {
            if (cam == null || mat == null) return;
            var p = cam.position;
            var tile = new Vector2Int(Mathf.FloorToInt(p.x / TileSize), Mathf.FloorToInt(p.z / TileSize));
            if (tile != lastTile) { lastTile = tile; Rebuild(new Vector2(p.x, p.z)); }
            for (int i = 0; i < batches.Count; i++)
                Graphics.RenderMeshInstanced(rp, clump, 0, batches[i], counts[i]);
        }

        void Rebuild(Vector2 centre)
        {
            batches.Clear(); counts.Clear();
            var cur = new Matrix4x4[1023]; int c = 0;
            int r = Mathf.CeilToInt(FarR / TileSize);
            int ci = Mathf.FloorToInt(centre.x / TileSize), cj = Mathf.FloorToInt(centre.y / TileSize);
            for (int tj = cj - r; tj <= cj + r; tj++)
            for (int ti = ci - r; ti <= ci + r; ti++)
            {
                var tc = new Vector2((ti + 0.5f) * TileSize, (tj + 0.5f) * TileSize);
                float dist = Vector2.Distance(tc, centre);
                if (dist > FarR + TileSize) continue;
                float density = dist < NearR + TileSize * 0.5f ? 25f : 4f;
                int count = Mathf.RoundToInt(density * TileSize * TileSize);
                uint seed = ((uint)(ti * 73856093) ^ (uint)(tj * 19349663)) | 1u;
                for (int k = 0; k < count; k++)
                {
                    float x = ti * TileSize + Rand(ref seed) * TileSize, z = tj * TileSize + Rand(ref seed) * TileSize;
                    float yaw = Rand(ref seed) * 360f, hRand = Rand(ref seed), wRand = Rand(ref seed);
                    if (SheepShape.Skin(x, z) > 0.02f) continue;                // no grass under the sheep
                    if (SheepShape.RegionAt(x, z) != SheepShape.Region.None || Vector2.Distance(new Vector2(x, z), SheepShape.LeftHoof) < SheepShape.HoofRadius + 0.2f) continue; // nor under wool or hoof
                    float mud = Mud(x, z);
                    if (mud > 0.5f && wRand < mud) continue;                     // trodden ground
                    float h = Mathf.Lerp(0.12f, 0.35f, hRand * hRand);
                    // Taller tufts where the mower and the sheep can't reach: by the hoof.
                    if (Vector2.Distance(new Vector2(x, z), SheepShape.LeftHoof) < 6f) h *= 1.4f;
                    var m = Matrix4x4.TRS(new Vector3(x, 0f, z), Quaternion.Euler(0f, yaw, 0f), new Vector3(0.35f + 0.2f * wRand, h, 0.35f + 0.2f * wRand));
                    cur[c++] = m;
                    if (c == cur.Length) { batches.Add(cur); counts.Add(c); cur = new Matrix4x4[1023]; c = 0; }
                }
            }
            if (c > 0) { batches.Add(cur); counts.Add(c); }
        }

        static float Mud(float x, float z)
        {
            float d = Vector2.Distance(new Vector2(x, z), new Vector2(118f, 52f));
            return Mathf.Clamp01((3.2f - d) / 1.4f);
        }

        static float Rand(ref uint s)
        {
            s ^= s << 13; s ^= s >> 17; s ^= s << 5;
            return (s & 0xFFFFFF) / 16777216f;
        }
    }
}

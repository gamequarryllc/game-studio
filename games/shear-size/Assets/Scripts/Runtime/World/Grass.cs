using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>
    /// Meadow grass round the camera (art direction v1, section 2; critique v3, 3): tufts of three
    /// cards fanning out from the root and bending over, 21 per m² close by thinning to 4 per m² out to 40 m (the shader sinks them into the ground from 22 m on), never under the sheep,
    /// thinned on the trodden mud. Each 4 m tile is one mesh, so tiles off screen cost nothing;
    /// a tile's clumps are in a hashed order, so drawing fewer of them thins it evenly.
    /// </summary>
    public sealed class Grass : MonoBehaviour
    {
        const float TileSize = 4f, FullR = 6f, ThinR = 18f, FarR = 40f;
        const float NearDensity = 21f, FarDensity = 4f;
        const int NearClumps = (int)(NearDensity * TileSize * TileSize), FarClumps = (int)(FarDensity * TileSize * TileSize);
        const int Cards = 3, Verts = Cards * 6, Corners = Cards * 12;
        const int BuildsPerFrame = 5;

        /// <summary>Share of the clumps to draw (Quality).</summary>
        public static float Density = 1f;

        sealed class Tile
        {
            public Vector2Int At; public GameObject Go; public Mesh Mesh;
            public int Tried, Clumps, Drawn; // clumps placed for, standing, and drawn
        }

        Transform cam;
        Material mat;
        readonly Dictionary<Vector2Int, Tile> tiles = new Dictionary<Vector2Int, Tile>();
        readonly Stack<Tile> spare = new Stack<Tile>();
        readonly List<Vector2Int> gone = new List<Vector2Int>();
        readonly List<(float dist, Vector2Int at)> wanted = new List<(float, Vector2Int)>();
        readonly List<Vector3> pos = new List<Vector3>(NearClumps * Verts);
        readonly List<Vector4> uvs = new List<Vector4>(NearClumps * Verts);
        static ushort[] indices;
        Vector2 lastAt = new Vector2(float.MaxValue, 0f);
        float lastDensity;
        bool building;

        public static Grass Create(Transform parent, Transform camera)
        {
            var go = new GameObject("Grass");
            go.transform.SetParent(parent, false);
            var g = go.AddComponent<Grass>();
            g.cam = camera;
            g.mat = Resources.Load<Material>("Materials/Grass");
            return g;
        }

        void LateUpdate() => Refresh(false);

        /// <summary>Brings every tile up to date at once (the feel capture, which has no frames).</summary>
        public void Draw() => Refresh(true);

        void Refresh(bool all)
        {
            if (cam == null || mat == null) return;
            var at = new Vector2(cam.position.x, cam.position.z);
            float moved = Vector2.Distance(at, lastAt);
            if (moved < 0.5f && !building && Density == lastDensity) return;
            all |= moved > 2f * TileSize; // the start, or a jump
            lastAt = at; lastDensity = Density;

            gone.Clear();
            foreach (var t in tiles.Values)
                if (Distance(t.At, at) > FarR + 2f * TileSize) gone.Add(t.At);
            foreach (var k in gone) { var t = tiles[k]; tiles.Remove(k); t.Go.SetActive(false); spare.Push(t); }

            wanted.Clear();
            int r = Mathf.CeilToInt(FarR / TileSize) + 1;
            int ci = Mathf.FloorToInt(at.x / TileSize), cj = Mathf.FloorToInt(at.y / TileSize);
            for (int j = cj - r; j <= cj + r; j++)
            for (int i = ci - r; i <= ci + r; i++)
            {
                var key = new Vector2Int(i, j);
                float dist = Distance(key, at);
                if (dist > FarR + TileSize) continue;
                bool have = tiles.TryGetValue(key, out var t);
                if (!have || (t.Tried < NearClumps && dist < ThinR + TileSize)) wanted.Add((have ? dist : dist - 100f, key)); // bare ground first
                if (have) Thin(t, dist);
            }
            wanted.Sort((a, b) => a.dist.CompareTo(b.dist));
            int n = all ? wanted.Count : Mathf.Min(BuildsPerFrame, wanted.Count);
            for (int k = 0; k < n; k++)
            {
                float dist = Distance(wanted[k].at, at);
                Thin(Build(wanted[k].at, dist < ThinR + TileSize ? NearClumps : FarClumps), dist);
            }
            building = n < wanted.Count;
        }

        static float Distance(Vector2Int tile, Vector2 at) => Vector2.Distance(new Vector2(tile.x + 0.5f, tile.y + 0.5f) * TileSize, at);

        static void Thin(Tile t, float dist)
        {
            float near = Mathf.InverseLerp(ThinR, FullR, dist);
            float density = Mathf.Lerp(FarDensity, NearDensity, near * near * (3f - 2f * near)) * Density;
            float share = Mathf.Clamp01(density * TileSize * TileSize / t.Tried);
            int draw = Mathf.CeilToInt(t.Clumps * Mathf.Ceil(share * 25f) / 25f);
            if (draw == t.Drawn) return;
            t.Drawn = draw;
            t.Go.SetActive(draw > 0);
            t.Mesh.SetSubMesh(0, new SubMeshDescriptor(0, draw * Corners) { vertexCount = draw * Verts, bounds = t.Mesh.bounds },
                MeshUpdateFlags.DontRecalculateBounds | MeshUpdateFlags.DontValidateIndices | MeshUpdateFlags.DontNotifyMeshUsers);
        }

        Tile Build(Vector2Int key, int tries)
        {
            if (!tiles.TryGetValue(key, out var t))
            {
                t = spare.Count > 0 ? spare.Pop() : NewTile();
                tiles[key] = t; t.At = key;
                t.Go.transform.position = new Vector3(key.x * TileSize, 0f, key.y * TileSize);
            }
            pos.Clear(); uvs.Clear();
            uint seed = ((uint)(key.x * 73856093) ^ (uint)(key.y * 19349663)) | 1u;
            float ox = Rand(ref seed), oz = Rand(ref seed);
            for (int k = 0; k < tries; k++)
            {
                // Evenly spread at any count (the R2 sequence), then knocked about so no line shows.
                float lx = (1f + ox + k * 0.7548777f + (Rand(ref seed) - 0.5f) * 0.075f) % 1f * TileSize, lz = (1f + oz + k * 0.5698403f + (Rand(ref seed) - 0.5f) * 0.075f) % 1f * TileSize;
                float x = key.x * TileSize + lx, z = key.y * TileSize + lz;
                float yaw = Rand(ref seed) * Mathf.PI * 2f, hRand = Rand(ref seed), wRand = Rand(ref seed);
                if (SheepShape.Skin(x, z) > 0.02f) continue;                // no grass under the sheep
                float toHoof = Vector2.Distance(new Vector2(x, z), SheepShape.LeftHoof);
                if (toHoof < SheepShape.HoofRadius ? UnderHoof(x, z) : SheepShape.RegionAt(x, z) != SheepShape.Region.None) continue; // nor under wool or hoof
                float chin = HeadGround.Distance(x, z, out var away);
                if (chin < 0.1f) continue;                                  // nor under the head
                if (Land.Water(x, z) > 0.03f) continue;                      // nor in the water
                float lane = Land.FromLane(x, z);
                if (lane < 1.6f && (lane > 0.4f || wRand < 0.5f)) continue;  // nor in the ruts, and little between them
                float mud = Mud(x, z);
                if (mud > 0.5f && wRand < mud) continue;                     // trodden ground
                float h = Mathf.Lerp(0.15f, 0.36f, hRand * hRand);
                // Taller tufts where the mower and the sheep can't reach: by the hoof.
                if (toHoof < 6f) h *= 1.4f;
                float half = (0.30f + 0.18f * wRand) * 0.5f;
                float bent = Mathf.Clamp01(1f - chin / 2.2f);               // pressed outward by the weight of the head
                for (int q = 0; q < Cards; q++)
                {
                    // Round the root like the sides of a triangle, each leaning out by its own amount.
                    float a = q * Mathf.PI * 2f / Cards - yaw + (Rand(ref seed) - 0.5f) * 0.7f, tall = h * (0.8f + 0.4f * Rand(ref seed));
                    float ux = Mathf.Cos(a), uz = Mathf.Sin(a), nx = -uz, nz = ux; // along the card, and outward
                    float lean = tall * (0.25f + 0.55f * Rand(ref seed)); tall *= 1f - 0.5f * bent;
                    for (int e = 0; e < 3; e++)
                    {
                        float v = e * 0.5f, off = 0.03f + lean * v * v, y = tall * v * (1f - 0.12f * v);
                        float push = h * 1.3f * bent * v, cx = lx + nx * off + away.x * push, cz = lz + nz * off + away.y * push;
                        pos.Add(new Vector3(cx - ux * half, y, cz - uz * half)); uvs.Add(new Vector4(q * 2f, v, lx, lz));
                        pos.Add(new Vector3(cx + ux * half, y, cz + uz * half)); uvs.Add(new Vector4(q * 2f + 1f, v, lx, lz));
                    }
                }
            }
            t.Tried = tries; t.Clumps = pos.Count / Verts; t.Drawn = -1;
            t.Mesh.Clear();
            t.Mesh.SetVertices(pos);
            t.Mesh.SetUVs(0, uvs);
            t.Mesh.SetIndices(Indices(), 0, t.Clumps * Corners, MeshTopology.Triangles, 0, false);
            // The shader stands the tufts on the ground (_LandMap); the box must hold them there.
            float lo = float.MaxValue, hi = float.MinValue;
            for (int c = 0; c < 9; c++) { float g = Land.Height((key.x + c % 3 * 0.5f) * TileSize, (key.y + c / 3 * 0.5f) * TileSize); lo = Mathf.Min(lo, g); hi = Mathf.Max(hi, g); }
            t.Mesh.bounds = new Bounds(new Vector3(TileSize * 0.5f, (lo + hi) * 0.5f + 0.5f, TileSize * 0.5f), new Vector3(TileSize + 1.4f, hi - lo + 1.6f, TileSize + 1.4f));
            return t;
        }

        Tile NewTile()
        {
            var t = new Tile { Go = new GameObject("Tile"), Mesh = new Mesh { name = "GrassTile", hideFlags = HideFlags.DontSave } };
            t.Go.transform.SetParent(transform, false);
            t.Go.AddComponent<MeshFilter>().sharedMesh = t.Mesh;
            var r = t.Go.AddComponent<MeshRenderer>();
            r.sharedMaterial = mat;
            r.shadowCastingMode = ShadowCastingMode.Off;
            r.lightProbeUsage = LightProbeUsage.Off;
            r.reflectionProbeUsage = ReflectionProbeUsage.Off;
            return t;
        }

        /// <summary>Four triangles for each card: the same list for every tile.</summary>
        static ushort[] Indices()
        {
            if (indices != null) return indices;
            indices = new ushort[NearClumps * Corners];
            for (int q = 0, i = 0; q < NearClumps * Cards; q++)
                for (int e = 0; e < 2; e++)
                {
                    int b = q * 6 + e * 2;
                    foreach (int c in new[] { 0, 2, 1, 1, 2, 3 }) indices[i++] = (ushort)(b + c);
                }
            return indices;
        }

        /// <summary>The ground the two claws stand on (tools/blender/hoof.py): 5.2 by 4 m, turned 6 degrees.</summary>
        static bool UnderHoof(float x, float z)
        {
            float dx = x - 112.4f, dz = z - 45f, along = dx * 0.9945f + dz * 0.1045f, across = Mathf.Abs(dz * 0.9945f - dx * 0.1045f);
            return along > -0.6f && along < 5.4f && across < Mathf.Lerp(2.3f, 1.3f, Mathf.Clamp01((along - 3f) / 2.4f));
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

        void OnDestroy()
        {
            foreach (var t in tiles.Values) Free(t.Mesh);
            foreach (var t in spare) Free(t.Mesh);
        }

        static void Free(Object o)
        {
            if (Application.isPlaying) Destroy(o); else DestroyImmediate(o);
        }
    }
}

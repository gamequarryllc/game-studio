using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>
    /// What stands on the land (tools/blender/scenery.py): the wall, hedge, fence and gate that are the
    /// edge of the farm, the lane's bridge, limestone, gorse, brambles, the plants of brook and pond,
    /// and the walled fields on the hills beyond. Built once: every model is bent or set down onto
    /// Land.Height and merged into squares of land, each with a near and a cheap far version, so the
    /// whole farm is a few dozen draw calls and nothing runs per frame.
    /// </summary>
    public static class Scenery
    {
        [StructLayout(LayoutKind.Sequential)]
        struct Vertex { public Vector3 P, N; public Color32 C; }

        sealed class Model { public Vertex[] V; public int[] T; }

        /// <summary>A mesh in the making.</summary>
        sealed class Heap
        {
            public Vertex[] V = Array.Empty<Vertex>(); public int[] T = Array.Empty<int>(); public int Nv, Nt;

            /// <summary>Makes room for a model and copies its triangles; its vertices go from the number returned.</summary>
            public int Take(Model m)
            {
                if (Nv + m.V.Length > V.Length) Array.Resize(ref V, Mathf.Max(1024, (Nv + m.V.Length) * 2));
                if (Nt + m.T.Length > T.Length) Array.Resize(ref T, Mathf.Max(3072, (Nt + m.T.Length) * 2));
                for (int i = 0; i < m.T.Length; i++) T[Nt + i] = m.T[i] + Nv;
                int first = Nv; Nv += m.V.Length; Nt += m.T.Length;
                return first;
            }

            static readonly VertexAttributeDescriptor[] Layout =
            {
                new VertexAttributeDescriptor(VertexAttribute.Position), new VertexAttributeDescriptor(VertexAttribute.Normal),
                new VertexAttributeDescriptor(VertexAttribute.Color, VertexAttributeFormat.UNorm8, 4),
            };

            public Mesh Mesh(string name, bool keep = false)
            {
                var mesh = new Mesh { name = name };
                const MeshUpdateFlags quiet = MeshUpdateFlags.DontValidateIndices | MeshUpdateFlags.DontRecalculateBounds | MeshUpdateFlags.DontNotifyMeshUsers;
                mesh.SetVertexBufferParams(Nv, Layout); mesh.SetVertexBufferData(V, 0, 0, Nv, 0, quiet);
                mesh.SetIndexBufferParams(Nt, IndexFormat.UInt32); mesh.SetIndexBufferData(T, 0, 0, Nt, quiet);
                Vector3 lo = Vector3.one * 1e9f, hi = -lo;
                for (int i = 0; i < Nv; i++) { lo = Vector3.Min(lo, V[i].P); hi = Vector3.Max(hi, V[i].P); }
                var box = new Bounds(); box.SetMinMax(lo - Vector3.one * 0.2f, hi + Vector3.one * 0.2f); // the wind moves the leaves
                mesh.subMeshCount = 1; mesh.SetSubMesh(0, new SubMeshDescriptor(0, Nt) { bounds = box, vertexCount = Nv }, quiet); mesh.bounds = box;
                if (!keep && !Application.isEditor) mesh.UploadMeshData(true); // the phone needs no second copy
                return mesh;
            }
        }

        /// <summary>A model and where it goes: set down at a spot, or bent along a line.</summary>
        struct Thing
        {
            public string Name; public float X, Z, Turn, Scale; public bool Drape; public float Level;
            public Track Line; public float From, Stretch, Side;
        }

        /// <summary>One square of land: solid and leafy things, as seen from near and from far.</summary>
        sealed class Square
        {
            public readonly List<Thing> Things = new List<Thing>();
            public readonly Heap Solid = new Heap(), Leaf = new Heap(), FarSolid = new Heap(), FarLeaf = new Heap();

            /// <summary>Well outside the farm: only ever seen from afar, so there is one version and no change-over.</summary>
            public bool Outer;

            public void Fill()
            {
                if (Outer) { Fill("~", Solid); Fill("+~", Leaf); return; }
                Fill("", Solid); Fill("+", Leaf); Fill("~", FarSolid); Fill("+~", FarLeaf);
            }

            void Fill(string version, Heap to)
            {
                // Counted first, so the arrays are made once and just big enough.
                int nv = 0, nt = 0; var each = new Model[Things.Count];
                for (int i = 0; i < each.Length; i++)
                {
                    var m = each[i] = Find(Things[i].Name + version);
                    if (m != null) { nv += m.V.Length; nt += m.T.Length; }
                }
                to.V = new Vertex[nv]; to.T = new int[nt];
                for (int i = 0; i < each.Length; i++) Lay(Things[i], each[i], to);
            }
        }

        public const float NearTo = 62f; // metres from the middle of a square to where its far version takes over
        const float SquareSize = 36f, OuterSquare = 150f, FieldSquare = 230f;
        static Dictionary<string, Model> models;
        static Dictionary<(int, int), Square> squares, outer;
        static Dictionary<(int, int), Heap> fields;
        static Heap bumps; // what a walker can run into, in its cheap version

        // ---- the models ----

        static Dictionary<string, Model> Read()
        {
            var asset = Resources.Load<TextAsset>("Models/Scenery");
            var all = new Dictionary<string, Model>();
            if (asset == null) { Debug.LogWarning("Shear Size: model Scenery missing"); return all; }
            var b = asset.bytes; int o = 4;
            for (int k = BitConverter.ToInt32(b, 0); k > 0; k--)
            {
                string name = Encoding.ASCII.GetString(b, o, 16).TrimEnd('\0'); int nv = BitConverter.ToInt32(b, o + 16), nt = BitConverter.ToInt32(b, o + 20); o += 24;
                var m = new Model { V = new Vertex[nv], T = new int[nt] };
                MemoryMarshal.Cast<byte, Vertex>(new ReadOnlySpan<byte>(b, o, nv * 28)).CopyTo(m.V); o += nv * 28;
                Buffer.BlockCopy(b, o, m.T, 0, nt * 4); o += nt * 4;
                all[name] = m;
            }
            return all;
        }

        static Model Find(string name) => models.TryGetValue(name, out var m) ? m : null;

        static Square At(float x, float z, bool outside = false)
        {
            var all = outside ? outer : squares; float size = outside ? OuterSquare : SquareSize;
            var key = (Mathf.FloorToInt(x / size), Mathf.FloorToInt(z / size));
            if (!all.TryGetValue(key, out var s)) all[key] = s = new Square { Outer = outside };
            return s;
        }

        // ---- setting things down ----

        /// <summary>
        /// Puts a model on the ground, draped: each corner as high above its own spot of ground as it was
        /// modelled above the flat, so a rock's bedding follows the slope and nothing hangs in the air.
        /// Trees stand straight, and what floats or spans has a level of its own.
        /// </summary>
        static void Put(string name, float x, float z, float turn, float scale = 1f, bool drape = true, bool solid = false, float level = 0f)
        {
            // What stands well outside the farm is only ever seen from inside it; grass out there not at all.
            bool inside = Land.Inside(x, z, out float away, out _), outside = !inside && away > 45f;
            if (outside && Find(name + "~") == null && Find(name + "+~") == null) return;
            var t = new Thing { Name = name, X = x, Z = z, Turn = turn, Scale = scale, Drape = drape, Level = drape || level != 0f ? level : Land.Height(x, z) };
            At(x, z, outside).Things.Add(t); Placed.Add((name, new Vector2(x, z), scale));
            if (solid && (inside || away < 2f)) Lay(t, Find(name + "~") ?? Find(name + "+~"), bumps);
        }

        /// <summary>Everything set down one by one, for the tests.</summary>
        public static readonly List<(string name, Vector2 at, float scale)> Placed = new List<(string, Vector2, float)>();

        static void Lay(in Thing t, Model m, Heap to)
        {
            if (m == null) return;
            int o = to.Take(m); var src = m.V; var dst = to.V;
            if (t.Line != null) { Along(t, src, dst, o); return; }
            float c = Mathf.Cos(t.Turn), s = Mathf.Sin(t.Turn);
            for (int i = 0; i < src.Length; i++)
            {
                var v = src[i]; float x = t.X + (v.P.x * c - v.P.z * s) * t.Scale, z = t.Z + (v.P.x * s + v.P.z * c) * t.Scale;
                dst[o + i].P = new Vector3(x, (t.Drape ? Land.Height(x, z) + t.Level : t.Level) + v.P.y * t.Scale, z);
                dst[o + i].N = new Vector3(v.N.x * c - v.N.z * s, v.N.y, v.N.x * s + v.N.z * c);
                dst[o + i].C = v.C;
            }
        }

        /// <summary>A line on the land with its length, to run modules along.</summary>
        sealed class Track
        {
            readonly Vector2[] p, n; readonly float[] at;
            public readonly float Length;

            public Track(Vector2[] line)
            {
                p = line; at = new float[p.Length]; n = new Vector2[p.Length];
                for (int i = 1; i < p.Length; i++) at[i] = at[i - 1] + (p[i] - p[i - 1]).magnitude;
                Length = at[p.Length - 1];
                for (int i = 0; i < p.Length; i++)
                {
                    var d = (p[Mathf.Min(i + 1, p.Length - 1)] - p[Mathf.Max(i - 1, 0)]).normalized;
                    n[i] = new Vector2(-d.y, d.x);
                }
            }

            /// <summary>The spot s metres along, and which way is left of it (into the farm). Runs on straight past either end.</summary>
            public void Spot(float s, out Vector2 spot, out Vector2 left)
            {
                int k = Array.BinarySearch(at, s); if (k < 0) k = ~k - 1; k = Mathf.Clamp(k, 0, p.Length - 2);
                float t = (s - at[k]) / Mathf.Max(1e-4f, at[k + 1] - at[k]);
                spot = Vector2.LerpUnclamped(p[k], p[k + 1], t); left = Vector2.Lerp(n[k], n[k + 1], t).normalized;
            }
        }

        /// <summary>
        /// A 4 m module along a line from s0, `side` metres to its left. Its foot follows the grass on
        /// either side, its top the middle line, so a wall on a slope stands upright.
        /// </summary>
        static void Bend(string name, Track line, float s0, float stretch, float side, bool cheap = false)
        {
            line.Spot(s0 + 2f * stretch, out var middle, out _);
            At(middle.x, middle.y, cheap).Things.Add(new Thing { Name = name, Line = line, From = s0, Stretch = stretch, Side = side });
        }

        static void Along(in Thing t, Vertex[] src, Vertex[] dst, int o)
        {
            // Every 25 cm along the module: where the line is, which way is left, and the ground right, under and left of it.
            const int Steps = 18; const float Step = 0.25f, Before = 0.25f, Aside = 0.6f;
            Span<Vector2> mid = stackalloc Vector2[Steps + 1], left = stackalloc Vector2[Steps + 1]; Span<Vector3> ground = stackalloc Vector3[Steps + 1];
            for (int i = 0; i <= Steps; i++)
            {
                t.Line.Spot(t.From + (i * Step - Before) * t.Stretch, out var p, out var n); p += n * t.Side; mid[i] = p; left[i] = n;
                ground[i] = new Vector3(Land.Height(p.x - n.x * Aside, p.y - n.y * Aside), Land.Height(p.x, p.y), Land.Height(p.x + n.x * Aside, p.y + n.y * Aside));
            }
            for (int i = 0; i < src.Length; i++)
            {
                var v = src[i]; float f = Mathf.Clamp((v.P.x + Before) / Step, 0f, Steps - 0.001f); int a = (int)f; f -= a;
                var n = left[a] + (left[a + 1] - left[a]) * f; var q = mid[a] + (mid[a + 1] - mid[a]) * f + n * v.P.z;
                var g = ground[a] + (ground[a + 1] - ground[a]) * f; float w = Mathf.Clamp(v.P.z / Aside, -1f, 1f);
                float own = w < 0f ? g.y + (g.x - g.y) * -w : g.y + (g.z - g.y) * w;
                dst[o + i].P = new Vector3(q.x, Mathf.Lerp(own, g.y, v.P.y * 1.6f) + v.P.y, q.y);
                dst[o + i].N = new Vector3(n.y * v.N.x + n.x * v.N.z, v.N.y, -n.x * v.N.x + n.y * v.N.z);
                dst[o + i].C = v.C;
            }
        }

        // ---- the edge of the farm ----

        public const float HedgeOut = -0.20f, FenceIn = 0.20f; // so that all of them end where Solids stops you

        static void Edges()
        {
            foreach (var (kind, line) in Land.Edges)
            {
                var track = new Track(line);
                if (kind == Land.Edge.Gate) { Bend("gate", track, 0f, track.Length / 3.8f, FenceIn); continue; }
                int n = Mathf.RoundToInt(track.Length / 4f); float long_ = track.Length / n, k4 = long_ / 4f;
                for (int i = 0; i < n; i++)
                {
                    // Not one after the other, or the eye finds the repeat.
                    int pick = (int)(Hash(i, (int)kind) * 97f);
                    switch (kind)
                    {
                        case Land.Edge.Wall: Bend("wall" + pick % 4, track, i * long_, k4, 0f); break;
                        case Land.Edge.Hedge: Bend("hedge" + pick % 3, track, i * long_, k4, HedgeOut); break;
                        default: Bend("fence" + pick % 2, track, i * long_, k4, FenceIn); break;
                    }
                }
                if (kind == Land.Edge.Wall)
                { Pillar(track, 0f); Pillar(track, track.Length); }
            }
        }

        static void Pillar(Track track, float s) { track.Spot(s, out var p, out var n); Put("wallend", p.x, p.y, Mathf.Atan2(-n.x, n.y)); }

        static float Hash(int a, int b) { uint h = (uint)(a * 374761393 + b * 668265263); h = (h ^ (h >> 13)) * 1274126177u; return ((h ^ (h >> 16)) & 0xffffff) / 16777216f; }

        // ---- the bridge ----

        static void Bridge()
        {
            float x = Land.BrookX(Land.BridgeZ);
            Put("bridge", x, Land.BridgeZ, 0f, drape: false, level: (Land.Height(x - 6.9f, Land.BridgeZ) + Land.Height(x + 6.9f, Land.BridgeZ)) * 0.5f);
        }

        // ---- fields on the hills ----

        /// <summary>Boundary walls over the hills, as the Dales have them. x, z; the ends that touch the farm start just outside its edge.</summary>
        static readonly float[][] FieldWalls =
        {
            new[] { -62f, 122f, -70f, 165f, -78f, 215f, -66f, 275f, -60f, 335f }, new[] { 62f, 125f, 66f, 165f, 78f, 212f, 70f, 270f, 58f, 330f },
            new[] { -128f, 104f, -175f, 150f, -238f, 210f, -300f, 262f, -350f, 330f }, new[] { -238f, 210f, -160f, 219f, -78f, 215f, 0f, 205f, 78f, 212f, 130f, 224f, 168f, 226f },
            new[] { -350f, 330f, -255f, 352f, -160f, 338f, -60f, 335f, 58f, 330f, 140f, 340f, 164f, 290f, 168f, 226f }, new[] { -126f, 34f, -170f, 42f, -222f, 55f, -280f, 46f, -350f, 38f },
            new[] { -130f, -48f, -175f, -52f, -232f, -62f, -290f, -58f, -355f, -44f }, new[] { -238f, 210f, -232f, 130f, -222f, 55f, -230f, 0f, -232f, -62f, -226f, -120f, -230f, -172f },
            new[] { -350f, 330f, -362f, 190f, -350f, 38f, -355f, -44f, -330f, -160f, -262f, -290f, -150f, -325f, -52f, -330f, 70f, -335f, 150f, -318f, 158f, -250f, 160f, -180f },
            new[] { -42f, -99f, -48f, -140f, -56f, -190f, -48f, -250f, -52f, -330f }, new[] { 72f, -98f, 76f, -140f, 82f, -192f, 72f, -260f, 70f, -335f },
            new[] { -262f, -290f, -240f, -230f, -230f, -172f }, new[] { -230f, -172f, -140f, -184f, -56f, -190f, 12f, -184f, 82f, -192f, 160f, -180f }, new[] { 206f, 14f, 245f, 12f, 292f, 8f, 340f, 18f, 395f, 22f },
            new[] { 210f, -72f, 250f, -80f, 300f, -86f, 350f, -76f, 400f, -72f }, new[] { 286f, 82f, 292f, 8f, 296f, -40f, 300f, -86f, 292f, -150f, 290f, -210f },
            new[] { 210f, -196f, 250f, -204f, 290f, -210f, 360f, -190f, 408f, -140f, 400f, -72f, 402f, -20f, 395f, 22f, 398f, 80f, 394f, 134f },
            new[] { 268f, 108f, 276f, 150f, 282f, 205f, 272f, 262f, 270f, 330f }, new[] { 212f, 190f, 245f, 200f, 282f, 205f, 330f, 214f, 386f, 208f, 390f, 158f },
        };

        static void Fields()
        {
            for (int w = 0; w < FieldWalls.Length; w++)
            {
                var raw = FieldWalls[w]; var pts = new Vector2[raw.Length / 2];
                for (int i = 0; i < pts.Length; i++) pts[i] = new Vector2(raw[i * 2], raw[i * 2 + 1]);
                var line = Land.Smooth(pts); var track = new Track(line);
                Land.Inside(pts[0].x, pts[0].y, out float touch, out _); bool fromEdge = touch < 40f;
                float s = 0f;
                if (fromEdge) Pillar(track, 0f);
                if (fromEdge) for (int i = 0; i < 24; i++, s += 4f) Bend("wall" + (int)(Hash(i, w) * 3.99f), track, s, 1f, 0f, cheap: i > 2);
                // Further off a ribbon: two faces and a top, every couple of metres its own shade.
                Heap to = null; const float step = 2.6f; int last = -1;
                for (int i = 0; s < track.Length + step; i++, s += step)
                {
                    track.Spot(Mathf.Min(s, track.Length), out var p, out var n);
                    var key = (Mathf.FloorToInt(p.x / FieldSquare), Mathf.FloorToInt(p.y / FieldSquare));
                    if (!fields.TryGetValue(key, out var heap)) fields[key] = heap = new Heap();
                    if (heap != to) { last = -1; if (to != null) { s -= step; track.Spot(s, out p, out n); } to = heap; } // the squares share the post between them
                    last = Rung(heap, p, n, last, Hash(i, w * 7 + 3));
                }
            }
        }

        static readonly Model rung = new Model { V = new Vertex[6], T = new int[0] };

        static int Rung(Heap to, Vector2 p, Vector2 n, int last, float shade)
        {
            int o = to.Take(rung); float y = Land.Height(p.x, p.y), top = 1.25f + 0.22f * shade;
            for (int k = 0; k < 6; k++)
            {
                float z = k < 2 ? 0.36f : k == 2 ? 0.2f : k == 3 ? -0.2f : -0.36f, up = k == 0 || k == 5 ? -0.5f : k == 1 || k == 4 ? 0.45f : top; // foot, waist and top of either face
                var q = p + n * z; float s = (k == 2 || k == 3 ? 1.02f : k == 0 || k == 5 ? 0.55f : 0.74f) * (0.88f + 0.2f * Mathf.Repeat(shade * 7.3f + k * 0.37f, 1f));
                to.V[o + k].P = new Vector3(q.x, y + up, q.y); to.V[o + k].N = new Vector3(n.x * z * 3f, k == 2 || k == 3 ? 0.7f : 0.15f, n.y * z * 3f).normalized;
                to.V[o + k].C = new Color32((byte)(128 * s), (byte)(129 * s), (byte)(121 * s), 20);
            }
            if (last < 0) return o;
            if (to.Nt + 30 > to.T.Length) Array.Resize(ref to.T, Mathf.Max(3072, to.T.Length * 2));
            for (int k = 0; k < 5; k++)
            {
                int a = last + k, b = o + k; var t = to.T; int j = to.Nt; to.Nt += 6;
                t[j] = a; t[j + 1] = a + 1; t[j + 2] = b; t[j + 3] = b; t[j + 4] = a + 1; t[j + 5] = b + 1;
            }
            return o;
        }

        // ---- things that grew or lie where they please ----

        static System.Random rng;
        static float Rnd(float lo, float hi) => lo + (hi - lo) * (float)rng.NextDouble();

        /// <summary>
        /// May something this wide stand here? Not on the level ground you play on, the lane, in the
        /// water or against the edge, and never where it would close the way round the sheep.
        /// </summary>
        public static bool Free(float x, float z, float radius)
        {
            if (Land.FromLevel(x, z) < 6f + radius || Land.FromLane(x, z) < 3f + radius || Mathf.Abs(x - Land.BrookX(z)) < 7f) return false;
            float px = (x - Land.Pond.x) / (Land.PondSize.x + radius), pz = (z - Land.Pond.y) / (Land.PondSize.y + radius);
            return px * px + pz * pz > 1.7f && Land.Inside(x, z, out float d, out _) && d > 0.9f + radius;
        }

        static readonly List<Vector3> taken = new List<Vector3>(); // x, z, radius of what is there already

        static bool Claim(float x, float z, float radius)
        {
            foreach (var t in taken) { float dx = t.x - x, dz = t.y - z, r = t.z + radius; if (dx * dx + dz * dz < r * r) return false; }
            taken.Add(new Vector3(x, z, radius));
            return true;
        }

        /// <summary>One thing if there is room for it.</summary>
        static bool Drop(string name, float x, float z, float radius, float scale, bool solid)
        {
            if (!Free(x, z, radius) || !Claim(x, z, radius * 0.8f)) return false;
            Put(name, x, z, Rnd(0f, 6.283f), scale, solid: solid);
            return true;
        }

        static void Rocks()
        {
            Put("tor", -116f, 60f, 0.5f, solid: true); taken.Add(new Vector3(-116f, 60f, 4.6f));
            Put("ledge", 92f, -90f, 0.2f, solid: true); taken.Add(new Vector3(92f, -90f, 3.2f));
            foreach (var (x, z, turn, name) in new[] { (-109f, -52f, 1.3f, "ledge"), (-117f, -8f, 0.4f, "clints"), (168f, 24f, 1.9f, "clints"), (30f, -87f, 2.9f, "clints") })
                if (Free(x, z, 2.6f)) { Put(name, x, z, turn, solid: name == "ledge"); taken.Add(new Vector3(x, z, 3.2f)); }
            // Blocks that have come away from the outcrops, thinning out down the slope.
            foreach (var (cx, cz, reach, count) in new[] { (-116f, 60f, 15f, 16), (92f, -90f, 13f, 12), (-109f, -52f, 11f, 9), (-117f, -8f, 10f, 7), (168f, 24f, 9f, 6), (30f, -87f, 10f, 7), (166f, 96f, 14f, 6), (-60f, -90f, 14f, 6) })
                for (int k = 0; k < count; k++)
                {
                    float a = Rnd(0f, 6.283f), d = 3f + reach * Rnd(0f, 1f) * Rnd(0.4f, 1f), s = Rnd(0.45f, 1.15f);
                    float x = cx + Mathf.Cos(a) * d, z = cz + Mathf.Sin(a) * d;
                    if (Drop("boulder" + rng.Next(4), x, z, 0.75f * s, s, true) && Rnd(0f, 1f) < 0.45f) Drop(Rnd(0f, 1f) < 0.5f ? "fern" : "rough", x + Mathf.Cos(a) * s, z + Mathf.Sin(a) * s, 0.2f, Rnd(0.7f, 1f), false);
                }
            foreach (var (x, z) in new[] { (-119.2f, 56.8f), (-112.3f, 62.4f), (-114f, 56.4f), (-119.6f, 62.2f), (89.4f, -88f), (94.8f, -91.6f) }) Put(Rnd(0f, 1f) < 0.6f ? "fern" : "rough", x, z, Rnd(0f, 6f), Rnd(0.8f, 1.1f));
        }

        static void Bushes()
        {
            // Gorse grows in drifts on the thin soil of the slopes, biggest in the middle.
            foreach (var (cx, cz, reach, count) in new[] { (-108f, 40f, 8f, 8), (-118f, 82f, 9f, 9), (-112f, 20f, 7f, 5), (-116f, -30f, 9f, 9), (-104f, -78f, 9f, 8), (-70f, -88f, 9f, 6), (-20f, -90f, 8f, 5), (58f, -86f, 9f, 7), (104f, -86f, 9f, 7), (128f, -84f, 7f, 4), (170f, -20f, 8f, 6), (168f, 40f, 7f, 5), (160f, 104f, 10f, 9), (120f, 112f, 8f, 5), (20f, 117f, 6f, 3), (-60f, 116f, 6f, 4) })
                for (int k = 0; k < count; k++)
                {
                    float a = Rnd(0f, 6.283f), t = Rnd(0f, 1f), d = reach * t, s = Rnd(0.8f, 1.15f); int size = t < 0.45f ? 2 : t < 0.75f ? 1 : 0;
                    Drop("gorse" + size, cx + Mathf.Cos(a) * d, cz + Mathf.Sin(a) * d * 0.7f, (0.5f + 0.4f * size) * s, s, size > 0);
                }
            foreach (var (cx, cz) in new[] { (-120f, 70f), (-117f, 2f), (-122f, -62f), (-88f, -93f), (0f, -93f), (76f, -93f), (142f, -88f), (174f, -44f), (176f, 88f), (138f, 117f), (84f, 119f), (-88f, 113f) })
                for (int k = 0; k < 3; k++) Drop("bramble" + rng.Next(2), cx + Rnd(-3.5f, 3.5f), cz + Rnd(-3.5f, 3.5f), 1.2f, Rnd(0.8f, 1.1f), false);
            if (Free(149f, 96f, 2f)) { Put("log", 149f, 96f, 0.5f, solid: true); taken.Add(new Vector3(149f, 96f, 2.2f)); }
            for (int k = 0, n = 0; k < 900 && n < 170; k++)
            {
                float x = Rnd(-126f, 180f), z = Rnd(-98f, 122f);
                // Long grass, ferns and flowers where the mower never went: near the edge and on the steeper banks.
                Land.Inside(x, z, out float d, out _); float slope = 1f - Land.Normal(x, z).y;
                if (Rnd(0f, 1f) > Mathf.Clamp01(1.2f - d / 14f) + slope * 9f) continue;
                float r = Rnd(0f, 1f);
                if (Drop(r < 0.50f ? "rough" : r < 0.80f ? "fern" : r < 0.84f ? "foxglove" : "parsley", x, z, 0.35f, Rnd(0.75f, 1.15f), false)) n++;
            }
        }

        static void Water()
        {
            // Reeds stand with their feet in the shallows, in beds with open shore between them.
            for (int k = 0; k < 54; k++)
            {
                float a = k / 54f * 6.283f; if (Mathf.PerlinNoise(k * 0.27f + 4f, 9f) < 0.47f) continue;
                Vector2 way = new Vector2(Mathf.Cos(a) * Land.PondSize.x, Mathf.Sin(a) * Land.PondSize.y); float t = 0.6f;
                while (t < 1.4f && Land.Water(Land.Pond.x + way.x * t, Land.Pond.y + way.y * t) > 0.14f) t += 0.01f;
                var p = Land.Pond + way * (t - Rnd(0f, 0.10f)); Put("reeds" + rng.Next(3), p.x, p.y, a + 1.571f, Rnd(0.8f, 1.1f));
            }
            foreach (var (x, z, turn) in new[] { (149f, -64f, 0.4f), (152.5f, -65.6f, 2.2f), (163f, -57f, 1.2f), (160.5f, -54.6f, 3.6f), (150f, -56f, 5f) }) Put("lilies", x, z, turn, drape: false, level: Land.PondLevel);
            for (int k = 0; k < 9; k++) { float a = Rnd(0f, 6.283f); Put("stones", Land.Pond.x + Mathf.Cos(a) * Land.PondSize.x * 1.06f, Land.Pond.y + Mathf.Sin(a) * Land.PondSize.y * 1.06f, Rnd(0f, 6f), Rnd(0.8f, 1.2f)); }
            // Boulders in the stream, in twos and threes, each trailing broken water.
            for (float z = -146f; z < 190f; z += Rnd(4f, 9f))
                for (int k = rng.Next(1, 4); k > 0; k--)
                {
                    float at = z + Rnd(-1.6f, 1.6f), x = Land.BrookX(at) + Rnd(-2.4f, 2.4f);
                    if (Mathf.Abs(at - Land.BridgeZ) < 7f) continue;
                    // They sit on the bed, a third of the way into it, whatever shows above the water.
                    int which = rng.Next(3); float size = Rnd(0.75f, 1.35f), tall = which == 1 ? 0.52f : 0.85f;
                    Put("boulder" + which, x, at, Rnd(0f, 6f), size, drape: false, level: Land.Height(x, at) + 0.18f * tall * size);
                }
            // Cobbles on the bends, rushes and flags on the banks, both sides.
            for (float z = -150f; z < 190f; z += Rnd(1.6f, 3.6f))
            {
                float side = Rnd(0f, 1f) < 0.6f ? -1f : 1f, r = Rnd(0f, 1f), edge = Land.BrookX(z) + side * Land.BrookHalf(z, side);
                if (Mathf.Abs(z - Land.BridgeZ) < 3.4f) continue;
                if (r < 0.42f) Put("stones", edge + side * Rnd(-1.3f, 0.5f), z, Rnd(0f, 6f), Rnd(0.9f, 1.6f));
                else if (r < 0.70f) Put("reeds" + rng.Next(2), edge + side * Rnd(-0.3f, 0.3f), z, 1.571f, Rnd(0.55f, 0.85f));
                else Put(r < 0.88f ? "rough" : "fern", edge + side * Rnd(1f, 2.2f), z, Rnd(0f, 6f), Rnd(0.8f, 1.1f));
            }
        }

        static void Trees()
        {
            // In the hedge and just over the walls, singly and in twos and threes, with sky and hill left between them.
            // None between (164, 92) and (70, 159) or in front of there: the ending's camera flies that way (Ending.OrbitEye).
            foreach (var (x, z, name, s) in new[]
            {
                (-96f, -99.5f, "ash", 0.95f), (-58f, -102f, "thorn", 1.1f), (-51f, -103f, "thorn", 0.85f), (-12f, -99f, "ash", 1.05f), (38f, -101f, "thorn", 1.05f), (112f, -103.5f, "ash", 0.9f), (121f, -105f, "thorn", 1f), (150f, -101f, "thorn", 0.95f),
                (-134f, 92f, "ash", 1.1f), (-140f, 101f, "ash", 0.9f), (-136f, 109f, "thorn", 1.1f), (-137f, 6f, "thorn", 1.15f), (-143f, -26f, "ash", 1f), (-139f, -68f, "thorn", 1f),
                (-92f, 128f, "thorn", 1.1f), (-20f, 131f, "ash", 1.05f), (-9f, 134f, "thorn", 1f), (143f, 139f, "thorn", 1.05f), (160f, 128f, "ash", 1.05f), (168f, 131f, "ash", 0.85f),
                (206f, 92f, "ash", 1f), (203f, 44f, "thorn", 1.1f), (207f, 26f, "ash", 0.9f), (211f, 20f, "ash", 1.1f), (207f, -28f, "thorn", 1f), (209f, -64f, "ash", 1.05f), (198f, -98f, "thorn", 1.15f),
                (238f, 88f, "ash", 1.1f), (246f, 84f, "thorn", 1f), (262f, 104f, "ash", 1f), (240f, -20f, "ash", 1.1f), (247f, -26f, "ash", 0.95f), (243f, -32f, "thorn", 1.1f),
                (-168f, 60f, "thorn", 1.1f), (-176f, -92f, "ash", 1.05f), (-60f, 168f, "thorn", 1.15f), (40f, 176f, "ash", 1.1f), (47f, 180f, "ash", 0.95f), (-20f, -150f, "ash", 1.1f), (100f, -150f, "thorn", 1.2f),
            }) Put(name, x, z, Hash((int)x, (int)z) * 6.283f, s, drape: false);
            foreach (var (x, z) in new[] { (-107f, 66f), (172f, -76f), (158f, 28f) }) // three inside, to stand under
                if (Free(x, z, 0.5f) && Claim(x, z, 1.4f)) Put("thorn", x, z, Hash((int)x, (int)z) * 6.283f, drape: false, solid: true);
        }

        /// <summary>Limestone showing through the turf of the near hills, in broken lines along the slope.</summary>
        static void Scars()
        {
            for (int k = 0; k < 26; k++)
            {
                float a = k / 26f * 6.283f + Rnd(-0.1f, 0.1f), r = Rnd(1.18f, 1.9f), x = 30f + Mathf.Cos(a) * 165f * r, z = 10f + Mathf.Sin(a) * 125f * r;
                if (Mathf.Abs(x - Land.BrookX(z)) < 22f || Land.FromLine(Land.Lane, x, z) < 9f || (Land.Inside(x, z, out float d, out _) || d < 9f)) continue;
                var n = Land.Normal(x, z); float along = Mathf.Atan2(n.x, -n.z); int blocks = rng.Next(1, 4);
                for (int b = 0; b < blocks; b++) Hill("ledge~", x + Mathf.Cos(along) * b * 5f + Rnd(-1f, 1f), z + Mathf.Sin(along) * b * 5f + Rnd(-1f, 1f), along, Rnd(0.8f, 1.3f));
                for (int b = 0; b < 7; b++) Hill("boulder" + rng.Next(4) + "~", x + Rnd(-14f, 14f), z + Rnd(-14f, 14f), Rnd(0f, 6f), Rnd(0.6f, 1.5f));
            }
        }

        /// <summary>Straight into the squares of the hills, which have one version only.</summary>
        static void Hill(string name, float x, float z, float turn, float scale)
        {
            var m = Find(name); if (m == null) return;
            var key = (Mathf.FloorToInt(x / FieldSquare), Mathf.FloorToInt(z / FieldSquare));
            if (!fields.TryGetValue(key, out var to)) fields[key] = to = new Heap();
            int o = to.Take(m); float c = Mathf.Cos(turn), s = Mathf.Sin(turn), y = Land.Height(x, z); var n = Land.Normal(x, z);
            for (int i = 0; i < m.V.Length; i++)
            {
                var v = m.V[i]; float px = (v.P.x * c - v.P.z * s) * scale, pz = (v.P.x * s + v.P.z * c) * scale;
                to.V[o + i] = new Vertex { P = new Vector3(x + px, y + v.P.y * scale - (n.x * px + n.z * pz) / n.y, z + pz), N = new Vector3(v.N.x * c - v.N.z * s, v.N.y, v.N.x * s + v.N.z * c), C = v.C };
            }
        }

        // ---- all of it ----

        /// <summary>How long the last Build took, for the capture log and the tests.</summary>
        public static float Milliseconds { get; private set; }
        public static string Timing { get; private set; }
        public static int NearTriangles { get; private set; }
        public static int FarTriangles { get; private set; }

        public static void Build(Transform parent)
        {
            var watch = System.Diagnostics.Stopwatch.StartNew();
            models = Read(); if (models.Count == 0) return;
            squares = new Dictionary<(int, int), Square>(); outer = new Dictionary<(int, int), Square>(); fields = new Dictionary<(int, int), Heap>(); bumps = new Heap(); rng = new System.Random(19); taken.Clear(); Placed.Clear();
            Edges(); Bridge(); Rocks(); Trees(); Bushes(); Water(); Fields(); Scars();
            foreach (var (kind, line) in Land.Edges) if (kind == Land.Edge.Gate) LaneGate.Hang(parent, line);
            long placed = watch.ElapsedMilliseconds;
            var every = new List<Square>(squares.Values); every.AddRange(outer.Values);
            System.Threading.Tasks.Parallel.ForEach(every, s => s.Fill());
            long filled = watch.ElapsedMilliseconds;

            var root = new GameObject("Scenery").transform; root.SetParent(parent, false);
            var prop = Resources.Load<Material>("Materials/Prop");
            var stone = Resources.Load<Material>("Materials/Scenery") ?? prop; var leaves = Resources.Load<Material>("Materials/Leaves") ?? prop;
            NearTriangles = FarTriangles = 0;
            foreach (var pair in squares)
            {
                var go = new GameObject($"Square {pair.Key.Item1} {pair.Key.Item2}"); go.transform.SetParent(root, false);
                var s = pair.Value; NearTriangles += (s.Solid.Nt + s.Leaf.Nt) / 3; FarTriangles += (s.FarSolid.Nt + s.FarLeaf.Nt) / 3;
                var near = new List<Renderer>(); var far = new List<Renderer>();
                Show(go.transform, "Solid", s.Solid, stone, ShadowCastingMode.Off, near); Show(go.transform, "Leaves", s.Leaf, leaves, ShadowCastingMode.Off, near);
                // The far version throws the shadow of both: a wall's is the same from a tenth of the triangles.
                Show(go.transform, "Far solid", s.FarSolid, stone, ShadowCastingMode.On, far, near); Show(go.transform, "Far leaves", s.FarLeaf, leaves, ShadowCastingMode.On, far, near);
                if (near.Count + far.Count == 0) continue;
                var box = new Bounds(); bool first = true;
                foreach (var r in near) { if (first) box = r.bounds; else box.Encapsulate(r.bounds); first = false; }
                var lod = go.AddComponent<LODGroup>(); float size = Mathf.Max(box.size.x, Mathf.Max(box.size.y, box.size.z));
                // Unity counts in heights of the screen: this is NearTo metres through the player's 55 degree lens.
                float seen = size * QualitySettings.lodBias / (2f * NearTo * Mathf.Tan(27.5f * Mathf.Deg2Rad));
                lod.SetLODs(new[] { new LOD(Mathf.Min(seen, 0.99f), near.ToArray()), new LOD(0.0005f, far.ToArray()) });
                lod.localReferencePoint = box.center; lod.size = size;
            }
            foreach (var s in outer.Values)
            {
                Show(root, "Solid", s.Solid, stone, ShadowCastingMode.On, null); Show(root, "Leaves", s.Leaf, leaves, ShadowCastingMode.On, null);
                FarTriangles += (s.Solid.Nt + s.Leaf.Nt) / 3;
            }
            foreach (var pair in fields)
                if (pair.Value.Nt > 0) { Show(root, "Fields", pair.Value, stone, ShadowCastingMode.Off, null); FarTriangles += pair.Value.Nt / 3; }
            long shown = watch.ElapsedMilliseconds;
            if (bumps.Nt > 0) { var mesh = bumps.Mesh("Bumps", true); Solids.Add(mesh, Matrix4x4.identity); if (Application.isPlaying) UnityEngine.Object.Destroy(mesh); else UnityEngine.Object.DestroyImmediate(mesh); }
            models = null; squares = outer = null; fields = null; bumps = null; rng = null;
            Milliseconds = (float)watch.Elapsed.TotalMilliseconds;
            Timing = $"placing {placed}, bending {filled - placed}, meshes {shown - filled}, solids {Milliseconds - shown:F0} ms";
        }

        static void Show(Transform parent, string name, Heap heap, Material material, ShadowCastingMode shadows, List<Renderer> level, List<Renderer> shadeFor = null)
        {
            if (heap.Nt == 0) return;
            var mesh = heap.Mesh(name);
            Renderer One(string title, ShadowCastingMode mode)
            {
                var go = new GameObject(title); go.transform.SetParent(parent, false);
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var r = go.AddComponent<MeshRenderer>(); r.sharedMaterial = material; r.shadowCastingMode = mode;
                r.lightProbeUsage = LightProbeUsage.Off; r.reflectionProbeUsage = ReflectionProbeUsage.Off;
                return r;
            }
            var shown = One(name, shadows); level?.Add(shown);
            shadeFor?.Add(One(name + " shadow", ShadowCastingMode.ShadowsOnly));
        }
    }
}

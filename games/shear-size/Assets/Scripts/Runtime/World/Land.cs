using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>
    /// The shape of the farm: one height for every spot on the ground, and where the brook, the
    /// pond, the lane and the edge of the farm run. Level where the sheep lies, round the camp and
    /// under the mill; rolling pasture between them; hills beyond the edge. Everything that stands
    /// on the ground asks Height, and the drawn ground is the very same grid, so nothing floats.
    /// </summary>
    public static class Land
    {
        public const float BrookLevel = -0.85f, PondLevel = -0.7f;
        public static readonly Vector2 Pond = new Vector2(156f, -60f), PondSize = new Vector2(13f, 10f);
        /// <summary>The lane crosses the brook here; the locked gate stands on the near side.</summary>
        public const float BridgeZ = 64f;

        /// <summary>
        /// Metres from BrookX to the water's edge on the east (side above 0) or west. The water winds
        /// from bank to bank in its bed, with narrows and pools; it runs straight under the bridge.
        /// </summary>
        public static float BrookHalf(float z, float side)
        {
            float own = side > 0f ? 0f : 2.1f; // each bank has nooks of its own
            return 3.5f + BrookWild(z) * (0.55f * Mathf.Sin(z * 0.113f + 2f) + 0.45f * Mathf.Sin(z * 0.41f + own) + 0.35f * Mathf.Sin(z * 0.83f + own * 2f) - 0.5f);
        }

        /// <summary>The middle of the brook, which runs along the sheep's far east side.</summary>
        public static float BrookX(float z) => BrookValley(z) + BrookWild(z) * (1.7f * Mathf.Sin(z * 0.135f + 0.8f) + 0.5f * Mathf.Sin(z * 0.29f));

        /// <summary>The gentle line of its valley, which the fence keeps to while the water winds about it.</summary>
        static float BrookValley(float z) => 188f + 6f * Mathf.Sin(z * 0.030f + 0.6f) + 2.5f * Mathf.Sin(z * 0.071f);

        /// <summary>0 at the bridge, where it runs straight between its walls, and 1 from 16 m away.</summary>
        static float BrookWild(float z) => Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(5f, 16f, Mathf.Abs(z - BridgeZ)));

        // ---- the level ground ----

        static float Box(float x, float z, float cx, float cz, float hx, float hz)
        {
            float dx = Mathf.Max(Mathf.Abs(x - cx) - hx, 0f), dz = Mathf.Max(Mathf.Abs(z - cz) - hz, 0f);
            return Mathf.Sqrt(dx * dx + dz * dz);
        }

        /// <summary>Metres from the ground that must stay level: the sheep, the camp and the mill yard.</summary>
        public static float FromLevel(float x, float z)
        {
            float e = Mathf.Sqrt(x * x / (99f * 99f) + z * z / (76f * 76f));
            float d = Mathf.Max(0f, (e - 1f) * 76f);                       // the body
            d = Mathf.Min(d, Box(x, z, 88f, 0f, 42f, 68f));                // the legs
            d = Mathf.Min(d, Box(x, z, 118f, 12f, 21f, 15f));              // the head
            d = Mathf.Min(d, Mathf.Max(0f, Mathf.Sqrt((x - 122f) * (x - 122f) + (z - 54f) * (z - 54f)) - 18f)); // the camp
            d = Mathf.Min(d, Box(x, z, -6f, 88f, 76f, 16f));               // the mill
            return Mathf.Min(d, Box(x, z, 97f, 76f, 30f, 4f));             // the track to the field gate
        }

        static float Ease(float a, float b, float v) => Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(a, b, v));
        static float Noise(float x, float z, float scale, float seed) => Mathf.PerlinNoise(x / scale + seed, z / scale + seed * 1.7f) - 0.5f;

        static float Mound(float x, float z, float cx, float cz, float r, float h)
        {
            float d = ((x - cx) * (x - cx) + (z - cz) * (z - cz)) / (r * r);
            return d > 6f ? 0f : h * Mathf.Exp(-d * 1.6f);
        }

        static float Raw(float x, float z)
        {
            float level = FromLevel(x, z);
            if (level <= 0f) return 0f;
            float open = Ease(0f, 30f, level);
            float h = (Noise(x, z, 46f, 53f) * 8f + Noise(x, z, 17f, 31f) * 1.5f + 0.5f) * open;
            h += (Mound(x, z, -116f, 60f, 21f, 7f) + Mound(x, z, 92f, -90f, 20f, 4.5f) - Mound(x, z, 8f, -86f, 26f, 1.6f)) * open;

            // Beyond the edge the land climbs: near hills first, then the ring of fells on the skyline.
            float o = Box(x, z, 25f, 12f, 148f, 104f);
            if (o > 0f)
            {
                var from = new Vector2(x - 40f, z); float r = from.magnitude; from /= Mathf.Max(1f, r);
                float hills = 16f + 60f * Mathf.PerlinNoise(x * 0.0058f + 21f, z * 0.0058f + 13f);
                h += Ease(0f, 300f, o) * hills + Ease(0f, 30f, o) * 1.5f;
                h += Ease(0f, 300f, o) * (Noise(x, z, 160f, 9f) * 12f + Noise(x, z, 50f, 5f) * 3f);
                float peak = 80f + 60f * Mathf.PerlinNoise(from.x * 2.2f + 11f, from.y * 2.2f + 4f);
                float at = 1200f + 300f * Mathf.PerlinNoise(from.x * 1.3f + 2f, from.y * 1.3f + 8f);
                h += peak * Ease(at - 650f, at, r) * (1f + 0.35f * Noise(x, z, 286f, 5f));
            }

            // The pond in its hollow.
            float px = (x - Pond.x) / PondSize.x, pz = (z - Pond.y) / PondSize.y;
            float e = Mathf.Sqrt(px * px + pz * pz);
            if (e < 2.4f)
            {
                float a = Mathf.Atan2(pz, px);
                e *= 1f + 0.07f * Mathf.Sin(a * 3f + 1f) + 0.05f * Mathf.Sin(a * 5f);
                float bowl = e < 1f ? Mathf.Lerp(PondLevel - 1.3f, PondLevel, Ease(0.35f, 1f, e) * 0.5f + e * e * 0.5f) : Mathf.Lerp(PondLevel, -0.05f, Mathf.InverseLerp(1f, 1.3f, e));
                h = Mathf.Lerp(bowl, h, Ease(1.25f, 2.2f, e));
            }

            // The brook in its valley, which opens the hills to the north and south.
            float s = Mathf.Abs(x - BrookX(z)), course = 1f - Ease(330f, 480f, Mathf.Abs(z)), half = BrookHalf(z, x - BrookX(z));
            float bank = s < half ? Mathf.Lerp(-1.4f, BrookLevel, Ease(half * 0.35f, half, s)) : Mathf.Lerp(BrookLevel, 0.1f, Mathf.InverseLerp(half, half + 2f, s));
            float valley = Ease(half + 2f, 34f + 0.12f * Mathf.Abs(z), s);
            return Mathf.Lerp(h, Mathf.Lerp(bank, h, valley), course);
        }

        // ---- the grid: 2 m squares over the farm, narrower at the brook, wider and wider beyond ----

        static float[] xs, zs, heights;

        static float[] Axis(float lo, float hi, float fineLo, float fineHi)
        {
            var a = new List<float>();
            float step = 2f; var below = new List<float>();
            for (float v = lo; v > -2500f; step *= 1.13f) { v -= step; below.Add(v); }
            below.Reverse(); a.AddRange(below);
            for (float v = lo; v < hi - 0.01f; v += v >= fineLo && v < fineHi ? 1f : 2f) a.Add(v);
            step = 2f;
            for (float v = hi; v < 2500f; step *= 1.13f) { a.Add(v); v += step; }
            return a.ToArray();
        }

        static void Make()
        {
            xs = Axis(-136f, 208f, 172f, 204f); zs = Axis(-108f, 134f, 0f, 0f);
            heights = new float[xs.Length * zs.Length];
            for (int j = 0; j < zs.Length; j++)
            for (int i = 0; i < xs.Length; i++) heights[j * xs.Length + i] = Raw(xs[i], zs[j]);
        }

        static int Cell(float[] axis, float v)
        {
            int k = System.Array.BinarySearch(axis, v);
            if (k < 0) k = ~k - 1;
            return Mathf.Clamp(k, 0, axis.Length - 2);
        }

        /// <summary>Metres of ground at a spot, on the drawn triangles themselves.</summary>
        public static float Height(float x, float z)
        {
            if (heights == null) Make();
            int i = Cell(xs, x), j = Cell(zs, z), n = xs.Length;
            float u = Mathf.Clamp01((x - xs[i]) / (xs[i + 1] - xs[i])), v = Mathf.Clamp01((z - zs[j]) / (zs[j + 1] - zs[j]));
            float a = heights[j * n + i], b = heights[j * n + i + 1], c = heights[(j + 1) * n + i], d = heights[(j + 1) * n + i + 1];
            return u + v <= 1f ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1f - u) + (b - d) * (1f - v);
        }

        public static Vector3 Normal(float x, float z) =>
            new Vector3(Height(x - 0.8f, z) - Height(x + 0.8f, z), 1.6f, Height(x, z - 0.8f) - Height(x, z + 0.8f)).normalized;

        /// <summary>The ground itself, in blocks so that those behind you are not drawn.</summary>
        public static void Build(Transform parent, Material material)
        {
            if (heights == null) Make();
            int nx = xs.Length, nz = zs.Length; const int block = 28;
            Vector3 N(int i, int j)
            {
                int i0 = Mathf.Max(0, i - 1), i1 = Mathf.Min(nx - 1, i + 1), j0 = Mathf.Max(0, j - 1), j1 = Mathf.Min(nz - 1, j + 1);
                return new Vector3(-(heights[j * nx + i1] - heights[j * nx + i0]) / (xs[i1] - xs[i0]), 1f, -(heights[j1 * nx + i] - heights[j0 * nx + i]) / (zs[j1] - zs[j0])).normalized;
            }
            var root = new GameObject("Meadow").transform; root.SetParent(parent, false);
            for (int bj = 0; bj < nz - 1; bj += block)
            for (int bi = 0; bi < nx - 1; bi += block)
            {
                int w = Mathf.Min(block, nx - 1 - bi), d = Mathf.Min(block, nz - 1 - bj);
                var v = new Vector3[(w + 1) * (d + 1)]; var nrm = new Vector3[v.Length]; var t = new int[w * d * 6]; int o = 0;
                for (int j = 0; j <= d; j++)
                for (int i = 0; i <= w; i++)
                {
                    int k = j * (w + 1) + i;
                    // A finger below the zero that camp and sheep are modelled on, as the old flat meadow was.
                    v[k] = new Vector3(xs[bi + i], heights[(bj + j) * nx + bi + i] - 0.01f, zs[bj + j]); nrm[k] = N(bi + i, bj + j);
                    if (i == w || j == d) continue;
                    t[o++] = k; t[o++] = k + w + 1; t[o++] = k + 1; t[o++] = k + 1; t[o++] = k + w + 1; t[o++] = k + w + 2;
                }
                var mesh = new Mesh { name = "Land" }; mesh.vertices = v; mesh.normals = nrm; mesh.triangles = t; mesh.RecalculateBounds();
                var go = new GameObject("Land"); go.transform.SetParent(root, false);
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var r = go.AddComponent<MeshRenderer>(); r.sharedMaterial = material;
                r.shadowCastingMode = ShadowCastingMode.Off;
            }
        }

        /// <summary>Lifts a model made in world metres on flat ground onto the land.</summary>
        public static void Drape(Mesh mesh)
        {
            var v = mesh.vertices;
            for (int i = 0; i < v.Length; i++) v[i].y += Height(v[i].x, v[i].z);
            mesh.vertices = v; mesh.RecalculateBounds();
        }

        // ---- lines on the land ----

        /// <summary>The farm lane: over the bridge from the hills, past the camp to the field gate.</summary>
        public static readonly Vector2[] Lane = Smooth(new[]
        {
            new Vector2(420f, 150f), new Vector2(330f, 96f), new Vector2(262f, 92f), new Vector2(222f, 72f), new Vector2(201f, BridgeZ), new Vector2(176f, BridgeZ),
            new Vector2(158f, 66.5f), new Vector2(141f, 67.5f), new Vector2(130.5f, 70f), new Vector2(126.5f, 75.2f), new Vector2(117f, 77f),
        });
        /// <summary>From the lane to the back of the wool lorry.</summary>
        public static readonly Vector2[] Spur = Smooth(new[] { new Vector2(147f, 67.3f), new Vector2(138f, 63f), new Vector2(133.5f, 55f), new Vector2(130f, 48.5f) });

        public static Vector2[] Smooth(Vector2[] p)
        {
            var o = new List<Vector2>();
            for (int i = 0; i + 1 < p.Length; i++)
            {
                Vector2 a = p[Mathf.Max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Mathf.Min(p.Length - 1, i + 2)];
                int n = Mathf.Max(2, Mathf.CeilToInt((c - b).magnitude / 2.5f));
                for (int k = 0; k < n; k++)
                {
                    float t = k / (float)n;
                    o.Add(0.5f * (2f * b + (c - a) * t + (2f * a - 5f * b + 4f * c - d) * t * t + (3f * b - a - 3f * c + d) * t * t * t));
                }
            }
            o.Add(p[p.Length - 1]);
            return o.ToArray();
        }

        public static float FromLine(Vector2[] line, float x, float z)
        {
            float best = float.MaxValue; var p = new Vector2(x, z);
            for (int i = 0; i + 1 < line.Length; i++)
            {
                Vector2 e = line[i + 1] - line[i], q = p - line[i];
                best = Mathf.Min(best, (q - e * Mathf.Clamp01(Vector2.Dot(q, e) / e.sqrMagnitude)).sqrMagnitude);
            }
            return Mathf.Sqrt(best);
        }

        /// <summary>Metres from the middle of the lane or its spur, more where they peter out into the grass at their ends.</summary>
        public static float FromLane(float x, float z)
        {
            if (x < 110f || z < 40f) return 99f;
            float lane = FromLine(Lane, x, z) + Mathf.Max(0f, 9f - Vector2.Distance(new Vector2(x, z), Lane[Lane.Length - 1])) * 0.3f + Mathf.Max(0f, x - 225f) * 0.09f;
            return Mathf.Min(lane, FromLine(Spur, x, z) + Mathf.Max(0f, 3f - Vector2.Distance(new Vector2(x, z), Spur[Spur.Length - 1])) * 0.8f);
        }

        // ---- the edge of the farm ----

        public enum Edge { Wall, Hedge, Fence, Gate }

        /// <summary>
        /// The edge, once round, each stretch starting where the last one ended: dry-stone walls to
        /// the north and west, a hawthorn hedge to the south, a fence along the brook to the east and
        /// the locked gate where the lane comes in. The farm is on the left as the points run.
        /// </summary>
        public static readonly (Edge kind, Vector2[] line)[] Edges = MakeEdges();

        public const float FenceFromBrook = 8.5f, GateHalf = 1.9f;

        static (Edge, Vector2[])[] MakeEdges()
        {
            float FenceX(float z) => BrookValley(z) - FenceFromBrook;
            float North(float x) => 121f + 5f * Mathf.Sin(x * 0.027f + 1f);
            float West(float z) => -127f + 4f * Mathf.Sin(z * 0.042f);
            float South(float x) => -98f + 4f * Mathf.Sin(x * 0.031f + 2f);
            const float cut = 14f; // rounded corners
            Vector2[] Arc(Vector2 a, Vector2 corner, Vector2 b, bool first, bool last)
            {
                var l = new List<Vector2>();
                for (int k = first ? 0 : 1; k <= (last ? 6 : 5); k++) { float t = k / 6f; l.Add(Vector2.Lerp(Vector2.Lerp(a, corner, t), Vector2.Lerp(corner, b, t), t)); }
                return l.ToArray();
            }
            const float east0 = -84f, east1 = 106f;
            var fence1 = new List<Vector2>(); var fence2 = new List<Vector2>();
            for (int k = 0; k <= 37; k++) { float z = Mathf.Lerp(east0, BridgeZ - GateHalf, k / 37f); fence1.Add(new Vector2(FenceX(z), z)); }
            for (int k = 0; k <= 10; k++) { float z = Mathf.Lerp(BridgeZ + GateHalf, east1, k / 10f); fence2.Add(new Vector2(FenceX(z), z)); }
            float xNE = FenceX(east1) - cut, xSE = FenceX(east0) - cut, xNW = West(104f) + cut, xSW = West(-82f) + cut;

            var wall = new List<Vector2>();
            wall.AddRange(Arc(fence2[fence2.Count - 1], new Vector2(FenceX(east1), North(xNE)), new Vector2(xNE, North(xNE)), true, true));
            for (int k = 1; k < 70; k++) { float x = Mathf.Lerp(xNE, xNW, k / 70f); wall.Add(new Vector2(x, North(x))); }
            wall.AddRange(Arc(new Vector2(xNW, North(xNW)), new Vector2(West(104f), North(xNW)), new Vector2(West(104f), 104f), true, true));
            for (int k = 1; k <= 46; k++) { float z = Mathf.Lerp(104f, -82f, k / 46f); wall.Add(new Vector2(West(z), z)); }

            var hedge = new List<Vector2>();
            hedge.AddRange(Arc(wall[wall.Count - 1], new Vector2(West(-82f), South(xSW)), new Vector2(xSW, South(xSW)), true, true));
            for (int k = 1; k < 68; k++) { float x = Mathf.Lerp(xSW, xSE, k / 68f); hedge.Add(new Vector2(x, South(x))); }
            hedge.AddRange(Arc(new Vector2(xSE, South(xSE)), new Vector2(FenceX(east0), South(xSE)), fence1[0], true, true));
            return new[]
            {
                (Edge.Fence, fence1.ToArray()), (Edge.Gate, new[] { fence1[fence1.Count - 1], fence2[0] }), (Edge.Fence, fence2.ToArray()),
                (Edge.Wall, wall.ToArray()), (Edge.Hedge, hedge.ToArray()),
            };
        }

        static Vector2[] ring;
        /// <summary>The whole edge as one loop.</summary>
        public static Vector2[] Ring
        {
            get
            {
                if (ring != null) return ring;
                var l = new List<Vector2>();
                foreach (var e in Edges) for (int i = 0; i + 1 < e.line.Length; i++) l.Add(e.line[i]);
                return ring = l.ToArray();
            }
        }

        /// <summary>Is the spot inside the farm, and how far from its edge? `inward` points from the edge into the farm.</summary>
        public static bool Inside(float x, float z, out float distance, out Vector2 inward)
        {
            var loop = Ring; var p = new Vector2(x, z);
            bool inside = false; float best = float.MaxValue; inward = Vector2.zero;
            for (int i = 0, j = loop.Length - 1; i < loop.Length; j = i++)
            {
                Vector2 e = loop[i] - loop[j], q = p - loop[j], d = q - e * Mathf.Clamp01(Vector2.Dot(q, e) / e.sqrMagnitude);
                if (d.sqrMagnitude < best) { best = d.sqrMagnitude; inward = d; }
                if ((loop[i].y > z) != (loop[j].y > z) && x < (loop[j].x - loop[i].x) * (z - loop[i].y) / (loop[j].y - loop[i].y) + loop[i].x) inside = !inside;
            }
            distance = Mathf.Sqrt(best);
            inward = distance > 1e-4f ? inward / (inside ? distance : -distance) : Vector2.zero;
            return inside;
        }

        /// <summary>How deep the pond or brook is here; 0 on dry land.</summary>
        public static float Water(float x, float z)
        {
            float px = (x - Pond.x) / PondSize.x, pz = (z - Pond.y) / PondSize.y;
            if (px * px + pz * pz < 1.7f) return Mathf.Max(0f, PondLevel - Height(x, z));
            return Mathf.Abs(x - BrookX(z)) < 7f && Mathf.Abs(z) < 330f ? Mathf.Max(0f, BrookLevel - Height(x, z)) : 0f;
        }
    }
}

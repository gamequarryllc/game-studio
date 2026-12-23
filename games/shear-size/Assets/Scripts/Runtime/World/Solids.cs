using System.Collections.Generic;
using UnityEngine;

namespace ShearSize.World
{
    /// <summary>
    /// What you cannot walk through. Every fixed model marks the 20 cm squares it fills between
    /// knee and head height, so its collision is its own shape however it is remodelled; sheep
    /// are capsules that move; the edge of the farm and the water are lines. Walkers are circles
    /// that slide along whatever they meet. No physics engine: the ground is a height field.
    /// </summary>
    public static class Solids
    {
        const float Cell = 0.2f, Low = 0.35f, High = 1.7f, X0 = -140f, Z0 = -112f;
        const int W = 1740, D = 1260;
        /// <summary>Who marked a square, so a building that goes takes only its own marks away.</summary>
        public enum Layer : byte { Fixed = 1, Baler = 2, Carding = 4, Spinning = 8, Loom = 16, Knitting = 32 }

        /// <summary>Filled squares count as discs, so a slanting fence is not a staircase.</summary>
        const float Disc = Cell * 0.62f;

        static byte[] filled;

        // On uncut wool you stand up to 4 m over the skin, so your head comes to what the skin's own walkers pass
        // under: the crown of the sheep's head and the curl of her horns. Above head height the fixed models
        // mark the same squares once more, one bit for every 60 cm, and only someone up there asks for them.
        const float Band = 0.6f;
        static byte[] above;

        /// <summary>The bands someone's body fills whose feet are this far over the firm ground.</summary>
        static int Bands(float feet)
        {
            int from = Mathf.Max(0, Mathf.FloorToInt((feet + Low - High) / Band)), to = Mathf.Min(7, Mathf.FloorToInt((feet + 0.35f) / Band));
            return feet < 0.1f || to < from ? 0 : ((2 << to) - 1) & ~((1 << from) - 1);
        }

        /// <summary>A sheep of the flock: a capsule from A to B. Its owner moves it.</summary>
        public sealed class Mover { public Vector2 A, B; public float Radius; public bool On = true; }
        public static readonly List<Mover> Movers = new List<Mover>();

        /// <summary>An empty farm (a new world).</summary>
        public static void Reset() { filled = new byte[W * D]; above = new byte[W * D]; Movers.Clear(); }

        public static void Clear(Layer layer)
        {
            if (filled == null) return;
            byte keep = (byte)~(byte)layer;
            for (int i = 0; i < filled.Length; i++) filled[i] &= keep;
        }

        static int At(float x, float z)
        {
            int i = Mathf.FloorToInt((x - X0) / Cell), j = Mathf.FloorToInt((z - Z0) / Cell);
            return i < 0 || j < 0 || i >= W || j >= D ? -1 : j * W + i;
        }

        public static bool Filled(float x, float z) { int k = At(x, z); return filled != null && k >= 0 && filled[k] != 0; }

        /// <summary>The firm ground a walker stands on, without wool.</summary>
        static float Floor(float x, float z) => Land.Height(x, z) + Skin(x, z);

        // The sheep's own shape is dear to work out and the models ask for it a million times, so
        // it is worked out once per 40 cm, where it is asked for, and drawn straight in between.
        const float SkinCell = 0.4f;
        const int SW = W / 2 + 2, SD = D / 2 + 2;
        static float[] skins; // 1 more than the skin; 0 is not worked out yet
        static float SkinAt(int i, int j)
        {
            float s = skins[j * SW + i];
            if (s == 0f) skins[j * SW + i] = s = 1f + SheepShape.Skin(X0 + i * SkinCell, Z0 + j * SkinCell);
            return s - 1f;
        }
        static float Skin(float x, float z)
        {
            skins ??= new float[SW * SD];
            float u = (x - X0) / SkinCell, v = (z - Z0) / SkinCell;
            if (!(u >= 0f && v >= 0f && u < SW - 1 && v < SD - 1)) return SheepShape.Skin(x, z);
            int i = (int)u, j = (int)v; u -= i; v -= j;
            return Mathf.Lerp(Mathf.Lerp(SkinAt(i, j), SkinAt(i + 1, j), u), Mathf.Lerp(SkinAt(i, j + 1), SkinAt(i + 1, j + 1), u), v);
        }

        /// <summary>Marks what a model fills between knee and head height above the ground under it.</summary>
        public static void Add(Mesh mesh, Matrix4x4 place, Layer layer = Layer.Fixed)
        {
            if (mesh == null) return;
            if (filled == null) Reset();
            var v = mesh.vertices; var t = mesh.triangles;
            for (int i = 0; i < v.Length; i++) v[i] = place.MultiplyPoint3x4(v[i]);
            for (int i = 0; i < t.Length; i += 3) Fill(v[t[i]], v[t[i + 1]], v[t[i + 2]], layer);
        }

        /// <summary>One triangle: big ones are halved until one floor height will do, so a tall trunk costs only its foot.</summary>
        static void Fill(Vector3 a, Vector3 b, Vector3 c, Layer layer)
        {
            float lo = Mathf.Min(a.y, Mathf.Min(b.y, c.y)), hi = Mathf.Max(a.y, Mathf.Max(b.y, c.y));
            float ab = (b - a).sqrMagnitude, bc = (c - b).sqrMagnitude, ca = (a - c).sqrMagnitude, size = Mathf.Sqrt(Mathf.Max(ab, Mathf.Max(bc, ca)));
            float floor = Floor((a.x + b.x + c.x) / 3f, (a.z + b.z + c.z) / 3f);
            float top = layer == Layer.Fixed && Skin((a.x + b.x + c.x) / 3f, (a.z + b.z + c.z) / 3f) > 0.05f ? High + 8f * Band : High;
            if (lo > floor + top + size || hi < floor + Low - size) return; // the ground may slope under it
            if (size >= 1f)
            {
                if (ab >= bc && ab >= ca) { var m = (a + b) * 0.5f; Fill(a, m, c, layer); Fill(m, b, c, layer); }
                else if (bc >= ca) { var m = (b + c) * 0.5f; Fill(a, b, m, layer); Fill(a, m, c, layer); }
                else { var m = (c + a) * 0.5f; Fill(a, b, m, layer); Fill(m, b, c, layer); }
                return;
            }
            int n = Mathf.Max(1, Mathf.CeilToInt(size / (Cell * 0.8f)));
            for (int p = 0; p <= n; p++)
            for (int q = 0; q <= n - p; q++)
            {
                var s = a + (b - a) * (p / (float)n) + (c - a) * (q / (float)n);
                float up = s.y - floor;
                if (up < Low || up > top) continue;
                int k = At(s.x, s.z);
                if (k < 0) continue;
                if (up <= High) filled[k] |= (byte)layer;
                else above[k] |= (byte)(1 << Mathf.Min(7, (int)((up - High) / Band)));
            }
        }

        /// <summary>
        /// The same for a thing with a hollow you could get stuck in (the cleft between the hoof's
        /// claws): what it fills is drawn round tightly, and everything inside the line is solid.
        /// </summary>
        public static void AddWhole(Mesh mesh)
        {
            var at = new List<Vector2>();
            foreach (var p in mesh.vertices) { float up = p.y - Floor(p.x, p.z); if (up >= Low && up <= High) at.Add(new Vector2(p.x, p.z)); }
            if (at.Count < 3) return;
            at.Sort((a, b) => a.x != b.x ? a.x.CompareTo(b.x) : a.y.CompareTo(b.y));
            var hull = new List<Vector2>();
            for (int pass = 0; pass < 2; pass++, at.Reverse())
            {
                int from = hull.Count;
                foreach (var p in at)
                {
                    while (hull.Count >= from + 2 && Turn(hull[hull.Count - 2], hull[hull.Count - 1], p) <= 0f) hull.RemoveAt(hull.Count - 1);
                    hull.Add(p);
                }
                hull.RemoveAt(hull.Count - 1);
            }
            Vector2 lo = hull[0], hi = hull[0];
            foreach (var p in hull) { lo = Vector2.Min(lo, p); hi = Vector2.Max(hi, p); }
            for (float x = lo.x; x <= hi.x; x += Cell)
            for (float z = lo.y; z <= hi.y; z += Cell)
            {
                bool inside = true;
                for (int i = 0; i < hull.Count && inside; i++) inside = Turn(hull[i], hull[(i + 1) % hull.Count], new Vector2(x, z)) >= 0f;
                int k = At(x, z);
                if (inside && k >= 0) filled[k] |= (byte)Layer.Fixed;
            }
        }

        /// <summary>
        /// Closes the hollows inside what is marked here (a horn is a pipe, and only its wall is marked): wherever
        /// a walker of this radius could stand but could not have walked in from outside becomes solid. The number of squares closed.
        /// </summary>
        public static int CloseHollows(Bounds box, float radius)
        {
            if (filled == null) return 0;
            int closed = CloseHollows(box, radius, false);
            CloseHollows(box, radius, true); // and the same for someone up on the wool
            return closed;
        }

        static int CloseHollows(Bounds box, float radius, bool up)
        {
            const int margin = 5;
            int i0 = Mathf.Max(0, Mathf.FloorToInt((box.min.x - X0) / Cell) - margin), i1 = Mathf.Min(W - 1, Mathf.FloorToInt((box.max.x - X0) / Cell) + margin);
            int j0 = Mathf.Max(0, Mathf.FloorToInt((box.min.z - Z0) / Cell) - margin), j1 = Mathf.Min(D - 1, Mathf.FloorToInt((box.max.z - Z0) / Cell) + margin);
            int w = i1 - i0 + 1, d = j1 - j0 + 1;
            if (w < 3 || d < 3) return 0;
            // 0: room to stand, 1: too near something, 2: reached from outside.
            var state = new byte[w * d]; float need = (radius + Disc) / Cell; int reach = Mathf.CeilToInt(need);
            for (int j = j0; j <= j1; j++)
            for (int i = i0; i <= i1; i++)
            {
                if (filled[j * W + i] == 0 && !(up && above[j * W + i] != 0)) continue;
                for (int dj = -reach; dj <= reach; dj++)
                for (int di = -reach; di <= reach; di++)
                {
                    int a = i + di - i0, b = j + dj - j0;
                    if (a >= 0 && b >= 0 && a < w && b < d && di * di + dj * dj < need * need) state[b * w + a] = 1;
                }
            }
            var open = new Stack<int>();
            void Reach(int k) { if (state[k] == 0) { state[k] = 2; open.Push(k); } }
            for (int a = 0; a < w; a++) { Reach(a); Reach((d - 1) * w + a); }
            for (int b = 0; b < d; b++) { Reach(b * w); Reach(b * w + w - 1); }
            while (open.Count > 0)
            {
                int k = open.Pop(), a = k % w, b = k / w;
                if (a > 0) Reach(k - 1); if (a < w - 1) Reach(k + 1); if (b > 0) Reach(k - w); if (b < d - 1) Reach(k + w);
            }
            int closed = 0; var within = new List<(int, byte)>();
            for (int k = 0; k < state.Length; k++) 
            {
                if (state[k] != 0) continue;
                int to = (k / w + j0) * W + k % w + i0; closed++;
                if (!up) { filled[to] |= (byte)Layer.Fixed; continue; }
                // Only at the heights of what stands round it: under a horn there is room for someone on the bare skin.
                int bits = 0;
                for (int dj = -reach - 1; dj <= reach + 1; dj++)
                for (int di = -reach - 1; di <= reach + 1; di++)
                {
                    int a = k % w + i0 + di, b = k / w + j0 + dj;
                    if (a >= 0 && b >= 0 && a < W && b < D) bits |= above[b * W + a];
                }
                within.Add((to, (byte)bits));
            }
            foreach (var (to, bits) in within) above[to] |= bits;
            return closed;
        }

        static float Turn(Vector2 a, Vector2 b, Vector2 c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

        public static void Add(GameObject go, Layer layer = Layer.Fixed)
        {
            if (go == null) return;
            foreach (var f in go.GetComponentsInChildren<MeshFilter>()) Add(f.sharedMesh, f.transform.localToWorldMatrix, layer);
        }

        /// <summary>
        /// Where a walker of this radius ends up who wants to go from one spot to another: as far as
        /// it can, sliding along what is in the way. `self` is the walker's own capsule, if it has one.
        /// `feet`: how high someone's feet stand at a spot who walks on top of the wool; without it, on the firm ground.
        /// </summary>
        public static Vector2 Move(Vector2 from, Vector2 to, float radius, Mover self = null, System.Func<Vector2, float> feet = null)
        {
            var way = to - from; float length = way.magnitude;
            int steps = Mathf.Clamp(Mathf.CeilToInt(length / 0.12f), 1, 60);
            var at = from;
            for (int k = 0; k < steps; k++)
            {
                var next = Out(at + way / steps, radius, self, 4, feet);
                // Out of one thing and into another, or through a corner: stay where it was free.
                if ((next - at).magnitude > length / steps + 0.35f || (Blocked(next, radius * 0.6f, self, feet) && !Blocked(at, radius * 0.6f, self, feet))) break;
                // Nor out from under a horn that is over your head by now and into the wall at your feet.
                if (feet != null && Blocked(next, radius * 0.6f, self) && !Blocked(at, radius * 0.6f, self)) break;
                at = next;
            }
            return at;
        }

        /// <summary>The nearest free spot to stand on (a saved game or a chute may end where something now stands).</summary>
        public static Vector2 Free(Vector2 p, float radius, System.Func<Vector2, float> feet = null)
        {
            for (float r = 0f; r < 12f; r += 0.3f)
            for (int k = 0; k < (r > 0f ? 12 : 1); k++)
            {
                var q = p + new Vector2(Mathf.Cos(k * 0.5236f), Mathf.Sin(k * 0.5236f)) * r;
                if (!Blocked(q, radius, null, feet) && Land.Inside(q.x, q.y, out _, out _)) return q;
            }
            return Out(p, radius, null, 12, feet);
        }

        /// <summary>Is there something solid within this distance of the spot?</summary>
        public static bool Blocked(Vector2 p, float radius, Mover self = null, System.Func<Vector2, float> feet = null) => (Out(p, radius, self, 1, feet) - p).sqrMagnitude > 1e-6f;

        static Vector2 Out(Vector2 p, float radius, Mover self, int rounds = 4, System.Func<Vector2, float> feet = null)
        {
            for (int round = 0; round < rounds; round++)
            {
                var was = p;
                p = FromSquares(p, radius, feet);
                p = FromHead(p, radius);
                foreach (var m in Movers)
                {
                    if (m == self || !m.On) continue;
                    Vector2 e = m.B - m.A, q = p - m.A;
                    var d = q - e * (e.sqrMagnitude > 1e-6f ? Mathf.Clamp01(Vector2.Dot(q, e) / e.sqrMagnitude) : 0f);
                    float gap = d.magnitude, need = m.Radius + radius;
                    if (gap >= need) continue;
                    p += (gap > 1e-3f ? d / gap : new Vector2(-e.y, e.x).normalized) * (need - gap);
                }
                p = FromWater(p);
                p = FromEdge(p, radius);
                if ((p - was).sqrMagnitude < 1e-8f) break;
            }
            return p;
        }

        static Vector2 FromSquares(Vector2 p, float radius, System.Func<Vector2, float> feet)
        {
            if (filled == null) return p;
            float need = radius + Disc, best = need * need, stand = float.NaN; Vector2 near = default; bool hit = false;
            int i0 = Mathf.FloorToInt((p.x - need - X0) / Cell), i1 = Mathf.FloorToInt((p.x + need - X0) / Cell);
            int j0 = Mathf.FloorToInt((p.y - need - Z0) / Cell), j1 = Mathf.FloorToInt((p.y + need - Z0) / Cell);
            if (i0 < 0 || j0 < 0 || i1 >= W || j1 >= D) return p;
            for (int j = j0; j <= j1; j++)
            for (int i = i0; i <= i1; i++)
            {
                int k = j * W + i;
                if (filled[k] == 0 && (feet == null || above[k] == 0)) continue;
                var at = new Vector2(X0 + (i + 0.5f) * Cell, Z0 + (j + 0.5f) * Cell); var d = p - at;
                if (d.sqrMagnitude >= best) continue;
                if (filled[k] == 0)
                {
                    if (float.IsNaN(stand)) stand = feet(p);
                    if ((above[k] & Bands(stand - Floor(at.x, at.y))) == 0) continue;
                }
                best = d.sqrMagnitude; near = d; hit = true;
            }
            if (!hit) return p;
            float gap = Mathf.Sqrt(best);
            return p + (gap > 1e-3f ? near / gap : Vector2.right) * (need - gap);
        }

        /// <summary>The great head where it lies on the grass (on the neck its own mesh is in the squares).</summary>
        static Vector2 FromHead(Vector2 p, float radius)
        {
            float d = HeadGround.Distance(p.x, p.y, out var away);
            if (d >= radius || SheepShape.Skin(p.x, p.y) > 0.05f) return p;
            return p + away * (radius - d);
        }

        /// <summary>You may wade in to the knee.</summary>
        const float Wade = 0.4f;
        static Vector2 FromWater(Vector2 p)
        {
            var q = p - Land.Pond;
            if (Mathf.Abs(q.x) > 20f || Mathf.Abs(q.y) > 20f || Land.Water(p.x, p.y) <= Wade) return p;
            var outward = q.sqrMagnitude > 1e-4f ? new Vector2(q.x / (Land.PondSize.x * Land.PondSize.x), q.y / (Land.PondSize.y * Land.PondSize.y)).normalized : Vector2.right;
            for (int k = 0; k < 200 && Land.Water(p.x, p.y) > Wade; k++) p += outward * 0.08f;
            return p;
        }

        public const float EdgeHalf = 0.45f; // half a wall, or how far the hedge reaches in
        static Vector2 FromEdge(Vector2 p, float radius)
        {
            bool inside = Land.Inside(p.x, p.y, out float d, out var inward);
            float need = radius + EdgeHalf;
            return inside ? d >= need ? p : p + inward * (need - d) : p + inward * (need + d);
        }
    }
}

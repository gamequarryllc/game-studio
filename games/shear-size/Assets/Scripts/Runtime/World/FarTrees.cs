using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>
    /// Woods, shelter belts of spruce and hedgerow trees on the fells between 330 m and 1.3 km. Nobody
    /// ever gets nearer, so each is one upright card that turns to the eye (FarTree.shader) with a
    /// picture of a whole tree on it (tools/blender/treesheet.py), and all of them are one mesh.
    /// </summary>
    public static class FarTrees
    {
        public const float Nearest = 330f, Furthest = 1400f;

        // The places on Trees.png, in quarters of the sheet: keep in step with CELLS in treesheet.py.
        enum Kind { Oak, Sycamore, Ash, Beech, Thicket, Pine, Spruce, Larch }
        const float Margin = 0.03f; // of a cell, clear on every side

        static readonly Vector4 LeafDark = new Vector4(0.052f, 0.082f, 0.024f), LeafPale = new Vector4(0.108f, 0.138f, 0.036f); // linear
        static readonly Vector4 NeedleDark = new Vector4(0.034f, 0.062f, 0.025f), NeedlePale = new Vector4(0.058f, 0.092f, 0.034f);
        static readonly Vector4 LarchDark = new Vector4(0.085f, 0.125f, 0.036f), LarchPale = new Vector4(0.120f, 0.160f, 0.045f);

        public static GameObject Build(Transform parent, Vector2 centre)
        {
            var rng = new System.Random(5); var more = new System.Random(11); // the second only for what was added to the woods later
            float Rnd(float lo, float hi) => Mathf.Lerp(lo, hi, (float)rng.NextDouble());
            float More(float lo, float hi) => Mathf.Lerp(lo, hi, (float)more.NextDouble());
            var at = new List<Vector3>(); var uv = new List<Vector4>(); var col = new List<Color32>(); var tri = new List<int>();

            // Where the woods stand was chosen by eye, and the first trees drew three more numbers each for their
            // looks: draw them still, or every wood moves.
            void Keep(float x, float z)
            {
                float r = Vector2.Distance(new Vector2(x, z), centre);
                if (Mathf.Abs(x - Land.BrookX(z)) >= 9f && r >= Nearest && r <= Furthest) for (int k = 0; k < 3; k++) rng.NextDouble();
            }

            // `wide`: how much wider than the picture. Half of them are mirrored, so four oaks in a row are not one oak.
            void Card(Kind kind, float x, float z, float height, float wide)
            {
                if (Mathf.Abs(x - Land.BrookX(z)) < 9f) return;
                float r = Vector2.Distance(new Vector2(x, z), centre);
                if (r < Nearest || r > Furthest) return;
                bool needles = kind == Kind.Spruce || kind == Kind.Pine, larch = kind == Kind.Larch;
                var tone = Vector4.Lerp(needles ? NeedleDark : larch ? LarchDark : LeafDark, needles ? NeedlePale : larch ? LarchPale : LeafPale, More(0f, 1f));
                bool mirror = more.Next(2) == 0; int cell = (int)kind, first = at.Count;
                // The crowns reach nearly the top of their cell; the foot goes a little into the grass, more on a slope.
                float half = height * wide * 0.5f, up = Land.Normal(x, z).y, steep = Mathf.Sqrt(1f - up * up) / up;
                float sink = 0.15f + Mathf.Min(steep * (kind == Kind.Thicket ? half * 0.45f : height * 0.12f), height * 0.2f); // bushes are wide at the foot
                var foot = new Vector3(x, Land.Height(x, z) - sink, z);
                var tint = new Color32((byte)(Mathf.Clamp01(tone.x * 4f) * 255f), (byte)(Mathf.Clamp01(tone.y * 4f) * 255f), (byte)(Mathf.Clamp01(tone.z * 4f) * 255f), (byte)(mirror ? 0 : 255));
                for (int k = 0; k < 4; k++)
                {
                    float s = k & 1, t = k >> 1, u = Mathf.Lerp(Margin * 0.3f, 1f - Margin * 0.3f, mirror ? 1f - s : s), v = Mathf.Lerp(Margin, 1f - Margin * 0.3f, t);
                    at.Add(foot); col.Add(tint);
                    uv.Add(new Vector4((s * 2f - 1f) * half, t * height, (cell % 4 + u) * 0.25f, (cell / 4 + v) * 0.25f));
                }
                tri.Add(first); tri.Add(first + 2); tri.Add(first + 1); tri.Add(first + 1); tri.Add(first + 2); tri.Add(first + 3);
            }

            Kind Broadleaf() { float r = More(0f, 1f); return r < 0.34f ? Kind.Sycamore : r < 0.62f ? Kind.Ash : r < 0.86f ? Kind.Oak : Kind.Beech; }
            void Broad(Kind kind, float x, float z, float height) => Card(kind, x, z, height, More(0.92f, 1.18f));

            // Woods: a dozen or so big trees grown into each other, tallest in the middle, younger ones
            // between them and scrub along the edge. One in four is a belt of planted spruce.
            for (int n = 0; n < 75; n++)
            {
                float a = Rnd(0f, Mathf.PI * 2f), r = Mathf.Lerp(380f, 1300f, Mathf.Pow(Rnd(0f, 1f), 0.8f));
                var mid = centre + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
                int count = rng.Next(8, 24); float spread = 3.6f * Mathf.Sqrt(count), turn = Rnd(0f, Mathf.PI), longer = Rnd(1f, 2.2f);
                bool planted = n % 4 == 2; var most = Broadleaf();
                Vector2 Spot(float q, float t)
                {
                    float ex = Mathf.Cos(q) * t * spread * longer, ez = Mathf.Sin(q) * t * spread;
                    return mid + new Vector2(ex * Mathf.Cos(turn) - ez * Mathf.Sin(turn), ex * Mathf.Sin(turn) + ez * Mathf.Cos(turn));
                }
                for (int k = 0; k < count; k++)
                {
                    float q = Rnd(0f, Mathf.PI * 2f), t = Mathf.Sqrt(Rnd(0f, 1f)); var p = Spot(q, t); float height = Mathf.Lerp(17f, 9f, t) * Rnd(0.8f, 1.15f); Keep(p.x, p.y);
                    if (planted)
                    {
                        for (int e = 0; e < 3; e++) { var o = p + new Vector2(More(-6f, 6f), More(-6f, 6f)); Card(More(0f, 1f) < 0.12f ? Kind.Larch : Kind.Spruce, o.x, o.y, More(13f, 19f), More(1.2f, 1.5f)); }
                        continue;
                    }
                    Broad(More(0f, 1f) < 0.55f ? most : Broadleaf(), p.x, p.y, height);
                    var young = p + new Vector2(More(-5f, 5f), More(-5f, 5f)); Broad(Broadleaf(), young.x, young.y, height * More(0.55f, 0.8f));
                    if (more.Next(9) == 0) Card(Kind.Pine, p.x + More(-6f, 6f), p.y + More(-6f, 6f), height * More(1.0f, 1.25f), 1f);
                }
                for (int k = planted ? 3 : 7; k > 0; k--) { var p = Spot(More(0f, Mathf.PI * 2f), More(0.8f, 1.12f)); Card(Kind.Thicket, p.x, p.y, More(9f, 14f), More(1f, 1.3f)); } // the bushes fill the lower half of their cell
            }
            // Hedgerow trees: loose, slightly bent lines, and a few standing alone.
            for (int n = 0; n < 45; n++)
            {
                float a = Rnd(0f, Mathf.PI * 2f), r = Rnd(360f, 1150f), way = Rnd(0f, Mathf.PI * 2f);
                var p = centre + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
                int count = rng.Next(1, 11);
                for (int k = 0; k < count; k++)
                {
                    float x = p.x + Rnd(-2f, 2f), z = p.y + Rnd(-2f, 2f), height = Rnd(6f, 13f); Keep(x, z);
                    if (count > 1 && height < 7.5f) Card(Kind.Thicket, x, z, height * 1.3f, 1.2f); else Broad(Broadleaf(), x, z, height);
                    way += Rnd(-0.12f, 0.12f);
                    p += new Vector2(Mathf.Cos(way), Mathf.Sin(way)) * Rnd(6f, 17f);
                }
            }

            var mesh = new Mesh { name = "FarTrees", indexFormat = IndexFormat.UInt32 };
            mesh.SetVertices(at); mesh.SetUVs(0, uv); mesh.SetColors(col); mesh.SetTriangles(tri, 0);
            mesh.RecalculateBounds(); var box = mesh.bounds; box.Expand(60f); mesh.bounds = box; // the shader spreads the cards out from their feet
            var go = new GameObject("FarTrees");
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>(); mr.sharedMaterial = Resources.Load<Material>("Materials/FarTree");
            mr.shadowCastingMode = ShadowCastingMode.Off; mr.receiveShadows = false;
            mr.lightProbeUsage = LightProbeUsage.Off; mr.reflectionProbeUsage = ReflectionProbeUsage.Off;
            return go;
        }
    }
}

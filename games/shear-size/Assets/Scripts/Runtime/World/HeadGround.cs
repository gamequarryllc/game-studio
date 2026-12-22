using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>
    /// Where the sleeping head rests on the meadow: its shade on the ground and the grass it
    /// has pressed outward. The outline is printed by tools/blender/head.py.
    /// </summary>
    public static class HeadGround
    {
        // The head's own ground line: from the poll toward the muzzle, and the sheep's left.
        static readonly Vector2 Poll = new Vector2(98f, 2f), Along = new Vector2(38f, 12f).normalized, Left = new Vector2(-Along.y, Along.x);

        // Metres from the poll, then how far the contact reaches to the right and to the left.
        static readonly float[,] Outline =
        {
            { 0f, -7.8f, 11.0f }, { 3f, -8.7f, 11.9f }, { 6f, -10.4f, 13.4f }, { 8f, -11.2f, 13.8f }, { 10f, -11.1f, 13.7f }, { 11f, -8.7f, 12.0f },
            { 12f, -7.7f, 12.1f }, { 15f, -6.8f, 11.0f }, { 18f, -5.6f, 10.0f }, { 21f, -4.7f, 8.9f }, { 24f, -4.5f, 7.7f },
            { 27f, -4.4f, 6.7f }, { 30f, -4.0f, 5.8f }, { 33f, -3.4f, 4.9f }, { 35f, -2.5f, 4.0f }, { 36f, -1.9f, 3.5f },
            { 37f, -1.3f, 2.8f }, { 37.8f, 0.6f, 0.9f },
        };

        /// <summary>The outline as one closed loop in world x, z, anticlockwise seen from the poll's left.</summary>
        static readonly Vector2[] Loop = MakeLoop();

        static Vector2[] MakeLoop()
        {
            int n = Outline.GetLength(0); var loop = new Vector2[n * 2];
            for (int i = 0; i < n; i++)
            {
                loop[i] = Poll + Along * Outline[i, 0] + Left * Outline[i, 1];
                loop[2 * n - 1 - i] = Poll + Along * Outline[i, 0] + Left * Outline[i, 2];
            }
            return loop;
        }

        /// <summary>Metres from the outline, negative under the head; `away` points from it to open grass.</summary>
        public static float Distance(float x, float z, out Vector2 away)
        {
            var p = new Vector2(x, z); away = Vector2.zero;
            var q = p - Poll; float a = Vector2.Dot(q, Along), b = Vector2.Dot(q, Left);
            if (a < -12f || a > 50f || Mathf.Abs(b) > 26f) return 99f; // most of the meadow
            float best = float.MaxValue; bool inside = false;
            for (int i = 0, j = Loop.Length - 1; i < Loop.Length; j = i++)
            {
                Vector2 s = Loop[j], e = Loop[i] - s, d = p - s - e * Mathf.Clamp01(Vector2.Dot(p - s, e) / e.sqrMagnitude);
                if (d.sqrMagnitude < best) { best = d.sqrMagnitude; away = d; }
                if ((Loop[i].y > z) != (Loop[j].y > z) && x < (Loop[j].x - Loop[i].x) * (z - Loop[i].y) / (Loop[j].y - Loop[i].y) + Loop[i].x) inside = !inside;
            }
            best = Mathf.Sqrt(best);
            away = best > 1e-4f ? away / (inside ? -best : best) : Vector2.zero;
            return inside ? -best : best;
        }

        /// <summary>Light left on the ground this far from the chin: nearly none at the touch, and the bulk of the head overhead shades a few metres more.</summary>
        public static float Shade(float dist) => Mathf.Min(Mathf.Lerp(0.02f, 1f, Mathf.InverseLerp(-0.2f, 3.2f, dist)), Mathf.Lerp(0.20f, 1f, Mathf.SmoothStep(0f, 1f, dist / 11f)));

        /// <summary>Two rows of bent tufts along the contact, one mesh.</summary>
        public static void Tufts(Transform parent)
        {
            var mat = Resources.Load<Material>("Materials/ChinGrass");
            if (mat == null) return;
            var rng = new System.Random(17); float R() => (float)rng.NextDouble();
            var pos = new List<Vector3>(); var uv = new List<Vector4>(); var idx = new List<int>();
            for (int k = 0; k + 1 < Loop.Length; k++) // the loop's last side is under the wool at the back
            {
                Vector2 s = Loop[k], e = Loop[k + 1] - s; float len = e.magnitude; e /= len;
                var outward = new Vector2(e.y, -e.x);
                for (float t = R() * 0.15f; t < len; t += 0.17f + 0.10f * R())
                {
                    bool front = R() < 0.55f;
                    var root = s + e * t + outward * (front ? 0.15f + 0.55f * R() : -0.15f + 0.25f * R());
                    // Against the chin they stand up beside it; further out they lie flat.
                    float tall = front ? 0.20f + 0.22f * R() : 0.42f + 0.50f * R() * R() + 0.1f * R(), lean = front ? 0.45f + 0.35f * R() : 0.22f + 0.30f * R();
                    float turn = (R() - 0.5f) * 0.9f, half = 0.24f + 0.16f * R();
                    var side = (e * Mathf.Cos(turn) + outward * Mathf.Sin(turn)) * half; var push = (outward + e * (R() - 0.5f)) * lean;
                    int b = pos.Count;
                    for (int j = 0; j < 3; j++)
                    {
                        float v = j * 0.5f; var c = root + push * v * v; float y = tall * v * (1f - 0.15f * v);
                        pos.Add(new Vector3(c.x - side.x, y, c.y - side.y)); uv.Add(new Vector4(0f, v, root.x, root.y));
                        pos.Add(new Vector3(c.x + side.x, y, c.y + side.y)); uv.Add(new Vector4(1f, v, root.x, root.y));
                    }
                    for (int j = 0; j < 2; j++)
                        foreach (int c in new[] { 0, 2, 1, 1, 2, 3 }) idx.Add(b + j * 2 + c);
                }
            }
            var mesh = new Mesh { name = "ChinGrass" };
            mesh.SetVertices(pos); mesh.SetUVs(0, uv); mesh.SetTriangles(idx, 0); mesh.RecalculateBounds();
            var go = new GameObject("ChinGrass");
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = mat; r.shadowCastingMode = ShadowCastingMode.Off;
            r.lightProbeUsage = LightProbeUsage.Off; r.reflectionProbeUsage = ReflectionProbeUsage.Off;
        }
    }
}

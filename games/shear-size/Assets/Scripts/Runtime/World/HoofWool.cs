using System.Collections.Generic;
using UnityEngine;

namespace ShearSize.World
{
    /// <summary>
    /// Where the short hair of the hoof (tools/blender/hoof.py) runs up into the wool of the leg. Both are
    /// surfaces that simply cross, so this finds the two lines where they do, with all the wool on and with it
    /// shorn, and tells the shaders how far everything is from them: they mix hair and wool over that band.
    /// It also hangs locks of wool over the line, in the hoof's own mesh; they go when the wool they grow in is cut.
    /// Only for the eye: how much wool there is and where does not change.
    /// </summary>
    public static class HoofWool
    {
        public const int Rows = 27, Round = 50;             // the hairy skin of one claw in hoof.py: NU + 1 rows, points in outline()
        const int LockRows = 5, Side = 96;
        const float X0 = 104f, Z0 = 39f, Metres = 12f, Far = 2.55f; // the map of distances, one byte per centimetre
        static Texture2D map;

        /// <summary>Height of the wool (or of the skin under it) at a point of the leg, or -1 where no wool grows.</summary>
        static float Top(float x, float z, bool woolly)
        {
            float w = SheepShape.OriginalWool(x, z, true);
            return w <= 0.003f ? -1f : SheepShape.Skin(x, z) + (woolly ? w : 0f);
        }

        static float Rise(Vector3 p, float dx, float dz)
        {
            float a = Top(p.x + dx, p.z + dz, true), b = Top(p.x - dx, p.z - dz, true);
            return a < 0f || b < 0f ? 0f : a - b;
        }

        static float Above(Vector3 p, bool woolly) => p.y - Top(p.x, p.z, woolly);

        static Vector3 Cross(Vector3 over, Vector3 under, bool woolly)
        {
            for (int i = 0; i < 7; i++) { var m = (over + under) * 0.5f; if (Above(m, woolly) > 0f) over = m; else under = m; }
            return (over + under) * 0.5f;
        }

        /// <summary>Metres to the nearest point of a line, or 9 when it is farther than the shaders care about.</summary>
        static float Nearest(Vector3[] line, Bounds box, Vector3 p, out Vector3 at)
        {
            at = line[0];
            if (box.SqrDistance(p) > Far * Far) return 9f;
            float best = float.MaxValue;
            for (int i = 0; i < line.Length; i++)
            {
                float x = line[i].x - p.x, y = line[i].y - p.y, z = line[i].z - p.z, d = x * x + y * y + z * z;
                if (d < best) { best = d; at = line[i]; }
            }
            return Mathf.Sqrt(best);
        }

        public static void Dress(Mesh hoof)
        {
            var pos = new List<Vector3>(); var nrm = new List<Vector3>(); var col = new List<Color32>();
            hoof.GetVertices(pos); hoof.GetNormals(nrm); hoof.GetColors(col);
            var skin = new List<int>();
            for (int i = 0; i < col.Count; i++) if (col[i].b == 255) skin.Add(i);
            if (skin.Count != 2 * Rows * Round) { Debug.LogWarning("Shear Size: hoof.py changed its skin, see HoofWool"); return; }

            // The lines, a point for every column of the skin and claw, from the coronet up.
            var lines = new[] { new List<Vector3>(), new List<Vector3>() }; // shorn, woolly
            var crossed = new int[2 * Round]; var where = new Vector3[2 * Round];
            for (int c = 0; c < 2 * Round; c++)
            {
                Vector3 P(int r) => pos[skin[c / Round * Rows * Round + r * Round + c % Round]];
                for (int k = 0; k < 2; k++)
                {
                    int r = 1; while (r < Rows && Above(P(r), k == 1) > 0f) r++;
                    if (k == 1) crossed[c] = 0;
                    if (r == Rows || nrm[skin[c / Round * Rows * Round + r * Round + c % Round]].y < -0.3f) continue; // the underside is out of sight
                    var x = Cross(P(r - 1), P(r), k == 1);
                    if (k == 1) { crossed[c] = r; where[c] = x; }
                    lines[k].Add(x);
                }
            }
            if (lines[0].Count == 0 || lines[1].Count == 0) return;
            Locks(pos, nrm, col, skin, crossed, where, out var lockPos, out var lockNrm, out var lockCol, out var lockUv, out var lockTris);
            // Points between the columns, so that nothing is nearer to a point than to the line.
            foreach (var line in lines)
                for (int i = line.Count - 1; i > 0; i--)
                {
                    var a = line[i - 1]; var b = line[i]; float d = Vector3.Distance(a, b);
                    if (d < 1f) for (float s = 0.1f; s < d; s += 0.1f) line.Add(Vector3.Lerp(a, b, s / d));
                }

            var points = new[] { lines[0].ToArray(), lines[1].ToArray() };
            var boxes = new[] { GeometryUtility.CalculateBounds(points[0], Matrix4x4.identity), GeometryUtility.CalculateBounds(points[1], Matrix4x4.identity) };

            // x, y metres to the lines (shorn, woolly); z, w the wool to look at to know which of them counts.
            var uv = new List<Vector4>(pos.Count + lockPos.Count);
            foreach (var p in pos)
            {
                float shorn = Nearest(points[0], boxes[0], p, out _), woolly = Nearest(points[1], boxes[1], p, out var q);
                var into = new Vector2(q.x - SheepShape.LeftHoof.x, q.z - SheepShape.LeftHoof.y).normalized * 0.5f;
                uv.Add(new Vector4(shorn, woolly, q.x + into.x, q.z + into.y));
            }
            var tris = hoof.GetTriangles(0); int first = pos.Count;
            var all = new int[lockTris.Count + tris.Length];
            for (int i = 0; i < lockTris.Count; i++) all[i] = first + lockTris[i]; // in front of the hair: drawn first
            tris.CopyTo(all, lockTris.Count);
            pos.AddRange(lockPos); nrm.AddRange(lockNrm); col.AddRange(lockCol); uv.AddRange(lockUv);
            hoof.SetVertices(pos); hoof.SetNormals(nrm); hoof.SetColors(col); hoof.SetUVs(0, uv);
            hoof.SetTriangles(all, 0); hoof.RecalculateBounds();

            var px = new byte[Side * Side * 2];
            for (int j = 0; j < Side; j++)
            for (int i = 0; i < Side; i++)
            {
                float x = X0 + (i + 0.5f) * Metres / Side, z = Z0 + (j + 0.5f) * Metres / Side, y = SheepShape.Skin(x, z);
                for (int k = 0; k < 2; k++)
                    px[(j * Side + i) * 2 + k] = (byte)Mathf.RoundToInt(255f * Mathf.Clamp01(Nearest(points[k], boxes[k], new Vector3(x, y + (k == 1 ? SheepShape.OriginalWool(x, z) : 0f), z), out _) / Far));
            }
            if (map != null) { if (Application.isPlaying) Object.Destroy(map); else Object.DestroyImmediate(map); }
            map = new Texture2D(Side, Side, TextureFormat.RG16, false, true) { name = "HoofHair", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp, hideFlags = HideFlags.DontSave };
            map.SetPixelData(px, 0); map.Apply(false, true);
            Shader.SetGlobalTexture("_HoofHair", map);
            Shader.SetGlobalVector("_HoofHairRect", new Vector4(X0, Z0, 1f / Metres, 1f / Metres));
        }

        /// <summary>
        /// Locks of wool rooted just inside the edge of the fleece and hanging down over the hair, two verts to a row,
        /// root to tip. Colour: R length / 2 m, G width / 0.5 m, B 120 + side + 2 x row, A a random number.
        /// </summary>
        static void Locks(List<Vector3> pos, List<Vector3> nrm, List<Color32> col, List<int> skin, int[] crossed, Vector3[] where,
            out List<Vector3> p, out List<Vector3> n, out List<Color32> c, out List<Vector4> uv, out List<int> tris)
        {
            p = new List<Vector3>(); n = new List<Vector3>(); c = new List<Color32>(); uv = new List<Vector4>(); tris = new List<int>();
            var rng = new System.Random(4); float R(float a, float b) => a + (b - a) * (float)rng.NextDouble();
            var mid = new Vector3[LockRows]; var up = new Vector3[LockRows];
            for (int k = 0; k < 2 * Round; k++)
            {
                int side = k / Round, a = k % Round, b = (a + 1) % Round, k2 = side * Round + b;
                if (crossed[k] == 0 || crossed[k2] == 0) continue;
                float wide = Vector3.Distance(where[k], where[k2]);
                if (wide > 1f) continue;
                int At(int r, int j) => skin[side * Rows * Round + r * Round + j];
                for (float left = wide * PerMetre; left > 0f; left -= 1f)
                {
                    if (R(0f, 1f) > left) break;
                    float f = R(0f, 1f), join = Mathf.Lerp(crossed[k], crossed[k2], f);
                    var on = Vector3.Lerp(where[k], where[k2], f);
                    // They come in bunches: long here, hardly any there.
                    float bunch = Mathf.PerlinNoise(on.x * 1.7f + on.y * 1.3f + 5f, on.z * 1.9f + on.y * 1.1f + 9f);
                    float back = R(0.06f, 0.65f), hang = Mathf.Lerp(0.30f, 2.1f, Mathf.Clamp01(bunch * 2f - 0.6f)) * R(0.4f, 1.1f);
                    float width = R(0.13f, 0.32f), lift = R(0.03f, 0.10f), bend = R(-0.22f, 0.22f), length = back + hang;
                    // Along the skin, straight up and down the leg.
                    Vector3 Down(float s, out Vector3 normal)
                    {
                        var last = on; normal = Vector3.up; float gone = 0f; int step = s < 0f ? 1 : -1;
                        for (int r = step > 0 ? Mathf.Max(crossed[k], crossed[k2]) : Mathf.Min(crossed[k], crossed[k2]) - 1; r >= 0 && r < Rows; r += step)
                        {
                            var q = Vector3.Lerp(pos[At(r, a)], pos[At(r, b)], f); normal = Vector3.Lerp(nrm[At(r, a)], nrm[At(r, b)], f).normalized;
                            float d = Vector3.Distance(last, q);
                            if (gone + d >= Mathf.Abs(s)) return Vector3.Lerp(last, q, (Mathf.Abs(s) - gone) / Mathf.Max(d, 1e-4f));
                            gone += d; last = q;
                        }
                        return last;
                    }
                    for (int m = 0; m < LockRows; m++)
                    {
                        float t = m / (LockRows - 1f);
                        var q = Down(t * length - back, out up[m]);
                        q.y = Mathf.Max(q.y, Top(q.x, q.z, true));
                        mid[m] = q + up[m] * (m == 0 ? -0.05f : lift * (1.25f - t));
                    }
                    if (mid[LockRows - 1].y < 0.12f) continue;
                    // At the root it faces the way the fleece does, so no edge shows where it comes out.
                    const float e2 = 0.15f; var at = mid[0]; float hx = Rise(at, e2, 0f), hz = Rise(at, 0f, e2);
                    var fleece = new Vector3(-hx, 2f * e2, -hz).normalized;
                    for (int m = 0; m < LockRows; m++) up[m] = Vector3.Slerp(fleece, up[m], m / (LockRows - 1f) * 0.8f);
                    var root = mid[0]; byte tone = (byte)rng.Next(256); int first = p.Count;
                    for (int m = 0; m < LockRows; m++)
                    {
                        float t = m / (LockRows - 1f);
                        var along = (mid[Mathf.Min(m + 1, LockRows - 1)] - mid[Mathf.Max(m - 1, 0)]).normalized; var across = Vector3.Cross(up[m], along).normalized;
                        for (int e = 0; e < 2; e++)
                        {
                            p.Add(mid[m] + across * ((e - 0.5f) * width + bend * t * t * length));
                            n.Add((up[m] + across * ((e - 0.5f) * 0.9f)).normalized);
                            c.Add(new Color32((byte)Mathf.Clamp(length * 127.5f, 0f, 255f), (byte)(width * 510f), (byte)(120 + e + 2 * m), tone));
                            uv.Add(new Vector4(root.y, 0f, root.x, root.z));
                        }
                    }
                    for (int m = 0; m < LockRows - 1; m++)
                    {
                        int o = first + 2 * m; var face = Vector3.Cross(p[o + 1] - p[o], p[o + 3] - p[o]);
                        bool turn = Vector3.Dot(face, up[m]) < 0f;
                        foreach (int i in turn ? new[] { 0, 3, 1, 0, 2, 3 } : new[] { 0, 1, 3, 0, 3, 2 }) tris.Add(o + i);
                    }
                }
            }
            Debug.Log($"[hoof] {p.Count / (2 * LockRows)} locks of wool over the hair");
        }
        const float PerMetre = 32f;
    }
}

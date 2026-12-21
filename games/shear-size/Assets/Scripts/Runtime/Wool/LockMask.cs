using UnityEngine;

namespace ShearSize.Wool
{
    /// <summary>
    /// A tiling 512² mask of wool locks (staples), about 1.2 cm across when the
    /// texture tiles every 0.32 m. R = the lock's length threshold, G = distance to
    /// the lock centre (0 at the centre, 1 at the edge), B = lock id.
    /// </summary>
    public static class LockMask
    {
        public static Texture2D Create(int size = 512, int cells = 27, int seed = 7)
        {
            var rng = new System.Random(seed);
            var centres = new Vector2[cells * cells];
            var thresh = new float[cells * cells];
            var ids = new float[cells * cells];
            for (int k = 0; k < centres.Length; k++)
            {
                centres[k] = new Vector2((float)rng.NextDouble(), (float)rng.NextDouble());
                thresh[k] = 0.55f + 0.45f * (float)rng.NextDouble();
                ids[k] = (float)rng.NextDouble();
            }
            var px = new Color32[size * size];
            float cellPx = size / (float)cells;
            for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++)
            {
                float gx = x / cellPx, gy = y / cellPx;
                int cx = Mathf.FloorToInt(gx), cy = Mathf.FloorToInt(gy);
                float best = 9f, second = 9f; int bestK = 0;
                for (int oy = -1; oy <= 1; oy++)
                for (int ox = -1; ox <= 1; ox++)
                {
                    int nx = cx + ox, ny = cy + oy;
                    int wx = (nx % cells + cells) % cells, wy = (ny % cells + cells) % cells;
                    int k = wy * cells + wx;
                    var c = new Vector2(nx + centres[k].x, ny + centres[k].y);
                    float d = Vector2.Distance(new Vector2(gx, gy), c);
                    if (d < best) { second = best; best = d; bestK = k; }
                    else if (d < second) second = d;
                }
                // Edge distance: 0 at the centre, 1 where two locks meet.
                float edge = Mathf.Clamp01(best / Mathf.Max(0.0001f, (best + second) * 0.5f));
                px[y * size + x] = new Color32(
                    (byte)(thresh[bestK] * 255f), (byte)(edge * 255f), (byte)(ids[bestK] * 255f), 255);
            }
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, true, true)
            {
                name = "WoolLocks", wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Bilinear,
                anisoLevel = 2, hideFlags = HideFlags.DontSave,
            };
            tex.SetPixels32(px);
            tex.Apply(true, true);
            return tex;
        }
    }
}

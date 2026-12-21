using System;
using ShearSize.World;
using Unity.Collections;
using UnityEngine;

namespace ShearSize.Wool
{
    /// <summary>
    /// The fine cut grid: 1024 x 1024 cells of 3.125 cm over a 32 m patch.
    /// The CPU arrays are the truth; the GPU mirrors them in R16 textures
    /// (0-65535 = 0-8 m) that the wool shader reads.
    /// </summary>
    public sealed class WoolField : IDisposable
    {
        public const int Res = 1024;
        public const float Cell = 0.03125f;
        public const float MaxHeight = 8f;
        public const float Size = Res * Cell;
        public const float WoolUnitM3 = 0.01f;
        const float Stubble = 0.004f;
        const int Tile = 64;

        public readonly Vector2 Origin;
        NativeArray<ushort> cur, orig, skin;
        readonly Texture2D curTex, origTex, skinTex, scratch;
        NativeArray<ushort> scratchData;

        public Texture CurrentTexture => curTex;
        public Texture OriginalTexture => origTex;
        public Texture SkinTexture => skinTex;

        public WoolField(Vector2 origin)
        {
            Origin = origin;
            int n = Res * Res;
            cur = new NativeArray<ushort>(n, Allocator.Persistent);
            orig = new NativeArray<ushort>(n, Allocator.Persistent);
            skin = new NativeArray<ushort>(n, Allocator.Persistent);
            for (int j = 0; j < Res; j++)
            {
                float z = origin.y + (j + 0.5f) * Cell;
                for (int i = 0; i < Res; i++)
                {
                    float x = origin.x + (i + 0.5f) * Cell;
                    float s = SheepShape.Skin(x, z);
                    float w = SheepShape.OriginalWool(x, z, true);
                    int k = j * Res + i;
                    skin[k] = Encode(s);
                    orig[k] = Encode(s + w);
                    cur[k] = orig[k];
                }
            }
            curTex = MakeTexture("WoolCurrent", Res);
            origTex = MakeTexture("WoolOriginal", Res);
            skinTex = MakeTexture("WoolSkin", Res);
            curTex.SetPixelData(cur, 0); curTex.Apply(false, false);
            origTex.SetPixelData(orig, 0); origTex.Apply(false, true);
            skinTex.SetPixelData(skin, 0); skinTex.Apply(false, true);
            scratch = MakeTexture("WoolScratch", Tile);
            scratchData = new NativeArray<ushort>(Tile * Tile, Allocator.Persistent);
            BindGlobals();
        }

        static Texture2D MakeTexture(string name, int res)
        {
            return new Texture2D(res, res, TextureFormat.R16, false, true)
            {
                name = name, filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp,
                hideFlags = HideFlags.DontSave,
            };
        }

        public void BindGlobals()
        {
            Shader.SetGlobalTexture("_WoolCur", curTex);
            Shader.SetGlobalTexture("_WoolOrig", origTex);
            Shader.SetGlobalTexture("_WoolSkin", skinTex);
            Shader.SetGlobalVector("_WoolOrigin", new Vector4(Origin.x, Origin.y, Size, Cell));
        }

        static ushort Encode(float h) => (ushort)Mathf.Clamp(Mathf.RoundToInt(h / MaxHeight * 65535f), 0, 65535);
        static float Decode(ushort v) => v * (MaxHeight / 65535f);

        public bool Contains(float x, float z) =>
            x >= Origin.x && z >= Origin.y && x < Origin.x + Size && z < Origin.y + Size;

        /// <summary>Surface height (skin plus remaining wool), bilinear.</summary>
        public float SurfaceHeight(float x, float z) => Sample(cur, x, z);
        public float SkinHeight(float x, float z) => Sample(skin, x, z);
        public float OriginalSurface(float x, float z) => Sample(orig, x, z);
        public Vector3 SurfaceAt(Vector3 p) => new Vector3(p.x, SurfaceHeight(p.x, p.z), p.z);
        public float WoolDepth(float x, float z) => Mathf.Max(0f, Sample(cur, x, z) - Sample(skin, x, z));

        float Sample(NativeArray<ushort> a, float x, float z)
        {
            float fx = (x - Origin.x) / Cell - 0.5f, fz = (z - Origin.y) / Cell - 0.5f;
            int i = Mathf.Clamp(Mathf.FloorToInt(fx), 0, Res - 2), j = Mathf.Clamp(Mathf.FloorToInt(fz), 0, Res - 2);
            float tx = Mathf.Clamp01(fx - i), tz = Mathf.Clamp01(fz - j);
            float a00 = Decode(a[j * Res + i]), a10 = Decode(a[j * Res + i + 1]);
            float a01 = Decode(a[(j + 1) * Res + i]), a11 = Decode(a[(j + 1) * Res + i + 1]);
            return Mathf.Lerp(Mathf.Lerp(a00, a10, tx), Mathf.Lerp(a01, a11, tx), tz);
        }

        public double TotalWool()
        {
            double m = 0;
            for (int k = 0; k < cur.Length; k++) m += Math.Max(0, cur[k] - skin[k]);
            return m * (MaxHeight / 65535.0) * Cell * Cell / WoolUnitM3;
        }

        /// <summary>
        /// A scissor snip: a disc of the given width that takes up to `depth` off the
        /// top, with a cosine falloff on the outer 20% and ±30% raggedness.
        /// Returns wool removed, in wool units.
        /// </summary>
        public double Snip(Vector2 centre, float width, float depth, int seed)
        {
            float r = width * 0.5f;
            var rng = new System.Random(seed);
            float phase = (float)rng.NextDouble() * 100f;
            return Stamp(centre - Vector2.one * r, centre + Vector2.one * r, (x, z) =>
            {
                float d = Vector2.Distance(new Vector2(x, z), centre) / r;
                if (d >= 1f) return 0f;
                float fall = d < 0.8f ? 1f : 0.5f + 0.5f * Mathf.Cos((d - 0.8f) / 0.2f * Mathf.PI);
                float rag = 1f + 0.3f * (Mathf.PerlinNoise(x * 40f + phase, z * 40f) * 2f - 1f);
                return depth * fall * rag;
            }, false);
        }

        /// <summary>
        /// A clippers pass from a to b: everything within the bar is cut down to
        /// stubble, up to `bite` deep. Cosine edges on the outer 10%.
        /// </summary>
        public double Stripe(Vector2 a, Vector2 b, float width, float bite)
        {
            float half = width * 0.5f;
            var min = Vector2.Min(a, b) - Vector2.one * half;
            var max = Vector2.Max(a, b) + Vector2.one * half;
            Vector2 ab = b - a; float len2 = Mathf.Max(ab.sqrMagnitude, 1e-6f);
            return Stamp(min, max, (x, z) =>
            {
                var p = new Vector2(x, z);
                float t = Mathf.Clamp01(Vector2.Dot(p - a, ab) / len2);
                float d = Vector2.Distance(p, a + ab * t) / half;
                if (d >= 1f) return 0f;
                float fall = d < 0.9f ? 1f : 0.5f + 0.5f * Mathf.Cos((d - 0.9f) / 0.1f * Mathf.PI);
                return bite * fall;
            }, true);
        }

        double Stamp(Vector2 min, Vector2 max, Func<float, float, float> cutAt, bool toStubble)
        {
            int i0 = Mathf.Clamp(Mathf.FloorToInt((min.x - Origin.x) / Cell), 0, Res - 1);
            int j0 = Mathf.Clamp(Mathf.FloorToInt((min.y - Origin.y) / Cell), 0, Res - 1);
            int i1 = Mathf.Clamp(Mathf.CeilToInt((max.x - Origin.x) / Cell), 0, Res - 1);
            int j1 = Mathf.Clamp(Mathf.CeilToInt((max.y - Origin.y) / Cell), 0, Res - 1);
            long removed = 0;
            ushort stub = Encode(Stubble);
            for (int j = j0; j <= j1; j++)
            {
                float z = Origin.y + (j + 0.5f) * Cell;
                for (int i = i0; i <= i1; i++)
                {
                    float x = Origin.x + (i + 0.5f) * Cell;
                    float c = cutAt(x, z);
                    if (c <= 0f) continue;
                    int k = j * Res + i;
                    int floor = skin[k] + stub;
                    int before = cur[k];
                    if (before <= floor) continue;
                    int cut = Mathf.RoundToInt(c / MaxHeight * 65535f);
                    int after = Math.Max(floor, before - cut);
                    cur[k] = (ushort)after;
                    removed += before - after;
                }
            }
            Upload(i0, j0, i1 - i0 + 1, j1 - j0 + 1);
            return removed * (MaxHeight / 65535.0) * Cell * Cell / WoolUnitM3;
        }

        /// <summary>How much has been cut from each cell (original minus current), for saving.</summary>
        public byte[] ExportCut()
        {
            var bytes = new byte[Res * Res * 2];
            for (int k = 0; k < Res * Res; k++)
            {
                int d = orig[k] - cur[k];
                bytes[2 * k] = (byte)d; bytes[2 * k + 1] = (byte)(d >> 8);
            }
            return bytes;
        }

        /// <summary>Restores a saved cut and uploads the whole grid.</summary>
        public void ImportCut(byte[] bytes)
        {
            if (bytes == null || bytes.Length != Res * Res * 2) return;
            for (int k = 0; k < Res * Res; k++)
            {
                int d = bytes[2 * k] | (bytes[2 * k + 1] << 8);
                cur[k] = (ushort)Math.Max(skin[k], orig[k] - d);
            }
            curTex.SetPixelData(cur, 0); curTex.Apply(false, false);
        }

        /// <summary>Copies a dirty rectangle of the CPU grid to the GPU, 64 x 64 at a time.</summary>
        void Upload(int x, int y, int w, int h)
        {
            for (int ty = y; ty < y + h; ty += Tile)
            for (int tx = x; tx < x + w; tx += Tile)
            {
                int tw = Math.Min(Tile, x + w - tx), th = Math.Min(Tile, y + h - ty);
                for (int r = 0; r < th; r++)
                    NativeArray<ushort>.Copy(cur, (ty + r) * Res + tx, scratchData, r * Tile, tw);
                scratch.SetPixelData(scratchData, 0);
                scratch.Apply(false, false);
                Graphics.CopyTexture(scratch, 0, 0, 0, 0, tw, th, curTex, 0, 0, tx, ty);
            }
        }

        public void Dispose()
        {
            if (cur.IsCreated) cur.Dispose();
            if (orig.IsCreated) orig.Dispose();
            if (skin.IsCreated) skin.Dispose();
            if (scratchData.IsCreated) scratchData.Dispose();
            DestroySafe(curTex); DestroySafe(origTex); DestroySafe(skinTex); DestroySafe(scratch);
        }

        static void DestroySafe(UnityEngine.Object o)
        {
            if (o == null) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(o); else UnityEngine.Object.DestroyImmediate(o);
        }
    }
}

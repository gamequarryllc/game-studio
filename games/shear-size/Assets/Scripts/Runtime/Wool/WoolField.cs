using System;
using System.Collections.Generic;
using System.IO;
using ShearSize.World;
using Unity.Collections;
using UnityEngine;

namespace ShearSize.Wool
{
    /// <summary>
    /// The fine cut grid: a 32 m window of 1024 x 1024 cells (3.125 cm) that
    /// follows the player over the whole sheep (feel spec 3, "full game").
    ///
    /// Cells are stored by their global index modulo 1024, so the window moves
    /// a 2 m tile at a time without shifting memory: a tile that leaves hands its
    /// slot to the tile that enters. Cut tiles that leave are kept in a sparse
    /// store and come back when the player does. A coarse 0.5 m map of how much
    /// of each spot has been shorn shows cuts on the far body and is saved too. Beside it
    /// goes how much of the spot has been cut at all, however lightly: that is what shows
    /// clean wool from afar, where a cut may take only 3% of a 4.8 m fleece.
    ///
    /// The CPU arrays are the truth; the GPU mirrors them in R16 textures
    /// (0-65535 = 0-48 m) with repeat wrapping, read by the wool shader.
    /// </summary>
    public sealed class WoolField : IDisposable
    {
        public const int Res = 1024;
        public const float Cell = 0.03125f;
        public const float MaxHeight = 48f; // skin 34.5 m plus 4.8 m of saddle wool and lumps; 0.7 mm steps
        public const float Size = Res * Cell;
        public const float WoolUnitM3 = 0.01f;
        const float Stubble = 0.004f;
        const int Tile = 64;
        const int Tiles = Res / Tile;           // 16 tile slots per side
        public const float TileMeters = Tile * Cell; // 2 m

        // The coarse shorn map covers the whole sheep at 0.5 m.
        public static readonly Vector2 MapMin = new Vector2(-96f, -68f);
        public const float MapCell = 0.5f;
        public const int MapW = 448, MapH = 272;
        const int MapSub = (int)(MapCell / Cell); // 16 fine cells per map cell

        /// <summary>Lower-left corner of the window the field is moving to (tile aligned).</summary>
        public Vector2 Origin { get; private set; }
        /// <summary>The part of the window that is loaded and can be drawn and cut.</summary>
        public Rect Ready { get; private set; }

        NativeArray<ushort> cur, orig, skin;
        readonly Vector2Int[] slotTile = new Vector2Int[Tiles * Tiles];
        readonly bool[] slotReady = new bool[Tiles * Tiles];
        readonly bool[] slotCut = new bool[Tiles * Tiles];
        readonly Dictionary<long, ushort[]> store = new Dictionary<long, ushort[]>();
        readonly Queue<Vector2Int> pending = new Queue<Vector2Int>();
        readonly byte[] map = new byte[MapW * MapH];
        readonly byte[] bare = new byte[MapW * MapH];   // share of the spot's ground that has been cut
        readonly byte[] mapPixels = new byte[MapW * MapH * 2];
        static readonly int CutShows = Mathf.RoundToInt(0.015f / MaxHeight * 65535f);
        bool mapDirty;

        readonly Texture2D curTex, origTex, skinTex, scratch, mapTex;
        NativeArray<ushort> scratchData;
        readonly System.Diagnostics.Stopwatch watch = new System.Diagnostics.Stopwatch();

        public Texture CurrentTexture => curTex;
        public Texture OriginalTexture => origTex;
        public Texture SkinTexture => skinTex;
        public Texture ShornMap => mapTex;
        public bool Loading => pending.Count > 0;

        public WoolField(Vector2 origin)
        {
            int n = Res * Res;
            cur = new NativeArray<ushort>(n, Allocator.Persistent);
            orig = new NativeArray<ushort>(n, Allocator.Persistent);
            skin = new NativeArray<ushort>(n, Allocator.Persistent);
            for (int s = 0; s < slotTile.Length; s++) slotTile[s] = new Vector2Int(int.MinValue, int.MinValue);
            curTex = MakeTexture("WoolCurrent", Res);
            origTex = MakeTexture("WoolOriginal", Res);
            skinTex = MakeTexture("WoolSkin", Res);
            scratch = MakeTexture("WoolScratch", Tile);
            scratch.wrapMode = TextureWrapMode.Clamp;
            scratchData = new NativeArray<ushort>(Tile * Tile, Allocator.Persistent);
            mapTex = new Texture2D(MapW, MapH, TextureFormat.RG16, false, true)
            {
                name = "WoolShornMap", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp,
                hideFlags = HideFlags.DontSave,
            };
            UploadMap();
            Origin = Snap(origin);
            Ready = new Rect(Origin, Vector2.zero);
            EnqueueWindow();
            Pump(float.PositiveInfinity);
            BindGlobals();
        }

        static Texture2D MakeTexture(string name, int res)
        {
            return new Texture2D(res, res, TextureFormat.R16, false, true)
            {
                name = name, filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Repeat,
                hideFlags = HideFlags.DontSave,
            };
        }

        public void BindGlobals()
        {
            Shader.SetGlobalTexture("_WoolCur", curTex);
            Shader.SetGlobalTexture("_WoolOrig", origTex);
            Shader.SetGlobalTexture("_WoolSkin", skinTex);
            Shader.SetGlobalVector("_WoolOrigin", new Vector4(0f, 0f, Size, Cell));
            Shader.SetGlobalTexture("_WoolShornMap", mapTex);
            Shader.SetGlobalVector("_WoolShornRect", new Vector4(MapMin.x, MapMin.y, 1f / (MapW * MapCell), 1f / (MapH * MapCell)));
            BindWindow();
        }

        void BindWindow()
        {
            var r = Ready;
            Shader.SetGlobalVector("_WoolWindow", new Vector4(r.xMin, r.yMin, r.xMax, r.yMax));
            ShearSize.World.Breathing.SetWindow(new Vector4(r.xMin, r.yMin, r.xMax, r.yMax));
        }

        static Vector2 Snap(Vector2 p) =>
            new Vector2(Mathf.Round(p.x / TileMeters) * TileMeters, Mathf.Round(p.y / TileMeters) * TileMeters);

        // ---- moving the window ------------------------------------------------

        /// <summary>
        /// Keeps the window centred on a point: once it is more than 4 m off
        /// centre, the window moves and the tiles that come into it are queued.
        /// With immediate, everything is loaded before this returns.
        /// </summary>
        public void Follow(Vector3 p, bool immediate = false)
        {
            float cx = Origin.x + Size * 0.5f, cz = Origin.y + Size * 0.5f;
            if (!immediate && Mathf.Abs(p.x - cx) < 5f && Mathf.Abs(p.z - cz) < 5f) return;
            var want = Snap(new Vector2(p.x, p.z) - Vector2.one * (Size * 0.5f));
            if (want != Origin)
            {
                Origin = want;
                var next = new Rect(Origin, Vector2.one * Size);
                Ready = Intersect(Ready, next);
                EnqueueWindow();
            }
            if (immediate) Pump(float.PositiveInfinity);
            BindWindow();
        }

        void EnqueueWindow()
        {
            pending.Clear();
            int t0 = Mathf.RoundToInt(Origin.x / TileMeters), u0 = Mathf.RoundToInt(Origin.y / TileMeters);
            // Nearest the centre first, so the player's surroundings arrive before the corners.
            var list = new List<Vector2Int>();
            for (int u = u0; u < u0 + Tiles; u++)
            for (int t = t0; t < t0 + Tiles; t++)
            {
                var key = new Vector2Int(t, u);
                int s = SlotOf(t, u);
                if (slotReady[s] && slotTile[s] == key) continue;
                list.Add(key);
            }
            float cx = t0 + Tiles * 0.5f, cu = u0 + Tiles * 0.5f;
            list.Sort((a, b) => ((a.x + 0.5f - cx) * (a.x + 0.5f - cx) + (a.y + 0.5f - cu) * (a.y + 0.5f - cu))
                .CompareTo((b.x + 0.5f - cx) * (b.x + 0.5f - cx) + (b.y + 0.5f - cu) * (b.y + 0.5f - cu)));
            foreach (var k in list) pending.Enqueue(k);
            if (pending.Count == 0) Ready = new Rect(Origin, Vector2.one * Size);
        }

        static Rect Intersect(Rect a, Rect b)
        {
            float x0 = Mathf.Max(a.xMin, b.xMin), y0 = Mathf.Max(a.yMin, b.yMin);
            float x1 = Mathf.Min(a.xMax, b.xMax), y1 = Mathf.Min(a.yMax, b.yMax);
            return x1 > x0 && y1 > y0 ? Rect.MinMaxRect(x0, y0, x1, y1) : new Rect(b.position, Vector2.zero);
        }

        /// <summary>Loads queued tiles for up to `budgetMs`, at least one, and uploads the shorn map.</summary>
        public void Pump(float budgetMs = 3f)
        {
            if (pending.Count > 0)
            {
                watch.Restart();
                do LoadTile(pending.Dequeue());
                while (pending.Count > 0 && watch.Elapsed.TotalMilliseconds < budgetMs);
                if (pending.Count == 0) { Ready = new Rect(Origin, Vector2.one * Size); BindWindow(); }
            }
            if (mapDirty) { UploadMap(); mapDirty = false; }
        }

        void UploadMap()
        {
            for (int k = 0; k < map.Length; k++) { mapPixels[2 * k] = map[k]; mapPixels[2 * k + 1] = bare[k]; }
            mapTex.SetPixelData(mapPixels, 0); mapTex.Apply(false, false);
        }

        /// <summary>How much of the ground round a spot has been cut at all (0 to 1).</summary>
        public float Bared(float x, float z)
        {
            int i = Mathf.FloorToInt((x - MapMin.x) / MapCell), j = Mathf.FloorToInt((z - MapMin.y) / MapCell);
            return i < 0 || j < 0 || i >= MapW || j >= MapH ? 0f : bare[j * MapW + i] / 255f;
        }

        /// <summary>The cut ground of a tile that is not loaded, from its stored cut.</summary>
        void BareFromStore(Vector2Int t, ushort[] cut)
        {
            int m0 = Mathf.FloorToInt((t.x * TileMeters - MapMin.x) / MapCell), n0 = Mathf.FloorToInt((t.y * TileMeters - MapMin.y) / MapCell);
            for (int n = 0; n < Tile / MapSub; n++)
            for (int m = 0; m < Tile / MapSub; m++)
            {
                if (m0 + m < 0 || n0 + n < 0 || m0 + m >= MapW || n0 + n >= MapH) continue;
                int count = 0;
                for (int j = 0; j < MapSub; j++)
                for (int i = 0; i < MapSub; i++)
                    if (cut[(n * MapSub + j) * Tile + m * MapSub + i] >= CutShows) count++;
                bare[(n0 + n) * MapW + m0 + m] = (byte)(count * 255 / (MapSub * MapSub));
            }
        }

        static int SlotOf(int t, int u) => (u & (Tiles - 1)) * Tiles + (t & (Tiles - 1));
        static long Key(Vector2Int t) => ((long)t.x << 32) ^ (uint)t.y;
        static int Index(int gi, int gj) => (gj & (Res - 1)) * Res + (gi & (Res - 1));

        void LoadTile(Vector2Int t)
        {
            int s = SlotOf(t.x, t.y);
            if (slotReady[s] && slotTile[s] != t && slotCut[s]) store[Key(slotTile[s])] = CutOf(slotTile[s]);
            int gi0 = t.x * Tile, gj0 = t.y * Tile;
            store.TryGetValue(Key(t), out var saved);
            for (int j = 0; j < Tile; j++)
            {
                float z = (gj0 + j + 0.5f) * Cell;
                for (int i = 0; i < Tile; i++)
                {
                    float x = (gi0 + i + 0.5f) * Cell;
                    float sk = SheepShape.Skin(x, z);
                    float w = SheepShape.OriginalWool(x, z, true);
                    int k = Index(gi0 + i, gj0 + j);
                    skin[k] = Encode(sk);
                    orig[k] = Encode(sk + w);
                    cur[k] = saved == null ? orig[k] : (ushort)Math.Max(skin[k], orig[k] - saved[j * Tile + i]);
                }
            }
            if (saved != null) store.Remove(Key(t));
            slotTile[s] = t; slotReady[s] = true; slotCut[s] = saved != null;
            UploadTile(t, origTex, orig); UploadTile(t, skinTex, skin); UploadTile(t, curTex, cur);
        }

        ushort[] CutOf(Vector2Int t)
        {
            var a = new ushort[Tile * Tile];
            int gi0 = t.x * Tile, gj0 = t.y * Tile;
            for (int j = 0; j < Tile; j++)
                for (int i = 0; i < Tile; i++)
                {
                    int k = Index(gi0 + i, gj0 + j);
                    a[j * Tile + i] = (ushort)Math.Max(0, orig[k] - cur[k]);
                }
            return a;
        }

        void UploadTile(Vector2Int t, Texture2D tex, NativeArray<ushort> src)
        {
            int sx = (t.x & (Tiles - 1)) * Tile, sy = (t.y & (Tiles - 1)) * Tile;
            for (int r = 0; r < Tile; r++)
                NativeArray<ushort>.Copy(src, (sy + r) * Res + sx, scratchData, r * Tile, Tile);
            scratch.SetPixelData(scratchData, 0);
            scratch.Apply(false, false);
            Graphics.CopyTexture(scratch, 0, 0, 0, 0, Tile, Tile, tex, 0, 0, sx, sy);
        }

        // ---- reading ----------------------------------------------------------

        static ushort Encode(float h) => (ushort)Mathf.Clamp(Mathf.RoundToInt(h / MaxHeight * 65535f), 0, 65535);
        static float Decode(ushort v) => v * (MaxHeight / 65535f);

        static int CellOf(float x) => Mathf.FloorToInt(x / Cell);
        static int TileOf(int g) => g >> 6; // floor division by 64, negatives included

        bool Resident(int gi, int gj)
        {
            int t = TileOf(gi), u = TileOf(gj), s = SlotOf(t, u);
            return slotReady[s] && slotTile[s].x == t && slotTile[s].y == u;
        }

        /// <summary>Whether this spot is loaded and can be cut.</summary>
        public bool Contains(float x, float z) => Resident(CellOf(x), CellOf(z));

        /// <summary>Surface height (skin plus remaining wool), bilinear.</summary>
        public float SurfaceHeight(float x, float z) => Sample(cur, x, z);
        public float SkinHeight(float x, float z) => Sample(skin, x, z);
        public float OriginalSurface(float x, float z) => Sample(orig, x, z);
        public Vector3 SurfaceAt(Vector3 p) => new Vector3(p.x, SurfaceHeight(p.x, p.z), p.z);
        public float WoolDepth(float x, float z) => Mathf.Max(0f, Sample(cur, x, z) - Sample(skin, x, z));

        /// <summary>Fraction of the original wool shorn off round a spot, from the 0.5 m map (0 to 1).</summary>
        public float Shorn(float x, float z)
        {
            int i = Mathf.FloorToInt((x - MapMin.x) / MapCell), j = Mathf.FloorToInt((z - MapMin.y) / MapCell);
            if (i < 0 || j < 0 || i >= MapW || j >= MapH) return 0f;
            return map[j * MapW + i] / 255f;
        }

        /// <summary>Wool depth anywhere on the sheep: exact in the window, from the shorn map outside it.</summary>
        public float WoolDepthAnywhere(float x, float z) =>
            Contains(x, z) ? WoolDepth(x, z) : SheepShape.OriginalWool(x, z) * (1f - Shorn(x, z));

        float Sample(NativeArray<ushort> a, float x, float z)
        {
            float fx = x / Cell - 0.5f, fz = z / Cell - 0.5f;
            int i = Mathf.FloorToInt(fx), j = Mathf.FloorToInt(fz);
            float tx = fx - i, tz = fz - j;
            float a00 = Decode(a[Index(i, j)]), a10 = Decode(a[Index(i + 1, j)]);
            float a01 = Decode(a[Index(i, j + 1)]), a11 = Decode(a[Index(i + 1, j + 1)]);
            return Mathf.Lerp(Mathf.Lerp(a00, a10, tx), Mathf.Lerp(a01, a11, tx), tz);
        }

        /// <summary>Wool left in the loaded window, in wool units.</summary>
        public double TotalWool()
        {
            double m = 0;
            for (int k = 0; k < cur.Length; k++) m += Math.Max(0, cur[k] - skin[k]);
            return m * (MaxHeight / 65535.0) * Cell * Cell / WoolUnitM3;
        }

        // ---- cutting ----------------------------------------------------------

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
            });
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
            });
        }

        double Stamp(Vector2 min, Vector2 max, Func<float, float, float> cutAt)
        {
            int i0 = CellOf(min.x), j0 = CellOf(min.y), i1 = CellOf(max.x), j1 = CellOf(max.y);
            long removed = 0;
            ushort stub = Encode(Stubble);
            for (int j = j0; j <= j1; j++)
            {
                float z = (j + 0.5f) * Cell;
                for (int i = i0; i <= i1; i++)
                {
                    if (!Resident(i, j)) continue;
                    float x = (i + 0.5f) * Cell;
                    float c = cutAt(x, z);
                    if (c <= 0f) continue;
                    int k = Index(i, j);
                    int floor = skin[k] + stub;
                    int before = cur[k];
                    if (before <= floor) continue;
                    int cut = Mathf.RoundToInt(c / MaxHeight * 65535f);
                    int after = Math.Max(floor, before - cut);
                    cur[k] = (ushort)after;
                    removed += before - after;
                }
            }
            if (removed > 0)
            {
                for (int u = TileOf(j0); u <= TileOf(j1); u++)
                for (int t = TileOf(i0); t <= TileOf(i1); t++)
                {
                    if (!Resident(t * Tile, u * Tile)) continue;
                    slotCut[SlotOf(t, u)] = true;
                    UploadTile(new Vector2Int(t, u), curTex, cur);
                }
                RefreshMap(i0, j0, i1, j1);
            }
            return removed * (MaxHeight / 65535.0) * Cell * Cell / WoolUnitM3;
        }

        // ---- cutting anywhere (helpers far from the player) ------------------

        float[] mapWool;  // original wool depth at each shorn-map cell, filled on demand
        float bareAccum;
        float[] mapAccum; // fractions of a map step cut outside the window, not yet shown

        float MapWool(int m, int n)
        {
            if (mapWool == null) { mapWool = new float[MapW * MapH]; for (int k = 0; k < mapWool.Length; k++) mapWool[k] = -1f; }
            int k2 = n * MapW + m;
            if (mapWool[k2] < 0f) mapWool[k2] = SheepShape.OriginalWool(MapMin.x + (m + 0.5f) * MapCell, MapMin.y + (n + 0.5f) * MapCell);
            return mapWool[k2];
        }

        /// <summary>
        /// A stripe that may fall outside the loaded window (Baa-bots shear the whole
        /// sheep). Loaded cells are cut exactly; the rest go into the stored cut,
        /// counted against the original wool of their 0.5 m map cell, and the shorn
        /// map is nudged so the far body shows the stripe at once.
        /// </summary>
        public double StripeAnywhere(Vector2 a, Vector2 b, float width, float bite)
        {
            float half = width * 0.5f;
            var min = Vector2.Min(a, b) - Vector2.one * half;
            var max = Vector2.Max(a, b) + Vector2.one * half;
            // Helpers drive in short steps, one call per step: each step cuts only the slab
            // from a up to b (flat ends), so consecutive steps meet without cutting twice.
            Vector2 ab = b - a; float len2 = Mathf.Max(ab.sqrMagnitude, 1e-6f);
            int i0 = CellOf(min.x), j0 = CellOf(min.y), i1 = CellOf(max.x), j1 = CellOf(max.y);
            double removedM = 0;
            bool loadedHit = false;
            ushort stub = Encode(Stubble);
            for (int j = j0; j <= j1; j++)
            {
                float z = (j + 0.5f) * Cell;
                for (int i = i0; i <= i1; i++)
                {
                    float x = (i + 0.5f) * Cell;
                    var p = new Vector2(x, z);
                    float t = Vector2.Dot(p - a, ab) / len2;
                    if (t < 0f || t >= 1f) continue;
                    float d = Vector2.Distance(p, a + ab * t) / half;
                    if (d >= 1f) continue;
                    float c = bite * (d < 0.9f ? 1f : 0.5f + 0.5f * Mathf.Cos((d - 0.9f) / 0.1f * Mathf.PI));
                    int cut = Mathf.RoundToInt(c / MaxHeight * 65535f);
                    if (Resident(i, j))
                    {
                        int k = Index(i, j);
                        int floor = skin[k] + stub, before = cur[k];
                        if (before <= floor) continue;
                        int after = Math.Max(floor, before - cut);
                        cur[k] = (ushort)after;
                        removedM += (before - after) * (MaxHeight / 65535.0);
                        loadedHit = true;
                        continue;
                    }
                    int m = Mathf.FloorToInt((x - MapMin.x) / MapCell), n = Mathf.FloorToInt((z - MapMin.y) / MapCell);
                    if (m < 0 || n < 0 || m >= MapW || n >= MapH) continue;
                    float wool = MapWool(m, n);
                    if (wool <= 0.01f) continue;
                    var tile = new Vector2Int(TileOf(i), TileOf(j));
                    long key = Key(tile);
                    if (!store.TryGetValue(key, out var arr)) store[key] = arr = new ushort[Tile * Tile];
                    int idx = (j - tile.y * Tile) * Tile + (i - tile.x * Tile);
                    int have = Mathf.RoundToInt(Mathf.Max(0f, wool - Stubble) / MaxHeight * 65535f);
                    int prior = arr[idx];
                    int add = Math.Min(cut, Math.Max(0, have - prior));
                    if (add <= 0) continue;
                    arr[idx] = (ushort)(prior + add);
                    if (prior < CutShows && prior + add >= CutShows)
                    {
                        int bk = n * MapW + m;
                        bareAccum += 255f / (MapSub * MapSub);
                        int step = (int)bareAccum; bareAccum -= step;
                        bare[bk] = (byte)Math.Min(255, bare[bk] + step);
                        mapDirty = true;
                    }
                    removedM += add * (MaxHeight / 65535.0);
                    int mk = n * MapW + m;
                    if (mapAccum == null) mapAccum = new float[MapW * MapH];
                    mapAccum[mk] += add * (MaxHeight / 65535f) / (wool * MapSub * MapSub) * 255f;
                    if (mapAccum[mk] >= 1f)
                    {
                        int whole = (int)mapAccum[mk];
                        mapAccum[mk] -= whole;
                        map[mk] = (byte)Math.Min(255, map[mk] + whole);
                        mapDirty = true;
                    }
                }
            }
            if (loadedHit)
            {
                for (int u = TileOf(j0); u <= TileOf(j1); u++)
                for (int t = TileOf(i0); t <= TileOf(i1); t++)
                {
                    if (!Resident(t * Tile, u * Tile)) continue;
                    slotCut[SlotOf(t, u)] = true;
                    UploadTile(new Vector2Int(t, u), curTex, cur);
                }
                RefreshMap(i0, j0, i1, j1);
            }
            return removedM * Cell * Cell / WoolUnitM3;
        }

        /// <summary>Recomputes the shorn map over a block of fine cells from the loaded grid.</summary>
        void RefreshMap(int i0, int j0, int i1, int j1)
        {
            int m0 = Mathf.FloorToInt((i0 * Cell - MapMin.x) / MapCell), m1 = Mathf.FloorToInt((i1 * Cell - MapMin.x) / MapCell);
            int n0 = Mathf.FloorToInt((j0 * Cell - MapMin.y) / MapCell), n1 = Mathf.FloorToInt((j1 * Cell - MapMin.y) / MapCell);
            for (int n = Math.Max(0, n0); n <= Math.Min(MapH - 1, n1); n++)
            for (int m = Math.Max(0, m0); m <= Math.Min(MapW - 1, m1); m++)
            {
                int gi0 = Mathf.RoundToInt((MapMin.x + m * MapCell) / Cell), gj0 = Mathf.RoundToInt((MapMin.y + n * MapCell) / Cell);
                long had = 0, left = 0; int cutCells = 0;
                for (int j = gj0; j < gj0 + MapSub; j++)
                for (int i = gi0; i < gi0 + MapSub; i++)
                {
                    if (!Resident(i, j)) continue;
                    int k = Index(i, j);
                    had += Math.Max(0, orig[k] - skin[k]);
                    left += Math.Max(0, cur[k] - skin[k]);
                    if (orig[k] - cur[k] >= CutShows) cutCells++;
                }
                if (had <= 0) continue;
                map[n * MapW + m] = (byte)Mathf.Clamp(Mathf.RoundToInt(255f * (1f - (float)left / had)), 0, 255);
                bare[n * MapW + m] = (byte)(cutCells * 255 / (MapSub * MapSub));
                mapDirty = true;
            }
        }

        // ---- saving -----------------------------------------------------------

        const int SaveMagic = 0x53484C54; // "TLHS"

        /// <summary>Every cut tile (loaded or stored) and the shorn map, for saving.</summary>
        public byte[] ExportCut()
        {
            var ms = new MemoryStream();
            var w = new BinaryWriter(ms);
            var tiles = new Dictionary<long, ushort[]>(store);
            for (int s = 0; s < slotTile.Length; s++)
                if (slotReady[s] && slotCut[s]) tiles[Key(slotTile[s])] = CutOf(slotTile[s]);
            w.Write(SaveMagic);
            w.Write(tiles.Count);
            foreach (var kv in tiles)
            {
                w.Write(kv.Key);
                foreach (var v in kv.Value) w.Write(v);
            }
            w.Write(map.Length); w.Write(map);
            w.Flush();
            return ms.ToArray();
        }

        /// <summary>Restores a saved cut. Also reads the old single-patch format (1024 x 1024 at 89, 29).</summary>
        /// <summary>New Game+: every cut is forgotten and the whole fleece is back.</summary>
        public void Regrow()
        {
            var ms = new MemoryStream();
            using (var w = new BinaryWriter(ms))
            {
                w.Write(SaveMagic); w.Write(0); w.Write(map.Length); w.Write(new byte[map.Length]);
            }
            if (mapAccum != null) Array.Clear(mapAccum, 0, mapAccum.Length);
            // Loaded tiles hold their cut in the live grid; mark them cut so the reload rewrites them.
            for (int s = 0; s < slotTile.Length; s++) if (slotReady[s]) slotCut[s] = true;
            ImportCut(ms.ToArray());
        }

        public void ImportCut(byte[] bytes)
        {
            if (bytes == null) return;
            store.Clear();
            if (bytes.Length == Res * Res * 2)
            {
                int gi0 = CellOf(89f + Cell * 0.5f), gj0 = CellOf(29f + Cell * 0.5f);
                for (int k = 0; k < Res * Res; k++)
                {
                    int d = (bytes[2 * k] | (bytes[2 * k + 1] << 8)) / 6; // that format counted 8 m, not 48 m
                    if (d == 0) continue;
                    int gi = gi0 + k % Res, gj = gj0 + k / Res;
                    var t = new Vector2Int(TileOf(gi), TileOf(gj));
                    if (!store.TryGetValue(Key(t), out var a)) store[Key(t)] = a = new ushort[Tile * Tile];
                    a[(gj - t.y * Tile) * Tile + (gi - t.x * Tile)] = (ushort)d;
                }
                Array.Clear(map, 0, map.Length);
            }
            else
            {
                try
                {
                    var r = new BinaryReader(new MemoryStream(bytes));
                    if (r.ReadInt32() != SaveMagic) return;
                    int count = r.ReadInt32();
                    for (int c = 0; c < count; c++)
                    {
                        long key = r.ReadInt64();
                        var a = new ushort[Tile * Tile];
                        for (int k = 0; k < a.Length; k++) a[k] = r.ReadUInt16();
                        store[key] = a;
                    }
                    int len = r.ReadInt32();
                    var m = r.ReadBytes(len);
                    if (m.Length == map.Length) Buffer.BlockCopy(m, 0, map, 0, map.Length);
                }
                catch (EndOfStreamException) { return; }
            }
            Array.Clear(bare, 0, bare.Length);
            foreach (var kv in store) BareFromStore(new Vector2Int((int)(kv.Key >> 32), (int)(uint)kv.Key), kv.Value);
            // Put the cut into the loaded window: current = original minus cut, no reshaping needed.
            for (int s = 0; s < slotTile.Length; s++)
            {
                if (!slotReady[s]) continue;
                var t = slotTile[s];
                store.TryGetValue(Key(t), out var a);
                int gi0 = t.x * Tile, gj0 = t.y * Tile;
                for (int j = 0; j < Tile; j++)
                    for (int i = 0; i < Tile; i++)
                    {
                        int k = Index(gi0 + i, gj0 + j);
                        cur[k] = a == null ? orig[k] : (ushort)Math.Max(skin[k], orig[k] - a[j * Tile + i]);
                    }
                if (a != null) store.Remove(Key(t));
                slotCut[s] = a != null;
                UploadTile(t, curTex, cur);
                if (a != null) RefreshMap(gi0, gj0, gi0 + Tile - 1, gj0 + Tile - 1);
            }
            mapDirty = true;
            Pump(0f);
        }

        public void Dispose()
        {
            if (cur.IsCreated) cur.Dispose();
            if (orig.IsCreated) orig.Dispose();
            if (skin.IsCreated) skin.Dispose();
            if (scratchData.IsCreated) scratchData.Dispose();
            DestroySafe(curTex); DestroySafe(origTex); DestroySafe(skinTex); DestroySafe(scratch); DestroySafe(mapTex);
        }

        static void DestroySafe(UnityEngine.Object o)
        {
            if (o == null) return;
            if (Application.isPlaying) UnityEngine.Object.Destroy(o); else UnityEngine.Object.DestroyImmediate(o);
        }
    }
}

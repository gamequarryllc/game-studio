using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Threading.Tasks;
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
        static readonly int StubbleSteps = Encode(Stubble);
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
        // Cut tiles outside the window: how much is gone from each cell, or null when the tile is shorn to the stubble.
        readonly Dictionary<long, ushort[]> store = new Dictionary<long, ushort[]>();
        // Saving: which tiles changed since the last snapshot, and which stored arrays that snapshot still reads.
        readonly bool[] slotDirty = new bool[Tiles * Tiles];
        readonly HashSet<long> storeDirty = new HashSet<long>(), lent = new HashSet<long>();
        CutPack pack = new CutPack();
        readonly List<Vector2Int> pending = new List<Vector2Int>(); // in no order: see Nearest
        readonly byte[] map = new byte[MapW * MapH];
        readonly byte[] bare = new byte[MapW * MapH];   // share of the spot's ground that has been cut
        readonly byte[] mapPixels = new byte[MapW * MapH * 2];
        static readonly int CutShows = Mathf.RoundToInt(0.015f / MaxHeight * 65535f);
        // Spots of the map on finished parts of the sheep: no stubble there, nothing. Not saved: the game marks them again.
        readonly bool[] done = new bool[MapW * MapH];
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

        /// <summary>
        /// The heights at 1, 2 and 4 cells a texel. A mesh reads the level of its own spacing: read cell by cell, the edge
        /// of a cut falls now on this corner of the mesh and now on the next, and comes out as a saw.
        /// </summary>
        const int Levels = 3;

        static Texture2D MakeTexture(string name, int res)
        {
            return new Texture2D(res, res, TextureFormat.R16, Levels, true)
            {
                name = name, filterMode = FilterMode.Trilinear, wrapMode = TextureWrapMode.Repeat,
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
        /// Keeps the window centred on a point: once it is more than 3 m off
        /// centre, the window moves and the tiles that come into it are queued.
        /// With immediate, everything is loaded before this returns.
        /// </summary>
        public void Follow(Vector3 p, bool immediate = false)
        {
            about = new Vector2(p.x, p.z);
            float cx = Origin.x + Size * 0.5f, cz = Origin.y + Size * 0.5f;
            if (!immediate && Mathf.Abs(p.x - cx) < 3f && Mathf.Abs(p.z - cz) < 3f) return;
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
            for (int u = u0; u < u0 + Tiles; u++)
            for (int t = t0; t < t0 + Tiles; t++)
            {
                var key = new Vector2Int(t, u);
                int s = SlotOf(t, u);
                if (slotReady[s] && slotTile[s] == key) continue;
                pending.Add(key);
            }
            // Work begun for tiles that are no longer wanted.
            stale.Clear(); foreach (var k in shaping.Keys) stale.Add(k);
            foreach (var t in pending) stale.Remove(Key(t));
            foreach (var k in stale) shaping.Remove(k);
            if (pending.Count == 0) Ready = new Rect(Origin, Vector2.one * Size);
        }

        static Rect Intersect(Rect a, Rect b)
        {
            float x0 = Mathf.Max(a.xMin, b.xMin), y0 = Mathf.Max(a.yMin, b.yMin);
            float x1 = Mathf.Min(a.xMax, b.xMax), y1 = Mathf.Min(a.yMax, b.yMax);
            return x1 > x0 && y1 > y0 ? Rect.MinMaxRect(x0, y0, x1, y1) : new Rect(b.position, Vector2.zero);
        }

        // Working out a tile's heights is slow (a visible hitch each, on the main thread), and needs
        // nothing but SheepShape: other threads do it, a few tiles ahead, and Pump puts them in place.
        static readonly int Ahead = Mathf.Clamp(SystemInfo.processorCount - 2, 3, 6);
        /// <summary>Wool this near the player is never left for later, however busy the machine: feet must not stand where it will be.</summary>
        const float NeverLate = 6f;
        Vector2 about;
        readonly Dictionary<long, Task<ushort[]>> shaping = new Dictionary<long, Task<ushort[]>>();
        readonly List<long> stale = new List<long>();
        static readonly ConcurrentBag<ushort[]> spareHeights = new ConcurrentBag<ushort[]>();
        int mapWait;

        /// <summary>
        /// Puts the queued tiles whose heights are ready in place, for up to `budgetMs`, and uploads the
        /// shorn map. Without a budget (infinity) everything queued is loaded before this returns.
        /// </summary>
        public void Pump(float budgetMs = 3f)
        {
            bool all = float.IsPositiveInfinity(budgetMs);
            if (pending.Count > 0)
            {
                watch.Restart();
                if (all)
                {
                    var queue = pending.ToArray(); pending.Clear();
                    var heights = new ushort[queue.Length][];
                    Parallel.For(0, queue.Length, i => heights[i] = Shape(queue[i]));
                    for (int i = 0; i < queue.Length; i++) LoadTile(queue[i], heights[i]);
                }
                else
                {
                    // The nearest to where the player is by now go first: a machine drives most of the way across a strip while it loads.
                    pending.Sort(Nearest);
                    int busy = 0; foreach (var work in shaping.Values) if (!work.IsCompleted) busy++;
                    for (int i = 0; i < pending.Count && busy < Ahead; i++)
                        if (!shaping.ContainsKey(Key(pending[i]))) { Begin(pending[i]); busy++; }
                    // Only these are waited for, not the ones that merely come before them.
                    while (pending.Count > 0 && Away(pending[0]) < NeverLate * NeverLate) Place(0);
                    for (int i = 0; i < pending.Count && watch.Elapsed.TotalMilliseconds < budgetMs;)
                        if (shaping.TryGetValue(Key(pending[i]), out var work) && work.IsCompleted) Place(i); else i++;
                }
                if (pending.Count == 0) { Ready = new Rect(Origin, Vector2.one * Size); BindWindow(); }
            }
            // The far fleece reads it: fifteen times a second is enough there.
            if (mapDirty && (++mapWait >= 4 || all)) { UploadMap(); mapDirty = false; mapWait = 0; }
        }

        void Begin(Vector2Int t) => shaping[Key(t)] = Task.Run(() => Shape(t));

        /// <summary>Puts a queued tile in place, waiting for its heights if they are not ready.</summary>
        void Place(int i)
        {
            var t = pending[i]; pending.RemoveAt(i);
            LoadTile(t, shaping.Remove(Key(t), out var work) && work.Status != TaskStatus.WaitingToRun && work.Status != TaskStatus.Faulted ? work.Result : Shape(t));
        }

        /// <summary>From the player to the nearest edge of a tile, squared.</summary>
        float Away(Vector2Int t)
        {
            float dx = Mathf.Max(t.x * TileMeters - about.x, about.x - (t.x + 1) * TileMeters, 0f), dz = Mathf.Max(t.y * TileMeters - about.y, about.y - (t.y + 1) * TileMeters, 0f);
            return dx * dx + dz * dz;
        }

        Comparison<Vector2Int> nearest;
        Comparison<Vector2Int> Nearest => nearest ??= (a, b) => { int by = Away(a).CompareTo(Away(b)); return by != 0 ? by : Key(a).CompareTo(Key(b)); };

        /// <summary>A tile's heights, skin first and then the uncut fleece. Safe on any thread.</summary>
        static ushort[] Shape(Vector2Int t)
        {
            if (!spareHeights.TryTake(out var h)) h = new ushort[Tile * Tile * 2];
            int gi0 = t.x * Tile, gj0 = t.y * Tile;
            for (int j = 0, k = 0; j < Tile; j++)
            {
                float z = (gj0 + j + 0.5f) * Cell;
                for (int i = 0; i < Tile; i++, k++)
                {
                    float x = (gi0 + i + 0.5f) * Cell, sk = SheepShape.Skin(x, z);
                    h[k] = Encode(sk); h[Tile * Tile + k] = Encode(sk + SheepShape.OriginalWool(x, z, true));
                }
            }
            return h;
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

        void LoadTile(Vector2Int t, ushort[] heights)
        {
            int s = SlotOf(t.x, t.y);
            if (slotReady[s] && slotTile[s] != t && slotCut[s])
            {
                long old = Key(slotTile[s]);
                store[old] = CutOf(slotTile[s]);
                if (slotDirty[s]) storeDirty.Add(old);
            }
            int gi0 = t.x * Tile, gj0 = t.y * Tile;
            bool wasCut = store.TryGetValue(Key(t), out var saved);
            for (int j = 0; j < Tile; j++)
            {
                for (int i = 0; i < Tile; i++)
                {
                    int k = Index(gi0 + i, gj0 + j);
                    skin[k] = heights[j * Tile + i];
                    orig[k] = heights[Tile * Tile + j * Tile + i];
                    cur[k] = !wasCut ? orig[k] : AfterCut(k, saved, j * Tile + i);
                }
            }
            spareHeights.Add(heights);
            if (BareDone(t)) wasCut = true;
            store.Remove(Key(t));
            slotTile[s] = t; slotReady[s] = true; slotCut[s] = wasCut; slotDirty[s] = storeDirty.Remove(Key(t));
            UploadTile(t, origTex, orig); UploadTile(t, skinTex, skin); UploadTile(t, curTex, cur);
        }

        /// <summary>Down to the skin wherever the loaded tile lies on a finished part. True if it does anywhere.</summary>
        bool BareDone(Vector2Int t)
        {
            const int perTile = Tile / MapSub;
            int m0 = Mathf.RoundToInt((t.x * TileMeters - MapMin.x) / MapCell), n0 = Mathf.RoundToInt((t.y * TileMeters - MapMin.y) / MapCell);
            bool any = false;
            for (int n = 0; n < perTile; n++)
            for (int m = 0; m < perTile; m++)
            {
                if (m0 + m < 0 || n0 + n < 0 || m0 + m >= MapW || n0 + n >= MapH || !done[(n0 + n) * MapW + m0 + m]) continue;
                any = true;
                int at = Index(t.x * Tile + m * MapSub, t.y * Tile + n * MapSub);
                for (int j = 0; j < MapSub; j++) NativeArray<ushort>.Copy(skin, at + j * Res, cur, at + j * Res, MapSub);
            }
            return any;
        }

        /// <summary>These cells of the 0.5 m map are on finished parts: bare to the skin, and so they stay however often they are loaded again.</summary>
        public void MarkBare(IReadOnlyList<int> cells)
        {
            touched.Clear();
            foreach (int mk in cells)
            {
                done[mk] = true; map[mk] = bare[mk] = 255; mapDirty = true;
                int gi = Mathf.RoundToInt((MapMin.x + mk % MapW * MapCell) / Cell), gj = Mathf.RoundToInt((MapMin.y + mk / MapW * MapCell) / Cell);
                if (Resident(gi, gj)) touched.Add(new Vector2Int(TileOf(gi), TileOf(gj)));
            }
            foreach (var t in touched)
            {
                BareDone(t);
                int s = SlotOf(t.x, t.y);
                slotCut[s] = slotDirty[s] = true;
                UploadTile(t, curTex, cur);
            }
        }

        /// <summary>The height left in cell k of the grid with a stored cut (null: shorn to the stubble).</summary>
        ushort AfterCut(int k, ushort[] cut, int cell) =>
            (ushort)(cut == null || cut[cell] == ToStubble ? Math.Min(orig[k], skin[k] + StubbleSteps) : Math.Max(skin[k], orig[k] - cut[cell]));

        /// <summary>A stored cut that means "down to the stubble", for cells cleared without working out their wool.</summary>
        const ushort ToStubble = ushort.MaxValue;

        /// <summary>The cut of a loaded tile, or null when it is shorn to the stubble.</summary>
        ushort[] CutOf(Vector2Int t)
        {
            var live = CopyLive(t);
            var a = new ushort[Tile * Tile];
            bool shorn = CutSnapshot.CutOf(live, a, StubbleSteps);
            CutSnapshot.Return(live);
            return shorn ? null : a;
        }

        /// <summary>A loaded tile's current, original and skin heights, copied row by row.</summary>
        ushort[] CopyLive(Vector2Int t)
        {
            var live = CutSnapshot.Rent();
            int at = Index(t.x * Tile, t.y * Tile);
            for (int r = 0; r < Tile; r++)
            {
                NativeArray<ushort>.Copy(cur, at + r * Res, live, r * Tile, Tile);
                NativeArray<ushort>.Copy(orig, at + r * Res, live, CutPack.Cells + r * Tile, Tile);
                NativeArray<ushort>.Copy(skin, at + r * Res, live, CutPack.Cells * 2 + r * Tile, Tile);
            }
            return live;
        }

        /// <summary>The cut of a tile that is shorn to the stubble, cell by cell.</summary>
        static ushort[] ShornCut(Vector2Int t)
        {
            var a = new ushort[Tile * Tile];
            for (int k = 0; k < a.Length; k++)
            {
                float x = (t.x * Tile + k % Tile + 0.5f) * Cell, z = (t.y * Tile + k / Tile + 0.5f) * Cell;
                float sk = SheepShape.Skin(x, z);
                int o = Encode(sk + SheepShape.OriginalWool(x, z, true));
                a[k] = (ushort)(o - Math.Min(o, Encode(sk) + StubbleSteps));
            }
            return a;
        }

        void UploadTile(Vector2Int t, Texture2D tex, NativeArray<ushort> src)
        {
            int sx = (t.x & (Tiles - 1)) * Tile, sy = (t.y & (Tiles - 1)) * Tile;
            for (int r = 0; r < Tile; r++)
                NativeArray<ushort>.Copy(src, (sy + r) * Res + sx, scratchData, r * Tile, Tile);
            scratch.SetPixelData(scratchData, 0);
            for (int level = 1, n = Tile / 2; level < Levels; level++, n /= 2)
            {
                // In place: every texel lands before the four it is made of are needed again.
                for (int j = 0, k = 0; j < n; j++)
                    for (int i = 0, a = 4 * j * n; i < n; i++, k++, a += 2)
                        scratchData[k] = (ushort)((scratchData[a] + scratchData[a + 1] + scratchData[a + 2 * n] + scratchData[a + 2 * n + 1] + 2) >> 2);
                scratch.SetPixelData(scratchData, level);
            }
            scratch.Apply(false, false);
            for (int level = 0; level < Levels; level++)
                Graphics.CopyTexture(scratch, 0, level, 0, 0, Tile >> level, Tile >> level, tex, 0, level, sx >> level, sy >> level);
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
            // Every frame, up to 60,000 cells under the widest bar: so plain sums, a tile's row at a time,
            // and only the tiles and the part of the map that lost wool are drawn again.
            float abx = b.x - a.x, abz = b.y - a.y, len2 = Mathf.Max(abx * abx + abz * abz, 1e-6f), half2 = half * half, flat2 = 0.81f * half2;
            int i0 = CellOf(min.x), j0 = CellOf(min.y), i1 = CellOf(max.x), j1 = CellOf(max.y), stub = Encode(Stubble);
            int ci0 = int.MaxValue, cj0 = int.MaxValue, ci1 = int.MinValue, cj1 = int.MinValue;
            float steps = bite / MaxHeight * 65535f; int whole = Mathf.RoundToInt(steps); long removed = 0;
            for (int j = j0; j <= j1; j++)
            {
                float z = (j + 0.5f) * Cell - a.y;
                for (int i = i0, end; i <= i1; i = end + 1)
                {
                    end = Math.Min(i1, TileOf(i) * Tile + Tile - 1);
                    if (!Resident(i, j)) continue;
                    long here = 0;
                    for (int g = i, k = Index(i, j); g <= end; g++, k++)
                    {
                        float x = (g + 0.5f) * Cell - a.x, u = Mathf.Clamp01((x * abx + z * abz) / len2), dx = x - abx * u, dz = z - abz * u, d2 = dx * dx + dz * dz;
                        if (d2 >= half2) continue;
                        int floor = skin[k] + stub, before = cur[k];
                        if (before <= floor) continue;
                        int cut = d2 < flat2 ? whole : Mathf.RoundToInt(steps * (0.5f + 0.5f * Mathf.Cos((Mathf.Sqrt(d2) / half - 0.9f) / 0.1f * Mathf.PI)));
                        int after = Math.Max(floor, before - cut);
                        cur[k] = (ushort)after; here += before - after;
                    }
                    if (here == 0) continue;
                    removed += here; barTiles[SlotOf(TileOf(i), TileOf(j))] = true;
                    ci0 = Math.Min(ci0, i); ci1 = Math.Max(ci1, end); cj0 = Math.Min(cj0, j); cj1 = j;
                }
            }
            if (removed > 0)
            {
                for (int u = TileOf(cj0); u <= TileOf(cj1); u++)
                for (int v = TileOf(ci0); v <= TileOf(ci1); v++)
                {
                    int s = SlotOf(v, u);
                    if (!barTiles[s]) continue;
                    barTiles[s] = false; slotCut[s] = slotDirty[s] = true;
                    UploadTile(new Vector2Int(v, u), curTex, cur);
                }
                RefreshMap(ci0, cj0, ci1, cj1);
            }
            return removed * (MaxHeight / 65535.0) * Cell * Cell / WoolUnitM3;
        }
        readonly bool[] barTiles = new bool[Tiles * Tiles];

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
                    int s = SlotOf(t, u);
                    slotCut[s] = slotDirty[s] = true;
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
            long dirtied = long.MinValue;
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
                    else if (arr == null) store[key] = arr = ShornCut(tile);
                    int idx = (j - tile.y * Tile) * Tile + (i - tile.x * Tile);
                    int have = Mathf.RoundToInt(Mathf.Max(0f, wool - Stubble) / MaxHeight * 65535f);
                    int prior = arr[idx];
                    int add = Math.Min(cut, Math.Max(0, have - prior));
                    if (add <= 0) continue;
                    if (key != dirtied)
                    {
                        dirtied = key; storeDirty.Add(key);
                        if (lent.Remove(key)) store[key] = arr = (ushort[])arr.Clone(); // a save may still be reading the old one
                    }
                    // The spot's wool is all gone: to the stubble, or its small lumps, which the 0.5 m map
                    // doesn't know, would stand there again (up to half a metre) when the player comes by.
                    arr[idx] = prior + add >= have ? ToStubble : (ushort)(prior + add);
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
                    int s = SlotOf(t, u);
                    slotCut[s] = slotDirty[s] = true;
                    UploadTile(new Vector2Int(t, u), curTex, cur);
                }
                RefreshMap(i0, j0, i1, j1);
            }
            return removedM * Cell * Cell / WoolUnitM3;
        }

        // ---- leftovers --------------------------------------------------------

        /// <summary>Shorn share of a cell of the 0.5 m map, by its index (row x MapW + column).</summary>
        public float ShornCell(int k) => map[k] / 255f;

        readonly HashSet<Vector2Int> touched = new HashSet<Vector2Int>();

        /// <summary>
        /// Takes some cells of the 0.5 m map down to the stubble, loaded or not, or with `toSkin` leaves not
        /// even that, for good (see MarkBare). `woolM3` is each
        /// one's original wool, for those that are not loaded. Returns the wool taken from each in `got`
        /// (wool units) and in all.
        /// </summary>
        public double Clear(IReadOnlyList<int> cells, int from, int to, Func<int, float> woolM3, double[] got = null, bool toSkin = false)
        {
            double all = 0;
            touched.Clear();
            for (int c = from; c < to; c++)
            {
                int mk = cells[c], m = mk % MapW, n = mk / MapW;
                int gi0 = Mathf.RoundToInt((MapMin.x + m * MapCell) / Cell), gj0 = Mathf.RoundToInt((MapMin.y + n * MapCell) / Cell);
                var tile = new Vector2Int(TileOf(gi0), TileOf(gj0));
                double took = 0;
                if (toSkin) done[mk] = true;
                if (Resident(gi0, gj0))
                {
                    long steps = 0;
                    for (int j = gj0; j < gj0 + MapSub; j++)
                    for (int i = gi0; i < gi0 + MapSub; i++)
                    {
                        int k = Index(i, j), floor = skin[k] + StubbleSteps;
                        if (cur[k] > floor) { steps += cur[k] - floor; cur[k] = (ushort)floor; }
                        if (toSkin) cur[k] = skin[k];
                    }
                    if (steps > 0 || toSkin)
                    {
                        took = steps * (MaxHeight / 65535.0) * Cell * Cell / WoolUnitM3;
                        touched.Add(tile);
                        RefreshMap(gi0, gj0, gi0 + MapSub - 1, gj0 + MapSub - 1);
                    }
                }
                else if (toSkin && woolM3(mk) <= 0f) { map[mk] = bare[mk] = 255; mapDirty = true; } // the rim: a few hairs, gone when it is loaded
                else
                {
                    // Also where the map says bare: it rounds, and it doesn't know the small lumps.
                    long key = Key(tile);
                    bool was = store.TryGetValue(key, out var arr);
                    if (was && arr == null) { map[mk] = bare[mk] = 255; mapDirty = true; if (got != null) got[c - from] = 0; continue; }
                    if (arr == null) store[key] = arr = new ushort[Tile * Tile];
                    else if (lent.Remove(key)) store[key] = arr = (ushort[])arr.Clone(); // a save may still be reading the old one
                    int i0 = gi0 - tile.x * Tile, j0 = gj0 - tile.y * Tile;
                    for (int j = j0; j < j0 + MapSub; j++) for (int i = i0; i < i0 + MapSub; i++) arr[j * Tile + i] = ToStubble;
                    storeDirty.Add(key);
                    took = woolM3(mk) * (1.0 - map[mk] / 255.0) / WoolUnitM3;
                    map[mk] = bare[mk] = 255;
                    if (mapAccum != null) mapAccum[mk] = 0f;
                    mapDirty = true;
                }
                if (got != null) got[c - from] = took;
                all += took;
            }
            foreach (var t in touched)
            {
                int s = SlotOf(t.x, t.y);
                slotCut[s] = slotDirty[s] = true;
                UploadTile(t, curTex, cur);
            }
            return all;
        }

        // Crumbs are looked for on a grid of 2 x 2 fine cells (6 cm) round the cut.
        const int CrumbCells = 88; // 5.5 m
        const float CrumbCell = 2 * Cell;
        /// <summary>Wool shorter than this between two patches does not join them.</summary>
        public const float CrumbShows = 0.02f;
        readonly byte[] crumbState = new byte[CrumbCells * CrumbCells]; // 0 bare, 1 wool, 2 seen
        readonly int[] crumbQueue = new int[CrumbCells * CrumbCells];

        /// <summary>
        /// Islands of wool left standing near a cut: bare all round, no more than `maxArea` square
        /// metres and `maxWool` units each. They are taken off, and `fell` hears where each stood, how
        /// wide it was and what it held. `keep` may spare one, by its middle. Returns the wool.
        /// </summary>
        public double ClearCrumbs(Vector2 at, float maxArea, double maxWool, Func<Vector2, bool> keep, Action<Vector3, float, double> fell)
        {
            const int N = CrumbCells;
            int gi0 = CellOf(at.x) - N, gj0 = CellOf(at.y) - N, show = Encode(CrumbShows);
            bool any = false;
            for (int b = 0; b < N; b++)
            for (int a = 0; a < N; a++)
            {
                int gi = gi0 + a * 2, gj = gj0 + b * 2, high = 0;
                bool there = Resident(gi, gj) && Resident(gi + 1, gj + 1) && Resident(gi + 1, gj) && Resident(gi, gj + 1);
                if (there)
                    for (int q = 0; q < 4; q++) { int k = Index(gi + (q & 1), gj + (q >> 1)); high = Math.Max(high, cur[k] - skin[k]); }
                bool wool = !there || high > show; // what isn't loaded may go on for ever
                crumbState[b * N + a] = (byte)(wool ? 1 : 0); any |= !wool;
            }
            if (!any) return 0;
            int most = Mathf.CeilToInt(maxArea / (CrumbCell * CrumbCell));
            double unit = MaxHeight / 65535.0 * Cell * Cell / WoolUnitM3, all = 0;
            for (int start = 0; start < N * N; start++)
            {
                if (crumbState[start] != 1) continue;
                int head = 0, tail = 0; bool open = false; long sumA = 0, sumB = 0;
                crumbQueue[tail++] = start; crumbState[start] = 2;
                while (head < tail)
                {
                    int c = crumbQueue[head++], a = c % N, b = c / N;
                    sumA += a; sumB += b;
                    open |= a == 0 || b == 0 || a == N - 1 || b == N - 1;
                    for (int d = 0; d < 8; d++)
                    {
                        int x = a + (d < 3 ? -1 : d < 5 ? 0 : 1), y = b + (d == 0 || d == 3 || d == 5 ? -1 : d == 1 || d == 6 ? 0 : 1);
                        if (x < 0 || y < 0 || x >= N || y >= N || crumbState[y * N + x] != 1) continue;
                        crumbState[y * N + x] = 2; crumbQueue[tail++] = y * N + x;
                    }
                }
                if (open || tail > most) continue;
                var mid = new Vector2((gi0 + 2f * sumA / tail + 1f) * Cell, (gj0 + 2f * sumB / tail + 1f) * Cell);
                if (keep != null && keep(mid)) continue;
                long steps = 0; int top = 0;
                for (int e = 0; e < tail; e++)
                    for (int q = 0; q < 4; q++)
                    {
                        int k = Index(gi0 + crumbQueue[e] % N * 2 + (q & 1), gj0 + crumbQueue[e] / N * 2 + (q >> 1));
                        steps += Math.Max(0, cur[k] - skin[k] - StubbleSteps); top = Math.Max(top, cur[k]);
                    }
                double wool = steps * unit;
                if (wool <= 0 || wool > maxWool) continue;
                int i0 = int.MaxValue, j0 = int.MaxValue, i1 = int.MinValue, j1 = int.MinValue;
                for (int e = 0; e < tail; e++)
                {
                    int gi = gi0 + crumbQueue[e] % N * 2, gj = gj0 + crumbQueue[e] / N * 2;
                    i0 = Math.Min(i0, gi); j0 = Math.Min(j0, gj); i1 = Math.Max(i1, gi + 1); j1 = Math.Max(j1, gj + 1);
                    for (int q = 0; q < 4; q++) { int k = Index(gi + (q & 1), gj + (q >> 1)); cur[k] = (ushort)Math.Min(cur[k], skin[k] + StubbleSteps); }
                }
                for (int u = TileOf(j0); u <= TileOf(j1); u++)
                for (int t = TileOf(i0); t <= TileOf(i1); t++)
                {
                    int s = SlotOf(t, u); slotCut[s] = slotDirty[s] = true;
                    UploadTile(new Vector2Int(t, u), curTex, cur);
                }
                RefreshMap(i0, j0, i1, j1);
                all += wool;
                fell?.Invoke(new Vector3(mid.x, Decode((ushort)top), mid.y), Mathf.Sqrt(tail) * CrumbCell, wool);
            }
            return all;
        }

        /// <summary>Recomputes the shorn map over a block of fine cells from the loaded grid.</summary>
        void RefreshMap(int i0, int j0, int i1, int j1)
        {
            int m0 = Mathf.FloorToInt((i0 * Cell - MapMin.x) / MapCell), m1 = Mathf.FloorToInt((i1 * Cell - MapMin.x) / MapCell);
            int n0 = Mathf.FloorToInt((j0 * Cell - MapMin.y) / MapCell), n1 = Mathf.FloorToInt((j1 * Cell - MapMin.y) / MapCell);
            for (int n = Math.Max(0, n0); n <= Math.Min(MapH - 1, n1); n++)
            for (int m = Math.Max(0, m0); m <= Math.Min(MapW - 1, m1); m++)
            {
                if (done[n * MapW + m]) { map[n * MapW + m] = bare[n * MapW + m] = 255; mapDirty = true; continue; }
                int gi0 = Mathf.RoundToInt((MapMin.x + m * MapCell) / Cell), gj0 = Mathf.RoundToInt((MapMin.y + n * MapCell) / Cell);
                long had = 0, left = 0; int cutCells = 0;
                for (int j = gj0; j < gj0 + MapSub; j++)
                for (int i = gi0; i < gi0 + MapSub; i++)
                {
                    if (!Resident(i, j)) continue;
                    int k = Index(i, j);
                    had += Math.Max(0, orig[k] - skin[k] - StubbleSteps); // no blade takes the stubble, so it is not wool left
                    left += Math.Max(0, cur[k] - skin[k] - StubbleSteps);
                    if (orig[k] - cur[k] >= CutShows) cutCells++;
                }
                if (had <= 0) continue;
                map[n * MapW + m] = (byte)Mathf.Clamp(Mathf.RoundToInt(255f * (1f - (float)left / had)), 0, 255);
                bare[n * MapW + m] = (byte)(cutCells * 255 / (MapSub * MapSub));
                mapDirty = true;
            }
        }

        // ---- saving -----------------------------------------------------------

        const int SaveMagic = 0x53484C54; // "TLHS": raw tiles, up to save version 3
        const int PackMagic = 0x32484C54; // "TLH2": tiles packed one by one, and both maps

        /// <summary>
        /// Copies out what was cut since the last snapshot: cheap, on the main thread. The snapshot's
        /// Pack and Write then do the slow part on any thread. Take the next one only when that is done.
        /// </summary>
        public CutSnapshot TakeSnapshot()
        {
            if (pack.Pending)
            {
                // The last snapshot never got packed: start again with every tile.
                pack = new CutPack();
                MarkAllDirty();
            }
            else lent.Clear();
            pack.Pending = true;
            var snap = new CutSnapshot(pack, PackMagic, StubbleSteps, map, bare);
            foreach (long key in storeDirty)
            {
                var cut = store[key];
                snap.AddStored(key, cut);
                if (cut != null) lent.Add(key);
            }
            storeDirty.Clear();
            for (int s = 0; s < slotTile.Length; s++)
            {
                if (!slotReady[s] || !slotDirty[s]) continue;
                snap.AddLoaded(Key(slotTile[s]), CopyLive(slotTile[s]));
                slotDirty[s] = false;
            }
            return snap;
        }

        void MarkAllDirty()
        {
            for (int s = 0; s < slotTile.Length; s++) slotDirty[s] = slotReady[s] && slotCut[s];
            foreach (long key in store.Keys) storeDirty.Add(key);
        }

        /// <summary>Every cut tile (loaded or stored) and the shorn map, for saving.</summary>
        public byte[] ExportCut()
        {
            var snap = TakeSnapshot();
            snap.Pack();
            var ms = new MemoryStream(snap.Length);
            snap.Write(new BinaryWriter(ms));
            return ms.ToArray();
        }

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

        /// <summary>
        /// Restores a saved cut: packed tiles, the raw tiles of save version 3 and before, or the
        /// oldest single patch (1024 x 1024 at 89, 29). Damaged bytes change nothing.
        /// </summary>
        public void ImportCut(byte[] bytes)
        {
            if (bytes == null) return;
            var store = new Dictionary<long, ushort[]>();
            var packs = new CutPack();
            bool packed = false;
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
                    int magic = r.ReadInt32();
                    if (magic != SaveMagic && magic != PackMagic) return;
                    packed = magic == PackMagic;
                    int count = r.ReadInt32();
                    var planes = new byte[Tile * Tile * 2];
                    for (int c = 0; c < count; c++)
                    {
                        long key = r.ReadInt64();
                        if (packed)
                        {
                            int size = r.ReadInt32();
                            var p = r.ReadBytes(size);
                            if (p.Length != size) return;
                            store[key] = CutPack.Unpack(p, planes);
                            packs.Put(key, p);
                            continue;
                        }
                        var a = new ushort[Tile * Tile];
                        if (r.Read(planes, 0, planes.Length) != planes.Length) return;
                        Buffer.BlockCopy(planes, 0, a, 0, planes.Length);
                        store[key] = a;
                    }
                    int len = r.ReadInt32();
                    var m = r.ReadBytes(len);
                    var b = packed ? r.ReadBytes(len) : null;
                    if (packed && b.Length != len) return;
                    if (m.Length == map.Length)
                    {
                        Buffer.BlockCopy(m, 0, map, 0, map.Length);
                        if (packed) Buffer.BlockCopy(b, 0, bare, 0, bare.Length);
                    }
                }
                catch (Exception e) when (e is IOException || e is InvalidDataException) { return; }
            }
            if (!packed)
            {
                Array.Clear(bare, 0, bare.Length);
                foreach (var kv in store) BareFromStore(new Vector2Int((int)(kv.Key >> 32), (int)(uint)kv.Key), kv.Value);
            }
            this.store.Clear(); storeDirty.Clear(); lent.Clear();
            Array.Clear(done, 0, done.Length); // whoever loads this knows which parts are finished
            foreach (var kv in store) this.store.Add(kv.Key, kv.Value);
            pack = packs; // a save still running keeps the old one
            // Put the cut into the loaded window: current = original minus cut, no reshaping needed.
            for (int s = 0; s < slotTile.Length; s++)
            {
                if (!slotReady[s]) continue;
                var t = slotTile[s];
                bool wasCut = store.TryGetValue(Key(t), out var a);
                int gi0 = t.x * Tile, gj0 = t.y * Tile;
                for (int j = 0; j < Tile; j++)
                    for (int i = 0; i < Tile; i++)
                    {
                        int k = Index(gi0 + i, gj0 + j);
                        cur[k] = !wasCut ? orig[k] : AfterCut(k, a, j * Tile + i);
                    }
                if (wasCut) this.store.Remove(Key(t));
                slotCut[s] = wasCut; slotDirty[s] = false;
                UploadTile(t, curTex, cur);
                if (wasCut) RefreshMap(gi0, gj0, gi0 + Tile - 1, gj0 + Tile - 1);
            }
            if (!packed) MarkAllDirty();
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

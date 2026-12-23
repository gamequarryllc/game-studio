using System;
using System.Diagnostics;
using ShearSize.Economy;
using ShearSize.Wool;
using UnityEngine;

namespace ShearSize.World
{
    /// <summary>
    /// The sheep cut into parts a player can name and finish in minutes: the left hoof,
    /// the left foreleg, the chest and so on, in rough order of how play reaches them.
    /// Each part is a region of the (x, z) plane, from SheepShape's regions with the
    /// body split by position. Each part's original wool is counted once, on the
    /// shorn map's 0.5 m grid, so its shorn share comes straight from that map.
    /// </summary>
    public static class BodyParts
    {
        public enum Part : byte
        {
            None, LeftHoof, LeftForeleg, Chest, LeftShoulder, Neck, UpperBack, LeftFlank, LeftBelly,
            LowerBack, LeftRump, LeftHindLeg, RightShoulder, RightKnee, RightFlank, RightBelly, RightRump,
        }

        /// <summary>Slots in per-part arrays, None included (index 0).</summary>
        public const int Count = 17;

        static readonly string[] Names =
        {
            "", "LEFT HOOF", "LEFT FORELEG", "CHEST", "LEFT SHOULDER", "NECK", "UPPER BACK", "LEFT FLANK", "LEFT BELLY",
            "LOWER BACK", "LEFT RUMP", "LEFT HIND LEG", "RIGHT SHOULDER", "RIGHT KNEE", "RIGHT FLANK", "RIGHT BELLY", "RIGHT RUMP",
        };

        public static string Name(Part p) => Names[(int)p];
        /// <summary>The part's bit in GameState's done mask.</summary>
        public static int Bit(Part p) => (int)p - 1;

        // Body boundaries, in the dome's own units (u = x / 90, v = z / 60).
        const float ChestU = 0.6f;     // in front of the shoulders: the chest and bib
        const float RumpU = -0.45f;    // behind the flanks: the hips and haunch
        const float BackV = 0.3f;      // the band along the spine
        const float BackSplitU = 0.1f; // upper back (withers) in front, lower back (saddle) behind
        const float ShoulderU = 0.2f;  // shoulders between here and the chest
        const float BellyR = 0.85f;    // low on the side, where the fleece tucks under

        /// <summary>Which part a point of the meadow belongs to; None off the sheep.</summary>
        public static Part PartAt(float x, float z)
        {
            switch (SheepShape.RegionAt(x, z))
            {
                case SheepShape.Region.HoofFringe: return Part.LeftHoof;
                case SheepShape.Region.LeftForeleg: return Part.LeftForeleg;
                case SheepShape.Region.OtherLegs: return x < 0f ? Part.LeftHindLeg : Part.RightKnee;
                case SheepShape.Region.Body: return BodyPart(x, z);
                default:
                    // The bare hoof itself: aiming at it still means the hoof.
                    return Vector2.Distance(new Vector2(x, z), SheepShape.LeftHoof) < SheepShape.HoofRadius ? Part.LeftHoof : Part.None;
            }
        }

        static Part BodyPart(float x, float z)
        {
            // The neck: SheepShape's neck ellipse (centre 80, 1; 24 by 17 m), where it rises above the chest.
            float qx = (x - 80f) / 24f, qz = (z - 1f) / 17f;
            if (qx * qx + qz * qz < 1f && x > 64f) return Part.Neck;
            float u = x / 90f, v = z / 60f;
            if (u > ChestU) return Part.Chest;
            bool left = z >= 0f; // +Z is the camp side: the sheep's left
            if (u < RumpU) return left ? Part.LeftRump : Part.RightRump;
            if (Mathf.Abs(v) < BackV) return u > BackSplitU ? Part.UpperBack : Part.LowerBack;
            if (u > ShoulderU) return left ? Part.LeftShoulder : Part.RightShoulder;
            if (u * u + v * v > BellyR * BellyR) return left ? Part.LeftBelly : Part.RightBelly;
            return left ? Part.LeftFlank : Part.RightFlank;
        }

        static readonly Vector2[] Around = MakeAround(12);

        static Vector2[] MakeAround(int n)
        {
            var a = new Vector2[n];
            for (int i = 0; i < n; i++) a[i] = new Vector2(Mathf.Cos(i * Mathf.PI * 2f / n), Mathf.Sin(i * Mathf.PI * 2f / n));
            return a;
        }

        /// <summary>The part at a point, or the closest one within `maxRadius` metres (rings a fifth wider each, so it is the closest one that is found).</summary>
        public static Part Nearest(float x, float z, float maxRadius = 64f)
        {
            var p = PartAt(x, z);
            if (p != Part.None) return p;
            for (float r = 1f; r <= maxRadius; r *= 1.2f)
                for (int d = 0; d < Around.Length; d++)
                {
                    p = PartAt(x + r * Around[d].x, z + r * Around[d].y);
                    if (p != Part.None) return p;
                }
            return Part.None;
        }

        // ---- the wool table: one entry per woolly 0.5 m map cell ------------------

        const float CellArea = WoolField.MapCell * WoolField.MapCell;
        internal static float[] cellX, cellZ, cellW;
        internal static byte[] cellPart;
        internal static int[] cellMap;  // which cell of the shorn map it is
        internal static int cells;
        static int buildCursor;
        static readonly double[] totals = new double[Count];
        static readonly Stopwatch watch = new Stopwatch();

        /// <summary>True once every part's original wool has been counted.</summary>
        public static bool Ready { get; private set; }
        public static int CellCount => cells;

        /// <summary>Original wool of a part, in cubic metres (0 if none of it lies on the shorn map).</summary>
        public static double TotalM3(Part p) => totals[(int)p];
        public static double WoolUnits(Part p) => totals[(int)p] / WoolField.WoolUnitM3;

        // Counting it live takes seconds (the fleece's lumps are costly to work out), so the counts are
        // baked into Models/BodyParts.bytes by Editor/BodyPartsBake.cs: one ushort per map cell, the
        // part in the top 5 bits, the wool depth in the other 11. A spot check on loading catches a
        // table from before a change of the sheep's shape; then it is counted live, over many frames.
        const float DepthStep = 9f / 2047f; // metres: 4.4 mm
        public const int Cells = WoolField.MapW * WoolField.MapH;
        static bool triedFile;

        /// <summary>True when the counts came from the baked table.</summary>
        public static bool Baked { get; private set; }

        static float CellX(int k) => WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell;
        static float CellZ(int k) => WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell;

        /// <summary>A map cell worked out from the sheep's shape, as the table stores it; 0 without wool.</summary>
        public static ushort Pack(int k)
        {
            float w = SheepShape.OriginalWool(CellX(k), CellZ(k));
            int depth = Mathf.Clamp(Mathf.RoundToInt(w / DepthStep), 0, 2047);
            return depth == 0 ? (ushort)0 : (ushort)((int)PartAt(CellX(k), CellZ(k)) << 11 | depth);
        }

        public static (Part part, float depth) Unpack(ushort cell) => ((Part)(cell >> 11), (cell & 2047) * DepthStep);

        /// <summary>The baked table, or null if it is missing or no longer fits the sheep.</summary>
        public static ushort[] ReadTable()
        {
            var asset = Resources.Load<TextAsset>("Models/BodyParts");
            if (asset == null) return null;
            var b = asset.bytes;
            if (b.Length != Cells * 2) return null;
            var table = new ushort[Cells];
            Buffer.BlockCopy(b, 0, table, 0, b.Length);
            int wrong = 0;
            for (int i = 0; i < 96; i++)
            {
                int k = (int)((i * 7919L + 1234L) * 131L % Cells);
                var have = Unpack(table[k]); var want = Unpack(Pack(k));
                if (Mathf.Abs(have.depth - want.depth) > 0.03f || (have.part != want.part && want.depth > 0.03f)) wrong++;
            }
            return wrong <= 3 ? table : null; // a cell on a border may round the other way on another processor
        }

        static void Add(int k, ushort cell)
        {
            var (part, depth) = Unpack(cell);
            if (part == Part.None || depth <= 0f) return;
            float m3 = depth * CellArea;
            cellX[cells] = CellX(k); cellZ[cells] = CellZ(k); cellW[cells] = m3; cellPart[cells] = (byte)part; cellMap[cells] = k;
            totals[(int)part] += m3;
            cells++;
        }

        /// <summary>
        /// Readies the counts: at once from the baked table, or else live for up to `budgetMs`
        /// (at least 256 cells) a call; true when done. Only cells of the shorn map are counted
        /// (no part reaches past it: the map spans x -96..128, z -68..68).
        /// </summary>
        public static bool Build(float budgetMs)
        {
            if (Ready) return true;
            if (cellX == null) { cellX = new float[Cells]; cellZ = new float[Cells]; cellW = new float[Cells]; cellPart = new byte[Cells]; cellMap = new int[Cells]; }
            if (!triedFile)
            {
                triedFile = true;
                var table = ReadTable();
                if (table != null)
                {
                    for (int k = 0; k < Cells; k++) if (table[k] != 0) Add(k, table[k]);
                    return Baked = Ready = true;
                }
                UnityEngine.Debug.LogWarning("Shear Size: Models/BodyParts does not fit the sheep; run BodyPartsBake. Counting live.");
            }
            watch.Restart();
            while (buildCursor < Cells)
            {
                int k = buildCursor++;
                Add(k, Pack(k));
                if ((buildCursor & 255) == 0 && watch.Elapsed.TotalMilliseconds >= budgetMs) return false;
            }
            return Ready = true;
        }

        static System.Collections.Generic.List<int>[] rims;

        /// <summary>
        /// Every cell of the shorn map that a part's wool reaches: its own, and the rim round them, whose
        /// middles are bare ground but where a corner still has wool. Spikes stood there on finished parts.
        /// </summary>
        public static System.Collections.Generic.IReadOnlyList<int> Ground(Part part)
        {
            if (rims != null) return rims[(int)part];
            if (!Ready) throw new InvalidOperationException("the wool is not counted yet");
            var owner = new byte[Cells]; var all = new System.Collections.Generic.List<int>();
            var lists = new System.Collections.Generic.List<int>[Count];
            for (int p = 0; p < Count; p++) lists[p] = new System.Collections.Generic.List<int>();
            for (int i = 0; i < cells; i++) { owner[cellMap[i]] = cellPart[i]; all.Add(cellMap[i]); }
            int from = 0;
            for (int ring = 0; ring < 2; ring++)
            {
                int to = all.Count;
                for (int i = from; i < to; i++)
                {
                    int m = all[i] % WoolField.MapW, n = all[i] / WoolField.MapW;
                    for (int b = Math.Max(0, n - 1); b <= Math.Min(WoolField.MapH - 1, n + 1); b++)
                    for (int a = Math.Max(0, m - 1); a <= Math.Min(WoolField.MapW - 1, m + 1); a++)
                    {
                        int k = b * WoolField.MapW + a;
                        if (owner[k] == 0) { owner[k] = owner[all[i]]; all.Add(k); }
                    }
                }
                from = to;
            }
            foreach (int k in all) lists[owner[k]].Add(k);
            rims = lists;
            return rims[(int)part];
        }

        public static void BuildAll() => Build(float.PositiveInfinity);
    }

    /// <summary>
    /// How much of each body part is shorn, from the wool field's 0.5 m shorn map. One pass
    /// over the wool table takes about a second, spread over the frames, with no allocation.
    /// A part that reaches DoneAt is marked done in the GameState (kept in the save) and pays
    /// a small bonus. The first pass after a load is silent, so an older save that already
    /// finished parts gets them marked without a burst of banners.
    /// </summary>
    public sealed class PartTracker
    {
        public const float DoneAt = 0.97f;    // the last scraps of a ragged cut don't hold a part back
        public const float Period = 1f;       // seconds per pass
        public const double BonusShare = 0.2; // bonus = this x the part's wool value
        public const float BuildBudgetMs = 1.5f;

        readonly Func<float, float, float> shornAt;
        readonly GameState state;
        readonly double[] sums = new double[BodyParts.Count];
        readonly float[] fractions = new float[BodyParts.Count];
        int cursor;
        bool primed;
        float nearestClock;

        /// <summary>A part finished: which, and the coins it paid.</summary>
        public event Action<BodyParts.Part, double> Completed;

        /// <summary>
        /// Everything else is done and the last part has come to DoneAt: it is not finished for the
        /// player (Leftovers leaves one tuft of it for them to snip). Heard once a pass until FinishLast.
        /// </summary>
        public event Action<BodyParts.Part> LastLeft;

        /// <summary>Passes completed since the start (fractions are valid after the first).</summary>
        public int Passes { get; private set; }
        public bool Ready => Passes > 0;
        /// <summary>Shorn share of the wool the parts hold, from the same map.</summary>
        public float Whole { get; private set; }
        /// <summary>The part being worked on (see UpdateFocus).</summary>
        public BodyParts.Part Focus { get; private set; } = BodyParts.Part.LeftHoof;

        /// <param name="shornAt">Shorn share at (x, z), 0 to 1: WoolField.Shorn in play.</param>
        public PartTracker(Func<float, float, float> shornAt, GameState state)
        {
            this.shornAt = shornAt;
            this.state = state;
            BodyParts.Build(0f); // while the game is loading, not in the first frame of play
        }

        public float Fraction(BodyParts.Part p) => fractions[(int)p];

        public bool IsDone(BodyParts.Part p) => p != BodyParts.Part.None && state != null && state.PartDone(BodyParts.Bit(p));

        /// <summary>Progress to done, 0 to 1 (1 once done).</summary>
        public float Progress(BodyParts.Part p) => IsDone(p) ? 1f : Mathf.Clamp01(fractions[(int)p] / DoneAt);

        /// <summary>Starts a fresh, silent pass: after a load or a regrow.</summary>
        public void Prime()
        {
            primed = false;
            cursor = 0;
            Array.Clear(sums, 0, sums.Length);
        }

        /// <summary>Call once a frame: builds the table first, then sweeps it about once per Period.</summary>
        public void Step(float dt)
        {
            if (!BodyParts.Ready) { BodyParts.Build(BuildBudgetMs); return; }
            int n = BodyParts.CellCount;
            if (n == 0) return;
            int batch = Mathf.Clamp(Mathf.CeilToInt(n * Mathf.Max(dt, 0.001f) / Period), 256, n);
            Advance(batch);
        }

        /// <summary>Finishes the pass under way at once (tests, and the table if needed).</summary>
        public void Sweep()
        {
            BodyParts.BuildAll();
            Advance(BodyParts.CellCount - cursor);
        }

        void Advance(int count)
        {
            int n = BodyParts.CellCount;
            int end = Math.Min(n, cursor + Math.Max(0, count));
            var xs = BodyParts.cellX; var zs = BodyParts.cellZ; var ws = BodyParts.cellW; var ps = BodyParts.cellPart;
            for (int i = cursor; i < end; i++)
                sums[ps[i]] += ws[i] * Mathf.Clamp01(shornAt(xs[i], zs[i]));
            cursor = end;
            if (cursor >= n) FinishPass();
        }

        void FinishPass()
        {
            double all = 0, allShorn = 0;
            for (int p = 1; p < BodyParts.Count; p++)
            {
                double total = BodyParts.TotalM3((BodyParts.Part)p);
                fractions[p] = total > 0 ? Mathf.Clamp01((float)(sums[p] / total)) : 0f;
                all += total; allShorn += sums[p];
                sums[p] = 0;
            }
            sums[0] = 0;
            Whole = all > 0 ? Mathf.Clamp01((float)(allShorn / all)) : 0f;
            cursor = 0;
            Passes++;
            if (state != null)
                for (int p = 1; p < BodyParts.Count; p++)
                {
                    var part = (BodyParts.Part)p;
                    if (BodyParts.TotalM3(part) <= 0 || fractions[p] < DoneAt || IsDone(part)) continue;
                    if (OnlyOneLeft(part)) { LastLeft?.Invoke(part); continue; }
                    Finish(part, primed);
                }
            primed = true;
        }

        void Finish(BodyParts.Part part, bool aloud)
        {
            double bonus = aloud ? Math.Round(BonusShare * BodyParts.WoolUnits(part) * state.ValuePerWool) : 0;
            state.CompletePart(BodyParts.Bit(part), bonus);
            if (aloud) Completed?.Invoke(part, bonus);
        }

        /// <summary>True when every other part is done.</summary>
        bool OnlyOneLeft(BodyParts.Part part)
        {
            for (int p = 1; p < BodyParts.Count; p++)
                if ((BodyParts.Part)p != part && BodyParts.TotalM3((BodyParts.Part)p) > 0 && !IsDone((BodyParts.Part)p)) return false;
            return true;
        }

        /// <summary>The last tuft is cut: finishes the last part, banner, bonus and all.</summary>
        public void FinishLast(BodyParts.Part part) { if (!IsDone(part)) Finish(part, true); }

        /// <summary>
        /// The part being worked on: under the reticle when there is a target, else the
        /// part nearest the feet (looked up four times a second).
        /// </summary>
        public BodyParts.Part UpdateFocus(bool hasTarget, Vector3 target, Vector3 feet, float dt)
        {
            if (hasTarget)
            {
                var p = BodyParts.PartAt(target.x, target.z);
                if (p != BodyParts.Part.None) { Focus = p; nearestClock = 0f; return p; }
            }
            nearestClock -= dt;
            if (nearestClock <= 0f)
            {
                nearestClock = 0.25f;
                var p = BodyParts.Nearest(feet.x, feet.z);
                if (p != BodyParts.Part.None) Focus = p;
            }
            return Focus;
        }
    }
}

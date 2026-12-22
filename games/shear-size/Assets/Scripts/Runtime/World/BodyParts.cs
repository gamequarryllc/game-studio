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

        /// <summary>The part at a point, or the closest one within `maxRadius` metres (rings of 1, 2, 4... m).</summary>
        public static Part Nearest(float x, float z, float maxRadius = 64f)
        {
            var p = PartAt(x, z);
            if (p != Part.None) return p;
            for (float r = 1f; r <= maxRadius; r *= 2f)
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

        /// <summary>
        /// Counts the original wool for up to `budgetMs` (at least 256 cells); true when done.
        /// Only cells of the shorn map are counted, so a part reaching past the map would
        /// count just its covered share (none does: the map spans x -96..128, z -68..68).
        /// </summary>
        public static bool Build(float budgetMs)
        {
            if (Ready) return true;
            int n = WoolField.MapW * WoolField.MapH;
            if (cellX == null) { cellX = new float[n]; cellZ = new float[n]; cellW = new float[n]; cellPart = new byte[n]; }
            watch.Restart();
            while (buildCursor < n)
            {
                int k = buildCursor++;
                float x = WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell;
                float z = WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell;
                float w = SheepShape.OriginalWool(x, z);
                if (w > 0.001f)
                {
                    var p = PartAt(x, z);
                    if (p != Part.None)
                    {
                        cellX[cells] = x; cellZ[cells] = z; cellW[cells] = w * CellArea; cellPart[cells] = (byte)p;
                        totals[(int)p] += w * CellArea;
                        cells++;
                    }
                }
                if ((buildCursor & 255) == 0 && watch.Elapsed.TotalMilliseconds >= budgetMs) return false;
            }
            Ready = true;
            return true;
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
                    double bonus = primed ? Math.Round(BonusShare * BodyParts.WoolUnits(part) * state.ValuePerWool) : 0;
                    state.CompletePart(BodyParts.Bit(part), bonus);
                    if (primed) Completed?.Invoke(part, bonus);
                }
            primed = true;
        }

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

using System;
using System.Collections.Generic;
using ShearSize.Economy;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Spares the player the hunt for missed scraps. A part that is nearly done (PartTracker.DoneAt)
    /// sheds the rest in a wave that runs out from the player, and it is paid for; from GlowFrom on, what
    /// still stands on a part glows warmly, to be seen from afar. The last part of the whole sheep keeps
    /// one tuft, which only the player's own blades take: cutting it finishes her.
    /// </summary>
    public sealed class Leftovers
    {
        public const float GlowFrom = 0.88f, GlowFull = 0.94f; // shorn share of the part's wool
        public const float WaveSeconds = 1.1f, TuftRadius = 0.8f;
        const int HaloCells = 3; // how far the glow falls round what is left, in cells of the map (1.5 m)
        const float TuftCut = 0.25f; // share of the last tuft that may be left when it counts as cut

        readonly WoolField field;
        readonly GameState state;
        readonly PartTracker parts;
        readonly Func<Vector3> player;
        readonly Func<int, float> woolAt;
        readonly float[] original = new float[BodyParts.Cells]; // m3 in each map cell, for wool that isn't loaded
        readonly byte[] glow = new byte[BodyParts.Cells * 2];
        readonly Texture2D glowTex;
        bool tableRead, glowing, mark = true;
        int seenPasses;

        sealed class Wave { public BodyParts.Part Part; public bool Aloud; public List<int> Cells; public List<float> Out; public int At; public float Age, Far; public double Wool, Paid; }
        readonly List<Wave> waves = new List<Wave>();
        readonly double[] got = new double[BodyParts.Cells];

        /// <summary>A lump of wool dropped off: where, and its wool.</summary>
        public event Action<Vector3, double> Dropped;
        /// <summary>A part has shed the last of its wool: which, the wool, the coins, and whether the player is to notice.</summary>
        public event Action<BodyParts.Part, double, double, bool> Cleared;
        /// <summary>One tuft is left on the whole sheep: where.</summary>
        public event Action<Vector3> OneTuftLeft;
        /// <summary>It is cut.</summary>
        public event Action AllShorn;

        public bool Dropping => waves.Count > 0;

        public Leftovers(WoolField field, GameState state, PartTracker parts, Func<Vector3> player)
        {
            this.field = field; this.state = state; this.parts = parts; this.player = player;
            woolAt = k => original[k];
            glowTex = new Texture2D(WoolField.MapW, WoolField.MapH, TextureFormat.RG16, false, true) { name = "WoolGlow", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp, hideFlags = HideFlags.DontSave };
            Upload();
            parts.Completed += (part, _) => Drop(part, true);
            parts.LastLeft += LeaveOneTuft;
        }

        public void Dispose()
        {
            Shader.SetGlobalTexture("_WoolGlow", Texture2D.blackTexture);
            if (Application.isPlaying) UnityEngine.Object.Destroy(glowTex); else UnityEngine.Object.DestroyImmediate(glowTex);
        }

        /// <summary>After a load or on a new sheep: forget what was under way. Finished parts that still have scraps shed them on the next pass.</summary>
        public void Reset() { waves.Clear(); seenPasses = parts.Passes; mark = true; }

        /// <summary>The spot belongs to the last tuft, which nothing but the player's blades may touch.</summary>
        public bool IsLastTuft(Vector2 p) => state.LastTuft >= 0 && (p - Middle(state.LastTuft)).sqrMagnitude < (TuftRadius + 0.7f) * (TuftRadius + 0.7f);

        static Vector2 Middle(int k) => new Vector2(WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell, WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell);

        Vector3 OnWool(int k) { var p = Middle(k); return new Vector3(p.x, SheepShape.Skin(p.x, p.y) + field.WoolDepthAnywhere(p.x, p.y), p.y); }

        /// <summary>Call once a frame, after PartTracker.Step.</summary>
        public void Step(float dt)
        {
            if (!BodyParts.Ready) return;
            ReadTable();
            if (mark) { mark = false; MarkFinished(); }
            for (int w = waves.Count - 1; w >= 0; w--) if (Run(waves[w], dt)) waves.RemoveAt(w);
            if (parts.Passes == seenPasses) return;
            seenPasses = parts.Passes;
            // Done before this was in the game, or the game was closed in mid-wave: quietly now.
            for (int p = 1; p < BodyParts.Count; p++)
            {
                var part = (BodyParts.Part)p;
                if (state.PartDone(BodyParts.Bit(part)) && !state.PartCleared(BodyParts.Bit(part)) && !waves.Exists(w => w.Part == part)) Drop(part, false);
            }
            if (state.LastTuft >= 0) CheckTuft();
            // Every part finished by a build that knew no last tuft: she is bare, and the ending is due.
            else if (!state.AllShorn && waves.Count == 0 && NoneLeft()) state.MarkAllShorn();
            Glow();
        }

        bool NoneLeft()
        {
            for (int p = 1; p < BodyParts.Count; p++) if (BodyParts.TotalM3((BodyParts.Part)p) > 0 && !state.PartDone(BodyParts.Bit((BodyParts.Part)p))) return false;
            return true;
        }

        /// <summary>After a load: finished parts are bare to the skin. The last one drops all but its tuft again, in case the game was closed in mid-wave.</summary>
        void MarkFinished()
        {
            var bare = new List<int>();
            for (int p = 1; p < BodyParts.Count; p++)
            {
                int bit = BodyParts.Bit((BodyParts.Part)p);
                if (state.PartCleared(bit)) bare.AddRange(BodyParts.Ground((BodyParts.Part)p));
                else if (state.LastTuft >= 0 && !state.PartDone(bit))
                    Drop((BodyParts.Part)p, false, state.LastTuft);
            }
            if (bare.Count > 0) field.MarkBare(bare);
        }

        void ReadTable()
        {
            if (tableRead) return;
            tableRead = true;
            for (int i = 0; i < BodyParts.CellCount; i++) original[BodyParts.cellMap[i]] = BodyParts.cellW[i];
        }

        // ---- the wave ----

        /// <summary>The part lets go of whatever wool is left on it.</summary>
        public void Shed(BodyParts.Part part) => Drop(part, true);

        void Drop(BodyParts.Part part, bool aloud, int tuft = -1)
        {
            ReadTable();
            var from = player(); var here = new Vector2(from.x, from.z);
            var wave = new Wave { Part = part, Aloud = aloud, Cells = new List<int>(), Out = new List<float>() };
            var found = new List<(float d, int k)>();
            foreach (int k in BodyParts.Ground(part)) // bare ones too: the map rounds
            {
                if (tuft >= 0 && (Middle(k) - Middle(tuft)).magnitude < TuftRadius) continue;
                found.Add((Vector2.Distance(here, Middle(k)), k));
            }
            found.Sort((a, b) => a.d.CompareTo(b.d));
            float near = found.Count > 0 ? found[0].d : 0f;
            foreach (var (d, k) in found) { wave.Cells.Add(k); wave.Out.Add(d - near); }
            wave.Far = Mathf.Max(1f, found.Count > 0 ? found[found.Count - 1].d - near : 1f);
            waves.Add(wave);
        }

        /// <summary>One frame of a wave; true when it is over.</summary>
        bool Run(Wave w, float dt)
        {
            w.Age += dt;
            float reach = w.Far * Mathf.Pow(Mathf.Clamp01(w.Age / WaveSeconds), 1.5f); // slow by the player, then away
            int to = w.At;
            while (to < w.Cells.Count && w.Out[to] <= reach + 1e-3f) to++;
            if (to > w.At)
            {
                double all = field.Clear(w.Cells, w.At, to, woolAt, got, toSkin: true);
                w.Wool += all; state.Shorn += all;
                double due = Math.Floor(w.Wool * state.ValuePerWool); // as it goes: the game may be closed in mid-wave
                if (due > w.Paid) { state.Coins += due - w.Paid; w.Paid = due; }
                if (w.Aloud && Dropped != null)
                    for (int i = w.At; i < to; i++) if (got[i - w.At] > 0.3) Dropped(OnWool(w.Cells[i]), got[i - w.At]);
                w.At = to;
            }
            if (w.At < w.Cells.Count) return false;
            if (state.PartDone(BodyParts.Bit(w.Part))) state.MarkCleared(BodyParts.Bit(w.Part));
            Cleared?.Invoke(w.Part, w.Wool, w.Paid, w.Aloud);
            return true;
        }

        // ---- the last tuft ----

        /// <summary>Whether the blades get to a tuft here: not in the pockets between the solid head and its horns.</summary>
        public static bool InReach(Vector2 p) => HeadGround.Distance(p.x, p.y, out _) > 8f || !Solids.Blocked(p, 2.2f);

        void LeaveOneTuft(BodyParts.Part part)
        {
            if (state.LastTuft >= 0) return; // it is standing already
            ReadTable();
            var from = player(); var here = new Vector2(from.x, from.z);
            int best = -1; float score = 0f;
            for (int i = 0; i < BodyParts.CellCount; i++)
            {
                if (BodyParts.cellPart[i] != (byte)part) continue;
                int k = BodyParts.cellMap[i];
                float deep = original[k] / (WoolField.MapCell * WoolField.MapCell) * (1f - field.ShornCell(k));
                float s = Mathf.Min(deep, 0.5f) / (1f + Vector2.Distance(here, Middle(k)) / 15f);
                if (deep > 0.04f && s > score && InReach(Middle(k))) { score = s; best = k; }
            }
            if (best < 0) { Finish(part); return; } // cut to the last hair by hand already, or what is left is nowhere you can get at
            state.LeaveTuft(best, TuftWool(best));
            Drop(part, true, best);
            OneTuftLeft?.Invoke(OnWool(best));
        }

        /// <summary>Wool standing on the tuft's spot, in wool units.</summary>
        double TuftWool(int cell)
        {
            double m3 = 0; int r = Mathf.CeilToInt(TuftRadius / WoolField.MapCell), m0 = cell % WoolField.MapW, n0 = cell / WoolField.MapW;
            for (int n = Mathf.Max(0, n0 - r); n <= Mathf.Min(WoolField.MapH - 1, n0 + r); n++)
            for (int m = Mathf.Max(0, m0 - r); m <= Mathf.Min(WoolField.MapW - 1, m0 + r); m++)
            {
                int k = n * WoolField.MapW + m;
                if ((Middle(k) - Middle(cell)).magnitude < TuftRadius) m3 += original[k] * (1f - field.ShornCell(k));
            }
            return m3 / WoolField.WoolUnitM3;
        }

        void CheckTuft()
        {
            int cell = state.LastTuft; var mid = Middle(cell);
            if (TuftWool(cell) * 100 > state.LastTuftWool * TuftCut && InReach(mid)) return;
            for (int p = 1; p < BodyParts.Count; p++)
                if (BodyParts.TotalM3((BodyParts.Part)p) > 0 && !state.PartDone(BodyParts.Bit((BodyParts.Part)p))) { Finish((BodyParts.Part)p); return; }
        }

        void Finish(BodyParts.Part part)
        {
            state.MarkAllShorn();
            parts.FinishLast(part); // whose wave takes what the last snip left
            AllShorn?.Invoke();
        }

        // ---- the glow ----

        /// <summary>How strongly what is left of a part glows, 0 to 1.</summary>
        public float GlowOf(BodyParts.Part p) => state.PartDone(BodyParts.Bit(p)) || state.LastTuft >= 0 ? 0f : Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(GlowFrom, GlowFull, parts.Fraction(p)));

        public void Glow()
        {
            if (BodyParts.Ready) ReadTable();
            var of = new float[BodyParts.Count]; bool any = state.LastTuft >= 0;
            for (int p = 1; p < BodyParts.Count; p++) any |= (of[p] = GlowOf((BodyParts.Part)p)) > 0f;
            if (!any && !glowing) return;
            glowing = any;
            Array.Clear(glow, 0, glow.Length);
            int m0 = WoolField.MapW, m1 = -1, n0 = WoolField.MapH, n1 = -1; // the cells with wool left
            if (any)
                for (int i = 0; i < BodyParts.CellCount; i++)
                {
                    int k = BodyParts.cellMap[i];
                    float g = state.LastTuft >= 0 ? (Middle(k) - Middle(state.LastTuft)).magnitude < TuftRadius + 0.3f ? 1f : 0f : of[BodyParts.cellPart[i]];
                    if (g <= 0f) continue;
                    glow[2 * k] = (byte)(255f * g);
                    // Light from wool that still stands falls round it.
                    float left = original[k] / (WoolField.MapCell * WoolField.MapCell) * (1f - field.ShornCell(k));
                    if (left < 0.03f) continue;
                    int m = k % WoolField.MapW, n = k / WoolField.MapW; g *= Mathf.Clamp01(left / 0.12f);
                    m0 = Mathf.Min(m0, m); m1 = Mathf.Max(m1, m); n0 = Mathf.Min(n0, n); n1 = Mathf.Max(n1, n);
                    for (int b = Mathf.Max(0, n - HaloCells); b <= Mathf.Min(WoolField.MapH - 1, n + HaloCells); b++)
                    for (int a = Mathf.Max(0, m - HaloCells); a <= Mathf.Min(WoolField.MapW - 1, m + HaloCells); a++)
                    {
                        float near = 1.15f - Mathf.Sqrt((a - m) * (a - m) + (b - n) * (b - n)) / (HaloCells + 0.3f);
                        int h = 2 * (b * WoolField.MapW + a) + 1;
                        if (near > 0f) glow[h] = (byte)Mathf.Max(glow[h], 255f * g * Mathf.Min(near, 1f));
                    }
                }
            // The cones of single cells meet in creases, which showed as blocks: round them off.
            if (m1 >= m0)
                for (int pass = 0; pass < 2; pass++) { Soften(m0, m1, n0, n1, 1); Soften(m0, m1, n0, n1, WoolField.MapW); }
            Upload();
        }

        /// <summary>1-2-1 along rows (step 1) or columns (step MapW) of the halo, over the cells given and as far round them as it reaches.</summary>
        void Soften(int m0, int m1, int n0, int n1, int step)
        {
            const int r = HaloCells + 2;
            m0 = Mathf.Max(1, m0 - r); m1 = Mathf.Min(WoolField.MapW - 2, m1 + r); n0 = Mathf.Max(1, n0 - r); n1 = Mathf.Min(WoolField.MapH - 2, n1 + r);
            bool rows = step == 1;
            for (int o = rows ? n0 : m0; o <= (rows ? n1 : m1); o++)
            {
                int from = rows ? m0 : n0, to = rows ? m1 : n1, at = 2 * (rows ? o * WoolField.MapW + from : from * WoolField.MapW + o) + 1;
                int before = glow[at - 2 * step];
                for (int i = from; i <= to; i++, at += 2 * step) { int here = glow[at]; glow[at] = (byte)((before + 2 * here + glow[at + 2 * step] + 2) >> 2); before = here; }
            }
        }

        void Upload()
        {
            glowTex.SetPixelData(glow, 0); glowTex.Apply(false, false); 
            Shader.SetGlobalTexture("_WoolGlow", glowTex);
            Shader.SetGlobalVector("_WoolGlowRect", new Vector4(WoolField.MapMin.x, WoolField.MapMin.y, 1f / (WoolField.MapW * WoolField.MapCell), 1f / (WoolField.MapH * WoolField.MapCell)));
        }
    }
}

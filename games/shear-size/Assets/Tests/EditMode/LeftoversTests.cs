using System.Collections.Generic;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;
using P = ShearSize.World.BodyParts.Part;

namespace ShearSize.Tests
{
    /// <summary>Nobody has to hunt for the last scraps: crumbs fall, parts shed their rest, and one tuft stays for the player.</summary>
    public class LeftoversTests
    {
        /// <summary>The leg at (100, 45) shorn over 4 x 4 m, but for a square island in the middle.</summary>
        static WoolField LegWithIsland(float half)
        {
            var f = new WoolField(WorldBuilder.PatchOrigin);
            for (float z = 43f; z <= 47f; z += 0.1f)
            {
                if (Mathf.Abs(z - 45f) > half + 0.1f) { f.Stripe(new Vector2(98f, z), new Vector2(102f, z), 0.2f, 9f); continue; }
                f.Stripe(new Vector2(98f, z), new Vector2(100f - half - 0.1f, z), 0.2f, 9f);
                f.Stripe(new Vector2(100f + half + 0.1f, z), new Vector2(102f, z), 0.2f, 9f);
            }
            return f;
        }

        [Test]
        public void ACrumbFallsAndItsWoolIsCounted()
        {
            using var f = LegWithIsland(0.15f);
            Assert.Greater(f.WoolDepth(100f, 45f), 0.2f, "the island stands");
            double before = f.TotalWool(); int fell = 0; double heard = 0;
            double got = f.ClearCrumbs(new Vector2(100.6f, 45.4f), 0.8f, 1000, null, (at, wide, wool) =>
            {
                fell++; heard += wool;
                Assert.Less(Vector2.Distance(new Vector2(at.x, at.z), new Vector2(100f, 45f)), 0.1f); Assert.That(wide, Is.InRange(0.2f, 0.6f));
            });
            Assert.AreEqual(1, fell); Assert.Greater(got, 1.0); Assert.AreEqual(got, heard, 1e-9);
            Assert.AreEqual(got, before - f.TotalWool(), 1e-3, "no wool is lost or made up");
            Assert.Less(f.WoolDepth(100f, 45f), 0.006f); Assert.Greater(f.WoolDepth(97f, 45f), 0.2f, "the fleece round the clearing stays");
            Assert.AreEqual(0, f.ClearCrumbs(new Vector2(100.6f, 45.4f), 0.8f, 1000, null, null), "once");
        }

        [Test]
        public void WhatIsNoCrumbStays()
        {
            using (var f = LegWithIsland(0.15f))
            {
                Assert.AreEqual(0, f.ClearCrumbs(new Vector2(100f, 45f), 0.8f, 0.5, null, null), "too much wool for this tool");
                Assert.AreEqual(0, f.ClearCrumbs(new Vector2(100f, 45f), 0.8f, 1000, m => true, null), "spared");
                Assert.AreEqual(0, f.ClearCrumbs(new Vector2(94f, 45f), 0.8f, 1000, null, null), "too far from the cut");
            }
            using (var f = LegWithIsland(0.7f)) Assert.AreEqual(0, f.ClearCrumbs(new Vector2(100f, 45f), 0.8f, 1e6, null, null), "a big patch is work, not a crumb");
            using (var f = new WoolField(WorldBuilder.PatchOrigin)) Assert.AreEqual(0, f.ClearCrumbs(new Vector2(100f, 45f), 0.8f, 1e6, null, null), "an untouched fleece");
        }

        static List<int> CellsOf(P part)
        {
            BodyParts.BuildAll();
            var l = new List<int>();
            for (int k = 0; k < BodyParts.Cells; k++)
            {
                float x = WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell, z = WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell;
                if (SheepShape.OriginalWool(x, z) > 0.003f && BodyParts.PartAt(x, z) == part) l.Add(k);
            }
            return l;
        }

        static float WoolM3(int k)
        {
            float x = WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell, z = WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell;
            return SheepShape.OriginalWool(x, z) * WoolField.MapCell * WoolField.MapCell;
        }

        static Vector2 Mid(int k) => new Vector2(WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell, WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell);

        /// <summary>Shears a part by hand but for every `skip`th spot.</summary>
        static void AllBut(WoolField f, List<int> cells, int skip)
        {
            var cut = new List<int>();
            for (int i = 0; i < cells.Count; i++) if (i % skip != skip / 2) cut.Add(cells[i]);
            f.Clear(cut, 0, cut.Count, WoolM3);
        }

        static void Play(PartTracker parts, Leftovers left, int frames)
        {
            for (int i = 0; i < frames; i++) { parts.Step(1f / 30f); left.Step(1f / 30f); }
        }

        [TestCase(P.LeftHoof)]  // in the loaded window
        [TestCase(P.RightKnee)] // far from it
        public void ANearlyDonePartShedsTheRestAndPaysForIt(P part)
        {
            using var f = new WoolField(WorldBuilder.PatchOrigin);
            var s = new GameState(); var parts = new PartTracker(f.Shorn, s);
            var left = new Leftovers(f, s, parts, () => WorldBuilder.StartFeet);
            try
            {
                var cells = CellsOf(part);
                parts.Sweep(); // the first, silent pass
                AllBut(f, cells, 60);
                double coins = 0, wool = 0; int cleared = 0;
                left.Cleared += (p, w, c, aloud) => { Assert.AreEqual(part, p); Assert.IsTrue(aloud); cleared++; wool = w; coins = c; };
                Play(parts, left, 120);
                Assert.AreEqual(1, cleared); Assert.IsTrue(s.PartDone(BodyParts.Bit(part))); Assert.IsTrue(s.PartCleared(BodyParts.Bit(part)));
                Assert.Greater(wool, 0.5); Assert.AreEqual(wool, s.Shorn, 1e-6, "it counts as shorn"); Assert.AreEqual(System.Math.Floor(wool), coins, 1.0, "at one coin each");
                foreach (int k in cells) Assert.Greater(f.ShornCell(k), 0.9f, $"scraps at {Mid(k)}");

                // It is in the save, and the same when the player walks there.
                using var g = new WoolField(WorldBuilder.PatchOrigin);
                g.ImportCut(f.ExportCut());
                var at = Mid(cells[cells.Count / 2]);
                foreach (var field in new[] { f, g })
                {
                    field.Follow(new Vector3(at.x, 0f, at.y), immediate: true);
                    foreach (int k in cells) if (field.Contains(Mid(k).x, Mid(k).y)) Assert.Less(field.WoolDepth(Mid(k).x, Mid(k).y), 0.03f, $"wool again at {Mid(k)}"); // a spot on the border blends into its neighbour
                }
            }
            finally { left.Dispose(); }
        }

        /// <summary>
        /// Baa-bots shear most of a part while the player is elsewhere, by the coarse map. What they have
        /// shorn, and the rest once the part is done, must still be bare when the player walks up to it.
        /// </summary>
        [Test]
        public void NothingStandsAgainWhereTheBotsHaveShorn()
        {
            using var f = new WoolField(WorldBuilder.PatchOrigin);
            var at = new Vector2(10f, 20f); // the back, far from the camp
            Assert.IsFalse(f.Contains(at.x, at.y));
            for (int pass = 0; pass < 14; pass++)
                for (float z = at.y - 4f; z <= at.y + 4f; z += 0.45f)
                    f.StripeAnywhere(new Vector2(at.x - 4f, z), new Vector2(at.x + 4f, z), 1f, 0.5f);
            f.Follow(new Vector3(at.x, 0f, at.y), immediate: true);
            float worst = 0f;
            for (float z = -3f; z <= 3f; z += 0.1f) for (float x = -3f; x <= 3f; x += 0.1f) worst = Mathf.Max(worst, f.WoolDepth(at.x + x, at.y + z));
            Assert.Less(worst, 0.03f, "the bots' ground");
        }

        [Test]
        public void ADonePartIsBareToTheTouch()
        {
            using var f = new WoolField(WorldBuilder.PatchOrigin);
            var cells = CellsOf(P.LowerBack);
            var s = new GameState(); var parts = new PartTracker(f.Shorn, s);
            var left = new Leftovers(f, s, parts, () => WorldBuilder.StartFeet);
            try
            {
                // Uneven work from afar: the map comes close to full here and there, but not everywhere.
                var at = Mid(cells[cells.Count / 2]);
                for (int pass = 0; pass < 10; pass++)
                    for (float z = at.y - 5f; z <= at.y + 5f; z += 0.7f) f.StripeAnywhere(new Vector2(at.x - 5f, z), new Vector2(at.x + 5f, z), 0.8f, 0.5f);
                left.Shed(P.LowerBack);
                for (int i = 0; i < 60; i++) left.Step(1f / 30f);
                Assert.IsFalse(left.Dropping);
                f.Follow(new Vector3(at.x, 0f, at.y), immediate: true);
                float worst = 0f;
                for (float z = -4f; z <= 4f; z += 0.1f) for (float x = -4f; x <= 4f; x += 0.1f)
                    if (BodyParts.PartAt(at.x + x, at.y + z) == P.LowerBack) worst = Mathf.Max(worst, f.WoolDepth(at.x + x, at.y + z));
                Assert.Less(worst, 0.03f);
            }
            finally { left.Dispose(); }
        }

        /// <summary>The deepest wool on a part's own ground, hair by hair, and how many spots of it were loaded.</summary>
        static (float deep, int seen) Deepest(WoolField f, P part)
        {
            float worst = 0f; int seen = 0;
            foreach (int k in BodyParts.Ground(part))
            for (int j = 0; j < 8; j++) for (int i = 0; i < 8; i++)
            {
                float x = Mid(k).x + (i - 3.5f) / 16f, z = Mid(k).y + (j - 3.5f) / 16f;
                if (!f.Contains(x, z)) continue;
                bool own = true; // not the seam to a neighbour, who still has its wool
                for (int d = 0; d < 9; d++) { var q = BodyParts.PartAt(x + (d % 3 - 1) * 0.55f, z + (d / 3 - 1) * 0.55f); own &= q == part || q == P.None; }
                if (!own) continue;
                seen++; worst = Mathf.Max(worst, f.WoolDepth(x, z));
            }
            return (worst, seen);
        }

        /// <summary>Not a speck, no stubble, no spike on its rim: here, when the player walks up to it, and in the save.</summary>
        [TestCase(P.LeftHoof)]
        [TestCase(P.RightKnee)]
        [TestCase(P.LeftBelly)]
        public void AFinishedPartIsBareToTheSkin(P part)
        {
            using var f = new WoolField(WorldBuilder.PatchOrigin); using var g = new WoolField(WorldBuilder.PatchOrigin);
            var s = new GameState(); var parts = new PartTracker(f.Shorn, s); var left = new Leftovers(f, s, parts, () => WorldBuilder.StartFeet);
            Leftovers again = null;
            try
            {
                var cells = CellsOf(part); var at = Mid(cells[cells.Count / 2]); var there = new Vector3(at.x, 0f, at.y);
                parts.Sweep(); AllBut(f, cells, 60); Play(parts, left, 120);
                Assert.IsTrue(s.PartCleared(BodyParts.Bit(part)));
                f.Follow(there, immediate: true);
                var (deep, seen) = Deepest(f, part);
                Assert.Greater(seen, 1000); Assert.AreEqual(0f, deep, 1e-4f, "bare");

                // Closed and opened again, also a save from when stubble and spikes were left.
                foreach (var cut in new[] { f.ExportCut(), null })
                {
                    if (cut != null) g.ImportCut(cut); else { g.Regrow(); AllBut(g, cells, 60); Assert.Greater(Deepest(g, part).deep, 0.003f); }
                    again?.Dispose();
                    again = new Leftovers(g, s, new PartTracker(g.Shorn, s), () => WorldBuilder.StartFeet);
                    again.Step(1f / 30f); g.Follow(there, immediate: true);
                    Assert.AreEqual(0f, Deepest(g, part).deep, 1e-4f, cut != null ? "after a load" : "an older save");
                }
                g.Regrow(); Assert.Greater(Deepest(g, part).deep, 0.05f, "the next sheep has it all again");
            }
            finally { left.Dispose(); again?.Dispose(); }
        }

        [Test]
        public void AnOlderSaveShedsItsScrapsQuietly()
        {
            using var f = new WoolField(WorldBuilder.PatchOrigin);
            var s = new GameState(); s.CompletePart(BodyParts.Bit(P.LeftHoof), 0);
            AllBut(f, CellsOf(P.LeftHoof), 60);
            var parts = new PartTracker(f.Shorn, s); var left = new Leftovers(f, s, parts, () => WorldBuilder.StartFeet);
            try
            {
                int loud = 0, quiet = 0; parts.Completed += (p, c) => loud++; left.Dropped += (p, w) => loud++;
                left.Cleared += (p, w, c, aloud) => { if (aloud) loud++; else quiet++; };
                Play(parts, left, 150);
                Assert.AreEqual(0, loud); Assert.AreEqual(1, quiet); Assert.IsTrue(s.PartCleared(BodyParts.Bit(P.LeftHoof)));
            }
            finally { left.Dispose(); }
        }

        [Test]
        public void TheLastTuftOfAllIsThePlayers()
        {
            using var f = new WoolField(WorldBuilder.PatchOrigin);
            var s = new GameState(); BodyParts.BuildAll();
            for (int p = 1; p < BodyParts.Count; p++) if ((P)p != P.LeftHoof) { s.CompletePart(BodyParts.Bit((P)p), 0); s.MarkCleared(BodyParts.Bit((P)p)); }
            var parts = new PartTracker(f.Shorn, s); var left = new Leftovers(f, s, parts, () => WorldBuilder.StartFeet);
            try
            {
                parts.Sweep();
                var cells = CellsOf(P.LeftHoof); AllBut(f, cells, 60);
                Vector3 tuft = default; int tufts = 0, done = 0, all = 0;
                left.OneTuftLeft += p => { tufts++; tuft = p; }; left.AllShorn += () => all++; parts.Completed += (p, c) => done++;
                Play(parts, left, 300);
                Assert.AreEqual(1, tufts, "one tuft is left standing, and said so once");
                Assert.AreEqual(0, done, "the last part does not finish by itself"); Assert.IsFalse(s.AllShorn);
                var at = new Vector2(tuft.x, tuft.z);
                Assert.Greater(f.WoolDepth(at.x, at.y), 0.04f); Assert.IsTrue(left.IsLastTuft(at));
                foreach (int k in cells) if (!left.IsLastTuft(Mid(k))) Assert.Greater(f.ShornCell(k), 0.9f, "nothing else is left");
                Assert.That(s.WoollyPercent, Is.GreaterThan(0.0), "she is not quite bare");

                var saved = new System.IO.MemoryStream(); s.Write(new System.IO.BinaryWriter(saved)); saved.Position = 0;
                Assert.AreEqual(s.LastTuft, GameState.Read(new System.IO.BinaryReader(saved)).LastTuft, "the tuft is in the save");

                for (int i = 0; i < 60; i++) f.Snip(at + new Vector2(i % 5 - 2, i / 5 % 5 - 2) * 0.35f, 0.7f, 0.5f, i);
                Play(parts, left, 120);
                Assert.AreEqual(1, all); Assert.AreEqual(1, done, "the last snip finishes her");
                Assert.IsTrue(s.AllShorn); Assert.AreEqual(0.0, s.WoollyPercent); Assert.Less(s.LastTuft, 0);
                s.NewGamePlus(); Assert.IsFalse(s.AllShorn); Assert.IsFalse(s.PartCleared(BodyParts.Bit(P.LeftHoof)));
            }
            finally { left.Dispose(); }
        }

        [Test]
        public void WhatIsLeftGlowsOnlyNearTheEnd()
        {
            using var f = new WoolField(WorldBuilder.PatchOrigin);
            float share = 0.8f; var s = new GameState();
            var parts = new PartTracker((x, z) => BodyParts.PartAt(x, z) == P.LeftHoof ? share : 0f, s); var left = new Leftovers(f, s, parts, () => WorldBuilder.StartFeet);
            try
            {
                parts.Sweep(); Assert.AreEqual(0f, left.GlowOf(P.LeftHoof));
                share = 0.91f; parts.Sweep(); Assert.That(left.GlowOf(P.LeftHoof), Is.InRange(0.2f, 0.8f));
                share = 0.955f; parts.Sweep(); Assert.AreEqual(1f, left.GlowOf(P.LeftHoof)); Assert.AreEqual(0f, left.GlowOf(P.LeftForeleg));
                share = 0.98f; parts.Sweep(); Assert.AreEqual(0f, left.GlowOf(P.LeftHoof), "done");
            }
            finally { left.Dispose(); }
        }

        [Test]
        public void TheGlowIsSoftAtItsEdges()
        {
            using var f = LegWithIsland(0.5f); f.Pump(); var s = new GameState(); var part = BodyParts.PartAt(100f, 45f);
            var parts = new PartTracker((x, z) => BodyParts.PartAt(x, z) == part ? 0.955f : 0f, s); var left = new Leftovers(f, s, parts, () => WorldBuilder.StartFeet);
            try
            {
                parts.Sweep(); left.Glow();
                var px = ((Texture2D)Shader.GetGlobalTexture("_WoolGlow")).GetPixelData<byte>(0);
                int Halo(int m, int n) => px[2 * (n * WoolField.MapW + m) + 1];
                int m0 = Mathf.FloorToInt((100f - WoolField.MapMin.x) / WoolField.MapCell), n0 = Mathf.FloorToInt((45f - WoolField.MapMin.y) / WoolField.MapCell);
                Assert.Greater(Halo(m0, n0), 200, "full on the island"); int step = 0;
                for (int n = n0 - 6; n <= n0 + 6; n++) for (int m = m0 - 6; m <= m0 + 6; m++)
                    step = Mathf.Max(step, Mathf.Max(Mathf.Abs(Halo(m, n) - Halo(m + 1, n)), Mathf.Abs(Halo(m, n) - Halo(m, n + 1))));
                Assert.Less(step, 90, "no cell stands out from the next");
            }
            finally { left.Dispose(); }
        }
    }
}

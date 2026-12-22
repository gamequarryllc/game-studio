using System.IO;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Wool;
using ShearSize.World;
using P = ShearSize.World.BodyParts.Part;

namespace ShearSize.Tests
{
    public class BodyPartsTests
    {
        [Test]
        public void PointsMapToTheirParts()
        {
            Assert.AreEqual(P.LeftHoof, BodyParts.PartAt(116.95f, 48.4f), "the wool ring round the hoof");
            Assert.AreEqual(P.LeftHoof, BodyParts.PartAt(115f, 45f), "the bare hoof itself");
            Assert.AreEqual(P.LeftForeleg, BodyParts.PartAt(100f, 45f));
            Assert.AreEqual(P.Neck, BodyParts.PartAt(80f, 1f));
            Assert.AreEqual(P.Chest, BodyParts.PartAt(70f, 30f));
            Assert.AreEqual(P.LeftShoulder, BodyParts.PartAt(40f, 40f));
            Assert.AreEqual(P.RightShoulder, BodyParts.PartAt(40f, -40f));
            Assert.AreEqual(P.UpperBack, BodyParts.PartAt(20f, 0f));
            Assert.AreEqual(P.LowerBack, BodyParts.PartAt(-20f, 0f));
            Assert.AreEqual(P.LeftFlank, BodyParts.PartAt(-10f, 35f));
            Assert.AreEqual(P.RightFlank, BodyParts.PartAt(-10f, -35f));
            Assert.AreEqual(P.LeftBelly, BodyParts.PartAt(-10f, 55f));
            Assert.AreEqual(P.RightBelly, BodyParts.PartAt(-10f, -55f));
            Assert.AreEqual(P.LeftRump, BodyParts.PartAt(-60f, 30f));
            Assert.AreEqual(P.RightRump, BodyParts.PartAt(-60f, -30f));
            Assert.AreEqual(P.LeftHindLeg, BodyParts.PartAt(-34f, 60f));
            Assert.AreEqual(P.RightKnee, BodyParts.PartAt(88f, -40f));
            Assert.AreEqual(P.None, BodyParts.PartAt(0f, 100f), "the meadow");
        }

        [Test]
        public void NearestFindsTheHoofFromTheMeadowBesideIt()
        {
            Assert.AreEqual(P.LeftHoof, BodyParts.Nearest(121f, 45f));
            Assert.AreEqual(P.None, BodyParts.Nearest(400f, 400f));
        }

        [Test]
        public void EveryPartHoldsWoolAndTheyAddUpToTheSheep()
        {
            BodyParts.BuildAll();
            double sum = 0;
            for (int p = 1; p < BodyParts.Count; p++)
            {
                var part = (P)p;
                Assert.Greater(BodyParts.WoolUnits(part), 100.0, BodyParts.Name(part) + " has wool on the shorn map");
                Assert.IsNotEmpty(BodyParts.Name(part));
                sum += BodyParts.WoolUnits(part);
            }
            Assert.AreEqual(GameState.TotalWool, sum, GameState.TotalWool * 0.1, "the parts hold about the whole fleece");
            Assert.Less(BodyParts.WoolUnits(P.LeftHoof), BodyParts.WoolUnits(P.LeftForeleg), "the hoof is the first, quickest goal");
        }

        /// <summary>
        /// The baked table against the sheep's shape, cell by cell, and the shares it gives for a ragged
        /// cut (bands of different width and a sheared half) against exact live counting.
        /// </summary>
        [Test]
        public void TheBakedTableMatchesTheSheep()
        {
            var clock = System.Diagnostics.Stopwatch.StartNew();
            var table = BodyParts.ReadTable();
            double loadMs = clock.Elapsed.TotalMilliseconds;
            Assert.IsNotNull(table, "run ShearSize.EditorTools.BodyPartsBake.Run");
            clock.Restart();
            int cells = BodyParts.Cells, off = 0;
            var live = new ushort[cells];
            for (int k = 0; k < cells; k++) live[k] = BodyParts.Pack(k);
            double liveMs = clock.Elapsed.TotalMilliseconds;
            double[] total = new double[BodyParts.Count], baked = new double[BodyParts.Count];
            double[,] cut = new double[3, BodyParts.Count], bakedCut = new double[3, BodyParts.Count];
            for (int k = 0; k < cells; k++)
            {
                var a = BodyParts.Unpack(live[k]); var b = BodyParts.Unpack(table[k]);
                if (System.Math.Abs(a.depth - b.depth) > 0.01f || a.part != b.part) off++;
                float x = WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell, z = WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell;
                double w = SheepShape.OriginalWool(x, z); int p = (int)BodyParts.PartAt(x, z);
                total[p] += w; baked[(int)b.part] += b.depth;
                for (int c = 0; c < 3; c++)
                {
                    bool shorn = c == 0 ? (x + z) % 3f > 1f : c == 1 ? z % 14f > 5f : x > 20f;
                    if (shorn) { cut[c, p] += w; bakedCut[c, (int)b.part] += b.depth; }
                }
            }
            double worst = 0;
            for (int p = 1; p < BodyParts.Count; p++)
            for (int c = 0; c < 3; c++)
                worst = System.Math.Max(worst, 100 * System.Math.Abs(cut[c, p] / total[p] - bakedCut[c, p] / baked[p]));
            TestContext.WriteLine($"load and check {loadMs:F1} ms, live {liveMs:F0} ms, {off} cells differ, shares within {worst:F4} points");
            Assert.LessOrEqual(off, cells / 1000, "run ShearSize.EditorTools.BodyPartsBake.Run");
            Assert.Less(worst, 0.5);
        }

        [Test]
        public void FractionsAreWoolWeightedSharesOfTheMap()
        {
            var tracker = new PartTracker((x, z) => 0.5f, null);
            tracker.Sweep();
            Assert.IsTrue(tracker.Ready);
            for (int p = 1; p < BodyParts.Count; p++) Assert.AreEqual(0.5f, tracker.Fraction((P)p), 1e-4f);
            Assert.AreEqual(0.5f, tracker.Whole, 1e-4f);

            var hoofOnly = new PartTracker((x, z) => BodyParts.PartAt(x, z) == P.LeftHoof ? 1f : 0f, null);
            hoofOnly.Sweep();
            Assert.AreEqual(1f, hoofOnly.Fraction(P.LeftHoof), 1e-4f);
            Assert.AreEqual(0f, hoofOnly.Fraction(P.LeftForeleg), 1e-6f);
            Assert.AreEqual(BodyParts.WoolUnits(P.LeftHoof) / GameStateTotal(), hoofOnly.Whole, 1e-4f);
        }

        [Test]
        public void StepSpreadsOnePassOverAboutASecond()
        {
            var tracker = new PartTracker((x, z) => 1f, null);
            tracker.Sweep(); // table built, first pass done
            for (int f = 0; f < 59; f++) tracker.Step(1f / 60f);
            Assert.AreEqual(1, tracker.Passes, "not through a pass after 59 frames");
            tracker.Step(1f / 60f); tracker.Step(1f / 60f);
            Assert.AreEqual(2, tracker.Passes, "through after about 60");
        }

        [Test]
        public void FinishingAPartPaysOnceAndIsSaved()
        {
            float hoof = 0f;
            var s = new GameState();
            var tracker = new PartTracker((x, z) => BodyParts.PartAt(x, z) == P.LeftHoof ? hoof : 0f, s);
            int banners = 0; double paid = 0;
            tracker.Completed += (part, coins) => { banners++; paid += coins; Assert.AreEqual(P.LeftHoof, part); };
            tracker.Sweep();
            hoof = 0.9f; tracker.Sweep();
            Assert.AreEqual(0, banners, "90% is not done");
            hoof = 0.99f; tracker.Sweep(); tracker.Sweep();
            Assert.AreEqual(1, banners, "done once");
            Assert.IsTrue(s.PartDone(BodyParts.Bit(P.LeftHoof)));
            Assert.AreEqual(System.Math.Round(PartTracker.BonusShare * BodyParts.WoolUnits(P.LeftHoof)), paid, 0.5, "the bonus is a share of the hoof's wool at 1 coin each");
            Assert.AreEqual(paid, s.Coins, 1e-9);
            Assert.AreEqual(1f, tracker.Progress(P.LeftHoof));

            var ms = new MemoryStream();
            s.Write(new BinaryWriter(ms));
            ms.Position = 0;
            var r = GameState.Read(new BinaryReader(ms));
            Assert.IsTrue(r.PartDone(BodyParts.Bit(P.LeftHoof)), "done parts are in the save");
            Assert.IsFalse(r.PartDone(BodyParts.Bit(P.LeftForeleg)));
            r.NewGamePlus();
            Assert.IsFalse(r.PartDone(BodyParts.Bit(P.LeftHoof)), "the regrown sheep starts over");
        }

        [Test]
        public void AnOldSaveWithPartsShornMarksThemQuietly()
        {
            var s = new GameState(); // no "parts" level, as in saves from before
            var tracker = new PartTracker((x, z) => BodyParts.PartAt(x, z) == P.LeftHoof ? 1f : 0f, s);
            int banners = 0;
            tracker.Completed += (part, coins) => banners++;
            tracker.Sweep();
            Assert.AreEqual(0, banners);
            Assert.AreEqual(0, s.Coins);
            Assert.IsTrue(s.PartDone(BodyParts.Bit(P.LeftHoof)));
        }

        static float GameStateTotal()
        {
            double sum = 0;
            for (int p = 1; p < BodyParts.Count; p++) sum += BodyParts.WoolUnits((P)p);
            return (float)sum;
        }
    }
}

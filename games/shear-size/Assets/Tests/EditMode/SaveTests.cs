using System;
using System.IO;
using System.Reflection;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class SaveTests
    {
        [Test]
        public void GameStateSurvivesARoundTrip()
        {
            var s = new GameState { Coins = 123.5, Shorn = 999, Tool = 1, Carry = 1, Baler = true, Pile = 7, Pressed = 3, TruckTimer = 4.5f };
            s.Levels["whetstone"] = 3; s.Levels["press"] = 2;
            var ms = new MemoryStream();
            s.Write(new BinaryWriter(ms));
            ms.Position = 0;
            var r = GameState.Read(new BinaryReader(ms));
            Assert.AreEqual(123.5, r.Coins); Assert.AreEqual(999, r.Shorn);
            Assert.AreEqual(1, r.Tool); Assert.AreEqual(1, r.Carry); Assert.IsTrue(r.Baler);
            Assert.AreEqual(7, r.Pile); Assert.AreEqual(3, r.Pressed); Assert.AreEqual(4.5f, r.TruckTimer);
            Assert.AreEqual(3, r.Level("whetstone")); Assert.AreEqual(2, r.Level("press"));
        }

        [Test]
        public void LoadClampsContentThisBuildDoesNotHave()
        {
            var s = new GameState { Tool = 7, Carry = 9 };
            s.Levels["whetstone"] = 999;
            var ms = new MemoryStream();
            s.Write(new BinaryWriter(ms));
            ms.Position = 0;
            var r = GameState.Read(new BinaryReader(ms));
            Assert.AreEqual(GameState.PrototypeTools - 1, r.Tool);
            Assert.AreEqual(GameState.Carries.Length - 1, r.Carry);
            Assert.AreEqual(25, r.Level("whetstone"));
        }

        [Test]
        public void CutFleeceSurvivesARoundTrip()
        {
            using (var a = new WoolField(WorldBuilder.PatchOrigin))
            using (var b = new WoolField(WorldBuilder.PatchOrigin))
            {
                var spot = new Vector2(116.95f, 48.4f);
                float before = b.WoolDepth(spot.x, spot.y);
                for (int i = 0; i < 5; i++) a.Snip(spot, 0.4f, 0.04f, i + 1);
                b.ImportCut(a.ExportCut());
                Assert.AreEqual(a.TotalWool(), b.TotalWool(), 1e-6);
                Assert.AreEqual(a.SurfaceHeight(spot.x, spot.y), b.SurfaceHeight(spot.x, spot.y), 1e-5f);
                Assert.Less(b.WoolDepth(spot.x, spot.y), before - 0.1f, "the cut came back");
            }
        }

        // --- whole save files ------------------------------------------------------------------

        static readonly Vector2 Spot = new Vector2(116.95f, 48.4f), Leg = new Vector2(101f, 45f), Back = new Vector2(12f, 0f);

        /// <summary>As much of a game as SaveGame needs, without building the world.</summary>
        sealed class Rig : IDisposable
        {
            public readonly Game Game; public readonly SaveGame Save; public readonly WoolField Field;
            readonly GameObject go = new GameObject("SaveRig");

            public Rig(string path)
            {
                Game = go.AddComponent<Game>();
                var world = go.AddComponent<WorldBuilder>();
                Field = new WoolField(WorldBuilder.PatchOrigin);
                Set(world, "Field", Field);
                Set(Game, "World", world); Set(Game, "State", new GameState()); Set(Game, "Offers", new Offers());
                var player = go.AddComponent<PlayerController>(); player.Field = Field;
                Set(Game, "Player", player); Set(Game, "Cutter", go.AddComponent<Cutter>());
                Save = SaveGame.Attach(Game, path);
            }

            static void Set(object o, string property, object value) =>
                o.GetType().GetField($"<{property}>k__BackingField", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(o, value);

            public void See(Vector2 p) => Field.Follow(new Vector3(p.x, 0f, p.y), immediate: true);
            /// <summary>How much was cut off at a spot, wherever the window is.</summary>
            public float Cut(Vector2 p) { See(p); return Field.OriginalSurface(p.x, p.y) - Field.SurfaceHeight(p.x, p.y); }

            public void Dispose() { Save.Wait(); Field.Dispose(); UnityEngine.Object.DestroyImmediate(go); }
        }

        string path;

        [SetUp] public void NewPath() => path = Path.Combine(Path.GetTempPath(), "shear-size-test-" + Guid.NewGuid().ToString("N"));

        [TearDown]
        public void Clean()
        {
            if (File.Exists(path)) File.Delete(path);
            if (File.Exists(path + ".tmp")) File.Delete(path + ".tmp");
        }

        static void AssertSameFleece(Rig a, Rig b, params Vector2[] spots)
        {
            foreach (var p in spots)
            {
                Assert.AreEqual(a.Cut(p), b.Cut(p), 1e-5f, $"cut at {p}");
                Assert.AreEqual(a.Field.TotalWool(), b.Field.TotalWool(), 1e-6, $"all wool round {p}");
                Assert.AreEqual(a.Field.Shorn(p.x, p.y), b.Field.Shorn(p.x, p.y), 0.01f);
                Assert.AreEqual(a.Field.Bared(p.x, p.y), b.Field.Bared(p.x, p.y), 0.01f);
            }
        }

        /// <summary>save-v3.bytes was written by the build before save version 4 (commit 7ad9837).</summary>
        [Test]
        public void AFileFromTheOldBuildStillLoads()
        {
            File.Copy(Path.Combine(Application.dataPath, "Tests/EditMode/save-v3.bytes"), path);
            using var r = new Rig(path);
            CheckOld(r);
            r.Save.Save(); // now in the new format
            using var again = new Rig(path);
            CheckOld(again);
            AssertSameFleece(r, again, Spot, Leg, Back);
        }

        static void CheckOld(Rig r)
        {
            var s = r.Game.State;
            Assert.AreEqual(1234.5, s.Coins); Assert.AreEqual(777, s.Shorn); Assert.AreEqual(2, s.Tool); Assert.AreEqual(1, s.Carry); Assert.IsTrue(s.Baler);
            Assert.AreEqual(4, s.Level("whetstone")); Assert.IsTrue(s.Owns("chute1")); Assert.IsTrue(r.Game.Offers.Licence);
            Assert.AreEqual(11f, r.Game.Cutter.Carry); Assert.AreEqual(33f, r.Game.Player.Yaw); Assert.AreEqual(120f, r.Game.Player.Feet.x);
            Assert.AreEqual(0.206897125f, r.Cut(Spot), 1e-4f, "five snips");
            Assert.AreEqual(0.399908066f, r.Cut(Leg), 1e-4f, "a clippers stripe");
            Assert.AreEqual(0.1501503f, r.Cut(Back), 1e-4f, "a robot's stripe");
        }

        [Test]
        public void BackgroundSavesOnlyAddWhatChangedButTheFileHoldsEverything()
        {
            using var a = new Rig(path);
            a.Game.State.Coins = 5e9;
            a.Field.Snip(Spot, 0.5f, 0.1f, 1);
            Assert.IsTrue(a.Save.SaveInBackground());
            a.Save.Wait();
            // Elsewhere now: the snipped tile leaves the window; a stripe and a robot's stripe are new.
            a.See(Leg); a.Field.Stripe(Leg - Vector2.right * 2f, Leg + Vector2.right * 2f, 0.6f, 0.4f);
            a.Field.StripeAnywhere(Back - Vector2.right * 2f, Back + Vector2.right * 2f, 0.8f, 0.15f);
            Assert.IsTrue(a.Save.SaveInBackground());
            a.Save.Wait();
            // A second bite in a tile that was saved before, and a tile cut and then left behind unsaved.
            a.Field.StripeAnywhere(Back - Vector2.right * 2f, Back + Vector2.right * 2f, 0.8f, 0.15f);
            a.See(Spot); a.Field.Snip(Spot, 0.5f, 0.1f, 2); a.See(new Vector2(-40f, 0f));
            Assert.IsTrue(a.Save.SaveInBackground());
            a.Save.Wait();
            using var b = new Rig(path);
            Assert.AreEqual(5e9, b.Game.State.Coins);
            AssertSameFleece(a, b, Spot, Leg, Back);
            Assert.Greater(b.Cut(Spot), 0.1f); Assert.Greater(b.Cut(Leg), 0.1f); Assert.Greater(b.Cut(Back), 0.1f);
        }

        [Test]
        public void TilesShornToTheStubbleComeBackExactlyAndTakeNoRoom()
        {
            using var a = new Rig(path);
            a.See(Leg);
            int empty = a.Field.ExportCut().Length;
            a.Field.Stripe(Leg - Vector2.right * 6f, Leg + Vector2.right * 6f, 16f, 40f); // everything within 6 m
            int shorn = a.Field.ExportCut().Length;
            Assert.Less(shorn - empty, 100_000, "about 80 tiles are 660 kB raw");
            a.Save.Save();
            using var b = new Rig(path);
            AssertSameFleece(a, b, Leg);
            // The same after leaving and coming back, and with a robot driving over it from afar.
            a.See(Back); b.See(Back);
            var end = Leg + Vector2.right * 1.5f;
            Assert.AreEqual(a.Field.StripeAnywhere(Leg, end, 0.8f, 0.15f), b.Field.StripeAnywhere(Leg, end, 0.8f, 0.15f), 1e-9);
            AssertSameFleece(a, b, Leg);
        }

        [Test]
        public void CuttingWhileASaveRunsDoesNotReachIntoIt()
        {
            using var a = new WoolField(WorldBuilder.PatchOrigin);
            using var b = new WoolField(WorldBuilder.PatchOrigin);
            void Robot() => a.StripeAnywhere(Back - Vector2.right * 2f, Back + Vector2.right * 2f, 0.8f, 0.15f);
            Robot();
            var snap = a.TakeSnapshot();
            Robot(); Robot();
            snap.Pack();
            var ms = new MemoryStream(); snap.Write(new BinaryWriter(ms));
            Assert.AreEqual(ms.Length, snap.Length);
            b.ImportCut(ms.ToArray());
            float Cut(WoolField f) { f.Follow(new Vector3(Back.x, 0f, Back.y), immediate: true); return f.OriginalSurface(Back.x, Back.y) - f.SurfaceHeight(Back.x, Back.y); }
            Assert.AreEqual(0.15f, Cut(b), 0.01f, "one bite in the save");
            b.ImportCut(a.ExportCut());
            Assert.AreEqual(0.45f, Cut(b), 0.01f, "all three in the next one");
        }

        [Test]
        public void AFailedWriteKeepsTheOldSaveAndLosesNoCut()
        {
            using var a = new Rig(path);
            a.Field.Snip(Spot, 0.5f, 0.1f, 1);
            a.Save.Save();
            var before = File.ReadAllBytes(path);
            Directory.CreateDirectory(path + ".tmp"); // nothing can be written there now
            a.See(Leg); a.Field.Stripe(Leg - Vector2.right * 2f, Leg + Vector2.right * 2f, 0.6f, 0.4f);
            a.Save.Save();
            CollectionAssert.AreEqual(before, File.ReadAllBytes(path));
            Directory.Delete(path + ".tmp");
            File.WriteAllBytes(path + ".tmp", new byte[] { 1, 2, 3 }); // killed mid-write: half a temp file
            using (var b = new Rig(path)) Assert.Greater(b.Cut(Spot), 0.05f, "the old save loads");
            a.Save.Save();
            using var c = new Rig(path);
            AssertSameFleece(a, c, Spot, Leg);
        }

        [Test]
        public void ANewSheepIsSavedWoolly()
        {
            using var a = new Rig(path);
            a.Field.Snip(Spot, 0.5f, 0.1f, 1);
            a.Field.StripeAnywhere(Back - Vector2.right * 2f, Back + Vector2.right * 2f, 0.8f, 0.15f);
            a.Save.SaveInBackground();
            a.Field.Regrow(); // while that save may still be running
            a.Save.Save();
            using var b = new Rig(path);
            Assert.AreEqual(0f, b.Cut(Spot), 1e-5f); Assert.AreEqual(0f, b.Cut(Back), 1e-5f);
        }
    }
}

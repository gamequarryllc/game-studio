using System.IO;
using NUnit.Framework;
using ShearSize.Economy;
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
    }
}

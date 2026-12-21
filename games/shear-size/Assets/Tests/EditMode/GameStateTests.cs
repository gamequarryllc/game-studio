using NUnit.Framework;
using ShearSize.Economy;

namespace ShearSize.Tests
{
    public class GameStateTests
    {
        [Test]
        public void FirstGoalIsKitchenScissorsThenTheSack()
        {
            var s = new GameState();
            Assert.AreEqual("Kitchen scissors", s.MainGoal().name);
            s.Coins = 20;
            Assert.IsTrue(s.BuyMainGoal());
            Assert.AreEqual(1, s.Tool);
            Assert.AreEqual("Sack", s.MainGoal().name);
        }

        [Test]
        public void BasketPaysOneCoinPerWoolThenBalerDoublesThroughTheTruck()
        {
            var s = new GameState();
            for (int i = 0; i < 5; i++) s.DumpOne();
            Assert.AreEqual(5, s.Coins);
            s.Coins = 120;
            Assert.IsTrue(s.TryBuyBaler());
            for (int i = 0; i < 100; i++) s.DumpOne();
            Assert.AreEqual(0, s.Coins, "the baler pays when the truck comes");
            s.Pile = 0; s.Pressed = 200;
            for (int t = 0; t < 4; t++) s.Tick(1f);
            Assert.AreEqual(220, s.Coins, 1e-6, "first truck 4 s after the baler, 80 wool at 2.75 coins");
            Assert.IsTrue(s.Backlog, "wool left after the truck shows the press and truck upgrades");
        }

        [Test]
        public void UpgradeCostsGrow()
        {
            var s = new GameState { Coins = 5 };
            Assert.IsTrue(s.TryBuyUpgrade("whetstone"));
            Assert.AreEqual(10, s.NextCost(GameState.Upgrades[0])); // round(5 × 1.9)
            Assert.IsFalse(s.TryBuyUpgrade("lanolin"), "lanolin needs the baler");
        }

        [Test]
        public void FindsPayOnceWhenTheirWoolIsShorn()
        {
            var s = new GameState();
            string got = null;
            s.Found += (n, c) => got = n;
            s.Shorn = 109; s.CheckFinds();
            Assert.IsNull(got);
            s.Shorn = 110; s.CheckFinds();
            Assert.AreEqual("Golden tuft", got);
            Assert.AreEqual(40, s.Coins);
            s.CheckFinds();
            Assert.AreEqual(40, s.Coins, "paid once");
        }

        [Test]
        public void BootsWaitForHandShears()
        {
            var s = new GameState { Coins = 100 };
            Assert.IsFalse(s.TryBuyUpgrade("boots"));
            s.Tool = 2;
            Assert.IsTrue(s.TryBuyUpgrade("boots"));
        }

        [Test]
        public void DogsComeWithHandShearsAndSaddlebagsWithTheFirstDog()
        {
            var s = new GameState { Coins = 100_000 };
            Assert.IsFalse(s.TryBuyUpgrade("sheepdog"));
            s.Tool = 2;
            Assert.IsFalse(s.TryBuyUpgrade("saddlebags"), "no dog to carry them yet");
            Assert.IsTrue(s.TryBuyUpgrade("sheepdog"));
            Assert.AreEqual(1, s.Dogs);
            Assert.AreEqual(60f, s.DogLoad, 0.01f);
            Assert.IsTrue(s.TryBuyUpgrade("saddlebags"));
            Assert.AreEqual(84f, s.DogLoad, 0.01f);
        }

        [Test]
        public void FactoryBuildingsComeInOrderAndMultiplyValue()
        {
            var s = new GameState { Coins = 10_000_000, Baler = true, Tool = GameState.PrototypeTools - 1, Carry = 3 };
            double before = s.ValuePerWool;
            var g = s.MainGoal();
            Assert.AreEqual(GameState.GoalKind.Building, g.kind);
            Assert.AreEqual("Chute 1", g.name);
            Assert.IsFalse(s.TryBuild("spinning"), "the spinning mill needs the carding shed");
            Assert.IsTrue(s.TryBuild("carding"));
            Assert.AreEqual(before * 2, s.ValuePerWool, 1e-9);
            Assert.IsTrue(s.TryBuild("spinning"));
            Assert.AreEqual(before * 6, s.ValuePerWool, 1e-9);
            Assert.IsTrue(s.BuyMainGoal(), "chute 1 next");
            Assert.IsTrue(s.Owns("chute1"));
        }

        [Test]
        public void BuyerContractRaisesWoolValueByHalf()
        {
            var s = new GameState { Coins = 10_000, Baler = true };
            double before = s.ValuePerWool;
            Assert.IsTrue(s.TryBuyUpgrade("contract"));
            Assert.AreEqual(before * 1.5, s.ValuePerWool, 1e-9);
        }

        [Test]
        public void ItGrewBackKeepsTheBalerSackAndOneDogAndDoublesValue()
        {
            var s = new GameState { Coins = 10_000_000_000, Baler = true, Tool = 7, Carry = 3 };
            foreach (var b in GameState.Buildings) Assert.IsTrue(s.TryBuild(b.Id), b.Id);
            Assert.IsTrue(s.SweaterDone);
            s.MarkEnded(); s.AddPlayTime(9000);
            double before = new GameState { Baler = true }.ValuePerWool;
            s.NewGamePlus();
            Assert.AreEqual(1, s.Runs);
            Assert.IsFalse(s.EndingSeen);
            Assert.IsFalse(s.SweaterDone);
            Assert.AreEqual(0, s.Coins); Assert.AreEqual(0, s.Tool); Assert.AreEqual(1, s.Carry);
            Assert.IsTrue(s.Baler); Assert.AreEqual(1, s.Dogs);
            Assert.AreEqual(0, s.PlaySeconds);
            Assert.AreEqual(2 * before, s.ValuePerWool, 1e-9);
            Assert.AreEqual(2f, s.CutRateMultiplier, 1e-6f);
            s.NewGamePlus();
            Assert.AreEqual(2.5 * before, s.ValuePerWool, 1e-9);
        }

        [Test]
        public void AwayHaulIsFortyPercentOfTheBotsCappedBySilo()
        {
            var s = new GameState { Baler = true, Tool = 3 };
            Assert.AreEqual(0, s.AwayCoins(3600), "no robots, no haul");
            s.Levels["baabot"] = 2;
            Assert.AreEqual(5, s.SiloMinutes);
            // 2 bots x 5 wool/s x 40% = 4 wool/s, for at most 5 minutes at 2.75 coins a wool.
            Assert.AreEqual(4 * 120 * 2.75, s.AwayCoins(120), 1e-6);
            Assert.AreEqual(4 * 300 * 2.75, s.AwayCoins(36000), 1e-6);
            s.Levels["silo"] = 6;
            Assert.AreEqual(15, s.SiloMinutes);
            Assert.AreEqual(4 * 900 * 2.75, s.AwayCoins(36000), 1e-6, "a whole night pays 15 minutes, no more");
        }
    }
}

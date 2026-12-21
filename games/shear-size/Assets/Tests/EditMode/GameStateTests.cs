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
            Assert.AreEqual(160, s.Coins, 1e-6, "first truck 4 s after the baler, 80 wool at 2 coins");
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
    }
}

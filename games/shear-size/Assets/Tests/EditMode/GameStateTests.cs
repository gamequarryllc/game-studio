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
            for (int t = 0; t < 20; t++) s.Tick(1f);
            Assert.AreEqual(200, s.Coins, 1e-6);
        }

        [Test]
        public void UpgradeCostsGrow()
        {
            var s = new GameState { Coins = 5 };
            Assert.IsTrue(s.TryBuyUpgrade("whetstone"));
            Assert.AreEqual(10, s.NextCost(GameState.Upgrades[0])); // round(5 × 1.9)
            Assert.IsFalse(s.TryBuyUpgrade("lanolin"), "lanolin needs the baler");
        }
    }
}

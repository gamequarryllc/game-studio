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
            Assert.AreEqual(96f, s.DogLoad, 0.01f);
        }

        [Test]
        public void FactoryBuildingsComeInOrderAndMultiplyValue()
        {
            var s = new GameState { Coins = 20_000_000, Baler = true, Tool = GameState.PrototypeTools - 1, Carry = 3 };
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
        public void EveryNewToolAndEveryNewBagHoldsMore()
        {
            var s = new GameState();
            for (s.Tool = 0; s.Tool < ToolCatalog.All.Length; s.Tool++)
                for (s.Carry = 1; s.Carry < GameState.Carries.Length; s.Carry++)
                {
                    float now = s.CarryCapacity; s.Carry--; Assert.Greater(now, s.CarryCapacity, "bag " + s.Carry); s.Carry++;
                    if (s.Tool < 3) continue;
                    s.Tool--; Assert.Greater(now, s.CarryCapacity, "tool " + s.Tool); s.Tool++;
                }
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
        public void TheEndingWaitsForTheLastTuft()
        {
            // An older save: the sweater bought and the ending seen on a woolly sheep.
            var s = new GameState { Baler = true }; s.FinishSweater(); s.MarkEnded();
            s.ForgetEarlyEnding();
            Assert.IsTrue(s.SweaterDone); Assert.IsFalse(s.EndingSeen, "still to come");
            s.MarkAllShorn(); s.MarkEnded(); s.ForgetEarlyEnding();
            Assert.IsTrue(s.EndingSeen, "once she is bare it stays seen");
            var poor = new GameState { Baler = true }; poor.MarkAllShorn(); poor.FinishSweater();
            Assert.IsTrue(poor.SweaterDone, "no wool left to pay for it: it is knitted all the same");
        }

        [Test]
        public void ItGrewBackKeepsTheBalerSackAndOneDogAndDoublesValue()
        {
            var s = new GameState { Coins = 100_000_000_000, Baler = true, Tool = 7, Carry = 3 };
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

        /// <summary>Coins a second with plenty of wool waiting, over 50 trucks.</summary>
        static double Income(int press, int truck)
        {
            var s = new GameState { Baler = true, Pile = 1e12 };
            s.Levels["press"] = press; s.Levels["truck"] = truck;
            for (int i = 0; i < 80; i++) s.Tick(0.1f);   // the first truck fills the press's stock
            double before = s.Coins;
            for (int i = 0; i < 4000; i++) s.Tick(0.1f);
            return (s.Coins - before) / 400.0;
        }

        [Test]
        public void PressAndTruckEachRaiseIncomeFromEqualLevels()
        {
            var log = new System.Text.StringBuilder();
            for (int level = 0; level < 16; level++)
            {
                double both = Income(level, level), press = Income(level + 1, level), truck = Income(level, level + 1);
                log.AppendLine($"level {level}: {both:F1} coins/s, press +1 {press / both - 1:P1}, truck +1 {truck / both - 1:P1}");
                Assert.Greater(press, both * 1.1, $"press from level {level}");
                Assert.Greater(truck, both * 1.1, $"truck from level {level}");
                Assert.Greater(Income(level + 1, level + 1), System.Math.Max(press, truck) * 1.1, $"both from level {level}");
            }
            TestContext.WriteLine(log.ToString());
        }

        [Test]
        public void EveryWoolIsPaidOnceAtFullValue()
        {
            var s = new GameState { Baler = true };
            for (int i = 0; i < 300; i++) s.DumpOne();
            for (int i = 0; i < 1200; i++) s.Tick(0.1f);
            Assert.AreEqual(300 * s.ValuePerWool, s.Coins, 1e-6);
            Assert.AreEqual(0, s.Pile + s.Pressed, 1e-9);
        }

        [Test]
        public void ADogsLoadOnItsWayIsPaidInAfterALoad()
        {
            var s = new GameState { Baler = true, Pile = 10, InTransit = 60 };
            var ms = new System.IO.MemoryStream();
            s.Write(new System.IO.BinaryWriter(ms)); ms.Position = 0;
            var r = GameState.Read(new System.IO.BinaryReader(ms));
            r.LandInTransit(); r.LandInTransit();
            Assert.AreEqual(70, r.Pile, "once");
            Assert.AreEqual(0, r.InTransit);
        }

        [Test]
        public void TheEndingStaysUnansweredUntilThePlayerAnswers()
        {
            var s = new GameState();
            Assert.IsFalse(s.EndingSeen);
            s.MarkEndingShown();
            Assert.IsTrue(s.EndingSeen); Assert.IsTrue(s.EndingUnanswered);
            s.MarkEnded();
            Assert.IsTrue(s.EndingSeen); Assert.IsFalse(s.EndingUnanswered);
        }

        [Test]
        public void AwayHaulIsFortyPercentOfTheBotsCappedBySilo()
        {
            var s = new GameState { Baler = true, Tool = 3 };
            Assert.AreEqual(0, s.AwayCoins(3600), "no robots, no haul");
            s.Levels["baabot"] = 2;
            Assert.AreEqual(5, s.SiloMinutes);
            // 2 bots x 10 wool/s x 40% = 8 wool/s, for at most 5 minutes at 2.75 coins a wool.
            Assert.AreEqual(8 * 120 * 2.75, s.AwayCoins(120), 1e-6);
            s.BoostMultiplier = 4; // a Market day with the licence held: the first is not for time away, the second is for good
            Assert.AreEqual(2 * 8 * 120 * 2.75, s.AwayCoins(120, licence: true), 1e-6);
            s.BoostMultiplier = 1;
            Assert.AreEqual(8 * 300 * 2.75, s.AwayCoins(36000), 1e-6);
            s.Levels["silo"] = 6;
            Assert.AreEqual(15, s.SiloMinutes);
            Assert.AreEqual(8 * 900 * 2.75, s.AwayCoins(36000), 1e-6, "a whole night pays 15 minutes, no more");
        }
    }
}

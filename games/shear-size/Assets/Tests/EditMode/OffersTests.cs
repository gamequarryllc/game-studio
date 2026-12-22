using NUnit.Framework;
using ShearSize.Economy;

namespace ShearSize.Tests
{
    public class OffersTests
    {
        static void Play(Offers o, GameState s, float seconds) { for (float t = 0; t < seconds; t += 1f) o.Tick(1f, s, 1); }

        [Test]
        public void NothingIsOfferedInTheFirstThreeMinutes()
        {
            var o = new Offers(); var s = new GameState { Baler = true };
            Play(o, s, 170);
            Assert.AreEqual(Offers.Kind.None, o.Current(s));
            Play(o, s, 20);
            Assert.AreEqual(Offers.Kind.MarketDay, o.Current(s));
        }

        [Test]
        public void MarketDayDoublesWoolValueAndStacksToFifteenMinutes()
        {
            var o = new Offers(); var s = new GameState { Baler = true };
            Play(o, s, 200);
            double before = s.ValuePerWool;
            o.Grant(Offers.Kind.MarketDay, s);
            o.Tick(0.1f, s, 1);
            Assert.AreEqual(before * 2, s.ValuePerWool, 1e-9);
            o.Grant(Offers.Kind.MarketDay, s); o.Grant(Offers.Kind.MarketDay, s); o.Grant(Offers.Kind.MarketDay, s);
            Assert.LessOrEqual(o.Boost, Offers.MarketDayBankMax);
        }

        [Test]
        public void DeclinedOfferStaysAwayFiveMinutes()
        {
            var o = new Offers(); var s = new GameState { Baler = true };
            Play(o, s, 200);
            o.Decline(Offers.Kind.MarketDay);
            Play(o, s, 290);
            Assert.AreNotEqual(Offers.Kind.MarketDay, o.Current(s));
            Play(o, s, 20);
            Assert.AreEqual(Offers.Kind.MarketDay, o.Current(s));
        }

        [Test]
        public void GoldenFindCanBeDoubledOnce()
        {
            var o = new Offers(); var s = new GameState();
            Play(o, s, 200); // offers start after three minutes
            o.GoldenFind(40);
            Assert.AreEqual(Offers.Kind.DoubleFind, o.Current(s));
            Assert.AreEqual(40, o.Grant(Offers.Kind.DoubleFind, s));
            Assert.AreEqual(40, s.Coins);
            Assert.AreEqual(Offers.Kind.None, o.Current(s));
        }

        [Test]
        public void AFindInTheFirstThreeMinutesOffersNoAd()
        {
            var o = new Offers(); var s = new GameState { Baler = true };
            Play(o, s, 100);
            o.GoldenFind(40);
            for (int i = 0; i < 79; i++) { Assert.AreEqual(Offers.Kind.None, o.Current(s)); o.Tick(1f, s, 1); }
        }

        [Test]
        public void IncomeStandsStillWhileAMenuIsOpen()
        {
            var o = new Offers(); var s = new GameState { Baler = true };
            for (int i = 0; i < 120; i++) { o.Earned += 10; o.Tick(1f, s, 1); }
            Assert.AreEqual(10, o.IncomePerSecond, 1e-9);
            for (int i = 0; i < 300; i++) { o.Earned += 3; o.Tick(1f, s, 1, menuOpen: true); }
            Assert.AreEqual(10, o.IncomePerSecond, 1e-9);
            for (int i = 0; i < 60; i++) { o.Earned += 10; o.Tick(1f, s, 1); }
            Assert.AreEqual(10, o.IncomePerSecond, 1e-9, "pay that came in under the menu is no spike afterwards");
        }

        [Test]
        public void IncomeSurvivesARestart([Values(0.0, 0.4, 25.0, 3.2e7)] double income)
        {
            var o = new Offers(); var s = new GameState { Baler = true };
            for (int i = 0; i < 60; i++) { o.Earned += income; o.Tick(1f, s, 1); }
            var ms = new System.IO.MemoryStream(); var w = new System.IO.BinaryWriter(ms);
            s.Write(w); o.Write(w); ms.Position = 0;
            var rd = new System.IO.BinaryReader(ms);
            var s2 = GameState.Read(rd); var o2 = new Offers(); o2.Read(rd);
            o2.SeedIncome(s2.SavedIncome);
            Assert.AreEqual(income, o2.IncomePerSecond, income * 0.001 + 0.001);
        }

        [Test]
        public void LicenceDoublesWoolForGood()
        {
            var o = new Offers(); var s = new GameState();
            o.Purchased("licence", s);
            o.Tick(0.1f, s, 1);
            Assert.AreEqual(2.0, s.ValuePerWool, 1e-9);
        }
    }
}

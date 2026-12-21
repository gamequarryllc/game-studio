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
            o.GoldenFind(40);
            Assert.AreEqual(Offers.Kind.DoubleFind, o.Current(s));
            Assert.AreEqual(40, o.Grant(Offers.Kind.DoubleFind, s));
            Assert.AreEqual(40, s.Coins);
            Assert.AreEqual(Offers.Kind.None, o.Current(s));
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

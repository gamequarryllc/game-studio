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

        /// <summary>Plays on with a sale every 8 s, and says at which seconds the tag was up.</summary>
        static System.Collections.Generic.List<int> TagUp(Offers o, GameState s, int seconds, int saleEvery = 8)
        {
            var up = new System.Collections.Generic.List<int>();
            for (int t = 0; t < seconds; t++) { if (saleEvery > 0 && t % saleEvery == 0) o.Earned += 100; o.Tick(1f, s, 1); if (o.Tag(s) != Offers.Kind.None) up.Add(t); }
            return up;
        }

        // The owner's recording: "MARKET DAY 2X WOOL > WATCH" on the screen from the first second to the last.
        [Test]
        public void TheTagLooksInNowAndThenAndLeavesByItself([Values(8, 0)] int saleEvery)
        {
            var o = new Offers { Played = 1000 }; var s = new GameState { Baler = true };
            var up = TagUp(o, s, 3600, saleEvery);
            int shows = 0, run = 0;
            for (int i = 0; i < up.Count; i++) { bool next = i > 0 && up[i] == up[i - 1] + 1; if (!next) { shows++; run = 0; if (i > 0) Assert.Greater(up[i] - up[i - 1], 235, "a rest in between"); } Assert.LessOrEqual(++run, 21, "seconds up"); }
            Assert.That(shows, Is.InRange(11, 14), "times an hour");
            Assert.Greater(up[0], 50, "not the first thing after a launch");
            Assert.AreEqual(Offers.Kind.MarketDay, o.Current(s), "nothing about the offer itself has changed");
        }

        [Test]
        public void TheTagsClockStandsStillUnderAMenuAndAFindIsShownAtOnce()
        {
            var o = new Offers { Played = 1000 }; var s = new GameState { Baler = true };
            o.ShowTag();
            for (int i = 0; i < 100; i++) o.Tick(1f, s, 1, menuOpen: true);
            Assert.AreEqual(Offers.Kind.MarketDay, o.Tag(s));
            Play(o, s, 30); Assert.AreEqual(Offers.Kind.None, o.Tag(s));
            o.GoldenFind(40); Assert.AreEqual(Offers.Kind.DoubleFind, o.Tag(s));
            Play(o, s, 31); Assert.AreEqual(Offers.Kind.None, o.Tag(s));
        }

        [Test]
        public void MarketDayCanStillBeStackedAtOnce()
        {
            var o = new Offers { Played = 1000 }; var s = new GameState { Baler = true };
            o.ShowTag(); int taken = 0;
            while (o.Tag(s) == Offers.Kind.MarketDay && taken < 9) { o.Grant(Offers.Kind.MarketDay, s); taken++; Play(o, s, 5); }
            var free = new Offers { Played = 1000 }; int could = 0; // what the offer itself allows
            while (free.Current(s) == Offers.Kind.MarketDay && could < 9) { free.Grant(Offers.Kind.MarketDay, s); could++; Play(free, s, 5); }
            Assert.AreEqual(could, taken); Assert.Greater(taken, 1);
        }

        [Test]
        public void InTheShopMarketDayFollowsTheOffersOwnLimitsOnly()
        {
            var o = new Offers(); var s = new GameState();
            Play(o, s, 200); Assert.AreEqual(Offers.Shelf.Hidden, o.MarketDay(s), "no baler yet");
            s.Baler = true; Assert.AreEqual(Offers.Shelf.Ready, o.MarketDay(s));
            Assert.AreEqual(Offers.Shelf.Hidden, new Offers { Played = 100 }.MarketDay(s), "no offers at all in the first minutes");
            o.Decline(Offers.Kind.MarketDay);
            Assert.AreEqual(Offers.Kind.None, o.Current(s)); Assert.AreEqual(Offers.Shelf.Ready, o.MarketDay(s), "a no to the tag is not a no to the shop");
            o.Grant(Offers.Kind.MarketDay, s, tagAgain: false); Play(o, s, 1);
            Assert.AreEqual(Offers.Kind.None, o.Tag(s), "taken in the shop, no tag comes up for it");
            Assert.AreEqual(Offers.Shelf.Ready, o.MarketDay(s)); o.Grant(Offers.Kind.MarketDay, s, false); o.Grant(Offers.Kind.MarketDay, s, false);
            Assert.AreEqual(Offers.Shelf.Stacked, o.MarketDay(s)); int wait = (int)System.Math.Ceiling(o.MarketDayWait);
            Play(o, s, wait - 1); Assert.AreEqual(Offers.Shelf.Stacked, o.MarketDay(s)); Play(o, s, 2); Assert.AreEqual(Offers.Shelf.Ready, o.MarketDay(s), "when it said");
            o.Grant(Offers.Kind.MarketDay, s, false); Assert.AreEqual(Offers.Shelf.Tomorrow, o.MarketDay(s), "four a day");
            o.Tick(1f, s, 2); Assert.AreNotEqual(Offers.Shelf.Tomorrow, o.MarketDay(s), "a new day");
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

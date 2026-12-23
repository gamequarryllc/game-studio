using System;
using System.IO;

namespace ShearSize.Economy
{
    /// <summary>
    /// Opt-in rewarded offers and the purchases (economy spec 7, prototype subset).
    /// Pure logic: what is on offer now, what watching or buying grants, cooldowns and
    /// daily caps. Ads and the store themselves are behind IAds and IStore.
    /// </summary>
    public sealed class Offers
    {
        public enum Kind { None, DoubleFind, MarketDay, ExpressTruck }

        public const float NoOffersBefore = 180f;      // nothing in the first 3 minutes
        public const float MarketDaySeconds = 300f, MarketDayBankMax = 900f;
        public const float ExpressAfter = 600f, ExpressCooldown = 1200f;
        public const float DeclineSnooze = 300f;        // a declined offer stays away 5 minutes
        public const float TagSeconds = 20f;            // the tag on the HUD goes away by itself
        public const float TagRest = 240f, TagAnyway = 60f; // then the next sale 4 minutes on brings it back, or 5 minutes without one
        public const int MarketDayDailyCap = 4, ExpressDailyCap = 4;

        public float Played;                 // seconds of active play, all time
        public float Boost;                  // banked Market day seconds
        public float ExpressWait;            // cooldown left
        public int MarketDayToday, ExpressToday, Day;
        public bool Licence;                 // "Shepherd's licence": no ads, offers free, permanent 2x
        public double PendingFind;           // coins of a golden find that can be doubled
        public float PendingFindLeft;        // seconds the "Double it" tag stays up
        readonly float[] snooze = new float[4];
        float tagLeft, tagRest = 60f, tagAsk, sinceSale = 99f; // not saved: a launch starts with a quiet minute

        // Income: coins from wool over the last 60 s of play, sampled every 5 s. It stands still
        // while a menu is open, and is kept over a restart (GameState.SavedIncome).
        readonly double[] samples = new double[12];
        int sampleAt; float sampleTimer; double lastEarned, seenEarned;
        public double Earned;                // all coins paid in from wool, for the income estimate
        public double IncomePerSecond { get; private set; }

        /// <summary>Starts the income window full of a known rate (after a load; 0 for a new sheep).</summary>
        public void SeedIncome(double perSecond)
        {
            for (int i = 0; i < samples.Length; i++) samples[i] = perSecond * 5.0;
            sampleTimer = 0f; lastEarned = seenEarned = Earned;
            IncomePerSecond = perSecond;
        }

        public void Tick(float dt, GameState s, int today, bool menuOpen = false)
        {
            if (today != Day) { Day = today; MarketDayToday = 0; ExpressToday = 0; }
            Played += dt;
            Boost = Math.Max(0f, Boost - dt);
            ExpressWait = Math.Max(0f, ExpressWait - dt);
            PendingFindLeft = Math.Max(0f, PendingFindLeft - dt);
            if (PendingFindLeft <= 0f) PendingFind = 0;
            for (int i = 0; i < snooze.Length; i++) snooze[i] = Math.Max(0f, snooze[i] - dt);
            s.BoostMultiplier = (Boost > 0f ? 2.0 : 1.0) * (Licence ? 2.0 : 1.0);

            if (!menuOpen) TickTag(dt, s, Earned > seenEarned);
            if (menuOpen) lastEarned += Earned - seenEarned; // neither the time nor the pay counts
            else sampleTimer += dt;
            seenEarned = Earned;
            if (sampleTimer >= 5f)
            {
                sampleTimer -= 5f;
                samples[sampleAt] = Earned - lastEarned; lastEarned = Earned;
                sampleAt = (sampleAt + 1) % samples.Length;
                double sum = 0; foreach (var x in samples) sum += x;
                IncomePerSecond = sum / 60.0;
                s.SavedIncome = IncomePerSecond;
            }
        }

        /// <summary>
        /// The offer whose tag is on the HUD now. A golden find's stays for its own half minute; Market day and the
        /// Express truck, which are there to take most of the time, only look in after a sale now and then.
        /// </summary>
        public Kind Tag(GameState s)
        {
            var k = Current(s);
            return k == Kind.DoubleFind || tagLeft > 0f ? k : Kind.None;
        }

        /// <summary>Puts the tag up for its 20 seconds, if there is anything to offer.</summary>
        public void ShowTag() { tagLeft = TagSeconds; tagRest = TagRest; }

        void TickTag(float dt, GameState s, bool sale)
        {
            sinceSale = sale ? 0f : sinceSale + dt;
            if (tagLeft > 0f) { tagLeft -= dt; return; }
            tagRest -= dt; tagAsk -= dt;
            if (tagRest > 0f || tagAsk > 0f || (sinceSale > 1f && tagRest > -TagAnyway)) return;
            tagAsk = 0.5f; // what is on offer takes some working out
            var k = Current(s);
            if (k == Kind.MarketDay || k == Kind.ExpressTruck) ShowTag();
        }

        /// <summary>The one offer there is now, by the spec's priority; None if nothing.</summary>
        public Kind Current(GameState s)
        {
            if (Played < NoOffersBefore) return Kind.None; // first: no ad of any kind in the first minutes
            if (PendingFind > 0 && snooze[(int)Kind.DoubleFind] <= 0f) return Kind.DoubleFind;
            if (MarketDay(s) == Shelf.Ready && snooze[(int)Kind.MarketDay] <= 0f)
                return Kind.MarketDay;
            if (Played >= ExpressAfter && ExpressWait <= 0f && ExpressToday < ExpressDailyCap && snooze[(int)Kind.ExpressTruck] <= 0f && ExpressCoins(s) >= 10)
                return Kind.ExpressTruck;
            return Kind.None;
        }

        /// <summary>Market day in the shop, where it can be taken at any time: not there yet, to be had, or why not just now.</summary>
        public enum Shelf { Hidden, Ready, Stacked, Tomorrow }

        /// <summary>The offer's own limits. A "no thanks" on the HUD only keeps the tag away, not this.</summary>
        public Shelf MarketDay(GameState s) =>
            Played < NoOffersBefore || !s.Baler ? Shelf.Hidden : MarketDayToday >= MarketDayDailyCap ? Shelf.Tomorrow : Boost >= MarketDayRoom ? Shelf.Stacked : Shelf.Ready;

        /// <summary>Seconds until another Market day fits on top of what is banked.</summary>
        public float MarketDayWait => Math.Max(0f, Boost - MarketDayRoom);
        const float MarketDayRoom = MarketDayBankMax - MarketDaySeconds + 1f; // banked less than this, another one fits

        /// <summary>Express truck: 180 s of income, at most a quarter of the next goal.</summary>
        public double ExpressCoins(GameState s)
        {
            var g = s.MainGoal();
            double cap = g.kind == GameState.GoalKind.None ? double.MaxValue : 0.25 * g.cost;
            return Math.Floor(Math.Min(180.0 * IncomePerSecond, cap));
        }

        public string Describe(Kind k, GameState s)
        {
            switch (k)
            {
                case Kind.DoubleFind: return $"DOUBLE IT  +{PendingFind:N0}";
                case Kind.MarketDay: return "MARKET DAY  2X WOOL 5 MIN";
                case Kind.ExpressTruck: return $"EXPRESS TRUCK  +{ExpressCoins(s):N0}";
                default: return "";
            }
        }

        /// <summary>Gives the reward for a watched ad (or a free tap with the licence).</summary>
        /// <param name="tagAgain">Taken from the HUD: the tag stays for another, so that it can be stacked at once.</param>
        public double Grant(Kind k, GameState s, bool tagAgain = true)
        {
            double coins = 0;
            switch (k)
            {
                case Kind.DoubleFind: coins = PendingFind; PendingFind = 0; PendingFindLeft = 0; break;
                case Kind.MarketDay: Boost = Math.Min(MarketDayBankMax, Boost + MarketDaySeconds); MarketDayToday++; if (tagAgain) ShowTag(); break;
                case Kind.ExpressTruck: coins = ExpressCoins(s); ExpressWait = ExpressCooldown; ExpressToday++; break;
            }
            s.Coins += coins;
            return coins;
        }

        public void Decline(Kind k)
        {
            if (k == Kind.DoubleFind) { PendingFind = 0; PendingFindLeft = 0; return; }
            snooze[(int)k] = DeclineSnooze; tagLeft = 0f;
        }

        /// <summary>A golden find can be doubled for 30 s after it pops.</summary>
        public void GoldenFind(double coins) { PendingFind = coins; PendingFindLeft = 30f; }

        // --- the catalogue (mock purchases for now) ---------------------------------

        public sealed class Product
        {
            public string Id, Name, Price, Blurb; public bool Consumable; public double IncomeMinutes, MinCoins;
        }

        public static readonly Product[] Catalogue =
        {
            new Product { Id = "licence", Name = "Shepherd's licence", Price = "$4.99", Blurb = "No ads. Offers are free taps. Wool is worth double, for good." },
            new Product { Id = "lot_small", Name = "Small wool lot", Price = "$0.99", Consumable = true, IncomeMinutes = 15, MinCoins = 1_000, Blurb = "15 minutes of income." },
            new Product { Id = "lot_medium", Name = "Medium wool lot", Price = "$2.99", Consumable = true, IncomeMinutes = 60, MinCoins = 5_000, Blurb = "An hour of income." },
            new Product { Id = "lot_big", Name = "Big wool lot", Price = "$6.99", Consumable = true, IncomeMinutes = 180, MinCoins = 20_000, Blurb = "Three hours of income." },
        };

        public double LotCoins(Product p) => Math.Max(p.MinCoins, Math.Floor(p.IncomeMinutes * 60.0 * IncomePerSecond));

        /// <summary>Applies a completed purchase. Returns coins granted, if any.</summary>
        public double Purchased(string id, GameState s)
        {
            var p = Array.Find(Catalogue, x => x.Id == id);
            if (p == null) return 0;
            if (id == "licence") { Licence = true; return 0; }
            double c = LotCoins(p);
            s.Coins += c;
            return c;
        }

        // --- saving ---------------------------------------------------------------------

        public void Write(BinaryWriter w)
        {
            w.Write(Played); w.Write(Boost); w.Write(ExpressWait); w.Write(MarketDayToday); w.Write(ExpressToday); w.Write(Day);
            w.Write(Licence); w.Write(Earned);
        }

        public void CopyFrom(Offers o)
        {
            Played = o.Played; Boost = o.Boost; ExpressWait = o.ExpressWait; MarketDayToday = o.MarketDayToday;
            ExpressToday = o.ExpressToday; Day = o.Day; Licence = o.Licence; Earned = o.Earned; lastEarned = seenEarned = o.Earned;
        }

        public void Read(BinaryReader r)
        {
            Played = r.ReadSingle(); Boost = r.ReadSingle(); ExpressWait = r.ReadSingle();
            MarketDayToday = r.ReadInt32(); ExpressToday = r.ReadInt32(); Day = r.ReadInt32();
            Licence = r.ReadBoolean(); Earned = r.ReadDouble(); lastEarned = seenEarned = Earned;
        }
    }
}

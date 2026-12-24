using System;
using System.Collections.Generic;
using System.IO;

namespace ShearSize.Economy
{
    /// <summary>An upgrade line: the next level costs base × growth^level (economy spec 4).</summary>
    public sealed class UpgradeDef
    {
        public string Id, Name; public double Base, Growth; public int Max; public string Unlock;
        public UpgradeDef(string id, string name, double b, double g, int max, string unlock = null)
        { Id = id; Name = name; Base = b; Growth = g; Max = max; Unlock = unlock; }
        public double CostAt(int level) => Math.Round(Base * Math.Pow(Growth, level));
    }

    /// <summary>A one-off buy (economy spec 4): chutes, the factory ring, the sweater.</summary>
    public sealed class BuildingDef
    {
        public string Id, Name, Requires; public double Cost, ValueMultiplier;
        public BuildingDef(string id, string name, double cost, double mult = 1, string requires = null)
        { Id = id; Name = name; Cost = cost; ValueMultiplier = mult; Requires = requires; }
    }

    public sealed class CarryDef
    {
        public string Name; public double Cost; public float Capacity;
        public CarryDef(string n, double c, float cap) { Name = n; Cost = c; Capacity = cap; }
    }

    /// <summary>
    /// The whole economy as plain data, so it can be tested and simulated without
    /// a scene. Coins are the one currency; wool is what you carry.
    /// </summary>
    public sealed class GameState
    {
        public const double TotalWool = 5_464_500;
        public const double BalerCost = 120;

        public static readonly CarryDef[] Carries =
        {
            new CarryDef("Pockets", 0, 5), new CarryDef("Sack", 30, 25),
            new CarryDef("Backpack", 1_200, 120), new CarryDef("Wheelbarrow", 150_000, 2_000),
        };

        public static readonly UpgradeDef[] Upgrades =
        {
            new UpgradeDef("whetstone", "Whetstone", 5, 1.9, 25),
            new UpgradeDef("stitching", "Stitching", 6, 1.9, 15),
            new UpgradeDef("boots", "Boots", 20, 2.5, 10, "shears"),
            new UpgradeDef("lanolin", "Lanolin wash", 40, 1.45, 50, "baler"),
            new UpgradeDef("press", "Baler press", 150, 2.2, 16, "backlog"),
            new UpgradeDef("truck", "Bigger truck", 200, 2.2, 16, "backlog"),
            new UpgradeDef("contract", "Buyer contract", 3_000, 25, 4, "baler"),
            new UpgradeDef("sheepdog", "Sheepdog", 2_500, 4, 4, "shears"),
            new UpgradeDef("saddlebags", "Saddlebags", 2_000, 2.0, 10, "dog"),
            new UpgradeDef("baabot", "Baa-bot", 30_000, 3.0, 12, "clippers"),
            new UpgradeDef("botblades", "Baa-bot blades", 60_000, 3.0, 10, "bot"),
            new UpgradeDef("silo", "Silo", 25_000, 6, 6, "bot"),
        };

        public static readonly BuildingDef[] Buildings =
        {
            new BuildingDef("chute1", "Chute 1", 100_000),
            new BuildingDef("carding", "Carding shed", 300_000, 2),
            new BuildingDef("chute2", "Chute 2", 6_000_000, 1, "chute1"),
            new BuildingDef("spinning", "Spinning mill", 14_000_000, 3, "carding"),
            new BuildingDef("chute3", "Chute 3", 90_000_000, 1, "chute2"),
            new BuildingDef("loom", "Loom hall", 200_000_000, 3, "spinning"),
            new BuildingDef("knitting", "Knitting works", 900_000_000, 4, "loom"),
            new BuildingDef("sweater_back", "Sweater: back", 1_800_000_000, 1, "knitting"),
            new BuildingDef("chute4", "Chute 4", 2_400_000_000, 1, "chute3"),
            new BuildingDef("sweater_front", "Sweater: front", 2_600_000_000, 1, "sweater_back"),
            new BuildingDef("sweater_left", "Sweater: left sleeve", 3_400_000_000, 1, "sweater_front"),
            new BuildingDef("sweater_right", "Sweater: right sleeve", 4_200_000_000, 1, "sweater_left"),
            new BuildingDef("sweater_collar", "Sweater: collar and cuffs", 5_000_000_000, 1, "sweater_right"),
        };

        /// <summary>Buildings are kept as levels named "b:id", so saves need no new field.</summary>
        public bool Owns(string id) => Level("b:" + id) > 0;
        public bool CanBuild(BuildingDef b) => !Owns(b.Id) && (b.Requires == null || Owns(b.Requires)) && Baler;
        public bool SweaterDone => Owns("sweater_collar");
        /// <summary>She is bare: whatever is still missing of the sweater gets knitted from her own wool, so nobody is left without wool or an ending.</summary>
        public void FinishSweater() { foreach (var b in Buildings) if (b.Id.StartsWith("sweater_", StringComparison.Ordinal)) Levels["b:" + b.Id] = 1; }

        // --- the ending and New Game+ (economy spec 8) ------------------------------
        // Kept as levels too, so the save format does not change.
        public int Runs => Level("runs");                 // finished sheep
        // "ended": 0 not reached, 2 the card is up and unanswered, 1 answered with "keep looking".
        public bool EndingSeen => Level("ended") > 0;     // this run's ending has played
        public bool EndingUnanswered => Level("ended") == 2;
        public int PlaySeconds => Level("playtime");      // this run, active play
        /// <summary>Golden shears: wool is worth 2x after the first sheep, +25% for each further one.</summary>
        public double GoldenMultiplier => Runs == 0 ? 1.0 : 2.0 * (1.0 + 0.25 * (Runs - 1));
        public float GoldenCutMultiplier => Runs == 0 ? 1f : 2f;

        // --- away from the game (economy spec 4, helpers) ----------------------------
        // Kept small on purpose: the run is about 3 hours, so a night away must not play it for you.
        static readonly int[] SiloSteps = { 5, 6, 8, 10, 11, 13, 15 };
        /// <summary>Minutes of robot output the silo holds while you are away (none without a bot).</summary>
        public int SiloMinutes => Level("baabot") == 0 ? 0 : SiloSteps[Math.Min(Level("silo"), SiloSteps.Length - 1)];
        /// <summary>Each level of blades: +30%.</summary>
        public const double BladesStep = 1.3;
        /// <summary>Wool a second from one Baa-bot with its first blades.</summary>
        public const double BotWool = 10;
        public double BotWoolPerSecond => Level("baabot") * BotWool * Math.Pow(BladesStep, Level("botblades")) * GoldenCutMultiplier;
        /// <summary>Robots keep working at 40% while you are away, for up to the silo's minutes.</summary>
        public double AwayWool(double seconds) => BotWoolPerSecond * 0.4 * Math.Min(Math.Max(0, seconds), SiloMinutes * 60.0);
        /// <summary>Priced without a Market day, which is for the time it runs in; the licence's double is for good, so it counts here too.</summary>
        public double AwayCoins(double seconds, bool licence = false) => Math.Floor(AwayWool(seconds) * ValuePerWool / BoostMultiplier * (licence ? 2.0 : 1.0));
        /// <summary>When the run was last saved, in seconds since 2026 (UTC); kept as a level like the rest.</summary>
        public int SavedAt { get => Level("savedAt"); set => Levels["savedAt"] = value; }
        public static int Clock(DateTime utc) => (int)Math.Min(int.MaxValue, Math.Max(0, (utc - new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalSeconds));

        // --- body parts shorn (BodyParts): a bit each, kept as a level so older saves load ---
        public int PartsDone => Level("parts");
        public bool PartDone(int bit) => bit >= 0 && bit < 31 && (PartsDone & (1 << bit)) != 0;

        /// <summary>Marks a part done and pays its bonus once; returns the coins paid.</summary>
        public double CompletePart(int bit, double bonus)
        {
            if (bit < 0 || bit >= 31 || PartDone(bit)) return 0;
            Levels["parts"] = PartsDone | (1 << bit);
            if (bonus <= 0 || double.IsNaN(bonus)) return 0;
            Coins += bonus;
            return bonus;
        }

        // --- leftovers (Play/Leftovers): kept as levels too, so an older save simply has none cleared ---
        /// <summary>The last scraps of a finished part have dropped off, not only been counted as done.</summary>
        public bool PartCleared(int bit) => bit >= 0 && bit < 31 && (Level("cleared") & (1 << bit)) != 0;
        public void MarkCleared(int bit) => Levels["cleared"] = Level("cleared") | (1 << bit);
        /// <summary>The one tuft left on the whole sheep: the shorn map's cell under it, or -1; and the wool it held.</summary>
        public int LastTuft => Level("tuft") - 1;
        public int LastTuftWool => Level("tuftwool");
        public void LeaveTuft(int cell, double wool) { Levels["tuft"] = cell + 1; Levels["tuftwool"] = Math.Max(1, (int)Math.Round(wool * 100)); }
        /// <summary>The last tuft has been cut by hand: there is no wool left on her.</summary>
        public bool AllShorn => Level("allshorn") > 0;
        public void MarkAllShorn() { Levels["allshorn"] = 1; Levels.Remove("tuft"); Levels.Remove("tuftwool"); }

        public void MarkEndingShown() => Levels["ended"] = 2;
        public void MarkEnded() => Levels["ended"] = 1;
        /// <summary>A save from when buying the last sweater piece was the ending: on a woolly sheep the ending is still to come.</summary>
        public void ForgetEarlyEnding() { if (!AllShorn) Levels.Remove("ended"); }
        /// <summary>Time away whose haul has not been collected yet, in seconds; saved, so a card killed unread comes back.</summary>
        public int AwayPending { get => Level("away"); set { if (value > 0) Levels["away"] = value; else Levels.Remove("away"); } }

        /// <summary>
        /// The last income estimate, coins a second, so offers are priced sensibly right after a
        /// launch. Levels are whole numbers, so it is kept as a logarithm (to 0.05%).
        /// </summary>
        public double SavedIncome
        {
            get => Math.Exp(Level("income") / 1000.0) - 1.0;
            set => Levels["income"] = (int)Math.Round(1000.0 * Math.Log(1.0 + Math.Max(0.0, value)));
        }

        /// <summary>Wool the dogs are carrying now. Saved, so a load on its way is not lost with the app.</summary>
        public int InTransit { get => Level("dogload"); set { if (value > 0) Levels["dogload"] = value; else Levels.Remove("dogload"); } }

        /// <summary>After a load: whatever the dogs were carrying has arrived.</summary>
        public void LandInTransit()
        {
            int wool = InTransit;
            InTransit = 0;
            if (wool > 0) Dump(wool);
        }
        public void AddPlayTime(int seconds) => Levels["playtime"] = PlaySeconds + seconds;

        /// <summary>
        /// "It grew back": the sheep is woolly again. Coins, tools, upgrades and the factory
        /// reset; the finds board, one sheepdog, the Sack and the baler carry over.
        /// </summary>
        public void NewGamePlus()
        {
            int runs = Runs + 1;
            Coins = 0; Shorn = 0; Tool = 0; Carry = Math.Max(1, Math.Min(Carry, 1));
            Baler = true; Pile = 0; Pressed = 0; TruckTimer = 0; Backlog = false;
            Levels.Clear();
            Levels["runs"] = runs;
            Levels["sheepdog"] = 1;
        }
        public double FactoryMultiplier
        {
            get { double m = 1; foreach (var b in Buildings) if (Owns(b.Id)) m *= b.ValueMultiplier; return m; }
        }

        public bool TryBuild(string id)
        {
            var b = Array.Find(Buildings, x => x.Id == id);
            if (b == null || !CanBuild(b) || Coins < b.Cost) return false;
            Coins -= b.Cost;
            Levels["b:" + id] = 1;
            return true;
        }

        public double Coins;
        public double Shorn;          // wool cut so far, all time
        public int Tool;              // highest tool owned (tools are bought in order)
        public int Carry;             // carry tier
        public bool Baler;
        public double Pile, Pressed;  // baler: wool waiting, wool pressed into bales
        public float TruckTimer;
        public bool Backlog;          // wool was left waiting after a truck: shows press and truck upgrades
        public int FindsMask;         // which fixed finds have been paid

        /// <summary>
        /// Fixed windfalls on the way (balance pass v1: a minimal version of the spec's finds).
        /// Paid once each when that much wool has been shorn in total.
        /// </summary>
        public static readonly (string name, double atShorn, double coins)[] Finds =
        {
            ("Golden tuft", 110, 40), ("Lost bell", 550, 150),
        };

        public event Action<string, double> Found;

        /// <summary>Pays any find whose threshold has been passed. Call after shearing.</summary>
        public void CheckFinds()
        {
            for (int i = 0; i < Finds.Length; i++)
            {
                if ((FindsMask & (1 << i)) != 0 || Shorn < Finds[i].atShorn) continue;
                FindsMask |= 1 << i;
                Coins += Finds[i].coins;
                Found?.Invoke(Finds[i].name, Finds[i].coins);
            }
        }
        public readonly Dictionary<string, int> Levels = new Dictionary<string, int>();

        public event Action<double> Paid; // coins paid in
        /// <summary>A lorry has left: wool pressed in bales, loose wool on top, coins for both.</summary>
        public event Action<double, double, double> Sent;

        public int Level(string id) => Levels.TryGetValue(id, out var l) ? l : 0;

        public float CutRateMultiplier => (1f + 0.10f * Level("whetstone")) * GoldenCutMultiplier;
        // Clippers and up have a hopper of their own, on top of the bag: a new bag and a new tool both always hold more.
        public float CarryCapacity => (Carries[Carry].Capacity + ToolCatalog.All[Tool].Hopper) * (1f + 0.20f * Level("stitching"));
        public float WalkMultiplier => 1f + 0.06f * Level("boots");
        public double BoostMultiplier = 1.0; // Market day and the licence (Offers)
        public double ValuePerWool => (Baler ? 2.75 : 1.0) * (1.0 + 0.10 * Level("lanolin")) * Math.Pow(1.5, Level("contract")) * FactoryMultiplier * GoldenMultiplier * BoostMultiplier;
        /// <summary>Sheepdogs (economy spec 4, helpers) and what each carries.</summary>
        public int Dogs => Level("sheepdog");
        public float DogLoad => 60f * (float)Math.Pow(1.6, Level("saddlebags"));
        public static readonly string[] ContractNames = { "Market stall", "Wool shop", "Department store", "Fashion house" };
        public double PressRate => 8.0 * Math.Pow(1.6, Level("press"));
        public double TruckLoad => 80.0 * Math.Pow(1.6, Level("truck"));
        public const float TruckEvery = 8f; // seconds
        /// <summary>
        /// Room the press leaves in the truck is topped up with loose wool from the pile, which takes
        /// four times the space of a bale. So a bigger truck pays even when the press is the bottleneck:
        /// with wool waiting and equal levels, one more level of either raises income by 18%.
        /// </summary>
        public const double LooseShare = 0.25;
        public double WoollyPercent => AllShorn ? 0 : Math.Max(LastTuft >= 0 ? 0.1 : 0, 100.0 * (TotalWool - Shorn) / TotalWool);

        // Boots once walks get long (hand shears); press and truck only once wool waits for the truck.
        public bool Unlocked(UpgradeDef u) =>
            u.Unlock == null || (u.Unlock == "baler" && Baler) || (u.Unlock == "shears" && Tool >= 2) || (u.Unlock == "backlog" && Backlog) || (u.Unlock == "dog" && Dogs >= 1)
            || (u.Unlock == "clippers" && Tool >= 3) || (u.Unlock == "bot" && Level("baabot") >= 1);
        public bool Maxed(UpgradeDef u) => Level(u.Id) >= u.Max;
        public double NextCost(UpgradeDef u) => u.CostAt(Level(u.Id));

        public bool TryBuyUpgrade(string id)
        {
            var u = Array.Find(Upgrades, x => x.Id == id);
            if (u == null || !Unlocked(u) || Maxed(u)) return false;
            double c = NextCost(u);
            if (Coins < c) return false;
            Coins -= c;
            Levels[id] = Level(id) + 1;
            return true;
        }

        /// <summary>The prototype's tools: nail scissors, kitchen scissors, hand shears (clippers later).</summary>
        public const int PrototypeTools = 8;

        /// <summary>The tool after the one in hand, or null with the last one: always shown on the HUD's NEXT card.</summary>
        public ToolDef? NextTool => Tool + 1 < PrototypeTools ? ToolCatalog.All[Tool + 1] : (ToolDef?)null;

        public bool TryBuyNextTool()
        {
            if (Tool + 1 >= PrototypeTools) return false;
            double c = ToolCatalog.All[Tool + 1].Cost;
            if (Coins < c) return false;
            Coins -= c; Tool++;
            return true;
        }

        public bool TryBuyNextCarry()
        {
            if (Carry + 1 >= Carries.Length) return false;
            double c = Carries[Carry + 1].Cost;
            if (Coins < c) return false;
            Coins -= c; Carry++;
            return true;
        }

        public bool TryBuyBaler()
        {
            if (Baler || Coins < BalerCost) return false;
            Coins -= BalerCost; Baler = true; TruckTimer = TruckEvery - 4f; // first truck 4 s after building
            return true;
        }

        /// <summary>One wool lands in the basket (or on the baler's pile).</summary>
        public double DumpOne() => Dump(1);

        /// <summary>Wool lands in the basket (or on the baler's pile). Returns the coins paid now.</summary>
        public double Dump(double wool)
        {
            if (Baler) { Pile += wool; return 0; }
            double v = wool * ValuePerWool;
            Coins += v;
            Paid?.Invoke(v);
            return v;
        }

        /// <summary>Baler and truck: the pile is pressed at the press rate; a truck every 8 s pays for up to its load of
        /// bales, and fills a quarter of any room left with loose wool.</summary>
        public double Tick(float dt)
        {
            if (!Baler) return 0;
            double press = Math.Min(Pile, PressRate * dt);
            Pile -= press; Pressed += press;
            TruckTimer += dt;
            if (TruckTimer < TruckEvery) return 0;
            TruckTimer -= TruckEvery;
            double load = Math.Min(Pressed, TruckLoad);
            Pressed -= load;
            if (Pressed > 0.5 || Pile > TruckLoad) Backlog = true;
            double loose = Math.Min(Pile, (TruckLoad - load) * LooseShare);
            Pile -= loose;
            double pay = (load + loose) * ValuePerWool;
            Coins += pay;
            if (pay > 0) { Paid?.Invoke(pay); Sent?.Invoke(load, loose, pay); }
            return pay;
        }

        // --- saving ---------------------------------------------------------------

        public void Write(BinaryWriter w)
        {
            w.Write(Coins); w.Write(Shorn); w.Write(Tool); w.Write(Carry); w.Write(Baler);
            w.Write(Pile); w.Write(Pressed); w.Write(TruckTimer);
            w.Write(Backlog); w.Write(FindsMask);
            w.Write(Levels.Count);
            foreach (var kv in Levels) { w.Write(kv.Key); w.Write(kv.Value); }
        }

        /// <summary>Takes over a loaded state in place, so everything holding this one stays wired.</summary>
        public void CopyFrom(GameState o)
        {
            Coins = o.Coins; Shorn = o.Shorn; Tool = o.Tool; Carry = o.Carry; Baler = o.Baler;
            Pile = o.Pile; Pressed = o.Pressed; TruckTimer = o.TruckTimer;
            Backlog = o.Backlog; FindsMask = o.FindsMask;
            Levels.Clear();
            foreach (var kv in o.Levels) Levels[kv.Key] = kv.Value;
        }

        public static GameState Read(BinaryReader r, int version = 2)
        {
            var s = new GameState
            {
                Coins = r.ReadDouble(), Shorn = r.ReadDouble(), Tool = r.ReadInt32(), Carry = r.ReadInt32(),
                Baler = r.ReadBoolean(), Pile = r.ReadDouble(), Pressed = r.ReadDouble(), TruckTimer = r.ReadSingle(),
            };
            if (version >= 2) { s.Backlog = r.ReadBoolean(); s.FindsMask = r.ReadInt32(); }
            int n = r.ReadInt32();
            for (int i = 0; i < n; i++) { var k = r.ReadString(); s.Levels[k] = r.ReadInt32(); }
            // Clamp anything a newer or damaged save could carry past this build's content.
            s.Tool = Math.Max(0, Math.Min(s.Tool, PrototypeTools - 1));
            s.Carry = Math.Max(0, Math.Min(s.Carry, Carries.Length - 1));
            foreach (var u in Upgrades) if (s.Level(u.Id) > u.Max) s.Levels[u.Id] = u.Max;
            if (double.IsNaN(s.Coins) || s.Coins < 0) s.Coins = 0;
            return s;
        }

        // --- the goal chip -------------------------------------------------------

        public enum GoalKind { Tool, Carry, Baler, Building, None }

        /// <summary>The cheapest unowned tool, carry tier or baler (feel spec 6).</summary>
        public (GoalKind kind, string name, double cost) MainGoal()
        {
            var best = (GoalKind.None, "", double.MaxValue);
            if (Tool + 1 < PrototypeTools) Consider(ref best, GoalKind.Tool, ToolCatalog.All[Tool + 1].Name, ToolCatalog.All[Tool + 1].Cost);
            if (Carry + 1 < Carries.Length) Consider(ref best, GoalKind.Carry, Carries[Carry + 1].Name, Carries[Carry + 1].Cost);
            if (!Baler) Consider(ref best, GoalKind.Baler, "Baler", BalerCost);
            foreach (var b in Buildings) if (CanBuild(b)) Consider(ref best, GoalKind.Building, b.Name, b.Cost);
            return best;
        }

        static void Consider(ref (GoalKind, string, double) best, GoalKind k, string n, double c)
        {
            if (c < best.Item3) best = (k, n, c);
        }

        /// <summary>The cheapest upgrade you can afford right now, if any (the chip's second line).</summary>
        public UpgradeDef AffordableUpgrade()
        {
            UpgradeDef best = null;
            foreach (var u in Upgrades)
                if (Unlocked(u) && !Maxed(u) && NextCost(u) <= Coins && (best == null || NextCost(u) < NextCost(best)))
                    best = u;
            return best;
        }

        public bool BuyMainGoal()
        {
            var g = MainGoal();
            switch (g.kind)
            {
                case GoalKind.Tool: return TryBuyNextTool();
                case GoalKind.Carry: return TryBuyNextCarry();
                case GoalKind.Baler: return TryBuyBaler();
                case GoalKind.Building:
                {
                    var b = Array.Find(Buildings, x => x.Name == g.name);
                    return b != null && TryBuild(b.Id);
                }
                default: return false;
            }
        }
    }
}

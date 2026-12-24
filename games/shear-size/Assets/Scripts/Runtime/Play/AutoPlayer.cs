using System.Collections.Generic;
using System.Text;
using ShearSize.Economy;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// A keen-player bot for pacing checks (economy spec 10): finds the nearest wool,
    /// walks over, aims, lets the tool cut until the bag is full, walks to the basket,
    /// dumps, and buys the goal (or a cheap upgrade) as soon as it can. Logs when each
    /// milestone happens so the timeline can be compared with the spec's sim.
    /// </summary>
    public sealed class AutoPlayer : MonoBehaviour
    {
        public Game Game;
        public float Clock;
        public readonly List<(string what, float at)> Milestones = new List<(string, float)>();
        public float LongestWaitToBuy;

        /// <summary>Plays on past the first minutes: walks to wool anywhere on the sheep once there is none close by.</summary>
        public bool WholeSheep;

        /// <summary>
        /// Plays like a person and not like a machine: stops to look about, wanders off, is slow to notice
        /// what it can buy and stands in the shop while it does, and steers and aims loosely.
        /// </summary>
        public bool Human;
        readonly System.Random dice = new System.Random(11);
        float idleFor, untilIdle = 40f, untilShop = 12f, untilWander = 150f, wanderFor, wanderYaw, idledFor;
        float Dice(float a, float b) => a + (b - a) * (float)dice.NextDouble();

        /// <summary>True while the person is not shearing: in the shop, looking about or wandering.</summary>
        bool Dawdle(GameState s, PlayerController p, float dt)
        {
            untilIdle -= dt; untilShop -= dt; untilWander -= dt;
            if (untilShop <= 0f)
            {
                // A look in the shop: everything it wants and can pay for goes at once.
                untilShop = Clock < 600f ? Dice(8f, 18f) : Dice(35f, 75f);
                int had = Milestones.Count;
                for (int i = 0; i < 12; i++) { int n = Milestones.Count; BuyWhatYouCan(s); if (Milestones.Count == n) break; }
                if (Milestones.Count > had) idleFor = Mathf.Max(idleFor, 3f + 1.2f * (Milestones.Count - had));
            }
            if (untilIdle <= 0f) { untilIdle = Dice(25f, 65f); idleFor = Mathf.Max(idleFor, Dice(2f, 7f)); }
            if (untilWander <= 0f && Clock > 300f) { untilWander = Dice(120f, 300f); wanderFor = Dice(5f, 15f); wanderYaw = Dice(0f, 360f); }
            if (idleFor > 0f) { idleFor -= dt; idledFor += dt; Game.Input.Move = Vector2.zero; return true; }
            if (wanderFor > 0f) { wanderFor -= dt; idledFor += dt; p.Yaw = Mathf.MoveTowardsAngle(p.Yaw, wanderYaw, 120f * dt); Game.Input.Move = new Vector2(0f, 1f); if (wanderFor <= 0f) mode = Mode.Seek; return true; }
            return false;
        }

        /// <summary>A thumb is not a ruler: off by up to a dozen degrees, slowly to and fro.</summary>
        float Sway => Human ? 8f * Mathf.Sin(Clock * 0.9f) + 5f * Mathf.Sin(Clock * 2.3f) : 0f;

        enum Mode { Seek, Walk, Cut, Return, Dump }
        Mode mode;
        Vector3 target;
        float sinceProgress, lastCarry, sinceBuy;
        int lastTool, lastCarryTier;
        bool lastBaler;

        static string Stamp(float t)
        {
            int tenths = Mathf.FloorToInt(t * 10f);
            return $"{tenths / 600:00}:{tenths % 600 / 10:00}.{tenths % 10}";
        }

        // Cutting efficiency: how much each snip really yields against the tool's nominal bite.
        int snips; double snipWool, snipNominal, stripeWool; float aimedTime, stripeTime;
        double earned, earnedSinceGoal, spentSinceGoal;

        void Start()
        {
            Game.State.Found += (name, coins) => Mark($"{name} (+{coins:F0})");
            Game.State.Paid += v => { earned += v; earnedSinceGoal += v; };
            Game.Cutter.Snipped += (p, wool, layer) =>
            {
                var t = Game.Cutter.Tool;
                if (t.Kind != CutKind.Snip) { stripeWool += wool; return; }
                snips++; snipWool += wool;
                snipNominal += Mathf.PI * (t.WidthMeters * 0.5f) * (t.WidthMeters * 0.5f) * t.BiteMeters / Wool.WoolField.WoolUnitM3 * 0.9f;
            };
            Game.Input.Scripted = true;
            Mark("start");
        }

        void Mark(string what)
        {
            Milestones.Add((what, Clock));
            Debug.Log($"[bot] {Stamp(Clock)} {what}");
        }

        void Update()
        {
            float dt = Time.deltaTime;
            Clock += dt;
            var s = Game.State;
            var p = Game.Player;
            var c = Game.Cutter;

            sinceBuy += dt;
            if (!Human) BuyWhatYouCan(s);
            else if (Dawdle(s, p, dt)) return;
            traceTimer += dt;
            if (traceTimer >= 30f)
            {
                traceTimer = 0f;
                var f = Game.World.Field;
                Debug.Log($"[bot] t={Clock:F0} mode={mode} feet=({p.Feet.x:F2},{p.Feet.y:F2},{p.Feet.z:F2}) yaw={p.Yaw:F0} pitch={p.Pitch:F1} " +
                          $"assist={c.AssistTargetPitch:F1} hasTarget={c.HasTarget} hit=({c.Target.x:F2},{c.Target.y:F2},{c.Target.z:F2}) " +
                          $"target=({target.x:F2},{target.z:F2}) woolAtTarget={f.WoolDepth(target.x, target.z):F3} carry={c.Carry:F2}/{c.CarryCap:F0} shorn={s.Shorn:F0} coins={s.Coins:F0} " +
                          $"eye={Game.World.Camera.transform.position.y:F2} moveY={Game.Input.Move.y:F2} sinceLook={Game.Input.SinceLookTouch:F1}");
            }

            switch (mode)
            {
                case Mode.Seek:
                    if (c.Full) { mode = Mode.Return; break; }
                    target = FindWool(p.Feet);
                    if (WholeSheep && Game.State.LastTuft >= 0)
                    {
                        // It glows, and it is all there is left: straight to it.
                        int k = Game.State.LastTuft;
                        target = new Vector3(Wool.WoolField.MapMin.x + (k % Wool.WoolField.MapW + 0.5f) * Wool.WoolField.MapCell, 0f, Wool.WoolField.MapMin.y + (k / Wool.WoolField.MapW + 0.5f) * Wool.WoolField.MapCell);
                        if ((target - new Vector3(p.Feet.x, 0f, p.Feet.z)).magnitude > 3f) { mode = Mode.Walk; walking = 0f; nearest = float.MaxValue; break; }
                    }
                    if (WholeSheep && target == p.Feet && FindFarWool(p.Feet, out target)) { mode = Mode.Walk; walking = 0f; nearest = float.MaxValue; break; }
                    mode = Mode.Cut; sinceProgress = 0f; lastCarry = c.Carry;
                    break;

                case Mode.Walk:
                {
                    var to = new Vector2(target.x - p.Feet.x, target.z - p.Feet.z);
                    p.Yaw = Mathf.MoveTowardsAngle(p.Yaw, Mathf.Atan2(to.x, to.y) * Mathf.Rad2Deg, 180f * dt);
                    Game.Input.Move = new Vector2(0f, 1f);
                    // In a nook between rocks: turn round and walk out of it before trying again.
                    if (backOff > 0f) { backOff -= dt; p.Yaw = backYaw; walking = 0f; break; }
                    walkTime += dt; walking += dt;
                    if (c.Full) { mode = Mode.Return; break; }
                    if (to.magnitude < nearest - 0.3f) { nearest = to.magnitude; walking = 0f; }
                    if (walking > 6f) { given.Add(target); mode = Mode.Seek; backOff = 3f; backYaw = p.Yaw + 180f + Dice(-70f, 70f); } // no way through: try elsewhere, as anyone would
                    else if (to.magnitude < 2f) { mode = Mode.Cut; sinceProgress = 0f; idle = 0f; lastCarry = c.Carry; }
                    break;
                }

                case Mode.Cut:
                {
                    if (c.Full) { mode = Mode.Return; break; }
                    if (Game.World.Field.WoolDepth(target.x, target.z) < 0.01f) { mode = Mode.Seek; break; }
                    // Play like a person with one thumb: face the wool, walk at it, and let
                    // aim assist put the reticle on the nearest wool ahead; stop while cutting.
                    var flat = new Vector3(target.x - p.Feet.x, 0, target.z - p.Feet.z);
                    float dist = flat.magnitude;
                    p.Yaw = Mathf.MoveTowardsAngle(p.Yaw, Mathf.Atan2(flat.x, flat.z) * Mathf.Rad2Deg + Sway, (Human ? 110f : 180f) * dt);
                    // Stand off about 1.3 m so the wool is in front, not underfoot.
                    // Back off if the wool is underfoot.
                    if (c.Tool.Kind == CutKind.Stripe)
                    {
                        // Clippers cut as you walk: keep walking through the wool to the target.
                        Game.Input.Move = new Vector2(0f, 1f);
                        if (dist < 0.6f) { mode = Mode.Seek; break; }
                        if (c.Cutting) stripeTime += dt;
                    }
                    else
                        Game.Input.Move = new Vector2(0f, c.HasTarget ? 0f : dist > 1.3f ? 1f : dist < 0.9f ? -0.6f : 0f);
                    idle = c.HasTarget ? 0f : idle + dt;
                    if (idle > 0.8f) { idle = 0f; Avoid(target); mode = Mode.Seek; break; }
                    if (c.Carry > lastCarry + 0.01f) { lastCarry = c.Carry; sinceProgress = 0f; }
                    sinceProgress += dt;
                    if (sinceProgress > 4f) { Avoid(target); mode = Mode.Seek; Nudge(); }
                    cutTime += dt;
                    if (c.HasTarget) aimedTime += dt;
                    break;
                }

                case Mode.Return:
                {
                    walkTime += dt;
                    // The nearest dump point: the basket or a chute top.
                    var dump = Basket.Position; float best = float.MaxValue;
                    foreach (var d in Game.Chutes.DumpPoints())
                    {
                        float dd = (new Vector2(d.x - p.Feet.x, d.z - p.Feet.z)).sqrMagnitude;
                        if (dd < best) { best = dd; dump = d; }
                    }
                    var flat = new Vector3(dump.x - p.Feet.x, 0, dump.z - p.Feet.z);
                    p.Yaw = Mathf.MoveTowardsAngle(p.Yaw, Mathf.Atan2(flat.x, flat.z) * Mathf.Rad2Deg, 360f * dt);
                    p.Pitch = Mathf.MoveTowards(p.Pitch, 0f, 90f * dt);
                    Game.Input.Move = new Vector2(0f, flat.magnitude > 0.8f ? 1f : 0f);
                    if (Game.Basket.PlayerInRing || flat.magnitude < 1.2f) mode = Mode.Dump;
                    break;
                }

                case Mode.Dump:
                    Game.Input.Move = Vector2.zero;
                    if (c.Carry < 1f) { if (!firstDump) { firstDump = true; Mark("first dump"); } mode = Mode.Seek; }
                    // Slid out of the ring with wool still in the bag: step back in.
                    else if (!InARing(p)) mode = Mode.Return;
                    break;
            }
            GoRound(p, dt);
        }

        bool InARing(PlayerController p)
        {
            if (Game.Basket.PlayerInRing) return true;
            foreach (var d in Game.Chutes.DumpPoints())
                if (d != Basket.Position && Vector2.Distance(new Vector2(d.x, d.z), new Vector2(p.Feet.x, p.Feet.z)) < Chutes.Ring) return true;
            return false;
        }

        Vector3 lastFeet;
        float held, detour, backOff, backYaw; int side = 1, tries;

        /// <summary>Walking into something and getting nowhere: step round it, further each time and to either side.</summary>
        void GoRound(PlayerController p, float dt)
        {
            float moved = new Vector2(p.Feet.x - lastFeet.x, p.Feet.z - lastFeet.z).magnitude;
            lastFeet = p.Feet;
            if (detour > 0f) { detour -= dt; Game.Input.Move = new Vector2(side, 0.15f); return; }
            bool wants = Game.Input.Move.y > 0.5f, slow = moved < 1f * dt && !Game.Cutter.Cutting;
            held = wants && slow ? held + dt : Mathf.Max(0f, held - dt * 0.5f);
            if (moved > 3f * dt) tries = 0;
            if (held < 0.4f) return;
            held = 0f; side = -side; tries++; detour = Mathf.Min(0.5f * tries, 4f);
        }

        /// <summary>The upgrade that brings in the most for its price (a rough guess, as a player makes); null until it can be paid.</summary>
        static UpgradeDef BestUpgrade(GameState s)
        {
            double hand = ToolCatalog.All[s.Tool].RatePerSecond * s.CutRateMultiplier * 0.5, bots = s.BotWoolPerSecond, all = hand + bots;
            UpgradeDef best = null; double top = 0;
            foreach (var u in GameState.Upgrades)
            {
                if (!s.Unlocked(u) || s.Maxed(u)) continue;
                int l = s.Level(u.Id); double gain;
                switch (u.Id)
                {
                    case "whetstone": gain = 0.1 / (1 + 0.1 * l) * hand / all; break;
                    case "lanolin": gain = 0.1 / (1 + 0.1 * l); break;
                    case "contract": gain = 0.5; break;
                    case "press": case "truck": gain = s.Pile > s.TruckLoad ? 0.18 : 0.002; break;
                    case "baabot": gain = GameState.BotWool * System.Math.Pow(GameState.BladesStep, s.Level("botblades")) / all; break;
                    case "botblades": gain = (GameState.BladesStep - 1) * bots / all; break;
                    case "silo": gain = 0.001; break;
                    default: gain = 0.04 * hand / all; break; // walking and carrying
                }
                if (gain / s.NextCost(u) > top) { top = gain / s.NextCost(u); best = u; }
            }
            return best != null && s.NextCost(best) <= s.Coins ? best : null;
        }

        bool firstDump;
        float cutTime, walkTime, traceTimer, idle, walking, nearest;
        readonly List<Vector3> avoid = new List<Vector3>();

        void Nudge() => Game.Player.Yaw += 40f;

        void BuyWhatYouCan(GameState s)
        {
            var g = s.MainGoal();
            bool bought = false;
            if (g.kind != GameState.GoalKind.None && s.Coins >= g.cost)
            {
                bought = s.BuyMainGoal();
                if (bought) { earnedSinceGoal = 0; spentSinceGoal = 0; if (g.kind == GameState.GoalKind.Building) Mark(g.name); }
            }
            else
            {
                var u = WholeSheep ? BestUpgrade(s) : s.AffordableUpgrade();
                // The first Baa-bot is a goal of its own for a person (a robot!), not a cheap upgrade.
                var bot = System.Array.Find(GameState.Upgrades, x => x.Id == "baabot");
                if (s.Level("baabot") == 0 && s.Unlocked(bot) && s.Coins >= s.NextCost(bot) && s.TryBuyUpgrade("baabot"))
                {
                    earnedSinceGoal = 0; spentSinceGoal = 0;
                    Mark("Baa-bot 1"); LongestWaitToBuy = Mathf.Max(LongestWaitToBuy, sinceBuy); sinceBuy = 0f;
                    return;
                }
                // A keen player takes cheap upgrades on the way to the goal, but keeps
                // saving: no more than a third of what came in since the last big buy.
                if (u != null && (g.kind == GameState.GoalKind.None ||
                    (s.NextCost(u) <= 0.35 * g.cost && spentSinceGoal + s.NextCost(u) <= 0.34 * earnedSinceGoal + 25)))
                {
                    double cost = s.NextCost(u);
                    bought = s.TryBuyUpgrade(u.Id);
                    if (bought) spentSinceGoal += cost;
                }
                if (bought) Mark($"{u.Name} {s.Level(u.Id)}");
            }
            if (s.Tool != lastTool) { lastTool = s.Tool; Mark(ToolCatalog.All[s.Tool].Name); }
            if (s.Carry != lastCarryTier) { lastCarryTier = s.Carry; Mark(GameState.Carries[s.Carry].Name); }
            if (s.Baler != lastBaler) { lastBaler = s.Baler; Mark("Baler"); }
            if (bought) { LongestWaitToBuy = Mathf.Max(LongestWaitToBuy, sinceBuy); sinceBuy = 0f; }
        }

        /// <summary>
        /// Where a keen player would go next: the nearest thick wool (at least 12 cm),
        /// searched on a 0.2 m grid; only scraps if no thick wool is within 12 m.
        /// Spots that recently gave nothing are skipped.
        /// </summary>
        Vector3 FindWool(Vector3 from)
        {
            if (FindWool(from, 0.12f, 12f, out var p)) return p;
            if (FindWool(from, 0.03f, 24f, out p)) return p;
            avoid.Clear();
            return from;
        }

        bool FindWool(Vector3 from, float minDepth, float maxR, out Vector3 best)
        {
            var f = Game.World.Field;
            best = from; float bestD = float.MaxValue;
            for (float r = 0.6f; r < maxR && bestD == float.MaxValue; r += 2f)
            {
                for (float dx = -r; dx <= r; dx += 0.2f)
                for (float dz = -r; dz <= r; dz += 0.2f)
                {
                    float d = dx * dx + dz * dz;
                    if (d < 1.0f || d >= bestD) continue; // not underfoot
                    float x = from.x + dx, z = from.z + dz;
                    if (!f.Contains(x, z) || f.WoolDepth(x, z) < minDepth) continue;
                    if (f.SurfaceHeight(x, z) - from.y > 1.8f) continue; // out of reach above
                    if (Avoided(x, z) || Game.Player.UnderKnit(x, z)) continue;
                    bestD = d; best = new Vector3(x, 0, z);
                }
            }
            return bestD < float.MaxValue;
        }

        /// <summary>The nearest wool on the whole sheep, by the half-metre map.</summary>
        bool FindFarWool(Vector3 from, out Vector3 best)
        {
            var f = Game.World.Field; float bestD = float.MaxValue; best = from;
            for (int n = 0; n < Wool.WoolField.MapH; n++)
            for (int m = 0; m < Wool.WoolField.MapW; m++)
            {
                float x = Wool.WoolField.MapMin.x + (m + 0.5f) * Wool.WoolField.MapCell, z = Wool.WoolField.MapMin.y + (n + 0.5f) * Wool.WoolField.MapCell;
                float d = (x - from.x) * (x - from.x) + (z - from.z) * (z - from.z);
                if (d < 1f || GivenUp(x, z) || d >= bestD || f.WoolDepthAnywhere(x, z) < 0.03f || Game.Player.UnderKnit(x, z) || Avoided(x, z)) continue;
                bestD = d; best = new Vector3(x, 0f, z);
            }
            if (bestD == float.MaxValue) given.Clear();
            return bestD < float.MaxValue;
        }

        readonly List<Vector3> given = new List<Vector3>();
        bool GivenUp(float x, float z)
        {
            foreach (var g in given) if ((x - g.x) * (x - g.x) + (z - g.z) * (z - g.z) < 4f) return true;
            return false;
        }

        bool Avoided(float x, float z)
        {
            foreach (var a in avoid)
                if ((x - a.x) * (x - a.x) + (z - a.z) * (z - a.z) < 0.36f) return true;
            return false;
        }

        void Avoid(Vector3 p)
        {
            avoid.Add(p);
            if (avoid.Count > 24) avoid.RemoveAt(0);
        }

        /// <summary>What it is doing, for logs.</summary>
        public string Now => $"{mode} feet ({Game.Player.Feet.x:F1},{Game.Player.Feet.y:F1},{Game.Player.Feet.z:F1}) target ({target.x:F1},{target.z:F1}) wool there {Game.World.Field.WoolDepthAnywhere(target.x, target.z):F2} bag {Game.Cutter.Carry:F0}/{Game.Cutter.CarryCap:F0}{(Game.Player.Riding ? " riding" : "")}";

        public string Report()
        {
            var sb = new StringBuilder();
            foreach (var m in Milestones) sb.AppendLine($"{Stamp(m.at)}  {m.what}");
            sb.AppendLine($"longest wait between buys: {LongestWaitToBuy:F0} s");
            sb.AppendLine($"coins earned {earned:F0} ({earned / Mathf.Max(1f, Clock) * 60f:F0} a minute on average)");
            if (Human) sb.AppendLine($"standing about, wandering and in the shop {idledFor:F0} s ({100f * idledFor / Mathf.Max(1f, Clock):F0}%)");
            sb.AppendLine($"time seeking and cutting {cutTime:F0} s, walking back {walkTime:F0} s, shorn per cutting second {Game.State.Shorn / Mathf.Max(1f, cutTime):F2}");
            sb.AppendLine($"snips {snips}, wool per snip {snipWool / Mathf.Max(1, snips):F2} vs nominal {snipNominal / Mathf.Max(1, snips):F2} ({100 * snipWool / System.Math.Max(1e-6, snipNominal):F0}%), cutting time with wool in reach {100 * aimedTime / Mathf.Max(1f, cutTime):F0}%");
            if (stripeTime > 0f) sb.AppendLine($"clippers: {stripeWool:F0} wool in {stripeTime:F0} s cutting ({stripeWool / stripeTime:F1}/s vs spec {ToolCatalog.All[3].RatePerSecond * Game.State.CutRateMultiplier:F1}/s)");
            return sb.ToString();
        }
    }
}

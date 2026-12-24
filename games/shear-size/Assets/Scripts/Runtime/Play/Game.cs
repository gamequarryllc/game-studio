using ShearSize.Economy;
using ShearSize.UI;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>Wires the player into a built world: input, walking, the tool and cutting.</summary>
    public sealed class Game : MonoBehaviour
    {
        public WorldBuilder World { get; private set; }
        public PlayerInput Input { get; private set; }
        public PlayerController Player { get; private set; }
        public Cutter Cutter { get; private set; }
        public ToolView Tool { get; private set; }
        public Tufts Tufts { get; private set; }
        public SoundKit Sound { get; private set; }
        public CarryView Carry { get; private set; }
        public GameState State { get; private set; }
        public Basket Basket { get; private set; }
        public Hud Hud { get; private set; }
        public Offers Offers { get; private set; }
        public Monetization Shop { get; private set; }
        public Dogs Dogs { get; private set; }
        public BaaBots Bots { get; private set; }
        public Chutes Chutes { get; private set; }
        public Factory Factory { get; private set; }
        public Ending Ending { get; private set; }
        public PartTracker Parts { get; private set; }
        public Leftovers Leftovers { get; private set; }

        public static Game Start(WorldBuilder world)
        {
            var go = new GameObject("Game");
            var g = go.AddComponent<Game>();
            g.World = world;
            g.Input = go.AddComponent<PlayerInput>();
            g.Player = go.AddComponent<PlayerController>();
            g.Player.Camera = world.Camera;
            g.Player.Input = g.Input;
            g.Player.Field = world.Field;
            g.Cutter = go.AddComponent<Cutter>();
            g.Cutter.Camera = world.Camera;
            g.Cutter.Field = world.Field;
            g.Cutter.Player = g.Player;
            g.Tool = ToolView.Create(world.Camera.transform, Resources.Load<Material>("Materials/Steel"));
            g.Tool.Cutter = g.Cutter;
            g.Cutter.View = g.Tool;
            g.Tufts = Tufts.Create(go.transform, world.Field, world.Camera.transform);
            g.Sound = SoundKit.Create(go.transform);
            g.Carry = CarryView.Create(world.Camera.transform, g.Cutter);
            g.Tufts.Collected += () => { g.Sound.PlayPuff(); g.Carry.Bump(); };
            g.State = new GameState();
            g.Basket = go.AddComponent<Basket>();
            g.Basket.State = g.State; g.Basket.Cutter = g.Cutter; g.Basket.Player = g.Player; g.Basket.Sound = g.Sound;
            g.Basket.Init();
            g.Dogs = Dogs.Create(go.transform);
            g.Dogs.State = g.State; g.Dogs.Cutter = g.Cutter; g.Dogs.Player = g.Player; g.Dogs.Basket = g.Basket; g.Dogs.Sound = g.Sound;
            g.Bots = BaaBots.Create(go.transform);
            g.Bots.State = g.State; g.Bots.Field = world.Field; g.Bots.Player = g.Player; g.Bots.Shears = g.Cutter;
            g.Chutes = Chutes.Create(go.transform);
            g.Chutes.State = g.State; g.Chutes.Cutter = g.Cutter; g.Chutes.Player = g.Player; g.Chutes.Basket = g.Basket; g.Chutes.Sound = g.Sound;
            g.Factory = Factory.Create(go.transform);
            g.Factory.State = g.State;
            Life.Create(world, g.Factory.transform); // grazing flock, rooks, chimney smoke, cloud shadows, wool motes
            g.Ending = Ending.Create(g);
            g.Hud = Hud.Create(g.State, g.Cutter);
            g.Hud.Input = g.Input; g.Hud.Player = g.Player; g.Hud.Cam = world.Camera; g.Hud.Bots = g.Bots;
            g.Bots.Hidden = () => g.Hud.Shop.IsOpen || g.Hud.Settings.IsOpen || g.Ending.Playing;
            var heads = new System.Collections.Generic.List<Bounds>(); foreach (var part in new[] { "Head", "Horns" }) { var at = world.transform.Find(part); var r = at != null ? at.GetComponentInChildren<Renderer>() : null; if (r != null) heads.Add(r.bounds); }
            g.Bots.Heads = heads.ToArray();
            g.Bots.Panels = g.Hud.Reserved; g.Bots.Cover.Learn(world.Camera, g.Tool, g.Carry);
            g.Bots.Landed = p => { g.Hud.BotLanded(); g.Sound.PlayBeep(); g.Sound.PlayPuff(); Haptics.Moment(); };
            g.Bots.Brought = (p, wool) => g.Hud.BotPopup(p, wool, world.Camera);
            // Per-part progress for the shorn bar; a finished part gets a banner and a small bonus.
            g.Parts = new PartTracker(world.Field.Shorn, g.State);
            g.Hud.Parts = g.Parts;
            g.Parts.Completed += (part, coins) =>
            {
                g.Hud.Banner(BodyParts.Name(part) + " SHORN!");
                if (coins > 0) g.Hud.Popup(g.Player.Feet + g.Player.transform.forward + Vector3.up * 1.4f, coins, world.Camera);
                g.Sound.PlayShing();
                Haptics.Moment();
                Debug.Log($"[part] {BodyParts.Name(part)} shorn +{coins}");
            };
            g.Leftovers = new Leftovers(world.Field, g.State, g.Parts, () => g.Player.Feet);
            g.Cutter.KeepCrumb = g.Leftovers.IsLastTuft;
            g.Bots.Leave = g.Leftovers.IsLastTuft;
            g.Cutter.Crumbled += (p, wide, wool, over) =>
            {
                g.State.Shorn += wool;
                g.State.Coins += over * g.State.ValuePerWool; // no room in the bag: paid on the spot
                g.Tufts.Burst(p, 2, Mathf.Clamp(wide, 0.25f, 0.9f));
                g.woolPopup += wool; g.woolPopupAt = p;
                g.Sound.PlayPuff();
            };
            int flung = 0;
            g.Parts.Completed += (part, coins) => { flung = 0; g.Sound.PlayBaa(); };
            g.Leftovers.Dropped += (p, wool) =>
            {
                if ((p - g.Player.Feet).sqrMagnitude > 45f * 45f || flung >= 220) return;
                for (int i = wool > 20 ? 4 : 2; i > 0; i--, flung++) g.Tufts.Fling(p, 0.4f + 0.45f * Mathf.Clamp01((float)wool / 40f));
            };
            g.Leftovers.Cleared += (part, wool, coins, aloud) =>
            {
                if (aloud && coins > 0) g.Hud.Popup(g.Player.Feet + g.Player.transform.forward + Vector3.up * 1.1f, coins, world.Camera);
                Debug.Log($"[part] {BodyParts.Name(part)} shed its last {wool:F0} wool, +{coins}");
            };
            g.Leftovers.OneTuftLeft += p => { flung = 0; g.Hud.Banner("ONE LAST TUFT!"); g.Sound.PlayBaa(); Haptics.Moment(); };
            g.Leftovers.AllShorn += () => { g.Hud.Banner("THE WHOLE SHEEP IS SHORN!"); Haptics.Moment(); };
            SettingsScreen.Apply(g.Input);
            PlayerInput.OverUi = p => g.Hud != null && g.Hud.OverUi(p);
            g.Basket.Popup = (p, coins) => g.Hud.Popup(p, coins, world.Camera);
            g.Basket.Line.Hint = g.Hud.Tell; g.Basket.Line.Hidden = () => g.Hud.Shop.IsOpen || g.Hud.Settings.IsOpen;
            g.Hud.Bought = () => { g.Sound.PlayShing(); Haptics.Moment(); };
            g.Cutter.Snipped += (p, wool, layer) =>
            {
                g.State.Shorn += wool;
                g.lastSnip = p;
                g.State.CheckFinds();
                bool snip = g.Cutter.Tool.Kind == CutKind.Snip, big = snip && g.CountSnip();
                g.Tufts.Burst(p, layer, big ? 1.6f : snip ? 1f : 0.7f);
                if (snip) g.Player.Kick(big ? 1.6f : 0.9f, big ? 2.5f : g.Cutter.ToolIndex >= 2 ? 1.5f : 0.8f);
                g.woolPopupBig |= big;
                g.woolPopup += wool; g.woolPopupAt = p;
                g.Sound.PlaySnip(g.Cutter.ToolIndex);
                Haptics.Cut(!snip, snip ? 1f / Mathf.Max(0.1f, Cutter.SnipsPerSecond(g.Cutter.Tool) * g.Cutter.SnipRateBonus) : 0.12f);
            };
            g.Offers = new Offers();
            g.State.Paid += v => g.Offers.Earned += v;
            g.Shop = Monetization.Create(g.Hud, g.State, g.Offers);
            g.Shop.Granted = coins =>
            {
                g.Sound.PlayShing();
                Haptics.Moment();
                if (coins > 0) g.Hud.Popup(g.Player.Feet + g.Player.transform.forward + Vector3.up * 1.4f, coins, world.Camera);
            };
            g.State.Found += (name, coins) =>
            {
                if (name.StartsWith("Golden")) g.Offers.GoldenFind(coins);
                g.Hud.Popup(g.lastSnip + Vector3.up * 0.4f, coins, world.Camera);
                g.Sound.PlayShing();
                Haptics.Moment();
                Debug.Log($"[find] {name} +{coins}");
            };
            world.Camera.gameObject.AddComponent<AudioListener>();

            g.Player.Place(WorldBuilder.StartFeet, WorldBuilder.StartYaw, WorldBuilder.StartPitch);
            g.Parts.Sweep(); // or the progress panel stands half empty for the first second
            return g;
        }

        /// <summary>Puts a saved run back: economy, player, carry and the cut fleece.</summary>
        public void Restore(GameState state, Offers offers, Vector3 feet, float yaw, float pitch, float carry, byte[] cut)
        {
            Hud?.ToolTaken();
            State.CopyFrom(state);
            if (offers != null) Offers.CopyFrom(offers);
            Offers.SeedIncome(State.SavedIncome);
            State.LandInTransit();
            Bots?.Quietly();
            Basket?.Clear();
            World.Field.Follow(feet, immediate: true);
            World.Field.ImportCut(cut);
            Player.Place(feet, yaw, pitch);
            State.ForgetEarlyEnding(); sweaterKnown = State.SweaterDone;
            if (State.EndingSeen) Ending.ShowSweater(); // and stands the player on it
            Cutter.CarryCap = state.CarryCapacity;
            Cutter.Carry = Mathf.Clamp(carry, 0f, state.CarryCapacity);
            Cutter.ToolIndex = state.Tool;
            Leftovers?.Reset();
            Parts?.Prime(); Parts?.Sweep(); // parts an older save already finished are marked without banners; the panel is right from the first frame
        }

        Vector3 lastSnip, woolPopupAt;
        double woolPopup;
        float woolPopupClock;
        bool woolPopupBig;
        int run;
        float lastSnipTime = -9f;

        /// <summary>Counts a run of snips with no long pause; true on every tenth, which bursts bigger.</summary>
        bool CountSnip()
        {
            float beat = 1f / Mathf.Max(0.1f, Cutter.SnipsPerSecond(Cutter.Tool) * Cutter.SnipRateBonus); // slow tools have slow runs
            run = Time.time - lastSnipTime < beat + 1.5f ? run + 1 : 1;
            lastSnipTime = Time.time;
            return run % 10 == 0;
        }

        float playClock;

        /// <summary>
        /// Time spent away, closed or in the background: the Baa-bots' haul from it is offered on a
        /// card. The time waits in the state until the card is collected, and is then taken off, so
        /// it is paid once and only once.
        /// </summary>
        public void WelcomeBack(double awaySeconds)
        {
            if (awaySeconds < 60) return;
            State.AwayPending = (int)System.Math.Min(State.AwayPending + awaySeconds, 1e8);
        }

        /// <summary>Shows the card for uncollected time away, once no other sheet is up.</summary>
        void OfferAwayHaul()
        {
            int away = State.AwayPending;
            if (away < 60 || Shop.SheetOpen) return;
            double coins = State.AwayCoins(away, Offers.Licence);
            if (coins < 1) { State.AwayPending = 0; return; }
            bool doubleable = away >= 300 && coins > 60 * Offers.IncomePerSecond;
            int sheep = State.Runs, silo = State.SiloMinutes * 60;
            Shop.WelcomeBack(coins, away / 60f, State.SiloMinutes, doubleable, paid =>
            {
                if (State.Runs != sheep) return; // a card left over from the last sheep
                // Away again while the card was up: only what still fitted in the silo is left to pay.
                int more = Mathf.Min(State.AwayPending, silo) - Mathf.Min(away, silo);
                State.AwayPending = more >= 60 ? more : 0;
                State.Coins += paid;
                Shop.Granted?.Invoke(paid);
            });
        }

        System.DateTime pausedAt;

        // Coming back from the background pays like a cold start. If the app is killed there instead,
        // SaveGame's save on pause has the time, and the next launch pays from that.
        void OnApplicationPause(bool paused)
        {
            var now = System.DateTime.UtcNow;
            if (paused) { pausedAt = now; return; }
            if (pausedAt == default) return;
            double away = (now - pausedAt).TotalSeconds;
            pausedAt = default;
            WelcomeBack(away);
        }

        /// <summary>The ending's card again, for a player who chose to keep looking first.</summary>
        public void OfferNextSheep()
        {
            if (State.SweaterDone) Ending.Begin(toCard: true);
        }

        /// <summary>"It grew back": a fresh woolly sheep, golden shears, back at the basket.</summary>
        public void NewGamePlus()
        {
            State.NewGamePlus();
            Hud.ToolTaken();
            Offers.SeedIncome(0);
            Dogs.Clear(); Basket.Clear(); Chutes.Clear(); // nothing from the old sheep is still on its way
            World.Field.Regrow();
            Ending.TakeOff();
            Cutter.Carry = 0f;
            Player.Place(WorldBuilder.StartFeet, WorldBuilder.StartYaw, WorldBuilder.StartPitch);
            World.Field.Follow(Player.Feet, immediate: true);
            Leftovers?.Reset();
            Parts?.Prime(); Parts?.Sweep();
        }

        public const float LastTuftPause = 3.5f;
        float bareFor;
        bool sweaterKnown;

        void OnDestroy() => Leftovers?.Dispose();

        void Update()
        {
            if (State == null) return;
            var now = System.DateTime.Now;
            int today = now.Year * 1000 + now.DayOfYear;
            if (Ending.Playing) { Offers.Tick(0f, State, today, menuOpen: true); return; }
            playClock += Time.deltaTime;
            if (playClock >= 1f) { State.AddPlayTime((int)playClock); playClock -= (int)playClock; }
            if (State.SweaterDone != sweaterKnown)
            {
                sweaterKnown = State.SweaterDone;
                if (sweaterKnown && !State.AllShorn) Hud.Banner("HER SWEATER IS READY. NOW SHEAR HER BARE!");
            }
            // The last tuft is off: a moment for the puff and the bleat, then the sweater comes down.
            bareFor = State.AllShorn ? bareFor + Time.deltaTime : 0f;
            if (State.AllShorn && (!State.EndingSeen || State.EndingUnanswered) && (bareFor > LastTuftPause || State.EndingUnanswered) && !Player.Riding)
            {
                State.FinishSweater(); sweaterKnown = true;
                Ending.Begin(toCard: State.EndingUnanswered);
                return;
            }
            Offers.Tick(Time.deltaTime, State, today, Hud.Shop.IsOpen || Hud.Settings.IsOpen || Shop.SheetOpen);
            OfferAwayHaul();
            // The economy drives the tool, the carry and the walk.
            Cutter.ToolIndex = State.Tool;
            Cutter.CarryCap = State.CarryCapacity;
            Cutter.SnipRateBonus = State.CutRateMultiplier;
            Player.SpeedMultiplier = State.WalkMultiplier; Player.Drive = Cutter.Tool.Drive;
            Player.CutSpeedCap = Cutter.CutSpeedCap;
            // The fine wool follows the player over the whole sheep.
            // Motor tools hum in the hands; a "+N" wool count rises from the cut twice a second.
            Player.MotorShake = Cutter.ToolIndex >= 3 && Cutter.Cutting ? 1f : 0f;
            woolPopupClock += Time.deltaTime;
            if (woolPopupClock > 0.45f && woolPopup >= 1.0)
            {
                Hud.WoolPopup(woolPopupAt + Vector3.up * 0.45f, woolPopup, World.Camera, woolPopupBig);
                woolPopup = 0; woolPopupBig = false; woolPopupClock = 0f;
            }
            World.Field.Follow(Player.Feet);
            World.Field.Pump();
            Parts?.Step(Time.deltaTime);
            Leftovers?.Step(Time.deltaTime);
            World.View.Focus(Player.Feet);
        }
    }
}

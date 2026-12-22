using ShearSize.Economy;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// The dump point at (118, 52) (feel spec 5). Walk into the 1.6 m ring and the
    /// load arcs into the basket at a pace of min(1, 0.3 + 0.03 × wool) seconds, each
    /// wool a "pff", a coin clink climbing in pitch and a haptic tick. Once the baler
    /// is built the wool goes to its heap instead and a lorry pays every 8 s (WoolLine).
    /// </summary>
    public sealed class Basket : MonoBehaviour
    {
        public static readonly Vector3 Position = new Vector3(118f, 0f, 52f);
        public const float Ring = 1.6f;

        public GameState State;
        public Cutter Cutter;
        public PlayerController Player;
        public SoundKit Sound;
        public System.Action<Vector3, double> Popup; // world point, coins

        float rate, credit;
        double dumpTotal;
        int dumped;
        bool dumping;
        float lastBeat = -1f;

        /// <summary>A big bag is hundreds of wool a second: at most one puff, clink and tick per 30 ms.</summary>
        const float BeatEvery = 0.03f;
        public int Beats { get; private set; }
        bool Beat()
        {
            if (Time.time - lastBeat < BeatEvery) return false;
            lastBeat = Time.time; Beats++;
            return true;
        }
        /// <summary>What becomes of the wool once the press stands: belt, bales, lorries.</summary>
        public WoolLine Line { get; private set; }

        public void Init()
        {
            var go = new GameObject("WoolLine");
            go.transform.SetParent(transform, false);
            Line = go.AddComponent<WoolLine>();
            Line.State = State; Line.Player = Player; Line.Sound = Sound;
            Line.Popup = (p, coins) => Popup?.Invoke(p, coins);
            Line.Init();
            State.Sent += (bales, loose, pay) => sent += bales;
        }
        double sent;

        public bool PlayerInRing =>
            Player != null && Vector2.Distance(new Vector2(Player.Feet.x, Player.Feet.z), new Vector2(Position.x, Position.z)) < Ring;

        void Update()
        {
            double pressed = State.Pressed; sent = 0;
            State.Tick(Time.deltaTime);
            Line.Step(State.Baler ? State.Pressed + sent - pressed : 0, Time.deltaTime);

            if (!dumping && PlayerInRing && Cutter.Carry >= 1f)
            {
                int whole = Mathf.FloorToInt(Cutter.Carry + 0.001f);
                float duration = Mathf.Min(1f, 0.3f + 0.03f * whole);
                rate = whole / duration;
                dumping = true; dumped = 0; credit = 0f; dumpTotal = 0;
            }
            if (!dumping) return;
            if (!PlayerInRing || Cutter.Carry < 1f - 0.001f)
            {
                dumping = false;
                if (dumpTotal > 0) Popup?.Invoke(Position + Vector3.up * 0.9f, dumpTotal);
                return;
            }
            credit += rate * Time.deltaTime;
            int n = Mathf.Min(Mathf.FloorToInt(credit), Mathf.FloorToInt(Cutter.Carry + 0.001f));
            if (n < 1) return;
            credit -= n;
            Cutter.Carry = Mathf.Max(0f, Cutter.Carry - n);
            dumpTotal += State.Dump(n);
            if (Beat())
            {
                Sound?.PlayPuff();
                if (!State.Baler) Sound?.PlayCoin(dumped);
                Haptics.Tick(Mathf.Lerp(0.5f, 0.2f, Mathf.Clamp01(dumped / 12f)));
            }
            dumped += n;
        }

        double helperCredit;

        /// <summary>A new sheep: nothing half-tipped from the old one.</summary>
        public void Clear() { helperCredit = 0; credit = 0f; dumpTotal = 0; dumping = false; Line.Clear(); }

        /// <summary>A helper (a sheepdog) drops its load here: same pay as the player's dump.</summary>
        public void Deposit(double wool) => Deposit(wool, Position + Vector3.up * 0.9f);

        public void Deposit(double wool, Vector3 popupAt)
        {
            helperCredit += wool;
            double n = System.Math.Floor(helperCredit);
            helperCredit -= n;
            double coins = n > 0 ? State.Dump(n) : 0;
            if (n > 0 && Beat()) { Sound?.PlayPuff(); if (!State.Baler) Sound?.PlayCoin(0); }
            if (coins > 0) Popup?.Invoke(popupAt, coins);
        }
    }
}

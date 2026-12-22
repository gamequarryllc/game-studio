using ShearSize.Economy;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// The dump point at (118, 52) (feel spec 5). Walk into the 1.6 m ring and the
    /// load arcs into the basket at a pace of min(1, 0.3 + 0.03 × wool) seconds, each
    /// wool a "pff", a coin clink climbing in pitch and a haptic tick. Once the baler
    /// is built the wool goes to its pile instead and the truck pays every 8 s.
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
        Transform pile;
        GameObject baler;

        public void Init()
        {
            var heap = new GameObject("WoolPile");
            pile = heap.transform;
            heap.AddComponent<MeshFilter>().sharedMesh = Tufts.FluffMesh(5);
            var wool = heap.AddComponent<MeshRenderer>();
            wool.sharedMaterial = Resources.Load<Material>("Materials/Tuft");
            var finer = new MaterialPropertyBlock(); finer.SetFloat("_Detail", 0.7f); finer.SetColor("_BaseColor", new Color(0.88f, 0.87f, 0.83f));
            wool.SetPropertyBlock(finer);
            pile.SetParent(transform, false);
            pile.position = Position + new Vector3(-1.4f, 0f, 0.6f);
            pile.gameObject.SetActive(false);
            State.Paid += pay => { if (State.Baler && pay > 0) Popup?.Invoke(Position + Vector3.up * 1.6f, pay); };
        }

        public bool PlayerInRing =>
            Player != null && Vector2.Distance(new Vector2(Player.Feet.x, Player.Feet.z), new Vector2(Position.x, Position.z)) < Ring;

        void Update()
        {
            State.Tick(Time.deltaTime);
            UpdateBalerLook();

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
        public void Clear() { helperCredit = 0; credit = 0f; dumpTotal = 0; dumping = false; }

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

        void UpdateBalerLook()
        {
            if (State.Baler && baler == null)
            {
                // The box press beside the basket and the truck at the camp's edge (camp.py and
                // lorry.py, modelled in place in world metres).
                baler = new GameObject("Baler");
                baler.transform.SetParent(transform, false);
                var prop = Resources.Load<Material>("Materials/Prop");
                foreach (var n in new[] { "Baler", "Truck" })
                {
                    var mesh = ShearSize.World.MeshBytes.Load("Models/" + n);
                    if (mesh == null) continue;
                    var part = new GameObject(n);
                    part.transform.SetParent(baler.transform, false);
                    part.AddComponent<MeshFilter>().sharedMesh = mesh;
                    part.AddComponent<MeshRenderer>().sharedMaterial = n == "Truck" ? Resources.Load<Material>("Materials/Lorry") : prop;
                }
                Solids.Add(baler, Solids.Layer.Baler);
            }
            double heap = State.Pile + State.Pressed;
            pile.gameObject.SetActive(heap > 0.5);
            float r = Mathf.Pow((float)heap * 0.01f, 1f / 3f) * 1.3f; // volume to radius
            pile.localScale = new Vector3(r * 2f, r * 1.7f, r * 2f);
        }
    }
}

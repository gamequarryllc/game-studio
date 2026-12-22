using System.Collections.Generic;
using ShearSize.Economy;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Baa-bots (economy spec 4, helpers; the spec's "Roombaa"): robot shearers that
    /// drive across the fleece in straight lines, turning at bare skin and at the edge
    /// of their patch, leaving pink stripes. A blower sends their wool to the baler's
    /// pile as they cut. They work round the player: when the player has moved far
    /// away, or a bot has cut nothing for a few seconds, it hops to wool near them. Model: tools/blender/bots.py.
    /// </summary>
    public sealed class BaaBots : MonoBehaviour
    {
        public const float PatchRadius = 14f;
        const float Feeler = 0.6f; // looks this far ahead

        public GameState State;
        public WoolField Field;
        public PlayerController Player;
        /// <summary>Wool they leave alone (the last tuft of all).</summary>
        public System.Func<Vector2, bool> Leave;

        sealed class Bot
        {
            public Transform Root;
            public Vector2 Pos, Dir, Home;
            public Vector2 Anchor;          // where the player was when this patch was chosen
            public float Turning, Idle;     // Idle: seconds since it last cut wool
            public bool Retried, Placed;    // Placed: the model has caught up with a hop
            public System.Random Rng;
        }

        readonly List<Bot> bots = new List<Bot>();
        Mesh mesh;
        Material material;

        public static BaaBots Create(Transform parent)
        {
            var go = new GameObject("BaaBots");
            go.transform.SetParent(parent, false);
            var b = go.AddComponent<BaaBots>();
            b.mesh = MeshBytes.Load("Models/BaaBot");
            b.material = Resources.Load<Material>("Materials/Plastic") ?? Resources.Load<Material>("Materials/Prop");
            return b;
        }

        public int Count => bots.Count;
        /// <summary>Bots that have cut wool in the last few seconds.</summary>
        public int Working => bots.FindAll(b => b.Idle >= 0f && b.Idle < HopAfter).Count;
        public float Width => 0.8f + 0.1f * State.Level("botblades");
        public float Bite => 0.15f + 0.05f * State.Level("botblades");
        public float Rate => 5f * Mathf.Pow((float)GameState.BladesStep, State.Level("botblades")) * State.GoldenCutMultiplier; // GameState.BotWoolPerSecond per bot
        /// <summary>Driving speed so a bot shears its rate through a full bite: 0.4 m/s to begin with, 1.2 with the best blades.</summary>
        public float Speed => Mathf.Clamp(Rate * WoolField.WoolUnitM3 / (Width * Bite), 0.3f, 1.4f);

        const float TryAnotherWay = 2f, HopAfter = 3.5f; // seconds without cutting
        float Enough => Mathf.Min(Bite * 0.5f, 0.15f);   // wool worth driving to, metres deep

        void Spawn()
        {
            // With a fixed seed the first bot always went the same way, 12 m toward the tail's far side: behind most players.
            var bot = new Bot { Rng = new System.Random(unchecked(bots.Count * 7919 + 17 + (int)State.Shorn * 48271 + (int)(Player.Feet.x * 10f) * 7907 + (int)(Player.Feet.z * 10f) * 104729)) };
            float a = (float)bot.Rng.NextDouble() * Mathf.PI * 2f;
            bot.Dir = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
            var go = new GameObject("BaaBot" + (bots.Count + 1));
            go.transform.SetParent(transform, false);
            if (mesh != null && material != null)
            {
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                go.AddComponent<MeshRenderer>().sharedMaterial = material;
            }
            bot.Root = go.transform;
            bot.Pos = bot.Home = new Vector2(Player.Feet.x, Player.Feet.z);
            Settle(bot, bot.Pos);
            bots.Add(bot);
        }

        /// <summary>
        /// Puts the bot on wool near the player and makes that its patch: somewhere within a patch of
        /// them, or else (at the camp, on a bare flank) the nearest wool there is. False if there is none.
        /// </summary>
        bool Settle(Bot bot, Vector2 player)
        {
            bot.Anchor = player; bot.Idle = 0f; bot.Turning = 0f; bot.Retried = false;
            for (int tries = 0; tries < 48; tries++)
            {
                float r = (PatchRadius - 1f) * Mathf.Sqrt((float)bot.Rng.NextDouble());
                if (Land(bot, player + OnCircle(bot, r), player)) return true;
            }
            // Outward in rings, each 15% wider, over the whole sheep.
            for (float r = PatchRadius; r < 260f; r *= 1.15f)
            {
                float from = (float)bot.Rng.NextDouble() * Mathf.PI * 2f;
                for (int i = 0; i < 48; i++)
                {
                    float a = from + i * Mathf.PI / 24f;
                    var p = player + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
                    if (Land(bot, p, p)) return true;
                }
            }
            bot.Idle = -10f; // bare all round: look again in a while
            return false;
        }

        static Vector2 OnCircle(Bot bot, float r)
        {
            float a = (float)bot.Rng.NextDouble() * Mathf.PI * 2f;
            return new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
        }

        /// <summary>Wool a bot can get at: none under the sweater.</summary>
        float Wool(Vector2 p) => Player.UnderKnit(p.x, p.y) || (Leave != null && Leave(p)) ? 0f : Field.WoolDepthAnywhere(p.x, p.y);

        /// <summary>Moves the bot to p with its patch round home, if there is wool there and wool to drive into.</summary>
        bool Land(Bot bot, Vector2 p, Vector2 home)
        {
            if (Wool(p) < Enough || !Heading(bot, p, home, out var dir)) return false;
            bot.Pos = p; bot.Home = home; bot.Dir = dir; bot.Placed = false;
            return true;
        }

        /// <summary>The way with the longest run of wool from p inside the patch, of eight.</summary>
        bool Heading(Bot bot, Vector2 p, Vector2 home, out Vector2 dir)
        {
            int best = 0; dir = bot.Dir;
            float from = (float)bot.Rng.NextDouble() * Mathf.PI * 2f;
            for (int k = 0; k < 8 && best < 4; k++)
            {
                float a = from + k * Mathf.PI / 4f;
                var d = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
                int run = 0;
                while (run < 4)
                {
                    var q = p + d * (Feeler * (run + 1));
                    if ((q - home).sqrMagnitude > PatchRadius * PatchRadius || Wool(q) < Enough) break;
                    run++;
                }
                if (run > best) { best = run; dir = d; }
            }
            return best > 0;
        }

        void Update()
        {
            if (State == null || Field == null) return;
            // As many as are owned, both ways: a new sheep (New Game+) takes them back.
            int want = State.Level("baabot");
            while (bots.Count < want) Spawn();
            while (bots.Count > want) { Destroy(bots[bots.Count - 1].Root.gameObject); bots.RemoveAt(bots.Count - 1); }
            float dt = Time.deltaTime;
            var player = new Vector2(Player.Feet.x, Player.Feet.z);
            foreach (var b in bots)
            {
                // Caught under the finished sweater: off to wool it leaves bare, or out of sight until it comes off.
                bool covered = Player.UnderKnit(b.Pos.x, b.Pos.y);
                if (covered)
                {
                    b.Idle += dt;
                    if (b.Root.gameObject.activeSelf || b.Idle > 0f) covered = !Settle(b, player);
                }
                if (b.Root.gameObject.activeSelf == covered) b.Root.gameObject.SetActive(!covered);
                if (covered) continue;

                // Follow the player's work: a new patch once they are well away from where it was chosen.
                if ((player - b.Anchor).sqrMagnitude > (PatchRadius * 2f) * (PatchRadius * 2f)) Settle(b, player);

                b.Idle += dt; // turning counts too; only cutting resets it
                if (b.Idle > HopAfter) Settle(b, player);
                else if (b.Idle > TryAnotherWay && !b.Retried)
                {
                    b.Retried = true;
                    if (Heading(b, b.Pos, b.Home, out var way)) { b.Dir = way; b.Turning = 0f; }
                }

                var ahead = b.Pos + b.Dir * Feeler;
                bool outOfPatch = (ahead - b.Home).sqrMagnitude > PatchRadius * PatchRadius;
                bool bare = Wool(ahead) < 0.02f;
                if (b.Turning > 0f)
                {
                    b.Turning -= dt;
                    b.Dir = Rotate(b.Dir, 120f * dt * Mathf.Deg2Rad);
                }
                else if (outOfPatch || bare)
                    b.Turning = 0.6f + (float)b.Rng.NextDouble() * 1.2f;
                else
                {
                    var from = b.Pos;
                    b.Pos += b.Dir * Speed * dt;
                    double got = Field.StripeAnywhere(from, b.Pos, Width, Bite);
                    if (got > 0) { State.Shorn += got; Deliver(got); b.Idle = 0f; b.Retried = false; }
                }
                float ground = SheepShape.Skin(b.Pos.x, b.Pos.y) + Field.WoolDepthAnywhere(b.Pos.x, b.Pos.y);
                ground += Breathing.Lift(b.Pos.x, ground, b.Pos.y); // rides on the breathing flank
                var pos = new Vector3(b.Pos.x, ground, b.Pos.y);
                b.Root.position = Vector3.Lerp(b.Root.position, pos, b.Placed ? Mathf.Clamp01(dt * 10f) : 1f);
                b.Placed = true;
                // Lie along the slope.
                var n = SurfaceNormal(b.Pos);
                var fwd = Vector3.ProjectOnPlane(new Vector3(b.Dir.x, 0f, b.Dir.y), n).normalized;
                if (fwd.sqrMagnitude > 0.5f) b.Root.rotation = Quaternion.Slerp(b.Root.rotation, Quaternion.LookRotation(fwd, n), Mathf.Clamp01(dt * 6f));
            }
        }

        /// <summary>Shorn wool goes to the baler's pile (or straight to the basket's pay before there is one).</summary>
        void Deliver(double wool)
        {
            if (State.Baler) State.Pile += wool;
            else State.Coins += wool * State.ValuePerWool;
        }

        Vector3 SurfaceNormal(Vector2 p)
        {
            const float e = 0.5f;
            float H(float x, float z) => SheepShape.Skin(x, z) + Field.WoolDepthAnywhere(x, z);
            float hx = H(p.x + e, p.y) - H(p.x - e, p.y), hz = H(p.x, p.y + e) - H(p.x, p.y - e);
            return new Vector3(-hx, 2f * e, -hz).normalized;
        }

        static Vector2 Rotate(Vector2 v, float a) =>
            new Vector2(v.x * Mathf.Cos(a) - v.y * Mathf.Sin(a), v.x * Mathf.Sin(a) + v.y * Mathf.Cos(a));
    }
}

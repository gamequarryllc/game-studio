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
    /// pile as they cut. They work round the player: each one's patch re-centres on
    /// the player when the player has moved far away. Model: tools/blender/bots.py.
    /// </summary>
    public sealed class BaaBots : MonoBehaviour
    {
        public const float PatchRadius = 14f;

        public GameState State;
        public WoolField Field;
        public PlayerController Player;

        sealed class Bot
        {
            public Transform Root;
            public Vector2 Pos, Dir, Home;
            public float Turning, Stuck;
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
        public float Width => 0.8f + 0.1f * State.Level("botblades");
        public float Bite => 0.15f + 0.05f * State.Level("botblades");
        public float Rate => 5f * Mathf.Pow(1.3f, State.Level("botblades")) * State.GoldenCutMultiplier; // GameState.BotWoolPerSecond per bot
        /// <summary>Driving speed so a bot shears its rate through a full bite: about 0.4-0.6 m/s.</summary>
        public float Speed => Mathf.Clamp(Rate * WoolField.WoolUnitM3 / (Width * Bite), 0.3f, 0.9f);

        void Spawn()
        {
            var p = new Vector2(Player.Feet.x, Player.Feet.z);
            var bot = new Bot { Rng = new System.Random(bots.Count * 7919 + 17), Home = p };
            float a = (float)bot.Rng.NextDouble() * Mathf.PI * 2f;
            bot.Dir = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
            bot.Pos = FindWool(bot, p) ?? p;
            var go = new GameObject("BaaBot" + (bots.Count + 1));
            go.transform.SetParent(transform, false);
            if (mesh != null && material != null)
            {
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                go.AddComponent<MeshRenderer>().sharedMaterial = material;
            }
            bot.Root = go.transform;
            bots.Add(bot);
        }

        /// <summary>The nearest woolly spot to `around` inside the bot's patch, or null.</summary>
        Vector2? FindWool(Bot bot, Vector2 around)
        {
            for (int tries = 0; tries < 24; tries++)
            {
                float r = PatchRadius * Mathf.Sqrt((float)bot.Rng.NextDouble());
                float a = (float)bot.Rng.NextDouble() * Mathf.PI * 2f;
                var p = bot.Home + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
                if (Field.WoolDepthAnywhere(p.x, p.y) > Bite * 0.5f) return p;
            }
            return null;
        }

        void Update()
        {
            if (State == null || Field == null) return;
            int want = State.Level("baabot");
            while (bots.Count < want) Spawn();
            float dt = Time.deltaTime;
            var player = new Vector2(Player.Feet.x, Player.Feet.z);
            foreach (var b in bots)
            {
                // Follow the player's work: a new patch once they are well away from it.
                if ((player - b.Home).sqrMagnitude > (PatchRadius * 2f) * (PatchRadius * 2f)) b.Home = player;

                var ahead = b.Pos + b.Dir * 0.6f;
                bool outOfPatch = (ahead - b.Home).sqrMagnitude > PatchRadius * PatchRadius;
                bool bare = Field.WoolDepthAnywhere(ahead.x, ahead.y) < 0.02f;
                if (b.Turning > 0f)
                {
                    b.Turning -= dt;
                    b.Dir = Rotate(b.Dir, 120f * dt * Mathf.Deg2Rad);
                }
                else if (outOfPatch || bare)
                {
                    b.Stuck += dt;
                    b.Turning = 0.6f + (float)b.Rng.NextDouble() * 1.2f;
                    if (b.Stuck > 6f)
                    {
                        // Nothing left round here: hop to the nearest wool in the patch.
                        var next = FindWool(b, player);
                        if (next.HasValue) b.Pos = next.Value;
                        b.Stuck = 0f;
                    }
                }
                else
                {
                    b.Stuck = 0f;
                    var from = b.Pos;
                    b.Pos += b.Dir * Speed * dt;
                    double got = Field.StripeAnywhere(from, b.Pos, Width, Bite);
                    if (got > 0) { State.Shorn += got; Deliver(got); }
                }
                float ground = SheepShape.Skin(b.Pos.x, b.Pos.y) + Field.WoolDepthAnywhere(b.Pos.x, b.Pos.y);
                ground += Breathing.Lift(b.Pos.x, ground, b.Pos.y); // rides on the breathing flank
                var pos = new Vector3(b.Pos.x, ground, b.Pos.y);
                b.Root.position = Vector3.Lerp(b.Root.position, pos, b.Root.position == Vector3.zero ? 1f : Mathf.Clamp01(dt * 10f));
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

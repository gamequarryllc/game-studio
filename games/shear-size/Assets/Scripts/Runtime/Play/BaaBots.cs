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
    /// of their patch, leaving bare stripes. A blower throws their wool out behind and sends it
    /// to the baler's pile. They work round the player, in front of them for choice: when the player has
    /// moved far away, or a bot has cut nothing for a few seconds, it hops to wool near them. A new one
    /// drops in right before the player's eyes and stays there for its first minute. Model: tools/blender/bots.py.
    /// </summary>
    public sealed class BaaBots : MonoBehaviour
    {
        public const float PatchRadius = 14f;
        const float Feeler = 0.6f; // looks this far ahead
        const float CutEvery = 0.2f; // metres driven to each cut: a cut sends whole tiles to the graphics chip, too dear for every frame

        public GameState State;
        public WoolField Field;
        public PlayerController Player;
        /// <summary>Wool they leave alone (the last tuft of all).</summary>
        public System.Func<Vector2, bool> Leave;
        /// <summary>A menu covers the view: a bot that has been bought waits for it to close, to be seen coming.</summary>
        public System.Func<bool> Hidden;
        /// <summary>A new bot hits the wool, at this spot.</summary>
        public System.Action<Vector3> Landed;
        /// <summary>Now and then: the wool one bot in view has brought in since the last time, and where it is.</summary>
        public System.Action<Vector3, double> Brought;

        sealed class Bot
        {
            public Transform Root;
            public MeshFilter Shape;
            public Vector2 From;            // coming down: metres to the side of its landing place at the top of the drop
            public Vector2 Pos, Dir, Home;
            public Vector2 Anchor;          // where the player was when this patch was chosen
            public float Uncut;            // metres driven since the last cut
            public float Turning, Idle;     // Idle: seconds since it last cut wool
            public bool Retried, Placed;    // Placed: the model has caught up with a hop
            public float Fresh;             // seconds left of its first minute, close in front of the player
            public float Hidden;            // how much of its landing place was covered when it was chosen
            public float Aim;               // coming down: seconds until it looks at its landing place again
            public float Wait, Up, Speed;   // coming down: seconds until it does, metres over the wool, metres a second
            public bool Falling, Bounced;
            public double Haul;             // wool since its last "+N"
            public float Spray;
            public float Radius => Fresh > 0f ? 7f : PatchRadius;
            public System.Random Rng;
        }

        readonly List<Bot> bots = new List<Bot>();
        Mesh mesh, farMesh;
        Material material;

        public static BaaBots Create(Transform parent)
        {
            var go = new GameObject("BaaBots");
            go.transform.SetParent(parent, false);
            var b = go.AddComponent<BaaBots>();
            b.mesh = MeshBytes.Load("Models/BaaBot"); b.farMesh = MeshBytes.Load("Models/BaaBotFar") ?? b.mesh;
            b.material = Resources.Load<Material>("Materials/Bot") ?? Resources.Load<Material>("Materials/Prop");
            b.BuildSpray();
            return b;
        }

        public int Count => bots.Count;
        /// <summary>Bots that have cut wool in the last few seconds.</summary>
        public int Working => bots.FindAll(b => b.Idle >= 0f && b.Idle < HopAfter).Count;
        public float Width => 0.8f + 0.1f * State.Level("botblades");
        public float Bite => 0.15f + 0.05f * State.Level("botblades");
        public float Rate => (float)GameState.BotWool * Mathf.Pow((float)GameState.BladesStep, State.Level("botblades")) * State.GoldenCutMultiplier; // GameState.BotWoolPerSecond per bot
        /// <summary>Driving speed so a bot shears its rate through a full bite: 0.4 m/s to begin with, 1.2 with the best blades.</summary>
        public float Speed => Mathf.Clamp(Rate * WoolField.WoolUnitM3 / (Width * Bite), 0.3f, 1.7f);

        const float TryAnotherWay = 2f, HopAfter = 3.5f; // seconds without cutting
        float Enough => Mathf.Min(Bite * 0.5f, 0.15f);   // wool worth driving to, metres deep

        // ---- coming in -------------------------------------------------------------------

        const float FreshFor = 60f, DropFrom = 5f, DropPull = 13f;
        bool silent = true;

        /// <summary>The next bots are ones already owned (a load): they are simply there.</summary>
        public void Quietly() => silent = true;

        /// <summary>Adds the HUD's panels, in parts of the picture (0 to 1). What the tool and the hand cover it sees itself.</summary>
        public System.Action<List<Rect>> Panels;
        readonly ViewCover cover = new ViewCover();
        const float FarFrom = 18f; // beyond this they are drawn with the simpler model

        /// <summary>
        /// The spot for a new bot: wool it can work on, in the open part of the picture. Looks out through the
        /// picture in rows and columns wherever nothing is drawn over it and takes the best wool it meets: clear of the
        /// hand, the tool and the panels first of all, then near the middle, a few metres off, and not under the
        /// player's blades. If all is covered it is the least covered (then Lost has the marker point to it).
        /// False if they are looking at no wool.
        /// </summary>
        bool Ahead(Bot bot)
        {
            var cam = Player.Camera; if (cam == null) return false;
            cover.Draw(cam, State.Tool, Panels);
            var eye = cam.transform.position;
            bool cutting = Meets(cam.ViewportPointToRay(Cutter.Reticle), Cutter.Reach + 0.4f, out var blades);
            float swathe = Economy.ToolCatalog.All[Mathf.Clamp(State.Tool, 0, Economy.ToolCatalog.All.Length - 1)].WidthMeters * 0.5f + 0.6f;
            spots.Clear();
            for (int j = 0; j < 16; j++)
                for (int i = 0; i < 15; i++)
                {
                    var v = new Vector2(0.11f + 0.055f * i, 0.12f + 0.05f * j);
                    if (cover.At(v) || !Meets(cam.ViewportPointToRay(v), 40f, out var p) || !Fit(bot, p)) continue;
                    float far = (new Vector3(p.x, Top(p), p.y) - eye).magnitude, off = Covered(p) * 8f + new Vector2((v.x - 0.47f) * 2.2f, v.y - 0.5f).magnitude;
                    off += far < 4f ? (4f - far) * 0.25f : Mathf.Max(0f, far - 6f) * 0.03f;
                    if (cutting) off += 0.35f * Mathf.Clamp01((swathe + 0.4f - (p - blades).magnitude) / 0.4f);
                    spots.Add((off, p));
                }
            spots.Sort(nearest);
            foreach (var (_, p) in spots) if (Land(bot, p, p)) return true;
            return false;
        }

        readonly List<(float off, Vector2 at)> spots = new List<(float, Vector2)>();
        static readonly System.Comparison<(float off, Vector2 at)> nearest = (x, y) => x.off.CompareTo(y.off);

        /// <summary>Wool to work on, no other bot there, and nothing solid: not in a horn, the head or a hoof.</summary>
        bool Fit(Bot bot, Vector2 p) => Wool(p) >= Enough && !Taken(bot, p) && !Solids.Blocked(p, 0.6f);

        /// <summary>Where a line of sight meets the wool (or the skin, or the grass).</summary>
        bool Meets(Ray ray, float within, out Vector2 at)
        {
            float was = 0.6f; at = default;
            for (float d = 0.8f; d <= within; d += Mathf.Max(0.2f, d * 0.06f))
            {
                var q = ray.GetPoint(d);
                if (q.y < Top(new Vector2(q.x, q.z)))
                {
                    for (int k = 0; k < 5; k++) { float m = (was + d) * 0.5f; q = ray.GetPoint(m); if (q.y < Top(new Vector2(q.x, q.z))) d = m; else was = m; }
                    q = ray.GetPoint(d); at = new Vector2(q.x, q.z);
                    return true;
                }
                was = d;
            }
            return false;
        }

        /// <summary>How much of a bot sitting there is covered or out of the picture, 0 to 1.</summary>
        float Covered(Vector2 p)
        {
            var n = SurfaceNormal(p); var side = Vector3.Cross(n, Mathf.Abs(n.z) < 0.9f ? Vector3.forward : Vector3.right).normalized;
            return Covered(new Vector3(p.x, Top(p), p.y), side, n, Vector3.Cross(side, n));
        }

        float Covered(Vector3 at, Vector3 right, Vector3 up, Vector3 forward)
        {
            var cam = Player.Camera; int hidden = 0; at += up * 0.2f;
            for (int k = 0; k < 17; k++)
            {
                float a = k * Mathf.PI / 4f, r = k == 16 ? 0f : k < 8 ? 0.56f : 0.3f;
                var v = cam.WorldToViewportPoint(at + (right * Mathf.Cos(a) + forward * Mathf.Sin(a)) * r);
                if (v.z <= 0f || cover.At(v)) hidden++;
            }
            return hidden / 17f;
        }

        /// <summary>A bot there would be in the picture, this far from its edges, with no wool in the way.</summary>
        bool Shows(Vector2 p, float margin, out Vector3 view, float room = 1f)
        {
            view = default;
            var cam = Player.Camera; if (cam == null) return false;
            var at = new Vector3(p.x, Top(p) + 0.3f, p.y);
            view = cam.WorldToViewportPoint(at);
            // More room round it the nearer it is: it is over a metre wide.
            float x = margin + room * 0.25f / Mathf.Max(1f, view.z), y = margin + room * 0.4f / Mathf.Max(1f, view.z);
            return view.z > 0f && view.x > x && view.x < 1f - x && view.y > y && view.y < 1f - y && Clear(cam.transform.position, at);
        }

        bool Taken(Bot bot, Vector2 p) { foreach (var o in bots) if (o != bot && (o.Pos - p).sqrMagnitude < 1.7f) return true; return false; }

        /// <summary>The wool's top as the bots drive on it.</summary>
        float Top(Vector2 p) => SheepShape.Skin(p.x, p.y) + Field.WoolDepthAnywhere(p.x, p.y);

        bool Clear(Vector3 eye, Vector3 at)
        {
            for (int i = 1; i < 14; i++) { var q = Vector3.Lerp(eye, at, i / 14f); if (q.y < Top(new Vector2(q.x, q.z))) return false; }
            return true;
        }

        /// <summary>
        /// It comes in from further off and falls toward the player, so it is in the picture nearly all the way
        /// down. Where the sheep rises too steeply behind the landing place it falls straight.
        /// </summary>
        Vector2 ComingFrom(Vector2 land)
        {
            var cam = Player.Camera; if (cam == null) return default;
            var eye = cam.transform.position; var away = (land - new Vector2(eye.x, eye.z)).normalized;
            var best = Vector2.zero; float top = Top(land);
            for (float far = 2f; far <= 14f; far += 2f)
            {
                var from = away * far; bool clear = true;
                for (float h = 1f; h > 0.05f && clear; h -= 0.1f) { var q = land + from * h; clear = top + DropFrom * h > Top(q) + 0.5f; }
                var start = new Vector3(land.x + from.x, top + DropFrom, land.y + from.y);
                if (!clear || !Clear(eye, start)) break;
                best = from;
                if (cam.WorldToViewportPoint(start).y < 0.86f) break;
            }
            return best;
        }

        /// <summary>To its next patch. If the player can see that, it comes down in a small hop there, not out of nowhere.</summary>
        void Hop(Bot b, Vector2 player)
        {
            if (!Settle(b, player) || !Shows(b.Pos, 0f, out var v) || v.z > 40f) return;
            b.Falling = b.Bounced = true; b.Wait = b.Speed = 0f; b.Up = 1.6f; b.From = default;
        }

        /// <summary>
        /// The player goes on shearing and walking while it falls: if its landing place is bare by now, or behind
        /// the hand, it steers to a better one from where it is in the air.
        /// </summary>
        void AimAgain(Bot b)
        {
            if (State.Tool >= 5) cover.Draw(Player.Camera, State.Tool, Panels); // the header swings to the wool under it
            float hidden = Covered(b.Pos);
            if (Wool(b.Pos) >= Enough && hidden < b.Hidden + 0.15f) return;
            var was = b.Pos; float top = Top(was), h = b.Up / DropFrom;
            if (!Ahead(b)) return;
            b.Hidden = Covered(b.Pos);
            if (b.Pos == was) return;
            float up = Mathf.Clamp(b.Up + top - Top(b.Pos), 1f, DropFrom * 1.6f);
            b.From = (was + b.From * h - b.Pos) * (DropFrom / up);
            b.Up = up;
        }

        /// <summary>One more frame of a new bot's way down. True while it is still in the air.</summary>
        bool Drop(Bot b, float dt)
        {
            if (!b.Falling) return false;
            b.Wait -= dt;
            if (b.Root.gameObject.activeSelf != b.Wait <= 0f) b.Root.gameObject.SetActive(b.Wait <= 0f);
            if (b.Wait > 0f) return true;
            b.Speed -= DropPull * dt; b.Up += b.Speed * dt;
            if (!b.Bounced && b.Fresh > 0f && b.Up > 1f && (b.Aim -= dt) <= 0f) { b.Aim = State.Tool >= 5 ? 0.3f : 0.15f; AimAgain(b); }
            if (b.Up <= 0f)
            {
                b.Up = 0f;
                if (!b.Bounced) { b.Bounced = true; var at = new Vector3(b.Pos.x, Top(b.Pos), b.Pos.y); Puff(at); Landed?.Invoke(at); }
                b.Speed *= -0.3f;
                if (b.Speed < 0.9f) { b.Falling = false; b.Idle = 0f; }
            }
            float top = Top(b.Pos), h = b.Up / DropFrom;
            var spot = b.Pos + (b.Bounced ? default : b.From) * h;
            // In the air it leans back to show its deck and lamp, not its belly, and levels out as it lands.
            var eye = Player.Camera != null ? Player.Camera.transform.position : Player.Feet;
            var toEye = new Vector3(eye.x - spot.x, 0f, eye.z - spot.y).normalized;
            var n = Vector3.Slerp(SurfaceNormal(b.Pos), Vector3.up, Mathf.Clamp01(b.Up / 2f));
            n = (n + toEye * (1.15f * Mathf.SmoothStep(0f, 1f, h * 1.6f))).normalized;
            var fwd = Vector3.ProjectOnPlane(new Vector3(b.Dir.x, 0f, b.Dir.y), n).normalized;
            b.Root.SetPositionAndRotation(new Vector3(spot.x, top + Breathing.Lift(b.Pos.x, top, b.Pos.y) + b.Up, spot.y), Quaternion.LookRotation(fwd, n));
            b.Placed = true;
            return b.Falling;
        }

        // ---- the wool flying off ---------------------------------------------------------

        ParticleSystem spray;
        Mesh sprayMesh; Material sprayMaterial;
        const float SprayNear = 22f, SprayFar = 70f;

        /// <summary>One particle system for all of them: small locks of wool, thrown out of the spout.</summary>
        void BuildSpray()
        {
            var tuft = Resources.Load<Material>("Materials/Tuft"); if (tuft == null) return;
            var go = new GameObject("BaaBotSpray"); go.SetActive(false); go.transform.SetParent(transform.parent, false);
            spray = go.AddComponent<ParticleSystem>();
            var main = spray.main; main.playOnAwake = false; main.loop = false; main.maxParticles = 260; main.gravityModifier = 0.55f;
            main.simulationSpace = ParticleSystemSimulationSpace.World; main.startRotation3D = true;
            var emission = spray.emission; emission.enabled = false; var shape = spray.shape; shape.enabled = false;
            var size = spray.sizeOverLifetime; size.enabled = true; size.size = new ParticleSystem.MinMaxCurve(1f, new AnimationCurve(new Keyframe(0f, 0.5f), new Keyframe(0.15f, 1f), new Keyframe(0.7f, 0.9f), new Keyframe(1f, 0f)));
            var turn = spray.rotationOverLifetime; turn.enabled = true; turn.separateAxes = true; turn.x = new ParticleSystem.MinMaxCurve(-5f, 5f); turn.y = new ParticleSystem.MinMaxCurve(-5f, 5f); turn.z = new ParticleSystem.MinMaxCurve(-5f, 5f);
            var r = go.GetComponent<ParticleSystemRenderer>(); r.renderMode = ParticleSystemRenderMode.Mesh; r.mesh = sprayMesh = Tufts.LockMesh(31);
            sprayMaterial = new Material(tuft) { hideFlags = HideFlags.DontSave }; sprayMaterial.SetColor("_BaseColor", new Color(0.96f, 0.95f, 0.91f));
            r.sharedMaterial = sprayMaterial; r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            go.SetActive(true);
        }

        void OnDestroy() { if (sprayMesh != null) Destroy(sprayMesh); if (sprayMaterial != null) Destroy(sprayMaterial); }

        void Throw(Vector3 at, Vector3 v, float size, float life) => spray.Emit(new ParticleSystem.EmitParams
        {
            position = at, velocity = v, startSize = size, startLifetime = life, rotation3D = new Vector3(Random.value, Random.value, Random.value) * 360f,
        }, 1);

        void Puff(Vector3 at)
        {
            if (spray == null) return;
            for (int i = 0; i < 34; i++)
            {
                float a = i * Mathf.PI * 2f / 34f + Random.value * 0.3f;
                Throw(at + new Vector3(Mathf.Cos(a), 0.1f, Mathf.Sin(a)) * 0.5f, new Vector3(Mathf.Cos(a) * (1.2f + 1.6f * Random.value), 1.4f + 2f * Random.value, Mathf.Sin(a) * (1.2f + 1.6f * Random.value)), 0.14f + 0.16f * Random.value, 0.9f + 0.6f * Random.value);
            }
        }

        /// <summary>Shears the strip it has driven over since the last cut.</summary>
        void Cut(Bot b)
        {
            if (b.Uncut <= 0f) return;
            double got = Field.StripeAnywhere(b.Pos - b.Dir * b.Uncut, b.Pos, Width, Bite);
            b.Uncut = 0f;
            if (got > 0) { State.Shorn += got; Deliver(got); b.Idle = 0f; b.Retried = false; b.Haul += got; }
        }

        void Spray(Bot b, float dt)
        {
            if (spray == null) return;
            float far = (b.Root.position - Player.Feet).magnitude;
            if (far > SprayFar) return;
            b.Spray += dt * (far < SprayNear ? 13f : 5f);
            for (; b.Spray >= 1f; b.Spray -= 1f)
            {
                var back = -b.Root.forward; var up = Vector3.up;
                Throw(b.Root.position + b.Root.up * 0.38f + back * 0.56f, back * (1.3f + 0.9f * Random.value) + up * (1.9f + 0.9f * Random.value) + Random.insideUnitSphere * 0.5f,
                    (far < SprayNear ? 0.08f : 0.18f) + 0.09f * Random.value, 0.8f + 0.5f * Random.value);
            }
        }

        // ---- being found -----------------------------------------------------------------

        float broughtClock; int broughtNext;

        /// <summary>One "+N" every two seconds, from the bots in view in turn.</summary>
        void Tell(float dt)
        {
            broughtClock += dt;
            if (broughtClock < 2f || Brought == null || bots.Count == 0) return;
            for (int i = 0; i < bots.Count; i++)
            {
                var b = bots[(broughtNext + i) % bots.Count];
                if (b.Falling || b.Haul < 1.0 || !b.Root.gameObject.activeSelf || !InView(b.Root.position, 26f)) continue;
                Brought(b.Root.position + Vector3.up * 0.9f, b.Haul);
                b.Haul = 0; broughtNext = (broughtNext + i + 1) % bots.Count; broughtClock = 0f;
                return;
            }
        }

        bool InView(Vector3 at, float within)
        {
            var cam = Player.Camera; if (cam == null) return false;
            var v = cam.WorldToViewportPoint(at + Vector3.up * 0.3f);
            if (v.z <= 0f || v.z > within || v.x < 0.02f || v.x > 0.98f || v.y < 0.02f || v.y > 0.98f) return false;
            // The lamp shows over the wool before the body does.
            return Clear(cam.transform.position, at + Vector3.up * 1.2f);
        }

        /// <summary>Most of it is behind the hand, the tool or a panel.</summary>
        bool Behind(Transform bot, float fresh)
        {
            var cam = Player.Camera; int tool = State.Tool;
            if (!cover.Fits(cam, tool))
            {
                if (tool >= 5 && fresh < FreshFor - 15f) return false; // it would have to be drawn over and over: only for a new bot
                cover.Draw(cam, tool, Panels);
            }
            return Covered(bot.position, bot.right, bot.up, bot.forward) > 0.6f;
        }

        /// <summary>For the pointer at the screen's edge or over the spot: the nearest bot, unless one can be seen already.</summary>
        public bool Lost(out Vector3 nearest)
        {
            nearest = default; float best = float.MaxValue;
            foreach (var b in bots)
            {
                if (!b.Root.gameObject.activeSelf) continue;
                if (InView(b.Root.position, 45f) && !Behind(b.Root, b.Fresh)) return false;
                float d = (b.Root.position - Player.Feet).sqrMagnitude;
                if (d < best) { best = d; nearest = b.Root.position; }
            }
            return best < float.MaxValue;
        }

        void Spawn(int rank)
        {
            // With a fixed seed the first bot always went the same way, 12 m toward the tail's far side: behind most players.
            var bot = new Bot { Rng = new System.Random(unchecked(bots.Count * 7919 + 17 + (int)State.Shorn * 48271 + (int)(Player.Feet.x * 10f) * 7907 + (int)(Player.Feet.z * 10f) * 104729)) };
            float a = (float)bot.Rng.NextDouble() * Mathf.PI * 2f;
            bot.Dir = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
            var go = new GameObject("BaaBot" + (bots.Count + 1));
            go.transform.SetParent(transform, false);
            if (mesh != null && material != null)
            {
                bot.Shape = go.AddComponent<MeshFilter>(); bot.Shape.sharedMesh = mesh;
                var look = go.AddComponent<MeshRenderer>(); look.sharedMaterial = material;
                look.SetShaderUserValue((uint)bots.Count); // each has its own scuffs
            }
            bot.Root = go.transform;
            bot.Pos = bot.Home = new Vector2(Player.Feet.x, Player.Feet.z);
            if (silent) Settle(bot, bot.Pos);
            else
            {
                bot.Fresh = FreshFor; bot.Anchor = bot.Pos;
                bot.Falling = true; bot.Up = DropFrom; bot.Wait = 0.15f + 0.3f * rank;
                if (!Ahead(bot)) Settle(bot, bot.Pos);
                bot.Hidden = Covered(bot.Pos);
                bot.From = ComingFrom(bot.Pos);
                bot.Root.gameObject.SetActive(false);
            }
            bots.Add(bot);
        }

        /// <summary>
        /// Puts the bot on wool near the player and makes that its patch: somewhere within a patch of
        /// them, or else (at the camp, on a bare flank) the nearest wool there is. False if there is none.
        /// </summary>
        bool Settle(Bot bot, Vector2 player)
        {
            bot.Anchor = player; bot.Idle = 0f; bot.Turning = 0f; bot.Uncut = 0f; bot.Retried = false;
            if (bot.Fresh > 0f && Ahead(bot)) return true;
            // Before the player's eyes if there is wool there, else anywhere round them.
            float yaw = Player.Yaw * Mathf.Deg2Rad;
            for (int tries = 0; tries < 72; tries++)
            {
                float r = (PatchRadius - 1f) * Mathf.Sqrt((float)bot.Rng.NextDouble()), a = yaw + ((float)bot.Rng.NextDouble() - 0.5f) * ViewCone * Mathf.Deg2Rad;
                bool ahead = tries < 24;
                if (ahead && r < 3f) continue;
                if (Land(bot, player + (ahead ? new Vector2(Mathf.Sin(a), Mathf.Cos(a)) * r : OnCircle(bot, r)), player)) return true;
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

        const float ViewCone = 70f; // degrees, about what the screen shows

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
            bool seen = bot.Fresh > 0f && Shows(p, 0f, out _, 0.35f); // a new one stays in the picture, if there is wool in it
            float from = (float)bot.Rng.NextDouble() * Mathf.PI * 2f;
            for (int k = 0; k < 8 && best < (seen ? 8 : 4); k++)
            {
                float a = from + k * Mathf.PI / 4f;
                var d = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
                int run = 0, middle = 0;
                while (run < 4)
                {
                    var q = p + d * (Feeler * (run + 1));
                    if ((q - home).sqrMagnitude > bot.Radius * bot.Radius || Wool(q) < Enough || seen && run < 2 && !Shows(q, 0.04f, out _, 0.35f)) break;
                    run++;
                    if (seen && Covered(q) < 0.1f) middle++; // and clear of the hand and the panels, for choice
                }
                if (run + middle > best) { best = run + middle; dir = d; }
            }
            return best > 0;
        }

        void Update()
        {
            if (State == null || Field == null) return;
            // As many as are owned, both ways: a new sheep (New Game+) takes them back.
            int want = State.Level("baabot");
            if (bots.Count < want && (silent || Hidden == null || !Hidden()))
            {
                for (int rank = 0; bots.Count < want; rank++) Spawn(rank);
            }
            silent = false;
            while (bots.Count > want) { Destroy(bots[bots.Count - 1].Root.gameObject); bots.RemoveAt(bots.Count - 1); }
            float dt = Time.deltaTime;
            var player = new Vector2(Player.Feet.x, Player.Feet.z);
            Tell(dt);
            foreach (var b in bots)
            {
                if (b.Shape != null)
                {
                    float away = (b.Root.position - Player.Feet).sqrMagnitude;
                    var shape = away > FarFrom * FarFrom ? farMesh : away < FarFrom * FarFrom * 0.8f ? mesh : b.Shape.sharedMesh;
                    if (b.Shape.sharedMesh != shape) b.Shape.sharedMesh = shape;
                }
                if (Drop(b, dt)) continue;
                b.Fresh -= dt;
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
                float leash = b.Fresh > 0f ? 12f : PatchRadius * 2f;
                if ((player - b.Anchor).sqrMagnitude > leash * leash) Hop(b, player);

                if (b.Falling) continue;

                b.Idle += dt; // turning counts too; only cutting resets it
                if (b.Idle > HopAfter) { Hop(b, player); if (b.Falling) continue; }
                else if (b.Idle > TryAnotherWay && !b.Retried)
                {
                    b.Retried = true;
                    if (Heading(b, b.Pos, b.Home, out var way)) { Cut(b); b.Dir = way; b.Turning = 0f; }
                }

                var ahead = b.Pos + b.Dir * Feeler;
                bool outOfPatch = (ahead - b.Home).sqrMagnitude > b.Radius * b.Radius;
                // In its first minute it also turns back at the edge of the player's view, and before it goes behind the hand.
                if (!outOfPatch && b.Fresh > 0f && b.Turning <= 0f && Shows(b.Pos, 0f, out _, 0.35f)) outOfPatch = !Shows(ahead, 0.04f, out _, 0.35f) || Covered(ahead) > 0.5f && Covered(b.Pos) < 0.5f;
                bool bare = Wool(ahead) < 0.02f;
                if (b.Turning > 0f)
                {
                    b.Turning -= dt;
                    b.Dir = Rotate(b.Dir, 120f * dt * Mathf.Deg2Rad);
                }
                else if (outOfPatch || bare)
                {
                    Cut(b);
                    b.Turning = 0.6f + (float)b.Rng.NextDouble() * 1.2f;
                }
                else
                {
                    b.Pos += b.Dir * Speed * dt; b.Uncut += Speed * dt;
                    if (b.Uncut >= CutEvery) Cut(b);
                    if (b.Idle < 0.9f) Spray(b, dt); // the slowest take 0.7 s from cut to cut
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

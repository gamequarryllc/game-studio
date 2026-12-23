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
            public bool Seeks, Unplaced;    // Seeks: wants a place before the player's eyes; Unplaced: bought, and has none yet
            public float Raise;             // sits this much higher, or the wool round its rim would stand up through it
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
        /// <summary>What a robot is drawn with, for FirstLook.</summary>
        public void Look(out Mesh mesh, out Material material) { mesh = this.mesh; material = this.material; }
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
        public readonly ViewCover Cover = new ViewCover();
        /// <summary>Stopwatch ticks spent so far on finding places and seeing whether bots are hidden, for the tests.</summary>
        public long Sighting { get; private set; }
        /// <summary>A test may count the thread's own time instead, without what the system takes in between.</summary>
        public static System.Func<long> Clock = System.Diagnostics.Stopwatch.GetTimestamp;
        const float FarFrom = 18f; // beyond this they are drawn with the simpler model

        // ---- a place before the player's eyes --------------------------------------------
        // Lines of sight through the picture in rows and columns, from the middle outward, until no other can be better.
        // It is a long search, so it is spread over frames: Slice of each, looked at between small steps.

        static readonly long Slice = System.Diagnostics.Stopwatch.Frequency * 15 / 100_000; // 0.15 ms
        static readonly long BigSlice = System.Diagnostics.Stopwatch.Frequency * 50 / 100_000; // 0.5 ms, from a purchase until it is down: the player is waiting for it, and shears on meanwhile
        static readonly List<(float off, Vector2 at)> Rays = Outward();
        static List<(float, Vector2)> Outward()
        {
            var l = new List<(float off, Vector2 at)>();
            for (int j = 0; j < 12; j++)
                for (int i = 0; i < 13; i++) { var v = new Vector2(0.11f + 0.064f * i, 0.13f + 0.066f * j); l.Add((Middle(v), v)); }
            l.Sort((x, y) => x.off.CompareTo(y.off));
            return l;
        }

        static readonly Vector2[] Finer = { new Vector2(-0.032f, 0f), new Vector2(0.032f, 0f), new Vector2(0f, 0.033f), new Vector2(0f, -0.033f), new Vector2(-0.032f, 0.033f), new Vector2(0.032f, 0.033f), new Vector2(-0.032f, -0.033f), new Vector2(0.032f, -0.033f) };
        /// <summary>How far from the best parts of the picture: to either side of the middle, where the player is looking and shearing.</summary>
        static float Middle(Vector2 v) => new Vector2(Mathf.Max(0f, Mathf.Abs(Mathf.Abs(v.x - 0.5f) - 0.29f) - 0.05f) * 2.2f, v.y - 0.5f).magnitude;
        const float TooFar = 14f, AtTheSide = 2.9f; // off to the side it may be this near, seen whole, rather than outside the picture
        const float TooNear = 4f; // metres from the eye: closer by it fills a third of the picture
        const int Patience = 40, NewPatience = 14;
        readonly List<(float off, Vector2 at, Vector2 from)> spots = new List<(float, Vector2, Vector2)>(256);
        Bot seeker; int ray, way, ways, frames; float wayFrom; bool cutting, knowsBlades, anyhow, seen, refined; int finer = 99; Vector2 sight, closeTo; Vector2 blades, place, course; Stage stage;
        enum Stage { Looking, Trying, Found, None, Down }
        // The line of sight being followed.
        Ray line; float along, before; bool following;

        /// <summary>One frame's share of the search for the first bot that wants a place.</summary>
        void Seek()
        {
            if (bots.Count == 0 || Player.Camera == null) return;
            bool bought = false; for (int i = 0; i < bots.Count; i++) bought |= bots[i].Unplaced || bots[i].Falling && !bots[i].Bounced;
            long start = Clock(), until = start + (bought ? BigSlice : Slice); int patience = bought ? NewPatience : Patience;
            Cover.Look(Player.Camera);
            bool falling = false, fresh = false; Bot first = null;
            for (int i = 0; i < bots.Count; i++) { var b = bots[i]; falling |= b.Falling || b.Seeks; fresh |= b.Fresh > FreshFor - 15f; if (first == null && b.Seeks) first = b; }
            if (seeker == null || !seeker.Seeks || !bots.Contains(seeker))
            {
                seeker = first; ray = frames = 0; stage = Stage.Looking; following = knowsBlades = anyhow = refined = false; finer = 99; spots.Clear();
            }
            if ((!Cover.Vehicle || falling || fresh) && Cover.Keep(falling ? 0.3f : 1f, until, Clock, Panels) && seeker != null)
            {
                if (stage == Stage.Down) { seeker.From = ComingFrom(seeker.Pos); seeker.Seeks = seeker.Unplaced = false; seeker = null; }
                else if (stage >= Stage.Found)
                {
                    Arrive(seeker, stage == Stage.Found);
                    if (seeker.Unplaced) stage = Stage.Down; else seeker = null; // the way down to it is the next frame's work
                }
                else
                {
                    if (++frames > patience && spots.Count > 0) ray = Rays.Count; // the best so far will do
                    if (frames > (bought ? patience + 4 : patience * 2) && spots.Count == 0 && stage == Stage.Looking) stage = Stage.None; // nothing in the picture will do: beside it, then, with the marker
                    else do Step(seeker); while (stage < Stage.Found && Clock() < until);
                }
            }
            Sighting += Clock() - start;
        }

        void Step(Bot bot)
        {
            if (stage == Stage.Trying)
            {
                // One way out of eight at a time: has it wool to drive into?
                float a = wayFrom + way * Mathf.PI / 4f; var d = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
                int run = Run(bot, place, place, d, seen); if (run > ways) { ways = run; course = d; }
                if (++way == 8 || ways >= (seen ? 8 : 4)) stage = ways > 0 ? Stage.Found : Stage.Looking;
                return;
            }
            if (following)
            {
                if (!Follow(out var p, out bool met)) return;
                following = false;
                if (!knowsBlades)
                {
                    knowsBlades = true; blades = p; cutting = met && along <= Cutter.Reach + 0.4f;
                    return;
                }
                if (!met || along < (Mathf.Abs(sight.x - 0.5f) > 0.25f ? AtTheSide : TooNear) || along > TooFar || JustShorn(p) || !Fit(bot, p) || BehindVehicle(p)) return;
                float far = along, hidden = Covered(p), off = Middle(sight) + hidden * 8f;
                if (hidden > 0.4f) return; // rather beside the picture, with the pointer, than half behind something
                off += Mathf.Max(0f, far - 6f) * 0.06f + Mathf.Max(0f, TooNear - far) * 1.2f; // not a speck, and if there is a choice not so near
                off += Mathf.Max(0f, 0.27f / far - Mathf.Min(sight.x, 1f - sight.x)) * 40f; // all of it within the picture's sides
                float swathe = Economy.ToolCatalog.All[Mathf.Clamp(State.Tool, 0, Economy.ToolCatalog.All.Length - 1)].WidthMeters * 0.5f + 0.6f;
                if (cutting) off += (State.Tool >= 5 ? 0.35f : 3.2f) * Mathf.Clamp01(1.3f - (p - blades).magnitude / (swathe + 0.4f)); // the player would shear it away: the further from the blades the better
                spots.Add((off, p, hidden > 0f ? sight : default));
                return;
            }
            if (!knowsBlades) { Begin(Cutter.Reticle); return; }
            if (finer < Finer.Length) { sight = closeTo + Finer[finer++]; if (Open(sight)) Begin(sight); return; }
            int best = -1;
            for (int i = 0; i < spots.Count; i++) if (best < 0 || spots[i].off < spots[best].off) best = i;
            if (best >= 0 && (ray >= Rays.Count || spots[best].off <= Rays[ray].off))
            {
                if (!refined && spots[best].from != default)
                {
                    // The best there is, but not quite clear: once more closely round it.
                    refined = true; closeTo = spots[best].from; finer = 0;
                    return;
                }
                place = spots[best].at; spots.RemoveAt(best);
                if (Wool(place) >= Enough) { stage = Stage.Trying; way = ways = 0; seen = Shows(place, 0f, out _, 0.35f); wayFrom = (float)bot.Rng.NextDouble() * Mathf.PI * 2f; }
                return;
            }
            if (ray >= Rays.Count)
            {
                // Nothing open will do: then the least covered of the rest, and the marker points to it.
                if (anyhow) stage = Stage.None; else { anyhow = true; ray = 0; }
                return;
            }
            sight = Rays[ray++].at;
            if (Open(sight) != anyhow) Begin(sight);
        }

        /// <summary>A little room round that spot of the picture: worth following the line there.</summary>
        bool Open(Vector2 v) => !Cover.At(v.x, v.y) && !Cover.At(v.x - 0.03f, v.y) && !Cover.At(v.x + 0.03f, v.y) && !Cover.At(v.x, v.y - 0.05f) && !Cover.At(v.x, v.y + 0.05f);

        void Begin(Vector2 v) { line = Cover.Through(v); line.direction = line.direction.normalized; along = 0.8f; before = 0.6f; following = true; }

        /// <summary>A few steps along the line of sight. True once it has met the wool (or skin, or grass), or gone on past everything.</summary>
        bool Follow(out Vector2 at, out bool met)
        {
            at = default; met = false;
            for (int i = 0; i < 6; i++)
            {
                var q = line.GetPoint(along);
                if (along > 25f || q.y > 60f && line.direction.y >= 0f) return true;
                if (q.y < Sight(q.x, q.z))
                {
                    for (int k = 0; k < 5; k++) { float m = (before + along) * 0.5f; q = line.GetPoint(m); if (q.y < Sight(q.x, q.z)) along = m; else before = m; }
                    q = line.GetPoint(along); at = new Vector2(q.x, q.z); met = true;
                    return true;
                }
                before = along; along += Mathf.Max(0.2f, along * 0.06f);
            }
            return false;
        }

        /// <summary>The search is over: down it comes there, steers there in the air, or hops there.</summary>
        void Arrive(Bot b, bool found)
        {
            b.Seeks = b.Unplaced;
            if (b.Unplaced)
            {
                if (found) Put(b); else if (!Beside(b)) Settle(b, new Vector2(Player.Feet.x, Player.Feet.z));
                b.Hidden = Covered(b.Pos);
            }
            else if (b.Falling && !b.Bounced)
            {
                if (!found || b.Up <= 1f) return;
                var was = b.Pos; float top = Top(was), h = b.Up / DropFrom;
                Put(b); b.Hidden = Covered(b.Pos);
                float up = Mathf.Clamp(b.Up + top - Top(b.Pos), 1f, DropFrom * 1.6f);
                b.From = (was + b.From * Swing(h) - b.Pos) / Swing(up / DropFrom);
                b.Up = up;
            }
            else
            {
                if (found) Put(b); else if (!Settle(b, b.Anchor)) return;
                HopDown(b);
            }
        }

        void Put(Bot b) { Cut(b); b.Pos = b.Home = place; b.Dir = course; b.Placed = false; b.Turning = 0f; b.Retried = false; b.Raise = Rise(place); }

        /// <summary>Wool to work on, no other bot there, and nothing solid: not in a horn, the head or a hoof.</summary>
        bool Fit(Bot bot, Vector2 p) => Wool(p) >= Enough && !Taken(bot, p) && !Solids.Blocked(p, 0.6f);

        /// <summary>How much of a bot sitting there is covered or out of the picture, 0 to 1.</summary>
        float Covered(Vector2 p) => Hides(p, false);

        /// <summary>A good part of it would be behind the mower or the combine: no place for a new one, however little else there is.</summary>
        bool BehindVehicle(Vector2 p) => Cover.Vehicle && Hides(p, true) >= 0.25f;

        // ---- what the player has just shorn ------------------------------------------------

        /// <summary>The player's own blades: a new one is not put where they have just been.</summary>
        public Cutter Shears;
        const float ShornFor = 10f;
        readonly Vector3[] shorn = new Vector3[96]; int shorns; // x, z and when

        void NoteShears()
        {
            if (Shears == null || !Shears.Cutting) return;
            var at = new Vector2(Shears.Target.x, Shears.Target.z); int last = (shorns + shorn.Length - 1) % shorn.Length;
            bool same = shorn[last].z > 0f && (new Vector2(shorn[last].x, shorn[last].y) - at).sqrMagnitude < 0.16f;
            if (!same) { last = shorns; shorns = (shorns + 1) % shorn.Length; }
            shorn[last] = same ? new Vector3(shorn[last].x, shorn[last].y, Time.time) : new Vector3(at.x, at.y, Time.time);
        }

        bool JustShorn(Vector2 p)
        {
            float near = Economy.ToolCatalog.All[Mathf.Clamp(State.Tool, 0, Economy.ToolCatalog.All.Length - 1)].WidthMeters * 0.5f + 0.6f;
            foreach (var s in shorn) if (s.z > 0f && Time.time - s.z < ShornFor && (new Vector2(s.x, s.y) - p).sqrMagnitude < near * near) return true;
            return false;
        }

        /// <summary>
        /// Up against a steep wall there is no place in the picture that is far enough off. Then it lands about six metres
        /// away and as little outside the picture as can be, rather to the side than above, so it is seen on its way
        /// down; and the pointer shows where it went.
        /// </summary>
        bool Beside(Bot b)
        {
            var cam = Player.Camera; var feet = new Vector2(Player.Feet.x, Player.Feet.z); var eye = cam.transform.position;
            around.Clear();
            for (int k = 0; k < 24; k++) for (int j = 0; j < 4; j++)
            {
                float a = k * Mathf.PI / 12f, r = 4.5f + j; var p = feet + new Vector2(Mathf.Sin(a), Mathf.Cos(a)) * r;
                var at = new Vector3(p.x, Sight(p.x, p.y) + 0.3f, p.y); float far = (at - eye).magnitude;
                if (far < TooNear || JustShorn(p) || !Fit(b, p)) continue;
                var v = cam.WorldToViewportPoint(at + Vector3.up);
                float off = v.z > 0.1f ? Mathf.Max(0f, Mathf.Abs(v.x - 0.5f) - 0.5f) + 2f * Mathf.Max(0f, v.y - 0.9f, 0.1f - v.y) : 4f + Vector3.Angle(cam.transform.forward, at - eye) / 45f;
                if (v.z > 0.1f && BehindVehicle(p)) off += 1f;
                if (off < 0.3f && !Clear(eye, at)) off += 1.5f; // behind a rise, with only its lamp to be seen
                around.Add((Mathf.Min(off, 9f) + Mathf.Abs(far - 6f) * 0.12f + (PastHead(eye, at) ? 1f : 0f), p));
            }
            around.Sort(Nearest);
            for (int i = 0; i < around.Count && i < 12; i++) if (Land(b, around[i].at, around[i].at)) { b.Anchor = feet; b.Idle = b.Turning = b.Uncut = 0f; b.Retried = false; b.Raise = Rise(b.Pos); return true; }
            return false;
        }

        readonly List<(float off, Vector2 at)> around = new List<(float, Vector2)>(96);
        static readonly System.Comparison<(float off, Vector2 at)> Nearest = (x, y) => x.off.CompareTo(y.off);

        float Hides(Vector2 p, bool byTool)
        {
            const float e = 0.5f;
            var n = new Vector3(Sight(p.x - e, p.y) - Sight(p.x + e, p.y), 2f * e, Sight(p.x, p.y - e) - Sight(p.x, p.y + e)).normalized;
            var side = Vector3.Cross(n, Mathf.Abs(n.z) < 0.9f ? Vector3.forward : Vector3.right).normalized;
            return Covered(new Vector3(p.x, Sight(p.x, p.y), p.y), side, n, Vector3.Cross(side, n), byTool);
        }

        float Covered(Vector3 at, Vector3 right, Vector3 up, Vector3 forward, bool byTool = false)
        {
            int hidden = 0; at += up * 0.2f;
            for (int k = 0; k < 17; k++) { var p = at + right * Rim[k].x + forward * Rim[k].y + up * Rim[k].z; if (byTool ? Cover.Behind(p) : Cover.Over(p)) hidden++; }
            return hidden / 17f;
        }

        // Its rim, and its shoulder above that; the last is its middle.
        static readonly Vector3[] Rim = Ring();
        static Vector3[] Ring()
        {
            var r = new Vector3[17];
            for (int k = 0; k < 16; k++) { float a = k * Mathf.PI / 4f, wide = k < 8 ? 0.6f : 0.42f; r[k] = new Vector3(Mathf.Cos(a) * wide, Mathf.Sin(a) * wide, k < 8 ? 0f : 0.25f); }
            return r;
        }

        /// <summary>A bot there would be in the picture, this far from its edges, with no wool in the way.</summary>
        bool Shows(Vector2 p, float margin, out Vector3 view, float room = 1f)
        {
            view = default;
            var cam = Player.Camera; if (cam == null) return false;
            var at = new Vector3(p.x, Sight(p.x, p.y) + 0.3f, p.y);
            view = cam.WorldToViewportPoint(at);
            // More room round it the nearer it is: it is over a metre wide.
            float x = margin + room * 0.25f / Mathf.Max(1f, view.z), y = margin + room * 0.4f / Mathf.Max(1f, view.z);
            return view.z > 0f && view.x > x && view.x < 1f - x && view.y > y && view.y < 1f - y && Clear(cam.transform.position, at);
        }

        const float Room = 1.15f; // a bot's width and a little

        /// <summary>
        /// Room between two at work: each gives way sideways, the more the closer they are, and goes on cutting.
        /// (Turning aside instead cost them a fifth of their wool.)
        /// </summary>
        Vector2 GivesWay(Bot bot)
        {
            var push = Vector2.zero;
            foreach (var o in bots)
            {
                if (o == bot || !o.Root.gameObject.activeSelf) continue;
                var off = bot.Pos - o.Pos; float d = off.magnitude;
                if (d >= Room) continue;
                var away = d > 0.05f ? off / d : new Vector2(bot.Dir.y, -bot.Dir.x);
                push += (away + 0.5f * new Vector2(away.y, -away.x)) * ((Room - d) * 5f); // past each other, not nose to nose
            }
            return Vector2.ClampMagnitude(push, 2.5f);
        }

        bool Taken(Bot bot, Vector2 p) { foreach (var o in bots) if (o != bot && (o.Pos - p).sqrMagnitude < 1.7f) return true; return false; }

        /// <summary>The wool's top as the bots drive on it.</summary>
        float Top(Vector2 p) => SheepShape.Skin(p.x, p.y) + Field.WoolDepthAnywhere(p.x, p.y);

        /// <summary>The same for looking, not driving: from the field's own grids where they are loaded, which is much quicker.</summary>
        float Sight(float x, float z) =>
            x < WoolField.MapMin.x || x > -WoolField.MapMin.x + 40f || z < WoolField.MapMin.y || z > -WoolField.MapMin.y ? 0f
            : Field.Contains(x, z) ? Mathf.Max(Field.SurfaceHeight(x, z), Field.SkinHeight(x, z)) : SheepShape.Skin(x, z) + Field.WoolDepthAnywhere(x, z);

        bool Clear(Vector3 eye, Vector3 at)
        {
            for (int i = 1; i < 14; i++) { var q = Vector3.Lerp(eye, at, i / 14f); if (q.y < Sight(q.x, q.z)) return false; }
            return true;
        }

        static readonly float[] Sides = { 0f, 1.5f, -1.5f, 3f, -3f, 5f, -5f, 7f, -7f };
        readonly float[] paths = new float[9 * 9]; bool masked;
        /// <summary>A new one is on its way down where, close to a steep wall, no way is clear of the HUD's panels: they had better fade.</summary>
        public bool BehindPanels { get { if (masked) foreach (var b in bots) if (b.Falling && !b.Bounced && !b.Unplaced) return true; return false; } }

        /// <summary>
        /// It comes in from further off and falls toward the player, so it is in the picture nearly all the way
        /// down, and by the way on which the panels and the hand hide least of it. Where the sheep rises too
        /// steeply behind the landing place it falls straight.
        /// </summary>
        Vector2 ComingFrom(Vector2 land)
        {
            var cam = Player.Camera; if (cam == null) return default;
            var eye = cam.transform.position; var away = (land - new Vector2(eye.x, eye.z)).normalized; var right = cam.transform.right * 0.5f;
            float top = Sight(land.x, land.y);
            Vector2 From(int k) => away * (1.25f * (k / Sides.Length) - 3.75f) + new Vector2(away.y, -away.x) * Sides[k % Sides.Length];
            for (int k = 0; k < paths.Length; k++)
            {
                var from = From(k); float hidden = 0f, enters = -1f;
                for (int i = Along; i > 0; i--)
                {
                    float h = i * TopOfPath / Along; var p = OnPath(land, from, top, h); var v = cam.WorldToViewportPoint(p);
                    if (v.z < 1f || v.x < 0f || v.x > 1f || v.y < 0f || v.y > 1f) { hidden += 1.5f; continue; }
                    if (enters < 0f) enters = v.x;
                    hidden += (Cover.Over(p) ? 0.75f : 0f) + (Cover.Over(p - right) ? 0.375f : 0f) + (Cover.Over(p + right) ? 0.375f : 0f);
                }
                // It comes into the picture in the middle third or so, not behind the panels in the corners.
                paths[k] = hidden + (enters < 0f ? 3f : Mathf.Max(0f, Mathf.Abs(enters - 0.5f) - 0.17f) * 14f) + Mathf.Abs(Sides[k % Sides.Length]) * 0.04f - 0.03f * (k / Sides.Length);
                // Up against a steep wall most ways lead through it: those are no use, however open the picture is there.
                for (int i = 2; i <= 6; i += 2) { float h = i * 0.1f; var q = land + from * Swing(h); if (top + DropFrom * h < Sight(q.x, q.y) + 0.3f) { paths[k] = float.MaxValue; break; } }
            }
            for (int tries = 0; tries < 24; tries++)
            {
                int best = 0; for (int k = 1; k < paths.Length; k++) if (paths[k] < paths[best]) best = k;
                if (paths[best] == float.MaxValue) break;
                paths[best] = float.MaxValue;
                var from = From(best); bool clear = true;
                for (float h = 1f; h > 0.05f && clear; h -= 0.1f) { var q = land + from * Swing(h); clear = top + DropFrom * h > Sight(q.x, q.y) + Mathf.Min(0.5f, DropFrom * h * 0.4f); }
                for (float h = 1f; h > 0.3f && clear; h -= 0.3f) { var p = OnPath(land, from, top, h); clear = Clear(eye, p) && !PastHead(eye, p); }
                if (clear) { masked = Masked(cam, land, from, top); return from; }
            }
            masked = Masked(cam, land, default, top);
            return default;
        }

        const int Along = 7; const float TopOfPath = 0.7f; // looked at in so many places; above that it is out of most pictures

        /// <summary>How much of its way aside is left, this far up (0 to 1): it holds on over the middle of the picture and swings to its place at the end.</summary>
        static float Swing(float h) => Mathf.SmoothStep(0f, 1f, h / 0.4f);
        static Vector3 OnPath(Vector2 land, Vector2 from, float top, float h) { float s = Swing(h); return new Vector3(land.x + from.x * s, top + DropFrom * h + 0.2f, land.y + from.y * s); }

        /// <summary>For a good part of that way down it is in the picture, but behind a panel or the hand.</summary>
        bool Masked(Camera cam, Vector2 land, Vector2 from, float top)
        {
            int behind = 0;
            for (int i = 1; i <= Along; i++)
            {
                var p = OnPath(land, from, top, i * TopOfPath / Along); var v = cam.WorldToViewportPoint(p);
                if (v.z > 0f && v.x > 0f && v.x < 1f && v.y > 0f && v.y < 1f && Cover.Over(p)) behind++;
            }
            return behind >= 2;
        }

        /// <summary>Set once: the boxes round her head and her horns, which hide what is behind them.</summary>
        public Bounds[] Heads = System.Array.Empty<Bounds>();

        /// <summary>The line of sight goes through the head or a horn.</summary>
        bool PastHead(Vector3 eye, Vector3 at)
        {
            foreach (var box in Heads)
                for (int i = 1; i < 24; i++) { var q = Vector3.Lerp(eye, at, i / 24f); if (box.Contains(q) && Solids.Filled(q.x, q.z)) return true; }
            return false;
        }

        /// <summary>How far the wool round a bot's rim stands over the slope it lies on.</summary>
        float Rise(Vector2 p)
        {
            var n = SurfaceNormal(p); float top = Top(p), most = 0f;
            for (int k = 0; k < 8; k++)
            {
                float a = k * Mathf.PI / 4f; var d = new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * 0.5f;
                most = Mathf.Max(most, Top(p + d) - top + (n.x * d.x + n.z * d.y) / Mathf.Max(0.2f, n.y));
            }
            return Mathf.Min(most * n.y, 0.4f);
        }

        /// <summary>To its next patch. If the player can see that, it comes down in a small hop there, not out of nowhere.</summary>
        void Hop(Bot b, Vector2 player)
        {
            if (b.Fresh > 0f) { b.Seeks = true; b.Anchor = player; b.Idle = 0f; return; } // Seek finds it one; until then it goes on
            if (Settle(b, player)) HopDown(b);
        }

        void HopDown(Bot b)
        {
            if (!Shows(b.Pos, 0f, out var v) || v.z > 40f) return;
            b.Falling = b.Bounced = true; b.Wait = b.Speed = 0f; b.Up = 1.6f; b.From = default;
        }

        /// <summary>
        /// The player goes on shearing and walking while it falls: if its landing place is bare by now, or behind
        /// the hand, it looks for a better one and steers there from where it is in the air.
        /// </summary>
        void AimAgain(Bot b)
        {
            long start = Clock();
            b.Seeks |= Wool(b.Pos) < Enough || JustShorn(b.Pos) || Covered(b.Pos) >= b.Hidden + 0.15f;
            b.Raise = Rise(b.Pos);
            Sighting += Clock() - start;
        }

        /// <summary>One more frame of a new bot's way down. True while it is still in the air.</summary>
        bool Drop(Bot b, float dt)
        {
            if (!b.Falling) return false;
            if (b.Unplaced) return true;
            b.Wait -= dt;
            if (b.Root.gameObject.activeSelf != b.Wait <= 0f) b.Root.gameObject.SetActive(b.Wait <= 0f);
            if (b.Wait > 0f) return true;
            b.Speed -= DropPull * dt; if (!b.Bounced) b.Speed = Mathf.Max(b.Speed, -2.6f - 2f * b.Up); // brakes as it comes down, long enough to be seen
            b.Up += b.Speed * dt;
            if (!b.Bounced && b.Fresh > 0f && b.Up > 1f && !b.Seeks && (b.Aim -= dt) <= 0f) { b.Aim = 0.15f; AimAgain(b); }
            if (b.Up <= 0f)
            {
                b.Up = 0f;
                if (!b.Bounced) { b.Bounced = true; var at = new Vector3(b.Pos.x, Top(b.Pos), b.Pos.y); Puff(at, Mathf.Clamp((at - Player.Feet).magnitude / 6f, 1f, 3f)); Landed?.Invoke(at); }
                b.Speed *= -0.3f;
                if (b.Speed < 0.9f) { b.Falling = false; b.Idle = 0f; }
            }
            float top = Top(b.Pos) + b.Raise, h = b.Up / DropFrom;
            var spot = b.Pos + (b.Bounced ? default : b.From) * Swing(h);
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

        void Puff(Vector3 at, float big = 1f)
        {
            if (spray == null) return;
            for (int i = 0; i < 34; i++)
            {
                float a = i * Mathf.PI * 2f / 34f + Random.value * 0.3f;
                Throw(at + new Vector3(Mathf.Cos(a), 0.1f, Mathf.Sin(a)) * 0.5f, new Vector3(Mathf.Cos(a) * (1.2f + 1.6f * Random.value), 1.4f + 2f * Random.value, Mathf.Sin(a) * (1.2f + 1.6f * Random.value)) * Mathf.Sqrt(big), (0.14f + 0.16f * Random.value) * big, 0.9f + 0.6f * Random.value);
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

        bool InView(Vector3 at, float within, float up = 1.2f)
        {
            var cam = Player.Camera; if (cam == null) return false;
            var v = cam.WorldToViewportPoint(at + Vector3.up * 0.3f);
            if (v.z <= 0f || v.z > within || v.x < 0.02f || v.x > 0.98f || v.y < 0.02f || v.y > 0.98f) return false;
            // The lamp shows over the wool before the body does.
            return Clear(cam.transform.position, at + Vector3.up * up);
        }

        /// <summary>A good part of it is behind the hand, the tool or a panel, as last marked (a vehicle only while a bot is new).</summary>
        bool Behind(Transform bot)
        {
            if (!Cover.Fits(1.5f)) return false;
            long start = Clock();
            Cover.Look(Player.Camera); bool behind = Covered(bot.position, bot.right, bot.up, bot.forward) > 0.35f;
            Sighting += Clock() - start;
            return behind;
        }

        bool GoesBehind(Vector2 from, Vector2 to)
        {
            if (!Cover.Fits(1.5f)) return false;
            long start = Clock();
            bool goes = Covered(to) > 0.5f && Covered(from) < 0.5f;
            Sighting += Clock() - start;
            return goes;
        }

        /// <summary>For tests: marks what is held and looks for a place for the first bot, all at once, and leaves it where it is.</summary>
        public bool Rehearse()
        {
            seeker = bots[0]; ray = frames = 0; stage = Stage.Looking; following = knowsBlades = anyhow = refined = false; finer = 99; spots.Clear();
            Cover.Look(Player.Camera); Cover.Keep(-1f, long.MaxValue, Clock, Panels);
            while (stage < Stage.Found) Step(seeker);
            seeker = null;
            return stage == Stage.Found;
        }

        /// <summary>A new one that came down some way off or just outside the picture, in its first seconds there: worth pointing to even in plain view.</summary>
        public bool Arrived(out Vector3 at)
        {
            foreach (var b in bots)
            {
                at = b.Root.position;
                if (b.Fresh > FreshFor - 4f && !b.Unplaced && (!b.Falling || b.Bounced) && b.Root.gameObject.activeSelf && ((at - Player.Feet).sqrMagnitude > 64f || !InView(at, 45f, 0.35f))) return true;
            }
            at = default; return false;
        }

        /// <summary>For the pointer at the screen's edge or over the spot: the nearest bot, unless one can be seen already.</summary>
        public bool Lost(out Vector3 nearest)
        {
            nearest = default; float best = float.MaxValue;
            foreach (var b in bots)
            {
                if (!b.Root.gameObject.activeSelf) continue;
                if (InView(b.Root.position, 45f, b.Fresh > FreshFor - 15f ? 0.35f : 1.2f) && !Behind(b.Root)) return false; // of a new one more than its lamp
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
                bot.Seeks = bot.Unplaced = true;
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
            // Before the player's eyes if there is wool there, else anywhere round them.
            float yaw = Player.Yaw * Mathf.Deg2Rad;
            for (int tries = 0; tries < 72; tries++)
            {
                float r = (PatchRadius - 1f) * Mathf.Sqrt((float)bot.Rng.NextDouble()), a = yaw + ((float)bot.Rng.NextDouble() - 0.5f) * ViewCone * Mathf.Deg2Rad;
                bool ahead = tries < 24;
                if (ahead && r < 3f) continue;
                var p = player + (ahead ? new Vector2(Mathf.Sin(a), Mathf.Cos(a)) * r : OnCircle(bot, r));
                if (bot.Fresh > 0f && BehindVehicle(p)) continue; // rather out of the picture, where the marker points to it
                if (Land(bot, p, player)) return true;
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
            if (Wool(p) < Enough || Taken(bot, p) || !Heading(bot, p, home, out var dir)) return false;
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
                int run = Run(bot, p, home, d, seen);
                if (run > best) { best = run; dir = d; }
            }
            return best > 0;
        }

        /// <summary>How far that way is wool to drive into, 0 to 4; twice that if it is all to be seen.</summary>
        int Run(Bot bot, Vector2 p, Vector2 home, Vector2 d, bool seen)
        {
            int run = 0, middle = 0;
            while (run < 4)
            {
                var q = p + d * (Feeler * (run + 1));
                if ((q - home).sqrMagnitude > bot.Radius * bot.Radius || Wool(q) < Enough || seen && run < 2 && !Shows(q, 0.04f, out _, 0.35f)) break;
                run++;
                if (seen && !Cover.Over(new Vector3(q.x, Sight(q.x, q.y) + 0.2f, q.y))) middle++; // clear of the hand and the panels, for choice
            }
            return run + middle;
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
            NoteShears();
            Seek();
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
                if (!outOfPatch && b.Fresh > 0f && b.Turning <= 0f && Shows(b.Pos, 0f, out _, 0.35f)) outOfPatch = !Shows(ahead, 0.04f, out _, 0.35f) || GoesBehind(b.Pos, ahead);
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
                    if (b.Idle < 0.9f && b.Fresh < FreshFor - 1f) Spray(b, dt); // the slowest take 0.7 s from cut to cut
                }
                var aside = GivesWay(b) * dt;
                if (aside != Vector2.zero && !Solids.Blocked(b.Pos + aside, 0.6f)) { b.Pos += aside; if (b.Turning <= 0f) b.Uncut += aside.magnitude; } // and shears what it slides over
                float ground = SheepShape.Skin(b.Pos.x, b.Pos.y) + Field.WoolDepthAnywhere(b.Pos.x, b.Pos.y);
                b.Raise = Mathf.Max(0f, b.Raise - 0.15f * dt); ground += b.Raise; // eats its way down into it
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

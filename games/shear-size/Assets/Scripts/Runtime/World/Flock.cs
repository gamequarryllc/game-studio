using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>
    /// The ordinary ewes round the sleeping giant, in loose groups. They graze head down, take a
    /// step to fresh grass, stroll to a new spot, look up when you come and walk off when you come
    /// too close. A walk is a sheep's own four beats (left hind, left fore, right hind, right fore):
    /// every foot is put down on a spot of ground and stays there, to the millimetre, until its turn
    /// to lift, and the legs are solved between that spot and the body (EweRig). The clock of the
    /// stride runs with the distance walked, so nothing can slide.
    /// Everything is worked out in Create from one seed, so a still shows it at once. No allocations after.
    /// </summary>
    public sealed class Flock : MonoBehaviour
    {
        // Groups: centre x, z, how far they spread, how many. Near the camp (clear of the lorry), on the
        // pasture under the larch, in the field over the fence (z = 74), and on the open pasture beyond the giant's back.
        static readonly Vector4[] Groups =
        {
            new Vector4(148f, 34f, 4.5f, 4f), new Vector4(161f, 15f, 6f, 4f), new Vector4(150f, 97f, 6.5f, 4f), new Vector4(30f, -86f, 5.5f, 3f),
        };
        const float Roam = 4f, Leash = 15f;                       // how far a group's middle drifts, and how far a ewe is ever chased from home
        const float WalkSpeed = 0.88f, StepSpeed = 0.42f, FleeSpeed = 1.15f, TrotSpeed = 1.95f;
        public const float NoticeAt = 7f, FleeAt = 2.5f, Radius = 0.29f; // of the player, metres; and half her width
        const float FarFrom = 22f;                                // where the light model takes over
        static readonly Vector2 Camp = new Vector2(122f, 53f);
        const float CampRadius = 11f;

        enum Act { Graze, Step, Walk, Look, Watch, Flee, Back }

        struct Foot
        {
            public Vector3 Spot, From;  // where the toe stands (or will), and where it left
            public float Yaw, FromYaw;  // which way the hoof points
            public float Swing;         // 0..1 through the air; below 0 it stands
            public float Tilt;          // the slope under it, fore and aft
        }

        sealed class Group { public Vector2 Home, Centre; public float Spread, Timer; public int First, Count; }

        sealed class Ewe
        {
            public Transform Root; public EweRig Rig; public Solids.Mover Mover; public Group Group;
            public Act Act; public bool Trots, Scripted;
            public float Size, Timer, Behind, Stuck, Probe, Aside, Wary, Due; public bool Fresh;
            // Going along: metres, metres a second, degrees.
            public Vector2 At, Goal; public float Yaw, Speed, Want, Rate, Heading;
            public float Clock, Trot;                       // the stride, 0..1; how much it is a trot
            public readonly Foot[] Feet = new Foot[4];
            // The trunk on the ground.
            public float Ground, Pitch, Roll, PitchVel, RollVel, GroundVel;
            // Head: 0 up .. 1 at the grass, and where it looks.
            public float Low, LowVel, Up, UpVel, Look, LookVel, LookTo, Bend = 60f, Sweep, SweepTimer, Age, Bite;
            public float EarTimer, Ear, TailTimer, Tail; public int EarSide;
        }

        Ewe[] ewes;
        Group[] groups;
        System.Random rng;
        Vector2? you; // where the player stands
        Transform cam;
        EweRig.Shape shape;
        Material material, plain; // plain: without the two layers of loose wool, which nobody can see past 13 m
        MaterialPropertyBlock tint;
        static readonly int ToneId = Shader.PropertyToID("_Tone");

        public int Count => ewes.Length;
        public Vector2 Position(int i) => ewes[i].At;
        public float Speed(int i) => ewes[i].Speed;
        public bool Planted(int i, int leg) => ewes[i].Feet[leg].Swing < 0f;
        public Vector3 Toe(int i, int leg) => ewes[i].Rig.Toe(leg);
        public Vector3 Muzzle(int i) => ewes[i].Rig.Muzzle;
        public Vector2 Home(int i) => ewes[i].Group.Home;
        public Solids.Mover Mover(int i) => ewes[i].Mover;

        /// <summary>The flock, grazing. `camera` is the player's eye; without one nobody is watched.</summary>
        public static Flock Create(Transform parent, Transform camera)
        {
            var f = New(parent, camera);
            f.Populate();
            return f;
        }

        static Flock New(Transform parent, Transform camera)
        {
            var go = new GameObject("Flock");
            go.transform.SetParent(parent, false);
            var f = go.AddComponent<Flock>();
            f.cam = camera; f.rng = new System.Random(20261222); f.tint = new MaterialPropertyBlock();
            f.shape = EweRig.Shape.Load(); f.material = Resources.Load<Material>("Materials/Ewe");
            f.plain = new Material(f.material) { name = "Ewe plain", hideFlags = HideFlags.DontSave };
            f.plain.SetShaderPassEnabled("UniversalForwardOnly", false); f.plain.SetShaderPassEnabled("SRPDefaultUnlit", false);
            f.ewes = new Ewe[0]; f.groups = new Group[0];
            return f;
        }

        float Rnd(float lo, float hi) => lo + (hi - lo) * (float)rng.NextDouble();
        static Vector2 Way(float yaw) => new Vector2(Mathf.Sin(yaw * Mathf.Deg2Rad), Mathf.Cos(yaw * Mathf.Deg2Rad));
        static float YawOf(Vector2 v) => Mathf.Atan2(v.x, v.y) * Mathf.Rad2Deg;

        void Populate()
        {
            if (shape == null) return;
            int total = 0;
            foreach (var g in Groups) total += (int)g.w;
            var made = new Ewe[total]; groups = new Group[Groups.Length]; int k = 0;
            for (int g = 0; g < Groups.Length; g++)
            {
                var home = new Vector2(Groups[g].x, Groups[g].y);
                var group = groups[g] = new Group { Home = home, Centre = home, Spread = Groups[g].z, First = k, Count = (int)Groups[g].w, Timer = Rnd(30f, 80f) };
                for (int i = 0; i < group.Count; i++, k++)
                {
                    var e = New(k, group);
                    ewes = made; made[k] = e; // so far placed, for the room between them
                    for (int tries = 0; tries < 60; tries++)
                    {
                        float a = Rnd(0f, Mathf.PI * 2f), r = group.Spread * Mathf.Sqrt(Rnd(0.05f, 0.75f));
                        e.At = home + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
                        if (Open(e, e.At) && RoomAt(e, e.At) > 2.3f) break;
                    }
                    e.Yaw = e.Heading = Rnd(0f, 360f);
                    // Most graze; one in each group has her head up, one is strolling.
                    if (i == 1) { e.Act = Act.Look; e.LookTo = Rnd(-40f, 40f); e.Timer = Rnd(4f, 9f); }
                    else if (i == 2) Stroll(e);
                    else { e.Act = Act.Graze; e.Timer = Rnd(6f, 18f); }
                    e.Low = e.Act == Act.Graze ? 1f : 0f; e.Up = e.Act == Act.Look ? 1f : 0f;
                    Stand(e);
                    Block(e);
                }
            }
            // A few seconds of life, so that walkers are in their stride and nobody stands like a toy.
            for (int i = 0; i < 100; i++) Step(0.04f, null, 0f);
            Draw(null);
        }

        Ewe New(int index, Group group)
        {
            var e = new Ewe { Group = group, Size = Rnd(0.94f, 1.06f), Age = Rnd(0f, 60f), EarTimer = Rnd(0.5f, 5f), TailTimer = Rnd(1f, 9f), Clock = Rnd(0f, 1f) };
            e.Root = new GameObject("Ewe" + (index + 1)).transform;
            e.Root.SetParent(transform, false);
            e.Root.localScale = Vector3.one * e.Size;
            e.Rig = new EweRig(shape, e.Root, material, plain);
            float shade = Rnd(-1f, 1f); tint.SetFloat(ToneId, shade * Mathf.Abs(shade)); // most much alike, a few greyer or creamier
            e.Rig.NearSkin.SetPropertyBlock(tint); e.Rig.MidSkin.SetPropertyBlock(tint); e.Rig.FarSkin.SetPropertyBlock(tint);
            // The light model from FarFrom on: the engine wants that as a share of the picture's height, here at the usual view (and the loose wool at the widest).
            var lod = e.Root.gameObject.AddComponent<LODGroup>();
            lod.localReferencePoint = new Vector3(0f, 0.5f, 0f); lod.size = 1.6f;
            float Share(float from, float view) => Mathf.Clamp(1.6f / (2f * from * Mathf.Tan(view * 0.5f * Mathf.Deg2Rad)) * QualitySettings.lodBias, 0.001f, 0.9f);
            lod.SetLODs(new[] { new LOD(Share(13f, 70f), new Renderer[] { e.Rig.NearSkin }), new LOD(Share(FarFrom, 55f), new Renderer[] { e.Rig.MidSkin }), new LOD(0f, new Renderer[] { e.Rig.FarSkin }) });
            e.Mover = new Solids.Mover { Radius = Radius * e.Size };
            Solids.Movers.Add(e.Mover);
            return e;
        }

        void OnDestroy()
        {
            foreach (var e in ewes) if (e != null) Solids.Movers.Remove(e.Mover);
            if (plain != null) { if (Application.isPlaying) Destroy(plain); else DestroyImmediate(plain); }
            if (shape == null) return;
            if (Application.isPlaying) { Destroy(shape.Near); Destroy(shape.Far); } else { DestroyImmediate(shape.Near); DestroyImmediate(shape.Far); }
        }

        // ---------------------------------------------------------------- where a ewe may go

        /// <summary>Dry, open ground inside the farm, clear of the giant, the camp and anything solid, and not too far from home.</summary>
        static bool Open(Ewe e, Vector2 p)
        {
            if ((p - e.Group.Home).sqrMagnitude > Leash * Leash || (p - Camp).sqrMagnitude < CampRadius * CampRadius) return false;
            if (Wet(p) || SheepShape.OriginalWool(p.x, p.y) > 0f || HeadGround.Distance(p.x, p.y, out _) < 1f) return false;
            if (Land.FromLane(p.x, p.y) < 2.6f) return false; // the lorries
            return Land.Inside(p.x, p.y, out float edge, out _) && edge > 1.4f && !Solids.Blocked(p, 0.55f, e.Mover);
        }

        /// <summary>Where she does not set foot whatever happens: water, and further into the camp.</summary>
        static bool Barred(Ewe e, Vector2 p)
        {
            float camp = (p - Camp).sqrMagnitude;
            return Land.Water(p.x, p.y) > 0f || (camp < (CampRadius - 0.8f) * (CampRadius - 0.8f) && camp < (e.At - Camp).sqrMagnitude);
        }

        /// <summary>Water here or within a step of here.</summary>
        static bool Wet(Vector2 p) => Land.Water(p.x, p.y) > 0f || Land.Water(p.x + 1f, p.y) > 0f || Land.Water(p.x - 1f, p.y) > 0f || Land.Water(p.x, p.y + 1f) > 0f || Land.Water(p.x, p.y - 1f) > 0f;

        /// <summary>Metres from a spot to the nearest other ewe of the group (her body, not her middle).</summary>
        float RoomAt(Ewe e, Vector2 p)
        {
            float best = 99f; var g = e.Group;
            for (int i = g.First; i < g.First + g.Count && i < ewes.Length; i++)
            {
                var o = ewes[i];
                if (o == null || o == e) continue;
                Vector2 way = o.Mover.B - o.Mover.A, q = p - o.Mover.A;
                best = Mathf.Min(best, (q - way * Mathf.Clamp01(Vector2.Dot(q, way) / Mathf.Max(way.sqrMagnitude, 1e-4f))).magnitude);
            }
            return best;
        }

        /// <summary>Metres of air between her capsule and the nearest other one, or you; below 0 they touch.</summary>
        float Between(Ewe e)
        {
            Vector2 a = e.Mover.A, b = e.Mover.B; float best = you.HasValue ? Off(you.Value, a, b) - e.Mover.Radius - Play.PlayerController.Radius : 99f;
            foreach (var o in ewes)
            {
                if (o == null || o == e || (o.At - e.At).sqrMagnitude > 9f) continue;
                Vector2 c = o.Mover.A, d = o.Mover.B;
                float near = Mathf.Min(Mathf.Min(Off(a, c, d), Off(b, c, d)), Mathf.Min(Off(c, a, b), Off(d, a, b)));
                if (Side(a, b, c) * Side(a, b, d) < 0f && Side(c, d, a) * Side(c, d, b) < 0f) near = 0f; // crossed
                best = Mathf.Min(best, near - e.Mover.Radius - o.Mover.Radius);
            }
            return best;
        }
        static float Off(Vector2 p, Vector2 a, Vector2 b) { Vector2 way = b - a, q = p - a; return (q - way * Mathf.Clamp01(Vector2.Dot(q, way) / Mathf.Max(way.sqrMagnitude, 1e-4f))).magnitude; }
        static float Side(Vector2 a, Vector2 b, Vector2 p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

        /// <summary>Is she alongside another and coming closer?</summary>
        bool Brushing(Ewe e, float sign) { float room = RoomAt(e, e.At); return room < 1.05f && RoomAt(e, e.At + Way(e.Yaw) * (0.3f * sign)) < room; }

        /// <summary>Her capsule, for the player and the others to walk round.</summary>
        static void Block(Ewe e)
        {
            var way = Way(e.Yaw) * (0.36f * e.Size);
            e.Mover.A = e.At - way; e.Mover.B = e.At + way * 1.15f;
        }

        // ---------------------------------------------------------------- what she does

        void Graze(Ewe e) { e.Act = Act.Graze; e.Timer = RoomAt(e, e.At) < 1.4f ? Rnd(1f, 3f) : Rnd(5f, 20f); e.SweepTimer = 0f; } // too close to a neighbour, she soon moves on

        /// <summary>Off to a new spot near the group, neither too close to a neighbour nor straight behind her.</summary>
        void Stroll(Ewe e)
        {
            var g = e.Group; float best = float.MaxValue; bool found = false;
            for (int i = 0; i < 10; i++)
            {
                float a = Rnd(0f, Mathf.PI * 2f), r = g.Spread * Mathf.Sqrt(Rnd(0f, 1f));
                var p = g.Centre + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r; var way = p - e.At; float far = way.magnitude;
                if (far < 1.8f || !Open(e, p)) continue;
                float room = RoomAt(e, p); // 1.5 to 4 m from the next ewe
                float cost = Mathf.Abs(far - 4f) * 0.25f + Mathf.Abs(Mathf.DeltaAngle(e.Yaw, YawOf(way))) / 90f + Mathf.Max(0f, 2.5f - room) * 4f + Mathf.Max(0f, room - 3.6f);
                if (cost < best) { best = cost; e.Goal = p; found = true; }
            }
            if (!found) { Graze(e); return; }
            e.Act = Act.Walk; e.Timer = 30f; e.Probe = 0f;
            // One that has been left behind trots to catch up.
            e.Trots = (e.Goal - e.At).magnitude > 4.5f && ((e.At - g.Centre).magnitude > g.Spread * 1.15f || rng.NextDouble() < 0.12);
        }

        void Think(Ewe e)
        {
            float roll = (float)rng.NextDouble();
            if (e.Act == Act.Graze)
            {
                bool strayed = (e.At - e.Group.Centre).magnitude > e.Group.Spread * 1.3f || RoomAt(e, e.At) < 1.4f;
                if (strayed || roll < 0.40f) Stroll(e);
                else if (roll < 0.58f) { e.Act = Act.Look; e.LookTo = Rnd(-45f, 45f); e.Timer = Rnd(2.5f, 6f); }
                else Graze(e);
            }
            else if (e.Act == Act.Look && roll < 0.25f) Stroll(e);
            else Graze(e);
        }

        /// <summary>The player: the two nearest in a group look up, and whoever is too close goes.</summary>
        void Mind(Ewe e, Vector2 player, float dt)
        {
            var away = e.At - player; float far = away.magnitude;
            e.Wary = Mathf.Max(0f, e.Wary - dt);
            if (e.Act == Act.Flee)
            {
                e.Trots = far < 1.7f || (e.Trots && far < 3f);
                if (far > 5.5f || e.Timer <= 0f) { e.Act = Act.Watch; e.Timer = Rnd(2f, 5f); }
                else e.Goal = e.At + (away / Mathf.Max(far, 0.01f) + (e.Group.Centre - e.At) * 0.06f + Shy(e)).normalized * 4f;
                return;
            }
            if (far < FleeAt && e.Act != Act.Back) { e.Act = Act.Flee; e.Timer = 8f; e.Probe = 0f; return; }
            if (far < NoticeAt && e.Wary <= 0f && (e.Act == Act.Graze || e.Act == Act.Look || (e.Act == Act.Walk && far < 4f)))
            {
                int nearer = 0; var g = e.Group;
                for (int i = g.First; i < g.First + g.Count; i++) if (ewes[i] != e && (ewes[i].At - player).sqrMagnitude < far * far) nearer++;
                if (nearer < 2) { e.Act = Act.Watch; e.Timer = Rnd(5f, 10f); }
            }
            // She gets used to someone who only stands there.
            if (e.Act == Act.Watch && (e.Timer <= 0f || far > NoticeAt + 1f)) { e.Wary = far > NoticeAt ? 1f : Rnd(8f, 16f); Graze(e); }
        }

        /// <summary>Away from the others, the harder the nearer they are: a frightened group spreads instead of bunching.</summary>
        Vector2 Shy(Ewe e)
        {
            var sum = Vector2.zero; var g = e.Group;
            for (int i = g.First; i < g.First + g.Count; i++)
            {
                var d = e.At - ewes[i].At; float far = d.magnitude;
                if (ewes[i] != e && far < 2.6f) sum += d / Mathf.Max(far, 0.1f) * (2.6f - far) * 0.6f;
            }
            return sum;
        }

        // Headings to try when the straight one is not free, nearest first.
        static readonly float[] Tries = { 0f, 25f, -25f, 50f, -50f, 80f, -80f, 115f, -115f, 160f, -160f };

        /// <summary>Which way to walk: to the goal, or as near to that as is free for the next two metres.</summary>
        bool Steer(Ewe e, Vector2? player)
        {
            float ideal = YawOf(e.Goal - e.At), best = float.MinValue; bool found = false; float first = e.Aside >= 0f ? 1f : -1f;
            for (int i = 0; i < Tries.Length; i++)
            {
                float yaw = ideal + Tries[i] * first; var way = Way(yaw);
                float score = Mathf.Cos(Tries[i] * Mathf.Deg2Rad) + 0.35f * Mathf.Cos(Mathf.DeltaAngle(yaw, e.Yaw) * Mathf.Deg2Rad);
                if (score <= best) continue;
                Vector2 one = e.At + way * 1.1f, two = e.At + way * 2f;
                float room = Mathf.Min(RoomAt(e, one), RoomAt(e, two));
                score -= Mathf.Max(0f, 1.9f - room) * 1.2f; // rather round the others with room to spare than close by
                if (score <= best || room < 1f || !Open(e, one) || !Open(e, two)) continue;
                if (player.HasValue && Mathf.Min((one - player.Value).magnitude, (two - player.Value).magnitude) < 1.2f) continue;
                best = score; e.Heading = yaw; found = true;
                if (i == 0 && room > 1.9f) break;
            }
            return found;
        }

        void Decide(Ewe e, Vector2? player, float dt)
        {
            e.Timer -= dt;
            if (player.HasValue) Mind(e, player.Value, dt);
            else if (e.Act == Act.Watch || e.Act == Act.Flee) Graze(e);

            switch (e.Act)
            {
                case Act.Graze:
                    e.Want = 0f;
                    if (e.Timer <= 0f) { Think(e); break; }
                    // One step on to fresh grass, head still down.
                    if (e.Age > e.Bite)
                    {
                        e.Bite = e.Age + Rnd(3.5f, 8f); float yaw = e.Yaw + Rnd(-16f, 16f); var to = e.At + Way(yaw) * Rnd(0.35f, 0.6f);
                        if (Open(e, to + Way(yaw) * 0.5f) && RoomAt(e, to + Way(yaw) * 0.6f) > 0.7f) { e.Act = Act.Step; e.Goal = to; e.Heading = yaw; e.Behind = e.Timer; e.Timer = 4f; }
                    }
                    break;
                case Act.Step:
                case Act.Walk:
                case Act.Flee:
                    var way = e.Goal - e.At; float left = way.magnitude;
                    bool step = e.Act == Act.Step;
                    if (e.Act != Act.Flee && (left < (step ? 0.10f : 0.35f) || Vector2.Dot(way, Way(e.Yaw)) < 0f && left < 0.9f || e.Timer <= 0f))
                    {
                        e.Want = 0f; Graze(e); if (step) e.Timer = Mathf.Max(1f, e.Behind); break;
                    }
                    e.Want = step ? StepSpeed : e.Trots ? TrotSpeed : e.Act == Act.Flee ? FleeSpeed : WalkSpeed;
                    if (e.Act != Act.Flee) e.Want = Mathf.Min(e.Want, Mathf.Sqrt(2f * 0.4f * left) + 0.08f); // easing in
                    if (Brushing(e, 1f)) { e.Want = 0f; e.Stuck += dt; if (step) { Graze(e); break; } }
                    if (step) break;
                    e.Probe -= dt;
                    if (e.Probe <= 0f)
                    {
                        e.Probe = 0.22f;
                        if (Steer(e, player)) e.Stuck = Mathf.Max(0f, e.Stuck - 0.1f); else { e.Want = 0f; e.Stuck += 0.5f; }
                    }
                    // Another ewe or a wall right before her nose.
                    var nose = e.At + Way(e.Yaw) * (0.85f + 0.25f * e.Speed);
                    if (RoomAt(e, nose) < 0.5f || Solids.Blocked(nose, 0.16f, e.Mover)) { e.Want = 0f; e.Stuck += dt; }
                    if (e.Stuck > 0.9f) { e.Stuck = 0f; e.Act = Act.Back; e.Timer = Rnd(1.2f, 2.2f); }
                    break;
                case Act.Back: // hemmed in: a few steps back, turning to where there is room
                    e.Want = Brushing(e, -1f) ? 0f : -0.32f;
                    if (e.Timer <= 0f) { e.Want = 0f; Stroll(e); }
                    break;
                default:
                    e.Want = 0f;
                    if (e.Act == Act.Watch && player.HasValue) e.LookTo = Mathf.Clamp(Mathf.DeltaAngle(e.Yaw, YawOf(player.Value - e.At)), -75f, 75f);
                    else if (e.Timer <= 0f) Think(e);
                    break;
            }
        }

        // ---------------------------------------------------------------- how she moves

        /// <summary>The share of a stride a foot is on the ground, and the metres one stride covers.</summary>
        static float Ground(float speed, float trot) => Mathf.Lerp(Mathf.Lerp(0.70f, 0.62f, speed / 0.9f), 0.47f, trot);
        static float Stride(float speed) => speed < 1f ? 0.36f + 0.52f * speed : 0.88f + 0.26f * (speed - 1f);
        /// <summary>When in the stride each foot comes down: left hind, left fore, right hind, right fore; in a trot, diagonal pairs.</summary>
        static float Beat(int leg, float trot) => leg == EweRig.LH ? 0f : leg == EweRig.RH ? 0.5f : leg == EweRig.LF ? Mathf.Lerp(0.25f, 0.5f, trot) : Mathf.Lerp(0.75f, 1f, trot);

        void Go(Ewe e, float dt)
        {
            float speed = Mathf.Abs(e.Speed);
            float push = e.Act == Act.Flee ? 1.7f : 0.7f;
            e.Speed = Mathf.MoveTowards(e.Speed, e.Want, dt * (Mathf.Abs(e.Want) > speed ? push : 0.85f));
            // She turns only by walking a curve, and never tighter than she can step.
            float tight = e.Act == Act.Flee ? 0.7f : e.Act == Act.Back ? 0.45f : 0.85f, most = Mathf.Min(Mathf.Abs(e.Speed) / tight * Mathf.Rad2Deg, e.Act == Act.Flee ? 85f : 48f);
            float turn = Mathf.Clamp(Mathf.DeltaAngle(e.Yaw, e.Heading) * 1.7f, -most, most);
            e.Rate = Mathf.MoveTowards(e.Rate, turn, dt * 190f); e.Rate = Mathf.Clamp(e.Rate, -most, most);
            e.Yaw += e.Rate * dt;
            e.Aside = Mathf.MoveTowards(e.Aside, Mathf.Sign(e.Rate), dt);
            if (Mathf.Abs(e.Speed) > 1e-4f)
            {
                var to = e.At + Way(e.Yaw) * (e.Speed * dt);
                if (!e.Scripted)
                {
                    // The last word: whatever she meant to do, she does not go into water or through things.
                    var got = Barred(e, to) ? e.At : Solids.Move(e.At, to, 0.42f * e.Size, e.Mover);
                    if ((got - to).magnitude > 0.4f * (to - e.At).magnitude) { e.Speed = Mathf.MoveTowards(e.Speed, 0f, dt * 4f); e.Stuck += dt; }
                    if ((got - e.At).magnitude > 1.5f * (to - e.At).magnitude) got = e.At + (got - e.At).normalized * (to - e.At).magnitude; // pushed, but no faster than she walks
                    to = Barred(e, got) ? e.At : got;
                    // Nor does any part of her go further into another ewe or you, nose, rump or turning flank.
                    var old = e.At; float yaw = e.Yaw, room = Between(e);
                    e.At = to; Block(e);
                    float now = Between(e);
                    if (now < 0f && now < room) { e.At = to = old; e.Yaw = yaw - e.Rate * dt; e.Speed = Mathf.MoveTowards(e.Speed, 0f, dt * 6f); e.Rate = 0f; e.Stuck += dt * 2f; }
                }
                e.At = to; Block(e);
            }
            Walk(e, dt);
        }

        Vector3 Under(Ewe e, int leg, Vector2 at, float yaw)
        {
            var r = e.Rig.Rest(leg); float narrow = 1f - 0.22f * Mathf.Clamp01(Mathf.Abs(e.Speed) / WalkSpeed); // walking, the feet come in under her
            Vector2 ahead = Way(yaw), right = new Vector2(ahead.y, -ahead.x), p = at + (ahead * (r.z + (leg < EweRig.RH ? 0.015f : 0f)) + right * (r.x * narrow)) * e.Size;
            return new Vector3(p.x, Land.Height(p.x, p.y), p.y);
        }

        static float Slope(Vector3 p, float yaw)
        {
            var w = Way(yaw) * 0.12f;
            return Mathf.Atan2(Land.Height(p.x - w.x, p.z - w.y) - Land.Height(p.x + w.x, p.z + w.y), 0.24f) * Mathf.Rad2Deg;
        }

        /// <summary>The footfalls. A standing foot is not touched; a lifted one flies to where the body will want it.</summary>
        void Walk(Ewe e, float dt)
        {
            float speed = Mathf.Abs(e.Speed), ground = Ground(speed, e.Trot), rate = speed / (Stride(speed) * e.Size);
            e.Trot = Mathf.MoveTowards(e.Trot, speed > 1.4f ? 1f : 0f, dt * 2.5f);
            bool busy = speed > 0.06f;
            for (int l = 0; l < 4; l++) busy |= e.Feet[l].Swing >= 0f || Astray(e, l);
            // A lifted foot always comes down, and a stopping ewe squares up; in a tight turn she takes
            // quicker, shorter steps, so that no foot is left standing far out to the side.
            if (busy) rate = Mathf.Max(rate, Mathf.Max(0.62f, Mathf.Abs(e.Rate) * ground / 26f));
            else rate = 0f;
            e.Clock = Mathf.Repeat(e.Clock + rate * dt, 1f);
            for (int l = 0; l < 4; l++)
            {
                ref var f = ref e.Feet[l];
                float u = Mathf.Repeat(e.Clock - Beat(l, e.Trot), 1f);
                if (f.Swing < 0f)
                {
                    if (rate <= 0f || u < ground || u > 0.5f + 0.5f * ground || (speed < 0.12f && !Astray(e, l))) continue;
                    f.Swing = 0f; f.From = f.Spot; f.FromYaw = f.Yaw;
                }
                float s = u < ground - 0.02f ? 1f : Mathf.Clamp01((u - ground) / (1f - ground));
                f.Swing = Mathf.Max(f.Swing, s);
                // Where the body will be when this foot is halfway through its time on the ground.
                float ahead = ((1f - f.Swing) * (1f - ground) + ground * 0.5f) / Mathf.Max(rate, 0.3f), yaw = e.Yaw + e.Rate * ahead;
                f.Spot = Under(e, l, e.At + Way(e.Yaw + e.Rate * ahead * 0.5f) * (e.Speed * ahead), yaw); f.Yaw = yaw;
                if (f.Swing < 1f) continue;
                f.Swing = -1f; f.Tilt = Slope(f.Spot, f.Yaw);
            }
        }

        bool Astray(Ewe e, int l)
        {
            var d = e.Feet[l].Spot - Under(e, l, e.At, e.Yaw);
            return d.x * d.x + d.z * d.z > 0.075f * 0.075f;
        }

        /// <summary>Four feet under her, none quite square.</summary>
        void Stand(Ewe e)
        {
            for (int l = 0; l < 4; l++)
            {
                var p = Under(e, l, e.At + Way(e.Yaw) * Rnd(-0.06f, 0.06f), e.Yaw);
                e.Feet[l] = new Foot { Spot = p, From = p, Yaw = e.Yaw, FromYaw = e.Yaw, Swing = -1f, Tilt = Slope(p, e.Yaw) };
            }
            Settle(e, out e.Ground, out e.Pitch, out e.Roll);
        }

        /// <summary>The ground under her trunk: how high, and its tilt, which she takes on in part.</summary>
        static void Settle(Ewe e, out float height, out float pitch, out float roll)
        {
            Vector2 w = Way(e.Yaw), s = new Vector2(w.y, -w.x) * 0.12f; w *= 0.32f;
            float fore = Land.Height(e.At.x + w.x, e.At.y + w.y), hind = Land.Height(e.At.x - w.x, e.At.y - w.y);
            float right = Land.Height(e.At.x + s.x, e.At.y + s.y), left = Land.Height(e.At.x - s.x, e.At.y - s.y);
            height = (fore + hind) * 0.5f; pitch = Mathf.Atan2(hind - fore, 0.64f) * Mathf.Rad2Deg; roll = Mathf.Atan2(right - left, 0.24f) * Mathf.Rad2Deg * 0.45f;
        }

        void Nod(Ewe e, float dt)
        {
            e.Age += dt;
            bool down = e.Act == Act.Graze || e.Act == Act.Step, alert = e.Act == Act.Watch || e.Act == Act.Look || e.Act == Act.Flee;
            e.Low = Mathf.SmoothDamp(e.Low, down ? 1f : 0f, ref e.LowVel, alert ? 0.28f : 0.5f, 10f, dt);
            e.Up = Mathf.SmoothDamp(e.Up, alert ? 1f : 0f, ref e.UpVel, 0.35f, 10f, dt);
            float to = 0f;
            if (down)
            {
                // The muzzle works along the sward from bite to bite.
                if ((e.SweepTimer -= dt) <= 0f) { e.SweepTimer = Rnd(0.7f, 2.2f); e.Sweep = Rnd(-20f, 20f); }
                to = e.Sweep;
            }
            else if (alert && e.Act != Act.Flee) to = e.LookTo;
            else to = Mathf.Clamp(e.Rate * 0.55f, -24f, 24f); // she looks into the turn
            e.Look = Mathf.SmoothDamp(e.Look, to, ref e.LookVel, down ? 0.35f : 0.25f, 240f, dt);

            if ((e.EarTimer -= dt) <= 0f) { e.EarTimer = Rnd(1.5f, 7f); e.Ear = 0.32f; e.EarSide = rng.Next(3); }
            e.Ear = Mathf.Max(0f, e.Ear - dt);
            if ((e.TailTimer -= dt) <= 0f) { e.TailTimer = Rnd(5f, 18f); e.Tail = Rnd(0.6f, 1.3f); }
            e.Tail = Mathf.Max(0f, e.Tail - dt);

            Settle(e, out float height, out float pitch, out float roll);
            e.Ground = Mathf.SmoothDamp(e.Ground, height, ref e.GroundVel, 0.10f, 20f, dt);
            e.Pitch = Mathf.SmoothDamp(e.Pitch, pitch, ref e.PitchVel, 0.18f, 200f, dt); e.Roll = Mathf.SmoothDamp(e.Roll, roll, ref e.RollVel, 0.18f, 200f, dt);
        }

        // ---------------------------------------------------------------- the pose

        readonly Vector3[] toes = new Vector3[4];
        readonly Quaternion[] points = new Quaternion[4];
        readonly float[] tips = new float[4], folds = new float[4];

        /// <summary>From what she is doing to the angle of every bone.</summary>
        void Pose(Ewe e)
        {
            float speed = Mathf.Abs(e.Speed), going = Mathf.Clamp01(speed / 0.5f), beat = e.Clock * 2f * Mathf.PI;
            e.Root.SetPositionAndRotation(new Vector3(e.At.x, e.Ground, e.At.y), Quaternion.Euler(0f, e.Yaw, 0f));

            // Twice a stride the trunk rises over the standing legs, and it rolls a little from side to side.
            float bob = -Mathf.Cos(beat * 2f + (e.Trot > 0.5f ? 0.4f : 1.2f)) * Mathf.Lerp(0.008f, 0.016f, e.Trot) * going;
            float sink = Mathf.Lerp(0.010f, 0.030f, e.Trot) * going;
            float pitch = e.Pitch + Mathf.Sin(beat * 2f) * 0.7f * going, roll = e.Roll + Mathf.Sin(beat + 0.6f) * 1.5f * going;
            var body = Quaternion.Euler(pitch, 0f, roll); var unbody = Quaternion.Inverse(body);
            float drop = 0f;
            for (int l = 0; l < 4; l++)
            {
                ref var f = ref e.Feet[l]; Vector3 at = f.Spot; float yaw = f.Yaw, tilt = f.Tilt; tips[l] = 0f; folds[l] = 0f;
                bool fore = l < EweRig.RH;
                if (f.Swing >= 0f)
                {
                    // Off the toe, quickly up and forward, and down again flat with the foot already slowing.
                    float s = f.Swing, along = s * s * (3f - 2f * s), up = Mathf.Sin(Mathf.PI * Mathf.Pow(s, 0.8f)), live = Mathf.Clamp01((f.Spot - f.From).magnitude / 0.35f);
                    at = Vector3.Lerp(f.From, f.Spot, along); at.y += up * up * Mathf.Lerp(0.03f, fore ? 0.085f : 0.07f, live);
                    yaw = Mathf.LerpAngle(f.FromYaw, f.Yaw, along); tilt = Mathf.Lerp(tilt, 0f, s);
                    tips[l] = live * (Mathf.Lerp(30f, 0f, s * 1.6f) + 40f * Mathf.Sin(Mathf.PI * Mathf.Clamp01(s * 1.45f)) - 9f * Mathf.Sin(Mathf.PI * Mathf.Clamp01((s - 0.62f) / 0.38f)));
                    folds[l] = (fore ? 66f : 0f) * live * Mathf.Pow(Mathf.Max(0f, Mathf.Sin(Mathf.PI * Mathf.Pow(Mathf.Clamp01(s / 0.94f), 0.8f))), 1.4f);
                }
                else if (speed > 0.05f)
                {
                    // The heel comes up as the body passes over the toe.
                    float late = Mathf.Clamp01((Mathf.Repeat(e.Clock - Beat(l, e.Trot), 1f) / Ground(speed, e.Trot) - 0.62f) / 0.38f);
                    float behind = Mathf.Clamp01(Vector2.Dot(new Vector2(e.At.x - at.x, e.At.y - at.z), Way(e.Yaw)) / e.Size + e.Rig.Rest(l).z - 0.06f);
                    tips[l] = 30f * late * late * Mathf.Clamp01(behind / 0.12f);
                }
                var local = Quaternion.Euler(0f, -e.Yaw, 0f) * new Vector3(at.x - e.At.x, at.y - e.Ground, at.z - e.At.y) / e.Size;
                points[l] = unbody * Quaternion.Euler(tilt, yaw - e.Yaw, 0f); toes[l] = local;
                if (f.Swing < 0f) drop = Mathf.Max(drop, e.Rig.Short(l, Seat(local, unbody, bob - sink), tips[l], points[l]));
            }
            float shift = bob - sink - Mathf.Min(drop, 0.09f);
            e.Rig.SetBody(new Vector3(0f, shift, 0f), pitch, roll);
            for (int l = 0; l < 4; l++) e.Rig.SetLeg(l, Seat(toes[l], unbody, shift), tips[l], folds[l], points[l]);
            Carry(e, pitch, shift, beat, going);
        }

        /// <summary>A spot under her, as the tilted and shifted trunk sees it.</summary>
        Vector3 Seat(Vector3 local, Quaternion unbody, float shift)
        {
            var mid = shape.Pivot[EweRig.Body];
            return mid + unbody * (local - mid - new Vector3(0f, shift, 0f));
        }

        /// <summary>Head, ears and tail.</summary>
        void Carry(Ewe e, float pitch, float shift, float beat, float going)
        {
            float chew = Mathf.Max(0f, Mathf.Sin(e.Age * 12.5f)), low = Mathf.Clamp01(e.Low), still = 1f - going;
            // The head nods as each fore foot comes down.
            float nod = Mathf.Sin(beat * 2f - 0.5f) * Mathf.Lerp(3.2f, 1.6f, e.Trot) * going, breath = Mathf.Sin(e.Age * 2.1f) * 0.5f * still;
            float neckUp = Mathf.Lerp(-6f, -21f, e.Up) + nod + breath, noseUp = Mathf.Lerp(-3f, -9f, e.Up) + nod * 0.5f + (e.Act == Act.Flee ? -4f : 0f);
            float nose = noseUp, neck = neckUp;
            if (low > 0.002f)
            {
                // Bent until the lips are in the grass, wherever the ground is there; a tug back with each bite.
                float tug = Mathf.Pow(Mathf.Max(0f, Mathf.Sin(e.Age * 3.1f)), 6f), grass = 0.035f + 0.02f * tug;
                float noseLow = 38f + 9f * tug - 3f * chew;
                var ahead = new Vector2(e.At.x, e.At.y) + Way(e.Yaw + e.Look * 0.55f) * (0.66f * e.Size);
                float want = (Land.Height(ahead.x, ahead.y) - e.Ground) / e.Size + grass - shift;
                for (int k = 0; k < 2; k++)
                {
                    float at = e.Rig.MuzzleHeight(e.Bend, noseLow, pitch, out float per);
                    e.Bend = Mathf.Clamp(e.Bend + Mathf.Clamp((want - at) / Mathf.Min(per, -0.003f), -30f, 30f), 20f, 105f);
                }
                nose = Mathf.Lerp(noseUp, noseLow, low); neck = Mathf.Lerp(neckUp, e.Bend, low);
            }
            float jaw = low > 0.8f ? 5f * chew : (e.Act == Act.Look || e.Act == Act.Graze) ? 3.5f * Mathf.Max(0f, Mathf.Sin(e.Age * 8.5f)) : 0f; // biting, or chewing the cud
            float flick = e.Ear > 0f ? -34f * Mathf.Sin(Mathf.PI * e.Ear / 0.16f) * Mathf.Sin(Mathf.PI * e.Ear / 0.16f) : 0f, ears = 20f * e.Up - 8f * low;
            float wag = e.Tail > 0f ? 17f * Mathf.Sin(e.Tail * 24f) * Mathf.Clamp01(e.Tail * 4f) : Mathf.Sin(beat + 1f) * 3f * going;
            e.Rig.SetHead(neck * EweRig.NeckShare, neck * EweRig.CrestShare, nose, e.Look, jaw, ears + (e.EarSide != 1 ? flick : 0f), ears + (e.EarSide != 0 ? flick : 0f), wag);
        }

        // ---------------------------------------------------------------- frame

        /// <summary>
        /// Moves everyone on. `player` is where you stand, if you do. Ewes further than `near` metres from you
        /// move on less often, in longer steps: from 35 m twice, and past 70 m eight times a second.
        /// </summary>
        public void Step(float dt, Vector2? player, float near = 18f)
        {
            you = player;
            foreach (var g in groups)
            {
                if ((g.Timer -= dt) > 0f) continue;
                g.Timer = Rnd(40f, 100f); float a = Rnd(0f, Mathf.PI * 2f);
                g.Centre = g.Home + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * (Roam * Mathf.Sqrt(Rnd(0f, 1f))); // the group drifts over its pasture
            }
            foreach (var e in ewes)
            {
                e.Due += dt; e.Fresh = false;
                float far = player.HasValue ? (e.At - player.Value).magnitude : 0f;
                float every = far <= near ? 0f : far < 35f ? 1f / 32f : far < 70f ? 1f / 16f : 1f / 8f;
                if (e.Due + dt * 0.5f < every) continue;
                float d = Mathf.Min(e.Due, 0.15f); e.Due = 0f; e.Fresh = true;
                if (!e.Scripted) Decide(e, player, d);
                Go(e, d);
                Nod(e, d);
            }
        }

        /// <summary>Bends the skins of those that moved and may be seen.</summary>
        void Draw(Vector2? player)
        {
            foreach (var e in ewes)
                if (!player.HasValue || (e.Fresh && (e.Rig.NearSkin.isVisible || e.Rig.MidSkin.isVisible || e.Rig.FarSkin.isVisible))) Pose(e);
        }

        void Update()
        {
            if (!Application.isPlaying || cam == null) return;
            var p = cam.position; var player = new Vector2(p.x, p.z);
            Step(Mathf.Min(Time.deltaTime, 0.1f), player);
            Draw(player);
        }

        /// <summary>For tests: a step with every skin bent.</summary>
        public void StepAll(float dt, Vector2? player) { Step(dt, player, 999f); Draw(null); }

        // ---------------------------------------------------------------- for pictures

        public enum Showing { Graze, Walk, Trot, Look, Stand }

        /// <summary>One ewe for screenshots (FeelCapture): `seconds` into what she is doing, on the spot asked for.</summary>
        public static GameObject Display(Transform parent, Vector2 at, float yaw, Showing what, float seconds, float look = 0f)
        {
            var f = New(parent, null);
            var e = f.New(0, new Group { Home = at, Centre = at, Spread = 5f, Count = 1 });
            f.ewes = new[] { e }; e.Scripted = true; e.Yaw = e.Heading = yaw; e.Size = 1f; e.Root.localScale = Vector3.one;
            float speed = what == Showing.Walk ? WalkSpeed : what == Showing.Trot ? TrotSpeed : 0f;
            e.At = at - Way(yaw) * (speed * seconds); e.Speed = e.Want = speed; e.Trot = what == Showing.Trot ? 1f : 0f; e.Clock = 0f; e.Age = 3f;
            e.Act = what == Showing.Graze ? Act.Graze : what == Showing.Look ? Act.Look : Act.Walk; e.LookTo = look; e.Low = what == Showing.Graze ? 1f : 0f; e.Up = what == Showing.Look ? 1f : 0f;
            f.Stand(e);
            for (float t = 0f; t < seconds - 1e-4f; t += 0.01f) f.Step(0.01f, null, 0f);
            f.Draw(null); f.enabled = false;
            Solids.Movers.Remove(e.Mover);
            return f.gameObject;
        }
    }
}

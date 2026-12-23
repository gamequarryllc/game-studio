using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// One of the two men at the camp: gets about on his own feet, forks wool, carries and tosses bales,
    /// and has a rest when there is nothing to do. WoolLine tells him what and where. A boot that is down stays
    /// where it is until it is picked up for the next step, so nothing slides.
    /// </summary>
    public sealed class Farmhand
    {
        public readonly Transform Root; public readonly HandRig Rig;
        public readonly Solids.Mover Solid = new Solids.Mover { Radius = 0.32f };
        public Vector2 At, Velocity; public float Heading;               // degrees clockwise from +Z, as Unity turns
        public float HalfStance = 0.12f, ToesOut = 9f;
        /// <summary>The ground he walks on.</summary>
        public System.Func<Vector2, float> Ground = p => Land.Height(p.x, p.y);

        static HandRig.Shape shape;
        readonly int odd;

        struct Foot { public Vector2 At, From; public float Yaw, FromYaw, Y, FromY, Up, Roll; public bool Off; }
        readonly Foot[] feet = new Foot[2]; int last;
        readonly Vector2[] aside = new Vector2[2]; readonly float[] swung = new float[2]; bool striding; // a stride out of his stance, in his own axes, and that foot's turn
        /// <summary>Quicker steps, not longer ones, when he hurries.</summary>
        float StepTakes => Mathf.Lerp(0.28f, 0.19f, Velocity.magnitude / 1.7f);
        float drop, clock;
        HandRig.Pose pose, was; float mixed = 1f, mixing = 0.3f;

        public Farmhand(Transform parent, Material material, int odd)
        {
            this.odd = odd; clock = odd * 5.3f;
            if (shape == null || shape.Mesh == null) shape = HandRig.Shape.Load();
            Root = new GameObject("Farmhand").transform; Root.SetParent(parent, false);
            Rig = new HandRig(shape, Root, material);
            var block = new MaterialPropertyBlock(); block.SetFloat("_Mate", odd); Rig.Renderer.SetPropertyBlock(block);
        }

        public bool Shown { get => Root.gameObject.activeSelf; set { if (Shown != value) Root.gameObject.SetActive(value); Solid.On = value; } }

        static Vector2 Turned(Vector2 v, float degrees) { float s = Mathf.Sin(degrees * Mathf.Deg2Rad), c = Mathf.Cos(degrees * Mathf.Deg2Rad); return new Vector2(v.x * c + v.y * s, v.y * c - v.x * s); }
        public static float Bearing(Vector2 d) => Mathf.Atan2(d.x, d.y) * Mathf.Rad2Deg;
        Vector2 Stand(int side) => At + Turned(new Vector2(side == 0 ? HalfStance : -HalfStance, 0f) + aside[side], Heading);
        float Toes(int side) => Heading + (side == 0 ? ToesOut : -ToesOut) + swung[side];

        /// <summary>Puts him there at once, both boots down.</summary>
        public void Place(Vector2 at, float heading)
        {
            At = at; Heading = heading; Velocity = Vector2.zero;
            for (int i = 0; i < 2; i++) feet[i] = new Foot { At = Stand(i), Yaw = Toes(i), Y = Ground(Stand(i)) };
            mixed = 1f; Settle();
        }

        void Settle() { Root.SetPositionAndRotation(new Vector3(At.x, Mathf.Min(feet[0].Y, feet[1].Y), At.y), Quaternion.Euler(0f, Heading, 0f)); Solid.A = Solid.B = At; }

        /// <summary>A walk toward a spot, turning on the way. True when there and facing right.</summary>
        public bool Go(Vector2 to, float heading, float speed, float dt)
        {
            var d = to - At; float left = d.magnitude;
            var want = left < 0.015f ? Vector2.zero : d / left * Mathf.Min(speed, Mathf.Sqrt(2f * 6f * left));
            Velocity = Vector2.MoveTowards(Velocity, want, 9f * dt);
            At = left < 0.015f && Velocity.magnitude < 0.2f ? to : At + Vector2.ClampMagnitude(Velocity * dt, left);
            float off = Mathf.DeltaAngle(Heading, heading);
            Heading += Mathf.Clamp(off, -Mathf.Clamp(Mathf.Abs(off) * 7f, 20f, 280f) * dt, Mathf.Clamp(Mathf.Abs(off) * 7f, 20f, 280f) * dt);
            return left < 0.04f && Mathf.Abs(off) < 5f;
        }

        /// <summary>The next pose is reached over so many seconds from the one he is in.</summary>
        public void Ease(float seconds) { was = pose; mixed = 0f; mixing = Mathf.Max(0.01f, seconds); }

        void Step(float dt)
        {
            for (int i = 0; i < 2; i++)
            {
                ref var f = ref feet[i];
                if (!f.Off) continue;
                f.Up += dt / StepTakes; float u = Mathf.Min(1f, f.Up), rest = (1f - u) * StepTakes;
                var to = Stand(i) + Velocity * (rest + StepTakes * 0.55f); float e = Mathf.SmoothStep(0f, 1f, u), go = Mathf.Min(1f, Velocity.magnitude);
                f.At = Vector2.Lerp(f.From, to, e); f.Yaw = f.FromYaw + Mathf.DeltaAngle(f.FromYaw, Toes(i)) * e;
                f.Y = Mathf.Lerp(f.FromY, Ground(to), Mathf.Clamp01(u * 1.6f)) + (0.035f + 0.05f * go) * Mathf.Sin(u * Mathf.PI);
                f.Roll = go * (u < 0.55f ? Mathf.Lerp(32f, 0f, u / 0.55f) : -14f * Mathf.Sin((u - 0.55f) / 0.45f * Mathf.PI));
                if (u >= 1f) { f.Off = false; f.Y = Ground(f.At); f.Roll = 0f; last = i; }
            }
            if (feet[0].Off || feet[1].Off) return;
            // Whichever boot is further out of place; when walking they take turns.
            int next = -1; float worst = 1f;
            for (int k = 0; k < 2; k++)
            {
                int i = k == 0 ? 1 - last : last;
                float o = (feet[i].At - Stand(i)).magnitude / (Velocity.magnitude > 0.25f ? 0.05f : 0.07f), y = Mathf.Abs(Mathf.DeltaAngle(feet[i].Yaw, Toes(i))) / 16f, bad = Mathf.Max(o, y) * (k == 0 ? 1.6f : 1f);
                if (bad > worst) { worst = bad; next = i; }
            }
            if (next < 0) return;
            ref var n = ref feet[next]; n.Off = true; n.Up = 0f; n.From = n.At; n.FromYaw = n.Yaw; n.FromY = n.Y;
        }

        /// <summary>Moves his boots and his body into this pose. `heel` lifts the left (-) or the right (+) heel as his weight comes off it.</summary>
        public void Hold(HandRig.Pose want, float dt, float heel = 0f)
        {
            if (!striding) { aside[0] = aside[1] = Vector2.zero; swung[0] = swung[1] = 0f; }
            striding = false; clock += dt; Step(dt); Settle();
            // Breath, and arms and shoulders that go with the legs.
            float walk = Mathf.Min(1f, Velocity.magnitude); var r = Own(0); var l = Own(1);
            want.Ribs.x -= Mathf.Sin(clock * 1.7f) * 0.9f; want.Hip.y += (r.At.z - l.At.z) * -14f * walk; want.Ribs.y += (r.At.z - l.At.z) * 20f * walk;
            if (mixed < 1f) { mixed = Mathf.Min(1f, mixed + dt / mixing); pose = HandRig.Pose.Mix(was, want, Mathf.SmoothStep(0f, 1f, mixed)); } else pose = want;
            // The hips sink as the boots are further apart, and shift over the one that carries him.
            float leg = Rig.LegLength, sink = 0f; var p = pose;
            for (int i = 0; i < 2; i++) { var s = i == 0 ? r.At : l.At; float o = Mathf.Max(0f, new Vector2(s.x - p.Shift.x - (i == 0 ? 0.092f : -0.092f), s.z - p.Shift.z).magnitude - 0.03f); sink = Mathf.Max(sink, leg - Mathf.Sqrt(leg * leg - Mathf.Min(0.35f, o * o)) - s.y); }
            drop = Mathf.Lerp(drop, Mathf.Clamp(sink, -0.05f, 0.25f), 1f - Mathf.Exp(-22f * dt));
            drop = Mathf.Max(drop, Mathf.Min(sink, 0.25f) - 0.008f); p.Shift.y -= drop + 0.018f;
            if (feet[0].Off) p.Shift.x -= 0.02f; else if (feet[1].Off) p.Shift.x += 0.02f;
            if (heel > 0f && !feet[0].Off) r.Roll = Mathf.Max(r.Roll, heel); else if (heel < 0f && !feet[1].Off) l.Roll = Mathf.Max(l.Roll, -heel);
            Rig.Set(p, r, l);
        }

        HandRig.Sole Own(int i)
        {
            var p = Turned(feet[i].At - At, -Heading);
            return new HandRig.Sole { At = new Vector3(p.x, feet[i].Y - Root.position.y, p.y), Yaw = feet[i].Yaw - Heading, Roll = feet[i].Roll };
        }

        /// <summary>For the tests: the ball of a foot in the world, how high the ground is there, and whether he stands on it.</summary>
        public (Vector3 at, float ground, bool down) Boot(int side) => (Root.TransformPoint(Rig.BallAt(side)), Ground(feet[side].At), !feet[side].Off);

        public float Slip => mixed < 1f ? 0f : Mathf.Max((Rig.GripAt(0) - pose.GripR).magnitude, (Rig.GripAt(1) - pose.GripL).magnitude);

        // ---- what he does -----------------------------------------------------------------------------

        static Vector3 Way(float yaw, float pitch) { float y = yaw * Mathf.Deg2Rad, p = pitch * Mathf.Deg2Rad; return new Vector3(Mathf.Sin(y) * Mathf.Cos(p), Mathf.Sin(p), Mathf.Cos(y) * Mathf.Cos(p)); }

        const float Front = 0.86f, Back = 0.34f; // his hands along the shaft, the left one nearer the tines
        static void OnTheFork(ref HandRig.Pose p, Vector3 front, Vector3 along)
        {
            p.ForkAlong = along; p.ForkAt = front - along * Front;
            p.GripL = front; p.GripR = front - along * (Front - Back); p.BarL = p.BarR = along;
        }

        // One forkful, in three seconds: time; the left hand; the fork's yaw and pitch; hips' and ribs' turn; lean; drop.
        static readonly float[] Forking =
        {
            0.00f, -0.20f, 1.02f, 0.40f, -42f,  -8f, -10f, -12f,  7f, 0.02f,
            0.36f, -0.22f, 1.00f, 0.27f, -58f, -24f, -20f, -14f, 11f, 0.05f,
            0.66f, -0.36f, 0.82f, 0.38f, -60f, -30f, -26f, -14f, 33f, 0.13f,
            0.94f, -0.35f, 0.88f, 0.39f, -60f,   0f, -25f, -14f, 27f, 0.12f,
            1.28f, -0.22f, 1.12f, 0.44f, -38f,  22f,  -6f,  -8f,  6f, 0.04f,
            1.56f,  0.12f, 1.24f, 0.48f,  14f,  28f,  16f,  18f,  1f, 0.03f,
            1.80f,  0.40f, 1.42f, 0.42f,  56f,  46f,  30f,  34f, -3f, 0.01f,
            2.00f,  0.44f, 1.50f, 0.38f,  64f,  62f,  34f,  38f, -4f, 0.00f,
            2.36f,  0.20f, 1.20f, 0.44f,  24f,  24f,  14f,  14f,  3f, 0.01f,
            3.00f, -0.20f, 1.02f, 0.40f, -42f,  -8f, -10f, -12f,  7f, 0.02f,
        };
        const int Wide = 10;
        public const float ForkTime = 3f, Digs = 0.66f, Lifts = 0.84f, Throws = 1.82f;

        static float Key(int column, float t)
        {
            int n = Forking.Length / Wide, i = 0; while (i < n - 2 && Forking[(i + 1) * Wide] <= t) i++;
            float V(int k) { k = k < 0 ? k + n - 1 : k >= n ? k - n + 1 : k; return Forking[k * Wide + column]; }
            float T(int k) { float add = 0f; if (k < 0) { k += n - 1; add = -ForkTime; } else if (k >= n) { k -= n - 1; add = ForkTime; } return Forking[k * Wide] + add; }
            float a = T(i), b = T(i + 1), u = Mathf.Clamp01((t - a) / (b - a)), h = b - a;
            float m0 = (V(i + 1) - V(i - 1)) / (b - T(i - 1)) * h, m1 = (V(i + 2) - V(i)) / (T(i + 2) - a) * h, u2 = u * u, u3 = u2 * u;
            return (2f * u3 - 3f * u2 + 1f) * V(i) + (u3 - 2f * u2 + u) * m0 + (3f * u2 - 2f * u3) * V(i + 1) + (u3 - u2) * m1;
        }

        /// <summary>A forkful from `wool` (a point in the heap) to the press, which lies `open` degrees to his right; t runs from 0 to ForkTime.</summary>
        public void Fork(float t, Vector3 wool, float open, float dt)
        {
            var p = new HandRig.Pose(); float yaw = Key(4, t); if (yaw > 0f) yaw *= open / 60f;
            // In with the near foot to stab, back out of it with the load, and a stride toward the press to throw.
            float side = open * Mathf.Deg2Rad; var toHeap = new Vector3(-Mathf.Sin(side), 0f, Mathf.Cos(side)); var toPress = new Vector3(-toHeap.x, 0f, toHeap.z);
            bool stab = t > 0.05f && t < 1.05f, stride = t > 1.30f && t < 2.30f; striding = true;
            aside[1] = stab ? new Vector2(toHeap.x, toHeap.z) * 0.24f : Vector2.zero; swung[1] = stab ? -24f : stride ? 30f : 0f;
            aside[0] = stride ? new Vector2(toPress.x, toPress.z) * 0.22f : Vector2.zero; swung[0] = stride ? 26f : stab ? -30f : 0f;
            float In(float a, float b) => Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(a, b, t));
            float into = In(0.10f, 0.55f) * (1f - In(0.95f, 1.35f)), over = In(1.35f, 1.80f) * (1f - In(2.15f, 2.65f)); var lean3 = toHeap * (0.14f * into) + toPress * (0.14f * over);
            var hand = new Vector3(Key(1, t), Key(2, t), Key(3, t)) + lean3 * 0.7f; var along = Way(yaw, Key(5, t));
            // Into the wool that is there, not where it might be.
            float dig = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.15f, 0.6f, t)) * (1f - Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.75f, 1.1f, t)));
            if (dig > 0f)
            {
                var to = Root.InverseTransformPoint(wool) - hand; float push = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.36f, 0.66f, t));
                along = Vector3.Slerp(along, to.normalized, dig);
                hand += Vector3.ClampMagnitude(to - along * (HandRig.Tines - Front + 0.10f), 0.06f) * dig * push;
            }
            OnTheFork(ref p, hand, along);
            float hips = Key(6, t), ribs = Key(7, t), lean = Key(8, t);
            p.Hip = new Vector3(lean * 0.35f, hips, 0f); p.Waist = new Vector3(lean * 0.4f, ribs * 0.4f, 0f); p.Ribs = new Vector3(lean * 0.25f, ribs * 0.6f, 0f);
            // Knees bend for the stab, and again before the throw, and straighten behind it.
            float bend = 0.05f * into + 0.07f * In(1.10f, 1.40f) * (1f - In(1.50f, 1.80f));
            p.Shift = new Vector3(0.0022f * hips, -Key(9, t) - bend, -0.003f * lean) + lean3;
            float eyes = Mathf.Clamp((t < 1.15f || t > 2.4f ? -52f : open + 4f) - hips - ribs, -50f, 50f);
            lookYaw = Mathf.Lerp(lookYaw, eyes, 1f - Mathf.Exp(-9f * dt)); p.Look = new Vector3(t < 1f ? 16f : t < 1.5f ? 6f : -8f, lookYaw, 0f);
            Hold(p, dt, over > 0.05f ? -30f * over : 20f * into);
        }
        float lookYaw;
        /// <summary>Where the wool sits on the tines.</summary>
        public Vector3 OnTheTines => Root.TransformPoint(pose.ForkAt + pose.ForkAlong * (HandRig.Tines + 0.02f) + Vector3.up * 0.09f);

        /// <summary>Looks about him, at nothing for long.</summary>
        Vector3 LookAbout(float most)
        {
            float a = Mathf.PerlinNoise(clock * 0.23f, odd * 7f + 1f) * 2f - 1f, b = Mathf.PerlinNoise(clock * 0.31f, odd * 7f + 9f) - 0.5f;
            a = Mathf.Sign(a) * Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.05f, 0.35f, Mathf.Abs(a))); // glances, not a slow sweep
            lookYaw = Mathf.Lerp(lookYaw, a * most, 0.05f); return new Vector3(2f + b * 14f, lookYaw, b * 6f);
        }

        /// <summary>The back of the glove across the brow, now and then.</summary>
        void Wipe(ref HandRig.Pose p, float every)
        {
            float t = clock % every; if (t > 2.2f) return;
            float up = Mathf.SmoothStep(0f, 1f, Mathf.Min(t / 0.55f, (2.2f - t) / 0.55f)), across = Mathf.Sin(Mathf.Clamp01((t - 0.55f) / 1.1f) * Mathf.PI * 3f);
            p.GripR = Vector3.Lerp(p.GripR, new Vector3(0.03f + 0.045f * across, 1.625f, 0.235f), up) + new Vector3(0.10f, 0f, 0.10f) * Mathf.Sin(up * Mathf.PI);
            p.BarR = Vector3.Slerp(p.BarR, new Vector3(-0.35f, 0.9f, 0.1f), up);
            p.Look = Vector3.Lerp(p.Look, new Vector3(9f, 4f, -5f), up);
        }

        /// <summary>Leans on the fork, tines in the turf.</summary>
        public void Rest(float dt)
        {
            float sway = Mathf.Sin(clock * 0.37f + odd);
            var p = new HandRig.Pose { Shift = new Vector3(0.035f + 0.012f * sway, -0.012f, -0.02f), Hip = new Vector3(3f, 6f, -2.5f), Waist = new Vector3(6f, -3f, 1.5f), Ribs = new Vector3(5f, -3f, 1f) };
            var foot = new Vector3(0.09f, -0.06f, 0.62f); var along = new Vector3(0.035f, 0f, 0.29f); along.y = -Mathf.Sqrt(1f - along.sqrMagnitude);
            p.ForkAlong = along; p.ForkAt = foot - along * HandRig.Tips;
            p.GripL = p.ForkAt + along * (HandRig.Butt + 0.155f); p.GripR = p.ForkAt + along * (HandRig.Butt + 0.05f); p.BarL = p.BarR = -p.ForkAlong;
            p.Look = LookAbout(48f); Wipe(ref p, 13f);
            Hold(p, dt, -10f);
        }

        /// <summary>Walks up to a door and has it open with his left hand: the handle in the world, and how far open it is (0 to 1). He lets go as it swings past him.</summary>
        public void Pull(Vector3 handle, float open, float dt)
        {
            var r = Own(0).At; var l = Own(1).At; var at = Root.InverseTransformPoint(handle);
            float has = Mathf.SmoothStep(0f, 1f, open / 0.12f) * (1f - Mathf.SmoothStep(0f, 1f, (open - 0.45f) / 0.35f)), lean = Mathf.Lerp(16f, 38f, Mathf.Max(has, open));
            var p = new HandRig.Pose { Shift = new Vector3(0f, -0.02f - 0.0035f * lean, -0.003f * lean), Hip = new Vector3(lean * 0.45f, 0f, 0f), Waist = new Vector3(lean * 0.35f, 0f, 0f), Ribs = new Vector3(lean * 0.2f, 14f * has, 0f) };
            p.GripR = new Vector3(0.27f, 0.80f, 0.16f + 0.4f * l.z); p.GripL = Vector3.Lerp(new Vector3(-0.24f, 0.80f, 0.30f + 0.3f * r.z), at, has);
            p.BarR = new Vector3(-0.35f, 0.1f, 1f); p.BarL = Vector3.Slerp(new Vector3(0.35f, 0.1f, 1f), Vector3.up, has);
            lookYaw = Mathf.Lerp(lookYaw, 0f, 1f - Mathf.Exp(-8f * dt)); p.Look = new Vector3(4f, lookYaw, 0f); Hold(p, dt);
        }

        /// <summary>What there is to look at when he waits, as bearings: the lorry, and the press.</summary>
        public float ToLorry, ToPress;

        /// <summary>Glances at the lorry, ahead, at the press, at the ground: each for a couple of seconds.</summary>
        float LookAtWork(float dt, float most)
        {
            int k = Mathf.FloorToInt(clock / 2.3f) % 5; float to = k == 0 || k == 3 ? Mathf.DeltaAngle(Heading, ToLorry) : k == 2 ? Mathf.DeltaAngle(Heading, ToPress) : k == 1 ? 8f : -14f;
            lookYaw = Mathf.Lerp(lookYaw, Mathf.Clamp(to, -most, most), 1f - Mathf.Exp(-5f * dt)); return lookYaw;
        }

        /// <summary>From one leg to the other every few seconds: -1 on the left, 1 on the right.</summary>
        float Weight { get { float w = Mathf.Repeat(clock + odd * 3f, 9f); return Mathf.SmoothStep(-1f, 1f, (w - 0.2f) / 0.9f) - 2f * Mathf.SmoothStep(0f, 1f, (w - 4.9f) / 0.9f); } }

        /// <summary>Empty hands. Walking they swing; waiting he has them on his hips, then his thumbs in his waistcoat, then one of them hangs.</summary>
        public void Free(float dt, float lookAt, bool waiting)
        {
            var r = Own(0).At; var l = Own(1).At; float walk = Mathf.Min(1f, Velocity.magnitude);
            var p = new HandRig.Pose { Shift = new Vector3(0f, -0.012f, 0f), Hip = new Vector3(2f + 3f * walk, 0f, 0f), Waist = new Vector3(1f + 3f * walk, 0f, 0f), Ribs = new Vector3(2f + 2f * walk, 0f, 0f) };
            p.GripR = new Vector3(0.235f, 0.79f + 0.03f * walk, 0.05f + 0.75f * l.z * walk); p.GripL = new Vector3(-0.235f, 0.79f + 0.03f * walk, 0.05f + 0.75f * r.z * walk);
            p.BarR = new Vector3(-0.35f, 0.1f, 1f); p.BarL = new Vector3(0.35f, 0.1f, 1f);
            if (!waiting) { lookYaw = Mathf.Lerp(lookYaw, Mathf.Clamp(Mathf.DeltaAngle(Heading, lookAt), -55f, 55f), 1f - Mathf.Exp(-8f * dt)); p.Look = new Vector3(6f, lookYaw, 0f); Hold(p, dt); return; }
            float on = Weight, breath = Mathf.Sin(clock * 1.7f), see = LookAtWork(dt, 62f);
            p.Shift = new Vector3(0.045f * on, -0.014f, -0.012f); p.Hip = new Vector3(1f, -3f * on, -3.5f * on); p.Waist = new Vector3(-1f, 0.10f * see, 2.5f * on); p.Ribs = new Vector3(-1f - breath, 0.14f * see, 2f * on);
            // Hands: hips, waistcoat, one hanging; each for some seconds, moving from one to the next in one.
            float q = Mathf.Repeat(clock + odd * 6f, 19f); float Held(float a, float b) => Mathf.SmoothStep(0f, 1f, Mathf.Min(q - a, b - q) / 0.8f);
            float hips = Held(0f, 7.4f), coat = Held(6.8f, 13.4f), one = Held(12.8f, 19.4f) + (q < 0.4f ? Mathf.SmoothStep(0f, 1f, (0.4f - q) / 0.8f) : 0f), chest = 0.006f * breath;
            Vector3 onHip = new Vector3(0.215f, 1.02f, 0.045f) + new Vector3(p.Shift.x, 0f, 0f), inCoat = new Vector3(0.125f, 1.235f + chest, 0.165f);
            void To(ref Vector3 grip, ref Vector3 bar, float s, float hip, float vest)
            {
                grip = Vector3.Lerp(grip, new Vector3(onHip.x * s + p.Shift.x * (1f - s), onHip.y, onHip.z), hip); bar = Vector3.Slerp(bar, new Vector3(-0.45f * s, 0.25f, 1f), hip);
                grip = Vector3.Lerp(grip, new Vector3(inCoat.x * s + p.Shift.x * 0.4f, inCoat.y, inCoat.z), vest); bar = Vector3.Slerp(bar, new Vector3(-0.55f * s, 1f, 0.15f), vest);
            }
            To(ref p.GripR, ref p.BarR, 1f, hips, coat); To(ref p.GripL, ref p.BarL, -1f, Mathf.Max(hips, one), coat);
            p.Look = new Vector3(4f + 2f * breath, see * 0.76f, -0.05f * see); Wipe(ref p, 17f);
            Hold(p, dt, -9f * on); // the leg he is not standing on has its heel up
        }

        /// <summary>Both hands under the near edge of a bale whose underside's middle is at `bale` before him (z ahead), leaning by so much.</summary>
        public void Carry(Vector3 bale, float lean, float dt, bool waiting = false)
        {
            var p = new HandRig.Pose { Shift = new Vector3(0f, -0.02f - 0.0035f * Mathf.Max(0f, lean), -0.0035f * lean), Hip = new Vector3(lean * 0.45f, 0f, 0f), Waist = new Vector3(lean * 0.35f, 0f, 0f), Ribs = new Vector3(lean * 0.2f, 0f, 0f) };
            p.GripR = bale + new Vector3(0.36f, 0.035f, -HalfBale - 0.005f); p.GripL = bale + new Vector3(-0.36f, 0.035f, -HalfBale - 0.005f);
            p.BarR = new Vector3(1f, 0f, 0.25f); p.BarL = new Vector3(-1f, 0f, 0.25f);
            if (!waiting) lookYaw = Mathf.Lerp(lookYaw, 0f, 1f - Mathf.Exp(-6f * dt)); p.Look = new Vector3(-lean * 0.5f + 2f, lookYaw, 0f);
            if (waiting) { float on = Weight; p.Shift.x += 0.04f * on; p.Hip.z = -3f * on; p.Waist.z = 2.5f * on; p.Look.y = LookAtWork(dt, 50f); Hold(p, dt, -7f * on); return; }
            Hold(p, dt);
        }
        /// <summary>Half a bale's depth, and where one hangs when he walks with it.</summary>
        public const float HalfBale = 0.35f;
        public static readonly Vector3 Carried = new Vector3(0f, 0.80f, 0.66f);
    }
}

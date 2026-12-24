using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Height-field walking (feel spec 1): gravity straight down, the camera always
    /// world-up. The wool is solid: you stand on top of what is left of it and sink as it is cut.
    /// Its steep sides stop you; push on and you climb up them, so no pit you cut can hold you.
    /// One-thumb mode turns with the stick; a second thumb looking turns the stick into strafe.
    /// </summary>
    public sealed class PlayerController : MonoBehaviour
    {
        public const float EyeHeight = 1.65f, Radius = 0.32f, WalkSpeed = 5f, SprintSpeed = 8f, TurnRate = 110f;
        /// <summary>Critique v1, P8: twin-thumb by default (stick moves and strafes). One-thumb turns with the stick.</summary>
        public static bool OneThumb;
        /// <summary>Vertical field of view in degrees, from the settings; the sprint and the snip's kick add to it.</summary>
        public const float DefaultFov = 55f, MinFov = 50f, MaxFov = 70f;
        public static float BaseFov = DefaultFov;
        /// <summary>
        /// What is held in the hands is widened with the view by this much across and up, so it looks the
        /// same at every setting: no shrinking hand, and never the cut end of a sleeve.
        /// </summary>
        public static Vector3 HandScale
        {
            get { float k = Mathf.Tan(BaseFov * 0.5f * Mathf.Deg2Rad) / Mathf.Tan(DefaultFov * 0.5f * Mathf.Deg2Rad); return new Vector3(k, k, 1f); }
        }
        public Camera Camera;
        public PlayerInput Input;
        public WoolField Field;
        public float Yaw, Pitch = 10f;
        public float StoopTarget = EyeHeight; // set by the cutter
        public Vector3 Feet;
        public float SpeedMultiplier = 1f; // Boots
        public float Drive = 1f; // the machine under you, in deep wool
        public float CutSpeedCap = float.PositiveInfinity; // stripe tools slow the walk in thick wool
        /// <summary>While riding a chute or its tow rope, something else moves the feet.</summary>
        public bool Riding;
        /// <summary>The giant sweater, while the sheep wears it: the ground is on top of it.</summary>
        public KnitSurface Cover;

        /// <summary>Moves the feet along a ride (chutes): looks along the way, no walking.</summary>
        public void Ride(Vector3 feet, Vector3 along)
        {
            if (Cover != null) feet.y = Mathf.Max(feet.y, Cover.Height(feet.x, feet.z)); // the chutes run under the knit
            Feet = feet; feetY = feet.y;
            if (along.sqrMagnitude > 1e-4f) Yaw = Mathf.MoveTowardsAngle(Yaw, Mathf.Atan2(along.x, along.z) * Mathf.Rad2Deg, 240f * Time.deltaTime);
            Pitch = Mathf.MoveTowards(Pitch, -6f, 40f * Time.deltaTime);
            velocity = Vector3.zero;
            Apply();
        }

        Vector3 velocity;
        float eye = EyeHeight, feetY, strafeBlend = 1f, bobPhase, fullStick, sprint;
        Vector2 lookSmooth;
        float kick, kickVel, fovKick, shake, fall, hold;

        /// <summary>Critique v1, P3: a 0.5° pitch kick per snip that recovers in about 90 ms.</summary>
        public void Kick(float degrees, float fov = 0f) { kick += degrees; fovKick = Mathf.Max(fovKick, fov); }
        /// <summary>Continuous fine shake while a motor tool cuts (0..1).</summary>
        public float MotorShake { set => shake = value; }
        /// <summary>0..1 while auto-sprinting (for the FOV and the HUD).</summary>
        public float Sprint => sprint;

        public void Place(Vector3 feet, float yaw, float pitch)
        {
            var free = Solids.Free(new Vector2(feet.x, feet.z), Radius, p => GroundHeight(p.x, p.y));
            Feet = new Vector3(free.x, feet.y, free.y); Yaw = yaw; Pitch = pitch;
            feetY = GroundHeight(Feet.x, Feet.z);
            Feet.y = feetY;
            Apply();
        }

        public const float SinkIn = 0.05f;     // the boots press the locks down this far
        const float Foot = 0.22f, Rim = 0.25f; // a foot over the edge of a cut still holds
        const float StepUp = 0.55f;            // higher than this is a wall, not a step
        const float Arm = 0.65f, Below = 0.2f; // wool that reaches the eyes stays this far off
        const float ClimbSpeed = 2.2f;

        /// <summary>Where feet stand at (x, z): the wool's top, evened out over a stride so a ragged cut is no staircase.</summary>
        public float GroundHeight(float x, float z)
        {
            float sum = 0f;
            for (int i = 0; i < 8; i++) sum += Surface(x + Ring[i].x * 0.32f, z + Ring[i].y * 0.32f);
            return Mathf.Max((sum + 2f * Surface(x, z)) * 0.1f, Top(x, z, Foot) - Rim);
        }

        static readonly Vector2[] Ring = MakeRing();
        static Vector2[] MakeRing() { var r = new Vector2[8]; for (int i = 0; i < 8; i++) r[i] = new Vector2(Mathf.Cos(i * Mathf.PI / 4f), Mathf.Sin(i * Mathf.PI / 4f)); return r; }

        /// <summary>How far the camera is above the wool under and beside it; below 0 it would be inside.</summary>
        public float EyeRoom() { var c = Camera.transform.position; return c.y - Top(c.x, c.z, 0.3f); }

        /// <summary>The highest surface within r of (x, z).</summary>
        float Top(float x, float z, float r)
        {
            float top = Surface(x, z);
            for (int i = 0; i < 8; i++) top = Mathf.Max(top, Surface(x + Ring[i].x * r, z + Ring[i].y * r));
            return top;
        }

        float Surface(float x, float z) => Cover != null ? Mathf.Max(FleeceGround(x, z), Cover.Height(x, z)) : FleeceGround(x, z);

        /// <summary>How much too high the wool stands at a spot to walk there from the height the feet are at; 0 or less is a free way.</summary>
        float TooHigh(Vector2 p) => Mathf.Max(Top(p.x, p.y, Foot) - feetY - StepUp, Top(p.x, p.y, Arm) - feetY - eye + Below);

        /// <summary>
        /// The step from `was` to `now`, as far as the wool allows: along its face if it is too steep.
        /// `climb` is how far the feet must still rise before the way is free.
        /// </summary>
        Vector2 AgainstWool(Vector2 was, Vector2 now, out float climb)
        {
            climb = 0f;
            if ((now - was).sqrMagnitude < 1e-10f) return now;
            float here = Mathf.Max(0f, TooHigh(was)) + 1e-3f, there = TooHigh(now);
            if (there <= here) return now; // free, or no worse than where you already are
            climb = there;
            const float e = 0.3f;
            var up = new Vector2(Surface(now.x + e, now.y) - Surface(now.x - e, now.y), Surface(now.x, now.y + e) - Surface(now.x, now.y - e));
            if (up.sqrMagnitude < 1e-6f) return was;
            up.Normalize();
            var d = now - was; float into = Vector2.Dot(d, up);
            if (into <= 0f) return was;
            var slid = was + d - up * into;
            // Along the wool, but not into the fence or horn beside it: once inside its wall you would be put out on the far side.
            slid = Solids.Move(was, slid, Radius, null, Standing);
            return TooHigh(slid) <= here ? slid : was;
        }

        // --- out of a pocket ------------------------------------------------------------------------
        // Walk in under the curl of a horn on high wool and shear it: you sink between the horn and the cheek, with
        // no way out at that height. Wool can always be climbed; what is solid cannot. So whoever pushes on and gets
        // nowhere, in a place that has no way out, is set down on the nearest spot that has one.
        const float PushFor = 1f, OutIsAt = 4f, Grid = 0.2f, LiftTime = 0.45f;
        float pushed, lift = 1f; Vector2 pushedFrom, liftFrom, liftTo;
        readonly System.Collections.Generic.HashSet<(int, int)> seen = new System.Collections.Generic.HashSet<(int, int)>();
        readonly System.Collections.Generic.Stack<(int, int)> open = new System.Collections.Generic.Stack<(int, int)>();

        bool LiftOut(Vector2 was, Vector2 move, float dt, out Vector2 now)
        {
            now = was;
            if (lift < 1f) { lift = Mathf.Min(1f, lift + dt / LiftTime); now = Vector2.Lerp(liftFrom, liftTo, Mathf.SmoothStep(0f, 1f, lift)); return true; }
            if (move.magnitude < 0.5f || (was - pushedFrom).sqrMagnitude > 0.5f * 0.5f) { pushed = 0f; pushedFrom = was; return false; }
            pushed += dt;
            if (pushed < PushFor) return false;
            pushed = 0f;
            if (WayOut(was)) return false; // only a fence or a wall in front of you
            for (float r = 0.4f; r < 8f; r += 0.3f)
                for (int k = 0; k < 16; k++)
                {
                    var q = was + new Vector2(Mathf.Cos(k * Mathf.PI / 8f), Mathf.Sin(k * Mathf.PI / 8f)) * r;
                    if (!Free(q) || !Land.Inside(q.x, q.y, out _, out _) || !WayOut(q)) continue;
                    liftFrom = was; liftTo = q; lift = 0f;
                    return true;
                }
            return false;
        }

        bool Free(Vector2 p) => !Solids.Blocked(p, Radius, null, Standing) && !Solids.Blocked(p, Radius * 0.6f);

        /// <summary>Can you walk 4 m away from here, round whatever is solid?</summary>
        public bool WayOut(Vector2 from)
        {
            seen.Clear(); open.Clear(); open.Push((0, 0)); seen.Add((0, 0)); int far = Mathf.CeilToInt(OutIsAt / Grid);
            while (open.Count > 0)
            {
                var (i, j) = open.Pop();
                if (i * i + j * j >= far * far) return true;
                for (int k = 0; k < 4; k++)
                {
                    var n = (i + (k == 0 ? 1 : k == 1 ? -1 : 0), j + (k == 2 ? 1 : k == 3 ? -1 : 0));
                    if (seen.Add(n) && Free(from + new Vector2(n.Item1, n.Item2) * Grid)) open.Push(n);
                }
            }
            return false;
        }

        /// <summary>The sweater lies over the sheep at (x, z): nothing there can be reached or shorn.</summary>
        public bool UnderKnit(float x, float z) => Cover != null && Cover.Height(x, z) > Land.Height(x, z) + SheepShape.Skin(x, z) + 0.35f * WoolUnderfoot(x, z);

        float FleeceGround(float x, float z)
        {
            if (Field != null && Field.Contains(x, z))
                return Land.Height(x, z) + Field.SkinHeight(x, z) + Mathf.Max(0f, Field.WoolDepth(x, z) - SinkIn);
            return Land.Height(x, z) + SheepShape.Skin(x, z) + Mathf.Max(0f, WoolUnderfoot(x, z) - SinkIn);
        }

        /// <summary>For Solids: up on the wool it is the crown and the horns that are at the height of your head.</summary>
        System.Func<Vector2, float> Standing => standing ??= p => Mathf.Max(feetY, FleeceGround(p.x, p.y));
        System.Func<Vector2, float> standing;

        public float WoolUnderfoot(float x, float z) =>
            Field != null ? Field.WoolDepthAnywhere(x, z) : SheepShape.OriginalWool(x, z);

        void Update()
        {
            if (Riding) return;
            float dt = Time.deltaTime;
            var move = Input != null ? Input.Move : Vector2.zero;
            var look = Input != null ? Input.Look : Vector2.zero;
            bool twoThumb = !OneThumb || (Input != null && Input.LookTouchDown);

            strafeBlend = Mathf.MoveTowards(strafeBlend, twoThumb ? 1f : 0f, dt / 0.15f);
            // 30 ms of look smoothing keeps a jittery thumb from shaking the view.
            var lookRate = dt > 0f ? look / dt : Vector2.zero;
            lookSmooth = Vector2.Lerp(lookSmooth, lookRate, 1f - Mathf.Exp(-dt / 0.03f));
            if (Input != null && Input.Scripted) lookSmooth = lookRate;
            Yaw += lookSmooth.x * dt;
            Pitch = Mathf.Clamp(Pitch + lookSmooth.y * dt, -75f, 70f);
            Yaw += move.x * TurnRate * dt * (1f - strafeBlend);

            var fwd = Quaternion.Euler(0, Yaw, 0) * Vector3.forward;
            var right = Quaternion.Euler(0, Yaw, 0) * Vector3.right;
            bool deep = WoolUnderfoot(Feet.x, Feet.z) > 0.15f;
            // Auto-sprint: 1.5 s of full stick on the meadow or shorn skin.
            fullStick = move.y > 0.9f && !deep ? fullStick + dt : 0f;
            sprint = Mathf.MoveTowards(sprint, fullStick > 1.5f ? 1f : 0f, dt / 0.4f);
            float speed = Mathf.Lerp(WalkSpeed, SprintSpeed, sprint) * SpeedMultiplier * (deep ? 0.8f * Drive : 1f);
            speed = Mathf.Min(speed, CutSpeedCap);
            var wish = (fwd * move.y + right * move.x * strafeBlend) * speed;
            float accel = wish.sqrMagnitude > velocity.sqrMagnitude ? 1f / 0.15f : 1f / 0.1f;
            velocity = Vector3.MoveTowards(velocity, wish, speed * accel * dt);
            var was = new Vector2(Feet.x, Feet.z);
            var now = Solids.Move(was, was + new Vector2(velocity.x, velocity.z) * dt, Radius, null, Standing);
            now = AgainstWool(was, now, out float climb);
            if (LiftOut(was, move, dt, out var lifted)) { now = lifted; climb = 0f; velocity = Vector3.zero; }
            Feet.x = now.x; Feet.z = now.y;
            // Pressed against something, you are as slow as you look: no head bob and no sprint on the spot.
            if (dt > 0f) velocity = Vector3.ClampMagnitude(velocity, Mathf.Max(0.6f, (now - was).magnitude / dt * 1.05f));

            float target = GroundHeight(Feet.x, Feet.z);
            float run = (now - was).magnitude, soft = Mathf.Lerp(feetY, target, 1f - Mathf.Exp(-dt * 2f * Mathf.PI * 10f)); // 10 Hz low-pass
            if (climb > 0f && move.sqrMagnitude > 0.1f)
            {
                feetY = Mathf.Max(feetY + Mathf.Min(climb + 0.02f, ClimbSpeed * dt), Mathf.Min(soft, feetY + ClimbSpeed * dt)); // up the face, hand over hand
                fall = 0f; hold = 0.15f;
            }
            else if (soft >= feetY) { feetY = Mathf.Min(soft, feetY + 2.2f * run + 2.5f * dt); fall = 0f; } // a step is a step, not a jump
            else
            {
                // As fast as the slope under a walker, or falling off an edge.
                hold = Mathf.Max(0f, hold - dt);
                fall = hold > 0f ? 0f : fall + 12f * dt;
                feetY = Mathf.Max(soft, feetY - 2.2f * run - (hold > 0f ? 0f : (1f + fall) * dt));
            }
            Feet.y = feetY;

            eye = Mathf.MoveTowards(eye, StoopTarget, dt * 8f * Mathf.Abs(StoopTarget - eye) + dt * 0.2f);
            bobPhase += velocity.magnitude / WalkSpeed * dt * 2.2f * 2f * Mathf.PI;
            Apply();
        }

        void Apply()
        {
            if (Camera == null) return;
            float bob = Mathf.Sin(bobPhase) * 0.025f;
            float dt = Time.deltaTime;
            kick = Mathf.SmoothDamp(kick, 0f, ref kickVel, 0.045f);
            fovKick = Mathf.MoveTowards(fovKick, 0f, dt * 15f);
            float t = Time.time * 20f * Mathf.PI * 2f;
            float sx = shake * 0.15f * Mathf.Sin(t), sy = shake * 0.15f * Mathf.Sin(t * 1.37f + 1f);
            Camera.fieldOfView = BaseFov + fovKick + 4f * sprint;
            var at = Feet + Vector3.up * (eye + bob);
            at.y = Mathf.Max(at.y, Top(at.x, at.z, 0.3f) + 0.4f); // whatever moved the feet, never inside the fleece
            Camera.transform.position = at;
            Camera.transform.rotation = Quaternion.Euler(-Pitch + kick + sy, Yaw + sx, 0f);
        }
    }
}

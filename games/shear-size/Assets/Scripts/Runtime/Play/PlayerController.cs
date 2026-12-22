using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Height-field walking (feel spec 1): gravity straight down, the camera always
    /// world-up, feet at skin + 35% of the wool so the player wades. One-thumb mode
    /// turns with the stick; a second thumb looking turns the stick into strafe.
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
        float kick, kickVel, fovKick, shake;

        /// <summary>Critique v1, P3: a 0.5° pitch kick per snip that recovers in about 90 ms.</summary>
        public void Kick(float degrees, float fov = 0f) { kick += degrees; fovKick = Mathf.Max(fovKick, fov); }
        /// <summary>Continuous fine shake while a motor tool cuts (0..1).</summary>
        public float MotorShake { set => shake = value; }
        /// <summary>0..1 while auto-sprinting (for the FOV and the HUD).</summary>
        public float Sprint => sprint;

        public void Place(Vector3 feet, float yaw, float pitch)
        {
            var free = Solids.Free(new Vector2(feet.x, feet.z), Radius);
            Feet = new Vector3(free.x, feet.y, free.y); Yaw = yaw; Pitch = pitch;
            feetY = GroundHeight(Feet.x, Feet.z);
            Feet.y = feetY;
            Apply();
        }

        public float GroundHeight(float x, float z) =>
            Cover != null ? Mathf.Max(FleeceGround(x, z), Cover.Height(x, z)) : FleeceGround(x, z);

        /// <summary>The sweater lies over the sheep at (x, z): nothing there can be reached or shorn.</summary>
        public bool UnderKnit(float x, float z) => Cover != null && Cover.Height(x, z) > FleeceGround(x, z);

        float FleeceGround(float x, float z)
        {
            if (Field != null && Field.Contains(x, z))
                return Land.Height(x, z) + Field.SkinHeight(x, z) + 0.35f * Field.WoolDepth(x, z);
            return Land.Height(x, z) + SheepShape.Skin(x, z) + 0.35f * WoolUnderfoot(x, z);
        }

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
            float speed = Mathf.Lerp(WalkSpeed, SprintSpeed, sprint) * SpeedMultiplier * (deep ? 0.8f : 1f);
            speed = Mathf.Min(speed, CutSpeedCap);
            var wish = (fwd * move.y + right * move.x * strafeBlend) * speed;
            float accel = wish.sqrMagnitude > velocity.sqrMagnitude ? 1f / 0.15f : 1f / 0.1f;
            velocity = Vector3.MoveTowards(velocity, wish, speed * accel * dt);
            var was = new Vector2(Feet.x, Feet.z);
            var now = Solids.Move(was, was + new Vector2(velocity.x, velocity.z) * dt, Radius);
            Feet.x = now.x; Feet.z = now.y;
            // Pressed against something, you are as slow as you look: no head bob and no sprint on the spot.
            if (dt > 0f) velocity = Vector3.ClampMagnitude(velocity, Mathf.Max(0.6f, (now - was).magnitude / dt * 1.05f));

            float target = GroundHeight(Feet.x, Feet.z);
            feetY = Mathf.Lerp(feetY, target, 1f - Mathf.Exp(-dt * 2f * Mathf.PI * 10f)); // 10 Hz low-pass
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
            Camera.transform.position = Feet + Vector3.up * (eye + bob);
            Camera.transform.rotation = Quaternion.Euler(-Pitch + kick + sy, Yaw + sx, 0f);
        }
    }
}

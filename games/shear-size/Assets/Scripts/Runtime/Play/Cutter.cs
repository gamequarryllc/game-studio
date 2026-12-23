using System;
using ShearSize.Economy;
using ShearSize.Wool;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Cutting is automatic (feel spec 2): whenever the reticle ray meets wool within
    /// 2.4 m of the eye, the tool snips at its own rhythm. Cut wool goes into the carry.
    /// </summary>
    public sealed class Cutter : MonoBehaviour
    {
        public const float Reach = 2.4f;
        public static readonly Vector2 Reticle = new Vector2(0.5f, 0.44f); // centre, 6% low

        public Camera Camera;
        public WoolField Field;
        public PlayerController Player;
        public ToolView View;
        public int ToolIndex;
        public float SnipRateBonus = 1f;   // Whetstone
        public float Carry, CarryCap = 5f;

        public event Action<Vector3, double, int> Snipped; // point, wool, layer (0 tip, 1 lanolin, 2 clean, 3 skin)

        /// <summary>A crumb of wool left near the cut fell off by itself: where, how wide, its wool, and the part of that which did not fit the bag.</summary>
        public event Action<Vector3, float, double, double> Crumbled;
        /// <summary>Spares a crumb, by its middle (the last tuft of all).</summary>
        public Func<Vector2, bool> KeepCrumb;

        public bool HasTarget { get; private set; }
        /// <summary>A stripe tool is in the wool and taking it off this frame.</summary>
        public bool Cutting { get; private set; }
        /// <summary>
        /// Stripe tools set how fast the shepherd may walk while cutting (economy spec 3):
        /// rate ÷ (width × wool taken), never above walk speed. Infinity when not cutting.
        /// </summary>
        public float CutSpeedCap { get; private set; } = float.PositiveInfinity;
        public Vector3 Target { get; private set; }
        public bool Full => Carry >= CarryCap - 0.001f;
        float timer, sinceCut = 9f, sinceTarget = 9f;
        Vector3 pending;
        bool hasPending;
        int seed;

        public ToolDef Tool => ToolCatalog.All[ToolIndex];

        /// <summary>Snips per second so the tool cuts its spec rate in wool per second.</summary>
        public static float SnipsPerSecond(ToolDef t)
        {
            float r = t.WidthMeters * 0.5f;
            float woolPerSnip = Mathf.PI * r * r * t.BiteMeters / WoolField.WoolUnitM3 * 0.9f;
            return t.RatePerSecond / Mathf.Max(0.01f, woolPerSnip);
        }

        /// <summary>
        /// Aim assist for one-thumb play (feel spec 2): after 0.6 s with no look touch,
        /// pitch eases (60°/s max) to put the reticle on the nearest uncut wool straight
        /// ahead within reach; with none, to -8°. Yaw is never assisted.
        /// </summary>
        public bool AimAssist = true;
        public float AssistTargetPitch { get; private set; }

        void Assist()
        {
            if (!AimAssist || Player == null || Player.Input == null || Camera == null) return;
            // Critique v1, P8: a camera that moves by itself reads as a bug. Only bots and one-thumb play get it.
            if (!Player.Input.Scripted && !PlayerController.OneThumb) return;
            if (Player.Input.LookTouchDown || Player.Input.SinceLookTouch < 0.6f) return;
            var eye = Camera.transform.position;
            float yaw = Player.Yaw * Mathf.Deg2Rad;
            var fwd = new Vector3(Mathf.Sin(yaw), 0f, Mathf.Cos(yaw));
            float want = -8f;
            for (float d = 0.3f; d <= Reach; d += 0.1f)
            {
                var p = eye + fwd * d;
                if (!Field.Contains(p.x, p.z) || Field.WoolDepth(p.x, p.z) < 0.03f) continue;
                float y = Field.SurfaceHeight(p.x, p.z);
                var to = new Vector3(p.x, y, p.z) - eye;
                if (to.magnitude > Reach) break;
                // Only aim where the ray really meets wool, not stubble in front of it.
                if (!Probe(new Ray(eye, to.normalized), out var h) || (new Vector2(h.x - p.x, h.z - p.z)).magnitude > 0.25f) continue;
                want = Mathf.Atan2(to.y, d) * Mathf.Rad2Deg + ReticleOffsetDeg;
                break;
            }
            AssistTargetPitch = want;
            Player.Pitch = Mathf.MoveTowards(Player.Pitch, Mathf.Clamp(want, -75f, 70f), 60f * Time.deltaTime);
        }

        /// <summary>The reticle sits 6% below centre: about 3.6° at a 55° field of view.</summary>
        public static float ReticleOffsetDeg => Mathf.Atan((0.5f - Reticle.y) * 2f * Mathf.Tan(27.5f * Mathf.Deg2Rad)) * Mathf.Rad2Deg;

        void Update()
        {
            if (Field != null) Assist();
            Vector3 hit = default;
            HasTarget = Field != null && Camera != null && Probe(Camera.ViewportPointToRay(Reticle), out hit);
            if (!HasTarget && Field != null && Camera != null) HasTarget = ProbeCone(out hit);
            Target = hit;
            sinceCut += Time.deltaTime;

            StripeUpdate();
            bool canCut = HasTarget && !Full && Tool.Kind == CutKind.Snip;
            if (canCut)
            {
                timer += Time.deltaTime * SnipsPerSecond(Tool) * SnipRateBonus;
                if (timer >= 1f) { timer -= 1f; pending = BitePoint(Target); hasPending = true; View?.Snip(); }
            }
            else timer = Mathf.Min(timer, 0.9f);

            sinceTarget = HasTarget ? 0f : sinceTarget + Time.deltaTime;
            if (Player != null)
            {
                // Auto-stoop toward low wool (not behind a mower or in a seat); stand only once nothing has been in reach
                // for 0.4 s and nothing was cut for 0.4 s (so a flickering target doesn't bob).
                if (HasTarget)
                    Player.StoopTarget = Mathf.Clamp(Target.y - Player.Feet.y + 0.75f, ToolIndex >= 5 ? PlayerController.EyeHeight : ToolIndex >= 3 ? 1.35f : 1.0f, PlayerController.EyeHeight);
                else if (sinceCut > 0.4f && sinceTarget > 0.4f)
                    Player.StoopTarget = PlayerController.EyeHeight;
            }
            if (View != null) View.InReach = HasTarget && !Full;
        }

        /// <summary>
        /// The blades go into the wool, not onto the edge of the last cut: the snip is
        /// centred half a radius past the reticle hit, along the view, when there is
        /// wool there. Without this half of every snip lands on stubble (pacing bot).
        /// </summary>
        Vector3 BitePoint(Vector3 hit)
        {
            if (Camera == null) return hit;
            var fwd = Camera.transform.forward; fwd.y = 0f;
            if (fwd.sqrMagnitude < 1e-4f) return hit;
            var p = hit + fwd.normalized * (Tool.WidthMeters * 0.25f);
            return Field.WoolDepth(p.x, p.z) > 0.02f && !(Player != null && Player.UnderKnit(p.x, p.z)) ? new Vector3(p.x, Field.SurfaceHeight(p.x, p.z), p.z) : hit;
        }

        /// <summary>Called by the tool view on the frame the blades close.</summary>
        public void ApplySnip()
        {
            // The cut lands where the snip started, even if the reticle drifted off meanwhile.
            if (!hasPending || Full) return;
            hasPending = false;
            var t = Tool;
            var p = pending;
            double got = Field.Snip(new Vector2(p.x, p.z), t.WidthMeters, t.BiteMeters, ++seed);
            Carry = Mathf.Min(CarryCap, Carry + (float)got);
            sinceCut = 0f;
            Snipped?.Invoke(p, got, LayerAt(p));
            if (got > 0) Crumbs(p);
        }

        // ---- crumbs ----------------------------------------------------------------

        public const float CrumbArea = 0.8f;     // square metres
        public const float CrumbSeconds = 2.5f;  // of the tool's own work: a deep pillar is no crumb, it is worth cutting
        const double CrumbMost = 250;            // whatever the tool
        const float CrumbEvery = 0.3f;           // for the tools that never stop cutting
        float crumbClock;

        /// <summary>Whatever small islands the cut has left near it fall off and are paid like the rest.</summary>
        public void Crumbs(Vector3 p)
        {
            double most = Math.Min(CrumbMost, Math.Max(2.0, Tool.RatePerSecond * SnipRateBonus * CrumbSeconds));
            Field.ClearCrumbs(new Vector2(p.x, p.z), CrumbArea, most, Spared, Fell);
        }

        bool Spared(Vector2 mid) => (KeepCrumb != null && KeepCrumb(mid)) || (Player != null && Player.UnderKnit(mid.x, mid.y));

        void Fell(Vector3 at, float wide, double wool)
        {
            float room = Mathf.Max(0f, CarryCap - Carry);
            Carry = Mathf.Min(CarryCap, Carry + (float)wool);
            Crumbled?.Invoke(at, wide, wool, Math.Max(0.0, wool - room));
        }

        // ---- stripe tools ----------------------------------------------------------

        Vector3 lastBar;
        bool hasLastBar;
        double stripeWool;
        float stripeEmit;

        /// <summary>
        /// Clippers and up cut continuously: each frame the bar sweeps from where it
        /// was to where the reticle meets the wool, taking up to one bite. Walking
        /// is what cuts; standing still, the bar only nibbles where it rests.
        /// </summary>
        void StripeUpdate()
        {
            Cutting = false;
            CutSpeedCap = float.PositiveInfinity;
            if (Tool.Kind != CutKind.Stripe || !HasTarget || Full)
            {
                hasLastBar = false;
                Flush(true);
                return;
            }
            var t = Tool;
            var bar = Target;
            if (!hasLastBar || (bar - lastBar).sqrMagnitude > 1.0f) { lastBar = bar; hasLastBar = true; }
            // Volume is what limits a stripe tool: this frame's sweep (a capsule, width by
            // length plus the round ends) takes no more than rate x dt, so a wobbling aim
            // can't dig, and only moving cuts.
            var move = new Vector2(bar.x - lastBar.x, bar.z - lastBar.z);
            double got = 0;
            if (move.magnitude > 0.005f)
            {
                float w = t.WidthMeters;
                float area = w * move.magnitude + 0.785f * w * w;
                float budget = t.RatePerSecond * SnipRateBonus * WoolField.WoolUnitM3 * Time.deltaTime;
                float bite = Mathf.Min(t.BiteMeters, budget / area);
                got = Field.Stripe(new Vector2(lastBar.x, lastBar.z), new Vector2(bar.x, bar.z), w, bite);
                lastBar = bar;
            }
            float room = CarryCap - Carry;
            Carry = Mathf.Min(CarryCap, Carry + (float)got);
            stripeWool += Math.Min(got, room);
            if (got > 0.0001) { Cutting = true; sinceCut = 0f; }
            crumbClock += Time.deltaTime;
            if (Cutting && crumbClock > CrumbEvery) { crumbClock = 0f; Crumbs(bar); }
            // Speed cap from the wool in front of the bar.
            float depth = Mathf.Clamp(Field.WoolDepth(bar.x, bar.z), 0.02f, t.BiteMeters);
            float rate = t.RatePerSecond * SnipRateBonus * WoolField.WoolUnitM3;
            CutSpeedCap = Mathf.Max(0.35f, rate / (t.WidthMeters * depth));
            Flush(false);
        }

        /// <summary>Reports stripe wool in small batches so tufts, sound and finds keep up.</summary>
        void Flush(bool force)
        {
            stripeEmit += Time.deltaTime;
            if (stripeWool <= 0.0 || (!force && stripeEmit < 0.12f)) return;
            stripeEmit = 0f;
            var p = hasLastBar ? lastBar : Target;
            Snipped?.Invoke(p, stripeWool, LayerAt(p));
            stripeWool = 0.0;
        }

        int LayerAt(Vector3 p)
        {
            float left = Field.WoolDepth(p.x, p.z);
            if (left < 0.015f) return 3;
            float cutSoFar = Field.OriginalSurface(p.x, p.z) - Field.SurfaceHeight(p.x, p.z);
            return cutSoFar < 0.03f ? 0 : cutSoFar < 0.08f ? 1 : 2;
        }

        /// <summary>Marches the ray over the height field in 2 cm steps.</summary>
        /// <summary>
        /// A generous cut cone (critique v1, P8): when the reticle misses, look up to 20°
        /// around it and 28° below (60° for stripe tools), below first, and take the nearest wool.
        /// </summary>
        bool ProbeCone(out Vector3 best)
        {
            best = default;
            var centre = Camera.ViewportPointToRay(Reticle);
            var cam = Camera.transform;
            float bestD = float.MaxValue;
            foreach (var deg in ConeOffsets)
            {
                if (deg.y < InPicture && Tool.Kind == CutKind.Snip) continue;
                var dir = Quaternion.AngleAxis(deg.x, cam.up) * Quaternion.AngleAxis(-deg.y, cam.right) * centre.direction;
                if (Probe(new Ray(centre.origin, dir), out var h))
                {
                    float d = (h - centre.origin).sqrMagnitude + deg.sqrMagnitude * 0.002f;
                    if (d < bestD) { bestD = d; best = h; }
                }
            }
            return bestD < float.MaxValue;
        }

        static readonly Vector2[] ConeOffsets =
        {
            new Vector2(0, -8), new Vector2(0, -15), new Vector2(-8, -6), new Vector2(8, -6),
            new Vector2(-12, 0), new Vector2(12, 0), new Vector2(0, 8), new Vector2(-14, -14), new Vector2(14, -14), new Vector2(0, -20),
            // Standing on the fleece, the wool is underfoot and not at eye level. Scissors cut what is in
            // the picture; a machine that is walked or driven along also cuts what is just below it.
            new Vector2(0, -28), new Vector2(0, -36), new Vector2(0, -45), new Vector2(0, -60),
        };
        const float InPicture = -30f;

        public bool Probe(Ray ray, out Vector3 hit)
        {
            hit = default;
            const float step = 0.02f;
            for (float d = 0.1f; d <= Reach; d += step)
            {
                var p = ray.origin + ray.direction * d;
                if (!Field.Contains(p.x, p.z)) continue;
                float surf = Field.SurfaceHeight(p.x, p.z);
                if (Player != null && Player.Cover != null)
                {
                    float knit = Player.Cover.Height(p.x, p.z);
                    if (knit > surf && p.y <= knit) return false; // she is wearing the sweater: blades don't go through it
                }
                if (p.y <= surf)
                {
                    if (Field.WoolDepth(p.x, p.z) < 0.006f) return false; // bare skin or meadow
                    hit = p;
                    return true;
                }
            }
            return false;
        }
    }
}

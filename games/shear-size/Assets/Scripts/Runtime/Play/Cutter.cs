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

        public bool HasTarget { get; private set; }
        public Vector3 Target { get; private set; }
        public bool Full => Carry >= CarryCap - 0.001f;
        float timer, sinceCut = 9f;
        int seed;

        public ToolDef Tool => ToolCatalog.All[ToolIndex];

        /// <summary>Snips per second so the tool cuts its spec rate in wool per second.</summary>
        public static float SnipsPerSecond(ToolDef t)
        {
            float r = t.WidthMeters * 0.5f;
            float woolPerSnip = Mathf.PI * r * r * t.BiteMeters / WoolField.WoolUnitM3 * 0.9f;
            return t.RatePerSecond / Mathf.Max(0.01f, woolPerSnip);
        }

        void Update()
        {
            HasTarget = Field != null && Camera != null && Probe(Camera.ViewportPointToRay(Reticle), out var hit);
            if (HasTarget) Target = hit; else Target = default;
            sinceCut += Time.deltaTime;

            bool canCut = HasTarget && !Full && Tool.Kind == CutKind.Snip;
            if (canCut)
            {
                timer += Time.deltaTime * SnipsPerSecond(Tool) * SnipRateBonus;
                if (timer >= 1f) { timer -= 1f; View?.Snip(); }
            }
            else timer = Mathf.Min(timer, 0.9f);

            if (Player != null)
            {
                // Auto-stoop toward low wool; stand 0.4 s after cutting stops.
                if (HasTarget)
                    Player.StoopTarget = Mathf.Clamp(Target.y - Player.Feet.y + 0.75f, 1.0f, PlayerController.EyeHeight);
                else if (sinceCut > 0.4f)
                    Player.StoopTarget = PlayerController.EyeHeight;
            }
            if (View != null) View.InReach = HasTarget && !Full;
        }

        /// <summary>Called by the tool view on the frame the blades close.</summary>
        public void ApplySnip()
        {
            if (!HasTarget || Full) return;
            var t = Tool;
            var p = Target;
            double got = Field.Snip(new Vector2(p.x, p.z), t.WidthMeters, t.BiteMeters, ++seed);
            Carry = Mathf.Min(CarryCap, Carry + (float)got);
            sinceCut = 0f;
            Snipped?.Invoke(p, got, LayerAt(p));
        }

        int LayerAt(Vector3 p)
        {
            float left = Field.WoolDepth(p.x, p.z);
            if (left < 0.015f) return 3;
            float cutSoFar = Field.OriginalSurface(p.x, p.z) - Field.SurfaceHeight(p.x, p.z);
            return cutSoFar < 0.03f ? 0 : cutSoFar < 0.08f ? 1 : 2;
        }

        /// <summary>Marches the ray over the height field in 2 cm steps.</summary>
        public bool Probe(Ray ray, out Vector3 hit)
        {
            hit = default;
            const float step = 0.02f;
            for (float d = 0.1f; d <= Reach; d += step)
            {
                var p = ray.origin + ray.direction * d;
                if (!Field.Contains(p.x, p.z)) continue;
                float surf = Field.SurfaceHeight(p.x, p.z);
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

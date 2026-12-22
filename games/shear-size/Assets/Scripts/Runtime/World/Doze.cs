using UnityEngine;

namespace ShearSize.World
{
    /// <summary>
    /// The little signs that she is only asleep: lips that part and flutter with the snore, a smack or a
    /// long sigh now and then, an ear that flicks, eyes that move under their lids. Doze.hlsl does
    /// the moving; what you bump into stays still.
    /// </summary>
    public sealed class Doze
    {
        public enum Kind { Breath, Smack, Sigh }
        /// <summary>The breaths in Audio/snore.ogg, in order (KINDS and SMACKS in tools/audio/snore.py).</summary>
        public static readonly Kind[] Kinds = { Kind.Breath, Kind.Breath, Kind.Breath, Kind.Smack, Kind.Breath, Kind.Breath, Kind.Breath, Kind.Sigh, Kind.Breath };
        public static readonly float[] Smacks = { 0.80f, 0.865f, 0.93f };

        public Vector4 Mouth, Lids, Ears;
        float clock;
        /// <summary>How many times an ear has flicked.</summary>
        public int Flicks { get; private set; }

        readonly System.Random rng;
        float nextFlick, flick = 99f, nextDream, dream, dart, look, lookTo, blink = 99f; int lid; bool twice, left;

        public Doze(System.Random random) { rng = random; nextFlick = Range(4f, 10f); nextDream = Range(3f, 8f); }

        float Range(float a, float b) => a + (float)rng.NextDouble() * (b - a);

        /// <summary>`snore`: seconds into the snore. `eyes`: the player's, for an ear does not swat whoever stands under it.</summary>
        public void Step(float dt, float snore, Vector3 eyes)
        {
            float at = Mathf.Repeat(snore / Breathing.Seconds, Kinds.Length), c = at - Mathf.Floor(at);
            Mouth = Lips(Kinds[(int)at % Kinds.Length], c);
            Listen(dt, eyes, Breathing.Volume(c));
            clock = Mathf.Repeat(snore, 60f) * 44f;
            Dream(dt);
        }

        /// <summary>x how far the lips part, y the chin sideways, z their quiver (metres), w the cheeks (0 to 1).</summary>
        public static Vector4 Lips(Kind kind, float c)
        {
            float into = Breathing.Flare(Mathf.Min(c, 0.45f)), end = kind == Kind.Smack ? 0.78f : 0.95f;
            float v = Mathf.Clamp01((c - 0.5f) / (end - 0.5f)), puff = Mathf.Sin(Mathf.PI * v), deep = kind == Kind.Sigh ? 1.6f : 1f;
            float flutter = kind == Kind.Smack ? 0f : Mathf.SmoothStep(0f, 1f, (v - (kind == Kind.Sigh ? 0.45f : 0.6f)) / 0.12f) * Mathf.SmoothStep(0f, 1f, (1f - v) / 0.12f);
            var m = new Vector4(0.30f * into + 0.22f * deep * puff + 0.14f * flutter, 0f, 0.04f * into + 0.11f * deep * flutter, 0.75f * deep * puff);
            if (kind != Kind.Smack || c < 0.7f) return m;
            // Pressed together, then they part with a smack; the chin goes round as if she were chewing.
            float open = 0f, shut = Mathf.SmoothStep(0f, 1f, (c - 0.74f) / 0.05f) * Mathf.SmoothStep(0f, 1f, (0.99f - c) / 0.04f);
            foreach (float s in Smacks) { float t = (c - s) * Breathing.Seconds; if (t > 0f) open = Mathf.Max(open, Mathf.Clamp01(t / 0.05f) * Mathf.Exp(-Mathf.Max(0f, t - 0.05f) / 0.09f)); }
            m.x += 0.75f * open - 0.16f * shut * (1f - open);
            m.y = 0.45f * shut * Mathf.Sin(2f * Mathf.PI * (c - 0.74f) / 0.13f);
            return m;
        }

        // Where the ears' tips are, in the world.
        static readonly Vector3 LeftTip = new Vector3(97.9f, 2.4f, 20.9f), RightTip = new Vector3(108f, 7.6f, -11.2f);

        void Listen(float dt, Vector3 eyes, float breath)
        {
            nextFlick -= dt; flick += dt;
            if (nextFlick <= 0f) { left = rng.NextDouble() < 0.5; twice = rng.NextDouble() < 0.35; flick = 0f; Flicks++; nextFlick = Range(8f, 20f); }
            float sway = 0.02f * breath, a = Flap(flick) + (twice ? 0.8f * Flap(flick - 0.55f) : 0f), tip = 0.5f * (Flap(flick - 0.09f) + (twice ? 0.8f * Flap(flick - 0.64f) : 0f) - a);
            float room = Mathf.Lerp(0.2f, 1f, Mathf.InverseLerp(4f, 12f, Vector3.Distance(eyes, left ? LeftTip : RightTip)));
            a *= room; tip *= room;
            Ears = new Vector4(sway + (left ? 0.20f * a : 0f), sway + (left ? 0f : 0.26f * a), left ? 0.20f * tip : 0f, left ? 0f : 0.26f * tip);
        }

        /// <summary>One flick: up in a sixth of a second, then it flops back and settles.</summary>
        public static float Flap(float t) => t <= 0f || t > 2.4f ? 0f : t < 0.16f ? Mathf.SmoothStep(0f, 1f, t / 0.16f) : Mathf.Exp(-(t - 0.16f) * 3.6f) * Mathf.Cos((t - 0.16f) * 11f);

        void Dream(float dt)
        {
            nextDream -= dt; dream -= dt; dart -= dt; blink += dt;
            if (nextDream <= 0f) { dream = Range(2f, 4.5f); nextDream = dream + Range(4f, 11f); }
            if (dream > 0f) { if (dart <= 0f) { dart = Range(0.18f, 0.7f); lookTo = Range(-1.1f, 1.1f); if (blink > 1f && rng.NextDouble() < 0.4) { blink = 0f; lid = rng.Next(3); } } }
            else lookTo = 0f;
            look = Mathf.MoveTowards(look, lookTo, dt * 9f);
            float lift = blink < 0.32f ? 0.24f * Mathf.Sin(Mathf.PI * blink / 0.32f) : 0f; // one lid, the other, or both
            Lids = new Vector4(look, lid != 1 ? lift : 0f, -0.8f * look, lid != 0 ? lift : 0f);
        }

        public void Show() { Shader.SetGlobalVector("_Doze", Mouth); Shader.SetGlobalVector("_Lids", Lids); Shader.SetGlobalVector("_Ears", Ears); Shader.SetGlobalFloat("_DozeClock", clock); }
        public static void Still() { Shader.SetGlobalVector("_Doze", Vector4.zero); Shader.SetGlobalVector("_Lids", Vector4.zero); Shader.SetGlobalVector("_Ears", Vector4.zero); }
    }
}

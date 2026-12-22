using UnityEngine;

namespace ShearSize.World
{
    /// <summary>
    /// The sleeping sheep's slow breath. In for 45% of the cycle, a short hold, out, a pause:
    /// the same timing as the snore in SoundKit. The far body rises (FleeceFar.shader) and the
    /// nostrils flare on the in-breath (Face.shader). The wool under and round the player
    /// stays still, so cutting and walking are not disturbed.
    /// </summary>
    public sealed class Breathing : MonoBehaviour
    {
        public const float Seconds = 4.8f;
        /// <summary>How far the top of the ribcage rises, metres.</summary>
        public const float Rise = 0.3f;

        /// <summary>The snore, when it plays: the body keeps time with it.</summary>
        public static AudioSource Snore;

        static float volume;
        static Vector4 window;

        void Update()
        {
            float t = Snore != null && Snore.isPlaying ? Snore.time : Time.time;
            Set(Mathf.Repeat(t / Seconds, 1f));
        }

        void OnDestroy() => Set(0f);

        /// <summary>Puts the sheep at a point in its breath, 0 to 1.</summary>
        public static void Set(float cycle)
        {
            volume = Volume(cycle);
            Shader.SetGlobalVector("_Breath", new Vector4(volume * Rise, Flare(cycle), 0f, 0f));
        }

        /// <summary>Air in the lungs, 0 to 1.</summary>
        public static float Volume(float cycle) =>
            Mathf.SmoothStep(0f, 1f, cycle / 0.45f) - Mathf.SmoothStep(0f, 1f, (cycle - 0.5f) / 0.45f);

        /// <summary>Nostrils: open while air flows in, a little while it flows out.</summary>
        public static float Flare(float cycle) =>
            cycle < 0.45f ? Mathf.Sin(Mathf.PI * cycle / 0.45f)
            : cycle > 0.5f && cycle < 0.95f ? 0.25f * Mathf.Sin(Mathf.PI * (cycle - 0.5f) / 0.45f) : 0f;

        /// <summary>The loaded patch of fine wool (x0, z0, x1, z1), which does not move.</summary>
        public static void SetWindow(Vector4 rect) => window = rect;

        /// <summary>How far the far body is lifted right now at a point. Mirrors BreathLift in FleeceFar.shader.</summary>
        public static float Lift(float x, float height, float z)
        {
            float ox = Mathf.Max(Mathf.Max(window.x - x, x - window.z), 0f), oz = Mathf.Max(Mathf.Max(window.y - z, z - window.w), 0f);
            float away = Mathf.SmoothStep(0f, 1f, Mathf.Sqrt(ox * ox + oz * oz) / 30f);
            float dx = (x - 15f) / 50f, dz = z / 45f;
            return volume * Rise * away * Mathf.Exp(-dx * dx - dz * dz) * Mathf.Clamp01(height / 12f);
        }
    }
}

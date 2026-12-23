using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace ShearSize.World
{
    /// <summary>
    /// Keeps the game smooth on whatever phone it runs, hot or cool: when frames come late because the
    /// picture takes too long to draw, it gives up the sharpness and far shadow that brings back 60 frames a
    /// second. If no step can hold 60 it goes to an even 30 at once, which looks far better than 60 with
    /// stumbles. It takes things back, and tries 60 again, only after there has been time to spare for a while.
    /// </summary>
    public sealed class Pace
    {
        /// <summary>What a step leaves of the level's own settings. The least missed go first.</summary>
        public readonly struct Step { public readonly float Scale, Shadows; public readonly int Msaa; public Step(float scale, float shadows, int msaa) { Scale = scale; Shadows = shadows; Msaa = msaa; } }
        public static readonly Step[] Steps =
        {
            new Step(1f, 1f, 4), new Step(0.9f, 0.85f, 4), new Step(0.82f, 0.7f, 4), new Step(0.75f, 0.6f, 4), new Step(0.7f, 0.5f, 2),
        };

        const int Window = 40;          // frames judged together
        const float Settle = 0.7f;      // seconds not judged after a change: it costs a frame or two itself
        const float FirstTry = 12f, LongestTry = 300f;

        public int At { get; private set; }
        public int Target { get; private set; } = 60;
        /// <summary>How long the GPU drew the usual frame of the last few, in ms; 0 if the phone does not say.</summary>
        public float Drawn { get; private set; }

        readonly float[] frame = new float[Window], gpu = new float[Window], sorted = new float[Window];
        int count, late; float settle = 3f, spare, wait = FirstTry, sinceUp = 1e9f;

        /// <summary>
        /// One frame: how long it took and how long the GPU drew it (0 if the phone does not say), in ms.
        /// True if the settings are to change.
        /// </summary>
        public bool Tick(float frameMs, float gpuMs)
        {
            float dt = frameMs * 0.001f; sinceUp += dt;
            if (frameMs > 250f) { count = 0; return false; } // came back from another app, or loading
            if (settle > 0f) { settle -= dt; return false; }
            frame[count] = frameMs; gpu[count] = gpuMs;
            if (++count < Window) return false;
            count = 0;
            float budget = 1000f / Target, mean = 0f; foreach (var f in frame) mean += f; mean /= Window;
            float draw = Drawn = Middle(gpu); bool known = draw > 0.1f;
            // Late by the script's doing is not helped by a duller picture.
            bool slow = mean > budget * 1.12f && (!known || draw > budget * 0.8f);
            if (slow)
            {
                spare = 0f;
                if (++late < 2) return false;
                late = 0;
                if (sinceUp < 20f) wait = Mathf.Min(wait * 2f, LongestTry); // the last step up was too much: longer before the next try
                if (Target == 60)
                {
                    // Straight to what will hold: no slow slide through every step while frames stumble.
                    int fits = known ? Fits(draw, 1000f / 60f, At + 1) : -1;
                    if (fits < 0) { Target = 30; fits = known ? Mathf.Max(0, Fits(draw, 1000f / 30f, 0)) : At; }
                    At = fits; return Changed();
                }
                if (At == Steps.Length - 1) return false;
                At++; return Changed();
            }
            late = 0;
            if (Target == 60 && sinceUp > 60f) wait = FirstTry;
            // Room to spare: known from the GPU's clock, else found out by trying now and then.
            bool room = known ? draw < budget * 0.62f : mean < budget * 1.03f;
            spare = room ? spare + Window * mean * 0.001f : 0f;
            if (spare < (known ? wait : wait * 4f)) return false;
            // A phone resting at 30 also slows its GPU's clock, so what 60 would take is only known by trying, at the lightest step.
            if (Target == 30) { Target = 60; At = Steps.Length - 1; }
            else if (At > 0) At--;
            else return false;
            sinceUp = 0f; return Changed();
        }

        // Roughly what of a frame's drawing is left at a step (measured on the laptop with the fleece filling the screen).
        static float Share(int step) { var s = Steps[step]; return 0.35f + 0.5f * s.Scale * s.Scale + 0.1f * s.Shadows + 0.05f * (s.Msaa / 4f); }

        /// <summary>The first step from `from` on that should draw in `budget` ms with a little to spare, or -1.</summary>
        int Fits(float draw, float budget, int from)
        {
            for (int i = from; i < Steps.Length; i++) if (draw * Share(i) / Share(At) < budget * 0.88f) return i;
            return -1;
        }

        bool Changed() { settle = Settle; spare = 0f; late = 0; return true; }

        float Middle(float[] of) { System.Array.Copy(of, sorted, Window); System.Array.Sort(sorted); return sorted[Window / 2]; }
    }

    /// <summary>Feeds the phone's frame times to a Pace and applies what it says.</summary>
    public sealed class PaceKeeper : MonoBehaviour
    {
        public static Pace Now { get; private set; }
        readonly FrameTiming[] times = new FrameTiming[1];

        void OnEnable() { Now = new Pace(); Quality.Apply(Quality.Current); }
        void OnDisable() { Now = null; }
        /// <summary>From the start again: all of the level's own settings, at 60.</summary>
        public static void Restart() { if (Now != null) Now = new Pace(); }

        void Update()
        {
            FrameTimingManager.CaptureFrameTimings();
            float drawn = FrameTimingManager.GetLatestTimings(1, times) > 0 ? (float)times[0].gpuFrameTime : 0f;
            if (Now.Tick(Time.unscaledDeltaTime * 1000f, drawn)) Quality.Apply(Quality.Current);
        }
    }
}

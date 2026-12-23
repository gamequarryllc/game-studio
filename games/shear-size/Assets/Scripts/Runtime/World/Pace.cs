using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace ShearSize.World
{
    /// <summary>
    /// Keeps the game smooth on whatever phone it runs, hot or cool: when frames come late because the
    /// picture takes too long to draw, it gives up a little sharpness and far shadow, a step at a time,
    /// and takes them back when there is time to spare. If even the last step cannot hold 60 frames a
    /// second it settles on an even 30, which looks far better than 60 with stumbles.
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
            float draw = Middle(gpu); bool known = draw > 0.1f;
            // Late by the script's doing is not helped by a duller picture.
            bool slow = mean > budget * 1.12f && (!known || draw > budget * 0.8f);
            if (slow)
            {
                spare = 0f;
                if (++late < 2) return false;
                late = 0;
                if (sinceUp < 20f) wait = Mathf.Min(wait * 2f, LongestTry); // the last step up was too much: longer before the next try
                if (At < Steps.Length - 1) { At++; return Changed(); }
                if (Target == 60) { Target = 30; return Changed(); }
                return false;
            }
            late = 0;
            // Room to spare: known from the GPU's clock, else found out by trying now and then.
            bool room = known ? draw < budget * 0.62f : mean < budget * 1.03f;
            spare = room ? spare + Window * mean * 0.001f : 0f;
            if (spare < (known ? wait : wait * 4f)) return false;
            if (Target == 30 && (!known || draw < 1000f / 60f * 0.8f)) Target = 60;
            else if (At > 0) At--;
            else return false;
            sinceUp = 0f; return Changed();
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

        void Update()
        {
            FrameTimingManager.CaptureFrameTimings();
            float drawn = FrameTimingManager.GetLatestTimings(1, times) > 0 ? (float)times[0].gpuFrameTime : 0f;
            if (Now.Tick(Time.unscaledDeltaTime * 1000f, drawn)) Quality.Apply(Quality.Current);
        }
    }
}

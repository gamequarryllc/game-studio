using System.Runtime.InteropServices;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>Core Haptics patterns from feel spec 4. Silent off iOS and when turned off in settings.</summary>
    public static class Haptics
    {
        public static bool Enabled = true;

#if UNITY_IOS && !UNITY_EDITOR
        [DllImport("__Internal")] static extern bool ShearHaptics_Supported();
        [DllImport("__Internal")] static extern void ShearHaptics_Play(float[] values, int count);
#else
        static bool ShearHaptics_Supported() => false;
        static void ShearHaptics_Play(float[] values, int count) { }
#endif

        const float T = 0f, C = 1f;
        // type, time, duration, intensity, sharpness
        public static readonly float[] NailSnip = { T, 0f, 0f, 0.6f, 0.9f, T, 0.08f, 0f, 0.2f, 0.5f };
        public static readonly float[] KitchenSnip = { T, 0f, 0f, 0.7f, 0.7f, C, 0f, 0.04f, 0.3f, 0.3f };
        public static readonly float[] ShearsSnip = { C, 0f, 0.06f, 0.4f, 0.2f, T, 0.06f, 0f, 0.8f, 0.6f };
        /// <summary>Every tenth snip of a run: the snip, then a soft thump as the wool bursts out.</summary>
        public static readonly float[] BigSnip = { T, 0f, 0f, 0.9f, 0.7f, C, 0.02f, 0.10f, 0.5f, 0.2f, T, 0.12f, 0f, 0.4f, 0.4f };
        public static readonly float[] Purchase = { T, 0f, 0f, 1.0f, 0.4f, T, 0.09f, 0f, 0.5f, 0.8f };

        public static float[] SnipFor(int toolIndex) =>
            toolIndex <= 0 ? NailSnip : toolIndex == 1 ? KitchenSnip : ShearsSnip;

        /// <summary>
        /// One small tick, intensity falling from 0.5 to 0.2 over a dump. Every call builds a pattern
        /// and a player in ShearHaptics.mm, so callers batch theirs (Basket: one per 30 ms at most).
        /// </summary>
        public static void Tick(float intensity) { tick[3] = intensity; Play(tick); }
        static readonly float[] tick = { T, 0f, 0f, 0.5f, 0.6f };

        public static void Play(float[] pattern)
        {
            if (!Enabled || pattern == null) return;
            if (!ShearHaptics_Supported()) return;
            ShearHaptics_Play(pattern, pattern.Length / 5);
        }
    }
}

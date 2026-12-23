using System.Runtime.InteropServices;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// The phone's taps: single ones, and few (see HapticBudget). It used to tap at every snip, which was
    /// a constant buzz. Silent off iOS and when turned off in settings.
    /// </summary>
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
        /// <summary>The blades meet wool: hand tools, then motor tools as they bite.</summary>
        static readonly float[] HandBite = { T, 0f, 0f, 0.35f, 0.8f }, MotorBite = { T, 0f, 0f, 0.4f, 0.25f };
        /// <summary>Something worth feeling: a part finished, a purchase, a robot landing, a milestone, the sweater.</summary>
        static readonly float[] Big = { T, 0f, 0f, 1.0f, 0.4f };
        static readonly float[] tick = { T, 0f, 0f, 0.3f, 0.6f };

        static readonly HapticBudget budget = new HapticBudget();

        /// <summary>One firm tap for a moment that matters.</summary>
        public static void Moment() { if (Enabled && budget.Moment(Time.unscaledTime)) Play(Big); }

        /// <summary>Call on every cut: felt only as the blades bite, never while they go on cutting (a sheep is three hours' work).</summary>
        public static void Cut(bool motor, float beat) { if (Enabled && budget.Cut(Time.unscaledTime, beat)) Play(motor ? MotorBite : HandBite); }

        /// <summary>A light tick as wool goes into the basket: `first` as a dump begins.</summary>
        public static void Dump(bool first) { if (Enabled && budget.Dump(Time.unscaledTime, first)) Play(tick); }

        static void Play(float[] pattern)
        {
            if (!ShearHaptics_Supported()) return;
            ShearHaptics_Play(pattern, pattern.Length / 5);
        }
    }

    /// <summary>
    /// How often the phone may tap: a light one never within Gap of another; for cutting only at the first bite after a
    /// pause, no closer than CutGap and no more than CutsPerMinute; a few for each dump. A moment gives
    /// way to nothing but another moment. Times in seconds.
    /// </summary>
    public sealed class HapticBudget
    {
        public const float Gap = 0.25f, CutGap = 1f, Pause = 0.5f;
        public const int CutsPerMinute = 10, TicksPerDump = 3;

        float last = float.NegativeInfinity, lastMoment = float.NegativeInfinity, lastCut = float.NegativeInfinity;
        readonly float[] bites = new float[CutsPerMinute]; // when the last few were felt, round and round
        int bite, ticks;

        public HapticBudget() { for (int i = 0; i < bites.Length; i++) bites[i] = float.NegativeInfinity; }

        public bool Moment(float now)
        {
            if (now - lastMoment < Gap) return false;
            last = lastMoment = now;
            return true;
        }

        /// <summary>`beat`: seconds from one cut of this tool to the next, so slow scissors at work are not taken for a pause.</summary>
        public bool Cut(float now, float beat)
        {
            bool begins = now - lastCut > beat + Pause;
            lastCut = now;
            int newest = (bite + bites.Length - 1) % bites.Length;
            if (!begins || now - last < Gap || now - bites[newest] < CutGap || now - bites[bite] < 60f) return false;
            bites[bite] = last = now; bite = (bite + 1) % bites.Length;
            return true;
        }

        public bool Dump(float now, bool first)
        {
            if (first) ticks = 0;
            if (ticks >= TicksPerDump || now - last < Gap) return false;
            ticks++; last = now;
            return true;
        }
    }
}

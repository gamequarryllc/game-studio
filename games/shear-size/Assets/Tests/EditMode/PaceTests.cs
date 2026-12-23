using NUnit.Framework;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    /// <summary>A pretend phone: it draws the full picture in `full` ms, less at each step, and shows frames on a 60 Hz screen.</summary>
    public class PaceTests
    {
        static float Draw(Pace p, float full) { var s = Pace.Steps[p.At]; return full * (0.35f + 0.5f * s.Scale * s.Scale + 0.1f * s.Shadows + 0.05f * (s.Msaa / 4f)); }

        static (int changes, float mean) Play(Pace p, float full, float seconds, bool clock, float scripts = 5f)
        {
            int changes = 0, frames = 0; float t = 0f, tail = 0f;
            while (t < seconds)
            {
                float draw = Draw(p, full), tick = 1000f / 60f, least = 1000f / p.Target;
                float ms = Mathf.Max(least, Mathf.Ceil(Mathf.Max(draw, scripts) / tick - 0.001f) * tick);
                if (p.Tick(ms, clock ? draw : 0f)) changes++;
                t += ms * 0.001f; if (t > seconds * 0.5f) { tail += ms; frames++; }
            }
            return (changes, tail / frames);
        }

        [Test]
        public void AFastPhoneKeepsTheFullPicture([Values(false, true)] bool clock)
        {
            var p = new Pace(); var (changes, _) = Play(p, 11f, 120f, clock);
            Assert.AreEqual(0, changes); Assert.AreEqual(0, p.At); Assert.AreEqual(60, p.Target);
        }

        [Test]
        public void ASlowerOneIsBroughtToSixty([Values(false, true)] bool clock)
        {
            var p = new Pace(); var (changes, mean) = Play(p, 21f, 120f, clock);
            Assert.Greater(p.At, 0); Assert.AreEqual(60, p.Target); Assert.Less(mean, 18f); Assert.Less(changes, 12, "it does not keep changing its mind");
        }

        [Test]
        public void OneThatCannotSettlesOnAnEvenThirty()
        {
            var p = new Pace(); var (_, mean) = Play(p, 34f, 120f, true);
            Assert.AreEqual(30, p.Target); Assert.AreEqual(1000f / 30f, mean, 0.5f);
        }

        [Test]
        public void ItDoesNotStumbleForLongBeforeThat([Values(false, true)] bool clock)
        {
            // Two judgements after the start, and frames are even from then on but for a rare try at 60.
            var p = new Pace(); Play(p, 40f, 8f, clock); Assert.AreEqual(30, p.Target);
            var (changes, _) = Play(p, 40f, 600f, clock); Assert.Less(changes, 16);
        }

        [Test]
        public void ItComesBackWhenThePhoneCools([Values(20f, 34f)] float hot)
        {
            var p = new Pace(); Play(p, hot, 60f, true);
            if (hot < 24f) { Assert.AreEqual(60, p.Target); Assert.Greater(p.At, 1); } else Assert.AreEqual(30, p.Target);
            Play(p, 9f, 240f, true); Assert.AreEqual(0, p.At); Assert.AreEqual(60, p.Target);
        }

        [Test]
        public void SlowScriptsDoNotDullThePicture()
        {
            var p = new Pace(); Play(p, 8f, 30f, true, scripts: 25f); Assert.AreEqual(0, p.At);
        }

        [Test]
        public void ComingBackFromAnotherAppIsNoReason()
        {
            var p = new Pace(); for (int i = 0; i < 2000; i++) p.Tick(i % 20 == 0 ? 5000f : 16.7f, 9f); Assert.AreEqual(0, p.At);
        }
    }
}

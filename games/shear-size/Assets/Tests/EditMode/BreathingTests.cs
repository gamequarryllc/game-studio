using NUnit.Framework;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class BreathingTests
    {
        [TearDown] public void Rest() { Breathing.Set(0f); Breathing.SetWindow(Vector4.zero); }

        [Test]
        public void OneSlowBreathFillsAndEmpties()
        {
            Assert.That(Breathing.Seconds, Is.InRange(4f, 5f));
            Assert.AreEqual(0f, Breathing.Volume(0f), 1e-4f);
            Assert.AreEqual(1f, Breathing.Volume(0.475f), 1e-4f);
            Assert.AreEqual(0f, Breathing.Volume(1f), 1e-4f, "the loop has no jump");
            Assert.AreEqual(Breathing.Flare(0f), Breathing.Flare(0.9999f), 1e-3f);
            Assert.Greater(Breathing.Flare(0.225f), Breathing.Flare(0.725f), "widest on the in-breath");
        }

        [Test]
        public void WoolBeingCutStaysStill()
        {
            Breathing.SetWindow(new Vector4(0f, -10f, 20f, 10f));
            Breathing.Set(0.475f);
            Assert.AreEqual(0f, Breathing.Lift(10f, 30f, 0f), 1e-6f);
            Assert.AreEqual(0f, Breathing.Lift(20f, 30f, 0f), 1e-6f, "no step at the edge");
            Assert.Greater(Breathing.Lift(-20f, 30f, 0f), 0.05f, "the flank beyond it rises");
            Assert.LessOrEqual(Breathing.Lift(-20f, 30f, 0f), Breathing.Rise);
        }
    }
}

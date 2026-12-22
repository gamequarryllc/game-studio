using NUnit.Framework;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class DozeTests
    {
        [Test]
        public void TheFaceStirsALittleAndNeverMuch()
        {
            var d = new Doze(new System.Random(4)); var last = d.Mouth; float t = 0f, parted = 0f, step = 0f, dreaming = 0f;
            const float dt = 1f / 60f;
            for (; t < 600f; t += dt)
            {
                d.Step(dt, t, Vector3.one * 500f);
                parted = Mathf.Max(parted, d.Mouth.x); step = Mathf.Max(step, Mathf.Abs(d.Mouth.x - last.x)); last = d.Mouth;
                Assert.That(d.Mouth.x, Is.InRange(-0.2f, 1.2f)); Assert.LessOrEqual(Mathf.Abs(d.Mouth.y), 0.5f); Assert.LessOrEqual(d.Mouth.z, 0.25f);
                Assert.LessOrEqual(Mathf.Abs(d.Lids.x), 1.2f); Assert.That(d.Lids.y, Is.InRange(0f, 0.3f)); Assert.That(d.Lids.w, Is.InRange(0f, 0.3f));
                Assert.LessOrEqual(Mathf.Abs(d.Ears.x) + Mathf.Abs(d.Ears.z), 0.45f); Assert.LessOrEqual(Mathf.Abs(d.Ears.y) + Mathf.Abs(d.Ears.w), 0.75f);
                if (Mathf.Abs(d.Lids.x) > 0.2f) dreaming += dt;
            }
            Assert.That(d.Flicks, Is.InRange(600 / 20 - 1, 600 / 8 + 1), "an ear flicks every 8 to 20 seconds");
            Assert.Greater(parted, 0.4f, "she smacks her lips"); Assert.Less(step, 0.35f, "nothing jumps");
            Assert.That(dreaming / 600f, Is.InRange(0.05f, 0.4f), "she dreams now and then");
        }

        [Test]
        public void EveryBreathBeginsAndEndsAtRest()
        {
            foreach (Doze.Kind k in System.Enum.GetValues(typeof(Doze.Kind)))
            {
                Assert.Less(Doze.Lips(k, 0f).magnitude, 0.01f, k + " begins"); Assert.Less(Doze.Lips(k, 0.9999f).magnitude, 0.05f, k + " ends");
            }
            Assert.AreEqual(1f, Breathing.Heard(5f), 1e-4f); Assert.AreEqual(0.15f, Breathing.Heard(200f), 1e-4f);
            Assert.That(Breathing.Heard(25f), Is.InRange(0.35f, 0.7f));
            for (float m = 0f; m < 100f; m += 1f) Assert.GreaterOrEqual(Breathing.Heard(m), Breathing.Heard(m + 1f));
        }

        [Test]
        public void AnEarDoesNotSwatWhoeverStandsUnderIt()
        {
            float Most(Vector3 eyes) { var d = new Doze(new System.Random(4)); float m = 0f; for (float t = 0f; t < 200f; t += 0.02f) { d.Step(0.02f, t, eyes); m = Mathf.Max(m, Mathf.Abs(d.Ears.x)); } return m; }
            Assert.Less(Most(new Vector3(98f, 2f, 22f)), 0.4f * Most(new Vector3(0f, 2f, 200f)));
        }
    }
}

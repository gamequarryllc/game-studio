using NUnit.Framework;
using ShearSize.Play;

namespace ShearSize.Tests
{
    public class HapticsTests
    {
        [Test]
        public void AMotorToolIsFeltOnceHoweverLongItCuts()
        {
            var b = new HapticBudget(); int felt = 0;
            for (float t = 0f; t < 600f; t += 0.12f) if (b.Cut(t, 0.12f)) felt++;
            Assert.AreEqual(1, felt);
        }

        [Test]
        public void SlowScissorsAtWorkAreFeltOnceToo([Values(0.2f, 0.5f, 1.5f)] float beat)
        {
            var b = new HapticBudget(); int felt = 0;
            for (float t = 0f; t < 300f; t += beat) if (b.Cut(t, beat)) felt++;
            Assert.AreEqual(1, felt);
        }

        [Test]
        public void StoppingAndStartingAllTheTimeIsNoBuzzEither()
        {
            var b = new HapticBudget(); int felt = 0; float before = -99f, last = 0f; var times = new System.Collections.Generic.List<float>();
            for (float t = 0f; t < 600f; t += 0.7f)
                if (b.Cut(t, 0.12f)) { felt++; if (before >= 0f) Assert.GreaterOrEqual(t - before, HapticBudget.CutGap - 1e-3f); before = t; times.Add(t); last = t; }
            Assert.Greater(felt, HapticBudget.CutsPerMinute); Assert.Greater(last, 500f, "it goes on being felt now and then");
            foreach (float from in times) Assert.LessOrEqual(times.FindAll(t => t >= from && t < from + 59.9f).Count, HapticBudget.CutsPerMinute);
        }

        [Test]
        public void ADumpIsAFewTicks()
        {
            var b = new HapticBudget();
            for (int dump = 0; dump < 3; dump++)
            {
                int felt = 0; float from = 10f * dump, before = -99f;
                for (int k = 0; k < 60; k++) { float t = from + k * 0.03f; if (b.Dump(t, k == 0)) { felt++; Assert.GreaterOrEqual(t - before, HapticBudget.Gap - 1e-3f); before = t; } }
                Assert.AreEqual(HapticBudget.TicksPerDump, felt);
            }
        }

        [Test]
        public void AMomentIsFeltThroughTheCuttingButNotTwiceAtOnce()
        {
            var b = new HapticBudget();
            Assert.IsTrue(b.Cut(1f, 0.12f)); Assert.IsTrue(b.Moment(1.05f), "a finished part, just as the blades bite");
            Assert.IsFalse(b.Moment(1.2f)); Assert.IsFalse(b.Dump(1.2f, true));
            Assert.IsTrue(b.Moment(1.4f));
        }
    }
}

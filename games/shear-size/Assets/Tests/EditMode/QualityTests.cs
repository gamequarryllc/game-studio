using NUnit.Framework;
using ShearSize.World;

namespace ShearSize.Tests
{
    public class QualityTests
    {
        [TestCase("iPhone12,1", Quality.Level.Medium)] // 11
        [TestCase("iPhone14,5", Quality.Level.Medium)] // 13
        [TestCase("iPhone14,7", Quality.Level.Medium)] // 14, still A15
        [TestCase("iPhone15,2", Quality.Level.High)]   // 14 Pro, the first A16
        [TestCase("iPhone15,4", Quality.Level.High)]   // 15
        [TestCase("iPhone16,1", Quality.Level.High)]   // 15 Pro
        [TestCase("iPhone18,3", Quality.Level.High)]
        [TestCase("iPad13,4", Quality.Level.High)]
        [TestCase("iPhone", Quality.Level.High)]
        [TestCase(null, Quality.Level.High)]
        public void PhonePicksItsLevel(string model, Quality.Level expected) => Assert.AreEqual(expected, Quality.For(model));
    }
}

using NUnit.Framework;
using ShearSize.Economy;

namespace ShearSize.Tests
{
    public class ToolCatalogTests
    {
        [Test]
        public void FirstToolIsFree()
        {
            Assert.AreEqual(0, ToolCatalog.All[0].Cost);
        }

        [Test]
        public void EachToolCostsMoreAndCutsFaster()
        {
            for (int i = 1; i < ToolCatalog.All.Length; i++)
            {
                var prev = ToolCatalog.All[i - 1];
                var tool = ToolCatalog.All[i];
                Assert.Greater(tool.Cost, prev.Cost, tool.Name);
                Assert.Greater(tool.RatePerSecond, prev.RatePerSecond, tool.Name);
            }
        }
    }
}

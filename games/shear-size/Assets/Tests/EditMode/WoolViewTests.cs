using NUnit.Framework;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class WoolViewTests
    {
        /// <summary>The wool's chunks are skipped by a box this tall, so any wool above it would vanish.</summary>
        [Test]
        public void NoWoolStandsAboveItsBox()
        {
            for (float z = -78f; z < 78f; z += 0.37f)
            for (float x = -108f; x < 138f; x += 0.37f)
            {
                float wool = SheepShape.OriginalWool(x, z, true);
                if (wool < 0.003f) continue;
                int i = Mathf.FloorToInt(x), j = Mathf.FloorToInt(z);
                float top = 0f;
                for (int b = -1; b <= 1; b++)
                for (int a = -1; a <= 1; a++)
                    top = Mathf.Max(top, WoolView.Top(i + a, j + b)); // a chunk's box looks one metre past its edge
                Assert.LessOrEqual(SheepShape.Skin(x, z) + wool, top, $"wool at {x:F2}, {z:F2}");
            }
        }
    }
}

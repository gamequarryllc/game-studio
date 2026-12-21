using NUnit.Framework;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class WoolFieldTests
    {
        static readonly Vector2 Fringe = new Vector2(117.85f, 47.37f);

        [Test]
        public void SnipRemovesWoolAndStopsAtStubble()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            float before = field.WoolDepth(Fringe.x, Fringe.y);
            Assert.Greater(before, 0.2f, "the hoof fringe starts woolly");
            double removed = field.Snip(Fringe, 0.4f, 0.04f, 1);
            Assert.Greater(removed, 0.0);
            for (int k = 0; k < 40; k++) field.Snip(Fringe, 0.4f, 0.04f, k + 2);
            float after = field.WoolDepth(Fringe.x, Fringe.y);
            Assert.That(after, Is.InRange(0.003f, 0.006f), "cut down to about 4 mm of stubble");
        }

        [Test]
        public void StripeCutsTheLegInOnePass()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            field.Stripe(new Vector2(96f, 45f), new Vector2(106f, 45f), 0.6f, 0.4f);
            Assert.Less(field.WoolDepth(101f, 45f), 0.1f);
        }
    }
}

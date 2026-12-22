using NUnit.Framework;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class GloveTests
    {
        [Test]
        public void EveryHandToolHasAGlove([Values("Nail", "Kitchen", "Shears", "Clippers", "Trimmer")] string tool)
        {
            var hand = MeshBytes.Load("Models/Hand" + tool);
            Assert.IsNotNull(hand, tool);
            Assert.Less(hand.triangles.Length / 3, 25000, "the glove must stay light enough for a phone");
        }

        // ToolView blends between the two shapes, so they must be the same vertices, moved a little.
        [Test]
        public void TheShutHandIsTheOpenHandMoved([Values("Nail", "Kitchen", "Shears")] string tool)
        {
            var open = MeshBytes.Load("Models/Hand" + tool);
            var shut = MeshBytes.Load("Models/Hand" + tool + "Shut");
            Assert.IsNotNull(shut, tool);
            Assert.AreEqual(open.vertexCount, shut.vertexCount);
            Vector3[] a = open.vertices, b = shut.vertices;
            float most = 0f;
            for (int i = 0; i < a.Length; i++) most = Mathf.Max(most, Vector3.Distance(a[i], b[i]));
            Assert.Greater(most, 0.002f, "the fingers should move with the blades");
            Assert.Less(most, 0.09f, "no part of the hand should fly off");
        }
    }
}

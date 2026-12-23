using NUnit.Framework;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class FarmhandTests
    {
        [Test]
        public void TheManAndHisSkeletonBelongTogether()
        {
            var s = HandRig.Shape.Load();
            Assert.IsNotNull(s, "Farmhand.bytes and FarmhandRig.bytes must come from the same build");
            Assert.AreEqual(HandRig.Bones, s.Parent.Length);
            Assert.Less(s.Mesh.triangles.Length / 3, 4400, "two of them at the camp");
            for (int i = 0; i < s.Parent.Length; i++) Assert.Less(s.Parent[i], i, "a parent comes before its child");
            foreach (var w in s.Mesh.boneWeights) Assert.AreEqual(1f, w.weight0 + w.weight1 + w.weight2 + w.weight3, 0.01f);
        }

        // Whatever the heap has grown to, both hands stay on the shaft through the whole forkful.
        [Test]
        public void HisHandsStayOnTheFork([Values(0.3f, 0.8f, 1.5f, 2.2f)] float heap)
        {
            var root = new GameObject("test").transform; var man = new Farmhand(root, null, 0) { HalfStance = 0.23f, Ground = _ => 0f };
            var at = WoolYard.Forker(heap); float a = Farmhand.Bearing(WoolYard.Heap - at), open = Mathf.DeltaAngle(a, Farmhand.Bearing(WoolYard.Press - at)) * 0.5f;
            man.Place(at, a + open);
            var into = WoolYard.Heap + (at - WoolYard.Heap).normalized * heap * 0.62f; float worst = 0f;
            for (float t = 0f; t < Farmhand.ForkTime; t += 1f / 30f) { man.Fork(t, new Vector3(into.x, 0.12f + heap * 0.42f, into.y), open, 1f / 30f); worst = Mathf.Max(worst, man.Slip); }
            Object.DestroyImmediate(root.gameObject);
            Assert.Less(worst, 0.03f);
            Assert.Greater((at - WoolYard.Press).magnitude, 1.1f, "not in the press"); Assert.That(open, Is.InRange(40f, 80f), "he only turns at the waist");
        }
    
        /// <summary>From where a run opens both men stand well inside the picture and near enough to be made out.</summary>
        [Test]
        public void TheMenAreInTheFirstView()
        {
            var from = new Vector2(WorldBuilder.StartFeet.x, WorldBuilder.StartFeet.z);
            Assert.AreEqual(BodyParts.Part.LeftHoof, BodyParts.Nearest(from.x, from.y), "the shorn bar opens on the hoof, the first thing to shear");
            foreach (var man in new[] { WoolYard.Forker(1f), WoolYard.Idle, WoolYard.Door })
            {
                Assert.Less(Mathf.Abs(Mathf.DeltaAngle(WorldBuilder.StartYaw, Farmhand.Bearing(man - from))), 20f, "to one side"); Assert.Less((man - from).magnitude, 13f, "too far off");
            }
        }
    }
}

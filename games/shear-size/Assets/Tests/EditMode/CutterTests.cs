using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class CutterTests
    {
        // The owner, with a trimmer that held them to 0.4 m/s: "it's just taking forever to get through this thing".
        [Test]
        public void ANewStripeToolCutsAtABriskWalkAndLeavesADeepStripe()
        {
            for (int i = 3; i < ToolCatalog.All.Length; i++)
            {
                var t = ToolCatalog.All[i];
                float speed = t.RatePerSecond * Wool.WoolField.WoolUnitM3 / (t.WidthMeters * t.BiteMeters);
                if (i > 3) { Assert.Greater(t.WidthMeters, ToolCatalog.All[i - 1].WidthMeters, t.Name); Assert.Greater(t.BiteMeters, ToolCatalog.All[i - 1].BiteMeters, t.Name); Assert.Greater(t.RatePerSecond, 1.15f * ToolCatalog.All[i - 1].RatePerSecond, t.Name); }
                Assert.Greater(speed, 1f, t.Name + " walks at a full bite"); Assert.GreaterOrEqual(t.BiteMeters, 0.35f, t.Name);
            }
        }

        [Test]
        public void NailScissorsSnipAboutTwiceASecond()
        {
            // Feel spec 4: nail scissors snip 2 times a second, cutting 1 wool a second.
            Assert.That(Cutter.SnipsPerSecond(ToolCatalog.All[0]), Is.InRange(1.8f, 2.6f));
        }

        [Test]
        public void ReticleRayFindsTheHoofFringe()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            var go = new GameObject("cutter");
            try
            {
                var c = go.AddComponent<Cutter>();
                c.Field = field;
                var eye = new Vector3(117.7f, 1.0f, 49.9f);
                var ray = new Ray(eye, (new Vector3(116.95f, 0.3f, 48.4f) - eye).normalized);
                Assert.IsTrue(c.Probe(ray, out var hit));
                Assert.Less(Vector2.Distance(new Vector2(hit.x, hit.z), new Vector2(116.95f, 48.4f)), 0.4f);
                Assert.IsFalse(c.Probe(new Ray(eye, Vector3.up), out _), "nothing to cut in the sky");
            }
            finally { Object.DestroyImmediate(go); }
        }

        [Test]
        public void StickHasADeadZoneAndACurve()
        {
            Assert.AreEqual(Vector2.zero, PlayerInput.Shape(new Vector2(0.1f, 0f)));
            Assert.That(PlayerInput.Shape(new Vector2(0.5f, 0f)).x, Is.InRange(0.2f, 0.3f));
            Assert.AreEqual(1f, PlayerInput.Shape(new Vector2(2f, 0f)).magnitude, 1e-4f);
        }
    }
}

using NUnit.Framework;
using ShearSize.Play;
using UnityEngine;

namespace ShearSize.Tests
{
    /// <summary>The combine's header stays on top of the wool, and moves without jumping.</summary>
    public class HeaderRideTests
    {
        static HeaderRide Combine(out GameObject go)
        {
            go = new GameObject("Combine");
            return HeaderRide.Attach(go.transform, null, _ => null);
        }

        // Hills, lumps and a step as high as a day's cut, driven over at a walk and flat out, turning all the way.
        static float Fleece(float x, float z) => 20f + 1.1f * Mathf.Sin(x * 0.23f) * Mathf.Cos(z * 0.19f) + 0.12f * Mathf.Sin(x * 2.9f + z * 1.7f)
            + 0.5f * Mathf.SmoothStep(0f, 1f, (z - 30f) / 0.8f);

        [Test]
        public void TheHeaderRidesOnTheWool([Values(1.5f, 5f, 9f)] float speed)
        {
            var ride = Combine(out var go);
            ride.Surface = Fleece;
            const float dt = 1f / 60f;
            var at = new Vector3(3f, 0f, 2f); float yaw = 10f, eye = Fleece(at.x, at.z) + 1.4f, last = 0f, lastStep = 0f, worst = -9f, jerk = 0f, high = -9f;
            for (int k = 0; k < 900; k++)
            {
                yaw += 20f * Mathf.Sin(k * 0.01f) * dt;
                at += Quaternion.Euler(0f, yaw, 0f) * Vector3.forward * speed * dt;
                eye = Mathf.Lerp(eye, Fleece(at.x, at.z) + 1.4f, 1f - Mathf.Exp(-dt * 60f));
                go.transform.SetPositionAndRotation(new Vector3(at.x, eye + 0.2f, at.z), Quaternion.Euler(0f, yaw, 0f));
                ride.Step(dt);
                worst = Mathf.Max(worst, ride.Buried());
                high = Mathf.Max(high, -ride.Buried());
                float step = ride.Head.position.y - last;
                if (k > 1) jerk = Mathf.Max(jerk, Mathf.Abs(step - lastStep));
                last = ride.Head.position.y; lastStep = step;
            }
            Object.DestroyImmediate(go);
            Debug.Log($"header at {speed} m/s: deepest {worst:F3} m, highest above {high:F2} m, sharpest change {jerk / dt:F2} m/s in a frame");
            Assert.Less(worst, 0.08f, "it goes into the wool");
            Assert.Less(high, 0.75f, "it floats");
            Assert.Less(jerk, 0.025f, "it jumps");
        }

        [Test]
        public void OnLevelGroundItLiesLevelJustAboveIt()
        {
            var ride = Combine(out var go);
            ride.Surface = (x, z) => 0f;
            go.transform.position = new Vector3(0f, 1.85f, 0f);
            ride.Step(0f);
            Assert.That(ride.Buried(), Is.InRange(-0.12f, 0f));
            Assert.Less(Quaternion.Angle(ride.Head.localRotation, Quaternion.identity), 0.1f);
            Object.DestroyImmediate(go);
        }
    }
}

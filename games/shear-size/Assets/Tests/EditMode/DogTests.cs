using NUnit.Framework;
using ShearSize.Play;
using UnityEngine;

namespace ShearSize.Tests
{
    public class DogTests
    {
        [Test]
        public void TheDogAndItsSkeletonBelongTogether()
        {
            var s = DogRig.Shape.Load();
            Assert.IsNotNull(s, "Dog.bytes and DogRig.bytes must come from the same build");
            Assert.AreEqual(DogRig.Bones, s.Parent.Length);
            Assert.Less(s.Mesh.triangles.Length / 3, 27000, "up to four dogs must stay light enough for a phone");
            for (int i = 0; i < s.Parent.Length; i++) Assert.Less(s.Parent[i], i, "a parent comes before its child");
            foreach (var w in s.Mesh.boneWeights) Assert.AreEqual(1f, w.weight0 + w.weight1 + w.weight2 + w.weight3, 0.01f);
        }

        [Test]
        public void ADogAlwaysGainsOnAWalkingPlayer()
        {
            foreach (float walk in new[] { 0f, 5f, 8f, 12.8f }) // standing to a sprint in the best boots
                for (float d = Dogs.TakeRange; d < 60f; d += 0.5f)
                    Assert.GreaterOrEqual(Dogs.ChaseSpeed(d, walk), walk + 3f);
            Assert.AreEqual(3f, Dogs.ChaseSpeed(2f, 0f), "easing in to someone who stands still");
        }

        // The owner: "as long as you have some wool on you, they go back and come to you".
        [Test]
        public void ADogSetsOffForALittleWoolAndNotForATuft()
        {
            Assert.AreEqual(5f, Dogs.Bite(10f, 25f), 0.01f, "never more than a fifth of the bag");
            Assert.AreEqual(120f, Dogs.Bite(80f, 720f), 0.01f, "a second and a half of cutting");
            Assert.AreEqual(1f, Dogs.Bite(0.1f, 5f), 0.01f, "at least one wool");
        }

        [Test]
        public void SeveralDogsShareTheRoundTrip()
        {
            float one = Dogs.Apart(90f, 1);
            Assert.That(one, Is.InRange(20f, 21f));
            Assert.AreEqual(one / 4f, Dogs.Apart(90f, 4), 0.001f);
        }

        // It stood right before you, under the bag's bar.
        [Test]
        public void ItStandsWithYouWhereYouSeeIt()
        {
            Assert.IsTrue(Dogs.OutOfTheWay(-Dogs.ToYourLeft)); Assert.IsFalse(Dogs.OutOfTheWay(0f)); Assert.IsFalse(Dogs.OutOfTheWay(40f), "behind the tool");
            Assert.IsTrue(Dogs.OutOfTheWay(170f), "from behind it gives you no detour");
            // Its back shows above the bottom edge of the narrowest view the settings allow, 50 degrees high.
            float ahead = Dogs.Beside * Mathf.Cos(Dogs.ToYourLeft * Mathf.Deg2Rad); Assert.Less(Mathf.Atan2(PlayerController.EyeHeight - 0.75f, ahead) * Mathf.Rad2Deg, 25f);
            // What it saves by stopping short of you, it stands longer: no more wool in a minute than before.
            float saved = 2f * (Dogs.Beside - Dogs.TakeRange) / Dogs.RunSpeed; Assert.That(Dogs.TakeSeconds - 0.35f, Is.InRange(saved - 0.25f, saved + 0.05f));
        }

        // Every dog surges and eases in its own time, but over a while carries exactly what the economy says.
        [Test]
        public void EveryDogAveragesTheUsualSpeed([Values(0, 1, 2, 3)] int index)
        {
            double sum = 0; int n = 0;
            for (float t = 0f; t < 2f * Mathf.PI / 0.9f * 10f; t += 0.01f, n++) sum += Dogs.Pace(index, t);
            Assert.AreEqual(1.0, sum / n, 0.001);
        }

        // Standing or lying, a dog rests on the ground: not sunk into it and not floating.
        [Test]
        public void ItsPawsMeetTheGround([Values(false, true)] bool lying)
        {
            var root = new GameObject("test").transform;
            var dog = Dogs.Display(root, Vector3.zero, Quaternion.identity, false, lying);
            var r = dog.GetComponentInChildren<SkinnedMeshRenderer>();
            Assert.IsNotNull(r);
            var baked = new Mesh(); r.BakeMesh(baked, true);
            float low = float.MaxValue, high = float.MinValue;
            foreach (var v in baked.vertices) { float y = r.transform.TransformPoint(v).y; low = Mathf.Min(low, y); high = Mathf.Max(high, y); }
            Object.DestroyImmediate(baked); Object.DestroyImmediate(root.gameObject);
            Assert.That(low, Is.InRange(-0.075f, 0.02f));
            Assert.That(high, lying ? Is.InRange(0.40f, 0.62f) : Is.InRange(0.68f, 0.85f));
        }

        // What it fetches is seen: a bundle at its mouth, off the grass, that leaves its eyes free.
        [Test]
        public void TheWoolHangsFromItsMouth([Values(0.05f, 1f)] float share, [Values(false, true)] bool running)
        {
            var root = new GameObject("test").transform;
            var dog = Dogs.Display(root, Vector3.zero, Quaternion.identity, running, false, 1.1f, 0, share);
            MeshRenderer wool = null; foreach (var r in dog.GetComponentsInChildren<MeshRenderer>()) wool = r;
            Assert.IsNotNull(wool); var b = wool.bounds; Object.DestroyImmediate(root.gameObject);
            Assert.That(b.center.z, Is.InRange(0.38f, 0.62f)); Assert.Greater(b.min.y, 0.15f); Assert.Less(b.max.y, 0.70f);
            Assert.That(b.size.x, Is.InRange(0.18f, 0.46f));
        }

        [Test]
        public void ItCarriesNothingOnTheWayOut()
        {
            var root = new GameObject("test").transform; var dog = Dogs.Display(root, Vector3.zero, Quaternion.identity, true);
            Assert.AreEqual(0, dog.GetComponentsInChildren<MeshRenderer>().Length); Object.DestroyImmediate(root.gameObject);
        }

        [Test]
        public void FarOffAMouthfulIsAThirdOfTheTriangles()
        {
            var near = Tufts.MouthfulMesh(8); var far = Tufts.MouthfulMesh(8, far: true);
            long all = near.GetIndexCount(0) / 3, few = far.GetIndexCount(0) / 3; Debug.Log($"[dogs] mouthful {all} triangles, far off {few}");
            Assert.Less(few, all * 0.45f);
            Assert.Less((near.bounds.center - far.bounds.center).magnitude, 0.03f); Assert.Less((near.bounds.size - far.bounds.size).magnitude, 0.08f, "the same shape");
            Object.DestroyImmediate(near); Object.DestroyImmediate(far);
        }
    }
}

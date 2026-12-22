using System.Collections.Generic;
using NUnit.Framework;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class FlockTests
    {
        Transform root;

        [SetUp] public void Before() { Solids.Reset(); root = new GameObject("test").transform; }
        [TearDown] public void After() { foreach (var m in root.GetComponentsInChildren<MeshFilter>()) if (m.GetComponentInParent<Flock>() == null && m.name != "Cube") Object.DestroyImmediate(m.sharedMesh); Object.DestroyImmediate(root.gameObject); Solids.Reset(); }

        [Test]
        public void TheEweAndHerSkeletonBelongTogether()
        {
            var s = EweRig.Shape.Load();
            Assert.IsNotNull(s, "Ewe, EweFar and EweRig.bytes must come from the same build");
            Assert.AreEqual(EweRig.Bones, s.Parent.Length);
            Assert.Less(s.Near.triangles.Length / 3, 7000); Assert.Less(s.Far.triangles.Length / 3, 1300);
            for (int i = 0; i < s.Parent.Length; i++) Assert.Less(s.Parent[i], i, "a parent comes before its child");
            foreach (var w in s.Near.boneWeights) Assert.AreEqual(1f, w.weight0 + w.weight1 + w.weight2 + w.weight3, 0.01f);
        }

        /// <summary>The farm with all that stands on it, as WorldBuilder makes it, and the press and the lorry.</summary>
        void Farm()
        {
            Scenery.Build(root); // walls, bridge and rocks make themselves solid
            foreach (var n in WorldBuilder.SolidModels)
            {
                var mesh = MeshBytes.Load("Models/" + n);
                if (n == "Fence" || n == "Trees" || n == "Oak") Land.Drape(mesh);
                Solids.Add(mesh, Matrix4x4.identity);
                if (n == "Hoof") Solids.AddWhole(mesh);
            }
            foreach (var n in new[] { "Baler", "Truck" }) Solids.Add(MeshBytes.Load("Models/" + n), Matrix4x4.identity, Solids.Layer.Baler);
        }

        /// <summary>How far a circle at p is from her capsule; below 0 they overlap.</summary>
        static float Gap(Solids.Mover m, Vector2 p, float radius)
        {
            var e = m.B - m.A; var q = p - m.A;
            return (q - e * Mathf.Clamp01(Vector2.Dot(q, e) / e.sqrMagnitude)).magnitude - m.Radius - radius;
        }

        /// <summary>A player who strolls through the flock, group after group.</summary>
        static Vector2 Visitor(float t)
        {
            var c = ((int)(t / 60f) % 3) switch { 0 => new Vector2(126f, 36f), 1 => new Vector2(161f, 15f), _ => new Vector2(150f, 97f) };
            return c + new Vector2(Mathf.Sin(t * 0.21f), Mathf.Cos(t * 0.13f)) * 7f;
        }

        // The feet as they are drawn, after the bones are bent: a foot on the ground does not move, and it is on the ground.
        [Test]
        public void StandingFeetStayWhereTheyAre([Values(false, true)] bool disturbed)
        {
            Farm();
            var f = Flock.Create(root, null);
            var spot = new Vector3[f.Count * 4]; var was = new bool[f.Count * 4]; var at = new Vector2[f.Count];
            string worst = ""; float slide = 0f, off = 0f, walked = 0f; int steps = 0;
            for (int i = 0; i < f.Count; i++) at[i] = f.Position(i);
            for (float t = 0f; t < 20f; t += 1f / 60f)
            {
                f.StepAll(1f / 60f, disturbed ? Visitor(t * 3f) : (Vector2?)null);
                for (int i = 0; i < f.Count; i++)
                {
                    walked += (f.Position(i) - at[i]).magnitude; at[i] = f.Position(i);
                    for (int l = 0; l < 4; l++)
                    {
                        int k = i * 4 + l; var toe = f.Toe(i, l); bool down = f.Planted(i, l);
                        if (down)
                        {
                            if (!was[k]) { spot[k] = toe; steps++; }
                            float s = new Vector2(toe.x - spot[k].x, toe.z - spot[k].z).magnitude;
                            if (s > slide) { slide = s; worst = $"ewe {i} leg {l} at {t:F1} s, {f.Speed(i):F2} m/s"; }
                            off = Mathf.Max(off, Mathf.Abs(toe.y - Land.Height(toe.x, toe.z)));
                        }
                        was[k] = down;
                    }
                }
            }
            TestContext.WriteLine($"walked {walked:F1} m in {steps} steps, worst slide {slide * 1000f:F1} mm ({worst}), worst height {off * 1000f:F1} mm");
            Assert.Greater(walked, 10f, "somebody must have walked for this to mean anything");
            Assert.Less(slide, 0.02f);
            Assert.Less(off, 0.03f);
        }

        // Left hind, left fore, right hind, right fore, evenly spaced; and each foot down for most of the stride.
        [Test]
        public void AWalkHasFourBeats()
        {
            var order = new List<int>(); var lifted = new HashSet<int>(); int down = 0, all = 0;
            for (float t = 2.8f; t < 2.8f + 0.931f; t += 0.0133f)
            {
                var go = Flock.Display(root, new Vector2(135f, 21f), 270f, Flock.Showing.Walk, t); var f = go.GetComponent<Flock>();
                for (int l = 0; l < 4; l++) { all++; if (f.Planted(0, l)) down++; }
                for (int l = 0; l < 4; l++)
                    if (!f.Planted(0, l)) lifted.Add(l);
                    else if (lifted.Remove(l)) order.Add(l);
                Object.DestroyImmediate(go);
            }
            Assert.That(down / (float)all, Is.InRange(0.58f, 0.68f));
            Assert.AreEqual(4, order.Count);
            int from = order.IndexOf(EweRig.LH);
            Assert.AreEqual(new[] { EweRig.LH, EweRig.LF, EweRig.RH, EweRig.RF }, new[] { order[from], order[(from + 1) % 4], order[(from + 2) % 4], order[(from + 3) % 4] });
        }

        [Test]
        public void TenMinutesOnTheFarm([Values(false, true)] bool disturbed)
        {
            Farm();
            var f = Flock.Create(root, null);
            float apart = 99f, bodies = 99f, crowded = 0f, edge = 99f, still = 0f; int samples = 0, near = 0;
            var last = new Vector2[f.Count]; var walked = new float[f.Count];
            for (int i = 0; i < f.Count; i++) last[i] = f.Position(i);
            for (float t = 0f; t < 600f; t += 0.05f)
            {
                f.Step(0.05f, disturbed ? Visitor(t) : (Vector2?)null, 999f);
                for (int i = 0; i < f.Count; i++)
                {
                    var p = f.Position(i); walked[i] += (p - last[i]).magnitude;
                    Assert.LessOrEqual((p - last[i]).magnitude, 0.05f * 2.05f, "nobody jumps"); last[i] = p;
                    if (Mathf.Abs(f.Speed(i)) < 0.01f) still += 0.05f;
                    Assert.AreEqual(0f, Land.Water(p.x, p.y), "in the water");
                    if (samples % 5 == 0) { Assert.IsTrue(Land.Inside(p.x, p.y, out float d, out _)); edge = Mathf.Min(edge, d); }
                    Assert.Greater((p - new Vector2(122f, 53f)).magnitude, 9f, "in the camp");
                    var m = f.Mover(i);
                    Assert.IsFalse(Solids.Filled(p.x, p.y) || Solids.Filled(m.A.x, m.A.y) || Solids.Filled(m.B.x, m.B.y), $"inside something solid at {p}");
                    for (int j = 0; j < f.Count; j++) if (j != i) for (int k = 0; k <= 4; k++) bodies = Mathf.Min(bodies, Gap(f.Mover(j), Vector2.Lerp(m.A, m.B, k / 4f), m.Radius));
                    float best = 99f;
                    for (int j = 0; j < f.Count; j++) if (j != i) best = Mathf.Min(best, (p - f.Position(j)).magnitude);
                    apart = Mathf.Min(apart, best); if (best < 1.5f) crowded += 1f; if (best < 5f) near++;
                }
                samples++;
            }
            crowded /= samples * f.Count; float close = near / (float)(samples * f.Count); still /= 600f * f.Count;
            TestContext.WriteLine($"closest two {apart:F2} m, their sides {bodies:F2} m, under 1.5 m {crowded:P1} of the time, a neighbour within 5 m {close:P0}, standing {still:P0}, nearest the edge {edge:F1} m, walked {Mathf.Min(walked):F0} to {Mathf.Max(walked):F0} m");
            Assert.Greater(apart, 0.7f); Assert.Greater(bodies, -0.12f, "they walk through each other"); Assert.Less(crowded, 0.05f); Assert.Greater(close, 0.6f); Assert.Greater(edge, 0.6f);
            Assert.Greater(Mathf.Min(walked), 15f, "nobody is stuck for good");
        }

        // A wall across the pasture: nobody walks through it, and you cannot walk through a ewe.
        [Test]
        public void SolidThingsStopThem()
        {
            var box = GameObject.CreatePrimitive(PrimitiveType.Cube); box.transform.SetParent(root, false);
            box.transform.position = new Vector3(161f, Land.Height(161f, 15f) + 1f, 15f); box.transform.localScale = new Vector3(0.4f, 4f, 9f);
            Solids.Add(box);
            Assert.IsTrue(Solids.Filled(160.8f, 15f));
            var f = Flock.Create(root, null);
            for (float t = 0f; t < 300f; t += 0.05f)
            {
                var visitor = new Vector2(161f, 15f) + new Vector2(Mathf.Sin(t * 0.21f), Mathf.Cos(t * 0.13f)) * 6f;
                f.Step(0.05f, visitor, 999f);
                for (int i = 0; i < f.Count; i++)
                {
                    var p = f.Position(i) - new Vector2(161f, 15f);
                    Assert.IsFalse(Mathf.Abs(p.x) < 0.45f && Mathf.Abs(p.y) < 4.7f, $"a ewe stands in the wall at {p}, {t:F0} s");
                }
            }
            for (int i = 0; i < f.Count; i++)
            {
                var m = f.Mover(i); var mid = (m.A + m.B) * 0.5f; var side = (m.B - m.A).normalized; side = new Vector2(-side.y, side.x);
                var got = Solids.Move(mid + side * 1.2f, mid - side * 1.2f, 0.3f);
                Assert.Greater(Vector2.Dot(got - mid, side), 0.4f, "walked through a ewe");
                Assert.IsTrue(Solids.Movers.Contains(m));
            }
        }

        // Five minutes of running at one ewe after another: never inside one, and always a way out past them.
        [Test]
        public void YouNeitherWalkThroughThemNorGetTrapped()
        {
            Farm();
            const float R = Play.PlayerController.Radius;
            var f = Flock.Create(root, null); var you = Solids.Free(f.Position(0) + Vector2.one * 3f, R);
            float worst = 9f, least = 99f; string where = "";
            for (int s = 0; s < 9000; s++)
            {
                int who = s / 300 % f.Count;
                if (s % 300 == 0) you = Solids.Free(f.Position(who) + new Vector2(2f, 1f), R);
                float t = s / 30f; f.Step(1f / 30f, you, 999f);
                var to = f.Position(who) - you; float pace = s % 300 < 200 ? 5f : 0f; // runs at her, then stands still among them
                you = Solids.Move(you, you + to.normalized * Mathf.Min(pace / 30f, to.magnitude), R);
                for (int i = 0; i < f.Count; i++) { float g = Gap(f.Mover(i), you, R); if (g < worst) { worst = g; where = $"ewe {i} at {t:F1} s"; } }
                if (s % 15 != 0) continue;
                float far = 0f;
                for (int k = 0; k < 16 && far < 2f; k++)
                {
                    var at = you; var way = new Vector2(Mathf.Cos(k * 0.3927f), Mathf.Sin(k * 0.3927f));
                    for (int n = 0; n < 30; n++) at = Solids.Move(at, at + way * (5f / 30f), R);
                    far = Mathf.Max(far, (at - you).magnitude);
                }
                least = Mathf.Min(least, far);
            }
            TestContext.WriteLine($"deepest overlap {-worst * 100f:F1} cm ({where}), least way out in a second {least:F1} m");
            Assert.Greater(worst, -0.05f); Assert.Greater(least, 1.9f);
        }

        [Test]
        public void TheyMindYou()
        {
            var f = Flock.Create(root, null); var p = f.Position(0) + new Vector2(1.8f, 0.4f);
            for (float t = 0f; t < 8f; t += 1f / 30f) f.Step(1f / 30f, p, 999f);
            Assert.Greater((f.Position(0) - p).magnitude, Flock.FleeAt, "she walks off when you stand beside her");
        }

        // The muzzle of a grazing ewe is in the grass, not above it nor under the ground.
        [Test]
        public void GrazingReachesTheGrass([Values(0f, 1.3f, 2.9f)] float seconds)
        {
            var go = Flock.Display(root, new Vector2(161f, 15f), 40f, Flock.Showing.Graze, 2f + seconds);
            var m = go.GetComponent<Flock>().Muzzle(0);
            Assert.That(m.y - Land.Height(m.x, m.z), Is.InRange(-0.02f, 0.10f));
        }
    }
}

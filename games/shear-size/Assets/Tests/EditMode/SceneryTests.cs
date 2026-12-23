using System.Collections.Generic;
using NUnit.Framework;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class SceneryTests
    {
        GameObject root;

        [OneTimeSetUp] public void Build() { root = new GameObject("SceneryTest"); Scenery.Build(root.transform); }
        [OneTimeTearDown] public void Done() { foreach (var f in root.GetComponentsInChildren<MeshFilter>()) Object.DestroyImmediate(f.sharedMesh); Object.DestroyImmediate(root); Solids.Reset(); }

        /// <summary>Points on every near mesh, no further apart than `step`.</summary>
        IEnumerable<Vector3> Surface(float step, System.Func<Vector3, bool> near)
        {
            foreach (var f in root.GetComponentsInChildren<MeshFilter>())
            {
                if (f.name != "Solid" && f.name != "Leaves" && f.name != "LaneGate") continue;
                var v = f.sharedMesh.vertices; var t = f.sharedMesh.triangles;
                if (f.name == "LaneGate") for (int i = 0; i < v.Length; i++) v[i] = f.transform.TransformPoint(v[i]);
                for (int i = 0; i < t.Length; i += 3)
                {
                    Vector3 a = v[t[i]], b = v[t[i + 1]], c = v[t[i + 2]];
                    if (!near(a)) continue;
                    int n = Mathf.Clamp(Mathf.CeilToInt(Mathf.Max((b - a).magnitude, (c - a).magnitude) / step), 1, 60);
                    for (int p = 0; p <= n; p++) for (int q = 0; q <= n - p; q++) yield return a + (b - a) * (p / (float)n) + (c - a) * (q / (float)n);
                }
            }
        }

        [Test]
        public void TheEdgeIsClosedAllTheWayRound()
        {
            // The ring in steps of 10 cm; a step is covered when something stands on it about 0.8 m up.
            // The rails of the fence and gate are at 0.5 and 1 m with a wire between, hence the band.
            var ring = Land.Ring; const float bin = 0.1f; const float square = 4f;
            var at = new float[ring.Length + 1]; for (int i = 0; i < ring.Length; i++) at[i + 1] = at[i] + (ring[(i + 1) % ring.Length] - ring[i]).magnitude;
            var covered = new bool[Mathf.CeilToInt(at[ring.Length] / bin)];
            var near = new Dictionary<(int, int), List<int>>();
            for (int i = 0; i < ring.Length; i++)
            {
                Vector2 a = ring[i], b = ring[(i + 1) % ring.Length]; var seen = new HashSet<(int, int)>();
                for (float s = 0f; s <= 1f; s += 0.1f) { var p = Vector2.Lerp(a, b, s); for (int x = -1; x <= 1; x++) for (int z = -1; z <= 1; z++) seen.Add((Mathf.FloorToInt(p.x / square) + x, Mathf.FloorToInt(p.y / square) + z)); }
                foreach (var k in seen) { if (!near.TryGetValue(k, out var l)) near[k] = l = new List<int>(); l.Add(i); }
            }
            foreach (var p in Surface(0.08f, a => near.ContainsKey((Mathf.FloorToInt(a.x / square), Mathf.FloorToInt(a.z / square)))))
            {
                if (!near.TryGetValue((Mathf.FloorToInt(p.x / square), Mathf.FloorToInt(p.z / square)), out var parts)) continue;
                float up = p.y - Land.Height(p.x, p.z); if (up < 0.45f || up > 1.1f) continue;
                foreach (int i in parts)
                {
                    Vector2 a = ring[i], e = ring[(i + 1) % ring.Length] - a, q = new Vector2(p.x, p.z) - a; float s = Vector2.Dot(q, e) / e.sqrMagnitude;
                    if (s < -0.01f || s > 1.01f || (q - e * s).magnitude > 0.75f) continue;
                    covered[Mathf.Clamp((int)((at[i] + s * e.magnitude) / bin), 0, covered.Length - 1)] = true;
                }
            }
            int run = 0, worst = 0, where = 0;
            for (int i = 0; i < covered.Length * 2; i++) { run = covered[i % covered.Length] ? 0 : run + 1; if (run > worst && run <= covered.Length) { worst = run; where = i % covered.Length; } }
            Assert.LessOrEqual(worst * bin, 0.3f, $"a gap {where * bin:F0} m along the edge");
        }

        [Test]
        public void EverythingStandsOnTheGround()
        {
            // Each thing by itself: some of it is in the earth or touches the grass, and most of it shows.
            var points = new Dictionary<(int, int), List<Vector3>>();
            foreach (var p in Surface(0.35f, a => true))
            {
                var k = (Mathf.FloorToInt(p.x), Mathf.FloorToInt(p.z));
                if (!points.TryGetValue(k, out var l)) points[k] = l = new List<Vector3>();
                l.Add(p);
            }
            foreach (var (name, at, scale) in Scenery.Placed)
            {
                if (name == "lilies" || name == "bridge") continue;
                float low = 9f, high = -9f;
                for (int x = -1; x <= 1; x++) for (int z = -1; z <= 1; z++)
                    if (points.TryGetValue((Mathf.FloorToInt(at.x) + x, Mathf.FloorToInt(at.y) + z), out var l))
                        foreach (var p in l) { float up = p.y - Land.Height(p.x, p.z); low = Mathf.Min(low, up); high = Mathf.Max(high, up); }
                Assert.Less(low, 0.06f, $"{name} at {at} floats");
                Assert.Greater(high, name == "clints" || name == "stones" ? 0.04f : 0.12f, $"{name} at {at} is buried");
            }
            // The bridge meets the lane at either end.
            float mid = Land.BrookX(Land.BridgeZ);
            foreach (float end in new[] { -6.9f, 6.9f })
            {
                float road = -9f;
                foreach (var p in Surface(0.2f, a => Mathf.Abs(a.x - mid) < 9f && Mathf.Abs(a.z - Land.BridgeZ) < 3f))
                    if (Mathf.Abs(p.x - mid - end) < 0.3f && Mathf.Abs(p.z - Land.BridgeZ) < 1.2f) road = Mathf.Max(road, p.y);
                Assert.AreEqual(Land.Height(mid + end, Land.BridgeZ), road, 0.1f, "a step on to the bridge");
            }
        }

        [Test]
        public void ThePlayGroundTheLaneAndTheWaterAreClear()
        {
            foreach (var p in Surface(0.5f, a => true))
            {
                // Its middle is 6 m clear of the level ground; leaves may lean out.
                bool level = Land.FromLevel(p.x, p.z) < 4f, lane = Land.FromLane(p.x, p.z) < 2f;
                if (!level && !lane || p.y - Land.Height(p.x, p.z) < 0.03f || !Land.Inside(p.x, p.z, out float d, out _)) continue;
                Assert.IsFalse(level, $"something at {p} on the level ground");
                Assert.IsFalse(lane && d > 1.2f, $"something at {p} on the lane"); // the gate stands across it
            }
            foreach (var (name, at, _) in Scenery.Placed)
                if (Land.Water(at.x, at.y) > 0.02f) Assert.That(name, Does.StartWith("reeds").Or.EqualTo("stones").Or.EqualTo("lilies").Or.EqualTo("bridge").Or.EqualTo("rough").Or.EqualTo("fern").Or.StartWith("boulder"), $"{name} in the water at {at}");
            Assert.IsFalse(Scenery.Free(0f, 0f, 0.5f)); Assert.IsFalse(Scenery.Free(150f, 67f, 0.5f)); Assert.IsFalse(Scenery.Free(Land.Pond.x, Land.Pond.y, 0.5f));
        }

        [Test]
        public void TheFarWoodsAreCheapAndRooted()
        {
            var centre = new Vector2(40f, 0f); var woods = FarTrees.Build(root.transform, centre);
            Assert.AreEqual(1, woods.GetComponentsInChildren<Renderer>().Length, "one draw for all of them");
            var mesh = woods.GetComponent<MeshFilter>().sharedMesh; var foot = mesh.vertices; var uv = new List<Vector4>(); mesh.GetUVs(0, uv);
            Assert.That(mesh.GetIndexCount(0) / 3, Is.InRange(2000, 9000), "triangles");
            TestContext.WriteLine($"{foot.Length / 4} far trees, {mesh.GetIndexCount(0) / 3} triangles");
            var kinds = new HashSet<int>();
            for (int k = 0; k < foot.Length; k += 4)
            {
                float into = Land.Height(foot[k].x, foot[k].z) - foot[k].y, half = -uv[k].x, high = uv[k + 2].y;
                Assert.That(into, Is.InRange(0.1f, 0.25f * high), $"the tree at {foot[k]} hangs in the air or is buried");
                Assert.That(Vector2.Distance(new Vector2(foot[k].x, foot[k].z), centre), Is.InRange(FarTrees.Nearest, FarTrees.Furthest));
                Assert.That(half, Is.InRange(1.5f, 15f)); Assert.That(high, Is.InRange(3f, 25f)); // of the card: a spruce fills less than half of its own
                // All four corners in one cell of the picture sheet, in its lower half: the upper is the spruces' boughs.
                int cell = Mathf.FloorToInt(uv[k].z * 4f) + 4 * Mathf.FloorToInt(uv[k].w * 4f); kinds.Add(cell); Assert.Less(cell, 8);
                for (int e = 1; e < 4; e++) Assert.AreEqual(cell, Mathf.FloorToInt(uv[k + e].z * 4f) + 4 * Mathf.FloorToInt(uv[k + e].w * 4f));
            }
            Assert.AreEqual(8, kinds.Count, "every kind of tree grows somewhere");
        }

        [Test]
        public void RocksAndTrunksStopAWalker()
        {
            Assert.IsTrue(Solids.Filled(-116f, 60f) || Solids.Blocked(new Vector2(-112.2f, 60f), 0.4f), "the tor");
            Solids.Move(new Vector2(-106f, 60f), new Vector2(-126f, 60f), 0.35f);
            Assert.Greater(Solids.Move(new Vector2(-106f, 60f), new Vector2(-122f, 60f), 0.35f).x, -115f, "walked through the tor");
        }
    }
}

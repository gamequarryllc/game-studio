using NUnit.Framework;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class SweaterTests
    {
        static Mesh Sweater(out GameObject root)
        {
            root = new GameObject("SweaterTest");
            var sweater = Ending.BuildSweater(root.transform);
            var filter = sweater.GetComponent<MeshFilter>();
            return filter != null ? filter.sharedMesh : null;
        }

        [Test]
        public void TheSweaterLoadsWithItsKnitCoordinates()
        {
            var mesh = Sweater(out var root);
            Assert.IsNotNull(mesh, "Models/Sweater is missing or cut short");
            Assert.AreEqual(mesh.vertexCount, mesh.uv.Length, "the shader draws every stitch from the UVs");
            Assert.AreEqual(mesh.vertexCount, mesh.tangents.Length);
            Assert.AreEqual(mesh.vertexCount, mesh.colors32.Length);
            Assert.Less(mesh.triangles.Length / 3, 80000, "the sweater must stay light enough for a phone");
            Object.DestroyImmediate(root);
        }

        // Shorn or not, no wool may poke through: the shell clears the full fleece, lumps and all.
        [Test]
        public void TheSweaterClearsTheFullFleece()
        {
            var mesh = Sweater(out var root);
            Assert.IsNotNull(mesh);
            var v = mesh.vertices; var c = mesh.colors32;
            int checkedCount = 0;
            for (int i = 0; i < v.Length; i++)
            {
                // The shell itself (not the rolled welts), away from the three openings.
                if (c[i].b > 127 || v[i].x < -78f || v[i].x > 91f) continue;
                float skin = SheepShape.Skin(v[i].x, v[i].z);
                if (skin < 0.5f) continue;
                float fleece = skin + SheepShape.OriginalWool(v[i].x, v[i].z);
                Assert.GreaterOrEqual(v[i].y, fleece, $"wool shows through at ({v[i].x:F0}, {v[i].z:F0})");
                checkedCount++;
            }
            Assert.Greater(checkedCount, 10000);
            Object.DestroyImmediate(root);
        }

        // Feet stand on the knit: never under a vertex of the shell, and never above the fleece on nothing.
        [Test]
        public void TheKnitSurfaceIsTheTopOfTheSweater()
        {
            var mesh = Sweater(out var root);
            var clock = System.Diagnostics.Stopwatch.StartNew();
            var knit = new KnitSurface(mesh);
            TestContext.WriteLine($"knit surface built in {clock.Elapsed.TotalMilliseconds:F1} ms");
            var v = mesh.vertices; var c = mesh.colors32;
            float highest = 0f;
            for (int i = 0; i < v.Length; i++)
            {
                if (c[i].b > 127) continue; // the welts are tubes: they have an underside
                Assert.GreaterOrEqual(knit.Height(v[i].x, v[i].z), v[i].y - 0.02f, $"({v[i].x}, {v[i].z})");
                highest = Mathf.Max(highest, v[i].y);
            }
            for (float x = -90f; x < 120f; x += 3.3f)
            for (float z = -60f; z < 60f; z += 3.3f)
                Assert.LessOrEqual(knit.Height(x, z), highest + 1f);
            Assert.AreEqual(-1f, knit.Height(118f, 52f), "no knit over the camp");
            Assert.AreEqual(-1f, knit.Height(500f, 0f));
            Object.DestroyImmediate(root);
        }

        [Test]
        public void TheOrbitStaysLowAndOutsideTheFactory()
        {
            for (float azimuth = Ending.StartAzimuth; azimuth <= Ending.HeroAzimuth + 8f; azimuth += 2f)
            {
                var eye = Ending.OrbitEye(azimuth);
                Assert.Less(eye.y, 16f, "a low orbit just over the hillside, not an aerial view");
                Assert.AreEqual(0f, SheepShape.Skin(eye.x, eye.z), 1e-3f, "the camera never passes through the sheep");
                Assert.Greater(Vector2.Distance(new Vector2(eye.x, eye.z), new Vector2(27f, 0f)), 150f);
            }
        }
    }
}

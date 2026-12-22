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

        [Test]
        public void TheOrbitStaysLowAndOutsideTheFactory()
        {
            for (float azimuth = Ending.StartAzimuth; azimuth <= Ending.HeroAzimuth + 8f; azimuth += 2f)
            {
                var eye = Ending.OrbitEye(azimuth);
                Assert.Less(eye.y, 10f, "a low orbit, not an aerial view");
                Assert.AreEqual(0f, SheepShape.Skin(eye.x, eye.z), 1e-3f, "the camera never passes through the sheep");
                Assert.Greater(Vector2.Distance(new Vector2(eye.x, eye.z), new Vector2(27f, 0f)), 150f);
            }
        }
    }
}

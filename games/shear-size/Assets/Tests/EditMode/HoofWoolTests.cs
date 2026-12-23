using System.Collections.Generic;
using NUnit.Framework;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class HoofWoolTests
    {
        [Test]
        public void LocksOfWoolHangFromTheFleeceOverTheHair()
        {
            var mesh = MeshBytes.Load("Models/Hoof"); int before = mesh.vertexCount, tris = mesh.triangles.Length / 3;
            var watch = System.Diagnostics.Stopwatch.StartNew(); HoofWool.Dress(mesh); watch.Stop();
            var pos = mesh.vertices; var col = mesh.colors32; var uv = new List<Vector4>(); mesh.GetUVs(0, uv);
            Debug.Log($"[hoof] {before} verts and {tris} triangles, {pos.Length - before} and {mesh.triangles.Length / 3 - tris} more, in {watch.ElapsedMilliseconds} ms");
            Assert.AreEqual(pos.Length, uv.Count);
            int locks = 0;
            for (int i = before; i < pos.Length; i++)
            {
                Assert.That(col[i].b, Is.InRange(120, 129));
                Assert.Greater(pos[i].y, 0f, "none reaches into the ground");
                if (col[i].b != 120) continue;
                locks++;
                Assert.Greater(SheepShape.OriginalWool(uv[i].z, uv[i].w), 0f, "it is rooted where there is wool, or it would never be shorn");
            }
            Assert.Greater(locks, 200, "hoof.py and HoofWool agree about the skin");
            Object.DestroyImmediate(mesh);
        }
    }
}

using NUnit.Framework;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class DoorTests
    {
        /// <summary>The door of a press turns on its pin and nothing else of the press moves; shut again, it is as it was.</summary>
        [Test]
        public void ThePressDoorTurnsOnItsHinge([Values("Baler", "Baler2")] string name)
        {
            var mesh = MeshBytes.Load("Models/" + name); var shut = mesh.vertices; var normals = mesh.normals; var door = SwingDoor.Of(mesh, "Models/" + name);
            Assert.IsNotNull(door, "no door"); door.Turn(90f); var open = mesh.vertices; int first = shut.Length; float tall = 0f, reach = 0f;
            for (int i = 0; i < shut.Length; i++)
            {
                Assert.AreEqual(shut[i].y, open[i].y, 1e-4f, "it only turns"); if ((shut[i] - open[i]).sqrMagnitude < 1e-8f) continue;
                first = Mathf.Min(first, i); tall = Mathf.Max(tall, open[i].y); reach = Mathf.Max(reach, open[i].z - shut[i].z);
                Assert.IsTrue(mesh.bounds.Contains(open[i]), "out of the mesh's box: it would vanish");
            }
            int points = shut.Length - first; Debug.Log($"[door] {name}: {points} points, {tall:F2} m high, comes {reach:F2} m out");
            Assert.That(points, Is.InRange(300, 1500)); Assert.Less(tall, 1.05f); Assert.That(reach, Is.InRange(0.55f, 0.85f), "out of the press, not into it");
            door.Turn(0f); var again = mesh.vertices; var n = mesh.normals; for (int i = 0; i < shut.Length; i++) { Assert.Less((shut[i] - again[i]).magnitude, 1e-4f); Assert.Less((normals[i] - n[i]).magnitude, 1e-3f); }
            Object.DestroyImmediate(mesh);
        }

        [Test]
        public void TheHydraulicBalerHasNone() => Assert.IsNull(SwingDoor.Of(MeshBytes.Load("Models/Baler3"), "Models/Baler3"));
    }
}

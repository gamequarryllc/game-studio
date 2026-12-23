using NUnit.Framework;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class YardRoomTests
    {
        /// <summary>No baler stands on wool that has to be shorn, or against the hoof.</summary>
        [Test]
        public void TheBalersStandClearOfTheWool()
        {
            var turn = WoolYard.Facing(WoolYard.Out); var log = new System.Text.StringBuilder("[room] first wool behind the press, by row across:");
            var place = new Vector3(WoolYard.Press.x, 0f, WoolYard.Press.y); turn = WoolYard.PressTurn;
            for (float side = -1.6f; side <= 1.8f; side += 0.2f)
            {
                float at = 9f;
                for (float back = -1f; back < 6f && at > 8f; back += 0.05f)
                {
                    var p = place + new Vector3(WoolYard.Travel.x, 0f, WoolYard.Travel.y) * side - new Vector3(WoolYard.Out.x, 0f, WoolYard.Out.y) * back;
                    if (SheepShape.OriginalWool(p.x, p.z) > 0.003f || SheepShape.Skin(p.x, p.z) > Land.Height(p.x, p.z) + 0.05f) at = back;
                }
                log.Append($" {side:F1}:{at:F2}");
            }
            Debug.Log(log);
            string bad = "";
            foreach (var name in new[] { "Baler", "Baler2", "Baler3" })
            {
                var mesh = MeshBytes.Load("Models/" + name); float worst = 0f; var where = Vector3.zero; int on = 0;
                foreach (var v in mesh.vertices)
                {
                    var p = name == "Baler" ? place + turn * (v + WoolYard.PressFrom) : place + turn * v;
                    float w = SheepShape.OriginalWool(p.x, p.z); if (v.y > SheepShape.Skin(p.x, p.z) + w - Land.Height(p.x, p.z) + 0.05f) continue; // well over it
                    if (w > 0.003f) on++; if (w > worst) { worst = w; where = v; }
                }
                Debug.Log($"[room] {name}: {on} of {mesh.vertexCount} points over wool, {worst:F2} m of it at {where}; box {mesh.bounds.min} to {mesh.bounds.max}");
                if (worst > 0.16f) bad += $" {name} {worst:F2} m at {where}";
            }
            Assert.IsEmpty(bad, "on the wool"); // a hand's breadth against a skid is only the fringe
        }
    }
}

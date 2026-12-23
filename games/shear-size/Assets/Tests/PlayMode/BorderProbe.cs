using System.Collections;
using System.IO;
using NUnit.Framework;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>The live game, thumb held forward: nobody gets off the farm or through the field gate.</summary>
    public class BorderProbe
    {
        WorldBuilder world;
        Game game;
        string path;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            Time.captureDeltaTime = 1f / 30f;
            LogAssert.ignoreFailingMessages = true;
            path = Path.Combine(Application.temporaryCachePath, "helpers-probe-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".save");
            File.Delete(path);
            world = WorldBuilder.Build();
            game = Game.Start(world);
            Haptics.Enabled = false;
            game.Input.Scripted = true;
            game.Cutter.enabled = false;
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator End()
        {
            Time.captureDeltaTime = 0f; Time.timeScale = 1f;
            Object.Destroy(game.Hud.gameObject);
            Object.Destroy(game.gameObject);
            Object.Destroy(world.gameObject);
            File.Delete(path);
            yield return null;
        }

        /// <summary>Walks from one point toward another and on for some seconds; the furthest off the farm it got, negative inside.</summary>
        IEnumerator Walk(Vector2 from, Vector2 toward, float turn, float seconds, System.Action<Vector3> each)
        {
            var way = toward - from; var p = game.Player;
            p.Place(new Vector3(from.x, 0f, from.y), Mathf.Atan2(way.x, way.y) * Mathf.Rad2Deg + turn, 0f);
            game.Input.Move = new Vector2(0f, 1f);
            for (float t = 0f; t < seconds; t += Time.deltaTime) { yield return null; each(p.Feet); }
            game.Input.Move = Vector2.zero;
        }

        [UnityTest, Timeout(600000)]
        public IEnumerator NobodyGetsOut()
        {
            int walks = 0, touched = 0; float worst = float.NegativeInfinity;
            foreach (var (kind, line) in Land.Edges)
            {
                float length = 0f; for (int i = 1; i < line.Length; i++) length += Vector2.Distance(line[i - 1], line[i]);
                int n = kind == Land.Edge.Gate ? 3 : Mathf.CeilToInt(length / 30f);
                for (int k = 0; k < n; k++)
                {
                    // Where the stile used to stand is one of the places on the wall.
                    float s = length * (kind == Land.Edge.Wall && k == 0 ? 0.23f : (k + 0.5f) / n); int j = 1;
                    while (j < line.Length - 1 && s > Vector2.Distance(line[j - 1], line[j])) { s -= Vector2.Distance(line[j - 1], line[j]); j++; }
                    Vector2 along = (line[j] - line[j - 1]).normalized, at = line[j - 1] + along * s, inward = new Vector2(-along.y, along.x);
                    if (!Land.Inside(at.x + inward.x * 3f, at.y + inward.y * 3f, out _, out _)) inward = -inward;
                    Vector2 from = at + inward * 5f;
                    for (float d = 5f; Solids.Blocked(from, 0.4f) && d > 1.5f; d -= 0.5f) from = at + inward * d;
                    foreach (float turn in new[] { 0f, 40f, -40f })
                    {
                        float near = float.PositiveInfinity, far = float.NegativeInfinity;
                        yield return Walk(from, at, turn, 5f, f =>
                        {
                            bool inside = Land.Inside(f.x, f.z, out float d, out _); d = Mathf.Abs(d);
                            near = Mathf.Min(near, d); far = Mathf.Max(far, inside ? -d : d);
                        });
                        walks++; if (near < 1.5f) touched++;
                        worst = Mathf.Max(worst, far);
                        Assert.Less(far, 0.3f, $"{kind} at {at}, turned {turn}: got off the farm, to {game.Player.Feet}");
                    }
                }
            }
            Debug.Log($"[probe] {walks} walks into the border, {touched} of them right up to it: the furthest out was {worst:F2} m");
            Assert.Greater(touched, walks * 0.7f, "most of them reach the border");
        }

        [UnityTest, Timeout(120000)]
        public IEnumerator TheFieldGateIsSolidAndTheGatewayOpen()
        {
            // The leaf stands open from the post at (124.6, 73.8) to (125.5, 69.3): into it from either side.
            float reached = float.NegativeInfinity;
            yield return Walk(new Vector2(121f, 71.5f), new Vector2(125f, 71.5f), 0f, 1.2f, f => { if (f.z > 69.6f && f.z < 73.6f) reached = Mathf.Max(reached, f.x); });
            Debug.Log($"[probe] into the open gate from the west: stopped at x = {reached:F2}");
            Assert.Less(reached, 125.2f, "through the gate from the west");
            float back = float.PositiveInfinity;
            yield return Walk(new Vector2(129f, 71.5f), new Vector2(125f, 71.5f), 0f, 1.2f, f => { if (f.z > 69.6f && f.z < 73.6f) back = Mathf.Min(back, f.x); });
            Debug.Log($"[probe] and from the east: stopped at x = {back:F2}");
            Assert.Greater(back, 124.8f, "through the gate from the east");
            float north = 0f;
            yield return Walk(new Vector2(115f, 70f), new Vector2(115f, 74f), 0f, 2f, f => north = Mathf.Max(north, f.z));
            Assert.Less(north, 74.1f, "through the field fence");
            yield return Walk(new Vector2(127.2f, 70f), new Vector2(127.2f, 78f), 0f, 2f, f => north = Mathf.Max(north, f.z));
            Assert.Greater(north, 77f, "the gateway is open");
        }
    }
}

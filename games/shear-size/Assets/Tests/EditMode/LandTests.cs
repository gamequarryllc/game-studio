using System.Collections.Generic;
using NUnit.Framework;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    /// <summary>The land under your feet, what stands on it, and that you can neither walk through it nor out of the farm.</summary>
    public class LandTests
    {
        const float R = PlayerController.Radius;

        int hollows;

        [OneTimeSetUp]
        public void Build()
        {
            var clock = System.Diagnostics.Stopwatch.StartNew();
            Land.Height(0f, 0f); double land = clock.Elapsed.TotalMilliseconds, spent = 0; string each = "";
            Solids.Reset();
            foreach (var n in WorldBuilder.SolidModels)
            {
                var mesh = MeshBytes.Load("Models/" + n);
                Assert.IsNotNull(mesh, n);
                if (n == "Fence" || n == "Trees" || n == "Oak") Land.Drape(mesh);
                double was = clock.Elapsed.TotalMilliseconds;
                Solids.Add(mesh, Matrix4x4.identity);
                spent += clock.Elapsed.TotalMilliseconds - was; each += $" {n} {clock.Elapsed.TotalMilliseconds - was:F0}";
                if (n == "Hoof") Solids.AddWhole(mesh);
            }
            foreach (var n in WorldBuilder.HollowModels) hollows += Solids.CloseHollows(MeshBytes.Load("Models/" + n).bounds, R);
            Debug.Log($"[land] heights {land:F0} ms, solid things {spent:F0} ms ({each} ), {clock.Elapsed.TotalMilliseconds - land:F0} ms with loading");
            Solids.Add(MeshBytes.Load("Models/Baler"), WoolYard.PressPlace, Solids.Layer.Baler);
        }

        [OneTimeTearDown] public void Clear() => Solids.Reset();

        static Vector2 Walk(Vector2 from, Vector2 to, float seconds = 12f, float speed = 8f)
        {
            var at = from;
            for (float t = 0f; t < seconds && (to - at).magnitude > 0.3f; t += 1f / 30f) at = Solids.Move(at, at + (to - at).normalized * Mathf.Min(speed / 30f, (to - at).magnitude), R);
            return at;
        }

        [Test]
        public void GroundIsLevelWhereTheGameIsPlayedAndRollsElsewhere()
        {
            for (float x = -90f; x <= 135f; x += 3f)
            for (float z = -64f; z <= 100f; z += 3f)
                if (SheepShape.Skin(x, z) > 0.05f || Vector2.Distance(new Vector2(x, z), new Vector2(121f, 52f)) < 12f) Assert.AreEqual(0f, Land.Height(x, z), 0.02f, $"level at {x}, {z}");
            float lo = 9f, hi = -9f;
            for (float x = -120f; x <= 170f; x += 4f)
            for (float z = -92f; z <= 116f; z += 4f) { lo = Mathf.Min(lo, Land.Height(x, z)); hi = Mathf.Max(hi, Land.Height(x, z)); }
            Assert.Greater(hi, 5f, "a knoll to climb"); Assert.Less(lo, -1.5f, "a pond");
            Assert.Greater(Land.Height(30f, 420f), 12f, "hills beyond");
        }

        [Test]
        public void YouCannotWalkThroughThings()
        {
            Assert.Less(Walk(new Vector2(110f, 78f), new Vector2(110f, 70f)).y, 90f);
            Assert.Greater(Walk(new Vector2(110f, 78f), new Vector2(110f, 70f), 3f).y, 74.2f, "the field fence");
            var by = WoolYard.Press; // from both sides
            Assert.Less(Walk(by - WoolYard.Out * 2f, by + WoolYard.Out * 2f, 0.4f).x, by.x, "the wool press");
            var lorry = new Solids.Mover { A = WoolYard.Tail[0], B = WoolYard.Tail[0] + WoolYard.Fore * 4f, Radius = 1.12f };
            Solids.Movers.Add(lorry);
            var stop = Walk(WoolYard.Tail[0] + WoolYard.Fore * 2f + WoolYard.Left * 4f, WoolYard.Tail[0] + WoolYard.Fore * 2f - WoolYard.Left * 1.5f, 0.9f);
            Solids.Movers.Remove(lorry);
            Assert.Greater(Vector2.Dot(stop - WoolYard.Tail[0], WoolYard.Left), 1.1f, "a wool lorry");
            // Across the muzzle from both sides: never inside the head.
            for (int k = 0; k < 24; k++)
            {
                float a = k * Mathf.PI / 12f; var from = new Vector2(124f, 11f) + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * 34f;
                if (SheepShape.Skin(from.x, from.y) > 0f || !Land.Inside(from.x, from.y, out _, out _)) continue;
                var p = Walk(Solids.Free(from, R), new Vector2(124f, 11f), 6f);
                if (SheepShape.Skin(p.x, p.y) <= 0f) Assert.Greater(HeadGround.Distance(p.x, p.y, out _), R - 0.05f, $"inside the head from {from}");
            }
        }

        [Test]
        public void NobodyLeavesTheFarm()
        {
            var rng = new System.Random(3);
            for (int k = 0; k < 80; k++)
            {
                float a = k * Mathf.PI / 40f; var way = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
                var at = new Vector2(25f, 12f) + way * 60f;
                for (int s = 0; s < 300; s++)
                {
                    float turn = a + ((float)rng.NextDouble() - 0.5f) * 1.6f;
                    at = Solids.Move(at, at + new Vector2(Mathf.Cos(turn), Mathf.Sin(turn)) * 13f * (s % 50 == 0 ? 0.3f : 0.033f), R); // now and then a long frame
                    Assert.IsTrue(Land.Inside(at.x, at.y, out float d, out _) && d > 0.3f, $"out at {at}");
                }
                Assert.LessOrEqual(Land.Water(at.x, at.y), 0.45f);
            }
        }

        /// <summary>Every spot you can get to on foot from the start, on a 0.4 m grid.</summary>
        static HashSet<Vector2Int> Reach()
        {
            const float g = 0.4f; var seen = new HashSet<Vector2Int>(); var open = new Queue<Vector2Int>();
            var start = new Vector2Int(Mathf.RoundToInt(WorldBuilder.StartFeet.x / g), Mathf.RoundToInt(WorldBuilder.StartFeet.z / g));
            seen.Add(start); open.Enqueue(start);
            while (open.Count > 0)
            {
                var c = open.Dequeue();
                foreach (var d in new[] { Vector2Int.up, Vector2Int.down, Vector2Int.left, Vector2Int.right })
                {
                    var n = c + d;
                    if (seen.Contains(n) || Solids.Blocked((Vector2)n * g, R)) continue;
                    seen.Add(n); open.Enqueue(n);
                }
            }
            return seen;
        }

        [Test]
        public void NowhereOnTheSheepIsRoomYouCannotLeave()
        {
            Assert.Greater(hollows, 0, "the head and the horns were hollow");
            var reach = Reach(); var shut = new List<Vector2>();
            for (int i = Mathf.RoundToInt(-100f / 0.4f); i <= Mathf.RoundToInt(145f / 0.4f); i++)
            for (int j = Mathf.RoundToInt(-70f / 0.4f); j <= Mathf.RoundToInt(70f / 0.4f); j++)
            {
                var c = new Vector2Int(i, j);
                if (!reach.Contains(c) && !Solids.Blocked((Vector2)c * 0.4f, R)) shut.Add((Vector2)c * 0.4f);
            }
            Assert.IsEmpty(shut, $"{hollows} squares closed, still shut in: " + string.Join(" ", shut.GetRange(0, Mathf.Min(20, shut.Count))));
        }

        [Test]
        public void EverywhereThatMattersCanBeReached()
        {
            Assert.IsFalse(Solids.Blocked(new Vector2(WorldBuilder.StartFeet.x, WorldBuilder.StartFeet.z), R), "the start is clear");
            var reach = Reach();
            bool At(float x, float z) { for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) if (reach.Contains(new Vector2Int(Mathf.RoundToInt(x / 0.4f) + i, Mathf.RoundToInt(z / 0.4f) + j))) return true; return false; }
            Assert.IsTrue(At(118f, 53.2f), "the basket ring");
            Assert.IsTrue(At(100f, 78f), "through the gate to the field");
            Assert.IsTrue(At(24f, 78f), "the mill yard"); Assert.IsTrue(At(0f, 66f), "beside the sheep");
            Assert.IsTrue(At(-116f, 60f), "the knoll"); Assert.IsTrue(At(140f, -60f), "the pond"); Assert.IsTrue(At(0f, 0f), "on the sheep's back");
            foreach (var t in Chutes.Tops) Assert.IsTrue(At(t.top.x, t.top.y), t.id);

            // Wool nobody can get near enough to cut could never be finished.
            var all = new double[BodyParts.Count]; var lost = new double[BodyParts.Count]; double sum = 0, gone = 0;
            for (float x = -95f; x < 125f; x += 0.5f)
            for (float z = -66f; z < 66f; z += 0.5f)
            {
                float w = SheepShape.OriginalWool(x, z);
                if (w <= 0.01f) continue;
                int p = (int)BodyParts.PartAt(x, z); all[p] += w; sum += w;
                bool near = false;
                for (int i = -4; i <= 4 && !near; i++) for (int j = -4; j <= 4 && !near; j++)
                    near = i * i + j * j <= 16 && reach.Contains(new Vector2Int(Mathf.RoundToInt(x / 0.4f) + i, Mathf.RoundToInt(z / 0.4f) + j));
                if (!near) { lost[p] += w; gone += w; }
            }
            TestContext.WriteLine($"{sum * 0.25 / Wool.WoolField.WoolUnitM3:F0} wool on the sheep");
            for (int p = 0; p < all.Length; p++) if (lost[p] > 0) TestContext.WriteLine($"{(BodyParts.Part)p}: {100 * lost[p] / all[p]:F2}% out of reach");
            TestContext.WriteLine($"in all {100 * gone / sum:F2}% out of reach");
            for (int p = 0; p < all.Length; p++) Assert.LessOrEqual(lost[p], all[p] * 0.02, ((BodyParts.Part)p).ToString());
        }

        /// <summary>Standing on uncut wool, half of it, or the skin beside the head and the horns, your eyes are outside both.</summary>
        [Test]
        public void YourEyesAreNeverInsideTheHeadOrAHorn()
        {
            // Every triangle by the half metres it covers, seen from above.
            var over = new Dictionary<Vector2Int, List<(Vector3, Vector3, Vector3)>>();
            foreach (var n in WorldBuilder.HollowModels)
            {
                var mesh = MeshBytes.Load("Models/" + n); var v = mesh.vertices; var t = mesh.triangles;
                for (int i = 0; i < t.Length; i += 3)
                {
                    Vector3 a = v[t[i]], b = v[t[i + 1]], c = v[t[i + 2]];
                    if (Mathf.Min(a.x, Mathf.Min(b.x, c.x)) > 106f) continue;
                    for (int x = Mathf.FloorToInt(Mathf.Min(a.x, Mathf.Min(b.x, c.x)) * 2f); x <= Mathf.FloorToInt(Mathf.Max(a.x, Mathf.Max(b.x, c.x)) * 2f); x++)
                    for (int z = Mathf.FloorToInt(Mathf.Min(a.z, Mathf.Min(b.z, c.z)) * 2f); z <= Mathf.FloorToInt(Mathf.Max(a.z, Mathf.Max(b.z, c.z)) * 2f); z++)
                    {
                        var key = new Vector2Int(x, z);
                        if (!over.TryGetValue(key, out var list)) over[key] = list = new List<(Vector3, Vector3, Vector3)>();
                        list.Add((a, b, c));
                    }
                }
            }
            bool Inside(Vector3 p)
            {
                if (!over.TryGetValue(new Vector2Int(Mathf.FloorToInt(p.x * 2f), Mathf.FloorToInt(p.z * 2f)), out var list)) return false;
                int turns = 0;
                foreach (var (a, b, c) in list)
                {
                    float area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x); if (Mathf.Abs(area) < 1e-9f) continue;
                    float u = ((p.x - a.x) * (c.z - a.z) - (p.z - a.z) * (c.x - a.x)) / area, w = ((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)) / area;
                    if (u < 0f || w < 0f || u + w > 1f || a.y + (b.y - a.y) * u + (c.y - a.y) * w < p.y) continue;
                    turns += area > 0f ? 1 : -1;
                }
                return turns != 0;
            }
            foreach (float left in new[] { 1f, 0.5f, 0f })
            {
                float Feet(Vector2 p) => SheepShape.Skin(p.x, p.y) + Mathf.Max(0f, left * SheepShape.OriginalWool(p.x, p.y) - PlayerController.SinkIn);
                int room = 0, was = 0, wrong = 0; string where = null, old = "";
                for (float x = 76f; x < 104f; x += 0.2f)
                for (float z = -20f; z < 28f; z += 0.2f)
                {
                    var p = new Vector2(x, z);
                    if (SheepShape.Skin(x, z) < 0.05f || Solids.Blocked(p, R)) continue;
                    bool inside = false; float y = Feet(p) + PlayerController.EyeHeight;
                    foreach (var o in new[] { Vector2.zero, new Vector2(0.13f, 0f), new Vector2(-0.13f, 0f), new Vector2(0f, 0.13f), new Vector2(0f, -0.13f) }) inside |= Inside(new Vector3(x + o.x, y, z + o.y)) || Inside(new Vector3(x + o.x, y + 0.3f, z + o.y));
                    if (inside) { was++; old += $" {p}"; }
                    if (Solids.Blocked(p, R, null, Feet)) continue;
                    room++;
                    if (inside) { wrong++; where ??= $"{p} eyes at {y:F1}"; }
                }
                TestContext.WriteLine($"{left:P0} of the wool: {room} spots to stand on, eyes inside at {wrong}; at {was} if only what is over the skin were solid:{old}");
                Assert.AreEqual(0, wrong, where);
            }
        }
    }
}

using System.Collections;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>The live camp at every stage: the lorries keep to the timetable and to their road, and carry what was sold. Pictures go to $SHOTS_DIR when there is one.</summary>
    public class WoolLineProbe
    {
        WorldBuilder world; Game game; string path; RenderTexture rt;
        const int W = 2556, H = 1179; // an iPhone 15 Pro's
        static string Dir => System.Environment.GetEnvironmentVariable("SHOTS_DIR");
        static bool Pictures => !string.IsNullOrEmpty(Dir) && SystemInfo.graphicsDeviceType != UnityEngine.Rendering.GraphicsDeviceType.Null;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            Time.captureDeltaTime = 1f / 30f;
            LogAssert.ignoreFailingMessages = true;
            path = Path.Combine(Application.temporaryCachePath, "wool-line.save"); File.Delete(path);
            world = WorldBuilder.Build(); game = Game.Start(world);
            Haptics.Enabled = false; game.Input.Scripted = true;
            if (Pictures)
            {
                rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
                world.Camera.targetTexture = rt;
                var canvas = game.Hud.GetComponent<Canvas>();
                canvas.renderMode = RenderMode.ScreenSpaceCamera; canvas.worldCamera = world.Camera; canvas.planeDistance = world.Camera.nearClipPlane * 1.02f;
            }
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator End()
        {
            Time.captureDeltaTime = 0f;
            if (rt != null) { world.Camera.targetTexture = null; rt.Release(); Object.Destroy(rt); }
            Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject);
            File.Delete(path);
            yield return null;
        }

        // What is owned at each stage of the camp, and the wool a second that comes in.
        static readonly (string name, int press, int truck, double wool)[] Stages =
        {
            ("1-by-hand", 0, 0, 9), ("2-belt", 1, 1, 14), ("3-crane", 3, 3, 34), ("4-long-lorry", 6, 5, 110), ("5-three-layers", 10, 9, 700),
        };
        static readonly int[] StageNumbers = { 0, 1, 2, 3, 4 };

        void Set(int press, int truck)
        {
            var s = game.State; s.Baler = false; game.Basket.Clear(); game.Basket.Line.Step(0, 0f);
            s.Baler = true; s.Levels["press"] = press; s.Levels["truck"] = truck; s.Levels["lorryseen"] = 0; s.Pile = s.Pressed = 0; s.TruckTimer = 4f; s.Coins = 0;
        }

        [UnityTest, Timeout(900000)]
        public IEnumerator EveryLoadSoldLeavesOnALorry([ValueSource(nameof(StageNumbers))] int stage)
        {
            var (name, press, truck, wool) = Stages[stage];
            game.Player.Place(new Vector3(124.5f, 0f, 57.5f), 210f, -6f);
            Set(press, truck);
            var line = game.Basket.Line; int sold = 0, empty = 0, late = 0, most = 0; double paid = 0;
            game.State.Sent += (bales, loose, pay) =>
            {
                sold++; paid += pay;
                int went = -1; foreach (var l in line.Where()) if (l.leaving && (l.nose - WoolYard.Tail[0]).magnitude < 14f) went = Mathf.Max(went, l.bales);
                if (went < 0) { late++; Debug.Log($"[camp] {name}: nobody there for sale {sold}: " + All(line)); } else if (went == 0 && bales > game.State.TruckLoad / WoolLine.Room(truck)) empty++;
                most = Mathf.Max(most, went);
            };
            // The same economy with nobody watching: the show must not change a coin.
            var alone = new GameState { Baler = true, TruckTimer = 4f }; alone.Levels["press"] = press; alone.Levels["truck"] = truck;
            float close = 99f; int told = 0;
            for (float t = 0f; t < 72f; t += Time.deltaTime)
            {
                float dt = Time.deltaTime;
                game.State.Pile += wool * dt; alone.Pile += wool * dt;
                yield return null;
                alone.Tick(Time.deltaTime);
                var all = new List<(Vector2 a, Vector2 b)>(); foreach (var l in line.Where()) all.Add((l.tail, l.nose));
                for (int i = 0; i < all.Count; i++) for (int j = 0; j < i; j++) { float g = Gap(all[i], all[j]); close = Mathf.Min(close, g); if (g < 2.15f && told++ % 20 == 0 && told < 200) Debug.Log($"[camp] {name} at {t:F1} s: {g:F2} m between " + All(line)); }
            }
            Debug.Log($"[camp] {name}: {sold} loads sold, {late} with no lorry there, {empty} left empty, up to {most} of {WoolLine.Room(truck)} bales, middles of two lorries never closer than {close:F2} m, {line.BalesWaiting} bales waiting, paid {paid:F0}, alone {alone.Coins:F0}");
            Assert.AreEqual(alone.Coins, paid, alone.Coins * 0.03 + 1, "coins");
            Assert.GreaterOrEqual(sold, 8); Assert.AreEqual(0, late, "no lorry was there"); Assert.AreEqual(0, empty, "left empty");
            Assert.Greater(close, 2.15f, "two lorries touched");
            Assert.AreEqual(press >= WoolLine.BeltAt, line.HasBelt); Assert.AreEqual(press >= WoolLine.CraneAt, line.HasCrane);
        }

        static string All(WoolLine line) { string s = ""; foreach (var l in line.Where()) s += $" [{(l.leaving ? "out" : "in")} nose {l.nose} tail {l.tail} bales {l.bales}]"; return s; }

        static float Gap((Vector2 a, Vector2 b) p, (Vector2 a, Vector2 b) q)
        {
            float best = 99f;
            for (int i = 0; i <= 8; i++) for (int j = 0; j <= 8; j++) best = Mathf.Min(best, Vector2.Distance(Vector2.Lerp(p.a, p.b, i / 8f), Vector2.Lerp(q.a, q.b, j / 8f)));
            return best;
        }

        [UnityTest]
        public IEnumerator TheRoadIsClear()
        {
            Set(5, 5); game.Player.Place(new Vector3(100f, 0f, 60f), 0f, 0f);
            yield return null; yield return null;
            for (int bay = 0; bay < 2; bay++)
            {
                var r = WoolYard.Routes[bay]; float wool = 0f, water = 0f; string hit = null;
                for (float s = 0f; s < r.Length - 8f; s += 0.25f)
                {
                    Vector2 p = r.At(s), d = (r.At(s + 0.5f) - p).normalized, side = new Vector2(-d.y, d.x);
                    if (p.x > 180f) continue; // the bridge's parapets and what is beyond
                    wool = Mathf.Max(wool, SheepShape.Skin(p.x, p.y)); water = Mathf.Max(water, Land.Water(p.x, p.y));
                    for (float a = -1.05f; a <= 1.06f; a += 0.21f) if (Solids.Filled(p.x + side.x * a, p.y + side.y * a)) hit ??= $"{p + side * a} at {s:F0} m";
                }
                Debug.Log($"[camp] bay {bay}: {r.Length:F0} m, waits at {r.Hold:F0}, stops at {r.Stop:F0}, sheep under it {wool:F2} m, water {water:F2} m, in the way: {hit ?? "nothing"}");
                Assert.IsNull(hit, $"something stands on bay {bay}'s road"); Assert.AreEqual(0f, wool, 0.01f); Assert.AreEqual(0f, water, 0.01f);
            }
        }

        // ---- pictures ----

        static readonly (string name, Vector3 eye, Vector3 at)[] Views =
        {
            ("camp", new Vector3(128.6f, 1.65f, 51.2f), new Vector3(121.9f, 1.35f, 44.6f)), ("start", new Vector3(123f, 1.65f, 61.8f), new Vector3(122.5f, 1.6f, 46f)),
            ("press", new Vector3(116.2f, 1.65f, 51.6f), new Vector3(121.5f, 1.1f, 46.0f)), ("above", new Vector3(114f, 13f, 60f), new Vector3(125f, 0f, 44f)),
        };

        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator TheCampInPictures([ValueSource(nameof(StageNumbers))] int stage)
        {
            if (!Pictures) Assert.Ignore("needs a screen and SHOTS_DIR");
            var (name, press, truck, wool) = Stages[stage];
            string only = System.Environment.GetEnvironmentVariable("STAGES");
            if (!string.IsNullOrEmpty(only) && !only.Contains((stage + 1).ToString())) Assert.Ignore("not asked for");
            game.Player.Place(new Vector3(131.5f, 0f, 57.5f), 220f, -6f);
            Set(press, truck);
            for (float t = 0f; t < 30f; t += Time.deltaTime) { game.State.Pile += wool * Time.deltaTime; yield return null; }
            while (game.State.TruckTimer > 0.2f) { game.State.Pile += wool * Time.deltaTime; yield return null; }
            foreach (var v in Views) if (v.name != "camp") { Look(v.eye, v.at); yield return null; Look(v.eye, v.at); Shoot($"{name}-{v.name}"); }
            // One full cycle from the grass by the lane, half a second apart.
            // With CLIP set, two of them at fifteen pictures a second, for a film.
            bool film = !string.IsNullOrEmpty(System.Environment.GetEnvironmentVariable("CLIP"));
            for (int k = 0; k < (film ? 240 : 17); k++)
            {
                Look(Views[0].eye, Views[0].at); Shoot($"{name}-cycle-{k:000}");
                for (int f = 0; f < (film ? 2 : 15); f++) { game.State.Pile += wool * Time.deltaTime; Look(Views[0].eye, Views[0].at); yield return null; }
            }
        }

        /// <summary>What the whole of it costs to draw, at its fullest, from beside the lane and from the first view. Only comparable on one machine.</summary>
        [UnityTest, Explicit, Timeout(300000)]
        public IEnumerator TheCampsCost()
        {
            if (!Pictures) Assert.Ignore("needs a screen and SHOTS_DIR");
            var (_, press, truck, wool) = Stages[4]; Set(press, truck);
            for (float t = 0f; t < 30f; t += Time.deltaTime) { game.State.Pile += wool * Time.deltaTime; yield return null; }
            var line = game.Basket.Line.gameObject; var pixel = new Texture2D(1, 1, TextureFormat.RGB24, false); var watch = new System.Diagnostics.Stopwatch();
            for (int v = 0; v < 2; v++)
            {
                var times = new[] { new List<double>(), new List<double>() };
                for (int turn = 0; turn < 24; turn++)
                {
                    int with = turn % 2; Look(Views[v].eye, Views[v].at);
                    foreach (var q in line.GetComponentsInChildren<Renderer>(true)) q.forceRenderingOff = with == 0;
                    for (int k = 0; k < 9; k++)
                    {
                        watch.Restart(); world.Camera.Render();
                        var was = RenderTexture.active; RenderTexture.active = rt; pixel.ReadPixels(new Rect(0, 0, 1, 1), 0, 0); RenderTexture.active = was; // waits for the GPU
                        if (k >= 3 && turn >= 4) times[with].Add(watch.Elapsed.TotalMilliseconds);
                    }
                }
                foreach (var t in times) t.Sort();
                Debug.Log($"[camp] cost, {Views[v].name}, {W}x{H}: without {times[0][times[0].Count / 2]:F1} ms, with {times[1][times[1].Count / 2]:F1} ms; {line.GetComponentsInChildren<Renderer>().Length} parts");
                foreach (var q in line.GetComponentsInChildren<Renderer>(true)) q.forceRenderingOff = false;
            }
            Object.Destroy(pixel);
            watch.Restart(); for (int i = 0; i < 2000; i++) game.Basket.Line.Step(0, 0f);
            Debug.Log($"[camp] {watch.Elapsed.TotalMilliseconds / 2000.0:F3} ms a frame to run it");
        }

        void Look(Vector3 eye, Vector3 at)
        {
            game.Player.enabled = false;
            world.Camera.transform.SetPositionAndRotation(eye, Quaternion.LookRotation(at - eye));
        }

        void Shoot(string name)
        {
            world.Camera.Render();
            var was = RenderTexture.active; RenderTexture.active = rt;
            var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, W, H), 0, 0); tex.Apply(); RenderTexture.active = was;
            File.WriteAllBytes(Path.Combine(Dir, name + ".jpg"), tex.EncodeToJPG(90)); Object.Destroy(tex);
        }
    }
}

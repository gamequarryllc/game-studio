using System.Collections;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.UI;
using ShearSize.World;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>Pictures of moments that only happen in play, as on an iPhone 15 Pro: the dogs on their rounds and the ending. Needs a screen and $SHOTS_DIR.</summary>
    public class MomentsProbe
    {
        const int W = 2556, H = 1179;
        static string Dir => System.Environment.GetEnvironmentVariable("SHOTS_DIR");
        WorldBuilder world; Game game; RenderTexture rt;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            if (string.IsNullOrEmpty(Dir) || SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            Time.captureDeltaTime = 1f / 30f; LogAssert.ignoreFailingMessages = true;
            world = WorldBuilder.Build(); game = Game.Start(world); Haptics.Enabled = false; game.Input.Scripted = true;
            rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 }; world.Camera.targetTexture = rt;
            var canvas = game.Hud.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceCamera; canvas.worldCamera = world.Camera; canvas.planeDistance = world.Camera.nearClipPlane * 1.02f;
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator End()
        {
            Time.captureDeltaTime = 0f; Time.timeScale = 1f;
            if (world == null) yield break;
            world.Camera.targetTexture = null; rt.Release();
            Object.Destroy(rt); Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject);
            yield return null;
        }

        void Picture(string name)
        {
            Canvas.ForceUpdateCanvases(); world.Camera.Render();
            var was = RenderTexture.active; RenderTexture.active = rt;
            var tex = new Texture2D(rt.width, rt.height, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0); tex.Apply();
            RenderTexture.active = was; File.WriteAllBytes(Path.Combine(Dir, name + ".jpg"), tex.EncodeToJPG(88)); Object.Destroy(tex);
        }

        [UnityTest, Explicit, Timeout(600000)]
        public IEnumerator TheDogsOnTheirRounds()
        {
            var s = game.State; s.Baler = true; s.Tool = 4; s.Carry = 2; s.Levels["sheepdog"] = 4; s.Shorn = 200_000;
            game.Player.Place(new Vector3(92f, 0f, 68f), 121f, 4f); // on the grass by the fore leg, looking toward the camp
            for (int f = 0, n = 0; f < 700 && n < 10; f++)
            {
                game.Cutter.Carry = Mathf.Max(game.Cutter.Carry, 900f); // always some wool to fetch
                yield return null;
                if (f > 120 && f % 47 == 0) { Debug.Log($"[moments] {n}: {game.Dogs.Busy} of {game.Dogs.Count} dogs out, {game.Cutter.Carry:F0} wool"); Picture($"28-dogs-{n++}"); }
            }
            // The bag is empty when one gets there: where it waits, as you look round as well.
            for (int f = 0; f < 600 && game.Dogs.Waiting == 0; f++) { game.Cutter.Carry = game.Dogs.Nearest < 9f ? 0f : 900f; yield return null; }
            Assert.Greater(game.Dogs.Waiting, 0, "one waits");
            for (int k = 0; k < 4; k++) { for (int f = 0; f < 24; f++) { game.Cutter.Carry = 0f; yield return null; } Picture($"28d-dog-waits-{k}"); if (k == 1) game.Player.Place(game.Player.Feet, 60f, 4f); }
        }

        /// <summary>A dog by you: it comes, takes its mouthful and turns for the basket. And the bundle from close by.</summary>
        [UnityTest, Explicit, Timeout(600000)]
        public IEnumerator TheDogsCarryWool()
        {
            var s = game.State; s.Baler = true; s.Tool = 4; s.Carry = 2; s.Levels["sheepdog"] = 2; s.Shorn = 200_000;
            game.Player.Place(new Vector3(104f, 0f, 64f), 118f, 14f);
            int n = 0, after = 0;
            for (int f = 0; f < 900 && n < 14; f++)
            {
                game.Cutter.Carry = Mathf.Max(game.Cutter.Carry, 900f); yield return null;
                if (after > 0 ? after++ % 4 == 0 : game.Dogs.Carrying > 0) { after = Mathf.Max(after, 1); Picture($"28b-dog-takes-{n++:00}"); }
            }
            Assert.Greater(n, 0, "no dog took any");
            game.Hud.gameObject.SetActive(false); game.Tool.gameObject.SetActive(false); game.Player.enabled = false;
            var at = new Vector3(112f, 0f, 66f); at.y = Land.Height(at.x, at.z);
            foreach (var (name, running, share, phase) in new[] { ("run", true, 1f, 1.1f), ("run2", true, 1f, 2.7f), ("stand", false, 0.1f, 1.1f) })
            {
                var dog = Dogs.Display(world.transform, at, Quaternion.Euler(0f, 60f, 0f), running, false, phase, 1, share);
                world.Camera.fieldOfView = 40f;
                foreach (var (side, off) in new[] { ("side", new Vector3(1.4f, 0.65f, -1.3f)), ("front", new Vector3(1.8f, 0.7f, 0.7f)) })
                { world.Camera.transform.position = at + off; world.Camera.transform.LookAt(at + new Vector3(0.25f, 0.45f, 0.1f)); yield return null; Picture($"28c-mouthful-{name}-{side}"); }
                Object.Destroy(dog); yield return null;
            }
        }

        [UnityTest, Explicit, Timeout(600000)]
        public IEnumerator TheEnding()
        {
            var s = game.State; s.Baler = true; s.Tool = 7; s.Carry = 3; s.Coins = 1e11;
            foreach (var b in GameState.Buildings) s.TryBuild(b.Id);
            s.AddPlayTime(3 * 3600 + 10 * 60); s.Shorn = GameState.TotalWool;
            var ground = new List<int>();
            for (int p = 1; p < BodyParts.Count; p++) { ground.AddRange(BodyParts.Ground((BodyParts.Part)p)); s.CompletePart(BodyParts.Bit((BodyParts.Part)p), 0); }
            world.Field.MarkBare(ground);
            game.Player.Place(new Vector3(118f, 0f, 56f), 235f, 0f);
            yield return null; yield return null; Picture("29-ending-0-bare");
            s.MarkAllShorn();
            for (int i = 0; i < 300 && !game.Ending.Playing; i++) yield return null;
            Assert.IsTrue(game.Ending.Playing);
            for (int f = 1, n = 1; f < 600 && n <= 10; f++) { yield return null; if (f % 35 == 0) Picture($"29-ending-{n++}"); if (f >= 130 && f <= 240 && f % 10 == 0) Picture($"29-ending-drop-{f}"); }
            Assert.IsTrue(game.Ending.CardUp); Assert.IsTrue(game.Chutes.PutAway, "no chute sticks out of the sweater"); Picture("29-ending-card");
            game.Ending.KeepLooking();
            for (int i = 0; i < 45; i++) { yield return null; if (i < 3 || i == 8) Picture("29-ending-after-frame-" + i); }
            Picture("29-ending-after");
            foreach (var (w, h, phone) in new[] { (1334, 750, "se"), (2532, 1170, "14") })
            {
                var other = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 }; var was = rt;
                world.Camera.targetTexture = rt = other; world.Camera.ResetAspect();
                if (phone == "14") Hud.SafeOverride = new Rect(47f / 844f, 21f / 390f, 1f - 94f / 844f, 1f - 21f / 390f); // its notch and home bar
                for (int i = 0; i < 4; i++) yield return null;
                Picture("29-ending-after-" + phone); Hud.SafeOverride = null; world.Camera.targetTexture = rt = was; world.Camera.ResetAspect(); other.Release(); Object.Destroy(other);
            }
        }

        /// <summary>The worn sweater from all round, the far side above all, and what it costs to draw (ms on this machine, the median of turns with it and without).</summary>
        [UnityTest, Explicit, Timeout(300000)]
        public IEnumerator TheSweaterFromAllRound()
        {
            var ground = new List<int>(); for (int p = 1; p < BodyParts.Count; p++) ground.AddRange(BodyParts.Ground((BodyParts.Part)p));
            world.Field.MarkBare(ground); game.Ending.ShowSweater(); game.Hud.gameObject.SetActive(false); game.Tool.gameObject.SetActive(false); game.Player.enabled = false; game.Carry.gameObject.SetActive(false);
            var cam = world.Camera; var knit = GameObject.Find("Sweater").GetComponent<MeshRenderer>(); var lines = new List<string>();
            var views = new (string name, Vector3 eye, Vector3 at, float fov)[]
            {
                ("far-ground", new Vector3(40f, 1.7f, -125f), new Vector3(25f, 14f, 0f), 60f), ("far-knee", new Vector3(112f, 1.7f, -72f), new Vector3(78f, 8f, -28f), 55f), ("far-collar", new Vector3(100f, 24f, -40f), new Vector3(78f, 12f, -14f), 60f),
                ("far-above", new Vector3(60f, 75f, -95f), new Vector3(40f, 8f, -10f), 55f), ("rump-ground", new Vector3(-135f, 1.7f, -22f), new Vector3(-75f, 9f, 0f), 55f), ("rump-above", new Vector3(-130f, 45f, -40f), new Vector3(-60f, 8f, 0f), 55f),
                ("cuff-ground", new Vector3(128f, 1.7f, 66f), new Vector3(102f, 5f, 45f), 55f), ("top", new Vector3(20f, 190f, -30f), new Vector3(15f, 0f, 0f), 50f), ("hero", Ending.OverviewEye, Ending.OverviewAt, Ending.OrbitFov),
            };
            foreach (var (name, eye, at, fov) in views)
            {
                cam.transform.position = eye + Vector3.up * Land.Height(eye.x, eye.z); cam.transform.LookAt(at); cam.fieldOfView = fov; for (int i = 0; i < 12; i++) yield return null;
                Picture("29b-sweater-" + name);
                if (name != "hero" && name != "far-ground") continue;
                var pixel = new Texture2D(1, 1, TextureFormat.RGB24, false); var watch = new System.Diagnostics.Stopwatch(); var with = new List<double>(); var without = new List<double>();
                for (int turn = 0; turn < 60; turn++)
                {
                    knit.forceRenderingOff = turn % 2 == 1;
                    for (int i = 0; i < 3; i++) { watch.Restart(); cam.Render(); var was = RenderTexture.active; RenderTexture.active = rt; pixel.ReadPixels(new Rect(0, 0, 1, 1), 0, 0); RenderTexture.active = was; if (i > 0) (turn % 2 == 1 ? without : with).Add(watch.Elapsed.TotalMilliseconds); }
                }
                knit.forceRenderingOff = false; Object.Destroy(pixel); with.Sort(); without.Sort();
                lines.Add($"{name}: {with[with.Count / 2]:F2} ms with, {without[without.Count / 2]:F2} without");
            }
            File.WriteAllLines(Path.Combine(Dir, "sweater-cost.txt"), lines); foreach (var l in lines) Debug.Log("[sweater] " + l);
        }

        /// <summary>
        /// How much the woods on the fells flicker as you look round: the eye turns by quarters of a pixel, and what a picture
        /// between two whole pixels shows is compared with the mean of its neighbours. A still, smooth thing scores near 0.
        /// </summary>
        [UnityTest, Explicit, Timeout(600000)]
        public IEnumerator TheFarWoodsShimmer()
        {
            game.Hud.gameObject.SetActive(false); game.Tool.gameObject.SetActive(false); game.Player.enabled = false; Time.timeScale = 0f;
            var cam = world.Camera; var woods = GameObject.Find("FarTrees").GetComponent<MeshRenderer>(); var lines = new List<string>();
            var urp = (UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset)GraphicsSettings.currentRenderPipeline;
            var sheet = woods.sharedMaterial.GetTexture("_Sheet"); int msaa = urp.msaaSampleCount; float scale = urp.renderScale, bias = sheet.mipMapBias;
            const int w = 900, h = 420; float step = 1f / (H * 0.5f / Mathf.Tan(cam.fieldOfView * 0.5f * Mathf.Deg2Rad)) * Mathf.Rad2Deg;
            float[] Shot(float yaw, float px, string save = null)
            {
                cam.transform.rotation = Quaternion.Euler(-2f, yaw + px * step, 0f);
                if (save != null) Picture(save); else cam.Render();
                var was = RenderTexture.active; RenderTexture.active = rt;
                var tex = new Texture2D(w, h, TextureFormat.RGB24, false); tex.ReadPixels(new Rect((W - w) / 2, (H - h) / 2, w, h), 0, 0); RenderTexture.active = was;
                var raw = tex.GetRawTextureData(); var g = new float[w * h]; for (int i = 0; i < g.Length; i++) g[i] = (raw[i * 3] * 0.3f + raw[i * 3 + 1] * 0.59f + raw[i * 3 + 2] * 0.11f); Object.Destroy(tex);
                return g;
            }
            foreach (float yaw in new[] { 20f, 75f, 140f, 320f })
            {
                cam.transform.position = new Vector3(112f, 1.7f + Land.Height(112f, 56f), 56f);
                yield return null;
                woods.enabled = false; var none = Shot(yaw, 0f); woods.enabled = true; var some = Shot(yaw, 0f, "30-woods-" + yaw);
                var there = new bool[w * h]; int count = 0; for (int i = 0; i < there.Length; i++) if (Mathf.Abs(none[i] - some[i]) > 6f) { there[i] = true; count++; }
                void Score(string name)
                {
                    float[] a = Shot(yaw, 0f), half = Shot(yaw, 0.5f), one = Shot(yaw, 1f); double on = 0, off = 0; int n = 0, m = 0, bad = 0;
                    for (int y = 0; y < h; y++) for (int x = 60; x < w - 60; x++)
                    {
                        int i = y * w + x; float d = half[i] - 0.5f * (a[i] + one[i]);
                        if (there[i]) { on += d * d; n++; if (Mathf.Abs(d) > 12f) bad++; } else { off += d * d; m++; }
                    }
                    lines.Add($"yaw {yaw} {name}: woods {System.Math.Sqrt(on / Mathf.Max(1, n)):F2}, the rest {System.Math.Sqrt(off / Mathf.Max(1, m)):F2}, jumping {100.0 * bad / Mathf.Max(1, n):F1}% of {n}");
                }
                Score("as it is");
                sheet.mipMapBias = bias + 0.5f; Score("half a mip softer"); sheet.mipMapBias = bias + 1f; Score("a mip softer"); sheet.mipMapBias = bias;
                urp.msaaSampleCount = 2; urp.renderScale = 0.8f; Score("medium"); urp.msaaSampleCount = msaa; urp.renderScale = scale;
            }
            File.WriteAllLines(Path.Combine(Dir, "woods.txt"), lines);
        }
    }
}

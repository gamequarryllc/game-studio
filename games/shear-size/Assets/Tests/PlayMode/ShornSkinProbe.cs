using System.Collections;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>
    /// Shorn skin from a hand's breadth to 60 m, across the edge of the fine grid, and the glow of what was missed. Pictures go to
    /// $SHOTS_DIR, with skin.txt: how much a view flickers when the eye moves 2 cm, and what it costs to draw (only comparable on one machine).
    /// </summary>
    public class ShornSkinProbe
    {
        const int W = 1800, H = 830;
        WorldBuilder world; RenderTexture rt; string dir; readonly List<string> log = new List<string>();

        static Vector2 Mid(int k) => new Vector2(WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell, WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell);

        void Shear(System.Func<Vector2, bool> where, bool toSkin)
        {
            var cells = new List<int>(); for (int k = 0; k < BodyParts.Cells; k++) if (where(Mid(k))) cells.Add(k);
            world.Field.Clear(cells, 0, cells.Count, k => SheepShape.OriginalWool(Mid(k).x, Mid(k).y) * 0.25f, null, toSkin: toSkin);
        }

        bool shade; // under one big cloud, or in full sun: both must look right
        void Look(Vector3 eye, Vector3 at)
        {
            var c = Shader.GetGlobalVector("_CloudDrift"); if (shade) Shader.SetGlobalTexture("_CloudMap", Texture2D.whiteTexture);
            Shader.SetGlobalVector("_CloudDrift", new Vector4(c.x, c.y, c.z, shade ? 0.55f : 0f)); world.Camera.transform.position = eye; world.Camera.transform.LookAt(at); world.Camera.Render();
        }

        Color32[] Read()
        {
            RenderTexture.active = rt; var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, W, H), 0, 0); tex.Apply(); RenderTexture.active = null;
            var px = tex.GetPixels32(); Object.Destroy(tex); return px;
        }

        /// <summary>SHOTS_ONLY=c-,d-leg takes only the pictures whose names begin so.</summary>
        static readonly string[] only = (System.Environment.GetEnvironmentVariable("SHOTS_ONLY") ?? "").Split(new[] { ',' }, System.StringSplitOptions.RemoveEmptyEntries);
        IEnumerator Shot(string name, Vector3 eye, Vector3 at, bool measure = false)
        {
            if (only.Length > 0 && !System.Array.Exists(only, name.StartsWith)) yield break;
            world.Camera.targetTexture = rt; world.Field.Follow(eye, immediate: true); world.View.Focus(eye);
            world.Camera.transform.position = eye; world.Camera.transform.LookAt(at);
            for (int i = 0; i < 4; i++) yield return null;
            Look(eye, at); var px = Read();
            var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.SetPixels32(px); File.WriteAllBytes(Path.Combine(dir, name + ".jpg"), tex.EncodeToJPG(92)); Object.Destroy(tex);
            if (!measure) yield break;
            var side = world.Camera.transform.right * 0.02f; Look(eye + side, at + side); var then = Read(); double sum = 0; int n = 0;
            for (int y = 0; y < H / 2; y++) for (int x = 0; x < W; x++) { var a = px[y * W + x]; var b = then[y * W + x]; sum += Mathf.Abs(a.r - b.r) + Mathf.Abs(a.g - b.g) + Mathf.Abs(a.b - b.b); n += 3; }
            var times = new List<double>(); var watch = new System.Diagnostics.Stopwatch(); var one = new Texture2D(1, 1, TextureFormat.RGB24, false);
            for (int i = 0; i < 60; i++) { watch.Restart(); world.Camera.Render(); RenderTexture.active = rt; one.ReadPixels(new Rect(0, 0, 1, 1), 0, 0); RenderTexture.active = null; if (i > 9) times.Add(watch.Elapsed.TotalMilliseconds); }
            Object.Destroy(one); times.Sort();
            log.Add($"{name}: flicker {sum / n:F2} of 255, frame {times[times.Count / 2]:F1} ms, best {times[0]:F1}");
        }

        /// <summary>A fresh cut must read at once: passes of the clippers and of the hedge trimmer in deep fleece, from standing height and from 10 to 20 m.</summary>
        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator FreshCutsInPictures()
        {
            dir = System.Environment.GetEnvironmentVariable("SHOTS_DIR");
            if (string.IsNullOrEmpty(dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            LogAssert.ignoreFailingMessages = true; Time.captureDeltaTime = 1f / 30f;
            world = WorldBuilder.Build(); rt = new RenderTexture(W, H, 24) { antiAliasing = 4 };
            var field = world.Field; float On(float x, float z) => SheepShape.Skin(x, z) + SheepShape.OriginalWool(x, z);
            void Cut(string tool, float ax, float az, float bx, float bz)
            {
                var t = System.Array.Find(ToolCatalog.All, d => d.Id == tool); int n = Mathf.CeilToInt(Vector2.Distance(new Vector2(ax, az), new Vector2(bx, bz)));
                for (int i = 0; i < n; i++) field.StripeAnywhere(Vector2.Lerp(new Vector2(ax, az), new Vector2(bx, bz), i / (float)n), Vector2.Lerp(new Vector2(ax, az), new Vector2(bx, bz), (i + 1f) / n), t.WidthMeters, t.BiteMeters);
            }
            foreach (float s in new[] { 1f, -1f }) // the flank toward the evening sun, and the one away from it
            {
                Cut("hedge_trimmer", 4f, 26f * s, 24f, 30f * s); Cut("hedge_trimmer", 8f, 34f * s, 22f, 36f * s); Cut("clippers", 10f, 22f * s, 22f, 24f * s);
                Cut("clippers", 13f, 19.5f * s, 21f, 21f * s);
            }
            Cut("hedge_trimmer", -14f, 3f, 14f, 4f); Cut("hedge_trimmer", -12f, 6.5f, 5f, 8f); Cut("clippers", -10f, 10.5f, 6f, 10f); // and on top of her back, where it is level
            field.Pump();
            foreach (float s in new[] { 1f, -1f })
            {
                string side = s > 0f ? "left" : "right";
                foreach (bool under in new[] { false, true })
                {
                    shade = under; string end = side + (under ? "-shade" : "");
                    yield return Shot("f-near-" + end, new Vector3(24.5f, On(24.5f, 27f * s) + 1.65f, 27f * s), new Vector3(18f, On(18f, 27.5f * s) - 0.6f, 27.5f * s));
                    yield return Shot("f-10m-" + end, new Vector3(25f, On(25f, 21f * s) + 1.65f, 21f * s), new Vector3(15f, On(15f, 27f * s), 27f * s));
                    yield return Shot("f-20m-" + end, new Vector3(34f, On(34f, 22f * s) + 1.65f, 22f * s), new Vector3(15f, On(15f, 27f * s), 27f * s));
                    yield return Shot("f-back-" + end, new Vector3(9f * s, On(9f * s, 6f) + 1.65f, 6f), new Vector3(-4f, On(-4f, 6f) - 0.5f, 6f));
                }
            }
            shade = false; File.WriteAllLines(Path.Combine(dir, "cuts.txt"), log);
            world.Camera.targetTexture = null; rt.Release(); Object.Destroy(rt); Object.Destroy(world.gameObject); Time.captureDeltaTime = 0f;
        }

        /// <summary>Deep fleece seen along its side and against the sky: by the neck and the horn, on the back, under the flank.</summary>
        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator SideOnWoolInPictures()
        {
            dir = System.Environment.GetEnvironmentVariable("SHOTS_DIR");
            if (string.IsNullOrEmpty(dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            LogAssert.ignoreFailingMessages = true; Time.captureDeltaTime = 1f / 30f;
            world = WorldBuilder.Build(); rt = new RenderTexture(W, H, 24) { antiAliasing = 4 };
            Vector3 Eye(float x, float z) => new Vector3(x, SheepShape.Skin(x, z) + SheepShape.OriginalWool(x, z) + 1.6f + Land.Height(x, z), z);
            var views = new[] { ("g-horn", Eye(84f, 12f), new Vector3(101f, 17f, 13f)), ("g-bulge", Eye(84f, 12f), new Vector3(96f, 14f, 21f)), ("g-neck", Eye(66f, 2f), Eye(66f, 2f) + new Vector3(8f, -1.5f, 0f)),
                ("g-back", Eye(34f, 6f), new Vector3(62f, 24f, 2f)), ("g-flank", Eye(30f, 51f), new Vector3(38f, 10f, 40f)) };
            foreach (var (name, eye, at) in views) yield return Shot(name, eye, at, true);
            shade = true; foreach (var (name, eye, at) in views) yield return Shot(name + "-shade", eye, at); shade = false;
            File.WriteAllLines(Path.Combine(dir, "side.txt"), log);
            world.Camera.targetTexture = null; rt.Release(); Object.Destroy(rt); Object.Destroy(world.gameObject); Time.captureDeltaTime = 0f;
        }

        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator ShornSkinInPictures()
        {
            dir = System.Environment.GetEnvironmentVariable("SHOTS_DIR");
            if (string.IsNullOrEmpty(dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            LogAssert.ignoreFailingMessages = true; Time.captureDeltaTime = 1f / 30f;
            world = WorldBuilder.Build(); rt = new RenderTexture(W, H, 24) { antiAliasing = 4 }; BodyParts.BuildAll();
            var field = world.Field; bool Leg(Vector2 p) => BodyParts.PartAt(p.x, p.y) == BodyParts.Part.LeftForeleg;

            // The upper back and the flank: skin beside deep fleece, right across the edge of the fine grid.
            Shear(p => p.x > 8f && p.x < 60f && p.y > 0f && p.y < 46f && p.x + 0.4f * p.y < 58f, true);
            float On(float x, float z) => SheepShape.Skin(x, z);
            yield return Shot("a-back-standing", new Vector3(34f, On(34f, 10f) + 1.65f, 10f), new Vector3(20f, On(20f, 14f), 14f), true);
            yield return Shot("a-back-fleece-edge", new Vector3(34f, On(34f, 10f) + 1.65f, 10f), new Vector3(60f, On(60f, 2f), 2f), true);
            yield return Shot("a-flank-from-the-grass", new Vector3(34f, 1.65f + Land.Height(34f, 64f), 64f), new Vector3(34f, 14f, 36f), true);
            yield return Shot("a-flank-60m", new Vector3(50f, 6f, 100f), new Vector3(34f, 14f, 36f), true);

            // The foreleg cut by hand: long stripes with slivers and tufts between them.
            for (int k = 0; k < 9; k++) for (int part = 0; part < 6; part++)
            {
                float z = 39f + k * 1.5f, x = 84f + part * 4f, bend = 0.25f * Mathf.Sin(k * 2.1f + part), next = 0.25f * Mathf.Sin(k * 2.1f + part + 1);
                field.StripeAnywhere(new Vector2(x, z + bend), new Vector2(x + 4f, z + next), 1.42f, 9f);
            }
            field.Pump();
            var side = new Vector3(97f, 1.65f, 57.5f); var sideAt = new Vector3(91f, 3.2f, 47f);
            var afar = new Vector3(118f, 1.65f, 92f); var afarAt = new Vector3(88f, 3f, 45f);
            yield return Shot("b-leg-stripes", side, sideAt); yield return Shot("b-leg-stripes-60m", afar, afarAt);
            // Then the rest of the leg, as people do it: pass after pass with the clippers, none quite straight, some lifted too soon, some a hand too far over.
            var hand = new System.Random(8); float Any(float from, float to) => Mathf.Lerp(from, to, (float)hand.NextDouble());
            for (float z = 38.2f; z < 52f; z += 0.80f) for (float x = 57f; x < 116f; )
            {
                float to = x + Any(2f, 4.5f); var a = new Vector2(x, z + Any(-0.2f, 0.2f)); var b = new Vector2(to, z + Any(-0.2f, 0.2f)); x = to + (hand.Next(9) == 0 ? Any(0.7f, 1.8f) : -0.3f);
                for (int again = 0; again < 2; again++) field.StripeAnywhere(a, b, 0.9f, 0.35f);
            }
            field.Pump();
            var state = new GameState(); var parts = new PartTracker(field.Shorn, state); parts.Sweep();
            var left = new Leftovers(field, state, parts, () => side); left.Glow();
            log.Add($"foreleg {parts.Fraction(BodyParts.Part.LeftForeleg):P1} shorn, glow {left.GlowOf(BodyParts.Part.LeftForeleg):F2}");
            yield return Shot("c-glow", side, sideAt); yield return Shot("c-glow-30m", new Vector3(106f, 1.65f, 74f), afarAt); yield return Shot("c-glow-60m", afar, afarAt);
            shade = true; yield return Shot("c-glow-shade", side, sideAt); yield return Shot("c-glow-60m-shade", afar, afarAt); shade = false;
            left.Dispose();

            // What whole cells of the 0.5 m map leave when they are cleared: no straight edge may show there either.
            Shear(p => p.x > 20f && p.x < 44f && p.y > 47f && Mathf.PerlinNoise(p.x * 0.42f + 3.7f, p.y * 0.42f + 8.1f) < 0.70f, true); field.Pump();
            yield return Shot("c-cells", new Vector3(32f, 1.65f + Land.Height(32f, 66f), 66f), new Vector3(30f, 5f, 52f)); yield return Shot("c-cells-30m", new Vector3(38f, 1.65f + Land.Height(38f, 88f), 88f), new Vector3(30f, 5f, 52f));

            // The foreleg bare.
            Shear(Leg, true); field.Pump();
            float top = On(98f, 45f);
            yield return Shot("d-underfoot", new Vector3(98f, top + 1.65f, 45f), new Vector3(96f, On(96f, 45f), 45f), true);
            yield return Shot("d-kneeling", new Vector3(98f, top + 0.6f, 45f), new Vector3(97.2f, On(97.2f, 45f), 45f));
            foreach (var far in new[] { 5f, 10f, 20f, 40f })
                yield return Shot($"d-leg-{far:00}m", new Vector3(96f + far * 0.4f, 1.65f + far * 0.05f, 50f + far * 0.9f), new Vector3(94f, 3f, 47f), true);

            shade = true; yield return Shot("d-leg-10m-shade", new Vector3(100f, 2.15f, 59f), new Vector3(94f, 3f, 47f)); shade = false;

            // All of her finished, from above the hoof: the ring that lay on the grass is gone, and near and far agree.
            var ground = new List<int>(); for (int p = 1; p < BodyParts.Count; p++) ground.AddRange(BodyParts.Ground((BodyParts.Part)p));
            field.MarkBare(ground); field.Pump();
            yield return Shot("e-hoof-from-above", new Vector3(126f, 13f, 62f), new Vector3(106f, 2f, 42f));
            yield return Shot("e-hoof-from-the-grass", new Vector3(121f, 1.65f, 54f), new Vector3(114f, 0.5f, 46f));
            yield return Shot("e-whole", new Vector3(122f, 22f, 88f), new Vector3(60f, 8f, 20f));
            shade = true; yield return Shot("e-whole-shade", new Vector3(122f, 22f, 88f), new Vector3(60f, 8f, 20f)); shade = false;
            yield return Shot("e-ribs", new Vector3(30f, 5f, 96f), new Vector3(14f, 17f, 30f), true);
            yield return Shot("e-hip", new Vector3(-20f, 7f, 104f), new Vector3(-50f, 14f, 30f));
            yield return Shot("e-shoulder", new Vector3(82f, 8f, 84f), new Vector3(60f, 14f, 26f));
            yield return Shot("e-spine", new Vector3(30f, On(30f, 3f) + 1.65f, 3f), new Vector3(-20f, On(-20f, 0f), 0f));
            File.WriteAllLines(Path.Combine(dir, "skin.txt"), log); Debug.Log("[skin] " + string.Join("\n[skin] ", log));
            world.Camera.targetTexture = null; rt.Release(); Object.Destroy(rt); Object.Destroy(world.gameObject); Time.captureDeltaTime = 0f;
        }
    }
}

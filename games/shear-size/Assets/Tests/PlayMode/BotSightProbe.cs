using System.Collections;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using ShearSize.Play;
using ShearSize.World;
using ShearSize.Wool;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>The live game: buy the first Baa-bot and look for it with the player's own eyes. Pictures go to $SHOTS_DIR when there is one.</summary>
    public class BotSightProbe
    {
        WorldBuilder world;
        Game game;
        string path;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            Time.captureDeltaTime = 1f / 30f;
            LogAssert.ignoreFailingMessages = true;
            path = Path.Combine(Application.temporaryCachePath, "bot-sight-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".save");
            File.Delete(path);
            world = WorldBuilder.Build();
            game = Game.Start(world);
            Haptics.Enabled = false;
            game.Input.Scripted = true;
            if (Pictures)
            {
                // As on the phone, HUD and all.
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
            Time.captureDeltaTime = 0f; Time.timeScale = 1f;
            if (rt != null) { world.Camera.targetTexture = null; rt.Release(); Object.Destroy(rt); }
            Object.Destroy(game.Hud.gameObject);
            Object.Destroy(game.gameObject);
            Object.Destroy(world.gameObject);
            File.Delete(path);
            yield return null;
        }

        const int W = 2556, H = 1179;

        Transform Bot() => GameObject.Find("BaaBot1")?.transform;

        RenderTexture rt;
        static string Dir => System.Environment.GetEnvironmentVariable("SHOTS_DIR");
        static bool Pictures => !string.IsNullOrEmpty(Dir) && SystemInfo.graphicsDeviceType != GraphicsDeviceType.Null;

        void Picture(string name)
        {
            if (rt == null) return;
            Canvas.ForceUpdateCanvases();
            world.Camera.Render();
            var was = RenderTexture.active; RenderTexture.active = rt;
            var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, W, H), 0, 0); tex.Apply();
            RenderTexture.active = was;
            File.WriteAllBytes(Path.Combine(Dir, name + ".jpg"), tex.EncodeToJPG(90)); Object.Destroy(tex);
        }

        static readonly (string name, float x, float z, float yaw, float pitch)[] Spots =
        {
            ("back", 34f, 6f, 90f, -12f), ("back-other-way", 34f, 6f, 270f, -12f), ("flank", 30f, 58f, 180f, 5f), ("up-the-flank", 30f, 40f, 180f, 0f),
            ("neck", 84f, 12f, 90f, -10f), ("leg", 88f, 46f, 270f, -10f), ("shoulder", 60f, 28f, 200f, -8f), ("camp", 118f, 56f, 250f, 0f),
        };

        /// <summary>Stands there, looks that way, and buys the first Baa-bot.</summary>
        IEnumerator Buy(float x, float z, float yaw, float pitch)
        {
            var s = game.State;
            s.Baler = true; s.Tool = 3; s.Carry = 2; s.Levels.Remove("baabot");
            world.Field.Follow(new Vector3(x, 0f, z), immediate: true);
            game.Player.Place(new Vector3(x, 0f, z), yaw, pitch); game.Input.Move = Vector2.zero; game.Cutter.AimAssist = false;
            yield return null; yield return null; yield return null;
            Assert.AreEqual(0, game.Bots.Count);
            s.Coins = 40_000; Assert.IsTrue(s.TryBuyUpgrade("baabot"));
        }

        [UnityTest, Timeout(180000)]
        public IEnumerator ANewBotLandsBeforeYourEyes()
        {
            var wrong = new List<string>();
            foreach (var (name, x, z, yaw, pitch) in Spots)
            {
                yield return Buy(x, z, yaw, pitch);
                int landed = 0, falling = 0, watched = 0; var beep = game.Bots.Landed; string where = "never landed"; bool middle = false;
                game.Bots.Landed = p => { landed++; beep(p); middle = InTheMiddle(p, out where); };
                for (int i = 0; i < 60; i++)
                {
                    yield return null;
                    if (landed == 0 && Bot() is Transform b) { falling++; var v = world.Camera.WorldToViewportPoint(b.position); if (v.z > 0f && v.x > 0f && v.x < 1f && v.y > 0f && v.y < 1f) watched++; }
                    if (i == 8 || i == 16 || i == 24 || i == 40) Picture($"landing-{name}-{i:00}");
                }
                game.Bots.Landed = beep;
                bool seen = Look("2 s", out var line); Debug.Log($"[sight] {name} {line}; landed {where}; in the picture for {watched} of {falling} frames of the fall");
                if (!seen) wrong.Add(name + " " + line); if (!middle) wrong.Add(name + ": not in the middle of the view: " + where); if (landed != 1) wrong.Add($"{name}: {landed} landings");
                Close("landing-" + name + "-close");
            }
            Assert.IsEmpty(wrong, string.Join("; ", wrong));
        }

        /// <summary>A picture of the bot from up close, wherever it is.</summary>
        void Close(string name)
        {
            var cam = world.Camera; var bot = Bot(); if (rt == null || bot == null) return;
            var pos = cam.transform.position; var rot = cam.transform.rotation;
            game.Hud.GetComponent<Canvas>().enabled = false;
            cam.transform.position = bot.TransformPoint(-0.95f, 0.85f, 1.25f); cam.transform.LookAt(bot.TransformPoint(0.12f, 0.08f, 0f), bot.up); Picture(name);
            game.Hud.GetComponent<Canvas>().enabled = true;
            cam.transform.SetPositionAndRotation(pos, rot);
        }

        /// <summary>The whole body in the middle of the picture: not under the panels above, the bag's bar below or the hand at the lower right.</summary>
        bool InTheMiddle(Vector3 at, out string where)
        {
            var cam = world.Camera; cam.aspect = (float)W / H;
            var v = cam.WorldToViewportPoint(at + Vector3.up * 0.2f);
            float half = 0.55f / (2f * v.z * Mathf.Tan(cam.fieldOfView * 0.5f * Mathf.Deg2Rad) * cam.aspect);
            where = $"at {v.x:F2}, {v.y:F2} of the picture, {v.z:F1} m off";
            return v.z > 1f && v.x > 0.25f && v.x + half < 0.76f && v.y > 0.22f && v.y < 0.7f && !(v.x + half > 0.52f && v.y < 0.32f);
        }

        /// <summary>In the air it is never a black shape: its own picture, with and without it, all the way down. Needs a screen.</summary>
        [UnityTest, Timeout(300000)]
        public IEnumerator ItIsLitAllTheWayDown()
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a screen");
            const int w = 852, h = 393;
            var small = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32); var tex = new Texture2D(w, h, TextureFormat.RGB24, false);
            Color32[] Shot() { var cam = world.Camera; var t = cam.targetTexture; cam.targetTexture = small; cam.Render(); cam.targetTexture = t; var was = RenderTexture.active; RenderTexture.active = small; tex.ReadPixels(new Rect(0, 0, w, h), 0, 0); RenderTexture.active = was; return tex.GetPixels32(); }
            int looked = 0; var dark = new List<string>();
            foreach (var (name, x, z, yaw, pitch) in Spots)
            {
                yield return Buy(x, z, yaw, pitch);
                bool down = false; var beep = game.Bots.Landed; game.Bots.Landed = p => { down = true; beep(p); };
                for (int i = 0; i < 60 && !down; i++)
                {
                    yield return null;
                    var bot = Bot(); if (bot == null || i % 4 != 0) continue;
                    var body = bot.GetComponent<MeshRenderer>(); body.shadowCastingMode = ShadowCastingMode.Off; // its shadow on the wool is not it
                    var with = Shot(); body.forceRenderingOff = true; var without = Shot(); body.forceRenderingOff = false;
                    var mid = world.Camera.WorldToViewportPoint(bot.TransformPoint(0f, 0.2f, 0f)); bool whole = mid.y > 0.05f && mid.y < 0.95f && mid.x > 0.05f && mid.x < 0.95f; // not just its rubber rim
                    long sum = 0, blue = 0; int n = 0;
                    for (int k = 0; k < with.Length; k++)
                    {
                        Color32 a = with[k], b = without[k];
                        if (Mathf.Abs(a.r - b.r) + Mathf.Abs(a.g - b.g) + Mathf.Abs(a.b - b.b) < 40) continue;
                        n++; sum += (a.r * 3 + a.g * 6 + a.b) / 10; if (a.b > a.r + 25 && a.b > 60) blue++;
                    }
                    if (n < 150) continue; // out of the picture still
                    looked++; string line = $"{name} frame {i}: {n} pixels, brightness {sum / n} of 255, {100 * blue / n}% clearly blue";
                    Debug.Log("[lit] " + line); if (sum / n < 45 || whole && n > 500 && blue * 5 < n) dark.Add(line); // fewer: flying wool hides most of it
                }
                game.Bots.Landed = beep;
            }
            small.Release(); Object.Destroy(small); Object.Destroy(tex);
            Assert.Greater(looked, 20, "seen on its way down"); Assert.IsEmpty(dark, string.Join("; ", dark));
        }

        [UnityTest, Explicit, Timeout(300000)]
        public IEnumerator FarOffTheyArePointedOut()
        {
            var s = game.State;
            yield return Buy(34f, 6f, 90f, -12f);
            s.Levels["baabot"] = 4; s.Levels["botblades"] = 2;
            for (int i = 0; i < 300; i++) yield return null;
            Picture("four-bots-10s");
            Assert.AreEqual(4, game.Bots.Working, "all at work");
            // From the camp, looking at her, and then turned away.
            foreach (var (name, x, z, yaw, pitch) in new[] { ("far-camp", 60f, 74f, 200f, 10f), ("far-turned", 34f, 6f, 270f, -5f), ("far-side", 34f, 6f, 180f, -5f) })
            {
                game.Player.Place(new Vector3(x, 0f, z), yaw, pitch);
                world.Field.Follow(new Vector3(x, 0f, z), immediate: true);
                for (int i = 0; i < 60; i++) yield return null;
                Picture(name);
                bool lost = game.Bots.Lost(out var at);
                Debug.Log($"[sight] {name}: {(lost ? "pointed out, " + (at - game.Player.Feet).magnitude.ToString("F0") + " m" : "in view")}");
            }
        }

        /// <summary>Where the bot is as seen by the player; true if some of it can be seen.</summary>
        bool Look(string when, out string line)
        {
            var bot = Bot(); var cam = world.Camera; cam.aspect = (float)W / H;
            if (bot == null) { line = when + ": NO BOT"; return false; }
            var b = bot.GetComponent<MeshRenderer>().bounds; var eye = cam.transform.position;
            var to = bot.position - eye; float bearing = Mathf.DeltaAngle(game.Player.Yaw, Mathf.Atan2(to.x, to.z) * Mathf.Rad2Deg);
            // Rays to the middle of the bot's body and four spots round its shoulder, against the wool in between.
            int seen = 0; bool inFrame = false;
            foreach (var on in new[] { new Vector3(0f, 0.32f, 0f), new Vector3(0.4f, 0.24f, 0f), new Vector3(-0.4f, 0.24f, 0f), new Vector3(0f, 0.24f, 0.4f), new Vector3(0f, 0.24f, -0.4f) })
            {
                var at = bot.TransformPoint(on); var v = cam.WorldToViewportPoint(at);
                if (v.z <= 0f || v.x < 0f || v.x > 1f || v.y < 0f || v.y > 1f) continue;
                inFrame = true; bool blocked = false; float far = (at - eye).magnitude;
                for (float d = 0.3f; d < far - 0.3f && !blocked; d += 0.1f)
                {
                    var p = Vector3.Lerp(eye, at, d / far);
                    blocked = p.y < Land.Height(p.x, p.z) + SheepShape.Skin(p.x, p.z) + world.Field.WoolDepthAnywhere(p.x, p.z);
                }
                if (!blocked) seen++;
            }
            float ground = Land.Height(bot.position.x, bot.position.z) + SheepShape.Skin(bot.position.x, bot.position.z) + world.Field.WoolDepthAnywhere(bot.position.x, bot.position.z);
            float tall = 830f * 2f * b.extents.y / (2f * to.magnitude * Mathf.Tan(cam.fieldOfView * 0.5f * Mathf.Deg2Rad));
            line = $"{when}: {to.magnitude:F1} m off, bearing {bearing:F0}, {bot.position.y - game.Player.Feet.y:F1} m above the feet, base {(bot.position.y - ground) * 100f:F0} cm over the wool, {(inFrame ? "in the picture" : "out of the picture")}, {seen} of 5 points clear, {tall:F0} px of 830 high, {(bot.gameObject.activeSelf ? "on" : "off")}";
            return inFrame && seen > 0;
        }

        [UnityTest, Explicit, Timeout(600000)]
        public IEnumerator WhereTheFirstBotIs()
        {
            int all = 0, atOnce = 0, later = 0, behind = 0;
            foreach (var (name, x, z, yaw, pitch) in Spots)
            {
                yield return Buy(x, z, yaw, pitch);
                for (int i = 0; i < 20; i++) yield return null;
                Picture(name + "-falling");
                for (int i = 0; i < 16; i++) yield return null;
                bool ever = Look("bought", out var line);
                if (all == 0) { var m = Bot().GetComponent<MeshFilter>().sharedMesh.bounds; Debug.Log($"[sight] the bot is {m.size.x:F2} x {m.size.z:F2} m and {m.size.y:F2} m high, from {m.min.y:F2} m; material {Bot().GetComponent<MeshRenderer>().sharedMaterial.name}, shader {Bot().GetComponent<MeshRenderer>().sharedMaterial.shader.name}"); }
                Debug.Log($"[sight] {name} {line}"); Picture(name + "-00s"); all++; if (ever) atOnce++;
                float part = 0f;
                for (int i = 1; i <= 600; i++)
                {
                    yield return null;
                    if (i % 15 == 0 && Look("", out _)) { ever = true; part++; }
                    if (i == 150 || i == 600) { Look(i == 150 ? "5 s" : "20 s", out line); Debug.Log($"[sight] {name} {line}"); Picture(name + (i == 150 ? "-05s" : "-20s")); }
                }
                if (ever) later++;
                Debug.Log($"[sight] {name}: in sight {part / 40f * 100f:F0}% of the first 20 s");
                // And looking straight at it from here: is it drawn, and does anything hide it?
                var bot = Bot(); var cam = world.Camera; var rot = cam.transform.rotation; cam.transform.LookAt(bot.position + Vector3.up * 0.2f); Picture(name + "-turned");
                Look("turned to it", out line); Debug.Log($"[sight] {name} {line}");
                cam.transform.rotation = rot; Close(name + "-close");
            }
            Debug.Log($"[sight] {all} spots: seen at once from {atOnce}, within 20 s from {later}");
            Assert.Greater(all, 0);
        }
    }
}

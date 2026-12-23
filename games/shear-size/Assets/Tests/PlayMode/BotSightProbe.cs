using System.Linq;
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
            Time.captureDeltaTime = 0f; Time.timeScale = 1f; BaaBots.Clock = System.Diagnostics.Stopwatch.GetTimestamp;
            if (rt != null) { world.Camera.targetTexture = null; rt.Release(); Object.Destroy(rt); }
            Object.Destroy(game.Hud.gameObject);
            Object.Destroy(game.gameObject);
            Object.Destroy(world.gameObject);
            File.Delete(path);
            yield return null;
        }

        int W = 2556; const int H = 1179; // 19.5:9, or 16:9 (Shape)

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

        static readonly (string name, int tool, bool wide)[] Hands =
        {
            ("nail", 0, true), ("clippers", 3, true), ("trimmer", 4, true), ("ride-on", 6, true), ("combine", 7, true),
            ("nail", 0, false), ("clippers", 3, false), ("trimmer", 4, false), ("combine", 7, false),
        };

        /// <summary>The shape of the screen: 19.5:9 or 16:9.</summary>
        void Shape(bool wide)
        {
            int w = wide ? 2556 : 2096; world.Camera.aspect = (float)w / H;
            if (w == W || SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) { W = w; return; }
            W = w;
            if (rt == null) return;
            world.Camera.targetTexture = null; rt.Release(); Object.Destroy(rt);
            rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
            world.Camera.targetTexture = rt; world.Camera.ResetAspect(); Canvas.ForceUpdateCanvases();
        }

        /// <summary>Stands there, looks that way, and buys the first Baa-bot.</summary>
        IEnumerator Buy(float x, float z, float yaw, float pitch, int tool = 3)
        {
            var s = game.State;
            s.Baler = true; s.Tool = tool; s.Carry = 2; s.Levels.Remove("baabot"); world.Field.Regrow(); game.Cutter.Carry = 0f;
            world.Field.Follow(new Vector3(x, 0f, z), immediate: true);
            game.Player.Place(new Vector3(x, 0f, z), yaw, pitch); game.Input.Move = Vector2.zero; game.Cutter.AimAssist = false;
            for (int i = 0; i < 12; i++) yield return null;
            Assert.AreEqual(0, game.Bots.Count);
            s.Coins = 40_000;
            if (tool < 3) s.Levels["baabot"] = 1; // the shop sells them from the clippers on
            else Assert.IsTrue(s.TryBuyUpgrade("baabot"));
        }

        /// <summary>
        /// From eight spots, with a small, a middling and the largest hand tool and with vehicles, on a long and on a
        /// 16:9 screen: it lands on wool, on nothing solid, and in the open part of the picture. Where so little is open
        /// that some of it is covered, it still shows, or the marker points to it.
        /// </summary>
        [UnityTest, Timeout(1200000)]
        public IEnumerator ANewBotLandsBeforeYourEyes()
        {
            var wrong = new List<string>(); int all = 0, open = 0, beside = 0, walled = 0, middle = 0;
            var marker = game.Hud.transform.Find("BotMarker").gameObject;
            foreach (var (hand, tool, wide) in Hands)
            {
                Shape(wide);
                foreach (var (at, x, z, yaw, pitch) in Spots)
                {
                    string name = $"{at}-{hand}-{(wide ? "19" : "16")}";
                    yield return Buy(x, z, yaw, pitch, tool);
                    float wall = NoseToWool();
                    int landed = 0; var beep = game.Bots.Landed; Vector3 spot = default; float wool = 0f;
                    game.Bots.Landed = p => { landed++; beep(p); spot = p; wool = world.Field.WoolDepthAnywhere(p.x, p.z); };
                    int took = 0; bool fell = false, marked = false, look = tool == 3 && wide; float shows = -1f, covered = 1f; int inAir = 0, inOpen = 0; float enters = -1f;
                    // A second on; longer if it is hidden or has driven off by then: the marker comes a second and a half later.
                    bool Gone() { var b = Bot(); if (b == null) return false; var a = world.Camera.WorldToViewportPoint(b.position); return a.z < 0f || a.x < 0f || a.x > 1f || a.y < 0f || a.y > 1f; }
                    for (int i = 0, after = 0; i < 400 && (after < 30 || !marked && after < 90 && (shows < 0.85f || Gone())); i++, after += landed)
                    {
                        yield return null;
                        if (landed == 1 && covered == 1f) { covered = PanelShare(spot); shows = Shows(); if (!look) Picture($"land-{name}"); else Picture($"landing-{at}-3-landed"); }
                        if (landed == 0 && Bot() is Transform air && world.Camera.WorldToViewportPoint(air.position) is var up && up.z > 0f && up.x > 0f && up.x < 1f && up.y > 0f && up.y < 1f) { if (inAir++ == 0) enters = up.x; if (PanelShare(air.position) < 0.3f) inOpen++; }
                        marked |= landed > 0 && marker.activeSelf; if (landed == 0) took = i;
                        if (!look) continue;
                        if (i == 8) Picture($"landing-{at}-1-bought");
                        if (!fell && landed == 0 && Bot() is Transform b) { var a = world.Camera.WorldToViewportPoint(b.position); if (a.z > 0f && a.x > 0f && a.x < 1f && a.y > 0f && a.y < 0.85f) { fell = true; Picture($"landing-{at}-2-falling"); } }
                        if (after == 15) Picture($"landing-{at}-4-after");
                    }
                    game.Bots.Landed = beep;
                    bool seen = Look("then", out var line); var v = world.Camera.WorldToViewportPoint(spot + Vector3.up * 0.2f);
                    Debug.Log($"[sight] {name}: landed after {took} frames at {v.x:F2}, {v.y:F2} of the picture, {v.z:F1} m off, on {wool * 100f:F0} cm of wool, {(shows < 0f ? "not looked at" : $"{shows * 100f:F0}% of it clear of the hand and the panels")}, {covered * 100f:F0}% behind panels, {inOpen} of {inAir} frames of its fall clear of them{(marked ? ", marker on" : "")}. {line}");
                    // Close to a steep wall it goes down just outside the picture, seen on its way; with the wall right before the eye
                    // there is nowhere to see it fall either. The pointer is on at once.
                    bool outside = v.z <= 0f || v.x < 0.03f || v.x > 0.97f || v.y < 0.03f || v.y > 0.97f; float off = (spot - world.Camera.transform.position).magnitude;
                    all++; if (outside) { if (marked && inAir >= 5) beside++; else if (marked && wall >= 0.85f) walled++; } else if (shows < 0f ? covered < 0.05f : shows >= 0.8f) open++;
                    if (enters >= 0.28f && enters <= 0.72f) middle++;
                    Debug.Log($"[sight] {name}: comes in at {enters:F2}, {inAir} frames in the picture{(outside ? $", lands outside it, {wall * 100f:F0}% of the picture nearer than 2.9 m" : "")}");
                    if (off < (Mathf.Abs(v.x - 0.5f) > 0.2f ? 2.7f : 3.8f)) wrong.Add($"{name}: {off:F1} m from the eye");
                    if (landed != 1) wrong.Add($"{name}: {landed} landings");
                    if (took > 60) wrong.Add($"{name}: {took} frames before it is down"); // two seconds
                    if (wool < 0.05f) wrong.Add($"{name}: on {wool * 100f:F0} cm of wool");
                    if (Solids.Blocked(new Vector2(spot.x, spot.z), 0.5f)) wrong.Add(name + ": in something solid");
                    if (!marked && (!seen || shows >= 0f && shows < 0.6f)) wrong.Add($"{name}: hidden and not pointed out ({shows * 100f:F0}% shows). {line}");
                    if (look) Close("landing-" + at + "-close");
                }
            }
            Shape(true);
            Debug.Log($"[sight] {open} of {all} in the open, {beside} just outside the picture, {walled} with the wall right before the eye and the pointer on, {middle} came in through the middle");
            Assert.IsEmpty(wrong, string.Join("; ", wrong));
            Assert.GreaterOrEqual(open + beside + walled, all * 90 / 100, "in the open part of the picture"); // the big ones close by are 80 to 84% clear
        }

        [System.Runtime.InteropServices.DllImport("libc")] static extern int clock_gettime(int which, out Since t);
        struct Since { public long Seconds, Nanos; }

        /// <summary>What this thread itself has worked, in Stopwatch ticks. The plain clock off Linux.</summary>
        static long ThreadTime()
        {
            if (Application.platform != RuntimePlatform.LinuxEditor) return System.Diagnostics.Stopwatch.GetTimestamp();
            clock_gettime(3, out var t);
            return (long)((t.Seconds + t.Nanos * 1e-9) * System.Diagnostics.Stopwatch.Frequency);
        }

        /// <summary>
        /// With the combine, which covers the most and swings: what each frame spends on marking, looking for a place
        /// and seeing whether the bot is hidden, from the purchase to 16 s after. And none of it leaves garbage.
        /// </summary>
        [UnityTest, Timeout(1200000)]
        public IEnumerator LookingForAPlaceIsCheap()
        {
            BaaBots.Clock = ThreadTime; // where there is one: another program's turn is no cost of ours
            var ms = new List<double>(); double tick = 1000.0 / System.Diagnostics.Stopwatch.Frequency; bool warm = false;
            foreach (var (at, x, z, yaw, pitch) in new[] { Spots[0] }.Concat(Spots))
            {
                yield return Buy(x, z, yaw, pitch, 7);
                double worst = 0.0, sum = 0.0; int n = 0, when = 0; long was = game.Bots.Sighting;
                for (int i = 0; i < 500; i++)
                {
                    yield return null;
                    double t = (game.Bots.Sighting - was) * tick; was = game.Bots.Sighting;
                    if (warm) ms.Add(t); // the first round is the compiler's
                    sum += t; n++; if (t > worst) { worst = t; when = i; }
                }
                Debug.Log($"[sight] cost {(warm ? at : "warming up")}: mean {sum / n:F3} ms, worst {worst:F3} ms a frame, in frame {when}");
                if (warm) { game.Bots.Rehearse(); Assert.That(() => { game.Bots.Rehearse(); }, new NUnit.Framework.Constraints.NotConstraint(new UnityEngine.TestTools.Constraints.AllocatingGCMemoryConstraint())); }
                warm = true;
            }
            ms.Sort();
            Debug.Log($"[sight] cost with the combine, {ms.Count} frames: mean {ms.Average():F3} ms, 99 of 100 under {ms[ms.Count * 99 / 100]:F3} ms, worst {ms[ms.Count - 1]:F3} ms; {game.Bots.Cover.Dots} dots in all");
            Assert.Less(ms.Average(), 0.3, "ms a frame"); // the worst is in the log: on a busy machine it is somebody else's
        }

        /// <summary>How much of the picture is wool nearer than a bot may land.</summary>
        float NoseToWool()
        {
            int near = 0, all = 0;
            for (int i = 0; i < 13; i++) for (int j = 0; j < 12; j++)
            {
                var line = world.Camera.ViewportPointToRay(new Vector3(0.11f + 0.064f * i, 0.13f + 0.066f * j, 0f)); all++;
                for (float d = 0.5f; d < 2.9f; d += 0.1f)
                {
                    var p = line.GetPoint(d);
                    if (p.y < Land.Height(p.x, p.z) + SheepShape.Skin(p.x, p.z) + world.Field.WoolDepthAnywhere(p.x, p.z)) { near++; break; }
                }
            }
            return (float)near / all;
        }

        readonly List<Rect> panels = new List<Rect>();

        /// <summary>How much of the round of a bot there is behind the HUD's panels or out of the picture.</summary>
        float PanelShare(Vector3 at)
        {
            panels.Clear(); game.Hud.Reserved(panels); int hidden = 0;
            for (int k = 0; k < 12; k++)
            {
                var v = world.Camera.WorldToViewportPoint(at + new Vector3(Mathf.Cos(k * 0.5236f) * 0.5f, 0.2f, Mathf.Sin(k * 0.5236f) * 0.5f));
                if (v.z <= 0f || v.x < 0f || v.x > 1f || v.y < 0f || v.y > 1f || panels.Exists(p => p.Contains(new Vector2(v.x, v.y)))) hidden++;
            }
            return hidden / 12f;
        }

        /// <summary>
        /// How much of the bot is to be seen, 0 to 1, as drawn: its own pixels with the hand and the tool there against those
        /// without them, less what is behind a panel. -1 without a screen.
        /// </summary>
        float Shows()
        {
            var bot = Bot(); if (bot == null || SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) return -1f;
            int w = W / 4, h = H / 4; var cam = world.Camera; var body = bot.GetComponent<MeshRenderer>(); var canvas = game.Hud.GetComponent<Canvas>();
            var small = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32); var tex = new Texture2D(w, h, TextureFormat.RGB24, false);
            var held = new List<Renderer>(); foreach (var r in cam.GetComponentsInChildren<Renderer>()) if (!r.forceRenderingOff) held.Add(r);
            Color32[] Shot() { var t = cam.targetTexture; cam.targetTexture = small; cam.Render(); cam.targetTexture = t; var was = RenderTexture.active; RenderTexture.active = small; tex.ReadPixels(new Rect(0, 0, w, h), 0, 0); RenderTexture.active = was; return tex.GetPixels32(); }
            bool[] Own() { var with = Shot(); body.forceRenderingOff = true; var without = Shot(); body.forceRenderingOff = false; var own = new bool[with.Length]; for (int k = 0; k < own.Length; k++) own[k] = Mathf.Abs(with[k].r - without[k].r) + Mathf.Abs(with[k].g - without[k].g) + Mathf.Abs(with[k].b - without[k].b) > 40; return own; }
            panels.Clear(); game.Hud.Reserved(panels); // in this picture's own shape, before the canvas goes
            var shadow = body.shadowCastingMode; body.shadowCastingMode = ShadowCastingMode.Off; canvas.enabled = false;
            var seen = Own(); foreach (var r in held) r.forceRenderingOff = true; var whole = Own(); foreach (var r in held) r.forceRenderingOff = false;
            canvas.enabled = true; body.shadowCastingMode = shadow;
            int all = 0, clear = 0;
            for (int k = 0; k < whole.Length; k++)
            {
                if (!whole[k]) continue; all++;
                var v = new Vector2((k % w + 0.5f) / w, (k / w + 0.5f) / h);
                if (seen[k] && !panels.Exists(p => p.Contains(v))) clear++;
            }
            small.Release(); Object.Destroy(small); Object.Destroy(tex);
            return all < 20 ? 0f : (float)clear / all;
        }

        /// <summary>A picture of the bot from up close, wherever it is.</summary>
        void Close(string name, Transform bot = null)
        {
            var cam = world.Camera; if (bot == null) bot = Bot(); if (rt == null || bot == null) return;
            var pos = cam.transform.position; var rot = cam.transform.rotation;
            game.Hud.GetComponent<Canvas>().enabled = false; var held = cam.GetComponentsInChildren<Renderer>(); foreach (var r in held) r.forceRenderingOff = true;
            cam.transform.position = bot.TransformPoint(-0.95f, 0.85f, 1.25f); cam.transform.LookAt(bot.TransformPoint(0.12f, 0.08f, 0f), bot.up); Picture(name);
            game.Hud.GetComponent<Canvas>().enabled = true; foreach (var r in held) r.forceRenderingOff = false;
            cam.transform.SetPositionAndRotation(pos, rot);
        }

        /// <summary>In the air it is never a black shape: its own picture, with and without it, all the way down. Needs a screen.</summary>
        [UnityTest, Timeout(300000)]
        public IEnumerator ItIsLitAllTheWayDown()
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a screen");
            const int w = 852, h = 393;
            var small = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32); var tex = new Texture2D(w, h, TextureFormat.RGB24, false);
            // Without the HUD: it comes down behind a panel now and then, and that is no darkness of its own.
            Color32[] Shot() { var cam = world.Camera; var t = cam.targetTexture; game.Hud.GetComponent<Canvas>().enabled = false; cam.targetTexture = small; cam.Render(); cam.targetTexture = t; game.Hud.GetComponent<Canvas>().enabled = true; var was = RenderTexture.active; RenderTexture.active = small; tex.ReadPixels(new Rect(0, 0, w, h), 0, 0); RenderTexture.active = was; return tex.GetPixels32(); }
            int looked = 0; var dark = new List<string>();
            foreach (var (name, x, z, yaw, pitch) in Spots)
            {
                yield return Buy(x, z, yaw, pitch);
                bool down = false; var beep = game.Bots.Landed; game.Bots.Landed = p => { down = true; beep(p); };
                for (int i = 0; i < 60 && !down; i++)
                {
                    yield return null;
                    var bot = Bot(); if (bot == null || i % 3 != 0) continue;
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
                    looked++; string line = $"{name} frame {i}: {n} pixels, brightness {sum / n} of 255, {100 * blue / n}% clearly blue, its middle at {mid.x:F2}, {mid.y:F2}, {mid.z:F1} m off";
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
            // No two with the same scuffs.
            int n = 0; foreach (var r in Object.FindObjectsByType<MeshRenderer>(FindObjectsSortMode.InstanceID)) if (r.name.StartsWith("BaaBot")) Close("scuffs-" + n++, r.transform);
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
                for (int i = 0; i < 200 && Bot() == null; i++) yield return null; // it looks for its place first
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

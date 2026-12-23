using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>
    /// Where a frame's time goes: each heavy scene is drawn whole, then with one shader's things
    /// hidden at a time, and the scripts are timed one by one. Only comparable on one machine that
    /// is doing nothing else. Needs a screen and $SHOTS_DIR; writes cost.txt and a picture of each scene there.
    /// </summary>
    public class FrameCostProbe
    {
        const int W = 2532, H = 1170; // the iPhone 14, at the level it gets
        static string Dir => System.Environment.GetEnvironmentVariable("SHOTS_DIR");

        static readonly (string name, Vector3 feet, float yaw, float pitch)[] Scenes =
        {
            ("camp", new Vector3(128.6f, 0f, 51.2f), 225f, 2f), ("start", new Vector3(124.5f, 0f, 57.5f), 210f, -6f),
            ("meadow", new Vector3(150f, 0f, 70f), 60f, 0f), ("robots", new Vector3(60f, 0f, 62f), 180f, -10f),
            ("neck", new Vector3(80f, 0f, 14f), 250f, -22f), ("flank", new Vector3(34f, 0f, 30f), 180f, -5f),
        };

        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator WhereTheTimeGoes()
        {
            if (string.IsNullOrEmpty(Dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            Time.captureDeltaTime = 1f / 60f; LogAssert.ignoreFailingMessages = true;
            var path = Path.Combine(Application.temporaryCachePath, "cost-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".save"); File.Delete(path);
            Quality.Apply(Quality.Level.Medium);
            var world = WorldBuilder.Build(); var game = Game.Start(world);
            Haptics.Enabled = false; game.Input.Scripted = true;
            var rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 }; world.Camera.targetTexture = rt;
            var pixel = new Texture2D(1, 1, TextureFormat.RGB24, false); var watch = new System.Diagnostics.Stopwatch(); var log = new List<string>();
            void Say(string s) { log.Add(s); Debug.Log("[cost] " + s); File.WriteAllLines(Path.Combine(Dir, "cost.txt"), log); }

            var s = game.State; s.Baler = true; s.Levels["press"] = 10; s.Levels["truck"] = 9; s.Levels["baabot"] = 12; s.Levels["sheepdog"] = 4;
            for (float t = 0f; t < 20f; t += Time.deltaTime) { s.Pile += 300 * Time.deltaTime; yield return null; }

            double Draw()
            {
                watch.Restart(); world.Camera.Render();
                var was = RenderTexture.active; RenderTexture.active = rt; pixel.ReadPixels(new Rect(0, 0, 1, 1), 0, 0); RenderTexture.active = was; // waits for the GPU
                return watch.Elapsed.TotalMilliseconds;
            }
            double Middle(List<double> l) { l.Sort(); return l[l.Count / 2]; }

            var only = System.Environment.GetEnvironmentVariable("SCENES");
            foreach (var (name, feet, yaw, pitch) in Scenes)
            {
                if (!string.IsNullOrEmpty(only) && !only.Split(',').Contains(name)) continue;
                game.Player.Place(feet, yaw, pitch);
                for (int i = 0; i < 90; i++) yield return null;
                var all = Object.FindObjectsByType<Renderer>(FindObjectsSortMode.None).Where(r => r.enabled && !r.forceRenderingOff && r.sharedMaterial != null).ToList();
                var kinds = all.GroupBy(r => r.sharedMaterial.shader.name).OrderByDescending(g => g.Count()).ToList();
                var whole = new List<double>(); var without = kinds.Select(_ => new List<double>()).ToList();
                // Whole and without take turns, so a machine that warms up counts for both alike.
                for (int turn = 0; turn < 5; turn++)
                    for (int k = 0; k < kinds.Count; k++)
                    {
                        for (int i = 0; i < 4; i++) { double t = Draw(); if (i > 0) whole.Add(t); }
                        foreach (var r in kinds[k]) r.forceRenderingOff = true;
                        for (int i = 0; i < 4; i++) { double t = Draw(); if (i > 0) without[k].Add(t); }
                        foreach (var r in kinds[k]) r.forceRenderingOff = false;
                    }
                double full = Middle(whole);
                Say($"== {name}: {full:F1} ms, {all.Count(r => r.isVisible)} of {all.Count} things in view");
                foreach (var (kind, ms) in kinds.Select((g, k) => (g, full - Middle(without[k]))).OrderByDescending(x => x.Item2).Take(12))
                    Say($"   {ms,5:F1} ms  {kind.Key} ({kind.Count()})");
                // Who throws the shadows, and how many triangles each kind has in the camera's view (each more again in every shadow cascade it reaches).
                long Tris(Renderer r) { var f = r is SkinnedMeshRenderer sk ? sk.sharedMesh : r.TryGetComponent<MeshFilter>(out var mf) ? mf.sharedMesh : null; long n = 0; if (f != null) for (int m = 0; m < f.subMeshCount; m++) n += f.GetIndexCount(m) / 3; return n; }
                var planes = GeometryUtility.CalculateFrustumPlanes(world.Camera);
                foreach (var k in kinds.Select(g => (g.Key, seen: g.Where(r => GeometryUtility.TestPlanesAABB(planes, r.bounds)).ToList(), cast: g.Where(r => r.shadowCastingMode != UnityEngine.Rendering.ShadowCastingMode.Off).ToList())).OrderByDescending(k => k.seen.Sum(Tris)).Take(16))
                {
                    var with = new List<double>(); var less = new List<double>(); var modes = k.cast.Select(r => r.shadowCastingMode).ToList();
                    if (k.cast.Count > 0) for (int turn = 0; turn < 6; turn++)
                    {
                        for (int i = 0; i < 4; i++) { double t = Draw(); if (i > 0) with.Add(t); }
                        foreach (var r in k.cast) r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                        for (int i = 0; i < 4; i++) { double t = Draw(); if (i > 0) less.Add(t); }
                        for (int i = 0; i < modes.Count; i++) k.cast[i].shadowCastingMode = modes[i];
                    }
                    Say($"   {k.seen.Sum(Tris) / 1000,5}k triangles in view, {k.seen.Count,3} things; {k.cast.Sum(Tris) / 1000,5}k cast{(k.cast.Count > 0 ? $", {Middle(with) - Middle(less):F1} ms" : "")}  {k.Key}");
                }

                // The settings: what each one costs, turn about in the same way.
                var urp = (UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset)UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline;
                var seen = UnityEngine.Rendering.Universal.CameraExtensions.GetUniversalAdditionalCameraData(world.Camera);
                float far = urp.shadowDistance; int soft = Soft(urp, -1); bool post = seen.renderPostProcessing;
                List<MeshRenderer> Shells(string ring, int every, int from) => Object.FindObjectsByType<MeshRenderer>(FindObjectsSortMode.None).Where(r => r.name.StartsWith("Shell") && r.transform.parent != null && r.transform.parent.name == ring && int.Parse(r.name.Substring(5)) % every == from).ToList();
                (string, System.Action, System.Action) Without(string what, List<MeshRenderer> l) => (what, () => { foreach (var r in l) r.forceRenderingOff = true; }, () => { foreach (var r in l) r.forceRenderingOff = false; });
                var knobs = new (string name, System.Action off, System.Action on)[]
                {
                    Without("no near wool layers", Shells("WoolRing4", 1, 0)), Without("every other near wool layer", Shells("WoolRing4", 2, 0)), Without("no middle wool layers", Shells("WoolRing12", 1, 0)),
                    ("no shadows", () => urp.shadowDistance = 0f, () => urp.shadowDistance = far),
                    ("shadows to 60 m", () => urp.shadowDistance = 60f, () => urp.shadowDistance = far),
                    ("3 shadow cascades", () => urp.shadowCascadeCount = 3, () => urp.shadowCascadeCount = 4),
                    ("2 shadow cascades", () => urp.shadowCascadeCount = 2, () => urp.shadowCascadeCount = 4),
                    ("softer shadows' cheapest kind", () => Soft(urp, 1), () => Soft(urp, soft)),
                    ("hard shadows", () => Soft(urp, 0), () => Soft(urp, soft)),
                    ("no MSAA", () => urp.msaaSampleCount = 1, () => urp.msaaSampleCount = 2),
                    ("four fifths the pixels each way", () => urp.renderScale *= 0.8f, () => urp.renderScale /= 0.8f),
                    ("half the pixels each way", () => urp.renderScale *= 0.5f, () => urp.renderScale /= 0.5f),
                    ("no post-processing", () => seen.renderPostProcessing = false, () => seen.renderPostProcessing = post),
                };
                foreach (var (knob, off, on) in knobs)
                {
                    var with = new List<double>(); var less = new List<double>();
                    for (int turn = 0; turn < 6; turn++)
                    {
                        for (int i = 0; i < 4; i++) { double t = Draw(); if (i > 0) with.Add(t); }
                        off(); for (int i = 0; i < 4; i++) { double t = Draw(); if (i > 0) less.Add(t); }
                        on();
                    }
                    Say($"   {Middle(with) - Middle(less),5:F1} ms  saved by: {knob}");
                }
                Draw();
                var old = RenderTexture.active; RenderTexture.active = rt;
                var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, W, H), 0, 0); tex.Apply(); RenderTexture.active = old;
                File.WriteAllBytes(Path.Combine(Dir, name + ".jpg"), tex.EncodeToJPG(90)); Object.Destroy(tex);
            }

            // The scripts: each is called once more a frame from here, against a clock (the game's own calls go on as well).
            var calls = new List<(string name, System.Action go, MonoBehaviour of)>();
            foreach (var call in new[] { "Update", "LateUpdate" })
                foreach (var b in Object.FindObjectsByType<MonoBehaviour>(FindObjectsSortMode.None).Where(b => b.isActiveAndEnabled && b.GetType().Assembly == typeof(Game).Assembly))
                {
                    var m = b.GetType().GetMethod(call, System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public);
                    if (m != null && m.GetParameters().Length == 0) calls.Add(($"{b.GetType().Name}.{call}", (System.Action)System.Delegate.CreateDelegate(typeof(System.Action), b, m), b));
                }
            var sums = new Dictionary<string, (double sum, double worst)>(); const int frames = 240;
            for (int f = 0; f < frames; f++)
            {
                s.Pile += 5; yield return null;
                foreach (var c in calls.Where(c => c.of != null).GroupBy(c => c.name))
                {
                    watch.Restart(); foreach (var one in c) one.go(); double ms = watch.Elapsed.TotalMilliseconds;
                    sums.TryGetValue(c.Key, out var had); sums[c.Key] = (had.sum + ms, System.Math.Max(had.worst, ms));
                }
            }
            Say("== scripts, ms a frame, and the worst frame");
            foreach (var k in sums.OrderByDescending(k => k.Value.sum).Take(16)) Say($"   {k.Value.sum / frames,6:F3} {k.Value.worst,6:F2}  {k.Key}");

            Quality.Apply(Quality.Current); Time.captureDeltaTime = 0f; world.Camera.targetTexture = null; rt.Release();
            Object.Destroy(rt); Object.Destroy(pixel); Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject); File.Delete(path);
            yield return null;
        }

        /// <summary>
        /// What each part of the picture costs where the wool fills the screen, at the iPhone 14's size and level.
        /// With and without take turns frame by frame and the fast quarter of the frames counts, so other work on
        /// the machine and its changing clock speed fall out. Says how far two equal series differ, to judge the rest by.
        /// </summary>
        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator WhatTheWoolCosts()
        {
            if (string.IsNullOrEmpty(Dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            Time.captureDeltaTime = 1f / 60f; LogAssert.ignoreFailingMessages = true; Quality.Apply(Quality.Level.Medium);
            var building = System.Diagnostics.Stopwatch.StartNew(); var world = WorldBuilder.Build(); building.Stop(); var game = Game.Start(world); Haptics.Enabled = false; game.Input.Scripted = true; world.Camera.enabled = false;
            var rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32); world.Camera.targetTexture = rt; game.Hud.gameObject.SetActive(false);
            var pixel = new Texture2D(1, 1, TextureFormat.RGB24, false); var watch = new System.Diagnostics.Stopwatch(); var log = new List<string>();
            void Say(string t) { log.Add(t); Debug.Log("[cost] " + t); File.WriteAllLines(Path.Combine(Dir, "wool.txt"), log); }
            Say($"the world is built in {building.Elapsed.TotalSeconds:F2} s"); var s = game.State; s.Baler = true; s.Levels["press"] = 4; s.Levels["truck"] = 4; s.Levels["baabot"] = 2; s.Tool = 4;
            var urp = (UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset)UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline;
            var data = UnityEngine.Rendering.Universal.CameraExtensions.GetUniversalAdditionalCameraData(world.Camera);
            void Finish() { var was = RenderTexture.active; RenderTexture.active = rt; pixel.ReadPixels(new Rect(0, 0, 1, 1), 0, 0); RenderTexture.active = was; }
            double Draw() { world.Camera.Render(); Finish(); watch.Restart(); world.Camera.Render(); world.Camera.Render(); Finish(); return watch.Elapsed.TotalMilliseconds / 2; }
            double Fast(List<double> l) { l.Sort(); return l[l.Count / 4]; }
            foreach (var (name, feet, yaw, pitch) in new[] { ("neck", new Vector3(66f, 0f, 2f), 90f, -28f), ("back", new Vector3(20f, 0f, 4f), 180f, -20f), ("flank", new Vector3(34f, 0f, 30f), 180f, -5f), ("camp", new Vector3(128.6f, 0f, 51.2f), 225f, 2f), ("bare back", new Vector3(34f, 0f, 10f), 290f, 14f), ("bare side", new Vector3(30f, 0f, 68f), 180f, -14f) })
            {
                if (name == "bare back") // from here on she is shorn to the skin
                { var cells = Enumerable.Range(0, BodyParts.Cells).ToList(); world.Field.Clear(cells, 0, cells.Count, k => 0.25f, null, toSkin: true); }
                game.Player.Place(feet, yaw, pitch); world.Field.Follow(game.Player.Feet, true);
                for (int i = 0; i < 40; i++) yield return null;
                var all = Object.FindObjectsByType<Renderer>(FindObjectsSortMode.None).Where(r => r.enabled && !r.forceRenderingOff && r.sharedMaterial != null).ToList();
                (string, System.Action<bool>) Hide(string what, System.Func<Renderer, bool> which) { var l = all.Where(which).ToList(); return ($"{what} ({l.Count})", off => { foreach (var r in l) r.forceRenderingOff = off; }); }
                bool In(Renderer r, string ring) => r.transform.parent != null && r.transform.parent.name == ring; bool Kind(Renderer r, string k) => r.sharedMaterial.shader.name == "ShearSize/" + k;
                (string, System.Action<bool>) NoCast(string what, System.Func<Renderer, bool> which) { var l = all.Where(r => which(r) && r.shadowCastingMode != UnityEngine.Rendering.ShadowCastingMode.Off).ToList(); var m = l.Select(r => r.shadowCastingMode).ToList(); return ($"{what} ({l.Count})", off => { for (int i = 0; i < l.Count; i++) l[i].shadowCastingMode = off ? UnityEngine.Rendering.ShadowCastingMode.Off : m[i]; }); }
                float far = urp.shadowDistance, scale = urp.renderScale; int soft = Soft(urp, -1), msaa = urp.msaaSampleCount; bool post = data.renderPostProcessing;
                var knobs = new List<(string name, System.Action<bool> off)>
                {
                    ("nothing changed", _ => { }),
                    Hide("near wool layers", r => In(r, "WoolRing4") && r.name.StartsWith("Shell")), Hide("middle wool layers", r => In(r, "WoolRing12") && r.name.StartsWith("Shell")),
                    Hide("all near wool", r => In(r, "WoolRing4")), Hide("all fine wool", r => Kind(r, "Wool")), Hide("far fleece", r => Kind(r, "FleeceFar")), Hide("fringe", r => Kind(r, "FleeceFringe")),
                    Hide("grass", r => Kind(r, "Grass")), Hide("ground", r => Kind(r, "Meadow")), Hide("everything", r => true), Hide("everything but wool", r => !Kind(r, "Wool") && !Kind(r, "FleeceFar") && !Kind(r, "FleeceFringe")),
                    NoCast("fine wool's shadows", r => Kind(r, "Wool")), NoCast("far fleece's shadows", r => Kind(r, "FleeceFar")), NoCast("other shadows", r => !Kind(r, "Wool") && !Kind(r, "FleeceFar")),
                    ("all shadows", off => urp.shadowDistance = off ? 0f : far), ("shadows past 45 m", off => urp.shadowDistance = off ? 45f : far), ("2 of 4 cascades", off => urp.shadowCascadeCount = off ? 2 : 4),
                    ("3 of 4 cascades", off => urp.shadowCascadeCount = off ? 3 : 4), ("a shadow map of 1024", off => urp.mainLightShadowmapResolution = off ? 1024 : 2048),
                    ("2 cascades to 60 m", off => { urp.shadowCascadeCount = off ? 2 : 4; urp.shadowDistance = off ? 60f : far; }),
                    ("soft shadows", off => Soft(urp, off ? 0 : soft)), ("soft shadows, but the cheap kind", off => Soft(urp, off ? 1 : soft)),
                    ("MSAA", off => urp.msaaSampleCount = off ? 1 : msaa), ("post-processing", off => data.renderPostProcessing = !off && post),
                    ("a third of the pixels", off => urp.renderScale = off ? scale * 0.816f : scale), ("three quarters of the pixels", off => urp.renderScale = off ? scale * 0.5f : scale),
                };
                var whole = new List<double>();
                foreach (var (knob, off) in knobs)
                {
                    var with = new List<double>(); var less = new List<double>();
                    for (int turn = 0; turn < 14; turn++) { with.Add(Draw()); off(true); less.Add(Draw()); off(false); }
                    whole.AddRange(with); Say($"   {Fast(with) - Fast(less),5:F1} ms  {knob}");
                }
                Say($"== {name}: {Fast(whole):F1} ms a frame, half of them under {whole[whole.Count / 2]:F1}");
                Draw(); var old = RenderTexture.active; RenderTexture.active = rt; var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, W, H), 0, 0); tex.Apply(); RenderTexture.active = old;
                File.WriteAllBytes(Path.Combine(Dir, name + ".jpg"), tex.EncodeToJPG(90)); Object.Destroy(tex);
            }
            Quality.Apply(Quality.Current); Time.captureDeltaTime = 0f; world.Camera.targetTexture = null; rt.Release();
            Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject);
            yield return null;
        }

        /// <summary>Sets how soft shadows are filtered (0 off, 1 low, 2 medium, 3 high) and returns what it was. URP keeps this to itself.</summary>
        static int Soft(UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset urp, int quality)
        {
            const System.Reflection.BindingFlags own = System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic;
            var on = urp.GetType().GetField("m_SoftShadowsSupported", own); var kind = urp.GetType().GetField("m_SoftShadowQuality", own);
            int was = (bool)on.GetValue(urp) ? System.Convert.ToInt32(kind.GetValue(urp)) : 0;
            if (quality >= 0) { on.SetValue(urp, quality > 0); if (quality > 0) kind.SetValue(urp, System.Enum.ToObject(kind.FieldType, quality)); }
            return was;
        }

        /// <summary>The game's own work each frame, part by part, with twelve bots cutting round a player who walks and cuts.</summary>
        [UnityTest, Explicit, Timeout(600000)]
        public IEnumerator WhatTheGameDoesEachFrame()
        {
            if (string.IsNullOrEmpty(Dir)) Assert.Ignore("needs SHOTS_DIR");
            Time.captureDeltaTime = 1f / 60f; LogAssert.ignoreFailingMessages = true;
            var world = WorldBuilder.Build(); var game = Game.Start(world); world.Camera.enabled = false;
            Haptics.Enabled = false; game.Input.Scripted = true;
            var log = new List<string>(); void Say(string t) { log.Add(t); Debug.Log("[cost] " + t); File.WriteAllLines(Path.Combine(Dir, "scripts.txt"), log); }
            var s = game.State; s.Baler = true; s.Levels["press"] = 10; s.Levels["truck"] = 9; s.Levels["baabot"] = 12; s.Levels["sheepdog"] = 4; s.Tool = 4;
            game.Player.Place(new Vector3(30f, 0f, 30f), 180f, 20f);
            for (int i = 0; i < 400; i++) yield return null;
            var watch = new System.Diagnostics.Stopwatch();
            foreach (var walking in new[] { false, true })
            {
                var times = new Dictionary<string, List<double>>();
                void Time_(string name, System.Action a) { watch.Restart(); a(); double ms = watch.Elapsed.TotalMilliseconds; if (!times.TryGetValue(name, out var l)) times[name] = l = new List<double>(); l.Add(ms); }
                var bots = (System.Action)System.Delegate.CreateDelegate(typeof(System.Action), game.Bots, typeof(BaaBots).GetMethod("Update", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic));
                var tufts = new List<int>(); long before = System.GC.GetTotalMemory(false); int gcs = System.GC.CollectionCount(0);
                for (int f = 0; f < 600; f++)
                {
                    game.Input.Move = walking ? new Vector2(0f, 1f) : Vector2.zero;
                    if (walking && f % 200 == 0) game.Player.Place(new Vector3(30f, 0f, 30f), 90f * (f / 200), 20f);
                    yield return null;
                    Time_("Bots.Update (again)", bots);
                    Time_("Field.Follow", () => world.Field.Follow(game.Player.Feet));
                    Time_("Field.Pump" , () => world.Field.Pump());
                    Time_("Parts.Step", () => game.Parts.Step(1f / 60f));
                    Time_("Leftovers.Step", () => game.Leftovers.Step(1f / 60f));
                    Time_("View.Focus", () => world.View.Focus(game.Player.Feet));
                    Time_("Offers.Tick", () => game.Offers.Tick(0f, s, 1, false));
                }
                Say($"== {(walking ? "walking and cutting" : "standing")}: ms a frame, 99 in 100 frames, worst; {System.GC.CollectionCount(0) - gcs} collections");
                foreach (var t in times.OrderByDescending(t => t.Value.Sum()))
                { var l = t.Value; double mean = l.Average(); l.Sort(); Say($"   {mean,6:F3} {l[(int)(l.Count * 0.99)],6:F2} {l[l.Count - 1],6:F2}  {t.Key}"); }
            }
            Time.captureDeltaTime = 0f; Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject);
            yield return null;
        }
    }
}

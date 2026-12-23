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
        const int W = 1800, H = 830;
        static string Dir => System.Environment.GetEnvironmentVariable("SHOTS_DIR");

        static readonly (string name, Vector3 feet, float yaw, float pitch)[] Scenes =
        {
            ("camp", new Vector3(128.6f, 0f, 51.2f), 225f, 2f), ("start", new Vector3(124.5f, 0f, 57.5f), 210f, -6f),
            ("meadow", new Vector3(150f, 0f, 70f), 60f, 0f), ("robots", new Vector3(60f, 0f, 62f), 180f, -10f),
        };

        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator WhereTheTimeGoes()
        {
            if (string.IsNullOrEmpty(Dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            Time.captureDeltaTime = 1f / 60f; LogAssert.ignoreFailingMessages = true;
            var path = Path.Combine(Application.temporaryCachePath, "cost-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".save"); File.Delete(path);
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

            foreach (var (name, feet, yaw, pitch) in Scenes)
            {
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
                var knobs = new (string name, System.Action off, System.Action on)[]
                {
                    ("no shadows", () => urp.shadowDistance = 0f, () => urp.shadowDistance = far),
                    ("shadows to 60 m", () => urp.shadowDistance = 60f, () => urp.shadowDistance = far),
                    ("3 shadow cascades", () => urp.shadowCascadeCount = 3, () => urp.shadowCascadeCount = 4),
                    ("2 shadow cascades", () => urp.shadowCascadeCount = 2, () => urp.shadowCascadeCount = 4),
                    ("softer shadows' cheapest kind", () => Soft(urp, 1), () => Soft(urp, soft)),
                    ("hard shadows", () => Soft(urp, 0), () => Soft(urp, soft)),
                    ("MSAA 2x", () => urp.msaaSampleCount = 2, () => urp.msaaSampleCount = 4),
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

            Time.captureDeltaTime = 0f; world.Camera.targetTexture = null; rt.Release();
            Object.Destroy(rt); Object.Destroy(pixel); Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject); File.Delete(path);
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

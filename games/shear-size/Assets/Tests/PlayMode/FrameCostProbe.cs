using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.World;
using Unity.Profiling;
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
            var path = Path.Combine(Application.temporaryCachePath, "cost.save"); File.Delete(path);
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
                // The settings: what each one costs, turn about in the same way.
                var urp = (UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset)UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline;
                var seen = UnityEngine.Rendering.Universal.CameraExtensions.GetUniversalAdditionalCameraData(world.Camera);
                float far = urp.shadowDistance; bool post = seen.renderPostProcessing;
                var knobs = new (string name, System.Action off, System.Action on)[]
                {
                    ("no shadows", () => urp.shadowDistance = 0f, () => urp.shadowDistance = far),
                    ("shadows to 60 m", () => urp.shadowDistance = 60f, () => urp.shadowDistance = far),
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

            // The scripts, each by its own marker, in the last scene with everything running.
            var markers = new List<(string name, ProfilerRecorder rec)>();
            foreach (var type in typeof(Game).Assembly.GetTypes().Where(t => typeof(MonoBehaviour).IsAssignableFrom(t)))
                foreach (var call in new[] { "Update", "LateUpdate" })
                    if (type.GetMethod(call, System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.DeclaredOnly) != null)
                        markers.Add(($"{type.Name}.{call}", ProfilerRecorder.StartNew(ProfilerCategory.Scripts, $"{type.Name}.{call}() [Invoke]", 1, ProfilerRecorderOptions.Default | ProfilerRecorderOptions.SumAllSamplesInFrame)));
            var sums = new double[markers.Count]; const int frames = 240;
            for (int f = 0; f < frames; f++) { s.Pile += 5; yield return null; for (int i = 0; i < sums.Length; i++) if (markers[i].rec.Valid) sums[i] += markers[i].rec.LastValue / 1e6; }
            Say($"== scripts, ms a frame ({markers.Count(m => m.rec.Valid)} of {markers.Count} markers found)");
            foreach (var i in Enumerable.Range(0, sums.Length).OrderByDescending(i => sums[i]).Take(14)) Say($"   {sums[i] / frames,6:F3}  {markers[i].name}");
            foreach (var m in markers) m.rec.Dispose();

            Time.captureDeltaTime = 0f; world.Camera.targetTexture = null; rt.Release();
            Object.Destroy(rt); Object.Destroy(pixel); Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject); File.Delete(path);
            yield return null;
        }
    }
}

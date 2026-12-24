using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;
using ShearSize.Boot;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.World;
using Unity.Profiling;
using Unity.Profiling.LowLevel.Unsafe;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>
    /// The push mower (and the ride-on and the combine) at work on the left shoulder, at real speed, with everything else going on (robots, dogs, lorries,
    /// the regular save): once loaded, no frame may take over 50 ms. For each that does it logs what was running in it. Needs a
    /// screen, and a machine that is doing nothing else. With HITCH_BEFORE set it goes without FirstLook, to see what that saves.
    /// </summary>
    public class HitchProbe
    {
        const int W = 852, H = 393; // a third of the iPhone 16's each way: the laptop's graphics are not what is being timed

        [UnityTest, Explicit, Timeout(600000)]
        public IEnumerator MowingTheShoulderNeverFreezes([Values(5, 6, 7)] int tool)
        {
            LogAssert.ignoreFailingMessages = true;
#if UNITY_EDITOR
            UnityEditor.ShaderUtil.allowAsyncCompilation = false; // as on a phone: a thing not ready holds the frame up
#endif
            bool screen = SystemInfo.graphicsDeviceType != UnityEngine.Rendering.GraphicsDeviceType.Null;
            var path = Path.Combine(Application.temporaryCachePath, "hitch-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".save"); File.Delete(path);
            Quality.Apply(Quality.Level.Medium);
            var world = WorldBuilder.Build(); var game = Game.Start(world); SaveGame.Attach(game, path);
            Haptics.Enabled = false; game.Input.Scripted = true;
            RenderTexture rt = null; if (screen) { rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 2 }; world.Camera.targetTexture = rt; }
            var first = System.Environment.GetEnvironmentVariable("HITCH_BEFORE") == null ? FirstLook.Attach(game) : null;
            var s = game.State; s.Baler = true; s.Tool = tool; s.Carry = 3; s.Coins = 1e6;
            foreach (var (id, l) in new[] { ("whetstone", 12), ("stitching", 12), ("boots", 4), ("press", 8), ("truck", 8), ("sheepdog", 3), ("saddlebags", 5), ("baabot", 4), ("botblades", 3) }) s.Levels[id] = l;
            game.Player.Place(new Vector3(70f, 0f, 34f), 200f, -4f); world.Field.Follow(game.Player.Feet, immediate: true);
            while (first != null && !first.Done) yield return null; // loading
            for (int i = 0; i < 3; i++) yield return null;
            var handles = new List<ProfilerRecorderHandle>(); ProfilerRecorderHandle.GetAvailable(handles);
            var marks = new List<(string name, ProfilerRecorder r)>();
            foreach (var h in handles) { var d = ProfilerRecorderHandle.GetDescription(h); if (d.UnitType == ProfilerMarkerDataUnit.TimeNanoseconds) marks.Add((d.Name, ProfilerRecorder.StartNew(d.Category, d.Name, 1))); }
            var ms = new List<float>(); var slow = new List<string>(); int gc = System.GC.CollectionCount(0); float began = Time.realtimeSinceStartup, went = 0f; var last = game.Player.Feet;
            var pixel = screen ? new Texture2D(1, 1, TextureFormat.RGB24, false) : null;
            while (Time.realtimeSinceStartup - began < 60f)
            {
                float at = Time.realtimeSinceStartup - began;
                game.Input.Move = new Vector2(0f, 1f); if (game.Cutter.Carry > game.Cutter.CarryCap * 0.9f) game.Cutter.Carry = 0f;
                // Round and round on her left shoulder, down to its edge: every side comes into view, the camp's too.
                var to = new Vector3(66f + 14f * Mathf.Cos(at * 0.4f), 0f, 33f + 16f * Mathf.Sin(at * 0.4f)) - game.Player.Feet; to.y = 0f;
                game.Input.Look = new Vector2(Mathf.Clamp(Vector3.SignedAngle(game.Player.transform.forward, to, Vector3.up) * 0.06f, -1f, 1f), 0f);
                yield return null;
                float took = Time.unscaledDeltaTime * 1000f; ms.Add(took); went += (game.Player.Feet - last).magnitude; last = game.Player.Feet;
                int gcs = System.GC.CollectionCount(0);
                var made = marks.Where(m => m.r.Valid && m.r.LastValue > 0 && (m.name.Contains("CreateGpuProgram") || m.name.Contains("CreateGPUProgram") || m.name.Contains("CompileVariant") || m.name.Contains("PipelineState"))).Select(m => $"{m.name} {m.r.LastValue / 1e6:F1}").ToList();
                if (made.Count > 0) Debug.Log($"[first] {at:F2} s, {took:F0} ms, tool {s.Tool}, shorn {s.Shorn:F0}: {string.Join(" | ", made)}");
                if (took > 50f)
                {
                    var top = marks.Where(m => m.r.Valid && m.r.LastValue > 4_000_000).OrderByDescending(m => m.r.LastValue).Take(26).Select(m => $"{m.name} {m.r.LastValue / 1e6:F0}");
                    var line = $"{at:F2} s: {took:F0} ms{(gcs != gc ? ", garbage collected" : "")}, at {game.Player.Feet:F0}: {string.Join(" | ", top)}";
                    slow.Add(line); Debug.Log("[hitch] " + line);
                }
                gc = gcs;
                if (screen) { var was = RenderTexture.active; RenderTexture.active = rt; pixel.ReadPixels(new Rect(0, 0, 1, 1), 0, 0); RenderTexture.active = was; }
            }
            ms.Sort();
            Debug.Log($"[hitch] {ms.Count} frames, {went:F0} m, half under {ms[ms.Count / 2]:F1} ms, 99 of 100 under {ms[ms.Count * 99 / 100]:F1}, worst {ms[ms.Count - 1]:F0}; {slow.Count} over 50; shorn {s.Shorn:F0}, carry {game.Cutter.Carry:F0}/{game.Cutter.CarryCap:F0}");
            foreach (var m in marks) m.r.Dispose();
            world.Camera.targetTexture = null; if (rt != null) { rt.Release(); Object.Destroy(rt); Object.Destroy(pixel); }
            Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject); yield return null; File.Delete(path);
            Quality.Apply(Quality.Current);
            Assert.Greater(went, 60f, "it went somewhere"); Assert.IsEmpty(slow, string.Join("\n", slow));
        }
    }
}

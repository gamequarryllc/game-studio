using System.Collections;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>Where the short hair of the hoof turns into wool: with all its wool, half shorn, shorn to the stubble and finished, from close by and from afar. Pictures go to $SHOTS_DIR.</summary>
    public class HoofHairProbe
    {
        const int W = 1560, H = 720;

        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator TheHairTurnsIntoWool()
        {
            var dir = System.Environment.GetEnvironmentVariable("SHOTS_DIR");
            if (string.IsNullOrEmpty(dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            LogAssert.ignoreFailingMessages = true; Time.captureDeltaTime = 1f / 30f;
            var world = WorldBuilder.Build(); var cam = world.Camera; var rt = new RenderTexture(W, H, 24) { antiAliasing = 4 };
            var start = WorldBuilder.StartFeet + Vector3.up * 1.65f;
            var views = new[]
            {
                ("a-start", start, start + Quaternion.Euler(-WorldBuilder.StartPitch, WorldBuilder.StartYaw, 0f) * Vector3.forward * 10f),
                ("b-side", new Vector3(114.0f, 1.65f, 51.0f), new Vector3(111.2f, 1.9f, 46.0f)),
                ("c-close", new Vector3(112.6f, 1.65f, 49.2f), new Vector3(111.0f, 1.9f, 46.4f)),
                ("d-front", new Vector3(119.5f, 3.6f, 48.5f), new Vector3(110.8f, 3.2f, 45.0f)),
                ("e-far-side", new Vector3(113.5f, 1.65f, 39.5f), new Vector3(111.2f, 1.9f, 44.0f)),
                ("f-10m", new Vector3(118.0f, 1.65f, 54.5f), new Vector3(110.5f, 2.2f, 45.0f)),
                ("g-20m", new Vector3(122.0f, 1.65f, 62.0f), new Vector3(110.0f, 2.2f, 45.0f)),
                ("h-40m", new Vector3(131.0f, 4f, 79.0f), new Vector3(108.0f, 2.2f, 45.0f)),
            };
            var all = new List<int>(); var half = new List<int>();
            for (int k = 0; k < BodyParts.Cells; k++)
            {
                var p = Mid(k); if (p.x < 100f || p.y < 30f) continue;
                bool wool = false; for (int c = 0; c < 9; c++) wool |= SheepShape.OriginalWool(p.x + (c % 3 - 1) * 0.24f, p.y + (c / 3 - 1) * 0.24f) > 0f;
                if (!wool) continue;
                all.Add(k); if (p.x > 106f && p.y > 45f) half.Add(k);
            }
            foreach (var state in new[] { "1-woolly", "2-half", "3-stubble", "4-bare" })
            {
                if (state != "1-woolly") { var cells = state == "2-half" ? half : all; world.Field.Clear(cells, 0, cells.Count, k => SheepShape.OriginalWool(Mid(k).x, Mid(k).y) * 0.25f, null, toSkin: state == "4-bare"); }
                foreach (var (name, eye, at) in views)
                {
                    cam.transform.position = eye; cam.transform.LookAt(at); cam.targetTexture = rt;
                    world.Field.Follow(eye, immediate: true); world.View.Focus(eye);
                    for (int i = 0; i < 4; i++) yield return null;
                    cam.transform.position = eye; cam.transform.LookAt(at); cam.Render();
                    RenderTexture.active = rt; var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, W, H), 0, 0); tex.Apply(); RenderTexture.active = null;
                    File.WriteAllBytes(Path.Combine(dir, $"{state}-{name}.jpg"), tex.EncodeToJPG(92)); Object.Destroy(tex);
                }
            }
            cam.targetTexture = null; Object.Destroy(world.gameObject); Time.captureDeltaTime = 0f;
        }

        static Vector2 Mid(int k) => new Vector2(WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell, WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell);
    }
}

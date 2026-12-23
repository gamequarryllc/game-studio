using System.Collections;
using System.IO;
using NUnit.Framework;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;
using UnityEngine.UI;

namespace ShearSize.Tests
{
    /// <summary>
    /// The first seconds of a fresh save, standing still: the gloved hand holds the nail scissors
    /// inside the picture, and the bar names the part of the sheep at the player's feet.
    /// With SHOT_DIR set (and a graphics device) it saves what the player sees.
    /// </summary>
    public class FreshStartProbe
    {
        WorldBuilder world;
        Game game;
        string path;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            Time.captureDeltaTime = 1f / 30f;
            LogAssert.ignoreFailingMessages = true;
            path = Path.Combine(Application.temporaryCachePath, "helpers-probe-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".save");
            File.Delete(path);
            world = WorldBuilder.Build();
            game = Game.Start(world);
            Haptics.Enabled = false;
            game.Input.Scripted = true;
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator End()
        {
            Time.captureDeltaTime = 0f; Time.timeScale = 1f;
            Object.Destroy(game.Hud.gameObject);
            Object.Destroy(game.gameObject);
            Object.Destroy(world.gameObject);
            File.Delete(path);
            yield return null;
        }

        /// <summary>The name over the shorn bar: the label beside the small "Whole" line.</summary>
        Text PartLabel()
        {
            foreach (var t in game.Hud.GetComponentsInChildren<Text>(true))
                if (t.name == "Whole") return t.transform.parent.Find("Label").GetComponent<Text>();
            Assert.Fail("no shorn bar"); return null;
        }

        IEnumerator Picture(string name)
        {
            var dir = System.Environment.GetEnvironmentVariable("SHOT_DIR");
            if (string.IsNullOrEmpty(dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) yield break;
            var cam = world.Camera;
            var rt = new RenderTexture(2556, 1179, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
            var canvas = game.Hud.GetComponent<Canvas>();
            cam.targetTexture = rt;
            canvas.renderMode = RenderMode.ScreenSpaceCamera; canvas.worldCamera = cam; canvas.planeDistance = cam.nearClipPlane * 1.02f;
            yield return null; yield return null;
            Canvas.ForceUpdateCanvases();
            cam.Render();
            RenderTexture.active = rt;
            var tex = new Texture2D(rt.width, rt.height, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            RenderTexture.active = null;
            File.WriteAllBytes(Path.Combine(dir, name + ".jpg"), tex.EncodeToJPG(90));
            cam.targetTexture = null; canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            Object.Destroy(tex); rt.Release(); Object.Destroy(rt);
            yield return null;
        }

        /// <summary>Part of the picture, 0 to 1 each way, that a renderer's corners reach.</summary>
        Rect OnScreen(Renderer r)
        {
            float x0 = 9f, x1 = -9f, y0 = 9f, y1 = -9f;
            var b = r.bounds;
            for (int i = 0; i < 8; i++)
            {
                var p = world.Camera.WorldToViewportPoint(b.center + Vector3.Scale(b.extents, new Vector3((i & 1) * 2 - 1, (i & 2) - 1, (i & 4) / 2 - 1)));
                x0 = Mathf.Min(x0, p.x); x1 = Mathf.Max(x1, p.x); y0 = Mathf.Min(y0, p.y); y1 = Mathf.Max(y1, p.y);
            }
            return Rect.MinMaxRect(x0, y0, x1, y1);
        }

        [UnityTest, Timeout(120000)]
        public IEnumerator TheHandAndThePartNameAreThereFromTheStart()
        {
            Assert.AreEqual(0, game.Cutter.ToolIndex, "nail scissors");
            var name = PartLabel();
            float named = -1f;
            string first = name.text;
            for (float t = 0f; t < 4f; t += Time.deltaTime)
            {
                if (named < 0f && name.text == "LEFT HOOF") named = t;
                yield return null;
            }
            Debug.Log($"[probe] label starts as '{first}', LEFT HOOF after {named:F2} s, now '{name.text}', target {game.Cutter.HasTarget}");
            yield return Picture("live-fresh-rest");

            int seen = 0;
            foreach (var r in game.Tool.GetComponentsInChildren<Renderer>())
            {
                if (!r.enabled || !r.gameObject.activeInHierarchy) continue;
                var at = OnScreen(r);
                Debug.Log($"[probe] {r.name} ({r.GetType().Name}) in view x {at.xMin:F2}..{at.xMax:F2}, y {at.yMin:F2}..{at.yMax:F2}");
                if (at.Overlaps(new Rect(0.05f, 0.05f, 0.9f, 0.9f))) seen++;
            }
            foreach (var icon in game.Hud.GetComponentsInChildren<RawImage>())
                if (icon.enabled) Debug.Log($"[probe] icon {icon.transform.parent.name}/{icon.name} {(icon.texture == null ? "MISSING" : icon.texture.name + " " + icon.texture.width)}");
            foreach (var id in new[] { "tool0", "tool1", "bag", "carry0" }) Assert.IsNotNull(ShearSize.UI.Style.Icon(id), id + " icon");
            // Whole blades, above the bag bar's top edge (12% of the height) at the screws.
            foreach (var r in game.Tool.GetComponentsInChildren<MeshRenderer>())
                Assert.Greater(OnScreen(r).center.y, 0.12f, r.name + " is held up clear of the bag bar");
            Assert.GreaterOrEqual(seen, 3, "two blades and the glove are in the picture at rest");
            Assert.IsTrue(named >= 0f && named <= 2f, "the bar names the left hoof within two seconds");
            Assert.AreEqual("LEFT HOOF", name.text, "and still does");
        }
    }
}

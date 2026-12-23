using System.Collections;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using ShearSize.Play;
using ShearSize.UI;
using ShearSize.World;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.TestTools;
using UnityEngine.UI;

namespace ShearSize.Tests
{
    /// <summary>
    /// The frame-rate readout, tapped like a finger would: pause, switch FRAME RATE on, resume, and it shows
    /// and keeps updating; the same again takes it away. Taps go through the event system, so
    /// anything lying over a button would catch them.
    /// </summary>
    public class FpsReadoutProbe
    {
        WorldBuilder world;
        Game game;
        string path;
        int fpsWas; Quality.Level drawnWith; bool drawnSet;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            LogAssert.ignoreFailingMessages = true;
            fpsWas = PlayerPrefs.GetInt("set.fps", 0);
            FpsMeter.On = false; drawnSet = PlayerPrefs.HasKey("set.graphics"); drawnWith = Quality.Current;
            path = Path.Combine(Application.temporaryCachePath, "helpers-probe-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".save");
            File.Delete(path);
            world = WorldBuilder.Build();
            game = Game.Start(world);
            Haptics.Enabled = false;
            game.Input.Scripted = true;
            yield return null; yield return null;
        }

        [UnityTearDown]
        public IEnumerator End()
        {
            PlayerPrefs.SetInt("set.fps", fpsWas); Quality.Current = drawnWith; if (!drawnSet) PlayerPrefs.DeleteKey("set.graphics");
            Time.timeScale = 1f;
            Object.Destroy(game.Hud.gameObject);
            Object.Destroy(game.gameObject);
            Object.Destroy(world.gameObject);
            File.Delete(path);
            yield return null;
        }

        Transform Find(string name, Transform under = null)
        {
            foreach (var t in (under != null ? under : game.Hud.transform).GetComponentsInChildren<Transform>(true)) if (t.name == name) return t;
            Assert.Fail("no " + name); return null;
        }

        IEnumerator Tap(string name)
        {
            var menu = Find("Settings");
            var target = (RectTransform)Find(name, menu.gameObject.activeSelf ? menu : null);
            Assert.IsTrue(target.gameObject.activeInHierarchy, name + " is on screen");
            Canvas.ForceUpdateCanvases();
            var canvas = game.Hud.GetComponentInParent<Canvas>().rootCanvas;
            var at = RectTransformUtility.WorldToScreenPoint(canvas.renderMode == RenderMode.ScreenSpaceOverlay ? null : canvas.worldCamera, target.TransformPoint(target.rect.center));
            var e = new PointerEventData(EventSystem.current) { position = at };
            var hits = new List<RaycastResult>();
            EventSystem.current.RaycastAll(e, hits);
            Assert.IsNotEmpty(hits, "nothing under the finger at " + name);
            var button = hits[0].gameObject.GetComponentInParent<Button>();
            Assert.IsTrue(button != null && button.transform == target, $"a tap on {name} lands on {hits[0].gameObject.name}");
            ExecuteEvents.Execute(button.gameObject, e, ExecuteEvents.pointerClickHandler);
            yield return null; yield return null;
        }

        /// <summary>What the player sees with it on, to $SHOTS_DIR when there is one.</summary>
        IEnumerator Picture(string name)
        {
            var dir = System.Environment.GetEnvironmentVariable("SHOTS_DIR");
            if (string.IsNullOrEmpty(dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) yield break;
            var canvas = game.Hud.GetComponentInParent<Canvas>().rootCanvas; var cam = world.Camera; var mode = canvas.renderMode; var eye = canvas.worldCamera; float away = canvas.planeDistance;
            var rt = new RenderTexture(2556, 1179, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 }; cam.targetTexture = rt;
            canvas.renderMode = RenderMode.ScreenSpaceCamera; canvas.worldCamera = cam; canvas.planeDistance = cam.nearClipPlane * 1.02f;
            // Off screen nothing holds the frames back and they pile up on the graphics chip, seconds of them: each is waited for, as a screen would.
            var dot = new Texture2D(1, 1, TextureFormat.RGB24, false);
            for (int i = 0; i < 150; i++) { yield return null; var on = RenderTexture.active; RenderTexture.active = rt; dot.ReadPixels(new Rect(0, 0, 1, 1), 0, 0); RenderTexture.active = on; }
            Object.Destroy(dot);
            cam.Render();
            var was = RenderTexture.active; RenderTexture.active = rt; var tex = new Texture2D(rt.width, rt.height, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0); RenderTexture.active = was;
            File.WriteAllBytes(Path.Combine(dir, name + ".jpg"), tex.EncodeToJPG(90)); Object.Destroy(tex);
            cam.targetTexture = null; cam.ResetAspect(); canvas.renderMode = mode; canvas.worldCamera = eye; canvas.planeDistance = away; rt.Release(); Object.Destroy(rt);
            yield return null; Canvas.ForceUpdateCanvases(); yield return null;
        }

        [UnityTest, Timeout(60000)]
        public IEnumerator TheSwitchInThePauseMenuShowsALiveFrameRate()
        {
            var fps = Find("Fps").GetComponent<Text>();
            Assert.IsFalse(fps.gameObject.activeInHierarchy, "off to begin with");

            yield return Tap("SettingsButton");
            Assert.AreEqual(0f, Time.timeScale, "paused");
            yield return Tap("FRAME RATEToggle");
            yield return Tap("Resume");
            Assert.AreEqual(1f, Time.timeScale, "running again");
            Assert.IsTrue(fps.gameObject.activeInHierarchy, "the readout shows");

            var seen = new HashSet<string>();
            for (float t = 0f; t < 4f; t += Time.unscaledDeltaTime) { if (fps.text != "") seen.Add(fps.text); yield return null; }
            var slow = new List<string>(); void Heard(string line, string _, LogType __) { if (line.StartsWith("[slow]")) slow.Add(line); }
            Application.logMessageReceived += Heard;
            try { for (int i = 0; i < 6; i++) { System.Threading.Thread.Sleep(120); yield return null; } for (float t = 0f; t < 1.2f; t += Time.unscaledDeltaTime) yield return null; }
            finally { Application.logMessageReceived -= Heard; }
            Assert.IsNotEmpty(slow, "slow frames are in the log"); Assert.LessOrEqual(slow.Count, 4, "a line a second at most: " + string.Join(" | ", slow));
            StringAssert.IsMatch(@"^\[slow\] \d+\.\d\d s: (a frame|\d+ frames, the longest) of \d+ ms", slow[0]);
            Debug.Log("[probe] readout: " + string.Join(" | ", seen));
            Assert.Greater(seen.Count, 2, "it updates");
            foreach (var s in seen) StringAssert.IsMatch(@"^\d+ FPS  \d+\.\d MS  WORST \d+ MS  CAP (OFF|[1-9]\d*)\n(HIGH|MEDIUM)( -\d)?  SCALE \d\.\d\d  WOOL \d+(  GPU \d+\.\d MS)?$", s);

            var box = (RectTransform)Find("FpsPill"); var frame = (RectTransform)Find("Safe"); var held = frame.rect;
            foreach (var corner in new[] { box.rect.min, box.rect.max }) { var p = (Vector2)frame.InverseTransformPoint(box.TransformPoint(corner)); Assert.IsTrue(p.y <= held.yMax && p.y >= held.yMin && p.x <= held.xMax && p.x >= held.xMin, $"all of the readout is on the screen: {p} in {held}"); }
            Assert.LessOrEqual(fps.preferredHeight, fps.rectTransform.rect.height + 1f, "both lines fit");
            yield return Picture("35-frame-rate-on");

            // Up against her flank, wool from edge to edge: where the readout was hardest to read, and the picture dearest to draw.
            float z = 100f; while (z > 0f && SheepShape.Skin(-10f, z) < 0.3f) z -= 0.25f;
            foreach (var level in new[] { Quality.Level.Medium, Quality.Level.High })
            {
                Quality.Current = level; game.Player.Place(new Vector3(-10f, 0f, z + 2.5f), 180f, 0f); world.Field.Follow(game.Player.Feet, immediate: true);
                yield return Picture("35-frame-rate-wool-" + level.ToString().ToLowerInvariant());
            }

            yield return Tap("SettingsButton");
            yield return Tap("FRAME RATEToggle");
            yield return Tap("Resume");
            Assert.IsFalse(fps.gameObject.activeInHierarchy, "and goes away again");
        }
    }
}

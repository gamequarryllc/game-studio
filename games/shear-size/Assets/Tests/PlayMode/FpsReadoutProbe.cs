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
        int fpsWas;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            LogAssert.ignoreFailingMessages = true;
            fpsWas = PlayerPrefs.GetInt("set.fps", 0);
            FpsMeter.On = false;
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
            PlayerPrefs.SetInt("set.fps", fpsWas);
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
            Debug.Log("[probe] readout: " + string.Join(" | ", seen));
            Assert.Greater(seen.Count, 2, "it updates");
            foreach (var s in seen) StringAssert.IsMatch(@"^\d+ FPS  \d+\.\d MS  WORST \d+ MS  CAP -?\d+\n(HIGH|MEDIUM)( -\d)?  SCALE \d\.\d\d  WOOL LAYERS \d+(  GPU \d+\.\d MS)?$", s);

            yield return Tap("SettingsButton");
            yield return Tap("FRAME RATEToggle");
            yield return Tap("Resume");
            Assert.IsFalse(fps.gameObject.activeInHierarchy, "and goes away again");
        }
    }
}

using System;
using System.Reflection;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.UI;
using UnityEngine;
using UnityEngine.TestTools.Constraints;
using UnityEngine.UI;
using Is = UnityEngine.TestTools.Constraints.Is;

namespace ShearSize.Tests
{
    /// <summary>The basket marker, the coin counter, and menus that fit every iPhone.</summary>
    public class HudTests
    {
        static readonly Vector2 Screen = new Vector2(2556f, 1179f);
        const float Margin = 190f;

        /// <summary>Marker for a basket 20 m away at a bearing, seen by a camera at some yaw and pitch (up is positive).</summary>
        static bool Marker(float bearing, float pitch, out Vector2 at, out Vector2 way, float yaw = 70f)
        {
            var cam = Quaternion.Euler(-pitch, yaw, 0f);
            var to = Quaternion.Euler(0f, yaw + bearing, 0f) * Vector3.forward * 20f + Vector3.up * 0.55f; // the marker's 2.2 m from eye height
            return Hud.PlaceMarker(Quaternion.Inverse(cam) * to, bearing, Mathf.Tan(30f * Mathf.Deg2Rad), Screen, Margin, out at, out way);
        }

        [Test]
        public void TheBasketMarkerPointsTheShorterWayToTurn(
            [Values(-150f, -100f, -60f, 60f, 100f, 150f, 179f, -179f)] float bearing, [Values(0f, -20f, 10f)] float pitch)
        {
            Assert.IsTrue(Marker(bearing, pitch, out var at, out var way), "off screen");
            float side = Mathf.Sign(bearing);
            Assert.AreEqual(Screen.x * 0.5f + side * (Screen.x * 0.5f - Margin), at.x, 0.5f, "on that side's edge");
            Assert.That(at.y, Is.InRange(Margin - 0.5f, Screen.y - Margin + 0.5f));
            Assert.Greater(way.x * side, 0.5f, "the arrow points that way");
        }

        [Test]
        public void StraightBehindTheMarkerIsStillOnASide([Values(180f, -180f)] float bearing, [Values(0f, -60f)] float pitch)
        {
            Assert.IsTrue(Marker(bearing, pitch, out var at, out _));
            Assert.AreEqual(Screen.x * 0.5f - Margin, Mathf.Abs(at.x - Screen.x * 0.5f), 0.5f);
        }

        [Test]
        public void TheBasketMarkerKeepsOffTheButtons()
        {
            var screen = new Vector2(844f, 390f);
            var rects = new[] { new Rect(740f, 12f, 88f, 72f), new Rect(302f, 12f, 240f, 34f), new Rect(764f, 312f, 64f, 64f), new Rect(618f, 242f, 210f, 60f), new Rect(94f, 54f, 112f, 112f), new Rect(16f, 336f, 160f, 40f) };
            for (float x = 40f; x <= 804f; x += 12f) for (float y = 40f; y <= 350f; y += 10f)
            {
                var at = ShearSize.UI.Hud.ClearOf(new Vector2(x, y), 38f, rects, screen);
                foreach (var r in rects) Assert.IsFalse(new Rect(at.x - 37f, at.y - 37f, 74f, 74f).Overlaps(r), $"({x}, {y}) went to {at}, on {r}");
                Assert.That(at.x, Is.InRange(37.8f, 806.2f)); Assert.That(at.y, Is.InRange(37.8f, 352.2f));
            }
            Assert.AreEqual(new Vector2(420f, 200f), ShearSize.UI.Hud.ClearOf(new Vector2(420f, 200f), 38f, rects, screen), "left alone where it is clear");
        }

        [Test]
        public void InViewTheMarkerSitsOnTheBasket()
        {
            Assert.IsFalse(Marker(0f, 0f, out var at, out _));
            Assert.AreEqual(Screen.x * 0.5f, at.x, 0.5f);
            Assert.IsFalse(Marker(20f, 0f, out at, out _));
            // 20 degrees at a 60 degree vertical field of view.
            Assert.AreEqual(Screen.x * 0.5f + Mathf.Tan(20f * Mathf.Deg2Rad) / Mathf.Tan(30f * Mathf.Deg2Rad) * Screen.y * 0.5f, at.x, 1f);
            Assert.IsTrue(Marker(0f, -70f, out at, out var way), "looking at your feet");
            Assert.Greater(way.y, 0.9f, "it is ahead: look up");
        }

        [Test]
        public void TheCoinCounterReachesLargeSums([Values(100.0, 16_777_217.0, 123_456_789.0, 5_000_000_123.0)] double target)
        {
            double shown = 0;
            int frames = 0;
            while (shown != target && frames++ < 600)
            {
                double next = Hud.StepCoins(shown, target, 1f / 60f);
                Assert.Greater(next, shown, "it never stalls");
                shown = next;
            }
            Assert.AreEqual(target, shown);
            Assert.Less(frames, 360, "within 6 seconds");
            Assert.AreEqual(target, Hud.StepCoins(shown, target, 1f / 60f));
            Assert.AreEqual(50.0, Hud.StepCoins(target, 50.0, 1f / 60f), "spending shows at once");
        }

        [Test]
        public void MilestonesComeEarlyAndThenEveryFivePercent()
        {
            var seen = new System.Collections.Generic.List<int>();
            for (double p = 0; p < 100; p += 0.1) { int m = Hud.Milestone(p); if (seen.Count == 0 || seen[seen.Count - 1] != m) seen.Add(m); }
            CollectionAssert.AreEqual(new[] { 0, 1, 2, 3, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95 }, seen);
        }

        [Test]
        public void TheBagsCountStaysShort()
        {
            Assert.AreEqual("1477/2040", Hud.BagCount(1477, 2040)); // on the owner's phone the last 0 fell off onto a second line
            Assert.AreEqual("950/20.4K", Hud.BagCount(950, 20400));
            Assert.AreEqual("14.7K/20.4K", Hud.BagCount(14799, 20400), "never says more than there is");
            Assert.AreEqual("168K/168K", Hud.BagCount(168000, 168000));
        }

        [Test]
        public void TextKeysChangeWheneverTheTextDoes()
        {
            var rng = new System.Random(3);
            for (int i = 0; i < 20000; i++)
            {
                double a = Math.Pow(10, rng.NextDouble() * 15), b = a * (1 + (rng.NextDouble() - 0.5) * 0.02);
                if (Hud.Format(a) != Hud.Format(b)) Assert.AreNotEqual(Hud.FormatKey(a), Hud.FormatKey(b), $"{a:R} {b:R}");
                double p = rng.NextDouble() * (i % 2 == 0 ? 12 : 100), q = p + (rng.NextDouble() - 0.5) * 0.1;
                if (q >= 0 && Hud.ShornLabel(p) != Hud.ShornLabel(q)) Assert.AreNotEqual(Hud.ShornKey(p), Hud.ShornKey(q), $"{p:R} {q:R}");
            }
        }

        // --- on the phones' own screens ---------------------------------------------------------

        sealed class Phone : IDisposable
        {
            public readonly Hud Hud; public readonly Monetization Money; public readonly Rect Safe; public readonly float Pt;
            public readonly GameState State = new GameState { Coins = 987_654, Shorn = 2_700_000, Carry = 1, Baler = true };
            readonly GameObject cam = new GameObject("PhoneCamera"), cut = new GameObject("PhoneCutter");
            readonly RenderTexture screen;

            public Phone(int w, int h, float pt, float side, float home)
            {
                float wide = pt * w / h;
                Hud.SafeOverride = new Rect(side / wide, home / pt, 1f - 2f * side / wide, 1f - home / pt);
                screen = new RenderTexture(w, h, 0);
                var c = cam.AddComponent<Camera>(); c.targetTexture = screen; c.enabled = false;
                var cutter = cut.AddComponent<Cutter>(); cutter.CarryCap = 25;
                Hud = Hud.Create(State, cutter, c);
                Money = Monetization.Create(Hud, State, new Offers { Played = 1000 });
                Settle();
                var all = ((RectTransform)Hud.transform).rect;
                Assert.AreEqual(390f * w / h, all.width, 1f, "canvas width");
                var s = Hud.SafeOverride.Value;
                Safe = new Rect(all.x + s.x * all.width, all.y + s.y * all.height, s.width * all.width, s.height * all.height);
                Pt = pt / 390f;
            }

            /// <summary>Runs one of the offer screen's own methods (nothing updates by itself outside play mode).</summary>
            public void Call(string method) => typeof(Monetization).GetMethod(method, BindingFlags.NonPublic | BindingFlags.Instance).Invoke(Money, null);

            public Action ShopRefresh => (Action)Delegate.CreateDelegate(typeof(Action), Hud.Shop, typeof(ShopScreen).GetMethod("Refresh", BindingFlags.NonPublic | BindingFlags.Instance));

            public void Settle()
            {
                Call("Update");
                for (int k = 0; k < 2; k++) { Canvas.ForceUpdateCanvases(); Hud.Refresh(); if (Hud.Shop.IsOpen) ShopRefresh(); }
                Canvas.ForceUpdateCanvases();
            }

            public Rect On(RectTransform r)
            {
                var c = new Vector3[4]; r.GetWorldCorners(c);
                Vector2 a = Hud.transform.InverseTransformPoint(c[0]), b = Hud.transform.InverseTransformPoint(c[2]);
                return Rect.MinMaxRect(a.x, a.y, b.x, b.y);
            }

            /// <summary>Everything drawn in a panel is inside the safe area, and every button is at least 44 pt.</summary>
            public void Check(Transform panel, string what)
            {
                Settle();
                foreach (var g in panel.GetComponentsInChildren<Graphic>())
                {
                    var scroll = g.GetComponentInParent<ScrollRect>();
                    if (scroll != null && g.gameObject != scroll.gameObject) continue; // clipped to the list
                    if (g.name == "Hit") continue;
                    var r = On(g.rectTransform);
                    Assert.IsTrue(r.xMin >= Safe.xMin - 0.5f && r.xMax <= Safe.xMax + 0.5f && r.yMin >= Safe.yMin - 0.5f && r.yMax <= Safe.yMax + 0.5f, $"{what}: {g.name} at {r} leaves {Safe}");
                }
                foreach (var b in panel.GetComponentsInChildren<Button>()) CheckTap(b.transform, what);
            }

            public void CheckTap(Transform b, string what)
            {
                var hit = b.Find("Hit");
                var r = On((RectTransform)(hit != null ? hit : b));
                Assert.GreaterOrEqual(Mathf.Min(r.width, r.height) * Pt, 43.9f, $"{what}: {b.name} is {r.width * Pt:F0} x {r.height * Pt:F0} pt");
            }

            public void Dispose()
            {
                Hud.SafeOverride = null; Time.timeScale = 1f;
                foreach (var o in new UnityEngine.Object[] { Hud.gameObject, cam, cut, screen }) UnityEngine.Object.DestroyImmediate(o);
                var es = UnityEngine.Object.FindAnyObjectByType<UnityEngine.EventSystems.EventSystem>();
                if (es != null) UnityEngine.Object.DestroyImmediate(es.gameObject);
            }
        }

        [TestCase(1334, 750, 375f, 0f, 0f)]     // iPhone SE 2 and 3
        [TestCase(2556, 1179, 393f, 59f, 21f)]  // 15 Pro
        [TestCase(2532, 1170, 390f, 47f, 21f)]  // 14
        public void MenusFitTheSafeAreaWithTapsOf44Points(int w, int h, float pt, float side, float home)
        {
            using var p = new Phone(w, h, pt, side, home);
            Transform Find(string name) { foreach (var t in p.Hud.GetComponentsInChildren<Transform>(true)) if (t.name == name) return t; return null; }
            p.CheckTap(Find("OfferTag"), "HUD"); p.CheckTap(Find("ShopButton"), "HUD"); p.CheckTap(Find("SettingsButton"), "HUD"); p.CheckTap(Find("GoalCard"), "HUD");
            foreach (ShopScreen.Tab tab in Enum.GetValues(typeof(ShopScreen.Tab)))
            {
                p.Hud.Shop.Open(tab);
                p.Check(Find("Shop").Find("SafeFrame/Panel"), "shop " + tab);
            }
            p.Hud.Shop.Close();
            p.Hud.Settings.Open(); p.Check(Find("Settings").Find("SafeFrame/Panel"), "settings"); p.Hud.Settings.Close();
            p.Call("OpenCard"); Assert.IsTrue(Find("OfferCard").gameObject.activeInHierarchy); p.Check(Find("OfferCard"), "offer card");
            p.Money.OpenCatalogue(); p.Check(Find("Catalogue"), "store sheet");
            p.Money.WelcomeBack(123_456, 30f, 10, true, null); p.Check(Find("MockSheet"), "welcome back");
        }

        [Test]
        public void MusicHasItsOwnSwitchUnderSoundAndItIsRemembered()
        {
            var keys = new[] { "set.sound", "set.music" };
            var before = Array.ConvertAll(keys, k => PlayerPrefs.GetInt(k, 1));
            var hadMusic = Music.On; float volume = AudioListener.volume;
            foreach (var k in keys) PlayerPrefs.DeleteKey(k);
            try
            {
                using var p = new Phone(2556, 1179, 393f, 59f, 21f);
                SettingsScreen.Apply(null);
                p.Hud.Settings.Open(); p.Settle();
                var panel = p.Hud.transform.Find("Settings/SafeFrame/Panel");
                Button sound = panel.Find("SOUNDToggle").GetComponent<Button>(), music = panel.Find("MUSICToggle").GetComponent<Button>();
                string Says(Button b) => b.transform.Find("Label").GetComponent<Text>().text;
                Rect a = p.On((RectTransform)sound.transform), m = p.On((RectTransform)music.transform);
                Assert.AreEqual(a.center.x, m.center.x, 0.5f); Assert.Less(m.yMax, a.yMin, "the row below");
                Assert.AreEqual("ON", Says(music), "on until switched off"); Assert.IsTrue(Music.On);

                music.onClick.Invoke();
                Assert.IsFalse(Music.On); Assert.AreEqual("OFF", Says(music));
                Assert.AreEqual(0, PlayerPrefs.GetInt("set.music", 1)); Assert.AreEqual(1f, AudioListener.volume, "the snips still sound");
                Music.On = true; SettingsScreen.Apply(null);
                Assert.IsFalse(Music.On, "still off at the next start");

                music.onClick.Invoke(); sound.onClick.Invoke();
                Assert.IsTrue(Music.On); Assert.AreEqual(0f, AudioListener.volume, "SOUND off silences everything");
            }
            finally
            {
                for (int i = 0; i < keys.Length; i++) PlayerPrefs.SetInt(keys[i], before[i]);
                Music.On = hadMusic; AudioListener.volume = volume;
            }
        }

        [Test]
        public void TheFieldOfViewIsChosenAppliedAndRememberedAndTheSprintAddsToIt()
        {
            bool had = PlayerPrefs.HasKey("set.fov"); float before = PlayerPrefs.GetFloat("set.fov", 55f), based = PlayerController.BaseFov;
            PlayerPrefs.DeleteKey("set.fov");
            var go = new GameObject("FovTest");
            try
            {
                var player = go.AddComponent<PlayerController>(); player.Camera = go.AddComponent<Camera>();
                float Seen() { player.Place(Vector3.zero, 0f, 0f); return player.Camera.fieldOfView; }
                using var p = new Phone(2556, 1179, 393f, 59f, 21f);
                SettingsScreen.Apply(null);
                Assert.AreEqual(55f, Seen(), 1e-3f, "as it always was, until changed");
                p.Hud.Settings.Open(); p.Settle();
                var panel = p.Hud.transform.Find("Settings/SafeFrame/Panel");
                Button wider = panel.Find("Wider").GetComponent<Button>(), narrower = panel.Find("Narrower").GetComponent<Button>();
                wider.onClick.Invoke();
                Assert.AreEqual(60f, Seen(), 1e-3f, "at once, with the settings still open");
                Assert.AreEqual("60\u00B0", panel.Find("NarrowerValue").GetComponent<Text>().text);
                for (int i = 0; i < 9; i++) wider.onClick.Invoke();
                Assert.AreEqual(70f, Seen(), 1e-3f); Assert.AreEqual(70f, PlayerPrefs.GetFloat("set.fov"), 1e-3f);

                PlayerController.BaseFov = 55f; SettingsScreen.Apply(null);
                Assert.AreEqual(70f, Seen(), 1e-3f, "remembered at the next start");
                typeof(PlayerController).GetField("sprint", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(player, 1f);
                Assert.AreEqual(74f, Seen(), 1e-3f, "sprinting widens whatever was chosen");

                for (int i = 0; i < 9; i++) narrower.onClick.Invoke();
                Assert.AreEqual(50f, SettingsScreen.FieldOfView, 1e-3f);
                PlayerPrefs.SetFloat("set.fov", 200f); SettingsScreen.Apply(null);
                Assert.AreEqual(70f, PlayerController.BaseFov, 1e-3f, "a spoiled setting stays in range");
            }
            finally
            {
                if (had) PlayerPrefs.SetFloat("set.fov", before); else PlayerPrefs.DeleteKey("set.fov");
                PlayerController.BaseFov = based; UnityEngine.Object.DestroyImmediate(go);
            }
        }

        [Test]
        public void WhatIsInTheHandsStaysAtTheSamePlaceOnScreenAtEveryFieldOfView([Values(50f, 60f, 70f)] float fov)
        {
            float based = PlayerController.BaseFov;
            var go = new GameObject("HandTest");
            try
            {
                var cam = go.AddComponent<Camera>(); cam.aspect = 2f;
                Vector3 At(float f) { PlayerController.BaseFov = cam.fieldOfView = f; return cam.WorldToViewportPoint(go.transform.TransformPoint(CarryView.InView)); }
                Vector3 usual = At(55f), now = At(fov);
                Assert.AreEqual(usual.x, now.x, 1e-3f); Assert.AreEqual(usual.y, now.y, 1e-3f); Assert.AreEqual(usual.z, now.z, 1e-3f);
            }
            finally { PlayerController.BaseFov = based; UnityEngine.Object.DestroyImmediate(go); }
        }

        [Test]
        public void TheBannerCoversNothing([Values(1334, 2556)] int w)
        {
            using var p = w == 1334 ? new Phone(1334, 750, 375f, 0f, 0f) : new Phone(2556, 1179, 393f, 59f, 21f);
            p.Hud.Banner("HER SWEATER IS READY. NOW SHEAR HER BARE!"); p.Settle();
            var safe = p.Hud.transform.Find("Safe"); var banner = p.On((RectTransform)safe.Find("Banner"));
            Assert.Greater(banner.width, 0f);
            foreach (var n in new[] { "CoinPill", "Shorn", "SettingsButton", "ShopButton", "GoalCard" })
                Assert.IsFalse(banner.Overlaps(p.On((RectTransform)safe.Find(n))), n);
        }

        [Test]
        public void NoTwoSwitchesInTheSettingsShareATap()
        {
            using var p = new Phone(1334, 750, 375f, 0f, 0f);
            p.Hud.Settings.Open(); p.Settle();
            var taps = p.Hud.transform.Find("Settings/SafeFrame/Panel").GetComponentsInChildren<Button>();
            Rect Tap(Button b) { var hit = b.transform.Find("Hit"); return p.On((RectTransform)(hit != null ? hit : b.transform)); }
            for (int i = 0; i < taps.Length; i++)
                for (int j = i + 1; j < taps.Length; j++)
                    Assert.IsFalse(Tap(taps[i]).Overlaps(Tap(taps[j])), $"{taps[i].name} and {taps[j].name}");
        }

        [Test]
        public void ATapBesideTheShopClosesIt()
        {
            using var p = new Phone(1334, 750, 375f, 0f, 0f);
            p.Hud.Shop.Open(ShopScreen.Tab.Tools);
            var dim = p.Hud.transform.Find("Shop/Dim");
            Assert.IsNull(dim.GetComponentInChildren<ScrollRect>(), "a tap on the panel must not reach the dim");
            dim.GetComponent<Button>().onClick.Invoke();
            Assert.IsFalse(p.Hud.Shop.IsOpen);
        }

        [Test]
        public void NothingIsRebuiltWhileNothingChanges()
        {
            using var p = new Phone(2556, 1179, 393f, 59f, 21f);
            Assert.That(() => p.Hud.Refresh(), Is.Not.AllocatingGCMemory());
            p.Hud.Shop.Open(ShopScreen.Tab.Factory); p.Settle();
            var refresh = p.ShopRefresh;
            refresh();
            Assert.That(() => refresh(), Is.Not.AllocatingGCMemory());
        }

        [Test]
        public void TheShopFollowsWhatYouBuy()
        {
            using var p = new Phone(2556, 1179, 393f, 59f, 21f);
            string Card(string id, string part)
            {
                foreach (var t in p.Hud.GetComponentsInChildren<Text>(true)) if (t.name == part && t.transform.parent.name == "Card " + id) return t.text;
                return null;
            }
            p.Hud.Shop.Open(ShopScreen.Tab.Tools); p.Settle();
            Assert.AreEqual("LOCKED", Card("hand_shears", "Level"));
            Assert.IsTrue(p.State.TryBuyNextTool()); p.Settle();
            Assert.AreEqual("IN HAND", Card("kitchen_scissors", "Level")); Assert.AreEqual("", Card("hand_shears", "Level"));
            Assert.IsTrue(p.State.TryBuyNextTool()); p.Settle();
            Assert.AreEqual("OWNED", Card("kitchen_scissors", "Level"));
            p.Hud.Shop.Open(ShopScreen.Tab.Upgrades); p.Settle();
            Assert.IsTrue(p.State.TryBuyUpgrade("whetstone")); p.Settle();
            Assert.AreEqual("LV 1 / 25", Card("whetstone", "Level"));
            p.Hud.Shop.Open(ShopScreen.Tab.Factory); p.Settle();
            Assert.AreEqual("Needs carding shed", Card("spinning", "Desc"));
            Assert.IsTrue(p.State.TryBuild("carding")); p.Settle();
            Assert.AreEqual("BUILT", Card("carding", "Level")); Assert.AreEqual("Wool sells for x3", Card("spinning", "Desc"));
        }
    }
}

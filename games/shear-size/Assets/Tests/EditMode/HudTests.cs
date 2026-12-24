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
        public void APointerSlidesAlongTheEdgeAndNeverInTowardTheMiddle()
        {
            var within = new Rect(47f, 21f, 750f, 369f); var body = new Rect(-46f, -43f, 92f, 73f);
            var ring = Rect.MinMaxRect(within.xMin - body.xMin, within.yMin - body.yMin, within.xMax - body.xMax, within.yMax - body.yMax);
            var rects = new[] { new Rect(693f, 33f, 88f, 72f), new Rect(302f, 33f, 240f, 34f), new Rect(717f, 312f, 64f, 64f), new Rect(571f, 242f, 210f, 60f), new Rect(111f, 65f, 112f, 112f), new Rect(63f, 290f, 200f, 86f) };
            for (float x = 0f; x <= 844f; x += 12f) for (float y = 0f; y <= 390f; y += 10f)
            {
                Assert.IsTrue(Hud.AlongRing(new Vector2(x, y), body, rects, within, ring, out var at));
                float edge = Mathf.Min(Mathf.Min(at.x - ring.xMin, ring.xMax - at.x), Mathf.Min(at.y - ring.yMin, ring.yMax - at.y));
                Assert.AreEqual(0f, edge, 0.1f, $"({x}, {y}) went to {at}, off the ring");
                var b = new Rect(at.x + body.x + 0.2f, at.y + body.y + 0.2f, body.width - 0.4f, body.height - 0.4f);
                foreach (var r in rects) Assert.IsFalse(b.Overlaps(r), $"({x}, {y}) went to {at}, on {r}");
            }
        }

        [Test]
        public void TheNearestClearSpotIsClearAndLeftAloneWhenItAlreadyIs()
        {
            var within = new Rect(47f, 21f, 750f, 369f); var body = new Rect(-38f, -47f, 76f, 85f);
            var rects = new[] { new Rect(693f, 33f, 88f, 72f), new Rect(302f, 33f, 240f, 34f), new Rect(717f, 312f, 64f, 64f), new Rect(571f, 242f, 210f, 60f), new Rect(111f, 65f, 112f, 112f), new Rect(63f, 336f, 160f, 40f) };
            for (float x = 0f; x <= 844f; x += 12f) for (float y = 0f; y <= 390f; y += 10f)
            {
                Assert.IsTrue(Hud.ClearOf(new Vector2(x, y), body, rects, within, out var at));
                var b = new Rect(at.x + body.x + 0.2f, at.y + body.y + 0.2f, body.width - 0.4f, body.height - 0.4f);
                foreach (var r in rects) Assert.IsFalse(b.Overlaps(r), $"({x}, {y}) went to {at}, on {r}");
                Assert.IsTrue(within.Contains(b.min) && within.Contains(b.max), $"({x}, {y}) went to {at}, off the safe area");
            }
            Assert.IsTrue(Hud.ClearOf(new Vector2(420f, 200f), body, rects, within, out var same)); Assert.AreEqual(new Vector2(420f, 200f), same);
            Assert.IsFalse(Hud.ClearOf(new Vector2(420f, 200f), new Rect(-400f, -20f, 800f, 40f), rects, within, out _), "wider than the screen");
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
            public readonly Hud Hud; public readonly Monetization Money; public readonly Offers Offers; public readonly Rect Safe; public readonly float Pt;
            public readonly Cutter Cutter; public Camera Cam => cam.GetComponent<Camera>();
            public readonly GameState State = new GameState { Coins = 987_654, Shorn = 2_700_000, Carry = 1, Baler = true };
            readonly GameObject cam = new GameObject("PhoneCamera"), cut = new GameObject("PhoneCutter");
            readonly RenderTexture screen;

            public Phone(int w, int h, float pt, float side, float home)
            {
                float wide = pt * w / h;
                Hud.SafeOverride = new Rect(side / wide, home / pt, 1f - 2f * side / wide, 1f - home / pt);
                screen = new RenderTexture(w, h, 0);
                var c = cam.AddComponent<Camera>(); c.targetTexture = screen; c.enabled = false;
                var cutter = Cutter = cut.AddComponent<Cutter>(); cutter.CarryCap = 25;
                Hud = Hud.Create(State, cutter, c);
                Offers = new Offers { Played = 1000 }; Offers.ShowTag();
                Money = Monetization.Create(Hud, State, Offers);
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

        /// <summary>The owner took the mower for the last tool but one while NEXT showed the spinning mill.</summary>
        [Test]
        public void TheNextToolAndItsPriceAreAlwaysInSight([Values] Model phone)
        {
            using var p = Of(phone); var card = (RectTransform)p.Hud.transform.Find("Safe/GoalCard"); var row = card.Find("NextTool");
            string Says(string what) => card.Find(what).GetComponent<Text>().text;
            for (int tool = 0; tool < ToolCatalog.All.Length; tool++)
            {
                p.State.Tool = tool; p.State.Coins = 0; p.Settle();
                var goal = p.State.MainGoal(); bool last = tool == ToolCatalog.All.Length - 1;
                if (goal.kind == GameState.GoalKind.Tool) { Assert.AreEqual("NEXT TOOL", Says("Next")); Assert.IsFalse(row.gameObject.activeSelf, "not twice"); }
                else
                {
                    Assert.AreEqual("NEXT", Says("Next")); Assert.AreEqual(!last, row.gameObject.activeSelf, ToolCatalog.All[tool].Name);
                    if (last) continue;
                    var next = ToolCatalog.All[tool + 1]; Text name = row.Find("Name").GetComponent<Text>(), cost = row.Find("Cost").GetComponent<Text>();
                    Assert.AreEqual(next.Name.ToUpperInvariant(), name.text); Assert.AreEqual(Hud.Format(next.Cost), cost.text);
                    Assert.LessOrEqual(name.preferredWidth + cost.preferredWidth + 4f, 210f - 58f - 10f, next.Name + " and its price side by side");
                    p.Check(card, next.Name);
                }
                Assert.AreEqual(Hud.Format(goal.cost), Says("Cost"));
            }
        }

        [Test]
        public void TheBannerCoversNothing([Values] Model phone)
        {
            using var p = Of(phone);
            p.Hud.Banner("HER SWEATER IS READY. NOW SHEAR HER BARE!"); p.Settle();
            var safe = p.Hud.transform.Find("Safe"); var banner = p.On((RectTransform)safe.Find("Banner"));
            Assert.Greater(banner.width, 0f);
            foreach (var n in new[] { "CoinPill", "Shorn", "SettingsButton", "ShopButton", "GoalCard" })
                Assert.IsFalse(banner.Overlaps(p.On((RectTransform)safe.Find(n))), n);
        }

        /// <summary>The owner's iPhone 14 first, then the smallest screen we run on and the one with the widest inset.</summary>
        public enum Model { IPhone14, SE, IPhone15Pro }
        static Phone Of(Model m) => m == Model.IPhone14 ? new Phone(2532, 1170, 390f, 47f, 21f) : m == Model.SE ? new Phone(1334, 750, 375f, 0f, 0f) : new Phone(2556, 1179, 393f, 59f, 21f);

        static readonly string[] Fixed = { "CoinPill", "Shorn", "ShopButton", "SettingsButton", "GoalCard", "Bag", "ToolChip", "Prompt", "Banner", "OfferTag" };

        /// <summary>Everything that floats is inside the safe area, off every panel, button and the stick, and off everything else that floats.</summary>
        static int CheckFloating(Phone p, string when)
        {
            var root = p.Hud.transform; var still = new System.Collections.Generic.List<(string name, Rect at)>(); var loose = new System.Collections.Generic.List<(string name, Rect at)>();
            Assert.AreNotEqual(root.Find("Safe/Prompt").gameObject.activeSelf, root.Find("Safe/Banner").gameObject.activeSelf, "a hint or a banner, not both");
            foreach (var n in Fixed) { var t = root.Find("Safe/" + n); if (!t.gameObject.activeSelf && (n == "Prompt" || n == "Banner")) continue; Assert.IsTrue(t.gameObject.activeSelf, n + " is not up"); still.Add((n, p.On((RectTransform)t))); }
            var ring = (RectTransform)root.Find("Stick"); Assert.IsTrue(ring.gameObject.activeSelf); still.Add(("Stick", p.On(ring))); still.Add(("Knob", p.On((RectTransform)ring.Find("Knob"))));
            foreach (var n in new[] { "BasketMarker", "BotMarker" })
            {
                var m = root.Find(n); if (!m.gameObject.activeSelf) continue;
                Vector2 lo = Vector2.one * 1e6f, hi = -lo; var c = new Vector3[4];
                foreach (var g in m.GetComponentsInChildren<Graphic>())
                {
                    g.rectTransform.GetWorldCorners(c);
                    foreach (var w in c) { Vector2 q = root.InverseTransformPoint(w); lo = Vector2.Min(lo, q); hi = Vector2.Max(hi, q); }
                }
                loose.Add((n, Rect.MinMaxRect(lo.x, lo.y, hi.x, hi.y)));
            }
            foreach (Transform t in root.Find("Popups")) { var text = t.GetComponent<Text>(); Assert.Greater(text.color.a, 0f, when + ": no room for " + text.text); loose.Add((text.text, p.On((RectTransform)t))); }
            for (int i = 0; i < loose.Count; i++)
            {
                var a = loose[i]; var r = new Rect(a.at.x + 0.3f, a.at.y + 0.3f, a.at.width - 0.6f, a.at.height - 0.6f);
                Assert.IsTrue(p.Safe.Contains(r.min) && p.Safe.Contains(r.max), $"{when}: {a.name} at {a.at} leaves {p.Safe}");
                foreach (var s in still) Assert.IsFalse(r.Overlaps(s.at), $"{when}: {a.name} at {a.at} is on {s.name} at {s.at}");
                for (int j = i + 1; j < loose.Count; j++) Assert.IsFalse(r.Overlaps(loose[j].at), $"{when}: {a.name} at {a.at} is on {loose[j].name} at {loose[j].at}");
            }
            return loose.Count;
        }

        /// <summary>The fullest HUD there is: the bag full far from the basket, a robot out of sight, a banner, a hint and an offer.</summary>
        static void Crowd(Phone p, bool banner)
        {
            p.State.Coins = 5e9; p.Cutter.Carry = p.Cutter.CarryCap; p.Hud.Pointing = true;
            p.Hud.Tell("A bigger lorry has come for the wool"); if (banner) p.Hud.Banner("LEFT FORELEG SHORN!"); p.Settle();
            Assert.AreEqual(!banner, p.Hud.transform.Find("Safe/Prompt").gameObject.activeSelf, "a hint waits for the banner");
        }

        /// <summary>On the owner's phone the basket's marker stood under the stick, and the robots' against the tool.</summary>
        [Test]
        public void NoMarkerIsEverOnAButtonAPanelOrTheStick([Values] Model phone, [Values] bool banner)
        {
            using var p = Of(phone);
            Crowd(p, banner);
            var input = p.Cutter.gameObject.AddComponent<PlayerInput>();
            void Set(string f, object v) => typeof(PlayerInput).GetField(f, BindingFlags.NonPublic | BindingFlags.Instance).SetValue(input, v);
            var cam = p.Cam.transform; float scale = p.Hud.GetComponent<Canvas>().scaleFactor;
            foreach (var thumb in new[] { default, new Vector2(70f, 60f), new Vector2(150f, 90f), new Vector2(240f, 200f) })
            {
                p.Hud.Input = thumb == default ? null : input;
                if (thumb != default) { Set("stickFinger", 0); Set("stickOrigin", thumb * scale); }
                for (int yaw = 0; yaw < 360; yaw += 15) foreach (float pitch in new[] { -30f, 0f, 35f })
                {
                    cam.SetPositionAndRotation(new Vector3(100f, 8f, 20f), Quaternion.Euler(pitch, yaw, 0f)); p.Hud.FeetOverride = cam.position;
                    p.Hud.BotOverride = cam.position + Quaternion.Euler(0f, yaw * 3f + 40f, 0f) * Vector3.forward * 34f;
                    p.Hud.Refresh();
                    Assert.AreEqual(2, CheckFloating(p, $"yaw {yaw} pitch {pitch} thumb {thumb}"));
                }
            }
        }

        /// <summary>On the owner's phone "+38,569" stood across the MARKET DAY tag.</summary>
        [Test]
        public void NoNumberIsEverOnAPanelAMarkerOrAnotherNumber([Values] Model phone, [Values] bool banner)
        {
            using var p = Of(phone);
            Crowd(p, banner);
            var cam = p.Cam; cam.transform.SetPositionAndRotation(new Vector3(100f, 8f, 20f), Quaternion.Euler(10f, 60f, 0f)); p.Hud.FeetOverride = cam.transform.position;
            p.Hud.BotOverride = cam.transform.position - cam.transform.forward * 30f;
            Vector3 At(float x, float y) => cam.ViewportToWorldPoint(new Vector3(x, y, 12f));
            for (float x = 0.04f; x < 1f; x += 0.115f) for (float y = 0.04f; y < 1f; y += 0.115f)
            {
                p.Hud.Popup(At(x, y), 38_569, cam);
                p.Hud.WoolPopup(At(0.5f, 0.5f), 1_234, cam, true);
                p.Hud.BotPopup(At(x, 0.5f), 96, cam);
                for (int i = 0; i < 9; i++)
                {
                    p.Hud.StepPopups(0.06f);
                    Assert.AreEqual(4, CheckFloating(p, $"sale at {x:F2}, {y:F2}, step {i}"));
                }
                p.Hud.StepPopups(1f);
                Assert.AreEqual(0, p.Hud.transform.Find("Popups").childCount, "gone again");
            }
        }

        /// <summary>The owner looked for it in the pause menu and saw no switch, and "4 bots 19 m" shone through beside it.</summary>
        [Test]
        public void ThePauseMenuHasTheFrameRateAndNothingShinesThrough([Values] Model phone)
        {
            bool had = PlayerPrefs.HasKey("set.fps"), was = FpsMeter.On; FpsMeter.On = false;
            try
            {
                using var p = Of(phone);
                Crowd(p, false); var root = p.Hud.transform;
                p.Hud.BotOverride = p.Cam.transform.position + Vector3.right * 34f; p.Hud.FeetOverride = p.Cam.transform.position; p.Hud.Popup(p.Cam.ViewportToWorldPoint(new Vector3(0.5f, 0.5f, 5f)), 40, p.Cam); p.Hud.Refresh();
                Assert.IsTrue(root.Find("BotMarker").gameObject.activeSelf);
                p.Hud.Settings.Open(); p.Settle();
                foreach (var n in new[] { "BotMarker", "BasketMarker", "Popups" }) Assert.IsFalse(root.Find(n).gameObject.activeSelf, n + " shines through");
                p.Check(root.Find("Settings/SafeFrame/Panel"), "pause");
                var row = root.Find("Settings/SafeFrame/Panel/FRAME RATEToggle").GetComponent<Button>();
                Assert.AreEqual("OFF", row.GetComponentInChildren<Text>().text);
                row.onClick.Invoke(); Assert.IsTrue(FpsMeter.On); Assert.AreEqual("ON", row.GetComponentInChildren<Text>().text);
                p.Hud.Settings.Close(); p.Hud.Refresh(); Assert.IsTrue(root.Find("BotMarker").gameObject.activeSelf, "back again");
            }
            finally { if (had) FpsMeter.On = was; else PlayerPrefs.DeleteKey("set.fps"); }
        }

        [Test]
        public void AHintStandsInTheBannersPlaceAndEachWaitsItsTurn([Values] Model phone)
        {
            using var p = Of(phone);
            var safe = p.Hud.transform.Find("Safe"); var hint = safe.Find("Prompt"); var banner = safe.Find("Banner"); var says = hint.Find("Text").GetComponent<Text>();
            void Step(float dt) { typeof(Hud).GetMethod("UpdatePrompt", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(p.Hud, new object[] { dt }); p.Hud.StepBanner(dt); p.Hud.Refresh(); }
            void Up(string h, string b, string when)
            {
                Assert.AreEqual(h != null, hint.gameObject.activeSelf, when); Assert.AreEqual(b != null, banner.gameObject.activeSelf, when);
                if (h != null) Assert.AreEqual(h, says.text, when); if (b != null) Assert.AreEqual(b, banner.Find("Text").GetComponent<Text>().text, when);
            }
            const string Lorry = "The wool lorry! Each load that drives off is sold", Bigger = "A bigger lorry has come for the wool";
            p.Hud.Tell(Lorry); p.Hud.Tell(Bigger); p.Settle(); Up(Lorry, null, "the first");
            var at = p.On((RectTransform)hint); var slot = p.On((RectTransform)banner);
            Assert.IsTrue(p.Safe.Contains(at.min) && p.Safe.Contains(at.max)); Assert.IsTrue(at.xMin >= slot.xMin - 1f && at.xMax <= slot.xMax + 1f && at.yMin >= slot.yMin - 1f && at.yMax <= slot.yMax + 1f, $"{at} in {slot}");
            Assert.AreEqual(says.text.Length, says.cachedTextGenerator.characterCountVisible, "all of it can be read");
            Step(3f); p.Hud.Banner("LEFT FORELEG SHORN!"); Step(0.5f); Up(null, "LEFT FORELEG SHORN!", "a banner goes first"); Step(1.6f); Up(Lorry, null, "then the rest of the hint");
            // A robot on its way down has the place to itself, and nothing is lost by it.
            p.Hud.WatchBots(0, 1f); p.Hud.WatchBots(1, 0.03f); Assert.IsTrue(p.Hud.BotFalling); p.Hud.Banner("NECK SHORN!");
            typeof(Hud).GetMethod("UpdatePrompt", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(p.Hud, new object[] { 7f }); p.Hud.StepBanner(7f); Up(null, null, "a robot is falling");
            p.Hud.BotLanded(); Assert.IsFalse(p.Hud.BotFalling); Step(0.5f); Up(null, "NECK SHORN!", "it is down"); Step(1.6f); Up(Lorry, null, "still there");
            Step(3.1f); Step(0f); Up(Bigger, null, "the next hint"); Step(6.1f); Step(0f); Up(null, null, "all said");
        }

        [Test]
        public void TheNextSheepButtonTakesTheShornBarsPlaceAndCanBeRead([Values] Model phone)
        {
            using var p = Of(phone);
            var safe = p.Hud.transform.Find("Safe"); var bar = (RectTransform)safe.Find("Shorn"); var was = p.On(bar);
            Assert.IsNull(p.Hud.OfferNext(false, null)); Assert.IsTrue(bar.gameObject.activeSelf);
            int taps = 0; var next = p.Hud.OfferNext(true, () => taps++); p.Settle();
            var at = p.On((RectTransform)next.transform); Assert.IsFalse(bar.gameObject.activeSelf); Assert.Less((at.min - was.min).magnitude + (at.max - was.max).magnitude, 0.5f, "in the same place");
            foreach (var n in Fixed) if (n != "Shorn") Assert.IsFalse(at.Overlaps(p.On((RectTransform)safe.Find(n))), "on " + n);
            foreach (var t in next.GetComponentsInChildren<Text>()) { Assert.AreEqual(t.text.Length, t.cachedTextGenerator.characterCountVisible, t.text + " can be read"); Assert.LessOrEqual(t.preferredWidth, at.width - 8f, t.text); }
            next.onClick.Invoke(); Assert.AreEqual(1, taps);
            p.Hud.OfferNext(false, null); Assert.IsFalse(next.gameObject.activeSelf); Assert.IsTrue(bar.gameObject.activeSelf, "back on the next sheep");
        }

        [Test]
        public void TheMenusCloseWithACrossAFingerCanHit([Values] Model phone, [Values("Shop", "Settings")] string menu)
        {
            using var p = Of(phone);
            if (menu == "Shop") p.Hud.Shop.Open(); else p.Hud.Settings.Open(); p.Settle();
            Button close = null; foreach (var b in p.Hud.transform.Find(menu).GetComponentsInChildren<Button>()) if (b.name == "Close") close = b;
            Assert.IsNotNull(close); Assert.IsNull(close.GetComponentInChildren<Text>(), "drawn, not a letter"); Assert.AreSame(Style.Cross, close.transform.Find("Icon").GetComponent<Image>().sprite);
            var hit = p.On((RectTransform)close.transform.Find("Hit")); Assert.GreaterOrEqual(Mathf.Min(hit.width, hit.height), Style.MinTap - 0.1f);
            close.onClick.Invoke(); Assert.IsFalse(menu == "Shop" ? p.Hud.Shop.IsOpen : p.Hud.Settings.IsOpen);
        }

        [Test]
        public void OnlyRobotsBoughtInPlayAreWaitedFor()
        {
            using var p = Of(Model.IPhone14);
            p.Hud.WatchBots(0, 1f); p.Hud.ToolTaken(); p.Hud.WatchBots(4, 0.03f); Assert.IsFalse(p.Hud.BotFalling, "they came with the save");
            p.Hud.WatchBots(4, 1f); p.Hud.WatchBots(6, 0.03f); p.Hud.BotLanded(); Assert.IsTrue(p.Hud.BotFalling, "one of two"); p.Hud.BotLanded(); Assert.IsFalse(p.Hud.BotFalling);
            p.Hud.WatchBots(7, 0.03f); p.Hud.WatchBots(7, 9f); Assert.IsFalse(p.Hud.BotFalling, "not for ever");
            p.Hud.WatchBots(8, 0.03f); p.Hud.WatchBots(0, 0.03f); Assert.IsFalse(p.Hud.BotFalling, "a new sheep");
        }

        [Test]
        public void TheFrameRateHasItsOwnPlaceOnEveryPhone([Values] Model phone)
        {
            using var p = Of(phone);
            var safe = p.Hud.transform.Find("Safe"); var pill = (RectTransform)safe.Find("FpsPill"); var at = p.On(pill);
            Assert.IsTrue(p.Safe.Contains(at.min) && p.Safe.Contains(at.max), $"{at} in {p.Safe}");
            foreach (var n in Fixed) Assert.IsFalse(at.Overlaps(p.On((RectTransform)safe.Find(n))), "on " + n);
            var text = pill.Find("Fps").GetComponent<Text>(); pill.gameObject.SetActive(true);
            text.text = FpsMeter.Line(1000f / 120f, 1234f, 0) + "\nMEDIUM -3  SCALE 0.72  WOOL 12  GPU 16.7 MS"; StringAssert.EndsWith("CAP OFF", FpsMeter.Line(16f, 20f, -1)); StringAssert.EndsWith("CAP 60", FpsMeter.Line(16f, 20f, 60));
            var room = text.rectTransform.rect; var fit = text.GetGenerationSettings(new Vector2(9999f, 9999f)); float scale = text.pixelsPerUnit;
            Assert.LessOrEqual(text.cachedTextGeneratorForLayout.GetPreferredWidth(text.text, fit) / scale, room.width, "the longest line fits"); Assert.LessOrEqual(text.preferredHeight, room.height, "in two lines");
        }

        [Test]
        public void BannersComeOneAfterAnother()
        {
            using var p = Of(Model.IPhone14);
            var banner = p.Hud.transform.Find("Safe/Banner"); var text = banner.Find("Text").GetComponent<Text>();
            p.Hud.Banner("ONE"); p.Hud.Banner("TWO"); p.Hud.Banner("TWO"); p.Hud.Banner("ONE"); Assert.AreEqual("ONE", text.text, "read first");
            p.Hud.StepBanner(2f); Assert.IsTrue(banner.gameObject.activeSelf); Assert.AreEqual("TWO", text.text);
            p.Hud.StepBanner(2f); Assert.IsFalse(banner.gameObject.activeSelf, "each is said once");
        }

        [Test]
        public void TheWoolBeingCutIsOneNumberThatCountsUp()
        {
            using var p = Of(Model.IPhone14);
            var cam = p.Cam; var popups = p.Hud.transform.Find("Popups"); Vector3 at = cam.ViewportToWorldPoint(new Vector3(0.5f, 0.5f, 5f)), there = cam.ViewportToWorldPoint(new Vector3(0.56f, 0.45f, 5f));
            string Says() { Assert.AreEqual(1, popups.childCount); return popups.GetChild(0).GetComponent<Text>().text; }
            for (int i = 1; i <= 6; i++) // twice a second, as Game sends them
            {
                p.Hud.WoolPopup(i % 2 == 0 ? at : there, 100.4, cam, i == 3);
                Assert.AreEqual("+" + Hud.Format(System.Math.Floor(100.4 * i + 1e-6)), Says());
                for (int k = 0; k < 9; k++) p.Hud.StepPopups(0.05f);
            }
            p.Hud.StepPopups(0.5f); Assert.AreEqual(0, popups.childCount, "gone once the cutting stops");
            p.Hud.WoolPopup(at, 7, cam); Assert.AreEqual("+7", Says(), "and counted afresh");
            // Two sales are one sum, wherever they are; a robot's number never comes on top of another.
            p.Hud.StepPopups(1f); p.Hud.Popup(at, 40, cam); p.Hud.Popup(there, 2, cam); Assert.AreEqual("+42", Says());
            p.Hud.Popup(cam.ViewportToWorldPoint(new Vector3(0.8f, 0.5f, 5f)), 3, cam); Assert.AreEqual("+45", Says());
            p.Hud.BotPopup(at, 9, cam); Assert.AreEqual("+45", Says());
            p.Hud.WoolPopup(at, 8, cam); Assert.AreEqual(2, popups.childCount);
            p.Hud.StepPopups(1f); p.Hud.BotPopup(at, 9, cam); Assert.AreEqual("+9", Says()); p.Hud.Popup(there, 5, cam); Assert.AreEqual("+5", Says());
        }

        [Test]
        public void TheOfferTagIsGoneFromTheHudAfterTwentySeconds()
        {
            using var p = Of(Model.IPhone14);
            var tag = p.Hud.transform.Find("Safe/OfferTag").gameObject;
            void Play(int seconds) { for (int i = 0; i < seconds; i++) p.Offers.Tick(1f, p.State, 1); typeof(Monetization).GetField("askTimer", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(p.Money, 0f); p.Call("Update"); }
            Assert.IsTrue(tag.activeSelf); Play(19); Assert.IsTrue(tag.activeSelf);
            Play(2); Assert.IsFalse(tag.activeSelf);
            Play(200); Assert.IsFalse(tag.activeSelf);
        }

        /// <summary>An ad that is watched to the end at once.</summary>
        sealed class QuickAd : IAds { public int Shown; public void ShowRewarded(string placement, Action<bool> done) { Shown++; done(true); } }

        [Test]
        public void MarketDayHasAQuietPlaceInTheShop([Values] Model phone)
        {
            using var p = Of(phone);
            var ad = new QuickAd(); p.Money.Ads = ad;
            int badge = ShopScreen.AffordableCount(p.State);
            p.Hud.Shop.Open(ShopScreen.Tab.Upgrades); p.Settle();
            var view = p.Hud.transform.Find("Shop/SafeFrame/Panel/View"); var row = view.Find("Content/Boosts"); var watch = row.Find("Watch").GetComponent<Button>();
            string Says(string part) => row.Find(part).GetComponent<Text>().text;

            // In the free places after the upgrades: in sight without scrolling, over no other card.
            var at = p.On((RectTransform)row); var seen = p.On((RectTransform)view); int others = 0;
            Assert.IsTrue(at.xMin >= seen.xMin - 0.5f && at.xMax <= seen.xMax + 0.5f && at.yMin >= seen.yMin - 0.5f && at.yMax <= seen.yMax + 0.5f, $"{at} in {seen}");
            foreach (Transform t in row.parent) if (t != row) { others++; var r = p.On((RectTransform)t); Assert.IsFalse(at.Overlaps(new Rect(r.x + 1f, r.y + 1f, r.width - 2f, r.height - 2f)), t.name); Assert.GreaterOrEqual(r.yMin, seen.yMin - 0.5f, t.name + " is still in sight"); }
            Assert.AreEqual(7, others);
            foreach (var t in row.GetComponentsInChildren<Text>())
                if (t.name == "Desc" || t.name == "Left") Assert.IsFalse(p.On(t.rectTransform).Overlaps(p.On((RectTransform)watch.transform)), t.name);
            p.CheckTap(watch.transform, "shop");

            void Fits() { var d = row.Find("Desc").GetComponent<Text>(); Assert.LessOrEqual(d.preferredWidth, d.rectTransform.rect.width + 0.5f, d.text); }
            Assert.IsTrue(watch.interactable); Assert.AreEqual("", Says("Left")); Fits();
            p.Offers.Decline(Offers.Kind.MarketDay); p.Settle(); Assert.IsTrue(watch.interactable, "whatever was said to the tag");
            watch.onClick.Invoke(); p.Settle();
            Assert.AreEqual(1, ad.Shown); Assert.AreEqual(300f, p.Offers.Boost); Assert.AreEqual("ON: 5:00 LEFT", Says("Left")); Assert.IsTrue(watch.interactable);
            watch.onClick.Invoke(); watch.onClick.Invoke(); p.Settle();
            Assert.AreEqual("ON: 15:00 LEFT", Says("Left")); StringAssert.StartsWith("Stacked to 15 min", Says("Desc")); StringAssert.EndsWith("4:59", Says("Desc")); Assert.IsFalse(watch.interactable); Fits();
            p.Money.WatchMarketDay(); Assert.AreEqual(3, ad.Shown, "no ad for nothing");
            p.Offers.Tick(300f, p.State, 0); p.Settle(); Assert.IsTrue(watch.interactable);
            watch.onClick.Invoke(); p.Settle(); StringAssert.EndsWith("Back tomorrow", Says("Desc")); Assert.IsFalse(watch.interactable); Fits();
            p.Offers.Tick(1f, p.State, 1); p.Offers.Boost = 0f; p.Offers.Licence = true; p.Settle();
            Assert.AreEqual("TAKE", watch.GetComponentInChildren<Text>().text); Fits(); watch.onClick.Invoke(); Assert.AreEqual(4, ad.Shown, "none with the licence"); Assert.AreEqual(300f, p.Offers.Boost);
            Assert.AreEqual(badge, ShopScreen.AffordableCount(p.State), "never counted");

            p.State.Baler = false; p.Settle(); Assert.IsFalse(row.gameObject.activeSelf, "before the baler");
            p.State.Baler = true; p.Offers.Played = 100f; p.Settle(); Assert.IsFalse(row.gameObject.activeSelf, "before any offers");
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
            p.Hud.Shop.Open(ShopScreen.Tab.Upgrades); p.Settle(); var upgrades = p.ShopRefresh; upgrades(); Assert.That(() => upgrades(), Is.Not.AllocatingGCMemory());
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

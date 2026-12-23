using System.Collections;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>The live camp at every stage: the lorries keep to the timetable and to their road, and carry what was sold. Pictures go to $SHOTS_DIR when there is one.</summary>
    public class WoolLineProbe
    {
        WorldBuilder world; Game game; string path; RenderTexture rt;
        const int W = 2556, H = 1179; // an iPhone 15 Pro's
        static string Dir => System.Environment.GetEnvironmentVariable("SHOTS_DIR");
        static bool Pictures => !string.IsNullOrEmpty(Dir) && SystemInfo.graphicsDeviceType != UnityEngine.Rendering.GraphicsDeviceType.Null;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            Time.captureDeltaTime = 1f / 30f;
            LogAssert.ignoreFailingMessages = true;
            path = Path.Combine(Application.temporaryCachePath, "wool-line-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".save"); File.Delete(path);
            world = WorldBuilder.Build(); game = Game.Start(world);
            Haptics.Enabled = false; game.Input.Scripted = true;
            if (Pictures)
            {
                rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
                world.Camera.targetTexture = rt;
                var canvas = game.Hud.GetComponent<Canvas>();
                canvas.renderMode = RenderMode.ScreenSpaceCamera; canvas.worldCamera = world.Camera; canvas.planeDistance = world.Camera.nearClipPlane * 1.02f;
            }
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator End()
        {
            Time.captureDeltaTime = 0f;
            if (rt != null) { world.Camera.targetTexture = null; rt.Release(); Object.Destroy(rt); }
            Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject);
            File.Delete(path);
            yield return null;
        }

        // What is owned at each stage of the camp, and the wool a second that comes in.
        static readonly (string name, int press, int truck, double wool)[] Stages =
        {
            ("1-by-hand", 0, 0, 9), ("2-belt", 1, 1, 14), ("3-crane", 3, 3, 34), ("4-long-lorry", 6, 5, 110), ("5-semi", 10, 9, 700),
        };
        static readonly int[] StageNumbers = { 0, 1, 2, 3, 4 };

        void Set(int press, int truck)
        {
            var s = game.State; s.Baler = false; game.Basket.Clear(); game.Basket.Line.Step(0, 0f);
            s.Baler = true; s.Levels["press"] = press; s.Levels["truck"] = truck; s.Levels["lorryseen"] = 0; s.Pile = s.Pressed = 0; s.TruckTimer = 4f; s.Coins = 0;
        }

        [UnityTest, Timeout(900000)]
        public IEnumerator EveryLoadSoldLeavesOnALorry([ValueSource(nameof(StageNumbers))] int stage)
        {
            var (name, press, truck, wool) = Stages[stage];
            game.Player.Place(new Vector3(124.5f, 0f, 57.5f), 210f, -6f);
            Set(press, truck);
            var line = game.Basket.Line; int sold = 0, empty = 0, late = 0, most = 0; double paid = 0;
            game.State.Sent += (bales, loose, pay) =>
            {
                sold++; paid += pay;
                int went = -1; foreach (var l in line.Where()) if (l.leaving && (l.nose - WoolYard.Tail[0]).magnitude < 14f) went = Mathf.Max(went, l.bales);
                if (went < 0) { late++; Debug.Log($"[camp] {name}: nobody there for sale {sold}: " + All(line)); } else if (went == 0 && bales > game.State.TruckLoad / WoolLine.Room(truck)) empty++;
                most = Mathf.Max(most, went);
            };
            // The same economy with nobody watching: the show must not change a coin.
            var alone = new GameState { Baler = true, TruckTimer = 4f }; alone.Levels["press"] = press; alone.Levels["truck"] = truck;
            float close = 99f; int told = 0;
            for (float t = 0f; t < 72f; t += Time.deltaTime)
            {
                float dt = Time.deltaTime;
                game.State.Pile += wool * dt; alone.Pile += wool * dt;
                yield return null;
                alone.Tick(Time.deltaTime);
                var all = new List<(Vector2 a, Vector2 b)>(); foreach (var l in line.Where()) all.Add((l.tail, l.nose));
                for (int i = 0; i < all.Count; i++) for (int j = 0; j < i; j++) { float g = Gap(all[i], all[j]); close = Mathf.Min(close, g); if (g < 2.15f && told++ % 20 == 0 && told < 200) Debug.Log($"[camp] {name} at {t:F1} s: {g:F2} m between " + All(line)); }
            }
            Debug.Log($"[camp] {name}: {sold} loads sold, {late} with no lorry there, {empty} left empty, up to {most} of {WoolLine.Room(truck)} bales, middles of two lorries never closer than {close:F2} m, {line.BalesWaiting} bales waiting, paid {paid:F0}, alone {alone.Coins:F0}");
            Assert.AreEqual(alone.Coins, paid, alone.Coins * 0.03 + 1, "coins");
            Assert.GreaterOrEqual(sold, 8); Assert.AreEqual(0, late, "no lorry was there"); Assert.AreEqual(0, empty, "left empty");
            Assert.Greater(close, 2.15f, "two lorries touched");
            Assert.AreEqual(press >= WoolLine.BeltAt, line.HasBelt); Assert.AreEqual(press >= WoolLine.CraneAt, line.HasCrane);
        }

        /// <summary>Until there is a crane, one man loads: still every lorry leaves with what a lorry of that level carries, on time and for the same money.</summary>
        [UnityTest, Timeout(900000)]
        public IEnumerator BeforeTheCraneEveryLorryIsFull([ValueSource(nameof(ByHand))] Vector2Int levels)
        {
            int press = levels.x, truck = levels.y, room = Mathf.Min(WoolLine.Room(truck), 10); game.Player.Place(new Vector3(131.5f, 0f, 57.5f), 220f, -6f); Set(press, truck);
            var line = game.Basket.Line; var went = new List<int>(); double paid = 0; float spare = 99f, wait = 0f; int on = 0; var alone = new GameState { Baler = true, TruckTimer = 4f }; alone.Levels["press"] = press; alone.Levels["truck"] = truck;
            game.State.Sent += (bales, loose, pay) => paid += pay; line.Left += n => { went.Add(n); float since = game.State.TruckTimer; if (since < GameState.TruckEvery - 0.1f) wait = Mathf.Max(wait, since); };
            for (float t = 0f; t < 72f; t += Time.deltaTime) { game.State.Pile += 60 * Time.deltaTime; alone.Pile += 60 * Time.deltaTime; yield return null; alone.Tick(Time.deltaTime); if (line.LoadedNow == room && on < room && t > 8f) spare = Mathf.Min(spare, GameState.TruckEvery - game.State.TruckTimer); on = line.LoadedNow; }
            Debug.Log($"[camp] press {press}, lorry {truck}: left with {string.Join(" ", went)} of {room} bales, {line.Waited} of them waited for the last one, {wait:F2} s at the most, paid {paid:F0}, alone {alone.Coins:F0}; full {spare:F2} s before it leaves, at the least");
            Assert.Less(wait, 2f, "waits only a moment"); Assert.GreaterOrEqual(went.Count, 8); foreach (int n in went) Assert.AreEqual(room, n, "bales on a lorry"); Assert.AreEqual(alone.Coins, paid, alone.Coins * 0.03 + 1, "coins");
            if (Pictures) { while (game.State.TruckTimer > 0.1f) { game.State.Pile += 60 * Time.deltaTime; yield return null; } for (int k = 0; k < 14; k++) yield return null; game.Hud.gameObject.SetActive(false); Look(new Vector3(128.9f, 1.65f, 41.2f), new Vector3(124.2f, 1.45f, 45.6f)); Shoot($"full-{press}-{truck}"); }
        }
        static readonly Vector2Int[] ByHand = { new Vector2Int(0, 0), new Vector2Int(0, 3), new Vector2Int(1, 4), new Vector2Int(2, 8) };

        /// <summary>Bigger lorries and balers bought while the camp is at work: each comes soon, no sale finds the bay empty, nothing touches.</summary>
        [UnityTest, Timeout(900000)]
        public IEnumerator BiggerOnesTakeOverAsTheyAreBought()
        {
            game.Player.Place(new Vector3(124.5f, 0f, 57.5f), 210f, -6f); Set(3, 3);
            var line = game.Basket.Line; var s = game.State; int late = 0, sold = 0, frames = 0; float close = 99f, share = 0f, turned = 0f; bool film = Pictures;
            s.Sent += (bales, loose, pay) => { sold++; bool went = false; foreach (var l in line.Where()) went |= l.leaving && (l.nose - WoolYard.Tail[0]).magnitude < 14f; if (!went) { late++; Debug.Log($"[camp] nobody there for sale {sold}: " + All(line)); } };
            IEnumerator Run(float seconds, System.Func<bool> until, string name)
            {
                float t = 0f; int n = 0;
                for (; t < seconds && !until(); t += Time.deltaTime)
                {
                    s.Pile += 60 * Time.deltaTime; if (film && name != null) Look(Views[0].eye, Views[0].at); yield return null;
                    var all = new List<(Vector2 a, Vector2 b)>(); foreach (var l in line.Where()) all.Add((l.tail, l.nose));
                    for (int i = 0; i < all.Count; i++) for (int j = 0; j < i; j++) close = Mathf.Min(close, Gap(all[i], all[j]));
                    if (frames++ % 4 == 0)
                    {
                        share = Mathf.Max(share, FromTheStart(all, Quaternion.Euler(-WorldBuilder.StartPitch, WorldBuilder.StartYaw, 0f)));
                        foreach (var l in all) { var m = (l.a + l.b) * 0.5f - new Vector2(WorldBuilder.StartFeet.x, WorldBuilder.StartFeet.z); if (m.magnitude < 40f) turned = Mathf.Max(turned, FromTheStart(all, Quaternion.LookRotation(new Vector3(m.x, 0f, m.y)))); }
                    }
                    if (film && name != null && n++ % 10 == 0 && n < 400) Shoot($"{name}-{n / 10:00}");
                }
                if (name != null) { Debug.Log($"[camp] {name}: there after {t:F1} s"); Assert.Less(t, seconds, name); }
            }
            // The lorry that has come, as it takes its bales, drives off and goes round the bend: as a player sees it who stands where the game begins and turns to look, and from ahead of it.
            IEnumerator Drives(string name)
            {
                if (!film) yield break;
                for (int k = 0; k < 30; k++)
                {
                    (Vector2 tail, Vector2 nose, int bales, bool leaving) show = default; float best = 1e9f; foreach (var l in line.Where()) { float d = (l.nose - WoolYard.Tail[0]).magnitude + (l.leaving ? -20f : 0f); if (d < best && (l.nose - WoolYard.Tail[0]).magnitude < 60f) { best = d; show = l; } }
                    var mid = (show.nose + show.tail) * 0.5f; var along = (show.nose - show.tail).normalized; float half = (show.nose - show.tail).magnitude * 0.5f;
                    var eye = k % 2 == 0 ? new Vector2(WorldBuilder.StartFeet.x, WorldBuilder.StartFeet.z) : mid + new Vector2(along.y, -along.x) * 6f + along * (half + 6f);
                    Look(new Vector3(eye.x, Land.Height(eye.x, eye.y) + PlayerController.EyeHeight, eye.y), new Vector3(mid.x, Land.Height(mid.x, mid.y) + 1.3f, mid.y)); game.Hud.gameObject.SetActive(false); Shoot($"{name}-{k:00}"); game.Hud.gameObject.SetActive(true);
                    yield return Run(0.4f, () => false, null);
                }
            }
            yield return Run(16f, () => false, null);
            Assert.AreEqual("LorrySmall", line.LorryHere); Assert.AreEqual(2, line.PressHere);
            s.Levels["truck"] = WoolLine.LongAt; yield return Run(26f, () => line.LorryHere == "LorryLong", "before-long"); yield return Drives("long");
            yield return Run(12f, () => false, null);
            s.Levels["truck"] = WoolLine.SemiAt; yield return Run(26f, () => line.LorryHere == "SemiTractor", "before-semi"); yield return Drives("semi");
            yield return Run(12f, () => false, null);
            line.Hidden = () => true; s.Levels["press"] = WoolLine.HydraulicAt; yield return Run(1f, () => false, null);
            Assert.AreEqual(2, line.PressHere, "not behind the shop's back"); line.Hidden = null;
            yield return Run(1f, () => line.PressHere == 3, "baler"); 
            if (film) for (int k = 0; k < 24; k++) { Look(Views[2].eye, Views[2].at); Shoot($"after-{k:00}"); yield return Run(k < 12 ? 0.1f : 0.5f, () => false, null); }
            else yield return Run(24f, () => false, null);
            Debug.Log($"[camp] {sold} loads sold on the way, {late} with no lorry there, never closer than {close:F2} m; from where the game begins they cover up to {share:P0} of the view, and {turned:P0} for a player who turns to look at them");
            Assert.AreEqual(0, late); Assert.Greater(close, 2.15f, "two lorries touched"); Assert.Less(share, 0.25f, "a lorry fills the first view");
        }

        static string All(WoolLine line) { string s = ""; foreach (var l in line.Where()) s += $" [{(l.leaving ? "out" : "in")} nose {l.nose} tail {l.tail} bales {l.bales}]"; return s; }

        static float Gap((Vector2 a, Vector2 b) p, (Vector2 a, Vector2 b) q)
        {
            float best = 99f;
            for (int i = 0; i <= 8; i++) for (int j = 0; j <= 8; j++) best = Mathf.Min(best, Vector2.Distance(Vector2.Lerp(p.a, p.b, i / 8f), Vector2.Lerp(q.a, q.b, j / 8f)));
            return best;
        }

        [UnityTest]
        public IEnumerator TheRoadIsClear()
        {
            Set(5, 5); game.Player.Place(new Vector3(100f, 0f, 60f), 0f, 0f);
            yield return null; yield return null;
            for (int bay = 0; bay < WoolYard.Routes.Length; bay++)
            {
                if (bay == WoolYard.ByHand) { Set(0, 0); yield return null; yield return null; } // there is no crane yet
                var r = WoolYard.Routes[bay]; float wool = 0f, water = 0f; string hit = null;
                for (float s = 0f; s < r.Length - 8f; s += 0.25f)
                {
                    Vector2 p = r.At(s), d = (r.At(s + 0.5f) - p).normalized, side = new Vector2(-d.y, d.x);
                    if (p.x > 180f) continue; // the bridge's parapets and what is beyond
                    wool = Mathf.Max(wool, SheepShape.Skin(p.x, p.y)); water = Mathf.Max(water, Land.Water(p.x, p.y));
                    for (float a = -1.05f; a <= 1.06f; a += 0.21f) if (Solids.Filled(p.x + side.x * a, p.y + side.y * a)) hit ??= $"{p + side * a} at {s:F0} m";
                }
                Debug.Log($"[camp] bay {bay}: {r.Length:F0} m, waits at {r.Hold:F0}, stops at {r.Stop:F0}, sheep under it {wool:F2} m, water {water:F2} m, in the way: {hit ?? "nothing"}");
                Assert.IsNull(hit, $"something stands on bay {bay}'s road"); Assert.AreEqual(0f, wool, 0.01f); Assert.AreEqual(0f, water, 0.01f);
            }
        }

        /// <summary>Nothing at the camp moves without a hand on it, and the hands belong to men who stand on the ground.</summary>
        [UnityTest, Timeout(300000)]
        public IEnumerator TheFarmhandsKeepTheirFeetAndTheirGrip()
        {
            game.Player.Place(new Vector3(131.5f, 0f, 57.5f), 220f, -6f); Set(0, 0); yield return null;
            var line = game.Basket.Line; var men = new[] { line.Forker, line.Loads }; var was = new (Vector3 at, float ground, bool down)[4]; float slid = 0f, off = 0f, near = 99f, went = 0f; var grip = Vector2.zero; int most = 0, steps = 0; Vector2 from = men[1].At;
            var lay = new Dictionary<Transform, Vector3>(); int alone = 0, seen = 0; float clear = 99f;
            // The second tuft is the one in the air: from the tines, up, and down through the press's open top.
            Transform flying = null, press = line.transform.Find("Baler"); foreach (Transform x in line.transform) if (x.name == "Tossed") flying = x;
            bool flew = false; Vector3 last = default; int landed = 0; float missed = 0f, high = 99f, low = 99f, top = 0f, leaves = 0f; var stepped = new int[2]; int opened = 0; bool ajar = false; float widest = 0f;
            for (float t = 0f; t < 40f; t += Time.deltaTime)
            {
                game.State.Pile += 9 * Time.deltaTime; yield return null;
                widest = Mathf.Max(widest, line.DoorOpen); if (line.DoorOpen > 60f && !ajar) { ajar = true; opened++; } else if (line.DoorOpen == 0f) ajar = false;
                for (int m = 0; m < 2; m++) for (int side = 0; side < 2; side++)
                {
                    var b = men[m].Boot(side); int k = m * 2 + side; 
                    if (b.down && was[k].down) { slid = Mathf.Max(slid, new Vector2(b.at.x - was[k].at.x, b.at.z - was[k].at.z).magnitude); off = Mathf.Max(off, Mathf.Abs(b.at.y - b.ground)); }
                    if (b.down && !was[k].down) { steps++; stepped[m]++; }
                    was[k] = b;
                }
                if (flying.gameObject.activeSelf)
                {
                    if (!flew) { leaves = Mathf.Max(leaves, (flying.position - men[0].OnTheTines).magnitude); top = 0f; }
                    flew = true; last = press.InverseTransformPoint(flying.position); top = Mathf.Max(top, last.y);
                }
                else if (flew) { flew = false; landed++; missed = Mathf.Max(missed, Mathf.Max(Mathf.Abs(last.x), Mathf.Abs(last.z))); high = Mathf.Min(high, top - last.y); low = Mathf.Min(low, last.y); }
                // A bale that isn't on a lorry only moves in the loader's hands, and no wool gets onto a lorry by itself.
                foreach (Transform b in line.transform)
                {
                    if (b.name != "Bale") { if (b.name == "Lorry") foreach (Transform w in b) if (w.name == "Loose" && w.gameObject.activeSelf) alone++; continue; }
                    if (!b.gameObject.activeSelf) { lay.Remove(b); continue; }
                    var d = new Vector2(b.position.x, b.position.z) - men[1].At; if (lay.TryGetValue(b, out var p) && (p - b.position).magnitude > 0.002f && (p - b.position).magnitude < 1f) { seen++; if (d.magnitude > 1.5f) alone++; }
                    lay[b] = b.position;
                }
                foreach (var l in line.Where()) clear = Mathf.Min(clear, Gap((l.tail, l.nose), (men[1].At, men[1].At)) - 1.05f);
                grip = Vector2.Max(grip, line.OutOfHand); near = Mathf.Min(near, (men[0].At - men[1].At).magnitude); went = Mathf.Max(went, (men[1].At - from).magnitude); most = Mathf.Max(most, line.LoadedNow);
            }
            Debug.Log($"[camp] boots slid {slid * 1000f:F1} mm in a frame, were {off * 1000f:F1} mm off the ground, {steps} steps; a glove at most {grip.x * 1000f:F0} mm off the fork and {grip.y * 1000f:F0} mm off the bale; {most} bales on; {seen} frames with a bale in hand, {alone} with something moving by itself; lorries pass {clear:F2} m from the loader");
            Debug.Log($"[camp] {landed} forkfuls: left at most {leaves:F2} m from the tines, came down at most {missed:F2} m from the middle of the press's top, {low:F2} m up (its rim is at {WoolYard.PressTop}), after falling {high:F2} m or more; the forker took {stepped[0]} steps, the loader {stepped[1]}");
            Debug.Log($"[camp] the press's door opened {opened} times, {widest:F0} degrees"); Assert.GreaterOrEqual(opened, 7, "the door opens for every bale, and shuts"); Assert.Greater(widest, 100f);
            Assert.Greater(landed, 8); Assert.Less(leaves, 0.45f); Assert.Less(missed, 0.36f, "beside the press"); Assert.Greater(low, WoolYard.PressTop - 0.05f, "through its side"); Assert.Greater(high, 0.4f, "it should drop in"); Assert.Greater(stepped[0], 3 * landed, "he forks with his feet too");
            Assert.AreEqual(0, alone, "moved with nobody's hand on it"); Assert.Greater(seen, 100); Assert.Greater(clear, 0.05f, "a lorry ran into the loader");
            Assert.Less(slid, 0.012f); Assert.Less(off, 0.03f); Assert.Less(Mathf.Max(grip.x, grip.y), 0.05f); Assert.Greater(near, 1.5f); Assert.Greater(went, 1f, "the loader never went to the lorry"); Assert.AreEqual(WoolLine.Room(0), most);
            game.State.TruckTimer = 4f; TestDelegate run = () => { for (int i = 0; i < 90; i++) line.Step(0, 1f / 30f); }; run();
            Assert.That(run, new NUnit.Framework.Constraints.NotConstraint(new UnityEngine.TestTools.Constraints.AllocatingGCMemoryConstraint()));
            // The crane does the loader's work, the belt the forker's: then nothing is tossed at all, for the belt runs from the heap.
            game.State.Levels["press"] = 1; for (float t = 0f; t < 5f; t += Time.deltaTime) { game.State.Pile += 9 * Time.deltaTime; yield return null; foreach (Transform x in line.transform) if (x.name == "Tossed") Assert.IsFalse(x.gameObject.activeSelf, "tossed past the belt"); }
            Assert.IsTrue(men[1].Shown); game.State.Levels["press"] = 3; yield return null; yield return null;
            Assert.IsFalse(men[1].Shown); Assert.IsTrue(men[0].Shown);
        }

        // ---- pictures ----

        /// <summary>The two men at work from close by, a quarter of a second apart, and resting.</summary>
        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator TheFarmhandsInPictures()
        {
            if (!Pictures) Assert.Ignore("needs a screen and SHOTS_DIR");
            game.Hud.gameObject.SetActive(false); foreach (var q in world.Camera.GetComponentsInChildren<Renderer>()) q.enabled = false; var small = new RenderTexture(840, 620, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 }; world.Camera.targetTexture = small; var big = rt; rt = small;
            game.Player.Place(new Vector3(131.5f, 0f, 57.5f), 220f, -6f); Set(0, 0); world.Camera.fieldOfView = 40f;
            for (float t = 0f; t < 22f; t += Time.deltaTime) { game.State.Pile += 9 * Time.deltaTime; yield return null; }
            var line = game.Basket.Line; string only = System.Environment.GetEnvironmentVariable("STAGES") ?? "fldri";
            Vector3 On(Vector2 p, float y) => new Vector3(p.x, Land.Height(p.x, p.y) + y, p.y);
            IEnumerator Film(string name, System.Func<Vector2> of, Vector2 aside, float up, int n, int every, float wool, float look = 1.05f)
            {
                for (int k = 0; k < n; k++)
                {
                    var c = of(); Look(On(c + aside, up), On(c, look)); Shoot($"{name}-{k:00}");
                    for (int f = 0; f < every; f++) { game.State.Pile += wool * Time.deltaTime; yield return null; }
                }
            }
            if (only.Contains("f")) { yield return Film("fork", () => new Vector2(119.6f, 48.0f), new Vector2(5.2f, 1.6f), 1.9f, 24, 4, 9, 1.2f); yield return Film("forkside", () => line.Forker.At, new Vector2(-1.5f, 4.6f), 1.6f, 8, 12, 9); }
            if (only.Contains("l")) { while (game.State.TruckTimer > 0.1f) { game.State.Pile += 9 * Time.deltaTime; yield return null; } yield return Film("load", () => WoolYard.Toss + new Vector2(-0.3f, 0.6f), new Vector2(-0.6f, 4.6f), 1.7f, 32, 4, 9); }
            if (only.Contains("d")) { while (game.State.TruckTimer > 0.1f) { game.State.Pile += 9 * Time.deltaTime; yield return null; } yield return Film("lane", () => WoolYard.Toss + new Vector2(0f, 1.0f), new Vector2(-0.3f, 6.0f), 1.8f, 24, 10, 9); }
            if (only.Contains("h")) { while (game.State.TruckTimer > 0.1f) { game.State.Pile += 9 * Time.deltaTime; yield return null; } yield return Film("haul", () => WoolYard.Hauled + new Vector2(0.3f, 0.5f), new Vector2(-3.4f, -3.2f), 1.7f, 32, 9, 9); }
            if (only.Contains("p")) { while (line.DoorOpen < 1f) { game.State.Pile += 9 * Time.deltaTime; yield return null; } yield return Film("door", () => WoolYard.Door, WoolYard.Travel * 2.6f - WoolYard.Out * 1.9f, 1.6f, 16, 3, 9, 0.8f); while (line.DoorOpen > 0f) yield return null; while (line.DoorOpen < 1f) { game.State.Pile += 9 * Time.deltaTime; yield return null; } yield return Film("doorside", () => WoolYard.Door, WoolYard.Travel * 0.8f + WoolYard.Out * 3.2f, 1.6f, 16, 3, 9, 0.8f); }
            if (only.Contains("s")) { Set(3, 3); for (float t = 0f; t < 12f; t += Time.deltaTime) { game.State.Pile += 34 * Time.deltaTime; yield return null; } while (line.DoorOpen < 1f) { game.State.Pile += 34 * Time.deltaTime; yield return null; } yield return Film("steel", () => WoolYard.Door, WoolYard.Travel * 2.6f + WoolYard.Out * -1.2f, 1.7f, 16, 3, 34, 0.7f); }
            if (only.Contains("w")) { game.State.Pile = 0; for (float t = 0f; t < 24f; t += Time.deltaTime) yield return null; yield return Film("idle", () => line.Loads.At, new Vector2(0.9f, 2.7f), 1.6f, 24, 27, 0); }
            if (only.Contains("r")) { Set(1, 1); for (float t = 0f; t < 6f; t += Time.deltaTime) { game.State.Pile += 14 * Time.deltaTime; yield return null; } yield return Film("rest", () => line.Forker.At, new Vector2(2.2f, 2.8f), 1.6f, 12, 36, 14); }
            if (only.Contains("i")) { var f = line.Forker; yield return Film("face", () => f.At, new Vector2(f.Root.forward.x, f.Root.forward.z) * 1.7f + new Vector2(0.5f, 0.5f), 1.6f, 16, 27, 14, 1.3f); }
            rt = big; world.Camera.targetTexture = big; small.Release(); Object.Destroy(small);
        }

        static readonly (string name, Vector3 eye, Vector3 at)[] Views =
        {
            ("camp", new Vector3(128.6f, 1.65f, 51.2f), new Vector3(121.9f, 1.35f, 44.6f)), ("start", WorldBuilder.StartFeet + Vector3.up * PlayerController.EyeHeight, WorldBuilder.StartFeet + Vector3.up * PlayerController.EyeHeight + Quaternion.Euler(-WorldBuilder.StartPitch, WorldBuilder.StartYaw, 0f) * Vector3.forward * 10f),
            ("press", new Vector3(116.2f, 1.65f, 51.6f), new Vector3(121.5f, 1.1f, 46.0f)), ("above", new Vector3(114f, 13f, 60f), new Vector3(125f, 0f, 44f)),
        };

        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator TheCampInPictures([ValueSource(nameof(StageNumbers))] int stage)
        {
            if (!Pictures) Assert.Ignore("needs a screen and SHOTS_DIR");
            var (name, press, truck, wool) = Stages[stage];
            string only = System.Environment.GetEnvironmentVariable("STAGES");
            if (!string.IsNullOrEmpty(only) && !only.Contains((stage + 1).ToString())) Assert.Ignore("not asked for");
            game.Player.Place(new Vector3(131.5f, 0f, 57.5f), 220f, -6f);
            Set(press, truck);
            for (float t = 0f; t < 30f; t += Time.deltaTime) { game.State.Pile += wool * Time.deltaTime; yield return null; }
            while (game.State.TruckTimer > 0.2f) { game.State.Pile += wool * Time.deltaTime; yield return null; }
            foreach (var v in Views) if (v.name != "camp") { Look(v.eye, v.at); yield return null; Look(v.eye, v.at); Shoot($"{name}-{v.name}"); }
            // One full cycle from the grass by the lane, half a second apart.
            // With CLIP set, two of them at fifteen pictures a second, for a film.
            bool film = !string.IsNullOrEmpty(System.Environment.GetEnvironmentVariable("CLIP"));
            for (int k = 0; k < (film ? 240 : 17); k++)
            {
                Look(Views[0].eye, Views[0].at); Shoot($"{name}-cycle-{k:000}");
                for (int f = 0; f < (film ? 2 : 15); f++) { game.State.Pile += wool * Time.deltaTime; Look(Views[0].eye, Views[0].at); yield return null; }
            }
        }

        /// <summary>What the player sees as the game opens with a baler, over the first seconds; STARTS="x,z,yaw,pitch;..." tries other places to stand.</summary>
        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator TheFirstViewInPictures()
        {
            if (!Pictures) Assert.Ignore("needs a screen and SHOTS_DIR");
            var starts = new List<Vector4> { new Vector4(WorldBuilder.StartFeet.x, WorldBuilder.StartFeet.z, WorldBuilder.StartYaw, WorldBuilder.StartPitch) };
            foreach (var one in (System.Environment.GetEnvironmentVariable("STARTS") ?? "").Split(';')) { var q = one.Split(','); if (q.Length == 4) starts.Add(new Vector4(F(q[0]), F(q[1]), F(q[2]), F(q[3]))); }
            float F(string s) => float.Parse(s, System.Globalization.CultureInfo.InvariantCulture);
            game.Cutter.AimAssist = false; // it would tip a bot's view down
            for (int i = 0; i < starts.Count; i++)
            {
                var s = starts[i]; Set(0, 0); game.State.Pile = 40; game.Player.Place(new Vector3(s.x, 0f, s.y), s.z, s.w);
                for (int k = 0; k < 4; k++) { for (float t = 0f; t < 1.4f; t += Time.deltaTime) { game.State.Pile += 9 * Time.deltaTime; yield return null; } Shoot($"first-{i}-{k}"); }
            }
        }

        /// <summary>What the whole of it costs to draw, at its fullest, from beside the lane and from the first view. Only comparable on one machine.</summary>
        [UnityTest, Explicit, Timeout(300000)]
        public IEnumerator TheCampsCost()
        {
            if (!Pictures) Assert.Ignore("needs a screen and SHOTS_DIR");
            var (_, press, truck, wool) = Stages[4]; Set(press, truck);
            for (float t = 0f; t < 30f; t += Time.deltaTime) { game.State.Pile += wool * Time.deltaTime; yield return null; }
            var line = game.Basket.Line.gameObject; var pixel = new Texture2D(1, 1, TextureFormat.RGB24, false); var watch = new System.Diagnostics.Stopwatch();
            for (int v = 0; v < 2; v++)
            {
                var times = new[] { new List<double>(), new List<double>() };
                for (int turn = 0; turn < 24; turn++)
                {
                    int with = turn % 2; Look(Views[v].eye, Views[v].at);
                    foreach (var q in line.GetComponentsInChildren<Renderer>(true)) q.forceRenderingOff = with == 0;
                    for (int k = 0; k < 9; k++)
                    {
                        watch.Restart(); world.Camera.Render();
                        var was = RenderTexture.active; RenderTexture.active = rt; pixel.ReadPixels(new Rect(0, 0, 1, 1), 0, 0); RenderTexture.active = was; // waits for the GPU
                        if (k >= 3 && turn >= 4) times[with].Add(watch.Elapsed.TotalMilliseconds);
                    }
                }
                foreach (var t in times) t.Sort();
                Debug.Log($"[camp] cost, {Views[v].name}, {W}x{H}: without {times[0][times[0].Count / 2]:F1} ms, with {times[1][times[1].Count / 2]:F1} ms; {line.GetComponentsInChildren<Renderer>().Length} parts");
                foreach (var q in line.GetComponentsInChildren<Renderer>(true)) q.forceRenderingOff = false;
            }
            Object.Destroy(pixel);
            watch.Restart(); for (int i = 0; i < 2000; i++) game.Basket.Line.Step(0, 0f);
            Debug.Log($"[camp] {watch.Elapsed.TotalMilliseconds / 2000.0:F3} ms a frame to run it");
        }

        /// <summary>How much of a phone's screen the lorries cover for a player where the game begins, looking this way: each a box as long as it is, 2.5 m wide and 3.2 m high.</summary>
        static float FromTheStart(List<(Vector2 tail, Vector2 nose)> lorries, Quaternion look)
        {
            const int Wide = 65, High = 30; const float Aspect = 2556f / 1179f;
            var feet = WorldBuilder.StartFeet; var eye = new Vector3(feet.x, Land.Height(feet.x, feet.z) + PlayerController.EyeHeight, feet.z);
            float tan = Mathf.Tan(PlayerController.DefaultFov * 0.5f * Mathf.Deg2Rad); int hit = 0;
            for (int i = 0; i < Wide; i++) for (int j = 0; j < High; j++)
            {
                var ray = look * new Vector3(((i + 0.5f) / Wide * 2f - 1f) * tan * Aspect, ((j + 0.5f) / High * 2f - 1f) * tan, 1f);
                foreach (var (tail, nose) in lorries)
                {
                    var mid = (tail + nose) * 0.5f; var on = Quaternion.Inverse(Quaternion.LookRotation(new Vector3(nose.x - tail.x, 0f, nose.y - tail.y)));
                    var box = new Bounds(new Vector3(0f, 1.6f, 0f), new Vector3(2.5f, 3.2f, (nose - tail).magnitude));
                    if (box.IntersectRay(new Ray(on * (eye - new Vector3(mid.x, Land.Height(mid.x, mid.y), mid.y)), on * ray))) { hit++; break; }
                }
            }
            return hit / (float)(Wide * High);
        }

        void Look(Vector3 eye, Vector3 at)
        {
            game.Player.enabled = false;
            world.Camera.transform.SetPositionAndRotation(eye, Quaternion.LookRotation(at - eye));
        }

        void Shoot(string name)
        {
            world.Camera.Render();
            var was = RenderTexture.active; RenderTexture.active = rt;
            var tex = new Texture2D(rt.width, rt.height, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0); tex.Apply(); RenderTexture.active = was;
            File.WriteAllBytes(Path.Combine(Dir, name + ".jpg"), tex.EncodeToJPG(90)); Object.Destroy(tex);
        }
    }
}

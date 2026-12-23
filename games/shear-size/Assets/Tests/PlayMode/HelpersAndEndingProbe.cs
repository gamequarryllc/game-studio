using System;
using System.Collections;
using System.IO;
using System.Linq;
using System.Reflection;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;
using Object = UnityEngine.Object;

namespace ShearSize.Tests
{
    /// <summary>
    /// The real game on a fixed 30 fps clock: the helpers follow a player who moves far away, a big
    /// bag tips in one go, time in the background is paid once, and the ending can be put off,
    /// killed and reloaded without losing the new sheep, which takes every helper back.
    /// </summary>
    public class HelpersAndEndingProbe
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
            Ready();
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator End()
        {
            Time.captureDeltaTime = 0f; Time.timeScale = 1f;
            Drop();
            Object.Destroy(world.gameObject);
            File.Delete(path);
            yield return null;
        }

        void Ready()
        {
            Haptics.Enabled = false;
            game.Input.Scripted = true;
            game.Cutter.enabled = false; // only the helpers shear here
        }

        void Drop()
        {
            var card = GameObject.Find("EndingCard");
            if (card != null) Object.Destroy(card);
            Object.Destroy(game.Hud.gameObject);
            Object.Destroy(game.gameObject);
        }

        static IEnumerator Run(float seconds, Func<bool> until = null)
        {
            for (float t = 0f; t < seconds && (until == null || !until()); t += Time.deltaTime) yield return null;
        }

        /// <summary>Game seconds until the bots cut again, and checks that all of them are at it after ten.</summary>
        IEnumerator ShearsAgain(string where)
        {
            yield return null;
            double before = game.State.Shorn; float from = Time.time;
            yield return Run(10f, () => game.State.Shorn > before + 1.0);
            float took = Time.time - from;
            Debug.Log($"[probe] {where}: shearing after {took:F1} s");
            Assert.Greater(game.State.Shorn, before + 1.0, where);
            yield return Run(10f - took);
            Assert.AreEqual(game.Bots.Count, game.Bots.Working, where + ": every bot is cutting");
        }

        [UnityTest, Timeout(120000)]
        public IEnumerator BotsFollowThePlayerAndFindWool()
        {
            var s = game.State;
            s.Baler = true; s.Tool = 3; s.Levels["baabot"] = 3; // bought on the meadow, by the basket
            game.Player.Place(Basket.Position, 0f, 0f);
            yield return ShearsAgain("bought at the basket");
            game.Player.Place(new Vector3(60f, 0f, 20f), 0f, 0f);
            yield return ShearsAgain("on the flank");
            game.Player.Place(new Vector3(20f, 0f, 20f), 0f, 0f);
            yield return ShearsAgain("40 m away");
            game.Player.Place(new Vector3(118f, 0f, 110f), 0f, 0f);
            yield return ShearsAgain("far out on the meadow");
        }

        [UnityTest, Timeout(180000)]
        public IEnumerator BotsDoNotDriveThroughEachOther()
        {
            var s = game.State; s.Baler = true; s.Tool = 3; s.Levels["baabot"] = 12;
            game.Player.Place(new Vector3(60f, 0f, 20f), 0f, 0f);
            yield return Run(12f);
            int frames = 0, near = 0; float least = 99f; double before = s.Shorn; float from = Time.time;
            while (Time.time - from < 60f)
            {
                yield return null; frames++; bool met = false;
                var at = game.Bots.transform.Cast<Transform>().Where(t => t.gameObject.activeSelf && t.GetComponentInChildren<MeshFilter>() != null).Select(t => t.position).ToList();
                for (int i = 0; i < at.Count; i++) for (int j = 0; j < i; j++) { float d = Vector3.Distance(at[i], at[j]); least = Mathf.Min(least, d); met |= d < 0.9f; }
                if (met) near++;
            }
            Debug.Log($"[probe] twelve bots for a minute: nearest {least:F2} m, {near} of {frames} frames with two inside each other, {s.Shorn - before:F0} wool");
            Assert.Less(near, frames * 0.01f, "two bots in one place");
        }

        [UnityTest, Timeout(120000)]
        public IEnumerator DogsAndTheBasketTakeTheWholeBag()
        {
            var s = game.State;
            s.Baler = true; s.Tool = 2; s.Carry = 3; s.Levels["sheepdog"] = 1;
            game.Player.Place(new Vector3(118f, 0f, 75f), 0f, 0f);
            yield return null; yield return null;

            // A little wool is enough to bring one out. The bag is emptied on the way: it comes all the same,
            // waits by you, takes the next bite and is off home with it.
            game.Input.Move = Vector2.zero;
            game.Player.Place(Basket.Position + new Vector3(14f, 0f, 14f), 0f, 0f);
            game.Cutter.Carry = 40f;
            yield return Run(1f);
            Assert.AreEqual(1, game.Dogs.Busy);
            game.Cutter.Carry = 0f;
            yield return Run(5f);
            Assert.AreEqual(1, game.Dogs.Busy, "it waits"); Assert.AreEqual(0, s.InTransit);
            game.Cutter.Carry = 50f;
            yield return Run(2f, () => s.InTransit > 0);
            Assert.AreEqual(50, s.InTransit); Assert.AreEqual(0f, game.Cutter.Carry, 0.01f);
            yield return Run(6f, () => s.InTransit == 0);
            Assert.AreEqual(0, s.InTransit, "home with it");

            // Nothing at all for a while: it goes home and lies down.
            game.Cutter.Carry = 40f; yield return Run(0.5f); Assert.AreEqual(1, game.Dogs.Busy); game.Cutter.Carry = 0f;
            yield return Run(20f, () => game.Dogs.Busy == 0);
            Assert.AreEqual(0, game.Dogs.Busy);

            // "Even if you have like 10 wool": left over and nobody cutting, it is fetched all the same.
            game.Cutter.Carry = 10f;
            yield return Run(12f, () => game.Cutter.Carry < 1f);
            Assert.Less(game.Cutter.Carry, 1f, "ten wool is worth a run");
            yield return Run(20f, () => game.Dogs.Busy == 0);

            // Four dogs come one after another, not in a pack.
            s.Levels["sheepdog"] = 4; int took = 0; float last = -9f, closest = 99f;
            System.Action<float> count = w => { took++; if (last > 0f) closest = Mathf.Min(closest, Time.time - last); last = Time.time; };
            game.Player.Place(new Vector3(118f, 0f, 75f), 0f, 0f);
            yield return null; yield return null;
            game.Dogs.Took += count; game.Cutter.Carry = 600f;
            yield return Run(40f, () => took >= 6);
            game.Dogs.Took -= count;
            Debug.Log($"[probe] {took} pick-ups by four dogs, the closest two {closest:F1} s apart, {Dogs.Apart((game.Player.Feet - Basket.Position).magnitude, 4):F1} s planned");
            Assert.GreaterOrEqual(took, 6); Assert.Greater(closest, 0.4f * Dogs.Apart((game.Player.Feet - Basket.Position).magnitude, 4));
            s.Levels["sheepdog"] = 1; game.Dogs.Clear(); yield return null; yield return null;

            // Walking away from it all the time, sprint and all.
            game.Cutter.Carry = 600f;
            game.Input.Move = new Vector2(0f, 1f);
            float from = Time.time;
            yield return Run(40f, () => s.InTransit > 0);
            Debug.Log($"[probe] the dog caught a walking player after {Time.time - from:F1} s, {(game.Player.Feet - Basket.Position).magnitude:F0} m out");
            Assert.AreEqual(60, s.InTransit);
            Assert.AreEqual(540f, game.Cutter.Carry, 0.01f);
            game.Input.Move = Vector2.zero;

            // The big bag at the basket: every wool, few sounds.
            s.Levels["sheepdog"] = 0;
            yield return null; yield return null;
            Assert.AreEqual(0, game.Dogs.Count); Assert.AreEqual(0, s.InTransit);
            s.Pile = s.Pressed = 0; s.TruckTimer = 0f;
            game.Cutter.Carry = 600f;
            int beats = game.Basket.Beats;
            game.Player.Place(Basket.Position, 0f, 0f);
            yield return Run(3f, () => game.Cutter.Carry < 1f);
            Assert.AreEqual(600.0, s.Pile + s.Pressed, 0.01);
            Debug.Log($"[probe] 600 wool tipped with {game.Basket.Beats - beats} beats");
            Assert.That(game.Basket.Beats - beats, Is.InRange(5, 34));
        }

        [UnityTest, Timeout(120000)]
        public IEnumerator TimeInTheBackgroundIsPaidOnce()
        {
            var s = game.State;
            s.Baler = true; s.Tool = 3; s.Levels["baabot"] = 2;
            yield return null;
            double haul = s.AwayCoins(200);
            game.SendMessage("OnApplicationPause", true);
            typeof(Game).GetField("pausedAt", BindingFlags.NonPublic | BindingFlags.Instance).SetValue(game, DateTime.UtcNow.AddSeconds(-200.5));
            game.SendMessage("OnApplicationPause", false);
            game.SendMessage("OnApplicationPause", false);
            yield return null; yield return null;
            Assert.IsTrue(game.Shop.SheetOpen, "the welcome-back card");
            Assert.AreEqual(200, s.AwayPending);
            s.TruckTimer = 0f; double before = s.Coins;
            foreach (var t in game.Hud.GetComponentsInChildren<Transform>()) // its one button
                if (t.name == "Button" && t.parent.name == "MockSheet") { t.SendMessage("Press"); break; }
            Assert.AreEqual(haul, s.Coins - before, 1e-6);
            Assert.AreEqual(0, s.AwayPending);
            yield return null; yield return null;
            Assert.IsFalse(game.Shop.SheetOpen, "not offered twice");
        }

        [UnityTest, Timeout(120000)]
        public IEnumerator TheNewSheepIsNeverLostAndTakesTheHelpersBack()
        {
            var s = game.State;
            s.Baler = true; s.Tool = 7; s.Carry = 3; s.Coins = 1e11;
            s.Levels["baabot"] = 4; s.Levels["sheepdog"] = 3;
            foreach (var b in GameState.Buildings) if (b.Id != "sweater_collar") Assert.IsTrue(s.TryBuild(b.Id), b.Id);
            yield return null; yield return null;
            Counts(4, 3, 4, 4);
            Assert.IsNotNull(Under(game.Factory.transform, "YardSpinning"), "the mill has its yard");
            s.CompletePart(0, 0);
            game.Player.Place(new Vector3(20f, 0f, 10f), 0f, 0f); // on her back

            game.Hud.Shop.Open();
            Assert.IsTrue(s.TryBuild("sweater_collar"));
            yield return Run(6f);
            Assert.IsFalse(game.Ending.Playing, "the sweater waits until she is bare"); Assert.IsNull(game.Player.Cover);
            s.MarkAllShorn();
            yield return Run(Game.LastTuftPause + 2f);
            Assert.IsTrue(game.Ending.Playing);
            Assert.IsFalse(game.Hud.Shop.IsOpen, "the shop is closed for the ending");
            Assert.IsFalse(s.EndingSeen, "killed here, the ending plays again");
            yield return Run(12f, () => game.Ending.CardUp);
            Assert.IsTrue(game.Ending.CardUp); Assert.IsTrue(s.EndingUnanswered);

            // Killed with the card up: the next launch shows it again.
            SaveGame.Attach(game, path).Save();
            Drop(); yield return null;
            game = Game.Start(world); Ready();
            SaveGame.Attach(game, path);
            s = game.State;
            yield return Run(1f, () => game.Ending.CardUp);
            Assert.IsTrue(game.Ending.CardUp, "the unanswered card is back after a restart");

            game.Ending.KeepLooking();
            yield return Run(1f);
            OnTheKnit("after the ending");
            yield return NothingCutsTheKnit();
            yield return WalkOverHer();

            // Saved up there and loaded again: still on top, with no ending in between.
            game.GetComponent<SaveGame>().Save();
            Drop(); yield return null;
            game = Game.Start(world); Ready();
            SaveGame.Attach(game, path);
            s = game.State;
            OnTheKnit("straight after the load");
            yield return Run(1f);
            Assert.IsFalse(game.Ending.CardUp);
            OnTheKnit("after a reload");
            Assert.IsFalse(game.Ending.Playing); Assert.IsFalse(game.Ending.CardUp);
            Assert.IsTrue(game.Ending.Offered, "the next-sheep button");
            foreach (var other in new[] { "CoinPill", "OfferTag", "Banner", "FpsPill", "GoalCard" })
                Assert.IsFalse(Overlaps(GameObject.Find("NextSheep"), Under(game.Hud.transform, other)), "the button covers " + other);
            Assert.IsFalse(Under(game.Hud.transform, "Shorn").activeSelf, "it stands where the shorn bar was");
            Assert.AreEqual(0, s.Runs);
            Counts(4, 3, 4, 4);

            GameObject.Find("NextSheep").SendMessage("Press");
            yield return Run(1f, () => game.Ending.CardUp);
            Assert.IsTrue(game.Ending.CardUp);
            GameObject.Find("EndingCard/Card/Button").SendMessage("Press"); // the first button: it grew back
            yield return null; yield return null; yield return null;
            Assert.AreEqual(1, s.Runs);
            Assert.AreEqual(0, s.PartsDone, "the parts are woolly again");
            Assert.IsNull(game.Player.Cover, "the sweater is off");
            Assert.AreEqual(1, GameObject.FindObjectsByType<Factory>(FindObjectsSortMode.None).Length);
            Assert.AreEqual(0, game.Factory.transform.childCount, "no yard is left behind");
            Assert.IsFalse(game.Ending.CardUp); Assert.IsFalse(game.Ending.Offered); Assert.IsFalse(game.Ending.Playing); Assert.IsTrue(Under(game.Hud.transform, "Shorn").activeSelf, "the shorn bar is back");
            Counts(0, 1, 0, 0);
            Assert.AreEqual(0, s.InTransit);
            double shorn = s.Shorn;
            yield return Run(3f);
            Assert.AreEqual(shorn, s.Shorn, "nothing works for free on the new sheep");
        }

        /// <summary>Feet on or above the knit, eye well clear of it, and there is knit here.</summary>
        void OnTheKnit(string when)
        {
            var p = game.Player;
            Assert.IsNotNull(p.Cover, when);
            float knit = p.Cover.Height(p.Feet.x, p.Feet.z);
            Assert.Greater(knit, 10f, when + ": still on her back");
            Assert.AreEqual(knit, p.Feet.y, 0.25f, when);
        }

        /// <summary>Tool to the sweater, all round: no wool comes through it, and no bot is at work beneath.</summary>
        IEnumerator NothingCutsTheKnit()
        {
            var p = game.Player; float yaw = p.Yaw, pitch = p.Pitch;
            game.Cutter.Carry = 0f;
            for (int k = 0; k < 8; k++)
            {
                p.Yaw = yaw + k * 45f; p.Pitch = k % 2 == 0 ? -70f : -40f;
                yield return Run(0.4f);
                Assert.IsFalse(game.Cutter.HasTarget, "wool within reach through the knit");
            }
            Assert.AreEqual(0f, game.Cutter.Carry, "cut through the knit");
            foreach (Transform bot in GameObject.FindFirstObjectByType<BaaBots>().transform)
                Assert.IsFalse(bot.gameObject.activeSelf && p.UnderKnit(bot.position.x, bot.position.z), bot.name + " is under the sweater");
            p.Yaw = yaw; p.Pitch = pitch;
        }

        /// <summary>From her back down her left side to the grass: the eye never goes under the shell.</summary>
        IEnumerator WalkOverHer()
        {
            var p = game.Player;
            var back = p.Feet;
            p.Yaw = 0f; game.Input.Move = new Vector2(0f, 1f);
            float worst = 99f;
            for (float t = 0f; t < 25f && p.Feet.z < 75f; t += Time.deltaTime)
            {
                yield return null;
                var eye = world.Camera.transform.position;
                worst = Mathf.Min(worst, eye.y - p.Cover.Height(eye.x, eye.z));
            }
            float reached = p.Feet.z;
            p.Yaw = 180f; // and up again from outside
            for (float t = 0f; t < 25f && p.Feet.z > 10f; t += Time.deltaTime)
            {
                yield return null;
                var eye = world.Camera.transform.position;
                worst = Mathf.Min(worst, eye.y - p.Cover.Height(eye.x, eye.z));
            }
            game.Input.Move = Vector2.zero;
            Debug.Log($"[probe] walked over the knit to z = {reached:F0} and back to {p.Feet.z:F0}: eye at least {worst:F2} m above it");
            Assert.Greater(reached, 70f, "off the sheep");
            Assert.Greater(worst, 0.5f, "the eye stays outside the shell");
            p.Place(back, 0f, 0f);
            yield return null;
        }

        static GameObject Under(Transform root, string name)
        {
            foreach (var t in root.GetComponentsInChildren<Transform>(true)) if (t.name == name) return t.gameObject;
            return null;
        }

        static bool Overlaps(GameObject a, GameObject b)
        {
            Rect On(GameObject g) { var c = new Vector3[4]; ((RectTransform)g.transform).GetWorldCorners(c); return Rect.MinMaxRect(c[0].x, c[0].y, c[2].x, c[2].y); }
            return On(a).Overlaps(On(b));
        }

        void Counts(int bots, int dogs, int chutes, int buildings)
        {
            Assert.AreEqual(bots, game.Bots.Count, "bots"); Assert.AreEqual(dogs, game.Dogs.Count, "dogs");
            Assert.AreEqual(chutes, game.Chutes.Count, "chutes"); Assert.AreEqual(buildings, game.Factory.Count, "buildings");
        }
    }
}

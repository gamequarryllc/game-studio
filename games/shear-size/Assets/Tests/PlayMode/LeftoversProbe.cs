using System.Collections;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>The live game: a missed crumb falls when the player cuts beside it, and a nearly done part sheds the rest, pays, and says so.</summary>
    public class LeftoversProbe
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

        static Vector2 Mid(int k) => new Vector2(-96f + (k % 448 + 0.5f) * 0.5f, -68f + (k / 448 + 0.5f) * 0.5f);

        [UnityTest, Timeout(120000)]
        public IEnumerator CrumbsFallAndTheHoofShedsItsRest()
        {
            var field = world.Field; var s = game.State;
            for (int i = 0; i < 600 && !game.Parts.Ready; i++) yield return null;
            yield return null;

            // Clippers; the hoof's ring bare by the player but for a tuft as wide as a hand, and wool to cut beyond it.
            int crumbs = 0; double fell = 0;
            game.Cutter.Crumbled += (at, wide, wool, over) => { crumbs++; fell += wool; };
            var spot = new Vector2(116.95f, 48.4f);
            for (float z = -0.9f; z <= 0.9f; z += 0.05f)
            for (float x = -0.9f; x <= 0.9f; x += 0.05f)
            {
                var p = new Vector2(x, z);
                if (p.magnitude < 0.85f && p.magnitude > 0.16f) field.Snip(spot + p, 0.1f, 9f, 1);
            }
            Assert.Greater(field.WoolDepth(spot.x, spot.y), 0.1f, "the crumb stands");
            double before = s.Shorn; float carried = game.Cutter.Carry;
            game.Cutter.Crumbs(new Vector3(spot.x + 0.5f, 0.2f, spot.y));
            if (crumbs == 0) Debug.Log("[probe] too much wool for nail scissors; with shears:");
            if (crumbs == 0) { s.Tool = 2; yield return null; before = s.Shorn; carried = game.Cutter.Carry; game.Cutter.Crumbs(new Vector3(spot.x + 0.5f, 0.2f, spot.y)); }
            Assert.AreEqual(1, crumbs); Assert.AreEqual(fell, s.Shorn - before, 1e-6); Assert.Greater(game.Cutter.Carry, carried, "into the bag");
            Assert.Less(field.WoolDepth(spot.x, spot.y), 0.01f);

            // Now most of the hoof, by the same map the game counts with.
            var cells = new List<int>();
            for (int k = 0; k < 448 * 272; k++) { var p = Mid(k); if (BodyParts.PartAt(p.x, p.y) == BodyParts.Part.LeftHoof && SheepShape.OriginalWool(p.x, p.y) > 0.003f && k % 97 != 7) cells.Add(k); }
            int banners = 0, cleared = 0; double paid = 0, wool = 0;
            game.Parts.Completed += (part, c) => { Assert.AreEqual(BodyParts.Part.LeftHoof, part); banners++; };
            game.Leftovers.Cleared += (part, w, c, aloud) => { Assert.IsTrue(aloud); cleared++; paid += c; wool += w; };
            field.Clear(cells, 0, cells.Count, k => SheepShape.OriginalWool(Mid(k).x, Mid(k).y) * 0.25f);
            float worst = 0f;
            for (float t = 0f; t < 8f && cleared == 0; t += Time.deltaTime) { float at = Time.realtimeSinceStartup; yield return null; worst = Mathf.Max(worst, Time.realtimeSinceStartup - at); }
            Debug.Log($"[probe] the hoof shed {wool:F0} wool for {paid:F0} coins; crumb {fell:F1}; {game.Parts.Fraction(BodyParts.Part.LeftHoof):P2} shorn by the map, {game.Parts.Passes} passes; tool {s.Tool}; longest frame {worst * 1000f:F0} ms");
            Assert.AreEqual(1, banners); Assert.AreEqual(1, cleared); Assert.Greater(wool, 0.5);
            Assert.IsTrue(s.PartCleared(BodyParts.Bit(BodyParts.Part.LeftHoof)));
            for (int i = 0; i < 90; i++) yield return null;
            Assert.AreEqual(1, cleared, "once");
        }
    }
}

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
    /// <summary>The live game: the wool holds the player up, stops them at its sides, and the camera is never inside it.</summary>
    public class SolidWoolProbe
    {
        WorldBuilder world;
        Game game;
        string path;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            Time.captureDeltaTime = 1f / 30f;
            LogAssert.ignoreFailingMessages = true;
            path = Path.Combine(Application.temporaryCachePath, "solid-wool-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".save");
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

        const float Dt = 1f / 30f;
        float least; // the least room between the eye and the wool so far, metres
        int near;    // frames with wool above eye height closer than the shaders' fade
        Vector3 worstAt;

        void Watch()
        {
            var p = game.Player; float room = p.EyeRoom();
            if (room < least) { least = room; worstAt = p.Feet; }
            var c = world.Camera.transform.position;
            for (int i = 0; i < 12; i++)
            {
                float a = i * Mathf.PI / 6f, x = c.x + 0.5f * Mathf.Cos(a), z = c.z + 0.5f * Mathf.Sin(a);
                if (world.Field.Contains(x, z) && Land.Height(x, z) + world.Field.SurfaceHeight(x, z) > c.y) { near++; break; }
            }
        }

        void Stand(float x, float z, float yaw)
        {
            world.Field.Follow(new Vector3(x, 0f, z), immediate: true);
            game.Player.Place(new Vector3(x, 0f, z), yaw, 0f);
            least = 9f; near = 0;
        }

        [UnityTest, Timeout(300000)]
        public IEnumerator YouStandOnTheWoolAndSinkAsItIsCut()
        {
            var p = game.Player; var f = world.Field; game.Cutter.enabled = false;
            Stand(34f, 6f, 90f);
            for (int i = 0; i < 20; i++) yield return null;
            float top = f.SurfaceHeight(34f, 6f), skin = f.SkinHeight(34f, 6f);
            Assert.Greater(top - skin, 3f, "deep wool here");
            Assert.AreEqual(top, p.Feet.y, 0.25f, "on top of it");
            float before = p.Feet.y, jump = 0f;
            for (int bite = 0; bite < 8; bite++)
            {
                f.Snip(new Vector2(34f, 6f), 6f, 0.8f, bite);
                for (int i = 0; i < 24; i++) { float y = p.Feet.y; yield return null; Watch(); jump = Mathf.Max(jump, Mathf.Abs(p.Feet.y - y)); }
                Assert.LessOrEqual(p.Feet.y, before + 0.05f, "down with every cut"); before = p.Feet.y;
            }
            Assert.AreEqual(skin, p.Feet.y, 0.1f, "on the skin in the end");
            Debug.Log($"[wool] sank {top - skin:F1} m, at most {jump * 100f:F0} cm in a frame; eye clear by {least:F2} m");
            Assert.Less(jump, 0.25f); Assert.Greater(least, 0.35f);

            // At the bottom of a pit as deep as the fleece, bag full: out again, whichever way they walk.
            float longest = 0f;
            for (int way = 0; way < 8; way++)
            {
                Stand(34f, 6f, way * 45f); game.Input.Move = Vector2.up;
                float t = 0f;
                while (t < 12f && p.Feet.y < skin + 2.5f) { yield return null; Watch(); t += Dt; }
                Assert.Less(t, 12f, $"stuck in the pit going {way * 45} degrees at {p.Feet}"); longest = Mathf.Max(longest, t);
                Assert.Greater(least, 0.35f, $"inside the wool at {worstAt}"); Assert.LessOrEqual(near, 5, "face in the wool");
            }
            Debug.Log($"[wool] out of the pit in {longest:F1} s at most");
        }

        [UnityTest, Timeout(600000)]
        public IEnumerator NowhereIsTheCameraInsideTheWool()
        {
            var p = game.Player; var rng = new System.Random(5); game.Cutter.AimAssist = false;
            float step = 0f, all = 9f; int frames = 0, faces = 0; var sharp = new List<string>();
            // At the flank from the meadow, on the back, by the neck and the horn, down the rump; tools cutting all the while.
            var from = new[] { new Vector3(30f, 62f, 180f), new Vector3(-20f, 60f, 180f), new Vector3(110f, 60f, 200f), new Vector3(34f, 6f, 90f), new Vector3(84f, 12f, 90f), new Vector3(78f, -8f, 45f), new Vector3(-60f, 5f, 270f), new Vector3(10f, -62f, 0f) };
            for (int k = 0; k < from.Length; k++)
            {
                game.State.Tool = k; game.Cutter.Carry = 0f; Stand(from[k].x, from[k].y, from[k].z);
                yield return null;
                for (float t = 0f; t < 40f; t += Dt)
                {
                    if (rng.Next(75) == 0) p.Yaw += rng.Next(-90, 91);
                    p.Pitch = -20f + 20f * Mathf.Sin(t * 0.7f);
                    if (rng.Next(200) == 0) game.Cutter.Carry = 0f;
                    game.Input.Move = new Vector2(rng.Next(40) == 0 ? 1f : 0f, 1f);
                    float y = world.Camera.transform.position.y; var was = p.Feet;
                    yield return null; Watch(); frames++;
                    float rise = world.Camera.transform.position.y - y, run = new Vector2(p.Feet.x - was.x, p.Feet.z - was.z).magnitude;
                    if (!p.Riding && rise - 2.2f * run > step) step = rise - 2.2f * run;
                }
                Debug.Log($"[wool] {ShearSize.Economy.ToolCatalog.All[k].Name} from ({from[k].x}, {from[k].y}) to {p.Feet}: eye clear by {least:F2} m at {worstAt}, {near} frames close to a face, cut {game.State.Shorn:F0}");
                all = Mathf.Min(all, least); faces += near;
            }
            Debug.Log($"[wool] {frames} frames: eye clear by {all:F2} m at least, {faces} close to a face, camera lifts at most {step * 100f:F0} cm a frame beyond the slope");
            Assert.Greater(all, 0.35f); Assert.Less(faces, frames / 200); Assert.Less(step, 0.2f);
        }

        /// <summary>The horns stand in steep wool, which turns a step aside: it must not turn it into the horn.</summary>
        [UnityTest, Timeout(600000)]
        public IEnumerator NobodyIsPushedIntoAHorn([Values(false, true)] bool shorn)
        {
            var p = game.Player; var rng = new System.Random(9); game.Cutter.enabled = false; p.SpeedMultiplier = 1.6f;
            int inside = 0, frames = 0; string where = null; var horns = world.transform.Find("Horns").GetComponentInChildren<Renderer>().bounds;
            foreach (var start in new[] { new Vector2(80f, 14f), new Vector2(84f, 9f), new Vector2(86f, 20f), new Vector2(82f, -12f), new Vector2(86f, -8f), new Vector2(88f, -20f) })
            {
                Stand(start.x, start.y, 0f);
                if (shorn) for (float x = start.x - 9f; x <= start.x + 9f; x += 3f) for (float z = start.y - 9f; z <= start.y + 9f; z += 3f) for (int b = 0; b < 9; b++) world.Field.Snip(new Vector2(x, z), 6f, 1f, b);
                for (int i = 0; i < 1500; i++)
                {
                    // Toward the nearer horn, never quite straight at it.
                    if (i % 45 == 0) { var to = new Vector2(horns.center.x + rng.Next(-8, 9), Mathf.Sign(start.y - horns.center.z) * horns.extents.z * 0.6f + horns.center.z + rng.Next(-8, 9)) - new Vector2(p.Feet.x, p.Feet.z); p.Yaw = Mathf.Atan2(to.x, to.y) * Mathf.Rad2Deg; }
                    game.Input.Move = new Vector2(rng.Next(3) - 1, 1f);
                    yield return null; frames++;
                    if (Solids.Blocked(new Vector2(p.Feet.x, p.Feet.z), PlayerController.Radius * 0.6f)) { inside++; where ??= $"{p.Feet} after {i} frames from {start}"; }
                }
            }
            game.Input.Move = Vector2.zero;
            Debug.Log($"[wool] round the horns, shorn {shorn}: {inside} of {frames} frames inside something solid, first {where ?? "never"}");
            Assert.AreEqual(0, inside, where);
        }

        /// <summary>The whole-game player stood under a horn for a quarter of an hour: it had shorn the wool it came in on. Nowhere round the horns may hold you.</summary>
        [UnityTest, Timeout(600000)]
        public IEnumerator NowhereRoundTheHornsAreYouTrapped()
        {
            var p = game.Player; game.Cutter.enabled = false; var horns = world.transform.Find("Horns").GetComponentInChildren<Renderer>().bounds;
            int pockets = 0, held = 0; string where = null;
            for (float side = -1f; side <= 1f; side += 2f)
            {
                var mid = new Vector2(horns.center.x, horns.center.z + side * horns.extents.z * 0.6f); Stand(mid.x, mid.y, 0f);
                for (int i = 0; i < 30; i++) yield return null;
                for (float x = -9f; x <= 9f; x += 3f) for (float z = -9f; z <= 9f; z += 3f) for (int b = 0; b < 9; b++) world.Field.Snip(mid + new Vector2(x, z), 6f, 1f, b);
                var spots = new List<Vector2>(); if (side > 0f) spots.Add(new Vector2(89.57f, 15.35f)); // where it stood
                for (float x = -7f; x <= 7f; x += 0.4f) for (float z = -7f; z <= 7f; z += 0.4f) spots.Add(mid + new Vector2(x, z));
                var last = Vector2.one * 1e6f;
                foreach (var at in spots)
                {
                    if (Solids.Blocked(at, PlayerController.Radius) || (at - last).sqrMagnitude < 1f) continue;
                    p.Place(new Vector3(at.x, 0f, at.y), 0f, 0f);
                    if ((new Vector2(p.Feet.x, p.Feet.z) - at).sqrMagnitude > 0.01f || p.WayOut(at)) continue;
                    pockets++; last = at; float far = 0f;
                    // As anyone would: the stick this way and that.
                    for (int k = 0; k < 8 && far < 4f; k++)
                    {
                        p.Yaw = k * 135f; game.Input.Move = new Vector2(0f, 1f);
                        for (float t = 0f; t < 2f; t += Dt) { yield return null; far = Mathf.Max(far, (new Vector2(p.Feet.x, p.Feet.z) - at).magnitude); }
                    }
                    game.Input.Move = Vector2.zero; for (int i = 0; i < 20; i++) yield return null;
                    if (far < 4f) { held++; where ??= $"{at}: got {far:F1} m away"; }
                }
            }
            Debug.Log($"[wool] round the horns {pockets} pockets with no way out on foot, {held} that hold you, first {where ?? "none"}");
            Assert.Greater(pockets, 0, "the one it was stuck in"); Assert.AreEqual(0, held, where);
        }

        [UnityTest, Timeout(600000)]
        public IEnumerator EveryToolCutsFromOnTopOfDeepWool()
        {
            var p = game.Player; game.Cutter.AimAssist = false;
            for (int tool = 0; tool < 8; tool++)
            foreach (float pitch in new[] { 0f, -25f, -50f })
            {
                game.State.Tool = tool; game.State.Carry = 3; game.Cutter.Carry = 0f;
                Stand(20f + tool * 5f, 2f + pitch * 0.2f, 0f); p.Pitch = pitch;
                yield return null; yield return null;
                double before = game.State.Shorn; int aimed = 0; float first = -1f, far = 0f;
                for (int i = 0; i < 150; i++)
                {
                    game.Input.Move = new Vector2(0f, tool >= 3 ? 1f : 0f);
                    game.Cutter.Carry = Mathf.Min(game.Cutter.Carry, 100f);
                    yield return null; Watch();
                    if (game.Cutter.HasTarget) { aimed++; far = Mathf.Max(far, (game.Cutter.Target - world.Camera.transform.position).magnitude); }
                    if (first < 0f && game.State.Shorn > before) first = i * Dt;
                }
                game.Input.Move = Vector2.zero;
                double cut = game.State.Shorn - before; var t = ShearSize.Economy.ToolCatalog.All[tool];
                Debug.Log($"[wool] {t.Name} looking {pitch}: first cut after {first:F1} s, {cut / 5.0:F1} a second of {t.RatePerSecond * game.State.CutRateMultiplier:F0}, aimed {aimed * 100 / 150}% of the time, reach {far:F1} m");
                if (pitch < -10f || t.Kind == ShearSize.Economy.CutKind.Stripe) Assert.Greater(cut, 0.0, t.Name + " cuts nothing looking " + pitch); // scissors need to be aimed
            }
            Assert.Greater(least, 0.35f);
        }
    }
}

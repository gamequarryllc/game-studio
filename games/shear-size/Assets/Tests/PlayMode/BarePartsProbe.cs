using System.Collections;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using ShearSize.Play;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.TestTools;
using P = ShearSize.World.BodyParts.Part;

namespace ShearSize.Tests
{
    /// <summary>The live game: every part, shorn the way a player does it, is bare to the last hair once it is done. Pictures go to $SHOTS_DIR when there is one.</summary>
    public class BarePartsProbe
    {
        WorldBuilder world;
        Game game;
        string path;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            Time.captureDeltaTime = 1f / 30f;
            LogAssert.ignoreFailingMessages = true;
            path = Path.Combine(Application.temporaryCachePath, "bare-parts-" + System.Diagnostics.Process.GetCurrentProcess().Id + ".save");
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

        static Vector2 Mid(int k) => new Vector2(WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell, WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell);

        void Picture(string name, Vector3 at, Vector3 from)
        {
            var dir = System.Environment.GetEnvironmentVariable("SHOTS_DIR");
            if (string.IsNullOrEmpty(dir) || SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) return;
            const int W = 1200, H = 700;
            var rt = RenderTexture.GetTemporary(W, H, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB, 4);
            var cam = world.Camera; var pos = cam.transform.position; var rot = cam.transform.rotation;
            var hidden = new List<Renderer>();
            foreach (var r in cam.GetComponentsInChildren<Renderer>()) if (r.enabled) { r.enabled = false; hidden.Add(r); }
            cam.transform.position = from; cam.transform.LookAt(at); cam.targetTexture = rt; cam.Render(); cam.targetTexture = null;
            cam.transform.SetPositionAndRotation(pos, rot);
            foreach (var r in hidden) r.enabled = true;
            var was = RenderTexture.active; RenderTexture.active = rt;
            var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, W, H), 0, 0); tex.Apply();
            RenderTexture.active = was; RenderTexture.ReleaseTemporary(rt);
            File.WriteAllBytes(Path.Combine(dir, name + ".jpg"), tex.EncodeToJPG(90)); Object.Destroy(tex);
        }

        Vector3 On(Vector2 p) => new Vector3(p.x, SheepShape.Skin(p.x, p.y), p.y);

        /// <summary>All but one part finished, as if by hand.</summary>
        void FinishAllBut(P last)
        {
            for (int n = 1; n < BodyParts.Count; n++)
            {
                var part = (P)n; if (part == last || BodyParts.TotalM3(part) <= 0) continue;
                var cells = new List<int>(BodyParts.Ground(part)); world.Field.Clear(cells, 0, cells.Count, k => SheepShape.OriginalWool(Mid(k).x, Mid(k).y) * 0.25f, null, toSkin: true);
                game.State.CompletePart(BodyParts.Bit(part), 0); game.State.MarkCleared(BodyParts.Bit(part));
            }
        }

        [UnityTest, Timeout(300000)]
        public IEnumerator TheLastTuftIsNeverOutOfReachByTheHorns()
        {
            var s = game.State; for (int i = 0; i < 600 && !game.Parts.Ready; i++) yield return null;
            game.Player.Place(new Vector3(88f, 0f, 24f), 0f, 0f); world.Field.Follow(game.Player.Feet, immediate: true);
            FinishAllBut(P.Neck);
            // All that is left of the neck stands where only a long arm would get at it.
            var cut = new List<int>(); int pocket = 0, n = 0;
            foreach (int k in BodyParts.Ground(P.Neck)) if (Leftovers.InReach(Mid(k))) cut.Add(k); else if (n++ % 5 != 0) cut.Add(k); else if (SheepShape.OriginalWool(Mid(k).x, Mid(k).y) > 0.04f) pocket++; // 2% of it: the part is done
            Assert.Greater(pocket, 0, "there is such a place");
            world.Field.Clear(cut, 0, cut.Count, k => SheepShape.OriginalWool(Mid(k).x, Mid(k).y) * 0.25f, null, toSkin: true);
            for (int i = 0; i < 900 && !s.AllShorn; i++) { yield return null; if (s.LastTuft >= 0) Assert.IsTrue(Leftovers.InReach(Mid(s.LastTuft)), "the tuft can be reached"); }
            Debug.Log($"[bare] {pocket} cells of the neck out of reach, shorn {game.Parts.Fraction(P.Neck):P1}, all shorn {s.AllShorn}, tuft {s.LastTuft}");
            Assert.IsTrue(s.AllShorn, "she is finished without them");
        }

        [UnityTest, Timeout(300000)]
        public IEnumerator ASheepFinishedByAnOlderBuildStillGetsItsEnding()
        {
            var s = game.State; for (int i = 0; i < 600 && !game.Parts.Ready; i++) yield return null;
            FinishAllBut(P.None);
            Assert.IsFalse(s.AllShorn);
            for (int i = 0; i < 900 && !s.AllShorn; i++) yield return null;
            Assert.IsTrue(s.AllShorn, "the ending is due");
            for (int i = 0; i < 300 && !game.Ending.Playing; i++) yield return null;
            Assert.IsTrue(game.Ending.Playing, "and it plays");
        }

        [UnityTest, Timeout(600000)]
        public IEnumerator NothingIsLeftOnAFinishedPart()
        {
            var field = world.Field; var s = game.State;
            for (int i = 0; i < 600 && !game.Parts.Ready; i++) yield return null;
            var wrong = new List<string>();
            var only = System.Environment.GetEnvironmentVariable("PART");
            for (int n = 1; n < BodyParts.Count; n++)
            {
                var part = (P)n; if (!string.IsNullOrEmpty(only) && part.ToString() != only) continue;
                // The whole of it to the stubble but for a scrap here and there, then the game does the rest.
                var cells = new List<int>(); var all = new List<int>(); Vector2 sum = default;
                for (int k = 0; k < BodyParts.Cells; k++)
                {
                    var p = Mid(k); if (BodyParts.PartAt(p.x, p.y) != part || SheepShape.OriginalWool(p.x, p.y) <= 0.003f) continue;
                    all.Add(k); sum += p; if (k % 60 != 7) cells.Add(k);
                }
                Assert.Greater(all.Count, 10, part + " has wool");
                sum /= all.Count;
                int mid = all[0], edge = -1; float thin = 9f;
                foreach (int k in all) if ((Mid(k) - sum).sqrMagnitude < (Mid(mid) - sum).sqrMagnitude) mid = k;
                foreach (int k in all) { float w = SheepShape.OriginalWool(Mid(k).x, Mid(k).y); if (w < thin && SheepShape.Skin(Mid(k).x, Mid(k).y) < 30f) { thin = w; edge = k; } }
                game.Player.Place(new Vector3(Mid(mid).x, 0f, Mid(mid).y), 0f, 0f); field.Follow(game.Player.Feet, immediate: true);
                bool done = false; System.Action<P, double, double, bool> on = (p, w, c, aloud) => done |= p == part;
                game.Leftovers.Cleared += on;
                field.Clear(cells, 0, cells.Count, k => SheepShape.OriginalWool(Mid(k).x, Mid(k).y) * 0.25f);
                for (int i = 0; i < 300 && !done; i++) yield return null;
                if (s.LastTuft >= 0)
                {
                    // The last part of all keeps one tuft for the player's own blades.
                    var tuft = Mid(s.LastTuft); Debug.Log($"[bare] the last tuft stands at {tuft}");
                    Assert.IsFalse(s.AllShorn); Assert.Greater(field.WoolDepth(tuft.x, tuft.y), 0.04f);
                    for (int i = 0; i < 400 && !s.AllShorn; i++) { field.Snip(tuft + new Vector2(i % 5 - 2, i / 5 % 5 - 2) * 0.35f, 0.7f, 0.5f, i); yield return null; }
                    Assert.IsTrue(s.AllShorn, "the last snip finishes her");
                    for (int i = 0; i < 60; i++) yield return null;
                }
                game.Leftovers.Cleared -= on;
                Assert.IsTrue(done, part + " finishes");
                for (int i = 0; i < 330; i++) yield return null; // what was flung up has landed and gone

                foreach (var (name, k) in new[] { ("mid", mid), ("edge", edge) })
                {
                    var c = Mid(k);
                    game.Player.Place(new Vector3(c.x, 0f, c.y), 0f, 0f); field.Follow(new Vector3(c.x, 0f, c.y), immediate: true);
                    yield return null; yield return null;
                    int hairs = 0, seen = 0; float worst = 0f; Vector2 where = default;
                    for (float z = c.y - 7f; z <= c.y + 7f; z += WoolField.Cell)
                    for (float x = c.x - 7f; x <= c.x + 7f; x += WoolField.Cell)
                    {
                        // Its own ground, a cell and more from a neighbour that still has its wool.
                        if (!Own(part, x, z)) continue;
                        seen++; float d = field.WoolDepth(x, z);
                        if (d >= 0.0015f) { hairs++; if (d > worst) { worst = d; where = new Vector2(x, z); } }
                    }
                    if (hairs > 0) wrong.Add($"{part} {name}: {hairs} of {seen} cells, up to {worst * 1000f:F0} mm at {where}");
                    Debug.Log($"[bare] {part} {name}: {seen} cells, {hairs} with wool, worst {worst * 1000f:F1} mm at {where}");
                    var at = On(c); var side = new Vector3(at.x > 60f ? 0.5f : 0.3f, 0f, c.y >= 0f ? 1f : -1f).normalized;
                    Picture(part + "-" + name, at, at + Normal(c) * 2.6f + side * 2.6f + Vector3.up * 0.8f);
                }
                if (part == P.LeftHoof)
                {
                    var h = SheepShape.LeftHoof;
                    for (int v = 0; v < 3; v++) { float a = (30f + 75f * v) * Mathf.Deg2Rad; var o = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)); var at = new Vector3(h.x, 0.6f, h.y) + o * SheepShape.HoofRadius * 0.9f; Picture("LeftHoof-view" + v, at, at + o * 4.5f + Vector3.up * 1.8f); }
                }
            }
            Assert.IsEmpty(wrong, string.Join("\n", wrong));
        }

        static bool Own(P part, float x, float z)
        {
            for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++)
            {
                var p = BodyParts.PartAt(x + a * 0.55f, z + b * 0.55f);
                if (p != part && p != P.None) return false;
            }
            return SheepShape.OriginalWool(x, z, true) > 0f;
        }

        static Vector3 Normal(Vector2 p)
        {
            const float e = 0.5f;
            return new Vector3(SheepShape.Skin(p.x - e, p.y) - SheepShape.Skin(p.x + e, p.y), 2f * e, SheepShape.Skin(p.x, p.y - e) - SheepShape.Skin(p.x, p.y + e)).normalized;
        }
    }
}

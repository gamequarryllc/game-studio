using System.Collections;
using System.IO;
using NUnit.Framework;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>The live game: she stirs in her sleep, and it moves nobody. Frames go to $SHOTS_DIR when there is one.</summary>
    public class FaceProbe
    {
        WorldBuilder world; Game game; RenderTexture rt;
        const int W = 1500, H = 844;
        static string Dir => System.Environment.GetEnvironmentVariable("SHOTS_DIR");

        [UnitySetUp]
        public IEnumerator Begin()
        {
            Time.captureDeltaTime = 1f / 30f; LogAssert.ignoreFailingMessages = true;
            world = WorldBuilder.Build(); game = Game.Start(world); Haptics.Enabled = false; game.Input.Scripted = true;
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator End()
        {
            Time.captureDeltaTime = 0f;
            if (rt != null) { world.Camera.targetTexture = null; rt.Release(); Object.Destroy(rt); }
            Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject);
            yield return null;
        }

        [UnityTest]
        public IEnumerator SheStirsAndThePlayerStandsStill()
        {
            // Beside the muzzle, with the lips and an ear going.
            game.Player.Place(new Vector3(138.5f, 0f, 18.5f), 235f, 0f);
            for (int i = 0; i < 30; i++) yield return null;
            var at = game.Player.transform.position; float moved = 0f, stir = 0f; var was = Shader.GetGlobalVector("_Doze");
            for (int i = 0; i < 300; i++)
            {
                yield return null;
                moved = Mathf.Max(moved, (game.Player.transform.position - at).magnitude); stir += (Shader.GetGlobalVector("_Doze") - was).magnitude; was = Shader.GetGlobalVector("_Doze");
            }
            Assert.Less(moved, 0.01f, "her face pushes nobody"); 
            Debug.Log($"[face] stirred {stir:F2}, player moved {moved * 1000f:F1} mm, snore playing: {Breathing.Snore != null && Breathing.Snore.isPlaying}");
        }

        [UnityTest, Explicit, Timeout(900000)]
        public IEnumerator TheFaceInPictures()
        {
            if (string.IsNullOrEmpty(Dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 }; world.Camera.targetTexture = rt;
            game.Hud.gameObject.SetActive(false); game.Player.enabled = false;
            var breath = Object.FindFirstObjectByType<Breathing>(); breath.enabled = false;
            // Poses worked out from the same code: breath number, share of it, then the lids and ears by hand.
            (string n, Vector3 eye, Vector3 at, int kind, float c, Vector4 lids, Vector4 ears)[] shots =
            {
                ("mouth-0-rest", new Vector3(141f, 1.65f, 22f), new Vector3(134f, 3.0f, 14.5f), 0, 0f, default, default),
                ("mouth-1-in", new Vector3(141f, 1.65f, 22f), new Vector3(134f, 3.0f, 14.5f), 0, 0.225f, default, default),
                ("mouth-2-out", new Vector3(141f, 1.65f, 22f), new Vector3(134f, 3.0f, 14.5f), 0, 0.72f, default, default),
                ("mouth-3-flutter", new Vector3(141f, 1.65f, 22f), new Vector3(134f, 3.0f, 14.5f), 0, 0.85f, default, default),
                ("mouth-4-pressed", new Vector3(141f, 1.65f, 22f), new Vector3(134f, 3.0f, 14.5f), 3, 0.795f, default, default),
                ("mouth-5-smack", new Vector3(141f, 1.65f, 22f), new Vector3(134f, 3.0f, 14.5f), 3, 0.812f, default, default),
                ("mouth-6-sigh", new Vector3(141f, 1.65f, 22f), new Vector3(134f, 3.0f, 14.5f), 7, 0.70f, default, default),
                ("eye-0-rest", new Vector3(119f, 5f, 30f), new Vector3(109.5f, 11.0f, 17f), 0, 0f, default, default),
                ("eye-1-left", new Vector3(119f, 5f, 30f), new Vector3(109.5f, 11.0f, 17f), 0, 0f, new Vector4(-1.1f, 0f, 0f, 0f), default),
                ("eye-2-right", new Vector3(119f, 5f, 30f), new Vector3(109.5f, 11.0f, 17f), 0, 0f, new Vector4(1.1f, 0f, 0f, 0f), default),
                ("eye-3-twitch", new Vector3(119f, 5f, 30f), new Vector3(109.5f, 11.0f, 17f), 0, 0f, new Vector4(0.3f, 0.24f, 0f, 0.24f), default),
                ("ear-0-rest", new Vector3(118f, 1.65f, 44f), new Vector3(106f, 9f, 14f), 0, 0f, default, default),
                ("ear-1-up", new Vector3(118f, 1.65f, 44f), new Vector3(106f, 9f, 14f), 0, 0f, default, new Vector4(0.20f, 0f, -0.08f, 0f)),
                ("ear-2-flop", new Vector3(118f, 1.65f, 44f), new Vector3(106f, 9f, 14f), 0, 0f, default, new Vector4(-0.07f, 0f, 0.05f, 0f)),
                ("right-0-rest", new Vector3(140f, 1.65f, -14f), new Vector3(108f, 11f, -4f), 0, 0f, default, default),
                ("right-1-up", new Vector3(140f, 1.65f, -14f), new Vector3(108f, 11f, -4f), 0, 0f, default, new Vector4(0f, 0.26f, 0f, -0.10f)),
                ("right-2-flop", new Vector3(140f, 1.65f, -14f), new Vector3(108f, 11f, -4f), 0, 0f, default, new Vector4(0f, -0.09f, 0f, 0.07f)),
            };
            for (int i = 0; i < 20; i++) yield return null;
            var d = new Doze(new System.Random(1));
            foreach (var s in shots)
            {
                float t = (s.kind + s.c) * Breathing.Seconds; Breathing.Set(s.c); d.Step(0f, t, Vector3.one * 500f); d.Lids = s.lids; d.Ears = s.ears; d.Show();
                world.Camera.transform.SetPositionAndRotation(s.eye, Quaternion.LookRotation(s.at - s.eye)); Shoot(s.n);
            }
            // A stretch of real time from where the player often stands: a breath, a smack, a breath, four frames a second.
            d = new Doze(new System.Random(int.TryParse(System.Environment.GetEnvironmentVariable("SEED"), out int seed) ? seed : 3));
            var look = new Vector3(131f, 1.65f, 34f); int k = 0;
            for (float t = 0f; t < 6f * Breathing.Seconds; t += 1f / 30f, k++)
            {
                Breathing.Set(Mathf.Repeat(t / Breathing.Seconds, 1f)); d.Step(1f / 30f, t, look); d.Show();
                world.Camera.transform.SetPositionAndRotation(look, Quaternion.LookRotation(new Vector3(121f, 5.5f, 13f) - look));
                if (k % 8 == 0) Shoot($"seq-{k / 8:000}");
            }
        }

        void Shoot(string name)
        {
            world.Camera.Render();
            var was = RenderTexture.active; RenderTexture.active = rt;
            var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, W, H), 0, 0); tex.Apply(); RenderTexture.active = was;
            File.WriteAllBytes(Path.Combine(Dir, name + ".jpg"), tex.EncodeToJPG(90)); Object.Destroy(tex);
        }
    }
}

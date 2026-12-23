using System.Collections;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>Pictures of moments that only happen in play, as on an iPhone 15 Pro: the dogs on their rounds and the ending. Needs a screen and $SHOTS_DIR.</summary>
    public class MomentsProbe
    {
        const int W = 2556, H = 1179;
        static string Dir => System.Environment.GetEnvironmentVariable("SHOTS_DIR");
        WorldBuilder world; Game game; RenderTexture rt;

        [UnitySetUp]
        public IEnumerator Begin()
        {
            if (string.IsNullOrEmpty(Dir) || SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            Time.captureDeltaTime = 1f / 30f; LogAssert.ignoreFailingMessages = true;
            world = WorldBuilder.Build(); game = Game.Start(world); Haptics.Enabled = false; game.Input.Scripted = true;
            rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 }; world.Camera.targetTexture = rt;
            var canvas = game.Hud.GetComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceCamera; canvas.worldCamera = world.Camera; canvas.planeDistance = world.Camera.nearClipPlane * 1.02f;
            yield return null;
        }

        [UnityTearDown]
        public IEnumerator End()
        {
            Time.captureDeltaTime = 0f; Time.timeScale = 1f;
            if (world == null) yield break;
            world.Camera.targetTexture = null; rt.Release();
            Object.Destroy(rt); Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject);
            yield return null;
        }

        void Picture(string name)
        {
            Canvas.ForceUpdateCanvases(); world.Camera.Render();
            var was = RenderTexture.active; RenderTexture.active = rt;
            var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, W, H), 0, 0); tex.Apply();
            RenderTexture.active = was; File.WriteAllBytes(Path.Combine(Dir, name + ".jpg"), tex.EncodeToJPG(88)); Object.Destroy(tex);
        }

        [UnityTest, Explicit, Timeout(600000)]
        public IEnumerator TheDogsOnTheirRounds()
        {
            var s = game.State; s.Baler = true; s.Tool = 4; s.Carry = 2; s.Levels["sheepdog"] = 4; s.Shorn = 200_000;
            game.Player.Place(new Vector3(92f, 0f, 68f), 121f, 4f); // on the grass by the fore leg, looking toward the camp
            for (int f = 0, n = 0; f < 700 && n < 10; f++)
            {
                game.Cutter.Carry = Mathf.Max(game.Cutter.Carry, 900f); // always some wool to fetch
                yield return null;
                if (f > 120 && f % 47 == 0) { Debug.Log($"[moments] {n}: {game.Dogs.Busy} of {game.Dogs.Count} dogs out, {game.Cutter.Carry:F0} wool"); Picture($"28-dogs-{n++}"); }
            }
        }

        [UnityTest, Explicit, Timeout(600000)]
        public IEnumerator TheEnding()
        {
            var s = game.State; s.Baler = true; s.Tool = 7; s.Carry = 3; s.Coins = 1e11;
            foreach (var b in GameState.Buildings) s.TryBuild(b.Id);
            s.AddPlayTime(3 * 3600 + 10 * 60); s.Shorn = GameState.TotalWool;
            var ground = new List<int>();
            for (int p = 1; p < BodyParts.Count; p++) { ground.AddRange(BodyParts.Ground((BodyParts.Part)p)); s.CompletePart(BodyParts.Bit((BodyParts.Part)p), 0); }
            world.Field.MarkBare(ground);
            game.Player.Place(new Vector3(118f, 0f, 56f), 235f, 0f);
            yield return null; yield return null; Picture("29-ending-0-bare");
            s.MarkAllShorn();
            for (int i = 0; i < 300 && !game.Ending.Playing; i++) yield return null;
            Assert.IsTrue(game.Ending.Playing);
            for (int f = 1, n = 1; f < 600 && n <= 10; f++) { yield return null; if (f % 35 == 0) Picture($"29-ending-{n++}"); }
            Assert.IsTrue(game.Ending.CardUp); Picture("29-ending-card");
            game.Ending.KeepLooking(); for (int i = 0; i < 45; i++) yield return null;
            Picture("29-ending-after");
        }
    }
}

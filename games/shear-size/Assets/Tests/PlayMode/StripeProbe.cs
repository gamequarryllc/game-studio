using System.Collections;
using System.IO;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>What a quarter of a minute with a tool does to the fleece, through the player's eyes. Pictures and numbers go to $SHOTS_DIR.</summary>
    public class StripeProbe
    {
        const int W = 1800, H = 830;

        [UnityTest, Explicit, Timeout(600000)]
        public IEnumerator EachToolsWorkInPictures()
        {
            var dir = System.Environment.GetEnvironmentVariable("SHOTS_DIR");
            if (string.IsNullOrEmpty(dir) || SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null) Assert.Ignore("needs a screen and SHOTS_DIR");
            LogAssert.ignoreFailingMessages = true; Time.captureDeltaTime = 1f / 30f; Haptics.Enabled = false;
            var was = ToolCatalog.All[4];
            // The trimmer as it was before the pacing round, then each tool as it is.
            foreach (var (name, tool, def) in new[] { ("trimmer-before", 4, new ToolDef(was.Id, was.Name, was.Cost, was.Kind, 1.6f, 0.5f, 32f)), ("clippers", 3, was), ("trimmer", 4, was), ("mower", 5, was), ("ride-on", 6, was), ("combine", 7, was) })
            {
                ToolCatalog.All[4] = def;
                var world = WorldBuilder.Build(); var game = Game.Start(world); var s = game.State; var rt = new RenderTexture(W, H, 24);
                s.Baler = true; s.Tool = tool; s.Carry = 3; s.Levels["whetstone"] = 6; s.Levels["stitching"] = 5; s.Levels["boots"] = 2;
                var from = new Vector3(34f, 0f, 8f); game.Player.Place(from, 90f, -28f); game.Input.Scripted = true; game.Cutter.AimAssist = false;
                for (int i = 0; i < 60; i++) yield return null;
                double wool = 0; game.Cutter.Snipped += (p, w, l) => wool += w; float far = 0f; var last = game.Player.Feet;
                void Take(string what)
                {
                    world.Camera.Render(); RenderTexture.active = rt; var tex = new Texture2D(W, H, TextureFormat.RGB24, false); tex.ReadPixels(new Rect(0, 0, W, H), 0, 0); tex.Apply(); RenderTexture.active = null;
                    File.WriteAllBytes(Path.Combine(dir, $"{name}-{what}.jpg"), tex.EncodeToJPG(90)); Object.Destroy(tex);
                }
                // Up and down beside itself, as anyone mows.
                for (int i = 0; i < 360; i++)
                {
                    int leg = i / 90; float yaw = leg % 2 == 0 ? 90f : 270f; bool turn = i % 90 < 14;
                    game.Player.Yaw = Mathf.MoveTowardsAngle(game.Player.Yaw, turn && leg > 0 ? 0f : yaw, 14f); game.Input.Move = new Vector2(0f, 1f);
                    if (i == 60 || i == 75 || i == 160) { world.Camera.targetTexture = rt; Take("at-work-" + i); world.Camera.targetTexture = null; }
                    yield return null; far += (game.Player.Feet - last).magnitude; last = game.Player.Feet;
                }
                game.Input.Move = Vector2.zero; game.Player.Yaw = 270f; game.Player.Pitch = -25f; Debug.Log($"[stripe] {name}: {wool:F0} wool in 12 s, walked {far:F1} m, bag {game.Cutter.Carry:F0}/{game.Cutter.CarryCap:F0}");
                for (int i = 0; i < 10; i++) yield return null;
                world.Camera.targetTexture = rt; Take("eyes");
                game.Player.enabled = false; foreach (var r in game.Tool.GetComponentsInChildren<Renderer>()) r.enabled = false;
                for (int k = 0; k < 2; k++)
                {
                    var feet = game.Player.Feet; var mid = new Vector3(38f, feet.y, 9f); var eye = k == 0 ? new Vector3(28f, world.Field.SurfaceHeight(28f, 5f) + 2.2f, 5f) : mid + new Vector3(-4f, 14f, -16f);
                    world.Camera.transform.SetPositionAndRotation(eye, Quaternion.LookRotation(mid - eye));
                    for (int i = 0; i < 4; i++) yield return null;
                    Take(k.ToString());
                }
                world.Camera.targetTexture = null; Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject); yield return null; yield return null;
            }
        }

        ToolDef trimmer;
        [SetUp] public void Keep() => trimmer = ToolCatalog.All[4];
        [TearDown] public void PutBack() { ToolCatalog.All[4] = trimmer; Time.captureDeltaTime = 0f; }
    }
}

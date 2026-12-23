using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using NUnit.Framework;
using ShearSize.Boot;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>Whatever a run brings into view has been drawn once while the game loaded, so nothing freezes the frame it first shows in.</summary>
    public class FirstLookTests
    {
        [UnityTest, Timeout(600000)]
        public IEnumerator NothingNewIsLeftForPlay()
        {
            Time.captureDeltaTime = 1f / 20f;
            var world = WorldBuilder.Build(); var game = Game.Start(world); game.Input.Scripted = true; Haptics.Enabled = false;
            var first = FirstLook.Attach(game);
            yield return null; yield return null;
            var stage = world.Camera.transform.Find("FirstLook"); Assert.IsNotNull(stage);
            foreach (var f in stage.GetComponentsInChildren<MeshFilter>()) Assert.IsTrue(f.sharedMesh.vertices.All(v => v == Vector3.zero), "a triangle with no size: nothing to see");
            for (int i = 0; i < 10 && !first.Done; i++) yield return null;
            Assert.IsTrue(first.Done, "a few frames do it"); yield return null;
            Assert.IsNull(world.Camera.transform.Find("FirstLook"), "and it tidies up");

            var missed = new SortedDictionary<string, string>();
            void See()
            {
                foreach (var r in Object.FindObjectsByType<Renderer>(FindObjectsSortMode.None))
                    if (r.enabled) foreach (var m in r.sharedMaterials) { var key = FirstLook.KeyOf(r, m); if (key != null && !first.Ready.Contains(key) && !missed.ContainsKey(key)) missed[key] = $"{r.transform.parent?.name}/{r.name}"; }
            }
            var s = game.State; s.Baler = true;
            // Each tool in hand, on her shoulder, with the camp and its helpers growing.
            game.Player.Place(new Vector3(70f, 0f, 34f), 200f, -10f); world.Field.Follow(game.Player.Feet, immediate: true);
            for (int tool = 0; tool <= 7; tool++)
            {
                s.Tool = tool; s.Carry = 3; s.Pile += 3000;
                foreach (var (id, top) in new[] { ("press", 14), ("truck", 14), ("sheepdog", 4), ("baabot", 8) }) s.Levels[id] = Mathf.CeilToInt(top * tool / 7f);
                for (int i = 0; i < 100; i++)
                {
                    game.Input.Move = new Vector2(0f, i % 20 < 10 ? 1f : 0f); game.Input.Look = new Vector2(0.3f, 0f); s.Pile += 20;
                    yield return null; if (i % 5 == 0) See();
                }
            }
            game.Leftovers.Shed(BodyParts.Part.LeftShoulder); // the big locks
            for (int i = 0; i < 60; i++) { yield return null; if (i % 3 == 0) See(); }

            Time.captureDeltaTime = 0f;
            Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject); yield return null;
            Assert.IsEmpty(missed, "drawn first in play:\n" + string.Join("\n", missed.Select(m => $"{m.Value}: {m.Key}")));
        }
    }
}

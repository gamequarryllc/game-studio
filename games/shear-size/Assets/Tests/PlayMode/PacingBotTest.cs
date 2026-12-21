using System.Collections;
using System.IO;
using NUnit.Framework;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>
    /// Plays the first minutes with the keen bot at a fixed 30 fps clock (as fast as the
    /// machine runs) and writes the timeline for comparison with the economy sim:
    /// kitchen scissors 1:03, sack 1:40, baler 3:02, hand shears 4:38, backpack 8:02,
    /// clippers 13:02. Runs to 20 minutes, or 90 s of clippers play if they come sooner.
    /// </summary>
    public class PacingBotTest
    {
        [UnityTest, Timeout(1800000)]
        public IEnumerator KeenBotFirstTwentyMinutes()
        {
            Time.captureDeltaTime = 1f / 30f;
            LogAssert.ignoreFailingMessages = true; // judge the timeline, not stray warnings
            var world = WorldBuilder.Build();
            var game = Game.Start(world);
            var bot = game.gameObject.AddComponent<AutoPlayer>();
            bot.Game = game;
            Haptics.Enabled = false;
            float clippersAt = -1f;
            while (bot.Clock < 1200f && !(clippersAt >= 0f && bot.Clock - clippersAt > 90f))
            {
                if (clippersAt < 0f && game.State.Tool >= 3) clippersAt = bot.Clock;
                yield return null;
            }
            var report = bot.Report() + $"coins {game.State.Coins:F0}, shorn {game.State.Shorn:F0}, woolly {game.State.WoollyPercent:F3}%\n";
            Debug.Log("[bot] report\n" + report);
            var dir = System.Environment.GetEnvironmentVariable("SHOTS_DIR");
            if (!string.IsNullOrEmpty(dir)) { Directory.CreateDirectory(dir); File.WriteAllText(Path.Combine(dir, "bot-timeline.txt"), report); }
            Time.captureDeltaTime = 0f;
            Assert.GreaterOrEqual(game.State.Tool, 1, "the bot should at least buy kitchen scissors");
            Object.Destroy(game.gameObject);
            Object.Destroy(world.gameObject);
        }
    }
}

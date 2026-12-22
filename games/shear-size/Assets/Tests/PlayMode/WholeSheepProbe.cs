using System.Collections;
using System.IO;
using System.Text;
using NUnit.Framework;
using ShearSize.Economy;
using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>
    /// The keen bot plays one whole sheep: hours of play at a fixed 30 fps clock, as fast as the machine
    /// runs. Long, so only when asked for by name. The timeline goes to $SHOTS_DIR/sheep-*.txt.
    /// </summary>
    public class WholeSheepProbe
    {
        const float Longest = 8f * 3600f;

        [UnityTest, Explicit, Timeout(14400000)]
        public IEnumerator BareFirstThenTheSweater() => Play("bare-first", true);

        [UnityTest, Explicit, Timeout(14400000)]
        public IEnumerator SweaterFirstThenKeepLooking() => Play("sweater-first", false);

        static string At(float t) => $"{(int)t / 3600}:{(int)t / 60 % 60:00}:{(int)t % 60:00}";

        IEnumerator Play(string name, bool bareFirst)
        {
            Time.captureDeltaTime = 1f / 30f;
            LogAssert.ignoreFailingMessages = true; // counted below instead
            var log = new StringBuilder(); int errors = 0, stuck = 0; string firstError = null;
            var dir = System.Environment.GetEnvironmentVariable("SHOTS_DIR");
            void Say(string what)
            {
                log.AppendLine(what); Debug.Log("[sheep] " + what);
                if (!string.IsNullOrEmpty(dir)) File.AppendAllText(Path.Combine(dir, "sheep-" + name + ".txt"), what + "\n");
            }
            void Heard(string text, string trace, LogType type) { if (type == LogType.Exception || type == LogType.Error) { errors++; firstError ??= text + "\n" + trace; } }
            Application.logMessageReceived += Heard;

            var world = WorldBuilder.Build();
            var game = Game.Start(world);
            var s = game.State;
            Haptics.Enabled = false;
            var bot = game.gameObject.AddComponent<AutoPlayer>();
            bot.Game = game; bot.WholeSheep = true; bot.HoldLastPiece = bareFirst;
            float tuftAt = -1f, bareAt = -1f, cardAt = -1f; Vector3 tuft = default;
            game.Parts.Completed += (part, c) => Say($"{At(bot.Clock)} {BodyParts.Name(part)} shorn");
            game.Leftovers.OneTuftLeft += p => { tuftAt = bot.Clock; tuft = p; Say($"{At(bot.Clock)} one last tuft at {p}, player {(p - game.Player.Feet).magnitude:F0} m away, {s.LastTuftWool / 100.0:F1} wool"); };
            game.Leftovers.AllShorn += () => { bareAt = bot.Clock; Say($"{At(bot.Clock)} the whole sheep is shorn"); };

            float nextLine = 0f, moved = 0f, worst = 0f; double shornThen = 0, cut = 0; game.Cutter.Snipped += (p, w, l) => cut += w; int marks = 0, tool = 0;
            float wall = Time.realtimeSinceStartup, frame = wall;
            while (bot.Clock < Longest)
            {
                yield return null;
                float now = Time.realtimeSinceStartup; worst = Mathf.Max(worst, now - frame); frame = now;
                for (; marks < bot.Milestones.Count; marks++) Say($"{At(bot.Milestones[marks].at)} bought {bot.Milestones[marks].what}");
                if (bareAt >= 0f && bareFirst) bot.HoldLastPiece = false;
                if (game.Ending.CardUp)
                {
                    cardAt = bot.Clock;
                    Say($"{At(bot.Clock)} the ending's card is up; {s.WoollyPercent:F1}% woolly, play time {s.PlaySeconds} s");
                    if (bareFirst) break;
                    game.Ending.KeepLooking();
                    yield return null;
                    Say($"kept looking: player rides {game.Player.Riding}, on the knit {game.Player.Cover != null}");
                }
                if (!bareFirst && (bareAt >= 0f || (cardAt >= 0f && bot.Clock > cardAt + 3600f))) break;
                // Two minutes with next to nothing cut by the player's own tool: say where.
                if (cut > shornThen + 5.0 || game.Ending.Playing) { shornThen = cut; moved = bot.Clock; }
                if (bot.Clock - moved > 120f && bareAt < 0f)
                {
                    stuck++; moved = bot.Clock; shornThen = cut;
                    Say($"{At(bot.Clock)} NOTHING CUT for 2 min: {bot.Now}");
                    if (stuck > 40) break;
                }
                if (bot.Clock >= nextLine)
                {
                    nextLine += 300f;
                    var parts = new StringBuilder();
                    for (int p = 1; p < BodyParts.Count; p++) parts.Append($" {BodyParts.Name((BodyParts.Part)p)} {100f * game.Parts.Fraction((BodyParts.Part)p):F0}");
                    Say($"{At(bot.Clock)} woolly {s.WoollyPercent:F2}% shorn {s.Shorn:F0} coins {s.Coins:F0} pile {s.Pile:F0} tool {s.Tool} bots {s.Level("baabot")} | {bot.Now} |{parts} | wall {now - wall:F0} s, worst frame {worst * 1000f:F0} ms, errors {errors}");
                    worst = 0f;
                }
            }
            Say($"END {At(bot.Clock)}: tuft at {At(tuftAt)}, bare at {At(bareAt)}, card at {At(cardAt)}, could finish at {At(bot.CouldFinishAt)}; woolly {s.WoollyPercent:F2}%, stuck {stuck}, errors {errors} {firstError}");
            Say(bot.Report());
            if (bareFirst && cardAt >= 0f)
            {
                game.NewGamePlus();
                for (int i = 0; i < 60; i++) yield return null;
                Say($"new sheep: runs {s.Runs}, woolly {s.WoollyPercent:F1}%, last tuft {s.LastTuft}, all shorn {s.AllShorn}, ending playing {game.Ending.Playing}");
                Assert.AreEqual(1, s.Runs); Assert.Greater(s.WoollyPercent, 99.0); Assert.IsFalse(s.AllShorn);
            }
            Application.logMessageReceived -= Heard;
            Time.captureDeltaTime = 0f;
            Assert.AreEqual(0, errors, firstError);
            Assert.GreaterOrEqual(cardAt, 0f, "the ending's card");
            Assert.GreaterOrEqual(bareAt, 0f, "the whole sheep shorn");
            Object.Destroy(game.gameObject); Object.Destroy(world.gameObject);
        }
    }
}

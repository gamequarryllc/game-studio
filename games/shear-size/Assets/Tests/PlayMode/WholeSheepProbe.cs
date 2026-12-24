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
        public IEnumerator FromTheFirstSnipToTheSweater() => Play("whole");

        /// <summary>The same by a player who dawdles, wanders, forgets the shop and steers loosely: the pacing to aim for is 3 to 4 hours.</summary>
        [UnityTest, Explicit, Timeout(14400000)]
        public IEnumerator AsAPersonPlaysIt() => Play("person", true);

        /// <summary>
        /// How fast the late game shears, without the hours before it: the combine and twelve bots on a full
        /// fleece for two and a half minutes. $LATE lists what to try: combine rate, width, bite, bot blades level; next one after a ';'.
        /// </summary>
        [UnityTest, Explicit, Timeout(3600000)]
        public IEnumerator TheLateGamesRate()
        {
            LogAssert.ignoreFailingMessages = true;
            var list = System.Environment.GetEnvironmentVariable("LATE") ?? "480,6,1,10";
            const float Span = 150f; var was = ToolCatalog.All[7];
            foreach (var one in list.Split(';'))
            {
                var v = System.Array.ConvertAll(one.Split(','), x => float.Parse(x, System.Globalization.CultureInfo.InvariantCulture));
                ToolCatalog.All[7] = new ToolDef(was.Id, was.Name, was.Cost, was.Kind, v[1], v[2], v[0], was.Hopper);
                Time.captureDeltaTime = 1f / 30f;
                var world = WorldBuilder.Build(); var game = Game.Start(world); var s = game.State; Haptics.Enabled = false;
                s.Baler = true; s.Tool = 7; s.Carry = 3; s.Coins = 0;
                foreach (var (id, l) in new[] { ("whetstone", 25), ("stitching", 15), ("boots", 10), ("press", 16), ("truck", 16), ("sheepdog", 4), ("saddlebags", 10), ("baabot", 11), ("botblades", (int)v[3]) }) s.Levels[id] = l;
                foreach (var b in GameState.Buildings) s.Levels["b:" + b.Id] = 1;
                var bot = game.gameObject.AddComponent<AutoPlayer>(); bot.Game = game; bot.WholeSheep = true;
                double hand = 0; game.Cutter.Snipped += (p, w, l) => hand += w; int cutting = 0, full = 0, frames = 0, working = 0; double speed = 0;
                game.Player.Place(new Vector3(20f, 0f, 20f), 90f, 0f);
                for (; bot.Clock < Span; frames++)
                {
                    var from = game.Player.Feet; yield return null;
                    if (game.Cutter.Cutting) { cutting++; speed += (game.Player.Feet - from).magnitude * 30f; }
                    if (game.Cutter.Full) full++; working += game.Bots.Working;
                }
                Debug.Log($"[late] {one}: {s.Shorn / Span:F0} wool/s, by hand {hand / Span:F0} of {v[0] * s.CutRateMultiplier:F0}, bots {(s.Shorn - hand) / Span:F0} of {s.BotWoolPerSecond:F0} ({working / (float)frames:F1} at work); cutting {100 * cutting / frames}% at {speed / Mathf.Max(1, cutting):F1} m/s, bag full {100 * full / frames}%");
                Object.Destroy(game.Hud.gameObject); Object.Destroy(game.gameObject); Object.Destroy(world.gameObject); yield return null; yield return null;
            }
            ToolCatalog.All[7] = was; Time.captureDeltaTime = 0f;
        }

        static string At(float t) => $"{(int)t / 3600}:{(int)t / 60 % 60:00}:{(int)t % 60:00}";

        IEnumerator Play(string name, bool human = false)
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

            // $TOOLS tries other numbers without a build: "index,price,rate,width,bite,hopper" with a ';' between tools.
            var asBuilt = (ToolDef[])ToolCatalog.All.Clone();
            foreach (var one in (System.Environment.GetEnvironmentVariable("TOOLS") ?? "").Split(new[] { ';' }, System.StringSplitOptions.RemoveEmptyEntries))
            {
                var v = System.Array.ConvertAll(one.Split(','), x => double.Parse(x, System.Globalization.CultureInfo.InvariantCulture)); var d = ToolCatalog.All[(int)v[0]];
                ToolCatalog.All[(int)v[0]] = new ToolDef(d.Id, d.Name, v[1], d.Kind, (float)v[3], (float)v[4], (float)v[2], (int)v[5]);
            }
            var world = WorldBuilder.Build();
            var game = Game.Start(world);
            var s = game.State;
            Haptics.Enabled = false;
            var bot = game.gameObject.AddComponent<AutoPlayer>();
            bot.Game = game; bot.WholeSheep = true; bot.Human = human;
            float tuftAt = -1f, bareAt = -1f, cardAt = -1f; Vector3 tuft = default;
            game.Parts.Completed += (part, c) => Say($"{At(bot.Clock)} {BodyParts.Name(part)} shorn");
            game.Leftovers.OneTuftLeft += p => { tuftAt = bot.Clock; tuft = p; Say($"{At(bot.Clock)} one last tuft at {p}, player {(p - game.Player.Feet).magnitude:F0} m away, {s.LastTuftWool / 100.0:F1} wool"); };
            game.Leftovers.AllShorn += () => { bareAt = bot.Clock; Say($"{At(bot.Clock)} the whole sheep is shorn"); };

            float nextLine = 0f, moved = 0f, worst = 0f; double shornThen = 0, cut = 0; game.Cutter.Snipped += (p, w, l) => cut += w; int marks = 0, tool = 0;
            // Each tool's time in the hand: how much of her went, a minute, over all of it and while the blades were in wool.
            int held = s.Tool; float since = 0f, inWool = 0f, lastClock = 0f; double shornAt = 0, handAt = 0;
            void Era()
            {
                double share = 100.0 / GameState.TotalWool, min = (bot.Clock - since) / 60.0, hand = (cut - handAt) * share, all = (s.Shorn - shornAt) * share;
                Say($"ERA {ToolCatalog.All[held].Name}: {At(since)} to {At(bot.Clock)}, {min:F1} min, {all:F2}% of her ({hand:F2}% by hand); {all / min:F2}%/min, by hand while cutting {hand / Mathf.Max(0.01f, inWool / 60f):F2}%/min, cutting {100f * inWool / Mathf.Max(1f, bot.Clock - since):F0}% of the time");
                held = s.Tool; since = bot.Clock; inWool = 0f; shornAt = s.Shorn; handAt = cut;
            }
            float wall = Time.realtimeSinceStartup, frame = wall;
            while (bot.Clock < Longest)
            {
                yield return null;
                if (game.Cutter.Cutting) inWool += bot.Clock - lastClock;
                lastClock = bot.Clock; if (s.Tool != held) Era();
                float now = Time.realtimeSinceStartup; worst = Mathf.Max(worst, now - frame); frame = now;
                for (; marks < bot.Milestones.Count; marks++) Say($"{At(bot.Milestones[marks].at)} bought {bot.Milestones[marks].what}");
                if (game.Ending.CardUp)
                {
                    cardAt = bot.Clock;
                    Say($"{At(bot.Clock)} the ending's card is up; {s.WoollyPercent:F1}% woolly, play time {s.PlaySeconds} s");
                    break;
                }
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
            Era();
            Say($"END {At(bot.Clock)}: tuft at {At(tuftAt)}, bare at {At(bareAt)}, card at {At(cardAt)}; woolly {s.WoollyPercent:F2}%, stuck {stuck}, errors {errors} {firstError}");
            Say(bot.Report());
            if (cardAt >= 0f)
            {
                game.NewGamePlus();
                for (int i = 0; i < 60; i++) yield return null;
                Say($"new sheep: runs {s.Runs}, woolly {s.WoollyPercent:F1}%, last tuft {s.LastTuft}, all shorn {s.AllShorn}, ending playing {game.Ending.Playing}");
                Assert.AreEqual(1, s.Runs); Assert.Greater(s.WoollyPercent, 99.0); Assert.IsFalse(s.AllShorn);
            }
            asBuilt.CopyTo(ToolCatalog.All, 0);
            Application.logMessageReceived -= Heard;
            Time.captureDeltaTime = 0f;
            Assert.AreEqual(0, errors, firstError);
            Assert.GreaterOrEqual(cardAt, 0f, "the ending's card");
            Assert.GreaterOrEqual(bareAt, 0f, "the whole sheep shorn");
            Object.Destroy(game.gameObject); Object.Destroy(world.gameObject);
        }
    }
}

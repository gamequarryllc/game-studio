using System.Collections;
using NUnit.Framework;
using ShearSize.Play;
using UnityEngine;
using UnityEngine.TestTools;

namespace ShearSize.Tests
{
    /// <summary>The band starts by itself, plays on in the pause menu, and obeys the two switches.</summary>
    public class MusicProbe
    {
        GameObject go;
        float volume;

        [SetUp]
        public void Begin()
        {
            volume = AudioListener.volume; AudioListener.volume = 1f; Music.On = true;
            go = new GameObject("MusicProbe", typeof(AudioListener));
        }

        [TearDown]
        public void End() { Object.Destroy(go); Time.timeScale = 1f; Music.On = true; AudioListener.volume = volume; }

        static IEnumerator Until(System.Func<bool> done, float seconds, string what)
        {
            for (float t0 = Time.realtimeSinceStartup; !done();)
            {
                Assert.Less(Time.realtimeSinceStartup - t0, seconds, what);
                yield return null;
            }
        }

        [UnityTest, Timeout(60000)]
        public IEnumerator TheBandPlaysAndTheSwitchesWork()
        {
            var music = go.AddComponent<Music>();
            // On a machine with no sound device Unity's audio clock runs a thousand times too fast, and
            // a tune is over within a frame. Looped, it plays until something here stops it.
            music.GetComponents<AudioSource>()[0].loop = true;
            yield return Until(() => music.Playing, 8f, "the first tune starts soon");
            string first = music.Tune;
            Time.timeScale = 0f;
            yield return new WaitForSecondsRealtime(1f);
            Assert.AreEqual(first, music.Tune, "the pause menu does not stop it");

            Music.On = false;
            yield return Until(() => !music.Playing, 2f, "MUSIC off fades it out");
            yield return new WaitForSecondsRealtime(2f);
            Assert.IsFalse(music.Playing, "and it stays off");
            Music.On = true;
            yield return Until(() => music.Playing, 4f, "MUSIC on is answered at once, even in the pause menu");
            Assert.AreNotEqual(first, music.Tune, "with another tune");

            AudioListener.volume = 0f;
            yield return Until(() => !music.Playing, 2f, "SOUND off stops it as well");
            Debug.Log($"[probe] {first}, then another; both switches work");
        }
    }
}

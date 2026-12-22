using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using NUnit.Framework;
using ShearSize.Play;
using UnityEditor;
using UnityEngine;

namespace ShearSize.Tests
{
    /// <summary>
    /// The tunes and pasture sounds as they ship: there, clean at both ends, never clipped, and
    /// quieter than the shears. The scores themselves are checked by tools/audio/check.py.
    /// </summary>
    public class MusicTests
    {
        const string Dir = "Assets/Resources/Audio/", Copy = "Assets/MusicTestCopy.ogg";
        static IEnumerable<string> All => Music.Tunes.Concat(Music.Breezes).Concat(Music.Birds).Append("snore");

        static float Db(double x) => (float)(20 * Math.Log10(Math.Max(1e-9, x)));

        /// <summary>The samples of a file with its own import settings, only unpacked so that they can be read.</summary>
        static float[] Samples(string name, out AudioClip clip)
        {
            AssetDatabase.DeleteAsset(Copy);
            Assert.IsTrue(AssetDatabase.CopyAsset(Dir + name + ".ogg", Copy), name);
            var im = (AudioImporter)AssetImporter.GetAtPath(Copy);
            var s = im.defaultSampleSettings; s.loadType = AudioClipLoadType.DecompressOnLoad; s.preloadAudioData = true;
            im.defaultSampleSettings = s; im.loadInBackground = false; im.SaveAndReimport();
            clip = AssetDatabase.LoadAssetAtPath<AudioClip>(Copy);
            clip.LoadAudioData();
            var d = new float[clip.samples * clip.channels];
            Assert.IsTrue(clip.GetData(d, 0), name);
            return d;
        }

        /// <summary>Loudness (RMS) of the loudest stretch of so many seconds.</summary>
        static double Loudest(float[] d, int perSecond, float seconds)
        {
            int w = Math.Min(d.Length, (int)(perSecond * seconds)); double sum = 0, best = 0;
            for (int i = 0; i < d.Length; i++)
            {
                sum += d[i] * (double)d[i];
                if (i >= w) sum -= d[i - w] * (double)d[i - w];
                best = Math.Max(best, sum);
            }
            return Math.Sqrt(best / w);
        }

        [TearDown] public void Tidy() => AssetDatabase.DeleteAsset(Copy);

        [Test]
        public void EverySoundIsThereAndLoadsWithoutAHitch()
        {
            foreach (var name in All)
            {
                var clip = Resources.Load<AudioClip>("Audio/" + name);
                Assert.IsNotNull(clip, name);
                Assert.AreEqual(AudioClipLoadType.CompressedInMemory, clip.loadType, name);
                Assert.IsTrue(clip.loadInBackground && !clip.preloadAudioData, name + " loads off the main thread");
            }
            Assert.GreaterOrEqual(Music.Tunes.Length, 3);
            foreach (var name in Music.Tunes)
                Assert.That(Resources.Load<AudioClip>("Audio/" + name).length, Is.InRange(60f, 95f), name);
            long bytes = All.Sum(n => new System.IO.FileInfo(Dir + n + ".ogg").Length);
            Assert.Less(bytes, 4_000_000, "small enough for the repository");
        }

        [Test]
        public void NothingClipsAndEverythingStartsAndEndsInSilence()
        {
            foreach (var name in All)
            {
                var d = Samples(name, out var clip);
                float peak = 0f; double sum = 0;
                foreach (var x in d) { peak = Mathf.Max(peak, Mathf.Abs(x)); sum += x; }
                Assert.LessOrEqual(Db(peak), -1f, name + " peak");
                Assert.Greater(Db(peak), -30f, name + " is not silent");
                Assert.Less(Db(Math.Abs(sum / d.Length)), -60f, name + " has no steady offset");
                int edge = clip.frequency * clip.channels / 1000; // a millisecond
                Assert.Less(Db(d.Take(edge).Max(x => Mathf.Abs(x))), -50f, name + " starts at nothing");
                Assert.Less(Db(d.Skip(d.Length - 5 * edge).Max(x => Mathf.Abs(x))), -50f, name + " ends at nothing");
            }
        }

        [Test]
        public void TheShearsAreAlwaysLouderThanTheBandAndTheBreezeIsBarelyThere()
        {
            var snore = ShearSize.World.Breathing.Snore;
            var go = new GameObject("MusicTest");
            try
            {
                var kit = SoundKit.Create(go.transform);
                var clips = (Dictionary<string, AudioClip[]>)typeof(SoundKit).GetField("clips", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(kit);
                double softest = double.MaxValue;
                foreach (var tool in new[] { "nail", "kitchen", "shears" })
                    foreach (var c in clips[tool])
                    {
                        var d = new float[c.samples]; c.GetData(d, 0);
                        softest = Math.Min(softest, Loudest(d, c.frequency, 0.05f) * SoundKit.SnipLevel);
                    }
                foreach (var name in Music.Tunes)
                {
                    var d = Samples(name, out var c);
                    double whole = Math.Sqrt(d.Sum(x => x * (double)x) / d.Length) * Music.Level, most = Loudest(d, c.frequency * c.channels, 0.4f) * Music.Level;
                    Debug.Log($"[music] {name} {c.length:F0} s, {Db(whole):F1} dB, loudest 0.4 s {Db(most):F1}, softest snip {Db(softest):F1}");
                    Assert.Less(Db(whole), Db(softest) - 8f, name); Assert.Less(Db(most), Db(softest) - 3f, name + " at its loudest");
                }
                {
                    // The snore: under the shears even at her nose, under the band from the camp, but a phone can play it.
                    var d = Samples("snore", out var c); float length = c.length; double most = Loudest(d, c.frequency * c.channels, 0.4f) * SoundKit.SnoreLevel, sum = 0, mid = 0; float hp = 0f, was = 0f, lp = 0f, k = 1f / (1f + 2f * Mathf.PI * 250f / c.frequency), a = 1f - Mathf.Exp(-2f * Mathf.PI * 1200f / c.frequency);
                    foreach (float x in d) { hp = k * (hp + x - was); was = x; lp += a * (hp - lp); sum += x * (double)x; mid += lp * (double)lp; }
                    double camp = most * ShearSize.World.Breathing.Heard(40f);
                    Debug.Log($"[snore] {length:F1} s, loudest 0.4 s at her nose {Db(most):F1} dB, at the camp {Db(camp):F1}, softest snip {Db(softest):F1}, band {Db(Math.Sqrt(Samples(Music.Tunes[0], out _).Average(x => x * (double)x)) * Music.Level):F1}, {mid / sum:P0} of it from 250 to 1200 Hz");
                    Assert.Less(Db(most), Db(softest) - 1f, "snore"); Assert.Greater(Db(most), Db(softest) - 12f, "it can be heard"); Assert.Less(Db(camp), Db(softest) - 14f, "from the camp");
                    Assert.Greater(mid / sum, 0.3, "a phone's speaker plays nothing much under 250 Hz");
                    Assert.AreEqual(ShearSize.World.Doze.Kinds.Length * ShearSize.World.Breathing.Seconds, length, 0.03f, "the face keeps time with it");
                }
                foreach (var name in Music.Breezes)
                {
                    var d = Samples(name, out var c);
                    Assert.Less(Db(Loudest(d, c.frequency * c.channels, 0.4f) * Music.BreezeLevel), -36f, name);
                }
            }
            finally { UnityEngine.Object.DestroyImmediate(go); ShearSize.World.Breathing.Snore = snore; }
        }

        [Test]
        public void NoTuneComesTwiceRunningAndNoneIsForgotten()
        {
            for (int seed = 0; seed < 200; seed++)
            {
                int last = seed % 5;
                var s = new Music.Shuffle(5, new System.Random(seed), last);
                for (int round = 0; round < 6; round++)
                {
                    var seen = new HashSet<int>();
                    for (int i = 0; i < 5; i++) { int n = s.Next(); Assert.AreNotEqual(last, n); seen.Add(last = n); }
                    Assert.AreEqual(5, seen.Count, "all five before any comes back");
                }
            }
        }
    }
}

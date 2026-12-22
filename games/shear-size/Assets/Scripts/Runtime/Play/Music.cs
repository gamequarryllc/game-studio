using System;
using System.Collections;
using System.Runtime.InteropServices;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// The band in the pasture: one of our own tunes, then 10 to 25 seconds of nothing but a puff of
    /// breeze and a far bird, then another tune. Everything is written and rendered by
    /// tools/audio (scores.py is the sheet music) into Resources/Audio. It keeps on in the pause menu.
    /// </summary>
    public sealed class Music : MonoBehaviour
    {
        public static readonly string[] Tunes = { "music_lane", "music_lambs", "music_shadows", "music_hay", "music_robin" };
        public static readonly string[] Breezes = { "breeze_1", "breeze_2", "breeze_3", "breeze_4" };
        public static readonly string[] Birds = { "far_blackbird_1", "far_pigeon", "far_blackbird_2", "far_lamb", "far_blackbird_3" };

        // The tunes are -18 LUFS in the file, so this puts them near -25: about 10 dB under a snip.
        // Breezes and birds are -24 at their loudest and end up near -38, there only if you listen.
        public const float Level = 0.45f, BreezeLevel = 0.2f, BirdLevel = 0.22f;
        /// <summary>What is left of the music while the player is busy cutting (-2.6 dB).</summary>
        public const float Ducked = 0.74f;
        public const float ShortestRest = 10f, LongestRest = 25f;

        /// <summary>The MUSIC row in the settings. The breeze and the birds belong to SOUND.</summary>
        public static bool On = true;

#if UNITY_IOS && !UNITY_EDITOR
        [DllImport("__Internal")] static extern bool ShearAudio_OthersPlaying();
#else
        static bool ShearAudio_OthersPlaying() => false;
#endif

        readonly System.Random rng = new System.Random();
        Shuffle tunes, breezes, birds;
        AudioSource band, wind, bird;
        AudioClip[] breezeClips, birdClips;
        float rest = 2.5f, breezeIn = 6f, birdIn = 30f, fade = 1f, duck, cutting, look;
        bool loading, othersPlaying;

        public bool Playing => band != null && band.isPlaying;
        public string Tune => Playing ? band.clip.name : null;
        bool Wanted => On && !othersPlaying && AudioListener.volume > 0f;

        void Awake()
        {
            band = Source(); wind = Source(); bird = Source();
            // Not the tune that was on when the game was last closed, either.
            tunes = new Shuffle(Tunes.Length, rng, PlayerPrefs.GetInt("music.last", -1));
            breezes = new Shuffle(Breezes.Length, rng); birds = new Shuffle(Birds.Length, rng);
            breezeClips = new AudioClip[Breezes.Length]; birdClips = new AudioClip[Birds.Length];
        }

        AudioSource Source()
        {
            var s = gameObject.AddComponent<AudioSource>();
            s.playOnAwake = false; s.spatialBlend = 0f;
            return s;
        }

        /// <summary>Wool is coming off: the band leans back a little until the shears rest.</summary>
        public void Cutting() => cutting = 0.8f;

        // Real time, not game time: the pause menu stops the clock but not the band.
        void Update() => Step(Mathf.Min(0.1f, Time.unscaledDeltaTime));

        void Step(float dt)
        {
            look -= dt;
            if (look <= 0f) { look = 2f; othersPlaying = ShearAudio_OthersPlaying(); }

            cutting -= dt;
            duck = Mathf.MoveTowards(duck, cutting > 0f ? 1f : 0f, dt / (cutting > 0f ? 2f : 4f));
            fade = Mathf.MoveTowards(fade, Wanted ? 1f : 0f, dt / 0.8f);
            band.volume = Level * fade * fade * Mathf.Lerp(1f, Ducked, Mathf.SmoothStep(0f, 1f, duck));

            if (band.isPlaying)
            {
                if (fade <= 0f) { Leave(); rest = 0.8f; } // so that switching MUSIC on is answered at once
            }
            else if (band.clip != null) // the tune came to its own end
            {
                Leave();
                rest = Range(ShortestRest, LongestRest); birdIn = Range(2f, 7f);
            }
            else if (!loading && Wanted)
            {
                rest -= dt;
                if (rest <= 0f && !bird.isPlaying) StartCoroutine(Begin(tunes.Next()));
            }

            breezeIn -= dt;
            if (breezeIn <= 0f) breezeIn = Now(wind, Breezes, breezeClips, breezes.Next(), BreezeLevel * Range(0.5f, 1f), Range(0.9f, 1.08f)) + Range(8f, 22f);
            // A bird would be out of tune with the band, so it sings only in the rests.
            if (!band.isPlaying) birdIn -= dt;
            if (birdIn <= 0f && !band.isPlaying) birdIn = Now(bird, Birds, birdClips, birds.Next(), BirdLevel * Range(0.6f, 1f), Range(0.95f, 1.04f)) + Range(20f, 60f);
        }

        /// <summary>Loads a tune off the main thread, so nothing hitches, and starts it.</summary>
        IEnumerator Begin(int i)
        {
            loading = true;
            var r = Resources.LoadAsync<AudioClip>("Audio/" + Tunes[i]);
            yield return r;
            var clip = r.asset as AudioClip;
            if (clip != null)
            {
                clip.LoadAudioData();
                while (clip.loadState == AudioDataLoadState.Loading) yield return null;
                if (clip.loadState == AudioDataLoadState.Loaded && Wanted)
                {
                    band.clip = clip; band.volume = 0f; band.Play();
                    PlayerPrefs.SetInt("music.last", i);
                }
                else clip.UnloadAudioData();
            }
            if (band.clip == null) rest = ShortestRest;
            loading = false;
        }

        /// <summary>Lets go of the tune: only the one that plays is ever in memory.</summary>
        void Leave()
        {
            band.Stop();
            if (band.clip != null) band.clip.UnloadAudioData();
            band.clip = null;
        }

        /// <summary>Plays one short sound of the pasture from a slightly different place each time; returns how long it lasts.</summary>
        float Now(AudioSource from, string[] names, AudioClip[] clips, int i, float volume, float pitch)
        {
            if (AudioListener.volume <= 0f) return 0f;
            if (clips[i] == null)
            {
                // Loaded a few seconds before its first turn, again to spare the frame.
                var r = Resources.LoadAsync<AudioClip>("Audio/" + names[i]);
                r.completed += _ => { clips[i] = r.asset as AudioClip; if (clips[i] != null) { clips[i].LoadAudioData(); Play(); } };
                return 12f;
            }
            Play();
            return clips[i].length / pitch;

            void Play()
            {
                if (from == null) return; // the game was left while it loaded
                from.clip = clips[i]; from.volume = volume; from.pitch = pitch; from.panStereo = Range(-0.5f, 0.5f);
                from.Play(); // waits by itself until the data is there
            }
        }

        float Range(float a, float b) => a + (b - a) * (float)rng.NextDouble();

        /// <summary>Deals every number once in a random order, then again, and never one twice running.</summary>
        public sealed class Shuffle
        {
            readonly int[] order; readonly System.Random rng; int at, last;

            public Shuffle(int count, System.Random rng, int last = -1)
            {
                order = new int[count]; this.rng = rng; this.last = last; at = count;
                for (int i = 0; i < count; i++) order[i] = i;
            }

            public int Next()
            {
                if (at >= order.Length)
                {
                    for (int i = order.Length - 1; i > 0; i--) { int j = rng.Next(i + 1); (order[i], order[j]) = (order[j], order[i]); }
                    if (order.Length > 1 && order[0] == last) { int j = 1 + rng.Next(order.Length - 1); (order[0], order[j]) = (order[j], order[0]); }
                    at = 0;
                }
                return last = order[at++];
            }
        }
    }
}

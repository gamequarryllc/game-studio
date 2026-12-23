using System.Collections.Generic;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Every effect is synthesised at start-up (feel spec 4), three variants each, ±4% pitch. The
    /// music, the breeze and the birds are ours too, rendered beforehand by tools/audio: see Music.cs.
    /// </summary>
    public sealed class SoundKit : MonoBehaviour
    {
        const int Rate = 44100;
        readonly Dictionary<string, AudioClip[]> clips = new Dictionary<string, AudioClip[]>();
        readonly List<AudioSource> pool = new List<AudioSource>();
        AudioSource snore, motor;
        Music music;
        float motorHold;
        float streak, sinceSnip = 9f;
        System.Random rng = new System.Random(5);

        public static SoundKit Create(Transform parent)
        {
            var go = new GameObject("Sound");
            go.transform.SetParent(parent, false);
            var k = go.AddComponent<SoundKit>();
            k.Build();
            return k;
        }

        void Build()
        {
            clips["nail"] = Variants(v => Snip(0.05f, 3000f, 6000f, 0.0f, v));
            clips["kitchen"] = Variants(v => Snip(0.11f, 800f, 4000f, 0.15f, v));
            clips["shears"] = Variants(v => Snip(0.26f, 600f, 3500f, 0.6f, v));
            clips["pff"] = Variants(v => Puff(v));
            clips["coin"] = Variants(v => Clink(v));
            clips["shing"] = Variants(v => Snip(0.35f, 2500f, 9000f, 1.0f, v));
            clips["baa"] = Variants(v => Baa(v));
            clips["whistle"] = Variants(v => Whistle(v));
            clips["bark"] = Variants(v => Bark(v));
            clips["beep"] = Variants(v => Beep(v));
            clips["honk"] = Variants(v => Honk(v));
            clips["thump"] = Variants(v => Thump(v));
            clips["clank"] = Variants(v => Clank(v));
            clips["pull"] = Variants(v => Pull(v));
            for (int i = 0; i < 8; i++) { var s = gameObject.AddComponent<AudioSource>(); s.playOnAwake = false; pool.Add(s); }
            music = gameObject.AddComponent<Music>();
            snore = gameObject.AddComponent<AudioSource>();
            snore.clip = Resources.Load<AudioClip>("Audio/snore"); snore.loop = true; snore.playOnAwake = false; snore.volume = 0f;
            if (snore.clip != null) { snore.clip.LoadAudioData(); snore.Play(); } // waits by itself until the data is there
            ShearSize.World.Breathing.Snore = snore;
            motor = gameObject.AddComponent<AudioSource>();
            motor.clip = Motor(); motor.loop = true; motor.volume = 0f; motor.Play();
        }

        AudioClip[] Variants(System.Func<int, AudioClip> make) => new[] { make(0), make(1), make(2) };

        void Update()
        {
            sinceSnip += Time.deltaTime; if (sinceSnip > 1f) streak = 0f;
            Snoring();
            // Clippers: the motor bogs down (pitch drops) and gets louder under load.
            motorHold -= Time.deltaTime;
            bool load = motorHold > 0f;
            if (motor != null)
            {
                motor.volume = Mathf.MoveTowards(motor.volume, load ? 0.55f : 0f, Time.deltaTime * (load ? 4f : 1.5f));
                motor.pitch = Mathf.MoveTowards(motor.pitch, load ? 0.92f : 1.05f, Time.deltaTime * 0.8f);
            }
        }

        /// <summary>As loud as it is near, and from the side where her muzzle is. An effect, so SOUND turns it off and MUSIC does not.</summary>
        void Snoring()
        {
            if (ears == null) { var c = Camera.main; if (c == null) return; ears = c.transform; }
            var to = ShearSize.World.Breathing.Muzzle - ears.position; float far = to.magnitude;
            snore.volume = SnoreLevel * ShearSize.World.Breathing.Heard(far);
            snore.panStereo = 0.55f * Vector3.Dot(ears.right, to / Mathf.Max(far, 0.1f)) * Mathf.Clamp01((far - 2f) / 10f);
        }

        /// <summary>How loud the snore is at her nose.</summary>
        public const float SnoreLevel = 0.4f;
        Transform ears;

        /// <summary>The shepherd's two-note whistle that sends a dog out.</summary>
        public void PlayWhistle() => Play("whistle", 1f, 0.5f);

        /// <summary>A sheepdog has your wool: one short, friendly bark. Never more than one every four seconds.</summary>
        public void PlayBark()
        {
            if (Time.time - lastBark < 4f) return;
            lastBark = Time.time; Play("bark", 1f, 0.32f);
        }
        float lastBark = -9f;

        /// <summary>A "ruff": a buzzing voice that jumps up and drops, with breath in it, through an opening mouth.</summary>
        AudioClip Bark(int variant)
        {
            const float len = 0.17f; int n = (int)(len * Rate); var d = new float[n]; float ph = 0f, b1 = 0f, v1 = 0f, b2 = 0f, v2 = 0f;
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate, u = t / len, f = (330f + 28f * variant) * (1f + 0.55f * Mathf.Sin(Mathf.PI * Mathf.Min(1f, u * 1.5f)) - 0.35f * u);
                ph += f / Rate; ph -= Mathf.Floor(ph);
                float voice = (1f - 2f * ph) * 0.7f + Noise() * 0.35f;
                Ring(ref b1, ref v1, voice, Mathf.Lerp(520f, 950f, Mathf.Sin(Mathf.PI * u)), 0.16f); Ring(ref b2, ref v2, voice, 1900f, 0.14f);
                d[i] = (v1 * 0.7f + v2 * 0.3f) * Mathf.Clamp01(t / 0.008f) * Mathf.Pow(Mathf.Clamp01((len - t) / 0.12f), 1.4f);
            }
            float peak = 0.001f; foreach (float s in d) peak = Mathf.Max(peak, Mathf.Abs(s));
            for (int i = 0; i < n; i++) d[i] *= 0.6f / peak;
            return Make("bark" + variant, d);
        }

        /// <summary>She bleats, deep and pleased, when a part of her is done.</summary>
        public void PlayBaa() => Play("baa", 1f, 0.6f);

        /// <summary>A Baa-bot says hello: three quick notes going up.</summary>
        public void PlayBeep() => Play("beep", 1f, 0.45f);

        /// <summary>The wool lorry's two-tone horn, its engine as it pulls away, and the press coming down. `volume` falls with distance.</summary>
        public void PlayHonk(float volume) { if (volume > 0.02f) Play("honk", 1f, volume); }
        public void PlayPull(float volume) { if (volume > 0.02f) Play("pull", 1f, volume); }
        public void PlayThump(float volume) { if (volume > 0.03f) Play("thump", 1f, 0.55f * volume); }

        public void PlayClank(float volume) { if (volume > 0.03f) Play("clank", 1f, 0.6f * volume); }

        /// <summary>A heavy steel frame set down: a few partials that don't agree, over a dull knock.</summary>
        AudioClip Clank(int variant)
        {
            const float len = 0.9f; int n = (int)(len * Rate); var d = new float[n];
            float[] f = { 212f, 347f, 563f, 911f, 1487f, 2310f }, fade = { 0.30f, 0.24f, 0.20f, 0.13f, 0.08f, 0.05f };
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate, x = Noise() * 0.5f * Mathf.Exp(-t / 0.012f);
                for (int k = 0; k < f.Length; k++) x += Mathf.Sin(2f * Mathf.PI * f[k] * (1f + 0.02f * variant) * t) * Mathf.Exp(-t / fade[k]) * (0.30f - 0.03f * k);
                d[i] = x * 0.7f * Mathf.Clamp01(t / 0.001f) * Mathf.Clamp01((len - t) / 0.08f);
            }
            return Make("clank" + variant, d);
        }

        /// <summary>"Parp-parp": a bulb-less old trumpet horn, two reeds a third apart.</summary>
        AudioClip Honk(int variant)
        {
            const float len = 0.62f; int n = (int)(len * Rate); var d = new float[n]; float a = 0f, b = 0f, lp = 0f, k = Alpha(2600f), f = 311f * (1f + 0.015f * variant);
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate, lt = t < 0.24f ? t : t - 0.27f, hold = t < 0.24f ? 0.2f : 0.33f;
                float env = lt < 0f ? 0f : Mathf.Clamp01(lt / 0.018f) * Mathf.Clamp01((hold - lt) / 0.05f), bend = 1f - 0.05f * Mathf.Exp(-Mathf.Max(0f, lt) / 0.02f);
                a = (a + f * bend / Rate) % 1f; b = (b + f * 1.26f * bend / Rate) % 1f;
                float reed = (a < 0.3f ? 1f : -0.43f) + 0.8f * (b < 0.3f ? 1f : -0.43f);
                lp += k * (reed - lp); d[i] = lp * env * 0.24f;
            }
            return Make("honk" + variant, d);
        }

        /// <summary>A heavy block landing on packed wool: a low knock and a creak of boards.</summary>
        AudioClip Thump(int variant)
        {
            const float len = 0.32f; int n = (int)(len * Rate); var d = new float[n]; float ph = 0f, lp = 0f, k = Alpha(420f);
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate; ph += 2f * Mathf.PI * (58f + 6f * variant + 70f * Mathf.Exp(-t / 0.02f)) / Rate; lp += k * (Noise() - lp);
                d[i] = (Mathf.Sin(ph) * Mathf.Exp(-t / 0.07f) * 0.8f + lp * 1.6f * Mathf.Exp(-t / 0.045f)) * Mathf.Clamp01(t / 0.002f) * Mathf.Clamp01((len - t) / 0.05f);
            }
            return Make("thump" + variant, d);
        }

        /// <summary>An old four-cylinder pulling away: it revs up, drops as the gear changes, and is gone.</summary>
        AudioClip Pull(int variant)
        {
            const float len = 3.2f; int n = (int)(len * Rate); var d = new float[n]; float ph = 0f, lp = 0f, k = Alpha(700f);
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate, f = t < 1.3f ? Mathf.Lerp(24f, 58f, t / 1.3f) : Mathf.Lerp(38f, 66f, (t - 1.3f) / 1.9f);
                ph = (ph + f * (1f + 0.03f * variant) / Rate) % 1f;
                float stroke = Mathf.Exp(-ph * 5f) * Mathf.Sin(ph * 2f * Mathf.PI * 2f); lp += k * (stroke * 1.6f + Noise() * 0.5f * Mathf.Exp(-ph * 4f) - lp);
                d[i] = lp * 0.75f * Mathf.Clamp01(t / 0.08f) * Mathf.Pow(Mathf.Clamp01((len - t) / 2f), 1.3f);
            }
            return Make("pull" + variant, d);
        }

        AudioClip Beep(int variant)
        {
            float[] notes = { 784f, 988f, 1319f }; const float Each = 0.095f; float len = Each * 3f + 0.12f, ph = 0f;
            int n = (int)(len * Rate); var d = new float[n];
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate; int k = Mathf.Min(2, (int)(t / Each)); float lt = t - k * Each, hold = k == 2 ? Each + 0.12f : Each;
                ph += 2f * Mathf.PI * notes[k] * (1f + 0.02f * variant) / Rate;
                float env = Mathf.Clamp01(lt / 0.006f) * Mathf.Clamp01((hold - lt) / 0.03f) * Mathf.Exp(-lt / 0.13f);
                d[i] = (Mathf.Sin(ph) + 0.28f * Mathf.Sin(2f * ph) + 0.12f * Mathf.Sin(3f * ph)) * env * 0.32f; // round, not a square-wave bleep
            }
            return Make("beep" + variant, d);
        }

        AudioClip Baa(int variant)
        {
            // A buzzing voice through an open "a", shaken nine times a second: that shake is the bleat.
            float len = 0.95f + 0.1f * variant, phase = 0f, body1 = 0f, v1 = 0f, body2 = 0f, v2 = 0f;
            int n = (int)(len * Rate);
            var d = new float[n];
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate, u = t / len, shake = Mathf.Sin(2f * Mathf.PI * (8.5f + variant * 0.4f) * t);
                float f = (118f + variant * 7f) * (1f + 0.10f * Mathf.Sin(Mathf.PI * Mathf.Min(1f, u * 1.6f)) - 0.16f * u) * (1f + 0.022f * shake);
                phase += f / Rate; phase -= Mathf.Floor(phase);
                float voice = (1f - 2f * phase) * 0.8f + Noise() * 0.10f;
                float open = Mathf.Clamp01(u / 0.12f); // the lips part: "m" to "aa"
                Ring(ref body1, ref v1, voice, Mathf.Lerp(320f, 760f, open), 0.12f); Ring(ref body2, ref v2, voice, Mathf.Lerp(900f, 1350f, open), 0.10f);
                float env = Mathf.Clamp01(t / 0.05f) * Mathf.Clamp01((len - t) / 0.25f) * (0.72f + 0.28f * shake);
                d[i] = (v1 * 0.6f + v2 * 0.4f) * env;
            }
            float peak = 0.001f; foreach (float s in d) peak = Mathf.Max(peak, Mathf.Abs(s));
            for (int i = 0; i < n; i++) d[i] *= 0.6f / peak;
            return Make("baa" + variant, d);
        }

        /// <summary>One resonance of the throat: a two-pole band-pass filter.</summary>
        static void Ring(ref float low, ref float band, float x, float hz, float damping)
        {
            float g = 2f * Mathf.Sin(Mathf.PI * hz / Rate);
            low += g * band; band += g * (x - low - 2f * damping * band);
        }

        AudioClip Whistle(int variant)
        {
            float len = 0.62f;
            int n = (int)(len * Rate);
            var d = new float[n];
            float ph = 0f, f0 = 1900f + variant * 60f;
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate;
                bool second = t > 0.32f;
                float lt = second ? t - 0.32f : t;
                float f = second ? f0 * 1.33f + 300f * lt : f0 + 900f * lt;
                ph += 2f * Mathf.PI * f / Rate;
                float env = Mathf.Clamp01(lt / 0.02f) * Mathf.Clamp01((0.28f - lt) / 0.06f);
                d[i] = Mathf.Sin(ph) * env * 0.3f + Noise() * env * 0.02f;
            }
            return Make("whistle" + variant, d);
        }

        /// <summary>Keeps the clippers' motor sound up while wool is coming off.</summary>
        public void Buzz() { motorHold = 0.25f; music?.Cutting(); }

        public const float SnipLevel = 0.8f;

        public void PlaySnip(int toolIndex)
        {
            if (toolIndex >= 3) { Buzz(); return; }
            string key = toolIndex <= 0 ? "nail" : toolIndex == 1 ? "kitchen" : "shears";
            float p = 1f + streak; // pitch climbs 2% per snip in a streak, up to 24%
            streak = Mathf.Min(0.24f, streak + 0.02f);
            sinceSnip = 0f;
            music?.Cutting();
            Play(key, p, SnipLevel);
        }

        public void PlayPuff() => Play("pff", 1f, 0.25f);
        public void PlayShing() => Play("shing", 1.1f, 0.7f);

        /// <summary>Coin clink; pitch climbs a semitone per coin in a dump, capped at an octave.</summary>
        public void PlayCoin(int index) => Play("coin", Mathf.Pow(2f, Mathf.Min(12, index) / 12f), 0.5f);

        void Play(string key, float pitch, float volume)
        {
            var set = clips[key];
            var src = pool.Find(s => !s.isPlaying) ?? pool[0];
            src.clip = set[rng.Next(set.Length)];
            src.pitch = pitch * (0.96f + 0.08f * (float)rng.NextDouble());
            src.volume = volume;
            src.Play();
        }

        // --- synthesis ---------------------------------------------------------

        AudioClip Make(string name, float[] data)
        {
            var c = AudioClip.Create(name, data.Length, 1, Rate, false);
            c.SetData(data, 0);
            return c;
        }

        float Noise() => (float)rng.NextDouble() * 2f - 1f;

        /// <summary>Band-limited noise burst (the blades) plus a metal ring tail and a faint fibre crunch.</summary>
        AudioClip Snip(float length, float lo, float hi, float ring, int variant)
        {
            int n = (int)(length * Rate) + (int)(ring * 0.25f * Rate);
            var d = new float[n];
            float lpA = 0f, lpB = 0f;
            float aLo = Alpha(lo), aHi = Alpha(hi);
            float f1 = 3100f + variant * 230f, f2 = 4700f + variant * 170f;
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate;
                float x = Noise();
                lpA += aHi * (x - lpA); lpB += aLo * (lpA - lpB);
                float band = lpA - lpB;
                float env = t < 0.004f ? t / 0.004f : Mathf.Exp(-(t - 0.004f) / (length * 0.35f));
                float crunch = Noise() * 0.25f * Mathf.Exp(-t / 0.03f) * (Mathf.Sin(t * 900f) > 0.6f ? 1f : 0.2f);
                float tail = ring * (Mathf.Sin(2f * Mathf.PI * f1 * t) * 0.5f + Mathf.Sin(2f * Mathf.PI * f2 * t) * 0.3f)
                             * Mathf.Exp(-t / 0.12f) * (t > length * 0.6f ? 1f : 0f) * 0.25f;
                d[i] = Mathf.Clamp(band * env * 1.6f + crunch * env + tail, -1f, 1f);
            }
            return Make("snip", d);
        }

        static float Alpha(float cutoff) => 1f - Mathf.Exp(-2f * Mathf.PI * cutoff / Rate);

        AudioClip Puff(int variant)
        {
            int n = (int)(0.12f * Rate);
            var d = new float[n];
            float lp = 0f, a = Alpha(500f + variant * 120f);
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate;
                lp += a * (Noise() - lp);
                d[i] = lp * 2.2f * Mathf.Sin(Mathf.PI * t / 0.12f);
            }
            return Make("pff", d);
        }

        AudioClip Clink(int variant)
        {
            int n = (int)(0.18f * Rate);
            var d = new float[n];
            float f1 = 2200f * (1f + variant * 0.03f), f2 = 5400f * (1f + variant * 0.02f), f3 = 7900f;
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate;
                float s = Mathf.Sin(2f * Mathf.PI * f1 * t) * Mathf.Exp(-t / 0.06f)
                        + 0.6f * Mathf.Sin(2f * Mathf.PI * f2 * t) * Mathf.Exp(-t / 0.035f)
                        + 0.3f * Mathf.Sin(2f * Mathf.PI * f3 * t) * Mathf.Exp(-t / 0.02f);
                d[i] = s * 0.35f * Mathf.Min(1f, t / 0.001f);
            }
            return Make("coin", d);
        }

        /// <summary>Clipper motor: a 110 Hz buzz rich in odd harmonics, with comb chatter; 1 s loop.</summary>
        AudioClip Motor()
        {
            int n = Rate;
            var d = new float[n];
            float lp = 0f, a = Alpha(2500f);
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate;
                float ph = 2f * Mathf.PI * 110f * t;
                float hum = Mathf.Sin(ph) + 0.5f * Mathf.Sin(3f * ph) + 0.3f * Mathf.Sin(5f * ph) + 0.15f * Mathf.Sin(7f * ph);
                lp += a * (Noise() - lp);
                float chatter = lp * (0.5f + 0.5f * Mathf.Sin(2f * Mathf.PI * 55f * t));
                d[i] = (hum * 0.18f + chatter * 0.5f);
            }
            return Make("motor", Crossfade(d, Rate / 8));
        }

        /// <summary>Blends the tail into the head and drops the tail, so the loop has no seam.</summary>
        static float[] Crossfade(float[] d, int len)
        {
            var o = new float[d.Length - len];
            System.Array.Copy(d, o, o.Length);
            for (int i = 0; i < len; i++)
            {
                float w = i / (float)len;
                o[i] = d[i] * w + d[d.Length - len + i] * (1f - w);
            }
            return o;
        }
    }
}

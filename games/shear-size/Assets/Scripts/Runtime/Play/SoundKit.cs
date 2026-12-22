using System.Collections.Generic;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Every sound in the prototype is synthesised at start-up (feel spec 4), so
    /// there are no audio files to license. Three variants each, ±4% pitch.
    /// </summary>
    public sealed class SoundKit : MonoBehaviour
    {
        const int Rate = 44100;
        readonly Dictionary<string, AudioClip[]> clips = new Dictionary<string, AudioClip[]>();
        readonly List<AudioSource> pool = new List<AudioSource>();
        AudioSource bed, snore, motor;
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
            clips["whistle"] = Variants(v => Whistle(v));
            for (int i = 0; i < 8; i++) { var s = gameObject.AddComponent<AudioSource>(); s.playOnAwake = false; pool.Add(s); }
            bed = gameObject.AddComponent<AudioSource>();
            bed.clip = Wind(); bed.loop = true; bed.volume = 0.35f; bed.Play();
            snore = gameObject.AddComponent<AudioSource>();
            snore.clip = Snore(); snore.loop = true; snore.volume = 0.6f; snore.Play();
            ShearSize.World.Breathing.Snore = snore;
            motor = gameObject.AddComponent<AudioSource>();
            motor.clip = Motor(); motor.loop = true; motor.volume = 0f; motor.Play();
        }

        AudioClip[] Variants(System.Func<int, AudioClip> make) => new[] { make(0), make(1), make(2) };

        void Update()
        {
            sinceSnip += Time.deltaTime; if (sinceSnip > 1f) streak = 0f;
            // Clippers: the motor bogs down (pitch drops) and gets louder under load.
            motorHold -= Time.deltaTime;
            bool load = motorHold > 0f;
            if (motor != null)
            {
                motor.volume = Mathf.MoveTowards(motor.volume, load ? 0.55f : 0f, Time.deltaTime * (load ? 4f : 1.5f));
                motor.pitch = Mathf.MoveTowards(motor.pitch, load ? 0.92f : 1.05f, Time.deltaTime * 0.8f);
            }
        }

        /// <summary>The shepherd's two-note whistle that sends a dog out.</summary>
        public void PlayWhistle() => Play("whistle", 1f, 0.5f);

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
        public void Buzz() { motorHold = 0.25f; }

        public void PlaySnip(int toolIndex)
        {
            if (toolIndex >= 3) { Buzz(); return; }
            string key = toolIndex <= 0 ? "nail" : toolIndex == 1 ? "kitchen" : "shears";
            float p = 1f + streak; // pitch climbs 2% per snip in a streak, up to 24%
            streak = Mathf.Min(0.24f, streak + 0.02f);
            sinceSnip = 0f;
            Play(key, p, 0.8f);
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

        /// <summary>Wind in the grass: slow-swelling low-passed noise, 12 s loop with matched ends.</summary>
        AudioClip Wind()
        {
            int n = 12 * Rate;
            var d = new float[n];
            float lp = 0f, lp2 = 0f, a = Alpha(380f), a2 = Alpha(1800f);
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate;
                float x = Noise();
                lp += a * (x - lp); lp2 += a2 * (x - lp2);
                float swell = 0.55f + 0.3f * Mathf.Sin(2f * Mathf.PI * t / 12f) + 0.15f * Mathf.Sin(2f * Mathf.PI * t / 4f);
                d[i] = (lp * 1.4f + (lp2 - lp) * 0.12f) * swell;
            }
            return Make("wind", Crossfade(d, Rate / 2));
        }

        /// <summary>The sheep's breath, one cycle of Breathing.Seconds: a sub-bass in-and-out with a rattle on the in-breath.</summary>
        AudioClip Snore()
        {
            int n = Mathf.RoundToInt(ShearSize.World.Breathing.Seconds * Rate);
            var d = new float[n];
            float lp = 0f, a = Alpha(160f), phase = 0f;
            for (int i = 0; i < n; i++)
            {
                float t = i / (float)Rate;
                float cycle = t / ShearSize.World.Breathing.Seconds;
                float breathIn = Mathf.Clamp01(Mathf.Sin(Mathf.PI * Mathf.Clamp01(cycle / 0.45f)));
                float breathOut = cycle > 0.5f ? Mathf.Sin(Mathf.PI * Mathf.Clamp01((cycle - 0.5f) / 0.45f)) : 0f;
                float f = 42f + 10f * breathIn;
                phase += 2f * Mathf.PI * f / Rate;
                lp += a * (Noise() - lp);
                float rattle = Mathf.Max(0f, Mathf.Sin(2f * Mathf.PI * 23f * t)) * breathIn;
                d[i] = (Mathf.Sin(phase) * 0.5f + lp * 1.5f) * (breathIn * (0.6f + 0.4f * rattle) + breathOut * 0.4f) * 0.8f;
            }
            return Make("snore", d);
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

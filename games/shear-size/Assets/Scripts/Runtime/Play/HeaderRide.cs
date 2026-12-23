using System;
using ShearSize.World;
using ShearSize.Wool;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// The combine's 6 m header rides on top of the wool instead of through it: it hangs on the end of a
    /// hinged feeder house, tilts and rolls with the slope under it, and lifts for the highest lock there,
    /// looking a little ahead of itself while the machine moves. ToolView makes it and still turns the reel.
    /// Models: combine() in tools/blender/tools.py (CombineFeeder about its hinge, CombineHead about its own).
    /// </summary>
    [DefaultExecutionOrder(100)] // after ToolView has put the machine in its place
    public sealed class HeaderRide : MonoBehaviour
    {
        // In the machine's space (Unity axes; the origin is 0.2 m above the eye).
        static readonly Vector3 Hinge = new Vector3(0f, -1.45f, 1.0f), Reel = new Vector3(0f, 0.18f, 1.0f);
        const float Feeder = 3.0f, HalfWidth = 3.05f, Under = 0.345f, FeederUnder = 0.22f, Clear = 0.05f;
        const float Lowest = -3.6f, Highest = 0.8f, MaxRoll = 36f, MaxPitch = 20f;
        const int Across = 9;
        static readonly float[] Rows = { -0.05f, 0.75f, 1.55f };

        /// <summary>Height of the wool, or of the ground beside it, at a world x, z.</summary>
        public Func<float, float, float> Surface;

        readonly float[] lie = new float[Rows.Length * Across];
        Transform feeder, head;
        // Smoothed in the world, not in the machine, which follows the ground under its wheels more roughly.
        float world, height, rise, roll, rollRate, pitch, pitchRate;
        Vector3 lastAt;
        bool settled;

        public Transform Head => head;

        /// <summary>Hangs the header on the combine and the reel on the header.</summary>
        public static HeaderRide Attach(Transform machine, Transform reel, Func<string, Transform> load)
        {
            var ride = machine.gameObject.AddComponent<HeaderRide>();
            ride.feeder = Hang(load("CombineFeeder"), "Feeder", machine);
            ride.head = Hang(load("CombineHead"), "Head", machine);
            if (reel != null) { reel.SetParent(ride.head, false); reel.localPosition = Reel; }
            ride.height = -1.5f;
            ride.Place();
            return ride;
        }

        static Transform Hang(Transform part, string name, Transform machine)
        {
            if (part == null) part = new GameObject(name).transform;
            part.SetParent(machine, false);
            return part;
        }

        void OnEnable() => settled = false; // just swapped to: no swing up from wherever it was

        void LateUpdate()
        {
            if (Surface == null)
            {
                var field = GetComponentInParent<ToolView>()?.Cutter?.Field;
                if (field == null) return;
                Over(field);
            }
            Step(Time.deltaTime);
        }

        void Over(WoolField field) => Surface = (x, z) => Top(field, x, z);

        public static float Top(WoolField field, float x, float z) => Land.Height(x, z) + (field.Contains(x, z) ? field.SurfaceHeight(x, z)
            : SheepShape.Skin(x, z) + SheepShape.OriginalWool(x, z) * (1f - field.Shorn(x, z)));

        /// <summary>At rest where it stands, for a still picture.</summary>
        public void Settle(WoolField field) { Over(field); settled = false; Step(0f); }

        public void Step(float dt)
        {
            var moved = transform.InverseTransformVector(transform.position - lastAt);
            lastAt = transform.position;
            if (!settled)
            {
                height = -1.5f;
                for (int k = 0; k < 4; k++) { Slope(out roll, out pitch); height = Need(0f); }
                world = transform.position.y + height;
                rise = rollRate = pitchRate = 0f; settled = true;
                Place();
                return;
            }
            if (dt <= 0f) return;
            Slope(out float wantRoll, out float wantPitch);
            roll = Mathf.SmoothDamp(roll, wantRoll, ref rollRate, 0.25f, 90f, dt);
            pitch = Mathf.SmoothDamp(pitch, wantPitch, ref pitchRate, 0.25f, 90f, dt);
            float want = transform.position.y + Need(Mathf.Clamp(moved.z / dt, 0f, 9f));
            world = Mathf.SmoothDamp(world, want, ref rise, want > world ? 0.12f : 0.25f, 20f, dt);
            height = Mathf.Clamp(world - transform.position.y, Lowest, Highest);
            // If the wool still comes too fast, up out of it within a few frames, and never deep in it.
            float floor = Need(0f) - 0.05f;
            if (height < floor) height = Mathf.Max(floor - 0.1f, Mathf.Lerp(height, floor, 1f - Mathf.Exp(-20f * dt)));
            world = transform.position.y + height;
            Place();
        }

        float Reach => Mathf.Sqrt(Mathf.Max(0f, Feeder * Feeder - (height - Hinge.y) * (height - Hinge.y)));

        float SurfaceIn(float x, float z)
        {
            var p = transform.TransformPoint(new Vector3(x, 0f, z));
            return Surface(p.x, p.z) - p.y;
        }

        /// <summary>
        /// The tilt a stiff header settles to when it is let down on the wool: of all it can take, the one
        /// that lets its middle hang lowest. On a slope it lies along it; over a crest it stays level.
        /// </summary>
        void Slope(out float rollTo, out float pitchTo)
        {
            float z0 = Hinge.z + Reach;
            for (int r = 0; r < Rows.Length; r++)
                for (int i = 0; i < Across; i++) lie[r * Across + i] = SurfaceIn(XOf(i), z0 + Rows[r]);
            rollTo = Settled(MaxRoll, pitch, true);
            pitchTo = Settled(MaxPitch, rollTo, false);
        }

        static float XOf(int i) => HalfWidth * (2f * i / (Across - 1) - 1f);

        /// <summary>The angle up to `max` that hangs lowest, the other angle being `other`; a level header wins a near tie.</summary>
        float Settled(float max, float other, bool rolling)
        {
            const int steps = 8;
            float best = float.MaxValue, at = 0f, tanOther = Mathf.Tan(other * Mathf.Deg2Rad);
            for (int k = -steps; k <= steps; k++)
            {
                float a = max * k / steps, tan = Mathf.Tan(a * Mathf.Deg2Rad), need = float.MinValue;
                float across = rolling ? tan : tanOther, along = -(rolling ? tanOther : tan);
                for (int r = 0; r < Rows.Length; r++)
                    for (int i = 0; i < Across; i++) need = Mathf.Max(need, lie[r * Across + i] - across * XOf(i) - along * Rows[r]);
                need += Mathf.Abs(a) * 0.006f;
                if (need < best) { best = need; at = a; }
            }
            return at;
        }

        Quaternion Tilt => Quaternion.Euler(pitch, 0f, roll);

        /// <summary>How high the header must hang to clear all the wool under it and, at this speed, in the next 0.3 s.</summary>
        float Need(float speed)
        {
            float z0 = Hinge.z + Reach, need = float.MinValue;
            var tilt = Tilt;
            int leads = speed > 0.05f ? 4 : 1;
            for (int l = 0; l < leads; l++)
            {
                float lead = speed * 0.1f * l;
                for (int r = l == 0 ? 0 : Rows.Length - 1; r < Rows.Length; r++)
                    for (int i = 0; i < Across; i++)
                    {
                        var under = tilt * new Vector3(XOf(i), -Under, Rows[r]);
                        need = Mathf.Max(need, SurfaceIn(under.x, z0 + under.z + lead) - under.y);
                    }
                // The outer end of the feeder house has to clear it too.
                const float s = 0.75f;
                for (int side = -1; side <= 1; side += 2)
                    need = Mathf.Max(need, Hinge.y + (SurfaceIn(side * 0.4f, Hinge.z + Reach * s + lead) + FeederUnder - Hinge.y) / s);
            }
            return Mathf.Clamp(need + Clear, Lowest, Highest);
        }

        void Place()
        {
            float up = height - Hinge.y, reach = Reach;
            feeder.localPosition = Hinge;
            feeder.localRotation = Quaternion.Euler(-Mathf.Atan2(up, reach) * Mathf.Rad2Deg, 0f, 0f);
            head.localPosition = new Vector3(0f, height, Hinge.z + reach);
            head.localRotation = Tilt;
        }

        /// <summary>How deep the header's underside is in the wool at its worst point (negative: clear of it).</summary>
        public float Buried()
        {
            float worst = float.MinValue;
            foreach (float row in Rows)
                for (int i = 0; i < Across; i++)
                {
                    var p = head.TransformPoint(new Vector3(XOf(i), -Under, row));
                    worst = Mathf.Max(worst, Surface(p.x, p.z) - p.y);
                }
            return worst;
        }
    }
}

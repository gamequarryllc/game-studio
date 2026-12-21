using UnityEngine;

namespace ShearSize.World
{
    /// <summary>
    /// The sheep's skin and its original wool, as functions of world (x, z).
    /// Units are metres. +X toward the head, +Z toward the camp side, origin at
    /// the body centre on the ground (economy spec, section 2).
    /// </summary>
    public static class SheepShape
    {
        public static readonly Vector2 LeftHoof = new Vector2(115f, 45f);
        public const float HoofRadius = 3f;
        const float FringeOuter = 4.4f;     // ring of wool round the hoof, about 60 m²
        const float LegStartX = 65f, LegEndX = 115f, LegHalfWidth = 4f, LegHeight = 5f;

        public enum Region : byte { None = 0, HoofFringe = 1, LeftForeleg = 2, Body = 3 }

        /// <summary>Skin height (no wool).</summary>
        public static float Skin(float x, float z)
        {
            float body = 0f;
            float r = Mathf.Sqrt((x / 90f) * (x / 90f) + (z / 60f) * (z / 60f));
            if (r < 1f) body = 34f * (1f - Mathf.Pow(r, 2.5f));
            return Mathf.Max(body, Leg(x, z));
        }

        static float Leg(float x, float z)
        {
            float dz = Mathf.Abs(z - LeftHoof.y) / LegHalfWidth;
            if (dz >= 1f || x < LegStartX - 6f || x > LegEndX) return 0f;
            // Rounded cross-section; tapers into the hoof and blends into the chest.
            float profile = 0.5f + 0.5f * Mathf.Cos(dz * Mathf.PI);
            float toHoof = Mathf.Clamp01((LegEndX - x) / 6f);
            float fromChest = Mathf.Clamp01((x - (LegStartX - 6f)) / 6f);
            float h = LegHeight * profile * Smooth(toHoof) * Smooth(fromChest);
            return h;
        }

        static float Smooth(float t) => t * t * (3f - 2f * t);

        public static Region RegionAt(float x, float z)
        {
            float dh = Vector2.Distance(new Vector2(x, z), LeftHoof);
            if (dh < HoofRadius) return Region.None;
            if (dh < FringeOuter) return Region.HoofFringe;
            if (Leg(x, z) > 0.05f) return Region.LeftForeleg;
            float r = Mathf.Sqrt((x / 90f) * (x / 90f) + (z / 60f) * (z / 60f));
            if (r < 1f) return Region.Body;
            return Region.None;
        }

        public static float BaseDepth(Region region)
        {
            switch (region)
            {
                case Region.HoofFringe: return 0.30f;
                case Region.LeftForeleg: return 0.40f;
                case Region.Body: return 1.8f;
                default: return 0f;
            }
        }

        /// <summary>Original wool depth: region depth, ±15% slow noise, ±2.5 cm roll.</summary>
        public static float OriginalWool(float x, float z)
        {
            var region = RegionAt(x, z);
            float d = BaseDepth(region);
            if (d <= 0f) return 0f;
            float slow = Mathf.PerlinNoise(x * 0.11f + 31.7f, z * 0.11f + 7.3f) * 2f - 1f;
            float roll = Mathf.PerlinNoise(x * 2f + 101.3f, z * 2f + 55.1f) * 2f - 1f;
            float w = d * (1f + 0.15f * slow) + 0.025f * roll;
            // Soft edge where the fleece meets the meadow or the hoof.
            float edge = region == Region.Body ? Smooth(Mathf.Clamp01(Skin(x, z) / 1.5f)) : EdgeFade(x, z);
            return Mathf.Max(0f, w * edge);
        }

        static float EdgeFade(float x, float z)
        {
            float dh = Vector2.Distance(new Vector2(x, z), LeftHoof);
            float nearHoof = Mathf.Clamp01((dh - HoofRadius) / 0.25f);
            float legOrRing = 1f;
            if (dh >= FringeOuter)
            {
                float leg = Leg(x, z);
                legOrRing = Mathf.Clamp01(leg / 0.35f);
            }
            else
            {
                legOrRing = Mathf.Clamp01((FringeOuter - dh) / 0.3f + 0.4f);
            }
            return Smooth(nearHoof) * Smooth(legOrRing);
        }
    }
}

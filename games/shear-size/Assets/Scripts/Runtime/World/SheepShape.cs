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
        const float LegStartX = 65f, LegEndX = 115f, LegHalfWidth = 6f, LegHeight = 5f;

        public enum Region : byte { None = 0, HoofFringe = 1, LeftForeleg = 2, Body = 3, OtherLegs = 4 }

        /// <summary>Skin height (no wool).</summary>
        /// <summary>
        /// Skin height of the lying sheep (world art direction v1, section 1): the dome
        /// with withers, hips and a dip in the back, the left haunch, the neck rising to
        /// the head, the outstretched left foreleg, the tucked left hind cannon and the
        /// right knee, all blended with a 6 m smooth maximum so there are no creases.
        /// </summary>
        public static float Skin(float x, float z)
        {
            float h = Body(x, z);
            h = SmoothMax(h, Neck(x, z), 12f);
            h = SmoothMax(h, Leg(x, z), 6f);
            h = SmoothMax(h, HindCannon(x, z), 6f);
            h = SmoothMax(h, 9f * Gauss(x, z, 88f, -40f, 7f, 7f), 6f); // right knee
            return Mathf.Max(0f, h);
        }

        static float Dome(float x, float z)
        {
            float r = Mathf.Sqrt((x / 90f) * (x / 90f) + (z / 60f) * (z / 60f));
            return r < 1f ? 34f * (1f - Mathf.Pow(r, 2.5f)) : 0f;
        }

        static float Body(float x, float z)
        {
            float d = Dome(x, z);
            float m = Mathf.Clamp01(d / 12f);
            float bumps = 5f * Gauss(x, z, 42f, 0f, 20f, 16f)        // withers
                        + 4f * Gauss(x, z, -48f, 20f, 15f, 15f)      // hips
                        + 4f * Gauss(x, z, -48f, -20f, 15f, 15f)
                        - 3f * Gauss(x, z, 0f, 0f, 25f, 20f);        // dip in the back
            float haunch = 6f * Gauss(x, z, -48f, 38f, 22f, 14f) * Mathf.Clamp01(d / 2f + 0.0f);
            return d > 0f ? d + m * bumps + haunch : 0f;
        }

        static float Neck(float x, float z)
        {
            // Long and low, so the chest runs into the head instead of a separate hump.
            float qx = (x - 80f) / 24f, qz = (z - 1f) / 17f;
            float q = Mathf.Sqrt(qx * qx + qz * qz);
            return q < 1f ? 19f * (1f - Mathf.Pow(q, 2.0f)) : 0f;
        }

        static float Leg(float x, float z)
        {
            // The leg narrows by a quarter over the last metres before the hoof (the fetlock).
            float half = LegHalfWidth * Mathf.Lerp(1f, 0.75f, Mathf.Clamp01((x - 106f) / 5f));
            float dz = Mathf.Abs(z - LeftHoof.y) / half;
            if (dz >= 1f || x < LegStartX - 6f || x > LegEndX) return 0f;
            // Rounded cross-section; tapers into the hoof and blends into the chest.
            float profile = 0.5f + 0.5f * Mathf.Cos(dz * Mathf.PI);
            float toHoof = Mathf.Clamp01((LegEndX - x) / 6f);
            float fromChest = Mathf.Clamp01((x - (LegStartX - 6f)) / 6f);
            float joints = 2f * Mathf.Exp(-(x - 84f) * (x - 84f) / 72f) + 1f * Mathf.Exp(-(x - 104f) * (x - 104f) / 18f);
            return (LegHeight + joints) * profile * Smooth(toHoof) * Smooth(fromChest);
        }

        /// <summary>The tucked left hind leg: a 4 m cannon, 7 m wide, from (-50, 58) to (-18, 62).</summary>
        static float HindCannon(float x, float z)
        {
            var a = new Vector2(-50f, 58f); var b = new Vector2(-18f, 62f);
            var p = new Vector2(x, z);
            var ab = b - a;
            float t = Mathf.Clamp01(Vector2.Dot(p - a, ab) / ab.sqrMagnitude);
            float dist = Vector2.Distance(p, a + ab * t) / 3.5f;
            if (dist >= 1f) return 0f;
            float ends = Smooth(Mathf.Clamp01(t * 6f)) * Smooth(Mathf.Clamp01((1f - t) * 4f));
            return 4f * (0.5f + 0.5f * Mathf.Cos(dist * Mathf.PI)) * Mathf.Max(ends, 0.35f);
        }

        static float Gauss(float x, float z, float cx, float cz, float sx, float sz)
        {
            float dx = (x - cx) / sx, dz = (z - cz) / sz;
            return Mathf.Exp(-0.5f * (dx * dx + dz * dz));
        }

        /// <summary>Polynomial smooth maximum: like max, but rounds the join over k metres.</summary>
        static float SmoothMax(float a, float b, float k)
        {
            // The rounding fades out where either shape meets the ground, so flat meadow stays flat.
            float h = Mathf.Max(k - Mathf.Abs(a - b), 0f) / k;
            return Mathf.Max(a, b) + h * h * k * 0.25f * Mathf.Clamp01(Mathf.Min(a, b) / 2f);
        }

        static float Smooth(float t) => t * t * (3f - 2f * t);

        public static Region RegionAt(float x, float z)
        {
            float dh = Vector2.Distance(new Vector2(x, z), LeftHoof);
            if (dh < HoofRadius) return Region.None;
            if (dh < FringeOuter) return Region.HoofFringe;
            if (Leg(x, z) > 0.05f && Leg(x, z) >= Body(x, z)) return Region.LeftForeleg;
            if (Body(x, z) > 0f || Neck(x, z) > 0f) return Region.Body;
            if (HindCannon(x, z) > 0.05f || Gauss(x, z, 88f, -40f, 7f, 7f) > 0.02f) return Region.OtherLegs;
            return Region.None;
        }

        public static float BaseDepth(Region region)
        {
            switch (region)
            {
                case Region.HoofFringe: return 0.30f;
                case Region.LeftForeleg: return 0.40f;
                case Region.OtherLegs: return 0.40f;
                case Region.Body: return 3.0f; // the flank; BodyDepth shapes the rest
                default: return 0f;
            }
        }

        /// <summary>
        /// Wool depth over the body (economy spec 2): 4.8 m on the saddle along the
        /// top, 3.0 m down the flanks, 3.6 m on the rump, thinning to 1.8 m on the
        /// shoulders and 0.9 m on the bib; 2.4 m ruff on the neck. Smooth blends,
        /// so the fleece reads as one coat.
        /// </summary>
        public static float BodyDepth(float x, float z)
        {
            float body = Body(x, z), neck = Neck(x, z);
            float ruff = Smooth(Mathf.Clamp01((neck - body) / 3f + 0.5f));
            float u = x / 90f, v = z / 60f;
            float r = Mathf.Sqrt(u * u + v * v);
            float side = u > 0.45f ? Mathf.Lerp(3.0f, 1.8f, Smooth(Mathf.Clamp01((u - 0.45f) / 0.3f)))
                       : u < -0.5f ? Mathf.Lerp(3.0f, 3.6f, Smooth(Mathf.Clamp01((-u - 0.5f) / 0.3f))) : 3.0f;
            float top = u > 0.45f ? Mathf.Lerp(4.8f, 2.4f, Smooth(Mathf.Clamp01((u - 0.45f) / 0.35f))) : 4.8f;
            float d = Mathf.Lerp(side, top, Smooth(Mathf.Clamp01((0.62f - r) / 0.3f)));
            // Bib: low on the chest at the front.
            if (u > 0.7f) d = Mathf.Lerp(d, 0.9f, Smooth(Mathf.Clamp01((u - 0.7f) / 0.2f)) * Smooth(Mathf.Clamp01((r - 0.75f) / 0.15f)));
            return Mathf.Lerp(d, 2.4f, ruff);
        }

        /// <summary>
        /// Original wool depth: region depth, ±15% slow noise, ±2.5 cm roll. With
        /// `fine`, the fleece also parts into blocks about 16 cm across with
        /// crevices between them, as a real fleece does on the sheep.
        /// </summary>
        public static float OriginalWool(float x, float z, bool fine = false)
        {
            var region = RegionAt(x, z);
            float d = region == Region.Body ? BodyDepth(x, z) : BaseDepth(region);
            if (d <= 0f) return 0f;
            // Where the leg leaves the hoof ring, the ring's wool grows into the leg's (a ditch showed there).
            float toLeg = region == Region.HoofFringe ? RingToLeg(x, z) : 0f;
            d = Mathf.Lerp(d, BaseDepth(Region.LeftForeleg), toLeg);
            float slow = Mathf.PerlinNoise(x * 0.11f + 31.7f, z * 0.11f + 7.3f) * 2f - 1f;
            float roll = Mathf.PerlinNoise(x * 2f + 101.3f, z * 2f + 55.1f) * 2f - 1f;
            float w = d * (1f + 0.15f * slow) + 0.025f * roll;
            // The ring round the hoof is no torus: its height wanders ±40% over 1.5 m.
            if (region == Region.HoofFringe) w *= 1f + 0.4f * (1f - toLeg) * (Mathf.PerlinNoise(x * 0.67f + 13.1f, z * 0.67f + 4.2f) * 2f - 1f);
            // Soft edge where the fleece meets the meadow or the hoof.
            float edge = region == Region.Body || region == Region.OtherLegs ? Smooth(Mathf.Clamp01(Skin(x, z) / 1.5f)) : EdgeFade(x, z);
            if (fine && w > 0.12f) w += 0.05f * Lumps(x, z) - 0.035f;
            return Mathf.Max(0f, w * edge);
        }

        /// <summary>Fleece blocks: 1 in the middle of a block, 0 in the crevice between two.</summary>
        public static float Lumps(float x, float z)
        {
            const float size = 0.16f;
            float gx = x / size, gz = z / size;
            int cx = Mathf.FloorToInt(gx), cz = Mathf.FloorToInt(gz);
            float f1 = 9f, f2 = 9f;
            for (int oz = -1; oz <= 1; oz++)
            for (int ox = -1; ox <= 1; ox++)
            {
                int ix = cx + ox, iz = cz + oz;
                float px = ix + Hash(ix, iz, 1), pz = iz + Hash(ix, iz, 2);
                float dx = gx - px, dz = gz - pz;
                float d = dx * dx + dz * dz;
                if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
            }
            float ridge = Mathf.Clamp01((Mathf.Sqrt(f2) - Mathf.Sqrt(f1)) / 0.45f);
            return Mathf.Sqrt(ridge);
        }

        static float Hash(int x, int z, int salt)
        {
            unchecked
            {
                uint h = (uint)(x * 73856093) ^ (uint)(z * 19349663) ^ (uint)(salt * 83492791);
                h ^= h >> 13; h *= 0x5bd1e995; h ^= h >> 15;
                return (h & 0xFFFFFF) / 16777216f;
            }
        }

        /// <summary>0 on the free part of the hoof ring, rising to 1 at its rim where the leg carries on.</summary>
        static float RingToLeg(float x, float z)
        {
            float dh = Vector2.Distance(new Vector2(x, z), LeftHoof);
            return Smooth(Mathf.Clamp01((dh - (FringeOuter - 1f)) / 1f)) * LegEdge(x, z);
        }

        static float LegEdge(float x, float z) => Mathf.Clamp01(Leg(x, z) / 0.35f);

        static float EdgeFade(float x, float z)
        {
            float dh = Vector2.Distance(new Vector2(x, z), LeftHoof);
            float nearHoof = Mathf.Clamp01((dh - HoofRadius) / 0.25f);
            float legOrRing = 1f;
            if (dh >= FringeOuter)
            {
                legOrRing = LegEdge(x, z);
            }
            else
            {
                // The ring thins out over the meadow, but not where the leg carries on.
                legOrRing = Mathf.Max(Mathf.Clamp01((FringeOuter - dh) / 0.5f + 0.2f), LegEdge(x, z));
            }
            return Smooth(nearHoof) * Smooth(legOrRing);
        }
    }
}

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
            h = SmoothMax(h, RightKnee(x, z), 6f);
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

        /// <summary>Metres of wool on the right foreleg: thicker than on the stretched-out one, as on the bib it is tucked against.</summary>
        const float KneeWool = 1.6f;

        /// <summary>
        /// The right foreleg, folded: the forearm lies forward from the chest at (60, -32) to a bent
        /// knee at (90, -41), which stands a little higher and rounder than the rest.
        /// </summary>
        static float RightKnee(float x, float z)
        {
            var a = new Vector2(60f, -32f); var ab = new Vector2(30f, -9f); var p = new Vector2(x, z);
            float t = Mathf.Clamp01(Vector2.Dot(p - a, ab) / ab.sqrMagnitude);
            float half = Mathf.Lerp(11f, 8f, t), dist = Vector2.Distance(p, a + ab * t) / half;
            if (dist >= 1f) return 0f;
            // The crease along its outer side, where the shank is doubled back under the forearm.
            float across = (-ab.y * (p.x - a.x) + ab.x * (p.y - a.y)) / ab.magnitude + 3.2f + 0.8f * Mathf.Sin(t * 5f);
            float crease = 1f - 0.24f * Mathf.Exp(-across * across / 2.2f) * Mathf.Clamp01(t * 3f);
            float high = 5.6f + 1.2f * Mathf.Exp(-(t - 0.9f) * (t - 0.9f) / 0.035f);
            return high * crease * (0.5f + 0.5f * Mathf.Cos(Mathf.Pow(dist, 2f) * Mathf.PI)); // broad on top, steep at the sides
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
            if (HindCannon(x, z) > 0.05f || RightKnee(x, z) > 0.05f) return Region.OtherLegs;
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
        /// 0 where the solid head rests on the end of the neck, 1 beyond it. No wool grows between
        /// them: nobody could ever get at it (LandTests counts what is out of reach).
        /// </summary>
        static float PastHead(float x, float z)
        {
            if (x < 88f) return 1f;
            float u = (x - 102f) / 12.1f, v = (z - 3f) / 12.5f;
            if (x > 102f) u = 0f; // the neck ends under the head
            return Smooth(Mathf.InverseLerp(0.95f, 1.05f, Mathf.Sqrt(u * u + v * v)));
        }

        /// <summary>
        /// Original wool depth: region depth, ±15% slow noise, and the fleece's own lumps:
        /// overlapping mounds about 9 m and 2.5 m across. With `fine`, also the 0.6 m ones,
        /// which only the cuttable grid can hold. The lumps average to nothing, so they
        /// don't change how much wool there is.
        /// </summary>
        public static float OriginalWool(float x, float z, bool fine = false)
        {
            var region = RegionAt(x, z);
            float d = region == Region.Body ? BodyDepth(x, z) : region == Region.OtherLegs && x > 0f ? KneeWool : BaseDepth(region);
            if (d <= 0f) return 0f;
            float open = PastHead(x, z);
            if (open <= 0f) return 0f;
            // Where the leg leaves the hoof ring, the ring's wool grows into the leg's (a ditch showed there).
            float toLeg = region == Region.HoofFringe ? RingToLeg(x, z) : 0f;
            d = Mathf.Lerp(d, BaseDepth(Region.LeftForeleg), toLeg);
            float slow = Mathf.PerlinNoise(x * 0.11f + 31.7f, z * 0.11f + 7.3f) * 2f - 1f;
            float w = d * (1f + 0.15f * slow) + Lumps(x, z, d, fine);
            // The ring round the hoof is no torus: its height wanders ±40% over 1.5 m.
            if (region == Region.HoofFringe) w *= 1f + 0.4f * (1f - toLeg) * (Mathf.PerlinNoise(x * 0.67f + 13.1f, z * 0.67f + 4.2f) * 2f - 1f);
            // Soft edge where the fleece meets the meadow or the hoof.
            float edge = region == Region.Body ? Smooth(Mathf.Clamp01(Skin(x, z) / 4f)) // tucks under in a round hem: a steeper one pleats on the far body's grid
                       : region == Region.OtherLegs ? Smooth(Mathf.Clamp01(Skin(x, z) / 1.5f)) : EdgeFade(x, z);
            return Mathf.Max(0f, w * edge * open);
        }

        /// <summary>Height of the fleece's lumps over wool `depth` metres deep, about zero on average.</summary>
        public static float Lumps(float x, float z, float depth, bool fine = false)
        {
            // Spaced by the distance over the skin and not on the flat map: on the steep flanks
            // round lumps came out as long ribs running down to the grass.
            float u = x / 90f, v = z / 60f, r = Mathf.Sqrt(u * u + v * v);
            if (r > 0.01f)
            {
                float dist = Mathf.Sqrt(x * x + z * z), reach = dist / r, c = Mathf.Min(r, 1f);
                float along = 1f + 1.8f * 7225f * c * c * c * c / (9f * reach * dist);
                x *= along; z *= along;
            }
            float h = Mathf.Min(0.22f * depth, 1.1f) * Mounds(x, z, 9f, 3)
                    + Mathf.Min(0.06f + 0.14f * depth, 0.62f) * Mounds(x, z, 2.5f, 5);
            if (fine) h += Mathf.Min(0.04f + 0.02f * depth, 0.09f) * Mounds(x, z, 0.6f, 7);
            return h;
        }

        /// <summary>
        /// Overlapping round mounds of uneven height, blended where they meet so there is a
        /// soft valley and never a crease line. About -1 to 1, 0 on average.
        /// </summary>
        static float Mounds(float x, float z, float size, int salt)
        {
            const float Sharp = 5f, Reach2 = 1.45f; // beyond that a mound adds nothing that shows
            // Each size of mound has its own slant, and all are pushed about by slow noise: on one
            // square grid they lined up, and down the steep flanks the rows looked like combed ribs.
            float push = 0.55f * size, wx = x + push * (Mathf.PerlinNoise(x / (2.7f * size) + salt * 3.1f + 40f, z / (2.7f * size) + 71f) * 2f - 1f);
            float wz = z + push * (Mathf.PerlinNoise(x / (2.7f * size) + 13f, z / (2.7f * size) + salt * 5.3f + 90f) * 2f - 1f);
            float turn = salt * 0.62f, ct = Mathf.Cos(turn), st = Mathf.Sin(turn);
            float gx = (wx * ct - wz * st) / size, gz = (wx * st + wz * ct) / size;
            int cx = Mathf.FloorToInt(gx), cz = Mathf.FloorToInt(gz);
            float sum = 0.55f; // a floor, so the spots where three mounds meet are saddles and not pits
            for (int oz = -1; oz <= 1; oz++)
            for (int ox = -1; ox <= 1; ox++)
            {
                int ix = cx + ox, iz = cz + oz;
                float dx = gx - (ix + 0.12f + 0.76f * Hash(ix, iz, salt)), dz = gz - (iz + 0.12f + 0.76f * Hash(ix, iz, salt + 1));
                float d2 = (dx * dx + dz * dz) / Reach2;
                if (d2 >= 1f) continue;
                float top = 0.55f + 0.45f * Hash(ix, iz, salt + 2);
                float fall = 1f - d2;
                sum += fall * fall * Mathf.Exp(Sharp * (top - 1.5f * d2));
            }
            return (Mathf.Log(sum) / Sharp - 0.580f) * 2.3f;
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

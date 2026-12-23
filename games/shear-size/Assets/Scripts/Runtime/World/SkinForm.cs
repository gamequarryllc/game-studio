using UnityEngine;

namespace ShearSize.World
{
    /// <summary>
    /// What lies under the shorn skin, for the light only: spine, ribs, shoulder blade, hip, the leg's muscles, joints
    /// and tendons, and the folds where neck, leg and thigh meet the body. The sheep's real surface (SheepShape) is not
    /// touched: this is baked into one texture (WorldBuilder.FleeceTextures) that bends the light on bare skin.
    /// </summary>
    public static class SkinForm
    {
        /// <summary>The slope that 0..1 in the baked texture covers, either way from the middle.</summary>
        public const float Steepest = 1.6f;

        static float Bump(float d, float width) => Mathf.Exp(-0.5f * d * d / (width * width));
        static float Bump(float dx, float dz, float wx, float wz) => Bump(dx, wx) * Bump(dz, wz);
        static float Step(float from, float to, float v) { float t = Mathf.Clamp01((v - from) / (to - from)); return t * t * (3f - 2f * t); }
        static float Noise(float x, float z, float size, float salt) => Mathf.PerlinNoise(x / size + salt + 57f, z / size + salt * 1.7f + 91f) * 2f - 1f;

        /// <summary>Metres from a line from a to b; `t` is how far along it the nearest point lies.</summary>
        static float ToLine(float x, float z, float ax, float az, float bx, float bz, out float t)
        {
            float dx = bx - ax, dz = bz - az;
            t = Mathf.Clamp01(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
            float ex = x - ax - dx * t, ez = z - az - dz * t;
            return Mathf.Sqrt(ex * ex + ez * ez);
        }

        /// <summary>One fold of skin: a narrow valley with a roll beside it, `d` metres across it.</summary>
        static float Fold(float d) => -0.60f * Bump(d, 0.62f) + 0.40f * Bump(d - 1.8f, 1.1f);

        static bool OnLeg(float x, float z) => x > 63f && Mathf.Abs(z - SheepShape.LeftHoof.y) < 6.5f;

        /// <summary>Metres the light takes the skin to stand higher (or lower) here than it does.</summary>
        public static float Relief(float x0, float z0)
        {
            // Nothing alive is ruled with a straight edge.
            float x = x0 + 0.8f * Noise(x0, z0, 12f, 1f), z = z0 + 0.8f * Noise(x0, z0, 12f, 4f);
            float h = 0.36f * Noise(x0, z0, 8f, 7f) + 0.14f * Noise(x0, z0, 3.4f, 11f);
            float lz = z0 - SheepShape.LeftHoof.y + 0.35f * Noise(x0, z0, 6f, 4f), lx = x0 + 0.5f * Noise(x0, z0, 5f, 1f);
            return h + (OnLeg(x0, z0) ? Mathf.Lerp(Torso(x, z), Foreleg(lx, lz), Step(63f, 69f, x0) * Step(6.5f, 5f, Mathf.Abs(z0 - SheepShape.LeftHoof.y))) : Torso(x, z)) + HindLeg(x, z) + RightLeg(x, z);
        }

        /// <summary>One side's ribs from the last forward: where, how high, how broad, and how far out from the spine they begin and end.</summary>
        static readonly float[,] Ribs =
        {
            { -19.0f, 0.60f, 1.6f, 17f, 41f }, { -14.4f, 0.95f, 1.9f, 14f, 47f }, { -10.8f, 0.72f, 1.4f, 18f, 44f }, { -5.2f, 1.20f, 2.1f, 13f, 52f },
            { -1.0f, 0.80f, 1.6f, 16f, 46f }, { 3.0f, 1.25f, 1.8f, 19f, 53f }, { 9.1f, 1.00f, 2.2f, 14f, 48f }, { 13.0f, 0.70f, 1.4f, 20f, 51f },
            { 18.8f, 1.15f, 1.9f, 19f, 49f }, { 23.0f, 0.80f, 1.6f, 23f, 45f }, { 28.4f, 0.60f, 1.9f, 26f, 47f }, { 33.0f, 0.38f, 1.8f, 29f, 44f },
        };

        static float Torso(float x, float z)
        {
            float side = Mathf.Abs(z), r = Mathf.Sqrt(x * x / 8100f + z * z / 3600f), h = 0f;
            float body = Step(1f, 0.93f, r);

            // The spine: a row of knobs with a long muscle down either side.
            float back = Step(-78f, -66f, x) * Step(64f, 54f, x);
            h += back * (Bump(side, 1.7f) * (0.95f + 0.35f * Mathf.Sin(x * 1.75f) + 0.15f * Noise(x, 0f, 4f, 17f)) - 0.85f * Bump(side - 5.2f, 1.9f) + 0.60f * Bump(side - 10.5f, 3f));

            // Ribs, behind the shoulder: each has its own place, height, breadth and length. They rise out of the muscle beside
            // the spine, stand clearest halfway down the flank and are lost again in the belly, the first of them under the shoulder.
            float from = x + 0.005f * side * side + 1.3f * Noise(x, side, 17f, 23f);
            for (int i = 0; i < Ribs.GetLength(0); i++)
            {
                float off = from - Ribs[i, 0], wide = Ribs[i, 2];
                if (Mathf.Abs(off) > 3.5f * wide) continue;
                h += 1.55f * Ribs[i, 1] * Bump(off, wide) * Step(Ribs[i, 3], Ribs[i, 3] + 11f, side) * Step(Ribs[i, 4], Ribs[i, 4] - 13f, side) * body;
            }
            h -= 0.8f * Bump(from + 27f, 4.5f) * Step(14f, 26f, side) * body; // the last rib, and the soft belly behind it

            // The shoulder blade: a plate under the skin, a ridge down the middle of it, a hollow behind.
            float spine = ToLine(x, z, 45f, 13f * Mathf.Sign(z), 65f, 37f * Mathf.Sign(z), out float down);
            float across = ((x - 45f) * 24f - (side - 13f) * 20f) / 31.2f; // forward of its middle line, +
            float half = Mathf.Lerp(9.5f, 3.5f, down), plate = (across > 0f ? Step(half + 5.5f, half - 4.5f, across) : Step(half + 2.6f, half - 2.4f, -across)) * Step(9f, 13f, side) * Step(41f, 36f, side);
            h += 1.35f * plate + 0.75f * Bump(spine, 1.5f) * Step(0f, 0.15f, down) * Step(1f, 0.85f, down);
            h -= (across > 0f ? 0.15f : 0.65f) * Bump(Mathf.Abs(across) - half - 3.5f, 2.4f) * Step(8f, 14f, side) * Step(44f, 36f, side);
            h += 0.9f * Bump(x - 66f, side - 37f, 3.6f, 3.6f); // the point of the shoulder

            // The hip: two bones that show, the hollow of the flank before them, and the line between.
            h += 1.90f * Bump(x + 43f, side - 17f, 3.0f, 3.4f) + 1.2f * Bump(x + 74f, side - 9f, 3f, 2.6f) - 1.60f * Bump(x + 29f, side - 15f, 6f, 5f);
            h += 0.55f * Bump(ToLine(x, side, -44f, 17f, -73f, 9f, out _), 1.6f);

            // The thigh: a round muscle with a crease down its front and a groove down the back of it.
            float ex = x + 57f, ez = side - 36f, round = Mathf.Sqrt(ex * ex + ez * ez) - 23f, front = Step(-2f, 10f, ex) * body;
            h += front * (0.75f * Fold(-round) + 0.5f * Bump(round + 5f, 3f));
            h -= 0.6f * Bump(ToLine(x, side, -62f, 18f, -73f, 38f, out _), 1.2f) * body;

            // Folds round the root of the neck, deeper underneath than on top.
            float nz = z - 1f, ring = x + 0.022f * nz * nz + 0.9f * Noise(x, z, 6f, 31f), fold = 0f;
            fold += Fold(ring - 71f) + 0.7f * Fold(ring - 77.5f) + 0.9f * Fold(ring - 88f);
            h += 0.8f * fold * Step(24f, 15f, Mathf.Abs(nz)) * (0.7f + 0.3f * Noise(x, z, 8f, 33f)) * Step(64f, 69f, x);
            return h;
        }

        /// <summary>The outstretched foreleg: along it from the chest (63) to the hoof (112), `z` from its middle.</summary>
        static float Foreleg(float x, float z)
        {
            float side = Mathf.Abs(z), h = 0f;
            // Where it leaves the chest, the skin gathers.
            h += 0.8f * Fold(67.5f + 0.05f * z * z - x);
            // The muscles of the forearm: three bellies, running together toward the knee.
            float arm = Step(68f, 72f, x) * Step(82f, 77f, x), gap = Mathf.Lerp(2.3f, 1.1f, Step(68f, 81f, x));
            h += 0.75f * arm * (-0.55f * Bump(side - gap, 0.75f) + 0.30f * Bump(z, 0.8f) + 0.50f * Bump(side - gap - 1.8f, 1.0f) - 0.35f * Bump(side - gap - 3.4f, 0.7f));
            // The knee: small square bones between two creases.
            h += 0.75f * Bump(x - 84.2f, side - 2.3f, 1.5f, 1.3f) + 0.35f * Bump(x - 84.2f, z, 2.2f, 1f);
            h += -0.22f * Bump(x - 80.6f - 0.05f * z * z, 1.1f) - 0.38f * Bump(x - 88.0f + 0.05f * z * z, 1.0f);
            // Below it the bone runs down the middle and the tendons behind, tight as ropes.
            float shin = Step(88f, 91f, x) * Step(103f, 100f, x);
            h += 0.75f * shin * (0.30f * Bump(z, 0.9f) - 0.50f * Bump(side - 1.9f, 0.7f) + 0.55f * Bump(side - 3.2f, 0.7f) - 0.45f * Bump(side - 4.5f, 0.7f));
            // The fetlock.
            h += 0.55f * Bump(x - 104.4f, side - 2.6f, 1.3f, 1.2f) - 0.32f * Bump(x - 107.4f, 1.0f);
            return h;
        }

        static float HindLeg(float x, float z)
        {
            float off = ToLine(x, z, -50f, 58f, -18f, 62f, out float t);
            if (off > 4.5f) return 0f;
            float across = ((z - 58f) * 32f - (x + 50f) * 4f) / 32.2f, on = Step(4.5f, 3f, off) * Step(0f, 0.12f, t) * Step(1f, 0.9f, t);
            return on * (0.35f * Bump(across, 0.8f) - 0.45f * Bump(Mathf.Abs(across) - 1.7f, 0.7f));
        }

        static float RightLeg(float x, float z)
        {
            float off = ToLine(x, z, 60f, -32f, 90f, -41f, out float t);
            if (off > 11f) return 0f;
            float along = t * 31.3f, across = ((x - 60f) * 9f + (z + 32f) * 30f) / 31.3f, on = Step(11f, 7f, off);
            float bend = along + 0.03f * across * across;
            return on * (Fold(3f - bend) + 0.8f * Fold(7f - bend) - 0.5f * Bump(across - 2.6f, 0.9f) * Step(8f, 12f, along) * Step(24f, 20f, along)
                - 0.55f * Bump(along - 23.5f + 0.04f * across * across, 0.8f) + 0.7f * Bump(along - 28f, Mathf.Abs(across) - 2.6f, 1.8f, 1.6f));
        }

        /// <summary>One crease in every `apart` metres of `u`, no two alike: each comes and goes along `v`. A sharp little valley with a soft roll beside it.</summary>
        static float Creases(float u, float v, float apart, float salt)
        {
            float at = u / apart + 0.40f * Noise(v, u, apart * 3f, salt); int k = Mathf.FloorToInt(at);
            float off = (at - k - 0.5f - 0.36f * (Mathf.Repeat(k * 0.618f + salt, 1f) - 0.5f)) * apart;
            float on = Step(-0.15f, 0.45f, Noise(v, k * 7.3f, 6f, salt + 3f)) * (0.6f + 0.6f * Mathf.Repeat(k * 0.414f + salt, 1f));
            return on * (0.45f * Bump(off - 0.65f, 0.40f) - Bump(off, 0.23f));
        }

        /// <summary>The fine creases of loose skin, where it bends: round the neck, in the elbow, before the thigh, and faintly down the sides. Metres.</summary>
        public static float Fine(float x, float z)
        {
            float side = Mathf.Abs(z), h = 0f, nz = z - 1f, lz = z - SheepShape.LeftHoof.y, r = x * x / 8100f + z * z / 3600f;
            float neck = Step(64f, 69f, x) * Step(94f, 88f, x) * Step(25f, 16f, Mathf.Abs(nz));
            if (neck > 0f) h += 0.19f * neck * Creases(x + 0.022f * nz * nz, nz, 1.9f, 3f);
            float elbow = Step(57f, 62f, x) * Step(74f, 69f, x) * Step(9f, 6f, Mathf.Abs(lz));
            if (elbow > 0f) h += 0.17f * elbow * Creases(0.05f * lz * lz - x, lz, 1.5f, 11f);
            float knee = Bump(x - 80.6f, 1.6f) + Bump(x - 88f, 1.6f);
            if (x > 74f && Mathf.Abs(lz) < 6f) h += 0.13f * knee * Creases(x - 0.05f * lz * lz, lz, 0.95f, 19f);
            float right = ToLine(x, z, 58f, -31f, 68f, -34.5f, out _);
            if (right < 9f) h += 0.17f * Step(9f, 5f, right) * Creases(x * 0.957f - z * 0.29f, z, 1.5f, 27f);
            float ex = x + 57f, ez = side - 36f, round = Mathf.Sqrt(ex * ex + ez * ez) - 23f, thigh = Step(-2f, 10f, ex) * Bump(round - 1.5f, 3.6f);
            if (thigh > 0.02f) h += 0.20f * thigh * Creases(round, ez, 1.8f, 35f);
            float sides = Step(12f, 22f, side) * Step(0.98f, 0.85f, r) * Step(-62f, -45f, x) * Step(64f, 50f, x);
            if (sides > 0f) h += 0.055f * sides * Creases(x + 0.004f * side * side, side * 0.6f, 2.7f, 43f);
            return h;
        }

        /// <summary>How the colour of the skin is dappled, -1 (greyer) to 1 (pinker): soft blotches of some metres with smaller ones in them.</summary>
        public static float Mottle(float x, float z)
        {
            float a = 0.55f * Noise(x, z, 7.5f, 51f) + 0.60f * Noise(x, z, 2.9f, 53f) + 0.38f * Noise(x, z, 1.15f, 57f);
            return Mathf.Clamp(1.35f * a, -1f, 1f);
        }
    }
}

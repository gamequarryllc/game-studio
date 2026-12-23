using NUnit.Framework;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class FleeceTests
    {
        [Test]
        public void LumpsShapeTheFleeceWithoutAddingWool()
        {
            double sum = 0, low = 9, high = -9; int n = 0;
            for (float z = -60f; z < 60f; z += 0.7f)
            for (float x = -90f; x < 90f; x += 0.7f)
            {
                float h = SheepShape.Lumps(x, z, 3f);
                sum += h; n++; low = System.Math.Min(low, h); high = System.Math.Max(high, h);
            }
            Assert.That(sum / n, Is.EqualTo(0.0).Within(0.05), "on average the lumps add no wool");
            Assert.Greater(high - low, 1.0, "they stand out");
        }

        [Test]
        public void AShallowCutFarAwayShowsAndSurvivesASave()
        {
            byte[] saved;
            using (var field = new WoolField(WorldBuilder.PatchOrigin))
            {
                Assert.IsFalse(field.Contains(27f, 41f), "outside the loaded window");
                for (int k = 0; k < 4; k++)
                    field.StripeAnywhere(new Vector2(20f, 40f + k * 0.5f), new Vector2(34f, 40f + k * 0.5f), 0.6f, 0.15f);
                Assert.Less(field.Shorn(27f, 41f), 0.25f, "it takes little of a deep fleece");
                Assert.Greater(field.Bared(27f, 41f), 0.8f, "but the ground reads as cut");
                Assert.AreEqual(0f, field.Bared(27f, 50f), "and nowhere else does");
                saved = field.ExportCut();
            }
            using var again = new WoolField(WorldBuilder.PatchOrigin);
            again.ImportCut(saved);
            Assert.Greater(again.Bared(27f, 41f), 0.8f);
            again.Regrow();
            Assert.AreEqual(0f, again.Bared(27f, 41f), "a new fleece covers it");
        }

        [Test]
        public void TheShornSkinHasItsTextures([Values("ShornSkin", "ShornBroad")] string name)
        {
            var tex = Resources.Load<Texture2D>("Textures/" + name);
            Assert.IsNotNull(tex); Assert.AreEqual(TextureWrapMode.Repeat, tex.wrapMode);
            Assert.Greater(tex.mipmapCount, 1, "or it shimmers"); Assert.IsFalse(tex.isDataSRGB, "slopes, not colours");
        }

        /// <summary>The bones and folds under the skin only bend its light: they must fit the texture they are baked into, and show on back, flank and leg.</summary>
        [Test]
        public void TheFormUnderTheSkinFitsItsTexture()
        {
            int steep = 0, all = 0; float back = 0f, flank = 0f, leg = 0f;
            for (float z = -60f; z < 66f; z += 1.5f)
            for (float x = -90f; x < 114f; x += 1.5f)
            {
                if (SheepShape.Skin(x, z) <= 0.1f) continue;
                float here = SkinForm.Relief(x, z), dx = SkinForm.Relief(x + 0.5f, z) - SkinForm.Relief(x - 0.5f, z), dz = SkinForm.Relief(x, z + 0.5f) - SkinForm.Relief(x, z - 0.5f);
                Assert.Less(Mathf.Abs(here), 4f, $"at {x}, {z}"); Assert.LessOrEqual(Mathf.Abs(SkinForm.Mottle(x, z)), 1f); Assert.Less(Mathf.Abs(SkinForm.Fine(x, z)), 0.6f, $"at {x}, {z}");
                all++; float slope = Mathf.Max(Mathf.Abs(dx), Mathf.Abs(dz)); if (slope > SkinForm.Steepest) steep++;
                if (Mathf.Abs(z) < 4f && Mathf.Abs(x) < 40f) back = Mathf.Max(back, slope);
                if (Mathf.Abs(z - 32f) < 6f && x > 0f && x < 30f) flank = Mathf.Max(flank, slope);
                if (Mathf.Abs(z - 45f) < 4f && x > 75f && x < 105f) leg = Mathf.Max(leg, slope);
            }
            Assert.Less(steep, all / 100, "too steep for the texture"); Assert.Greater(back, 0.2f); Assert.Greater(flank, 0.2f); Assert.Greater(leg, 0.2f);
        }
    }
}

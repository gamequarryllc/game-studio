using NUnit.Framework;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    /// <summary>The fine grid follows the player over the whole sheep and keeps every cut.</summary>
    public class WoolStreamTests
    {
        static readonly Vector2 Leg = new Vector2(101f, 45f);

        [Test]
        public void CutsSurviveTheWindowMovingAwayAndBack()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            float before = field.WoolDepth(Leg.x, Leg.y);
            field.Stripe(Leg - Vector2.right * 2f, Leg + Vector2.right * 2f, 0.6f, 0.4f);
            float after = field.WoolDepth(Leg.x, Leg.y);
            Assert.Less(after, before - 0.1f);

            field.Follow(new Vector3(20f, 0f, 0f), immediate: true); // over the back, far from the leg
            Assert.IsFalse(field.Contains(Leg.x, Leg.y));
            Assert.Greater(field.Shorn(Leg.x, Leg.y), 0.5f, "the shorn map remembers the stripe");
            Assert.Less(field.WoolDepthAnywhere(Leg.x, Leg.y), before * 0.5f);

            field.Follow(new Vector3(Leg.x, 0f, Leg.y), immediate: true);
            Assert.IsTrue(field.Contains(Leg.x, Leg.y));
            Assert.AreEqual(after, field.WoolDepth(Leg.x, Leg.y), 1e-4f, "the cut came back");
        }

        [Test]
        public void TheBackCanBeCut()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            var back = new Vector3(10f, 0f, 0f);
            Assert.IsFalse(field.Contains(back.x, back.z));
            field.Follow(back, immediate: true);
            Assert.IsTrue(field.Contains(back.x, back.z));
            float before = field.WoolDepth(back.x, back.z);
            Assert.Greater(before, 0.3f, "the back is woolly");
            Assert.Greater(field.Snip(new Vector2(back.x, back.z), 0.4f, 0.1f, 1), 0.0);
        }

        [Test]
        public void StoredTilesSurviveASave()
        {
            using var a = new WoolField(WorldBuilder.PatchOrigin);
            using var b = new WoolField(WorldBuilder.PatchOrigin);
            a.Stripe(Leg - Vector2.right * 2f, Leg + Vector2.right * 2f, 0.6f, 0.4f);
            a.Follow(new Vector3(20f, 0f, 0f), immediate: true); // the cut tile is now only in the store
            b.ImportCut(a.ExportCut());
            Assert.Greater(b.Shorn(Leg.x, Leg.y), 0.5f);
            Assert.AreEqual(a.Shorn(Leg.x, Leg.y), b.Shorn(Leg.x, Leg.y), 0.01f);
            b.Follow(new Vector3(20f, 0f, 0f), immediate: true);
            b.Follow(new Vector3(Leg.x, 0f, Leg.y), immediate: true);
            a.Follow(new Vector3(Leg.x, 0f, Leg.y), immediate: true);
            Assert.AreEqual(a.WoolDepth(Leg.x, Leg.y), b.WoolDepth(Leg.x, Leg.y), 1e-4f);
        }

        [Test]
        public void HelpersCutOutsideTheWindowAndItShowsWhenThePlayerComes()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            var back = new Vector2(10f, 0f);
            Assert.IsFalse(field.Contains(back.x, back.y));
            double got = 0;
            for (int k = 0; k < 20; k++) got += field.StripeAnywhere(back + Vector2.right * (k * 0.2f), back + Vector2.right * ((k + 1) * 0.2f), 0.8f, 0.15f);
            // 4 m x 0.8 m x 0.15 m is 0.48 m3, 48 wool (less the soft edges).
            Assert.That(got, Is.InRange(38.0, 50.0));
            Assert.Greater(field.Shorn(back.x + 2f, back.y), 0.0f, "the far body shows it");
            field.Follow(new Vector3(back.x, 0f, back.y), immediate: true);
            float orig = field.OriginalSurface(back.x + 2f, back.y), now = field.SurfaceHeight(back.x + 2f, back.y);
            Assert.AreEqual(0.15f, orig - now, 0.02f, "one bite off where the bot drove");
        }

        /// <summary>However far the loading is behind, a frame waits only for the wool about the player's feet, not for all that was queued before it.</summary>
        [Test]
        public void OnlyTheWoolAtHandIsWaitedFor()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            var mid = field.Origin + Vector2.one * (WoolField.Size * 0.5f); // 16 m from it to the edge
            field.Follow(new Vector3(mid.x + 14f, 0f, mid.y + 8f)); // 12 m past the edge lie the new tiles' far ends, 2 m the nearest
            field.Pump(0f);
            Assert.IsTrue(field.Contains(mid.x + 14f + 5f, mid.y + 8f), "within reach it is there");
            Assert.IsTrue(field.Loading); Assert.IsFalse(field.Contains(mid.x + 14f + 11f, mid.y + 8f), "the rest is left for later");
            while (field.Loading) field.Pump();
            Assert.IsTrue(field.Contains(mid.x + 14f + 11f, mid.y + 8f));
        }

        [Test]
        public void SmallStepsDoNotReloadTheWindow()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            var o = field.Origin;
            field.Follow(new Vector3(o.x + WoolField.Size * 0.5f + 2.5f, 0f, o.y + WoolField.Size * 0.5f));
            Assert.AreEqual(o, field.Origin);
            field.Follow(new Vector3(o.x + WoolField.Size * 0.5f + 7f, 0f, o.y + WoolField.Size * 0.5f));
            Assert.AreNotEqual(o, field.Origin);
            Assert.IsTrue(field.Loading, "new tiles load over the next frames");
            while (field.Loading) field.Pump();
            Assert.AreEqual(field.Origin, field.Ready.position);
        }

        [Test]
        public void WoolLoadedOnTheMoveIsTheSameAsWoolLoadedAtOnce()
        {
            using var walked = new WoolField(WorldBuilder.PatchOrigin); using var jumped = new WoolField(WorldBuilder.PatchOrigin);
            var from = walked.Origin + Vector2.one * (WoolField.Size * 0.5f); var to = from + new Vector2(-24f, -10f);
            for (int k = 1; k <= 60; k++)
            {
                var p = Vector2.Lerp(from, to, k / 60f);
                walked.Follow(new Vector3(p.x, 0f, p.y)); walked.Pump(); // turned round before it is done, more than once
            }
            var clock = System.Diagnostics.Stopwatch.StartNew();
            while (walked.Loading && clock.ElapsedMilliseconds < 20000) { walked.Pump(); System.Threading.Thread.Yield(); }
            Assert.IsFalse(walked.Loading);
            jumped.Follow(new Vector3(walked.Origin.x + WoolField.Size * 0.5f, 0f, walked.Origin.y + WoolField.Size * 0.5f), immediate: true);
            Assert.AreEqual(jumped.Origin, walked.Origin);
            for (int i = 0; i < 900; i++)
            {
                float x = walked.Origin.x + 0.7f + (i % 30) * 1.03f, z = walked.Origin.y + 0.7f + (i / 30) * 1.03f;
                Assert.AreEqual(jumped.SkinHeight(x, z), walked.SkinHeight(x, z)); Assert.AreEqual(jumped.SurfaceHeight(x, z), walked.SurfaceHeight(x, z));
            }
        }

        /// <summary>However fast you go and however busy the machine, the wool round your feet is there: else you sink, and pop up when it comes.</summary>
        [Test]
        public void WoolUnderfootIsNeverLate()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            var from = field.Origin + Vector2.one * (WoolField.Size * 0.5f); var to = from + new Vector2(-90f, -30f);
            for (int k = 1; k <= 190; k++)
            {
                var p = Vector2.Lerp(from, to, k / 190f); // half a metre a frame, and not a moment between frames
                field.Follow(new Vector3(p.x, 0f, p.y)); field.Pump();
                for (int a = 0; a < 8; a++) Assert.IsTrue(field.Contains(p.x + 5f * Mathf.Cos(a * 0.785f), p.y + 5f * Mathf.Sin(a * 0.785f)), $"at step {k}");
            }
        }

        [Test]
        public void ItGrowsBackEverywhere()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            float before = field.WoolDepth(Leg.x, Leg.y);
            field.Stripe(Leg - Vector2.right * 2f, Leg + Vector2.right * 2f, 0.6f, 0.4f);
            field.Follow(new Vector3(20f, 0f, 0f), immediate: true);
            field.Snip(new Vector2(20f, 0f), 0.4f, 0.1f, 1);
            field.Regrow();
            Assert.AreEqual(0f, field.Shorn(Leg.x, Leg.y), 1e-3f);
            Assert.AreEqual(0f, field.Shorn(20f, 0f), 1e-3f);
            field.Follow(new Vector3(Leg.x, 0f, Leg.y), immediate: true);
            Assert.AreEqual(before, field.WoolDepth(Leg.x, Leg.y), 1e-4f, "the leg is woolly again");
        }
    }
}

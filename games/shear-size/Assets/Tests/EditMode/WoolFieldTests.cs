using NUnit.Framework;
using ShearSize.Wool;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Tests
{
    public class WoolFieldTests
    {
        static readonly Vector2 Fringe = new Vector2(116.95f, 48.4f);

        [Test]
        public void SnipRemovesWoolAndStopsAtStubble()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            float before = field.WoolDepth(Fringe.x, Fringe.y);
            Assert.Greater(before, 0.2f, "the hoof fringe starts woolly");
            double removed = field.Snip(Fringe, 0.4f, 0.04f, 1);
            Assert.Greater(removed, 0.0);
            for (int k = 0; k < 40; k++) field.Snip(Fringe, 0.4f, 0.04f, k + 2);
            float after = field.WoolDepth(Fringe.x, Fringe.y);
            Assert.That(after, Is.InRange(0.003f, 0.006f), "cut down to about 4 mm of stubble");
        }

        [Test]
        public void StripeCutsTheLegInOnePass()
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            field.Stripe(new Vector2(96f, 45f), new Vector2(106f, 45f), 0.6f, 0.4f);
            Assert.Less(field.WoolDepth(101f, 45f), 0.1f);
        }

        /// <summary>The bar's sums, cell by cell, against its plain description: a capsule with soft edges, never below the stubble; and the wool paid is the wool gone.</summary>
        [Test]
        public void AStripeTakesWhatItsBarCovers([Values(0.9f, 4.2f, 7.2f)] float width, [Values(0.05f, 0.6f)] float bite)
        {
            using var field = new WoolField(WorldBuilder.PatchOrigin);
            Vector2 a = new Vector2(100.3f, 45.1f), b = new Vector2(100.5f, 45.25f); const float c = WoolField.Cell; float half = width * 0.5f;
            int n = Mathf.CeilToInt(width / c) + 24, i0 = Mathf.FloorToInt((a.x - half) / c) - 8, j0 = Mathf.FloorToInt((a.y - half) / c) - 8;
            var was = new float[n, n]; double gone = 0;
            for (int j = 0; j < n; j++) for (int i = 0; i < n; i++) was[j, i] = field.WoolDepth((i0 + i + 0.5f) * c, (j0 + j + 0.5f) * c);
            double paid = field.Stripe(a, b, width, bite);
            for (int j = 0; j < n; j++) for (int i = 0; i < n; i++)
            {
                var p = new Vector2((i0 + i + 0.5f) * c, (j0 + j + 0.5f) * c); float t = Mathf.Clamp01(Vector2.Dot(p - a, b - a) / (b - a).sqrMagnitude), d = Vector2.Distance(p, a + (b - a) * t) / half;
                float take = d >= 1f ? 0f : bite * (d < 0.9f ? 1f : 0.5f + 0.5f * Mathf.Cos((d - 0.9f) / 0.1f * Mathf.PI)), now = field.WoolDepth(p.x, p.y);
                Assert.AreEqual(Mathf.Max(Mathf.Min(was[j, i], 0.004f), was[j, i] - take), now, 0.004f, $"{p}, {d:F2} of the way out"); gone += was[j, i] - now;
            }
            Assert.Greater(paid, 0.0); Assert.AreEqual(gone * c * c / WoolField.WoolUnitM3, paid, paid * 0.01);
        }

        /// <summary>By name only: what one frame of cutting costs the processor with each machine's bar.</summary>
        [Test, Explicit]
        public void WhatAFrameOfCuttingCosts()
        {
            foreach (float width in new[] { 3f, 3.8f, 6f, 4.2f, 5.4f, 7.2f })
            {
                using var field = new WoolField(new Vector2(40f, 0f)); var ms = new System.Collections.Generic.List<double>(); var w = new System.Diagnostics.Stopwatch();
                for (int i = 0; i < 200; i++)
                {
                    float x = 34f + 12f * (i % 100) / 100f; w.Restart(); field.Stripe(new Vector2(x, 2f), new Vector2(x + 0.15f, 2f), width, 0.05f); ms.Add(w.Elapsed.TotalMilliseconds);
                }
                ms.Sort(); Debug.Log($"[bar] {width} m: middle {ms[100]:F2} ms, worst {ms[199]:F2} ms");
            }
        }
    }
}

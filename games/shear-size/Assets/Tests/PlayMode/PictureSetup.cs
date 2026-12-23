using NUnit.Framework;
using ShearSize.UI;
using UnityEngine;

namespace ShearSize.Tests
{
    /// <summary>When the tests take pictures ($SHOTS_DIR), the HUD keeps clear of an iPhone 15 Pro's notch and home bar, as on the phone.</summary>
    [SetUpFixture]
    public class PictureSetup
    {
        [OneTimeSetUp]
        public void Begin()
        {
            if (!string.IsNullOrEmpty(System.Environment.GetEnvironmentVariable("SHOTS_DIR")))
                Hud.SafeOverride = new Rect(59f / 852f, 21f / 393f, 1f - 118f / 852f, 1f - 21f / 393f);
        }

        [OneTimeTearDown]
        public void End() => Hud.SafeOverride = null;
    }
}

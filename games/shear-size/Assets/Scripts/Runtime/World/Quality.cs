using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace ShearSize.World
{
    /// <summary>
    /// Two graphics levels. High is the game as designed; Medium keeps older phones smooth with
    /// fewer pixels, fewer edge samples, thinner grass and simpler, shorter shadows. The phone picks one
    /// the first time; the player can change it in Settings.
    /// </summary>
    public static class Quality
    {
        public enum Level { Medium, High }

        const string Key = "set.graphics";

        public static Level Current
        {
            get => PlayerPrefs.HasKey(Key) ? (Level)PlayerPrefs.GetInt(Key) : For(SystemInfo.deviceModel);
            set { PlayerPrefs.SetInt(Key, (int)value); PaceKeeper.Restart(); Apply(value); } // what the other level had to give up says nothing about this one
        }

        /// <summary>
        /// Medium for iPhones before the A16 chip. Apple's model number is "iPhone15,x" for the
        /// first phones with one (14 Pro, 15) and "iPhone16,x" for the 15 Pro.
        /// </summary>
        public static Level For(string deviceModel)
        {
            const string phone = "iPhone";
            if (deviceModel == null || !deviceModel.StartsWith(phone)) return Level.High;
            int comma = deviceModel.IndexOf(',');
            if (comma < 0 || !int.TryParse(deviceModel.Substring(phone.Length, comma - phone.Length), out int generation)) return Level.High;
            return generation >= 15 ? Level.High : Level.Medium;
        }

        public static void Apply(Level level)
        {
            bool high = level == Level.High;
            Grass.Density = high ? 1f : 0.6f;
            if (!(GraphicsSettings.currentRenderPipeline is UniversalRenderPipelineAsset urp)) return;
            var step = Pace.Steps[PaceKeeper.Now?.At ?? 0];
            urp.msaaSampleCount = Mathf.Min(high ? 4 : 2, step.Msaa);
            urp.renderScale = (high ? 0.9f : 0.8f) * step.Scale;
            urp.shadowDistance = (high ? 110f : 80f) * step.Shadows;
            // Two shadow steps for four on Medium: the sheep is drawn into each. The near one reaches 12 m, so what stands close stays crisp.
            urp.shadowCascadeCount = high ? 4 : 2; urp.cascade2Split = 0.15f;
            if (PaceKeeper.Now != null) Application.targetFrameRate = PaceKeeper.Now.Target;
        }
    }
}

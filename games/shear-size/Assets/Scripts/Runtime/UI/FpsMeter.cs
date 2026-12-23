using UnityEngine;
using UnityEngine.UI;
using ShearSize.World;

namespace ShearSize.UI
{
    /// <summary>
    /// A small frame-rate readout for device testing: average fps and ms over half a second,
    /// plus the slowest frame in that window, and what the picture is drawn with, so that one
    /// screenshot from a phone tells the whole story. Off by default; tap PAUSED in the pause menu to
    /// toggle it (kept in PlayerPrefs).
    /// </summary>
    public sealed class FpsMeter : MonoBehaviour
    {
        public static bool On { get => PlayerPrefs.GetInt("set.fps", 0) == 1; set => PlayerPrefs.SetInt("set.fps", value ? 1 : 0); }

        Text text;
        float acc, worst;
        int frames;

        public static FpsMeter Create(Hud hud)
        {
            var m = hud.gameObject.AddComponent<FpsMeter>();
            m.text = Style.Text("Fps", hud.SafeFrame(hud.transform), 13, TextAnchor.UpperCenter, new Vector2(0.5f, 1), new Vector2(0, -8), new Vector2(420, 36), Style.Cream);
            m.text.raycastTarget = false;
            m.text.gameObject.SetActive(On);
            return m;
        }

        static string Drawing()
        {
            var urp = UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline as UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset;
            var pace = PaceKeeper.Now;
            return $"{Quality.Current.ToString().ToUpperInvariant()}{(pace == null ? "" : $" -{pace.At}")}  SCALE {(urp == null ? 1f : urp.renderScale):0.00}  WOOL LAYERS {Wool.WoolView.NearLayers}"
                + (pace == null || pace.Drawn < 0.1f ? "" : $"  GPU {pace.Drawn:0.0} MS");
        }

        void Update()
        {
            bool on = On && Application.isPlaying;
            if (text.gameObject.activeSelf != on) text.gameObject.SetActive(on);
            if (!on) return;
            float dt = Time.unscaledDeltaTime;
            acc += dt; frames++; if (dt > worst) worst = dt;
            if (acc < 0.5f) return;
            float ms = acc / frames * 1000f;
            text.text = $"{1000f / ms:0} FPS  {ms:0.0} MS  WORST {worst * 1000f:0} MS  CAP {Application.targetFrameRate}\n{Drawing()}";
            acc = 0f; frames = 0; worst = 0f;
        }
    }
}

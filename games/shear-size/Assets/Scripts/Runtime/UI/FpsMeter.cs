using UnityEngine;
using UnityEngine.UI;
using ShearSize.World;

namespace ShearSize.UI
{
    /// <summary>
    /// A small frame-rate readout for device testing: average fps and ms over half a second,
    /// plus the slowest frame in that window, and what the picture is drawn with, so that one
    /// screenshot from a phone tells the whole story. While it is on, slow frames are also written to the log.
    /// Off by default; FRAME RATE in the pause menu toggles it (kept in PlayerPrefs).
    /// </summary>
    public sealed class FpsMeter : MonoBehaviour
    {
        public static bool On { get => PlayerPrefs.GetInt("set.fps", 0) == 1; set => PlayerPrefs.SetInt("set.fps", value ? 1 : 0); }

        /// <summary>WORST leaves out the first seconds after a load, whose slow frames say nothing about play.</summary>
        public const float SettleTime = 2f;
        /// <summary>A frame longer than this (seconds) is written to the log.</summary>
        public const float SlowFrame = 0.050f;

        RectTransform pill;
        Text text;
        float acc, worst, up, sinceLogged = 99f, slowest;
        int frames, unlogged;

        public static FpsMeter Create(Hud hud)
        {
            var m = hud.gameObject.AddComponent<FpsMeter>();
            // Under the banner's place, between the shorn bar and the goal card: that is all the room an SE has. It hides with the panels in menus.
            m.pill = Style.Rect("FpsPill", hud.Safe, new Vector2(0.5f, 1), new Vector2(-5, -76 - 18), new Vector2(238, 36));
            var back = m.pill.gameObject.AddComponent<Image>();
            back.sprite = Style.Pill; back.type = Image.Type.Sliced; back.pixelsPerUnitMultiplier = 1f; back.color = new Color(0, 0, 0, 0.70f); back.raycastTarget = false;
            m.pill.gameObject.AddComponent<CanvasGroup>().ignoreParentGroups = true; // stays readable while the panels fade for a new robot
            m.text = Style.Text("Fps", m.pill, 12, TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(222, 34), Style.Cream, false);
            m.pill.gameObject.SetActive(false);
            return m;
        }

        public static string Line(float ms, float worstMs, int cap) => $"{1000f / ms:0} FPS  {ms:0.0} MS  WORST {worstMs:0} MS  CAP {(cap > 0 ? cap.ToString() : "OFF")}";

        static string Drawing()
        {
            var urp = UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline as UnityEngine.Rendering.Universal.UniversalRenderPipelineAsset;
            var pace = PaceKeeper.Now;
            return $"{Quality.Current.ToString().ToUpperInvariant()}{(pace == null ? "" : $" -{pace.At}")}  SCALE {(urp == null ? 1f : urp.renderScale):0.00}  WOOL {Wool.WoolView.NearLayers}"
                + (pace == null || pace.Drawn < 0.1f ? "" : $"  GPU {pace.Drawn:0.0} MS");
        }

        void Update()
        {
            float dt = Time.unscaledDeltaTime; bool settling = up < SettleTime; up += dt;
            bool on = On;
            if (pill.gameObject.activeSelf != on) { pill.gameObject.SetActive(on); acc = worst = 0f; frames = 0; }
            if (!on) return;
            Log(dt, settling);
            acc += dt; frames++; if (dt > worst && !settling) worst = dt;
            if (acc < 0.5f) return;
            float ms = acc / frames * 1000f;
            text.text = Line(ms, worst * 1000f, Application.targetFrameRate) + "\n" + Drawing();
            acc = 0f; frames = 0; worst = 0f;
        }

        /// <summary>Slow frames, a line a second at most: the ones in between are counted into the next line.</summary>
        void Log(float dt, bool settling)
        {
            sinceLogged += dt;
            if (dt > SlowFrame) { unlogged++; slowest = Mathf.Max(slowest, dt); }
            if (unlogged == 0 || sinceLogged < 1f) return;
            Debug.Log($"[slow] {Time.realtimeSinceStartup:0.00} s: {(unlogged == 1 ? "a frame" : unlogged + " frames, the longest")} of {slowest * 1000f:0} ms{(settling ? " (loading)" : "")}");
            sinceLogged = 0f; unlogged = 0; slowest = 0f;
        }
    }
}

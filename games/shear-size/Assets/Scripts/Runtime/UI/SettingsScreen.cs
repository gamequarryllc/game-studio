using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.UI;

namespace ShearSize.UI
{
    /// <summary>
    /// Pause and settings: sound, haptics, look sensitivity, left-handed controls,
    /// graphics level, special offers and restore purchases. Choices are kept in PlayerPrefs.
    /// </summary>
    public sealed class SettingsScreen : MonoBehaviour
    {
        Hud hud;
        RectTransform root;
        Button sound, haptics, lefty, oneThumb, graphics;
        Text sensText;

        public bool IsOpen => root != null && root.gameObject.activeSelf;

        public static bool SoundOn { get => PlayerPrefs.GetInt("set.sound", 1) == 1; set { PlayerPrefs.SetInt("set.sound", value ? 1 : 0); AudioListener.volume = value ? 1f : 0f; } }
        public static bool HapticsOn { get => PlayerPrefs.GetInt("set.haptics", 1) == 1; set { PlayerPrefs.SetInt("set.haptics", value ? 1 : 0); Haptics.Enabled = value; } }
        public static float Sensitivity { get => PlayerPrefs.GetFloat("set.sens", 1f); set { PlayerPrefs.SetFloat("set.sens", value); PlayerInput.Sensitivity = value; } }
        public static bool LeftHanded { get => PlayerPrefs.GetInt("set.lefty", 0) == 1; set => PlayerPrefs.SetInt("set.lefty", value ? 1 : 0); }
        public static bool OneThumb { get => PlayerPrefs.GetInt("set.onethumb", 0) == 1; set { PlayerPrefs.SetInt("set.onethumb", value ? 1 : 0); PlayerController.OneThumb = value; } }

        public static void Apply(PlayerInput input)
        {
            AudioListener.volume = SoundOn ? 1f : 0f;
            Haptics.Enabled = HapticsOn;
            PlayerInput.Sensitivity = Sensitivity;
            PlayerController.OneThumb = OneThumb;
            if (input != null) input.LeftHanded = LeftHanded;
        }

        public static SettingsScreen Create(Hud hud)
        {
            var s = hud.gameObject.AddComponent<SettingsScreen>();
            s.hud = hud;
            s.Build();
            return s;
        }

        void Build()
        {
            root = Style.Stretch("Settings", hud.transform);
            var dim = root.gameObject.AddComponent<Image>(); dim.color = new Color(0, 0, 0, 0.85f); dim.raycastTarget = true;
            // 369 points are left between the top and the home bar of a notched iPhone.
            var panel = Style.Rect("Panel", hud.SafeFrame(root), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(420, 360));
            Style.PanelOn(panel, Style.PanelDeep).raycastTarget = true;
            var title = Style.Text("Title", panel, 26, TextAnchor.MiddleCenter, new Vector2(0.5f, 1), new Vector2(0, -24), new Vector2(300, Style.MinTap));
            title.text = "PAUSED";
            // Tapping the title toggles the frame-rate readout, for testing on a phone.
            title.raycastTarget = true;
            var titleBtn = title.gameObject.AddComponent<Button>(); titleBtn.transition = Selectable.Transition.None;
            titleBtn.onClick.AddListener(() => FpsMeter.On = !FpsMeter.On);
            Style.Button("Close", panel, new Vector2(1, 1), new Vector2(-30, -24), new Vector2(44, 44), "X", new Color(1, 1, 1, 0.12f), Close, 20);

            float y = -68;
            sound = Row(panel, "SOUND", y, () => { SoundOn = !SoundOn; Refresh(); }); y -= 44;
            haptics = Row(panel, "HAPTICS", y, () => { HapticsOn = !HapticsOn; Refresh(); }); y -= 44;
            lefty = Row(panel, "STICK ON THE RIGHT", y, () => { LeftHanded = !LeftHanded; if (hud.Input != null) hud.Input.LeftHanded = LeftHanded; Refresh(); }); y -= 44;
            oneThumb = Row(panel, "TURN WITH THE STICK", y, () => { OneThumb = !OneThumb; Refresh(); }); y -= 44;
            graphics = Row(panel, "GRAPHICS", y, () => { Quality.Current = Quality.Current == Quality.Level.High ? Quality.Level.Medium : Quality.Level.High; Refresh(); }); y -= 44;

            Style.Text("Sens", panel, 17, TextAnchor.MiddleLeft, new Vector2(0, 1), new Vector2(30 + 110, y), new Vector2(220, 24)).text = "LOOK SPEED";
            Style.Button("Slower", panel, new Vector2(1, 1), new Vector2(-30 - 132, y), new Vector2(44, 38), "-", new Color(1, 1, 1, 0.12f), () => { Sensitivity = Mathf.Max(0.5f, Sensitivity - 0.1f); Refresh(); }, 22);
            sensText = Style.Text("SensValue", panel, 18, TextAnchor.MiddleCenter, new Vector2(1, 1), new Vector2(-30 - 82, y), new Vector2(56, 24), Style.Gold);
            Style.Button("Faster", panel, new Vector2(1, 1), new Vector2(-30 - 32, y), new Vector2(44, 38), "+", new Color(1, 1, 1, 0.12f), () => { Sensitivity = Mathf.Min(2f, Sensitivity + 0.1f); Refresh(); }, 22);

            Style.Button("Restore", panel, new Vector2(0.5f, 0), new Vector2(-100, 28), new Vector2(180, 44), "RESTORE PURCHASES", new Color(1, 1, 1, 0.12f), () => hud.GetComponent<Monetization>()?.RestoreAll(), 14);
            Style.Button("Resume", panel, new Vector2(0.5f, 0), new Vector2(100, 28), new Vector2(180, 44), "RESUME", Style.Go, Close, 18);
            root.gameObject.SetActive(false);
        }

        Button Row(RectTransform panel, string label, float y, System.Action click)
        {
            Style.Text(label, panel, 17, TextAnchor.MiddleLeft, new Vector2(0, 1), new Vector2(30 + 110, y), new Vector2(220, 24)).text = label;
            return Style.Button(label + "Toggle", panel, new Vector2(1, 1), new Vector2(-30 - 50, y), new Vector2(100, 38), "ON", Style.Go, click, 16);
        }

        void Refresh()
        {
            Toggle(sound, SoundOn); Toggle(haptics, HapticsOn); Toggle(lefty, LeftHanded); Toggle(oneThumb, OneThumb);
            Toggle(graphics, Quality.Current == Quality.Level.High);
            Style.SetLabel(graphics, Quality.Current == Quality.Level.High ? "HIGH" : "MEDIUM");
            sensText.text = Sensitivity.ToString("0.0") + "x";
        }

        static void Toggle(Button b, bool on)
        {
            b.GetComponent<Image>().color = on ? Style.Go : new Color(1, 1, 1, 0.12f);
            Style.SetLabel(b, on ? "ON" : "OFF");
        }

        public void Open()
        {
            root.gameObject.SetActive(true);
            root.SetAsLastSibling();
            Time.timeScale = 0f;
            Refresh();
        }

        public void Close()
        {
            root.gameObject.SetActive(false);
            Time.timeScale = 1f;
        }
    }
}

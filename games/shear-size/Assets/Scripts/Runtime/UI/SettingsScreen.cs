using ShearSize.Play;
using ShearSize.World;
using UnityEngine;
using UnityEngine.UI;

namespace ShearSize.UI
{
    /// <summary>
    /// Pause and settings: sound, music, haptics, look speed, field of view, left-handed controls,
    /// graphics level, special offers and restore purchases. Choices are kept in PlayerPrefs.
    /// </summary>
    public sealed class SettingsScreen : MonoBehaviour
    {
        Hud hud;
        RectTransform root;
        Button sound, music, haptics, lefty, oneThumb, graphics;
        Text sensText, fovText;

        public bool IsOpen => root != null && root.gameObject.activeSelf;

        public static bool SoundOn { get => PlayerPrefs.GetInt("set.sound", 1) == 1; set { PlayerPrefs.SetInt("set.sound", value ? 1 : 0); AudioListener.volume = value ? 1f : 0f; } }
        /// <summary>Music alone; SOUND off silences this too.</summary>
        public static bool MusicOn { get => PlayerPrefs.GetInt("set.music", 1) == 1; set { PlayerPrefs.SetInt("set.music", value ? 1 : 0); Music.On = value; } }
        public static bool HapticsOn { get => PlayerPrefs.GetInt("set.haptics", 1) == 1; set { PlayerPrefs.SetInt("set.haptics", value ? 1 : 0); Haptics.Enabled = value; } }
        public static float Sensitivity { get => PlayerPrefs.GetFloat("set.sens", 1f); set { PlayerPrefs.SetFloat("set.sens", value); PlayerInput.Sensitivity = value; } }
        /// <summary>Vertical field of view in degrees, before the sprint and the snips add theirs.</summary>
        public static float FieldOfView
        {
            get => Mathf.Clamp(PlayerPrefs.GetFloat("set.fov", PlayerController.DefaultFov), PlayerController.MinFov, PlayerController.MaxFov);
            set { PlayerPrefs.SetFloat("set.fov", Mathf.Clamp(value, PlayerController.MinFov, PlayerController.MaxFov)); PlayerController.BaseFov = FieldOfView; }
        }
        public static bool LeftHanded { get => PlayerPrefs.GetInt("set.lefty", 0) == 1; set => PlayerPrefs.SetInt("set.lefty", value ? 1 : 0); }
        public static bool OneThumb { get => PlayerPrefs.GetInt("set.onethumb", 0) == 1; set { PlayerPrefs.SetInt("set.onethumb", value ? 1 : 0); PlayerController.OneThumb = value; } }

        public static void Apply(PlayerInput input)
        {
            AudioListener.volume = SoundOn ? 1f : 0f;
            Music.On = MusicOn;
            Haptics.Enabled = HapticsOn;
            PlayerInput.Sensitivity = Sensitivity;
            PlayerController.OneThumb = OneThumb;
            PlayerController.BaseFov = FieldOfView;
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
            // Two columns: 369 points are left between the top and the home bar of a notched iPhone,
            // and 693 across an SE. Each row has a whole finger's height to itself.
            var panel = Style.Rect("Panel", hud.SafeFrame(root), new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(660, 330));
            Style.PanelOn(panel, Style.PanelDeep).raycastTarget = true;
            var title = Style.Text("Title", panel, 26, TextAnchor.MiddleCenter, new Vector2(0.5f, 1), new Vector2(0, -32), new Vector2(300, Style.MinTap));
            title.text = "PAUSED";
            // Tapping the title toggles the frame-rate readout, for testing on a phone.
            title.raycastTarget = true;
            var titleBtn = title.gameObject.AddComponent<Button>(); titleBtn.transition = Selectable.Transition.None;
            titleBtn.onClick.AddListener(() => FpsMeter.On = !FpsMeter.On);
            Style.Button("Close", panel, new Vector2(1, 1), new Vector2(-50, -32), new Vector2(44, 44), "X", new Color(1, 1, 1, 0.12f), Close, 20);

            const float L = 28, R = 346, Top = -80, Line = 50;
            sound = Row(panel, "SOUND", L, Top, () => { SoundOn = !SoundOn; Refresh(); });
            music = Row(panel, "MUSIC", L, Top - Line, () => { MusicOn = !MusicOn; Refresh(); });
            haptics = Row(panel, "HAPTICS", L, Top - 2 * Line, () => { HapticsOn = !HapticsOn; Refresh(); });
            graphics = Row(panel, "GRAPHICS", L, Top - 3 * Line, () => { Quality.Current = Quality.Current == Quality.Level.High ? Quality.Level.Medium : Quality.Level.High; Refresh(); });
            lefty = Row(panel, "STICK ON THE RIGHT", R, Top, () => { LeftHanded = !LeftHanded; if (hud.Input != null) hud.Input.LeftHanded = LeftHanded; Refresh(); });
            oneThumb = Row(panel, "TURN WITH THE STICK", R, Top - Line, () => { OneThumb = !OneThumb; Refresh(); });

            sensText = Stepper(panel, "LOOK SPEED", "Slower", "Faster", R, Top - 2 * Line, d => Sensitivity = Mathf.Clamp(Sensitivity + 0.1f * d, 0.5f, 2f));
            fovText = Stepper(panel, "FIELD OF VIEW", "Narrower", "Wider", R, Top - 3 * Line, d => FieldOfView += 5f * d);

            Style.Button("Restore", panel, new Vector2(0.5f, 0), new Vector2(-105, 38), new Vector2(190, 46), "RESTORE PURCHASES", new Color(1, 1, 1, 0.12f), () => hud.GetComponent<Monetization>()?.RestoreAll(), 14);
            Style.Button("Resume", panel, new Vector2(0.5f, 0), new Vector2(105, 38), new Vector2(190, 46), "RESUME", Style.Go, Close, 18);
            root.gameObject.SetActive(false);
        }

        const float RowWidth = 286;

        static void Label(RectTransform panel, string label, float x, float y) =>
            Style.Text(label, panel, 17, TextAnchor.MiddleLeft, new Vector2(0, 1), new Vector2(x + 100, y), new Vector2(200, 24)).text = label;

        static Button Row(RectTransform panel, string label, float x, float y, System.Action click)
        {
            Label(panel, label, x, y);
            return Style.Button(label + "Toggle", panel, new Vector2(0, 1), new Vector2(x + RowWidth - 42, y), new Vector2(84, 38), "ON", Style.Go, click, 16);
        }

        /// <summary>A row with - and + round a number; returns the number's text.</summary>
        Text Stepper(RectTransform panel, string label, string less, string more, float x, float y, System.Action<int> step)
        {
            Label(panel, label, x, y);
            var at = new Vector2(0, 1); var fill = new Color(1, 1, 1, 0.12f);
            Style.Button(less, panel, at, new Vector2(x + RowWidth - 122, y), new Vector2(44, 38), "-", fill, () => { step(-1); Refresh(); }, 22);
            Style.Button(more, panel, at, new Vector2(x + RowWidth - 22, y), new Vector2(44, 38), "+", fill, () => { step(1); Refresh(); }, 22);
            return Style.Text(less + "Value", panel, 18, TextAnchor.MiddleCenter, at, new Vector2(x + RowWidth - 72, y), new Vector2(54, 24), Style.Gold);
        }

        void Refresh()
        {
            Toggle(sound, SoundOn); Toggle(music, MusicOn); Toggle(haptics, HapticsOn); Toggle(lefty, LeftHanded); Toggle(oneThumb, OneThumb);
            Toggle(graphics, Quality.Current == Quality.Level.High);
            Style.SetLabel(graphics, Quality.Current == Quality.Level.High ? "HIGH" : "MEDIUM");
            sensText.text = Sensitivity.ToString("0.0") + "x";
            fovText.text = FieldOfView.ToString("0") + "\u00B0";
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

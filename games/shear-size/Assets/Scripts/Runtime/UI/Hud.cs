using ShearSize.Economy;
using ShearSize.Play;
using UnityEngine;
using UnityEngine.UI;

namespace ShearSize.UI
{
    /// <summary>
    /// Feel spec 6: no panels, boxes, gradients or emoji. Text sits on the world with
    /// a soft shadow. Coins top left, "woolly %" under them, the carry line at the
    /// bottom, the goal chip top right (tap to buy), and the reticle dot.
    /// </summary>
    public sealed class Hud : MonoBehaviour
    {
        internal static readonly Color Fleece = new Color(0.937f, 0.914f, 0.863f);   // #EFE9DC
        internal static readonly Color Raddle = new Color(0.710f, 0.224f, 0.169f);   // #B5392B

        public GameState State;
        public Cutter Cutter;
        public System.Action Bought;

        internal Font numbers, labels;
        internal RectTransform Safe => safe;
        RectTransform safe;
        Text coins, woolly, carryText, goalName, goalCount, upgradeLine;
        Image carryFill, goalFill, reticle, coinDisc;
        RectTransform popups;
        float shownCoins;

        /// <param name="captureCamera">Screenshots only: draw into this camera instead of over the screen.</param>
        public static Hud Create(GameState state, Cutter cutter, Camera captureCamera = null)
        {
            var go = new GameObject("Hud");
            var canvas = go.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            if (captureCamera != null)
            {
                canvas.renderMode = RenderMode.ScreenSpaceCamera;
                canvas.worldCamera = captureCamera;
                canvas.planeDistance = 0.2f;
            }
            var scaler = go.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(844, 390); // iPhone landscape, in points
            scaler.matchWidthOrHeight = 1f;
            go.AddComponent<GraphicRaycaster>();
            if (Object.FindAnyObjectByType<UnityEngine.EventSystems.EventSystem>() == null)
            {
                var es = new GameObject("EventSystem");
                es.AddComponent<UnityEngine.EventSystems.EventSystem>();
                es.AddComponent<UnityEngine.InputSystem.UI.InputSystemUIInputModule>();
            }
            var h = go.AddComponent<Hud>();
            h.State = state; h.Cutter = cutter;
            h.Build();
            return h;
        }

        void Build()
        {
            numbers = Resources.Load<Font>("Fonts/BarlowCondensed-SemiBold");
            labels = Resources.Load<Font>("Fonts/BigShouldersStencil-Bold");
            safe = Rect("Safe", transform as RectTransform, Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero);

            // Top left: coins and woolly %.
            // Boxes are centred on their position, so a left-aligned box sits half its width in.
            coinDisc = Img("CoinDisc", safe, new Vector2(0, 1), new Vector2(26, -22), new Vector2(16, 16), Disc(), Fleece);
            coins = Txt("Coins", safe, numbers, 28, TextAnchor.MiddleLeft, new Vector2(0, 1), new Vector2(40 + 120, -22), new Vector2(240, 34));
            woolly = Txt("Woolly", safe, labels, 13, TextAnchor.MiddleLeft, new Vector2(0, 1), new Vector2(18 + 120, -46), new Vector2(240, 18));
            woolly.color = new Color(Fleece.r, Fleece.g, Fleece.b, 0.6f);

            // Bottom centre: carry.
            carryText = Txt("Carry", safe, numbers, 15, TextAnchor.LowerCenter, new Vector2(0.5f, 0), new Vector2(0, 26), new Vector2(160, 20));
            Img("CarryLine", safe, new Vector2(0.5f, 0), new Vector2(0, 16), new Vector2(160, 3), null, new Color(1, 1, 1, 0.25f));
            carryFill = Img("CarryFill", safe, new Vector2(0.5f, 0), new Vector2(0, 16), new Vector2(160, 3), null, Fleece);
            carryFill.type = Image.Type.Filled; carryFill.fillMethod = Image.FillMethod.Horizontal; carryFill.sprite = Square();

            // Top right: the goal chip and an affordable upgrade under it.
            var chip = Rect("GoalChip", safe, new Vector2(1, 1), new Vector2(1, 1), new Vector2(-18 - 75, -36), new Vector2(150, 64));
            var chipButton = chip.gameObject.AddComponent<Button>();
            var hit = chip.gameObject.AddComponent<Image>(); hit.color = new Color(0, 0, 0, 0); // invisible hit target
            chipButton.targetGraphic = hit;
            chipButton.onClick.AddListener(() => { if (State.BuyMainGoal()) Bought?.Invoke(); });
            goalName = Txt("GoalName", chip, labels, 13, TextAnchor.UpperRight, new Vector2(1, 1), new Vector2(-75, -8), new Vector2(150, 16));
            goalCount = Txt("GoalCount", chip, numbers, 20, TextAnchor.UpperRight, new Vector2(1, 1), new Vector2(-75, -28), new Vector2(150, 24));
            Img("GoalLine", chip, new Vector2(1, 1), new Vector2(-60, -46), new Vector2(120, 2), null, new Color(1, 1, 1, 0.25f));
            goalFill = Img("GoalFill", chip, new Vector2(1, 1), new Vector2(-60, -46), new Vector2(120, 2), Square(), Fleece);
            goalFill.type = Image.Type.Filled; goalFill.fillMethod = Image.FillMethod.Horizontal;

            var up = Rect("Upgrade", safe, new Vector2(1, 1), new Vector2(1, 1), new Vector2(-18 - 75, -88), new Vector2(150, 44));
            var upButton = up.gameObject.AddComponent<Button>();
            var upHit = up.gameObject.AddComponent<Image>(); upHit.color = new Color(0, 0, 0, 0);
            upButton.targetGraphic = upHit;
            upButton.onClick.AddListener(() =>
            {
                var u = State.AffordableUpgrade();
                if (u != null && State.TryBuyUpgrade(u.Id)) Bought?.Invoke();
            });
            upgradeLine = Txt("UpgradeLine", up, labels, 13, TextAnchor.MiddleRight, new Vector2(1, 0.5f), new Vector2(-75, 0), new Vector2(150, 20));

            // Reticle: a 4 pt dot, 6% below centre.
            reticle = Img("Reticle", transform as RectTransform, new Vector2(0.5f, 0.44f), Vector2.zero, new Vector2(4, 4), Disc(), Fleece);
            reticle.raycastTarget = false;
            popups = Rect("Popups", transform as RectTransform, Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero);
        }

        void Update() => Refresh();

        public void Refresh()
        {
            var sa = Screen.safeArea;
            if (Screen.width <= 0 || Screen.height <= 0) sa = new Rect(0, 0, 1, 1);
            float sw = Mathf.Max(1, Screen.width), sh = Mathf.Max(1, Screen.height);
            safe.anchorMin = new Vector2(Mathf.Clamp01(sa.xMin / sw), Mathf.Clamp01(sa.yMin / sh));
            safe.anchorMax = new Vector2(Mathf.Clamp01(sa.xMax / sw), Mathf.Clamp01(sa.yMax / sh));
            if (!Application.isPlaying) { safe.anchorMin = Vector2.zero; safe.anchorMax = Vector2.one; }

            // Coins tick up rather than jump.
            float target = (float)State.Coins;
            if (!Application.isPlaying) shownCoins = target;
            shownCoins = target < shownCoins ? target : Mathf.MoveTowards(shownCoins, target, Mathf.Max(20f, (target - shownCoins) * 8f) * Time.deltaTime);
            coins.text = Format(shownCoins);
            double w = State.WoollyPercent;
            woolly.text = (w > 99 ? w.ToString("F3") : w > 90 ? w.ToString("F2") : w.ToString("F1")) + "% WOOLLY";

            int carry = Mathf.FloorToInt(Cutter.Carry + 0.001f);
            int cap = Mathf.RoundToInt(Cutter.CarryCap);
            carryText.text = carry + " / " + cap;
            carryFill.fillAmount = cap > 0 ? Cutter.Carry / Cutter.CarryCap : 0f;
            carryFill.color = Cutter.Full ? Raddle : Fleece;
            carryText.color = Cutter.Full ? Raddle : Fleece;

            var g = State.MainGoal();
            bool hasGoal = g.kind != GameState.GoalKind.None;
            goalName.text = hasGoal ? g.name.ToUpperInvariant() : "";
            goalCount.text = hasGoal ? Format(Mathf.Min((float)State.Coins, (float)g.cost)) + " / " + Format((float)g.cost) : "";
            goalFill.fillAmount = hasGoal ? Mathf.Clamp01((float)(State.Coins / g.cost)) : 0f;
            bool affordable = hasGoal && State.Coins >= g.cost;
            goalFill.color = affordable ? Raddle : Fleece;
            goalCount.color = affordable ? Raddle : Fleece;

            var u = State.AffordableUpgrade();
            upgradeLine.text = u != null ? u.Name.ToUpperInvariant() + "  " + Format((float)State.NextCost(u)) : "";

            var rc = reticle.color; rc.a = Cutter.HasTarget ? 0.8f : 0.35f; reticle.color = rc;
        }

        /// <summary>A world-space "+5" that rises 40 pt over 0.6 s.</summary>
        public void Popup(Vector3 world, double amount, Camera cam)
        {
            if (cam == null || amount <= 0) return;
            var sp = cam.WorldToScreenPoint(world);
            if (sp.z < 0) return;
            var t = Txt("Popup", popups, numbers, 20, TextAnchor.MiddleCenter, Vector2.zero, Vector2.zero, new Vector2(160, 28));
            t.text = "+" + Format((float)amount);
            var scale = (transform as RectTransform).localScale.x;
            t.rectTransform.anchoredPosition = new Vector2(sp.x, sp.y) / Mathf.Max(0.01f, scale);
            t.gameObject.AddComponent<Rise>();
        }

        sealed class Rise : MonoBehaviour
        {
            float age; Text text; Vector2 start;
            void Start() { text = GetComponent<Text>(); start = ((RectTransform)transform).anchoredPosition; }
            void Update()
            {
                age += Time.deltaTime;
                ((RectTransform)transform).anchoredPosition = start + Vector2.up * 40f * Mathf.Clamp01(age / 0.6f);
                var c = text.color; c.a = 1f - Mathf.Clamp01((age - 0.4f) / 0.4f); text.color = c;
                if (age > 0.8f) Destroy(gameObject);
            }
        }

        public static string Format(float v)
        {
            if (v < 1_000_000f) return Mathf.FloorToInt(v).ToString("N0");
            string[] units = { "M", "B", "T" };
            double x = v / 1_000_000.0; int i = 0;
            while (x >= 1000 && i < units.Length - 1) { x /= 1000; i++; }
            return x.ToString(x < 10 ? "F2" : x < 100 ? "F1" : "F0") + units[i];
        }

        // --- building blocks ---------------------------------------------------

        internal static RectTransform Rect(string name, RectTransform parent, Vector2 anchorMin, Vector2 anchorMax, Vector2 pos, Vector2 size)
        {
            var go = new GameObject(name, typeof(RectTransform));
            var r = (RectTransform)go.transform;
            r.SetParent(parent, false);
            r.anchorMin = anchorMin; r.anchorMax = anchorMax;
            r.anchoredPosition = pos; r.sizeDelta = size;
            return r;
        }

        internal static Text Txt(string name, RectTransform parent, Font font, int size, TextAnchor align, Vector2 anchor, Vector2 pos, Vector2 box)
        {
            var r = Rect(name, parent, anchor, anchor, pos, box);
            var t = r.gameObject.AddComponent<Text>();
            t.font = font; t.fontSize = size; t.alignment = align; t.color = Fleece;
            t.horizontalOverflow = HorizontalWrapMode.Overflow; t.verticalOverflow = VerticalWrapMode.Overflow;
            t.raycastTarget = false;
            var sh = r.gameObject.AddComponent<Shadow>();
            sh.effectColor = new Color(0, 0, 0, 0.6f); sh.effectDistance = new Vector2(1, -1);
            return t;
        }

        internal static Image Img(string name, RectTransform parent, Vector2 anchor, Vector2 pos, Vector2 size, Sprite sprite, Color color)
        {
            var r = Rect(name, parent, anchor, anchor, pos, size);
            var i = r.gameObject.AddComponent<Image>();
            i.sprite = sprite; i.color = color; i.raycastTarget = false;
            return i;
        }

        static Sprite disc, square;
        internal static Sprite Disc()
        {
            if (disc != null) return disc;
            const int n = 64;
            var tex = new Texture2D(n, n, TextureFormat.RGBA32, false);
            for (int y = 0; y < n; y++)
            for (int x = 0; x < n; x++)
            {
                float d = Vector2.Distance(new Vector2(x + 0.5f, y + 0.5f), new Vector2(n / 2f, n / 2f));
                tex.SetPixel(x, y, new Color(1, 1, 1, Mathf.Clamp01(n / 2f - d)));
            }
            tex.Apply();
            return disc = Sprite.Create(tex, new Rect(0, 0, n, n), new Vector2(0.5f, 0.5f));
        }
        internal static Sprite Square()
        {
            if (square != null) return square;
            var tex = new Texture2D(4, 4); var px = new Color[16];
            for (int i = 0; i < 16; i++) px[i] = Color.white;
            tex.SetPixels(px); tex.Apply();
            return square = Sprite.Create(tex, new Rect(0, 0, 4, 4), new Vector2(0.5f, 0.5f));
        }
    }
}

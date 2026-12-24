using ShearSize.Economy;
using ShearSize.Play;
using UnityEngine;
using UnityEngine.UI;

namespace ShearSize.UI
{
    /// <summary>
    /// Critique v1, P1. The always-on HUD in rounded panels on an 844 x 390 pt landscape
    /// canvas: coin pill and shorn bar top left; settings and the shop button (with a
    /// badge counting what you can afford) top right, the goal card under it; the bag
    /// bar bottom centre; the tool chip bottom right; a visible stick where the thumb
    /// lands; a basket marker when the bag fills; first-session prompts.
    /// </summary>
    public sealed class Hud : MonoBehaviour
    {
        internal static readonly Color Fleece = Style.Cream;
        internal static readonly Color Raddle = Style.Red;

        public GameState State;
        public Cutter Cutter;
        public PlayerInput Input;
        public PlayerController Player;
        public Camera Cam;
        public System.Action Bought;
        /// <summary>Per-part progress for the shorn bar; without it the bar shows the whole sheep.</summary>
        public ShearSize.World.PartTracker Parts;
        /// <summary>Screenshots only: a normalised safe area to lay out in (an iPhone's notch and home bar).</summary>
        public static UnityEngine.Rect? SafeOverride;

        internal Font numbers, labels;
        internal RectTransform Safe => safe;
        public ShopScreen Shop { get; private set; }
        public SettingsScreen Settings { get; private set; }

        RectTransform safe, shornPanel, popups, stick, stickKnob, marker, prompt, goalCard, aheadRow, bagPanel, banner;
        Text coins, shornText, shornPct, wholeText, wholeLabel, bagText, goalNext, goalName, goalCost, goalAction, aheadName, aheadCost, toolName, promptText, markerText, bannerText, badgeText;
        Image shornFill, wholeFill, bagFill, goalFill, goalBg, reticle, reticleShade, badge, markerArrow;
        RawImage goalIcon, toolIcon;
        Style.Pop coinPop, bagShake;
        Style.Pulse shopPulse, goalPulse;
        double shownCoins;
        bool menu; // the shop, the pause or a card is up
        float bannerAge = 99f, sinceMoved, walked, fullFor;
        int lastTool = -1, lastAffordable, affordableCache;
        int shownPart = -1, shownPctKey = -1, shownWholeKey = -1;
        float affordTimer;
        // What the texts show now, so a string is only built when its number changed.
        double coinsKey = -1, goalCostShown = -1; string aheadShown = ""; RawImage aheadIcon;
        int bagShown = -1, capShown = -1, badgeShown = -1, distanceShown = -1;
        (int tool, int carry, bool baler, int levels, int runs) goalFrom = (-1, 0, false, 0, 0);
        (GameState.GoalKind kind, string name, double cost) goal;
        string goalShown;
        Image stickRing;
        Graphic[] bannerParts;
        readonly System.Collections.Generic.List<RectTransform> frames = new System.Collections.Generic.List<RectTransform>();
        static readonly System.Collections.Generic.List<UnityEngine.EventSystems.RaycastResult> hits = new System.Collections.Generic.List<UnityEngine.EventSystems.RaycastResult>();

        /// <summary>True when a screen point is on a button or panel (so the touch doesn't steer).</summary>
        public bool OverUi(Vector2 screen)
        {
            if (Shop.IsOpen || Settings.IsOpen) return true;
            var es = UnityEngine.EventSystems.EventSystem.current;
            if (es == null) return false;
            var ped = new UnityEngine.EventSystems.PointerEventData(es) { position = screen };
            hits.Clear();
            es.RaycastAll(ped, hits);
            return hits.Count > 0;
        }
        bool everSnipped;
        Monetization monetization;
        /// <summary>Screenshots only: where the player stands when there is no PlayerController.</summary>
        public Vector3? FeetOverride;

        public static Hud Create(GameState state, Cutter cutter, Camera captureCamera = null)
        {
            var go = new GameObject("Hud");
            var canvas = go.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 10;
            if (captureCamera != null)
            {
                canvas.renderMode = RenderMode.ScreenSpaceCamera;
                canvas.worldCamera = captureCamera;
                canvas.planeDistance = captureCamera.nearClipPlane * 1.02f; // in front of the hand, as the overlay canvas is in play
            }
            var scaler = go.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(844, 390); // iPhone landscape, in points
            scaler.matchWidthOrHeight = 1f;
            scaler.referencePixelsPerUnit = 100f;
            go.AddComponent<GraphicRaycaster>();
            if (Object.FindAnyObjectByType<UnityEngine.EventSystems.EventSystem>() == null)
            {
                var es = new GameObject("EventSystem");
                es.AddComponent<UnityEngine.EventSystems.EventSystem>();
                es.AddComponent<UnityEngine.InputSystem.UI.InputSystemUIInputModule>();
            }
            var h = go.AddComponent<Hud>();
            h.State = state; h.Cutter = cutter; h.Cam = captureCamera;
            h.Build();
            return h;
        }

        void Build()
        {
            numbers = labels = Style.Font;
            safe = Style.Stretch("Safe", transform); panelsFade = safe.gameObject.AddComponent<CanvasGroup>();
            var tl = new Vector2(0, 1); var tr = new Vector2(1, 1); var bc = new Vector2(0.5f, 0); var br = new Vector2(1, 0);

            // Top left: coins, then how much of the sheep is shorn.
            var coinPill = Style.Rect("CoinPill", safe, tl, new Vector2(16 + 80, -14 - 20), new Vector2(160, 40));
            Style.PanelOn(coinPill);
            Style.Image("Coin", coinPill, new Vector2(0, 0.5f), new Vector2(22, 0), new Vector2(28, 28), Style.Coin, Color.white);
            coins = Style.Text("Coins", coinPill, 26, TextAnchor.MiddleLeft, new Vector2(0, 0.5f), new Vector2(44 + 56, 1), new Vector2(112, 34), Style.Cream);
            coinPop = coinPill.gameObject.AddComponent<Style.Pop>();

            // The part being worked on ("LEFT FORELEG 34%") with its own fill, the whole sheep with its own under it.
            var shorn = shornPanel = Style.Rect("Shorn", safe, tl, new Vector2(16 + 100, -60 - 28), new Vector2(200, 56));
            Style.PanelOn(shorn, Style.PanelFill, false);
            shornText = Style.Text("Label", shorn, 13, TextAnchor.MiddleLeft, tl, new Vector2(10 + 60, -11), new Vector2(120, 18), Style.Cream);
            shornText.horizontalOverflow = HorizontalWrapMode.Overflow;
            shornPct = Style.Text("Percent", shorn, 14, TextAnchor.MiddleRight, tr, new Vector2(-10 - 25, -11), new Vector2(50, 18), Style.Gold);
            Style.Image("Track", shorn, new Vector2(0.5f, 1), new Vector2(0, -24), new Vector2(182, 6), Style.Square, new Color(1, 1, 1, 0.18f));
            shornFill = Style.Image("Fill", shorn, new Vector2(0.5f, 1), new Vector2(0, -24), new Vector2(182, 6), Style.Square, Style.Gold);
            shornFill.type = Image.Type.Filled; shornFill.fillMethod = Image.FillMethod.Horizontal;
            wholeLabel = Style.Text("WholeLabel", shorn, 12, TextAnchor.MiddleLeft, tl, new Vector2(10 + 60, -37), new Vector2(120, 16), Style.Cream);
            wholeText = Style.Text("Whole", shorn, 13, TextAnchor.MiddleRight, tr, new Vector2(-10 - 30, -37), new Vector2(60, 16), Style.Gold);
            wholeTrack = Style.Image("WholeTrack", shorn, new Vector2(0.5f, 1), new Vector2(0, -49), new Vector2(182, 6), Style.Square, new Color(1, 1, 1, 0.18f)).gameObject;
            wholeFill = Style.Image("WholeFill", shorn, new Vector2(0.5f, 1), new Vector2(0, -49), new Vector2(182, 6), Style.Square, Style.Go);
            wholeFill.type = Image.Type.Filled; wholeFill.fillMethod = Image.FillMethod.Horizontal;

            // Top right: shop button with its badge, settings beside it.
            var shopBtn = Style.Button("ShopButton", safe, tr, new Vector2(-16 - 32, -14 - 32), new Vector2(64, 64), null, Style.PanelFill, () => Shop.Open());
            // A coin, not Icons/shop.png: that is a picture of the hand shears, the same as the tool chip's.
            Style.Image("Icon", shopBtn.transform, new Vector2(0.5f, 0.5f), new Vector2(0, 7), new Vector2(34, 34), Style.Coin, Color.white);
            Style.Text("Label", shopBtn.transform, 13, TextAnchor.MiddleCenter, new Vector2(0.5f, 0), new Vector2(0, 11), new Vector2(60, 16)).text = "SHOP";
            shopPulse = shopBtn.gameObject.AddComponent<Style.Pulse>();
            badge = Style.Image("Badge", shopBtn.transform, tr, new Vector2(-4, -4), new Vector2(24, 24), Style.Disc, Style.Red);
            badge.gameObject.AddComponent<Style.Pop>();
            badgeText = Style.Text("Count", badge.transform, 15, TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), new Vector2(0, 1), new Vector2(24, 20), Color.white, false);

            Style.Button("SettingsButton", safe, tr, new Vector2(-16 - 64 - 10 - 22, -14 - 22), new Vector2(44, 44), "II", Style.PanelFill, () => Settings.Open(), 18);

            // Goal card under the shop: the next big thing, tap to buy when it's green.
            goalCard = Style.Rect("GoalCard", safe, tr, new Vector2(-16 - 105, -88 - 30), new Vector2(210, 60));
            goalBg = Style.PanelOn(goalCard);
            goalBg.raycastTarget = true;
            var goalBtn = goalCard.gameObject.AddComponent<Button>(); goalBtn.targetGraphic = goalBg;
            goalBtn.onClick.AddListener(() =>
            {
                if (State.BuyMainGoal()) { Bought?.Invoke(); coinPop.Play(); }
                else Shop.Open(ShopScreen.Tab.Tools);
            });
            goalCard.gameObject.AddComponent<Style.Press>();
            goalPulse = goalCard.gameObject.AddComponent<Style.Pulse>(); goalPulse.Amount = 0.04f;
            goalIcon = Style.IconImage("Icon", goalCard, tl, new Vector2(30, -28), 44, "");
            goalNext = Style.Text("Next", goalCard, 11, TextAnchor.UpperLeft, tl, new Vector2(58 + 70, -12), new Vector2(140, 14), Style.Muted);
            goalName = Style.Text("Name", goalCard, 16, TextAnchor.UpperLeft, tl, new Vector2(58 + 70, -27), new Vector2(140, 20));
            goalCost = Style.Text("Cost", goalCard, 15, TextAnchor.UpperLeft, tl, new Vector2(58 + 70, -44), new Vector2(140, 18), Style.Gold);
            goalAction = Style.Text("Action", goalCard, 15, TextAnchor.MiddleRight, tr, new Vector2(-12 - 30, -42), new Vector2(60, 18), Color.white);
            Style.Image("Track", goalCard, new Vector2(0.5f, 1), new Vector2(0, -55), new Vector2(194, 4), Style.Square, new Color(1, 1, 1, 0.15f));
            goalFill = Style.Image("Fill", goalCard, new Vector2(0.5f, 1), new Vector2(0, -55), new Vector2(194, 4), Style.Square, Style.Gold);
            goalFill.type = Image.Type.Filled; goalFill.fillMethod = Image.FillMethod.Horizontal;
            // Under it, while the next thing is something else: the next tool and its price, so there is always a bigger machine in sight.
            aheadRow = Style.Rect("NextTool", goalCard, new Vector2(0.5f, 1), new Vector2(0, -60 - 17), new Vector2(210, 34));
            aheadIcon = Style.IconImage("Icon", aheadRow, new Vector2(0, 0.5f), new Vector2(30, 0), 28, "");
            Style.Text("Label", aheadRow, 10, TextAnchor.UpperLeft, tl, new Vector2(58 + 70, -8), new Vector2(140, 13), Style.Muted).text = "NEXT TOOL";
            aheadName = Style.Text("Name", aheadRow, 13, TextAnchor.UpperLeft, tl, new Vector2(58 + 55, -23), new Vector2(110, 16)); aheadName.horizontalOverflow = HorizontalWrapMode.Overflow;
            aheadCost = Style.Text("Cost", aheadRow, 13, TextAnchor.UpperRight, tr, new Vector2(-10 - 25, -23), new Vector2(50, 16), Style.Gold); aheadCost.horizontalOverflow = HorizontalWrapMode.Overflow;

            // Bottom centre: the bag.
            bagPanel = Style.Rect("Bag", safe, bc, new Vector2(0, 12 + 17), new Vector2(278, 34));
            Style.PanelOn(bagPanel);
            Style.IconImage("Icon", bagPanel, new Vector2(0, 0.5f), new Vector2(20, 0), 26, "bag");
            Style.Image("Track", bagPanel, new Vector2(0, 0.5f), new Vector2(38 + 70, 0), new Vector2(140, 12), Style.Pill, new Color(1, 1, 1, 0.14f), true);
            bagFill = Style.Image("Fill", bagPanel, new Vector2(0, 0.5f), new Vector2(38 + 70, 0), new Vector2(140, 12), Style.Pill, Style.Cream, true);
            bagFill.type = Image.Type.Filled; bagFill.fillMethod = Image.FillMethod.Horizontal;
            bagText = Style.Text("Count", bagPanel, 15, TextAnchor.MiddleRight, new Vector2(1, 0.5f), new Vector2(-10 - 42, 1), new Vector2(84, 20));
            bagText.horizontalOverflow = HorizontalWrapMode.Overflow; // one line, always
            bagShake = bagPanel.gameObject.AddComponent<Style.Pop>(); bagShake.Peak = 1.12f; bagShake.Time = 0.25f;

            // Bottom right: the tool in hand.
            var tool = Style.Rect("ToolChip", safe, br, new Vector2(-16 - 44, 12 + 36), new Vector2(88, 72));
            Style.PanelOn(tool, new Color(Style.PanelFill.r, Style.PanelFill.g, Style.PanelFill.b, 0.97f)); // the gloved hand is right behind it
            toolIcon = Style.IconImage("Icon", tool, new Vector2(0.5f, 0.5f), new Vector2(0, 7), 48, "tool0");
            toolName = Style.Text("Name", tool, 11, TextAnchor.MiddleCenter, new Vector2(0.5f, 0), new Vector2(0, 10), new Vector2(82, 14), Style.Muted);
            toolName.resizeTextForBestFit = true; toolName.resizeTextMinSize = 8; toolName.resizeTextMaxSize = 11; toolName.verticalOverflow = VerticalWrapMode.Truncate; // one line, always

            // The cutting reticle: a ring that fills in while cutting.
            // A dark outline ring under it keeps it readable against bright wool.
            reticleShade = Style.Image("ReticleShade", transform, new Vector2(0.5f, 0.44f), Vector2.zero, new Vector2(22, 22), Style.ThinRing, new Color(0, 0, 0, 0.45f));
            reticle = Style.Image("Reticle", transform, new Vector2(0.5f, 0.44f), Vector2.zero, new Vector2(18, 18), Style.ThinRing, new Color(1, 1, 1, 0.5f));

            // The stick: shows where the thumb landed (a ghost at rest early on).
            stick = Style.Rect("Stick", transform, Vector2.zero, new Vector2(150, 110), new Vector2(112, 112));
            var ring = stickRing = stick.gameObject.AddComponent<Image>(); ring.sprite = Style.Ring; ring.color = new Color(1, 1, 1, 0.35f); ring.raycastTarget = false;
            stickKnob = Style.Image("Knob", stick, new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(48, 48), Style.Disc, new Color(1, 1, 1, 0.45f)).rectTransform;

            // Basket marker.
            marker = Style.Rect("BasketMarker", transform, Vector2.zero, Vector2.zero, new Vector2(56, 56));
            Style.Image("Bg", marker, new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(44, 44), Style.Disc, Style.PanelDeep);
            Style.IconImage("Icon", marker, new Vector2(0.5f, 0.5f), new Vector2(0, 1), 32, "basket");
            markerArrow = Style.Image("Arrow", marker, new Vector2(0.5f, 0.5f), new Vector2(0, -26), new Vector2(14, 8), Style.Square, Style.Gold);
            markerText = Style.Text("Distance", marker, 13, TextAnchor.MiddleCenter, new Vector2(0.5f, 0), new Vector2(0, -10), new Vector2(60, 16), Style.Gold);

            // The same for the Baa-bots, a little smaller: one for all of them.
            botMarker = Style.Rect("BotMarker", transform, Vector2.zero, Vector2.zero, new Vector2(56, 56));
            Style.Image("Bg", botMarker, new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(36, 36), Style.Disc, Style.PanelDeep);
            Style.IconImage("Icon", botMarker, new Vector2(0.5f, 0.5f), new Vector2(0, 1), 28, "baabot");
            botArrow = Style.Image("Arrow", botMarker, new Vector2(0.5f, 0.5f), new Vector2(0, -22), new Vector2(11, 6), Style.Square, new Color(0.45f, 0.72f, 1f));
            botText = Style.Text("Distance", botMarker, 12, TextAnchor.MiddleCenter, new Vector2(0.5f, 0), new Vector2(0, -6), new Vector2(90, 15), new Color(0.72f, 0.87f, 1f));
            botMarker.gameObject.SetActive(false);

            // Hints and banners share one place, along the top between the progress panel and the pause button: down by the bag they lay over the hand.
            prompt = Style.Rect("Prompt", safe, new Vector2(0.5f, 1), Vector2.zero, Vector2.zero);
            prompt.anchorMin = tl; prompt.anchorMax = tr;
            prompt.offsetMin = new Vector2(16 + 200 + 10, -14 - 40); prompt.offsetMax = new Vector2(-16 - 64 - 10 - 44 - 10, -14);
            Style.PanelOn(prompt, Style.PanelDeep);
            promptText = Style.Text("Text", prompt, 16, TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero);
            promptText.rectTransform.anchorMin = Vector2.zero; promptText.rectTransform.anchorMax = Vector2.one;
            promptText.rectTransform.offsetMin = new Vector2(6, 2); promptText.rectTransform.offsetMax = new Vector2(-6, -2);
            promptText.resizeTextForBestFit = true; promptText.resizeTextMinSize = 12; promptText.resizeTextMaxSize = 16; promptText.verticalOverflow = VerticalWrapMode.Truncate;

            // Unlock banner.
            banner = Style.Rect("Banner", safe, new Vector2(0.5f, 1), Vector2.zero, Vector2.zero);
            banner.anchorMin = tl; banner.anchorMax = tr;
            banner.offsetMin = new Vector2(16 + 200 + 10, -14 - 56); banner.offsetMax = new Vector2(-16 - 64 - 10 - 44 - 10, -14);
            Style.PanelOn(banner, Style.PanelDeep);
            bannerText = Style.Text("Text", banner, 22, TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), Vector2.zero, Vector2.zero, Style.Gold);
            bannerText.rectTransform.anchorMin = Vector2.zero; bannerText.rectTransform.anchorMax = Vector2.one;
            bannerText.rectTransform.offsetMin = new Vector2(10, 4); bannerText.rectTransform.offsetMax = new Vector2(-10, -4);
            bannerText.resizeTextForBestFit = true; bannerText.resizeTextMinSize = 14; bannerText.resizeTextMaxSize = 22; // a long one takes two lines
            bannerText.verticalOverflow = VerticalWrapMode.Truncate;
            bannerParts = banner.GetComponentsInChildren<Graphic>();
            banner.gameObject.SetActive(false);

            popups = Style.Stretch("Popups", transform);
            Shop = ShopScreen.Create(this);
            Settings = SettingsScreen.Create(this);
            FpsMeter.Create(this);
        }

        Button nextSheep;
        /// <summary>The button for the next sheep once this one is done: it takes the place of the shorn bar, which has nothing left to say, so it covers no more of the picture.</summary>
        public Button OfferNext(bool show, System.Action tap)
        {
            if (nextSheep == null)
            {
                if (!show) return null;
                nextSheep = Style.Button("NextSheep", safe, new Vector2(0, 1), shornPanel.anchoredPosition, shornPanel.sizeDelta, "NEXT SHEEP", Style.Go, tap, 22);
                var edge = Style.Stretch("Edge", nextSheep.transform).gameObject.AddComponent<Image>();
                edge.sprite = Style.PanelEdge; edge.type = Image.Type.Sliced; edge.pixelsPerUnitMultiplier = 1f; edge.color = new Color(1, 1, 1, 0.55f); edge.raycastTarget = false;
                ((RectTransform)nextSheep.transform.Find("Label")).anchoredPosition = new Vector2(0, 7);
                Style.Text("Done", nextSheep.transform, 13, TextAnchor.MiddleCenter, new Vector2(0.5f, 0), new Vector2(0, 13), new Vector2(190, 18), Color.white).text = "THIS ONE IS 100% SHORN";
            }
            if (nextSheep.gameObject.activeSelf != show) nextSheep.gameObject.SetActive(show);
            if (shornPanel.gameObject.activeSelf == show) shornPanel.gameObject.SetActive(!show);
            return nextSheep;
        }

        void Update() => Refresh();
        void LateUpdate() => Float(Time.unscaledDeltaTime); // once every panel is where this frame has it

        /// <summary>The tool in hand came with a loaded game or a new sheep: it was not unlocked just now, so no banner.</summary>
        public void ToolTaken() { lastTool = -1; botsQuiet = 0.5f; }

        readonly System.Collections.Generic.Queue<string> next = new System.Collections.Generic.Queue<string>();

        /// <summary>A banner for a new tool, carry or building: "CLIPPERS UNLOCKED".</summary>
        public void Banner(string text)
        {
            // One at a time: the next waits until this one has been read.
            if (bannerAge < 1.8f && bannerText.text != text) { if (!next.Contains(text) && next.Count < 3) next.Enqueue(text); return; }
            bannerText.text = text;
            bannerAge = 0f;
            banner.gameObject.SetActive(!BotFalling);
            banner.SetAsLastSibling();
        }

        /// <summary>A rect that always covers the safe area: menus and cards go in one, clear of the notch and the home bar.</summary>
        internal RectTransform SafeFrame(Transform parent)
        {
            var f = Style.Stretch("SafeFrame", parent);
            frames.Add(f);
            FitSafe();
            return f;
        }

        void FitSafe()
        {
            Vector2 min = Vector2.zero, max = Vector2.one;
            if (SafeOverride.HasValue) { min = SafeOverride.Value.min; max = SafeOverride.Value.max; }
            else if (Application.isPlaying && Screen.width > 0)
            {
                var sa = Screen.safeArea;
                float sw = Screen.width, sh = Mathf.Max(1, Screen.height);
                min = new Vector2(Mathf.Clamp01(sa.xMin / sw), Mathf.Clamp01(sa.yMin / sh));
                max = new Vector2(Mathf.Clamp01(sa.xMax / sw), Mathf.Clamp01(sa.yMax / sh));
            }
            safe.anchorMin = min; safe.anchorMax = max;
            foreach (var f in frames) { f.anchorMin = min; f.anchorMax = max; }
        }

        /// <summary>
        /// The next coin count to show: up at 8x the gap per second, at least 20 a second, and
        /// exactly the target in the end. Doubles, because a float cannot count past 16.7 million.
        /// </summary>
        public static double StepCoins(double shown, double target, float dt)
        {
            double step = System.Math.Max(20.0, (target - shown) * 8.0) * dt;
            return target - shown <= step ? target : shown + step;
        }

        /// <summary>Changes whenever Format(v) would, so the string is only built then.</summary>
        public static double FormatKey(double v)
        {
            if (v < 1_000_000) return System.Math.Floor(v);
            int unit = 1; double x = v / 1_000_000.0;
            while (x >= 1000 && unit < 4) { x /= 1000; unit++; }
            int digits = x < 10 ? 100 : x < 100 ? 10 : 1;
            return unit * 1e9 + digits * 1e6 + System.Math.Floor(x * digits * 2); // half steps: rounding turns over there
        }

        public void Refresh()
        {
            FitSafe();
            float dt = Application.isPlaying ? Time.unscaledDeltaTime : 0f;

            // Coins tick up rather than jump, with a pop on every gain.
            double target = State.Coins;
            if (!Application.isPlaying) shownCoins = target;
            if (target > shownCoins + 0.5 && Application.isPlaying && coinPop != null && Time.frameCount % 6 == 0) coinPop.Play();
            shownCoins = StepCoins(shownCoins, target, dt);
            double key = FormatKey(shownCoins);
            if (key != coinsKey) { coinsKey = key; coins.text = Format(shownCoins); }

            RefreshShorn(dt);

            // Bag.
            int carry = Mathf.FloorToInt(Cutter.Carry + 0.001f);
            int cap = Mathf.RoundToInt(Cutter.CarryCap);
            int shows = cap < 10_000 || carry < 1000 ? carry : carry - carry % 100; // the text changes with this
            if (shows != bagShown || cap != capShown) { bagShown = shows; capShown = cap; bagText.text = BagCount(carry, cap); }
            bagFill.fillAmount = cap > 0 ? Cutter.Carry / Cutter.CarryCap : 0f;
            bagFill.color = Cutter.Full ? Style.Red : Style.Cream;
            fullFor = Cutter.Full ? fullFor + dt : 0f;
            if (Cutter.Full && fullFor <= dt + 0.0001f && bagShake != null) bagShake.Play();

            // Shop badge: how many things you can buy right now.
            affordTimer -= dt;
            bool quarter = affordTimer <= 0f;
            if (quarter) affordTimer = 0.25f;
            if (quarter || !Application.isPlaying) affordableCache = ShopScreen.AffordableCount(State);
            int affordable = affordableCache;
            badge.gameObject.SetActive(affordable > 0);
            if (affordable != badgeShown) { badgeShown = affordable; badgeText.text = affordable > 9 ? "9+" : affordable.ToString(); }
            shopPulse.On = affordable > 0 && !Shop.IsOpen;
            if (affordable > lastAffordable && Application.isPlaying) badge.GetComponent<Style.Pop>()?.Play();
            lastAffordable = affordable;

            // Goal card.
            // The goal only moves when something was bought; four times a second is a safety net.
            var from = (State.Tool, State.Carry, State.Baler, State.Levels.Count, State.Runs);
            if (quarter || !from.Equals(goalFrom)) { goalFrom = from; goal = State.MainGoal(); }
            var g = goal;
            bool hasGoal = g.kind != GameState.GoalKind.None;
            goalCard.gameObject.SetActive(hasGoal);
            if (hasGoal)
            {
                bool can = State.Coins >= g.cost;
                if (g.name != goalShown || g.cost != goalCostShown)
                {
                    goalShown = g.name; goalCostShown = g.cost;
                    goalName.text = g.name.ToUpperInvariant();
                    goalCost.text = Format(g.cost);
                    goalIcon.texture = Style.Icon(ShopScreen.GoalIconId(State, g));
                    goalIcon.color = goalIcon.texture != null ? Color.white : new Color(1, 1, 1, 0);
                    goalNext.text = g.kind == GameState.GoalKind.Tool ? "NEXT TOOL" : "NEXT";
                }
                goalFill.fillAmount = Mathf.Clamp01((float)(State.Coins / g.cost));
                goalFill.color = can ? Style.Go : Style.Gold;
                goalBg.color = can ? new Color(Style.GoDark.r, Style.GoDark.g, Style.GoDark.b, 0.92f) : Style.PanelFill;
                goalAction.text = can ? "BUY" : "";
                goalPulse.On = can;
            }

            var ahead = hasGoal && g.kind != GameState.GoalKind.Tool ? State.NextTool : null;
            if (ahead?.Id != aheadShown)
            {
                aheadShown = ahead?.Id; aheadRow.gameObject.SetActive(ahead != null);
                float tall = ahead != null ? 96f : 60f;
                goalCard.sizeDelta = new Vector2(210, tall); goalCard.anchoredPosition = new Vector2(-16 - 105, -88 - tall * 0.5f);
                if (ahead != null)
                {
                    aheadName.text = ahead.Value.Name.ToUpperInvariant(); aheadCost.text = Format(ahead.Value.Cost);
                    aheadIcon.texture = Style.Icon("tool" + (State.Tool + 1)); aheadIcon.color = aheadIcon.texture != null ? Color.white : new Color(1, 1, 1, 0);
                }
            }

            // Tool chip.
            if (State.Tool != lastTool)
            {
                if (lastTool >= 0 && State.Tool > lastTool && Application.isPlaying) Banner(ToolCatalog.All[State.Tool].Name.ToUpperInvariant() + " UNLOCKED");
                lastTool = State.Tool;
                toolName.text = ToolCatalog.All[State.Tool].Name.ToUpperInvariant();
                toolIcon.texture = Style.Icon("tool" + State.Tool);
                toolIcon.color = toolIcon.texture != null ? Color.white : new Color(1, 1, 1, 0);
            }

            // Reticle: brighter and larger while cutting.
            float rs = Cutter.Cutting ? 26f : Cutter.HasTarget ? 20f : 14f;
            reticle.rectTransform.sizeDelta = Vector2.Lerp(reticle.rectTransform.sizeDelta, new Vector2(rs, rs), Application.isPlaying ? 1f - Mathf.Exp(-dt * 18f) : 1f);
            reticle.color = Cutter.Cutting ? new Color(1, 1, 1, 0.95f) : Cutter.HasTarget ? new Color(1, 1, 1, 0.8f) : new Color(1, 1, 1, 0.55f);
            reticleShade.rectTransform.sizeDelta = reticle.rectTransform.sizeDelta + new Vector2(4, 4);
            reticleShade.color = new Color(0, 0, 0, reticle.color.a * 0.5f);

            // A full-screen shop or pause hides the play HUD under it, so nothing ghosts through the dim.
            if (monetization == null) monetization = GetComponent<Monetization>();
            menu = (Shop != null && Shop.IsOpen) || (Settings != null && Settings.IsOpen) || (monetization != null && monetization.ModalOpen);
            if (safe.gameObject.activeSelf == menu) safe.gameObject.SetActive(!menu);
            if (popups.gameObject.activeSelf == menu) popups.gameObject.SetActive(!menu);
            reticle.enabled = reticleShade.enabled = !menu;

            UpdateStick(dt);
            WatchBots(Bots != null ? Bots.Count : 0, dt);
            UpdatePrompt(dt);

            StepBanner(dt);
            if (!Application.isPlaying) Float(0f);
        }

        int botsKnown, botsComing; float botsQuiet = 0.5f, comingFor;
        /// <summary>A new Baa-bot has been bought and is not down yet: the place at the top is left clear, for that is where it comes from. Hints and banners wait.</summary>
        public bool BotFalling => botsComing > 0;
        /// <summary>One is down.</summary>
        public void BotLanded() => botsComing = Mathf.Max(0, botsComing - 1);

        /// <summary>How many there are now: every one more is on its way down, except those that came with a loaded game.</summary>
        public void WatchBots(int count, float dt)
        {
            if (count > botsKnown && botsQuiet <= 0f) { botsComing += count - botsKnown; comingFor = 0f; }
            botsKnown = count; botsQuiet -= dt; botsComing = Mathf.Min(botsComing, count);
            if (botsComing > 0 && !menu && (comingFor += dt) > 8f) botsComing = 0; // never for good
        }

        /// <summary>Outside play mode: moves the banner on by hand.</summary>
        public void StepBanner(float dt)
        {
            if (bannerAge < 2f)
            {
                if (banner.gameObject.activeSelf == BotFalling) banner.gameObject.SetActive(!BotFalling);
                if (BotFalling) return; // it is read afterwards
                bannerAge += dt;
                float a = Mathf.Clamp01(bannerAge / 0.15f) * Mathf.Clamp01((1.8f - bannerAge) / 0.3f);
                banner.localScale = Vector3.one * (1f + 0.05f * Mathf.Clamp01(1f - bannerAge / 0.2f));
                foreach (var gfx in bannerParts) { var c = gfx.color; c.a = a * (gfx == bannerText ? 1f : gfx.name == "Edge" ? 0.22f : 0.94f); gfx.color = c; }
                if (bannerAge >= 2f) { banner.gameObject.SetActive(false); if (next.Count > 0) Banner(next.Dequeue()); }
            }
        }

        // --- what floats over the picture -------------------------------------------------------

        /// <summary>Points kept free round every panel, button and the stick (they breathe by a few points, and the shop's badge sticks out).</summary>
        public const float Gap = 8f;
        /// <summary>Still pictures and tests: the markers show as in play.</summary>
        public bool Pointing;
        /// <summary>Still pictures and tests: where the nearest lost Baa-bot is, without any bots.</summary>
        public Vector3? BotOverride;
        readonly System.Collections.Generic.List<Rect> taken = new System.Collections.Generic.List<Rect>();
        Rect safeArea; int reserved; // the first so many of `taken` are the HUD's own; markers and popups follow

        /// <summary>
        /// The one rule for markers and "+N" popups: each goes to the spot nearest to where it belongs
        /// that is inside the safe area and clear of all panels, buttons, the stick, and whatever was placed before it.
        /// </summary>
        void Float(float dt)
        {
            Reserve(); reserved = taken.Count;
            // A new bot comes down behind the panels: they let it through.
            bool letThrough = Bots != null && Bots.BehindPanels && !menu; float fade = panelsFade.alpha;
            if (letThrough || fade < 1f) panelsFade.alpha = Mathf.MoveTowards(fade, letThrough ? 0.35f : 1f, dt * (letThrough ? 6f : 2f));
            UpdateMarker(); UpdateBotMarker();
            MovePopups(dt);
        }

        Vector3 Feet => Player != null ? Player.Feet : FeetOverride ?? Cutter.Target;

        /// <summary>
        /// A pointer to something outside the picture stays on a ring just inside the safe area: from where it belongs it slides
        /// along the ring, the shorter way, until it is clear of the panels, never in toward the middle. The arrow turns with it.
        /// </summary>
        Vector2 OnTheEdge(Vector2 want, Rect body, ref Vector2 way)
        {
            var ring = UnityEngine.Rect.MinMaxRect(safeArea.xMin - body.xMin, safeArea.yMin - body.yMin, safeArea.xMax - body.xMax, safeArea.yMax - body.yMax);
            var full = (transform as RectTransform).rect.size; var target = full * 0.5f + way * full.magnitude;
            if (!AlongRing(want, body, taken, safeArea, ring, out var spot)) ClearOf(want, body, taken, safeArea, out spot); // a small screen, full all round
            way = (target - spot).normalized;
            return spot;
        }

        /// <summary>The clear spot on the ring nearest to `want`, measured along the ring; false if none is clear.</summary>
        public static bool AlongRing(Vector2 want, Rect body, System.Collections.Generic.IList<Rect> rects, Rect within, Rect ring, out Vector2 spot)
        {
            // Out to the nearest side first.
            var p = new Vector2(Mathf.Clamp(want.x, ring.xMin, ring.xMax), Mathf.Clamp(want.y, ring.yMin, ring.yMax));
            float l = p.x - ring.xMin, r = ring.xMax - p.x, b = p.y - ring.yMin, t = ring.yMax - p.y, least = Mathf.Min(Mathf.Min(l, r), Mathf.Min(b, t));
            float w = ring.width, h = ring.height, round = 2f * (w + h);
            float at = least == b ? p.x - ring.xMin : least == r ? w + p.y - ring.yMin : least == t ? w + h + ring.xMax - p.x : 2f * w + h + ring.yMax - p.y;
            Vector2 On(float s)
            {
                s = Mathf.Repeat(s, round);
                if (s < w) return new Vector2(ring.xMin + s, ring.yMin); s -= w;
                if (s < h) return new Vector2(ring.xMax, ring.yMin + s); s -= h;
                if (s < w) return new Vector2(ring.xMax - s, ring.yMax); s -= w;
                return new Vector2(ring.xMin, ring.yMax - s);
            }
            for (float step = 0f; step <= round * 0.5f; step += 6f)
                for (int side = 0; side < 2; side++) { spot = On(at + (side == 0 ? step : -step)); if (IsClear(spot, body, rects, within)) return true; }
            spot = On(at); return false;
        }

        static bool IsClear(Vector2 p, Rect body, System.Collections.Generic.IList<Rect> rects, Rect within)
        {
            const float Touch = 0.1f;
            float l = p.x + body.xMin, r = p.x + body.xMax, b = p.y + body.yMin, t = p.y + body.yMax;
            if (l < within.xMin - Touch || b < within.yMin - Touch || r > within.xMax + Touch || t > within.yMax + Touch) return false;
            for (int i = 0; i < rects.Count; i++) { var o = rects[i]; if (r > o.xMin + Touch && l < o.xMax - Touch && t > o.yMin + Touch && b < o.yMax - Touch) return false; }
            return true;
        }

        /// <summary>Puts a marker or popup down and keeps the next ones off it. False if there is no room for it.</summary>
        bool PutDown(Vector2 want, Rect body, out Vector2 at)
        {
            if (!ClearOf(want, body, taken, safeArea, out at)) return false;
            taken.Add(new UnityEngine.Rect(at + body.position, body.size));
            return true;
        }

        /// <summary>
        /// The shorn bar: the part under the reticle (or nearest the feet) and how far it is
        /// to done, then the whole sheep. Texts change only when what they show changes.
        /// </summary>
        void RefreshShorn(float dt)
        {
            wholeTrack.SetActive(Parts != null && Parts.Ready); wholeFill.enabled = wholeTrack.activeSelf;
            double wholePct = 100.0 - State.WoollyPercent;
            int wholeKey = (int)System.Math.Floor(wholePct * 100.0);
            bool parts = Parts != null && Parts.Ready;
            if (!parts)
            {
                if (shownPart != 0) { shownPart = 0; shornText.text = "WHOLE SHEEP"; wholeText.text = wholeLabel.text = ""; shownPctKey = shownWholeKey = -1; shornFill.color = Style.Gold; }
                if (wholeKey != shownPctKey) { shownPctKey = wholeKey; shornPct.text = WholePct(wholePct); }
                shornFill.fillAmount = Mathf.Clamp01((float)(wholePct / 100.0));
                return;
            }
            var feet = Player != null ? Player.Feet : FeetOverride ?? Cutter.Target;
            var part = Parts.UpdateFocus(Cutter.HasTarget, Cutter.Target, feet, dt);
            bool done = Parts.IsDone(part);
            float progress = Parts.Progress(part);
            if ((int)part != shownPart)
            {
                shownPart = (int)part; shownPctKey = -1;
                shornText.text = ShearSize.World.BodyParts.Name(part);
            }
            float pct = progress * 100f;
            int pctKey = done ? 10000 : Mathf.Min(Mathf.FloorToInt(pct * 10f), 999);
            if (pctKey != shownPctKey)
            {
                shownPctKey = pctKey;
                shornPct.text = done ? "100%" : pct < 10f ? (pctKey / 10f).ToString("F1") + "%" : (pctKey / 10) + "%";
                shornFill.color = done ? Style.Go : Style.Gold;
            }
            shornFill.fillAmount = progress;
            if (wholeKey != shownWholeKey) { shownWholeKey = wholeKey; wholeLabel.text = "WHOLE SHEEP"; wholeText.text = WholePct(wholePct); }
            wholeFill.fillAmount = Mathf.Clamp01((float)(wholePct / 100.0));
            int step = Milestone(wholePct);
            if (reached >= 0 && step > reached && step < 100 && !(bannerAge < 1.8f)) { reached = step; Banner(step + "% OF THE SHEEP SHORN!"); Haptics.Moment(); if (coinPop != null) coinPop.Play(); }
            else if (reached < 0 || step < reached) reached = step; // after a load, or a new sheep
        }

        int reached = -1; GameObject wholeTrack;

        /// <summary>The last whole-sheep milestone passed: 1, 2, 3, 5, and every 5% from there.</summary>
        public static int Milestone(double pct) => pct >= 5 ? (int)(pct / 5) * 5 : pct >= 3 ? 3 : pct >= 2 ? 2 : pct >= 1 ? 1 : 0;

        /// <summary>"1477/2040", and "14.7K/20.4K" once the numbers are long.</summary>
        public static string BagCount(int carry, int cap) => cap < 10_000 ? carry + "/" + cap : Short(carry) + "/" + Short(cap);
        static string Short(int v) => v < 1000 ? v.ToString() : v < 100_000 ? (System.Math.Floor(v / 100.0) / 10.0).ToString("0.0") + "K" : v / 1000 + "K";

        static string WholePct(double pct) => (pct < 10 ? pct.ToString("F2") : pct.ToString("F1")) + "%";

        void UpdateStick(float dt)
        {
            var scale = Mathf.Max(0.01f, Canvas.scaleFactor);
            // In play the stick shows for touch input; in an editor capture the resting ghost shows too.
            bool show = Application.isPlaying ? Input != null && !Input.Scripted : Cam != null;
            stick.gameObject.SetActive(show && !Shop.IsOpen && !Settings.IsOpen && (monetization == null || !monetization.ModalOpen));
            if (!show) return;
            if (Input != null && Input.StickActive)
            {
                stick.anchoredPosition = Input.StickOrigin / scale;
                stickKnob.anchoredPosition = Input.StickOffsetPt * (56f / PlayerInput.StickRadiusPt);
                stickRing.color = new Color(1, 1, 1, 0.45f);
            }
            else
            {
                // The canvas rect is in reference points, so this works at any capture size.
                var full = (transform as RectTransform).rect.size;
                var safeMin = new Vector2(safe.anchorMin.x * full.x, safe.anchorMin.y * full.y);
                stick.anchoredPosition = safeMin + new Vector2(120, 100);
                stickKnob.anchoredPosition = Vector2.zero;
                stickRing.color = new Color(1, 1, 1, State.PlaySeconds < 120 ? 0.32f : 0.18f);
            }
        }

        public ShearSize.Play.BaaBots Bots;
        RectTransform botMarker; Image botArrow; Text botText; CanvasGroup panelsFade;
        int botMetres = -1, botCount; float botsLost;

        /// <summary>Points to the nearest Baa-bot once none has been in view for a second and a half.</summary>
        void UpdateBotMarker()
        {
            var cam = Cam != null ? Cam : Camera.main; Vector3 at = default;
            bool lost = Application.isPlaying && cam != null && Player != null && Bots != null && !Shop.IsOpen && Bots.Lost(out at);
            botsLost = lost ? botsLost + Time.deltaTime : 0f;
            bool show = botsLost > 1.5f; float over = 0.8f;
            // One that came down some way off is pointed out at once, from above it.
            if (!show && Application.isPlaying && cam != null && Bots != null && Player != null && !Shop.IsOpen && Bots.Arrived(out var there)) { show = true; at = there; over = 1.2f + 0.14f * (there - cam.transform.position).magnitude; }
            if (BotOverride.HasValue && cam != null) { show = true; at = BotOverride.Value; }
            show &= !menu;
            if (botMarker.gameObject.activeSelf != show) botMarker.gameObject.SetActive(show);
            if (!show) return;
            var scale = Mathf.Max(0.01f, Canvas.scaleFactor);
            var to = at + Vector3.up * over - cam.transform.position;
            float bearing = Mathf.DeltaAngle(cam.transform.eulerAngles.y, Mathf.Atan2(to.x, to.z) * Mathf.Rad2Deg);
            // Behind a rise it is "on screen" but not to be seen: then the marker stands over the spot.
            bool off = PlaceMarker(cam.transform.InverseTransformDirection(to), bearing, Mathf.Tan(cam.fieldOfView * 0.5f * Mathf.Deg2Rad),
                Canvas.pixelRect.size, 60f * scale, out var p, out var way);
            botArrow.gameObject.SetActive(off); Vector2 spot;
            if (off) { spot = OnTheEdge(p / scale, BotBody, ref way); taken.Add(new UnityEngine.Rect(spot + BotBody.position, BotBody.size)); } else PutDown(p / scale, BotBody, out spot);
            botMarker.anchoredPosition = spot;
            if (off)
            {
                botArrow.rectTransform.anchoredPosition = way * 23f;
                botArrow.rectTransform.localRotation = Quaternion.Euler(0, 0, Mathf.Atan2(way.y, way.x) * Mathf.Rad2Deg);
            }
            int metres = Mathf.RoundToInt((Feet - at).magnitude), count = Bots != null ? Bots.Count : 1;
            if (metres != botMetres || count != botCount)
            {
                botMetres = metres; botCount = count;
                botText.text = botCount > 1 ? $"{botCount} bots  {metres} m" : metres + " m";
            }
        }

        Canvas canvasOf; Canvas Canvas => canvasOf != null ? canvasOf : (canvasOf = GetComponent<Canvas>());

        void UpdateMarker()
        {
            var cam = Cam != null ? Cam : Camera.main;
            bool show = (Application.isPlaying || Pointing) && cam != null && (Cutter.Full || (Cutter.CarryCap > 0 && Cutter.Carry / Cutter.CarryCap >= 0.8f && !State.Baler));
            if ((Player != null || Pointing) && (Feet - Basket.Position).magnitude < 6f) show = false;
            show &= !menu;
            marker.gameObject.SetActive(show);
            if (!show) return;
            var scale = Mathf.Max(0.01f, Canvas.scaleFactor);
            var to = Basket.Position + Vector3.up * 2.2f - cam.transform.position;
            float bearing = Mathf.DeltaAngle(cam.transform.eulerAngles.y, Mathf.Atan2(to.x, to.z) * Mathf.Rad2Deg);
            bool off = PlaceMarker(cam.transform.InverseTransformDirection(to), bearing, Mathf.Tan(cam.fieldOfView * 0.5f * Mathf.Deg2Rad),
                Canvas.pixelRect.size, 64f * scale, out var p, out var way);
            markerArrow.gameObject.SetActive(off);
            if (off)
            {
                markerArrow.rectTransform.anchoredPosition = way * 28f;
                markerArrow.rectTransform.localRotation = Quaternion.Euler(0, 0, Mathf.Atan2(way.y, way.x) * Mathf.Rad2Deg);
            }
            PutDown(p / scale, MarkerBody, out var spot); marker.anchoredPosition = spot;
            float dist = Player != null || Pointing ? (Feet - Basket.Position).magnitude : 0f;
            int metres = Mathf.RoundToInt(dist);
            if (metres != distanceShown) { distanceShown = metres; markerText.text = metres + " m"; }
        }

        // Disc, arrow and the distance under it, round the marker's middle.
        static readonly Rect MarkerBody = new Rect(-38f, -47f, 76f, 85f), BotBody = new Rect(-46f, -43f, 92f, 73f);
        static readonly Vector3[] corners = new Vector3[4];

        /// <summary>What nothing may float over now: the panels and buttons on screen and the stick, in points from the bottom left.</summary>
        void Reserve()
        {
            taken.Clear();
            var all = transform as RectTransform;
            Rect On(RectTransform r)
            {
                r.GetWorldCorners(corners);
                return UnityEngine.Rect.MinMaxRect(all.InverseTransformPoint(corners[0]).x - all.rect.xMin, all.InverseTransformPoint(corners[0]).y - all.rect.yMin,
                    all.InverseTransformPoint(corners[2]).x - all.rect.xMin, all.InverseTransformPoint(corners[2]).y - all.rect.yMin);
            }
            void Take(Rect r) => taken.Add(UnityEngine.Rect.MinMaxRect(r.xMin - Gap, r.yMin - Gap, r.xMax + Gap, r.yMax + Gap));
            safeArea = On(safe);
            for (int i = 0; i < safe.childCount; i++)
            {
                var t = safe.GetChild(i) as RectTransform;
                if (t == null || !t.gameObject.activeSelf) continue;
                var r = On(t); float pulse = Mathf.Max(0.01f, t.localScale.x); // a pulsing button would push things to and fro
                Vector2 mid = r.center, size = r.size / pulse;
                if (size.x > 0f && size.x < all.rect.width * 0.6f && size.y < all.rect.height * 0.6f) Take(new UnityEngine.Rect(mid - size * 0.5f, size));
            }
            if (!stick.gameObject.activeSelf) return;
            float reach = Input != null && Input.StickActive ? 56f + 24f : 56f; // the knob goes past the ring under a thumb
            Take(new UnityEngine.Rect(stick.anchoredPosition - Vector2.one * reach, Vector2.one * reach * 2f));
        }

        /// <summary>What Reserve found this frame, in parts of the picture (0 to 1): a new Baa-bot is not put behind it either.</summary>
        public void Reserved(System.Collections.Generic.List<Rect> into)
        {
            var size = (transform as RectTransform).rect.size; if (size.x <= 0f || size.y <= 0f) return;
            for (int i = 0; i < reserved && i < taken.Count; i++) { var r = taken[i]; into.Add(new Rect(r.x / size.x, r.y / size.y, r.width / size.x, r.height / size.y)); }
        }

        static readonly System.Collections.Generic.List<float> xs = new System.Collections.Generic.List<float>(), ys = new System.Collections.Generic.List<float>(); // every frame, so no garbage

        /// <summary>
        /// The spot nearest to `at` where `body` (a rect round the spot) covers none of the rects and stays within the
        /// area. False, and `at` itself, if there is no such spot.
        /// </summary>
        public static bool ClearOf(Vector2 at, Rect body, System.Collections.Generic.IList<Rect> rects, Rect within, out Vector2 spot)
        {
            bool Free(Vector2 p) => IsClear(p, body, rects, within);
            spot = at;
            if (Free(at)) return true;
            // The nearest free spot has each of its coordinates its own or at the edge of something.
            xs.Clear(); xs.Add(at.x); xs.Add(within.xMin - body.xMin); xs.Add(within.xMax - body.xMax);
            ys.Clear(); ys.Add(at.y); ys.Add(within.yMin - body.yMin); ys.Add(within.yMax - body.yMax);
            for (int i = 0; i < rects.Count; i++) { var r = rects[i]; xs.Add(r.xMin - body.xMax); xs.Add(r.xMax - body.xMin); ys.Add(r.yMin - body.yMax); ys.Add(r.yMax - body.yMin); }
            float d = float.MaxValue;
            for (int i = 0; i < xs.Count; i++) for (int j = 0; j < ys.Count; j++)
            {
                var p = new Vector2(xs[i], ys[j]); float far = (p - at).sqrMagnitude;
                if (far < d && Free(p)) { d = far; spot = p; }
            }
            return d < float.MaxValue;
        }

        /// <summary>
        /// Where the basket marker goes. On screen it sits on the basket. Off screen it sits on the
        /// screen's edge (true is returned) and `way` points there; for anything behind the player that
        /// is always the left or right edge, whichever is the shorter turn.
        /// </summary>
        /// <param name="local">From the camera to the basket, in the camera's own axes.</param>
        /// <param name="bearing">How far to turn to face it, in degrees: right is positive, -180 to 180.</param>
        /// <param name="tanHalfFov">Tangent of half the vertical field of view.</param>
        public static bool PlaceMarker(Vector3 local, float bearing, float tanHalfFov, Vector2 screen, float margin, out Vector2 at, out Vector2 way)
        {
            var centre = screen * 0.5f;
            var room = centre - Vector2.one * margin;
            var d = new Vector2(local.x, local.y);
            way = Vector2.zero;
            if (local.z > 0.01f)
            {
                var p = d * (centre.y / (local.z * tanHalfFov));
                at = centre + p;
                if (Mathf.Abs(p.x) <= room.x && Mathf.Abs(p.y) <= room.y) return false;
            }
            if (Mathf.Abs(bearing) > 90f)
            {
                d.x = Mathf.Max(Mathf.Abs(d.x), 0.001f) * (bearing < 0f ? -1f : 1f);
                float most = Mathf.Abs(d.x) * room.y / room.x; // no steeper than the corner, so it stays on the side
                d.y = Mathf.Clamp(d.y, -most, most);
            }
            if (d.sqrMagnitude < 1e-8f) d = Vector2.down;
            at = centre + d * Mathf.Min(room.x / Mathf.Max(1e-5f, Mathf.Abs(d.x)), room.y / Mathf.Max(1e-5f, Mathf.Abs(d.y)));
            way = d.normalized;
            return true;
        }

        string told; float tellFor;
        readonly System.Collections.Generic.Queue<string> tellNext = new System.Collections.Generic.Queue<string>();
        /// <summary>A line of explanation for a few seconds, in the banner's place; after the one that is up, and after any banner.</summary>
        public void Tell(string text)
        {
            if (tellFor > 0f && told != text) { if (!tellNext.Contains(text) && tellNext.Count < 3) tellNext.Enqueue(text); return; }
            told = text; tellFor = 6f;
        }

        void UpdatePrompt(float dt)
        {
            string text = null;
            bool quiet = bannerAge < 2f || BotFalling || menu; // a hint waits until the banner has gone, the new robot is down and the menu closed
            if (tellFor <= 0f && tellNext.Count > 0) { told = tellNext.Dequeue(); tellFor = 6f; }
            if (tellFor > 0f) text = told;
            if (Application.isPlaying && State.Runs == 0 && Input != null && !Input.Scripted)
            {
                if (Input.Move.sqrMagnitude > 0.01f) walked += dt;
                if (State.Shorn > 0) everSnipped = true;
                if (Cutter.Full && !State.Baler) text = "Bag full! Take it to the basket";
                else if (walked < 1.5f && State.Shorn <= 0 && State.PlaySeconds < 300) text = "Drag on the left to walk. Drag on the right to look";
                else if (!everSnipped && State.PlaySeconds < 300) text = "Walk up to the wool and aim at it to snip";
            }
            if (!quiet && text == told) tellFor -= dt; // only what is read counts
            prompt.gameObject.SetActive(text != null && !quiet);
            if (text != null) promptText.text = text;
        }

        enum Kind { Coins, Cut, Bots }
        const float SameSpot = 90f; // points

        /// <summary>A world-space "+5" that pops and rises 48 pt over 0.8 s.</summary>
        public void Popup(Vector3 world, double amount, Camera cam)
        {
            if (amount > 0 && Pop(Kind.Coins, world, amount, cam, 24, 1.25f) && coinPop != null) coinPop.Play();
        }

        /// <summary>
        /// Wool picked up at the cut: a big gold "+N" that punches in, rises and fades; bigger on a run of
        /// snips. As long as the cutting goes on it is one number that counts up.
        /// </summary>
        public void WoolPopup(Vector3 world, double wool, Camera cam, bool big = false) { if (wool >= 1) Pop(Kind.Cut, world, wool, cam, big ? 52 : 40, 1.55f); }

        /// <summary>The same, small, for what a Baa-bot brought in.</summary>
        public void BotPopup(Vector3 world, double wool, Camera cam) { if (wool >= 1) Pop(Kind.Bots, world, wool, cam, 26, 1.55f); }

        readonly System.Collections.Generic.List<Rise> rising = new System.Collections.Generic.List<Rise>();

        bool Pop(Kind kind, Vector3 world, double amount, Camera cam, int size, float punch)
        {
            if (cam == null) return false;
            var sp = cam.WorldToScreenPoint(world);
            var at = new Vector2(sp.x, sp.y) / Mathf.Max(0.01f, Canvas.scaleFactor);
            bool seen = sp.z >= 0f && new UnityEngine.Rect(Vector2.zero, ((RectTransform)transform).rect.size).Contains(at);
            // Two numbers at a time at most: the wool and the coins. One of the same kind still up takes it in, where it
            // stands if the new one belongs elsewhere.
            foreach (var up in rising)
            {
                if (up.Kind != kind || !seen && kind != Kind.Cut) continue;
                bool here = seen && (kind == Kind.Cut || (at - up.Want).sqrMagnitude < SameSpot * SameSpot);
                if (!here && kind == Kind.Bots) return false;
                up.Add(amount, size, here ? at : up.Want);
                return true;
            }
            if (!seen || kind == Kind.Bots && rising.Count > 0) return false; // a robot's is the least of them
            for (int i = rising.Count - 1; i >= 0; i--) if (rising[i].Kind == Kind.Bots) { Drop(rising[i]); rising.RemoveAt(i); }
            var t = Style.Text(kind == Kind.Coins ? "Popup" : "WoolPopup", popups, size, TextAnchor.MiddleCenter, Vector2.zero, at, Vector2.zero, Style.Gold);
            t.horizontalOverflow = HorizontalWrapMode.Overflow;
            var r = t.gameObject.AddComponent<Rise>();
            r.Kind = kind; r.Punch = punch; r.Text = t; r.Spot = at;
            r.Add(amount, size, at);
            rising.Add(r);
            return true;
        }

        /// <summary>Outside play mode: moves the popups on by hand.</summary>
        public void StepPopups(float dt) => Float(dt);

        static void Drop(Rise p) { if (Application.isPlaying) Destroy(p.gameObject); else DestroyImmediate(p.gameObject); }

        void MovePopups(float dt)
        {
            for (int i = 0; i < rising.Count; i++)
            {
                var p = rising[i];
                if (!p.Step(dt)) { rising.RemoveAt(i--); Drop(p); continue; }
                // It stays where it is while that is free, so a number that counts up doesn't dance about.
                var want = (p.Want - p.Spot).sqrMagnitude < SameSpot * SameSpot && ClearOf(p.Spot, p.Body(p.Punch), taken, safeArea, out var still) && still == p.Spot ? p.Spot : p.Want;
                bool room = PutDown(want, p.Body(p.Punch), out var spot);
                // A crowded screen: without the punch, and then without the climb either.
                if (!room) { p.Punch = 1f; room = PutDown(want, p.Body(1f), out spot); }
                if (!room) { p.Climb = 0f; room = PutDown(want, p.Body(1f), out spot); }
                p.Spot = spot; p.Show(room);
            }
        }

        sealed class Rise : MonoBehaviour
        {
            const float Fades = 0.55f, Gone = 0.9f;
            public Kind Kind; public float Punch, Climb = 48f; public Text Text;
            public Vector2 Want, Spot; // where it belongs, and the nearest spot with room; it rises from there
            float age, climbed, from = 0.5f; double sum; Vector2 size;

            /// <summary>Counts more in: the number grows, punches again and stays up as long.</summary>
            public void Add(double amount, int font, Vector2 at)
            {
                if (sum > 0) from = 1f; // it is there already
                sum += amount; age = 0f; Want = at;
                Text.fontSize = font; Text.text = "+" + Format(System.Math.Floor(sum));
                size = new Vector2(Mathf.Ceil(Text.preferredWidth) + 4f, Mathf.Ceil(font * 1.1f));
                ((RectTransform)transform).sizeDelta = size;
            }

            /// <summary>All the room it takes from here to the top of its climb, round its spot.</summary>
            public Rect Body(float scale) => new UnityEngine.Rect(-size.x * scale * 0.5f, -size.y * scale * 0.5f, size.x * scale, size.y * scale + Climb);

            /// <summary>False once it has faded.</summary>
            public bool Step(float dt) { age += dt; climbed = Mathf.Min(climbed + dt, 0.8f); return age <= Gone; }

            public void Show(bool room)
            {
                float k = climbed / 0.8f;
                ((RectTransform)transform).anchoredPosition = Spot + Vector2.up * Climb * (1f - (1f - k) * (1f - k));
                transform.localScale = Vector3.one * (age < 0.08f ? Mathf.Lerp(Mathf.Min(from, Punch), Punch, age / 0.08f) : Mathf.Lerp(Punch, 1f, Mathf.Clamp01((age - 0.08f) / 0.16f)));
                var c = Text.color; c.a = room ? 1f - Mathf.Clamp01((age - Fades) / 0.35f) : 0f; Text.color = c;
            }
        }

        /// <summary>"SHEEP 0.17% SHORN": two decimals while they are the only thing that moves.</summary>
        public static string ShornLabel(double percent) => "SHEEP " + percent.ToString(percent < 10 ? "F2" : "F1") + "% SHORN";
        /// <summary>Changes whenever ShornLabel would.</summary>
        public static double ShornKey(double percent) => percent < 10 ? System.Math.Floor(percent * 200) : 1e6 + System.Math.Floor(percent * 20);

        public static string Format(float v) => Format((double)v);

        public static string Format(double v)
        {
            if (v < 1_000_000) return System.Math.Floor(v).ToString("N0");
            string[] units = { "M", "B", "T", "Qa" };
            double x = v / 1_000_000.0; int i = 0;
            while (x >= 1000 && i < units.Length - 1) { x /= 1000; i++; }
            return x.ToString(x < 10 ? "F2" : x < 100 ? "F1" : "F0") + units[i];
        }

        // --- older building blocks, kept for the offer cards and the ending -------------------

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
            var t = Style.Text(name, parent, size + 2, align, anchor, pos, box);
            t.horizontalOverflow = HorizontalWrapMode.Overflow;
            return t;
        }

        internal static Image Img(string name, RectTransform parent, Vector2 anchor, Vector2 pos, Vector2 size, Sprite sprite, Color color) =>
            Style.Image(name, parent, anchor, pos, size, sprite, color);

        internal static Sprite Disc() => Style.Disc;
        internal static Sprite Square() => Style.Square;
    }
}

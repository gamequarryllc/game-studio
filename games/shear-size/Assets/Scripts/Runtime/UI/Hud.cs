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

        RectTransform safe, popups, stick, stickKnob, marker, prompt, goalCard, bagPanel, banner;
        Text coins, shornText, shornPct, wholeText, wholeLabel, bagText, goalName, goalCost, goalAction, toolName, promptText, markerText, bannerText, badgeText;
        Image shornFill, wholeFill, bagFill, goalFill, goalBg, reticle, reticleShade, badge, markerArrow;
        RawImage goalIcon, toolIcon;
        Style.Pop coinPop, bagShake;
        Style.Pulse shopPulse, goalPulse;
        double shownCoins;
        float bannerAge = 99f, sinceMoved, walked, fullFor;
        int lastTool = -1, lastAffordable, affordableCache;
        int shownPart = -1, shownPctKey = -1, shownWholeKey = -1;
        float affordTimer;
        // What the texts show now, so a string is only built when its number changed.
        double coinsKey = -1, goalCostShown = -1;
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
            safe = Style.Stretch("Safe", transform);
            var tl = new Vector2(0, 1); var tr = new Vector2(1, 1); var bc = new Vector2(0.5f, 0); var br = new Vector2(1, 0);

            // Top left: coins, then how much of the sheep is shorn.
            var coinPill = Style.Rect("CoinPill", safe, tl, new Vector2(16 + 80, -14 - 20), new Vector2(160, 40));
            Style.PanelOn(coinPill);
            Style.Image("Coin", coinPill, new Vector2(0, 0.5f), new Vector2(22, 0), new Vector2(28, 28), Style.Coin, Color.white);
            coins = Style.Text("Coins", coinPill, 26, TextAnchor.MiddleLeft, new Vector2(0, 0.5f), new Vector2(44 + 56, 1), new Vector2(112, 34), Style.Cream);
            coinPop = coinPill.gameObject.AddComponent<Style.Pop>();

            // The part being worked on ("LEFT FORELEG 34%") with its own fill, the whole sheep with its own under it.
            var shorn = Style.Rect("Shorn", safe, tl, new Vector2(16 + 100, -60 - 28), new Vector2(200, 56));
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
            goalIcon = Style.IconImage("Icon", goalCard, new Vector2(0, 0.5f), new Vector2(30, 2), 44, "");
            Style.Text("Next", goalCard, 11, TextAnchor.UpperLeft, tl, new Vector2(58 + 70, -12), new Vector2(140, 14), Style.Muted).text = "NEXT";
            goalName = Style.Text("Name", goalCard, 16, TextAnchor.UpperLeft, tl, new Vector2(58 + 70, -27), new Vector2(140, 20));
            goalCost = Style.Text("Cost", goalCard, 15, TextAnchor.UpperLeft, tl, new Vector2(58 + 70, -44), new Vector2(140, 18), Style.Gold);
            goalAction = Style.Text("Action", goalCard, 15, TextAnchor.MiddleRight, new Vector2(1, 0.5f), new Vector2(-12 - 30, -12), new Vector2(60, 18), Color.white);
            Style.Image("Track", goalCard, new Vector2(0.5f, 0), new Vector2(0, 5), new Vector2(194, 4), Style.Square, new Color(1, 1, 1, 0.15f));
            goalFill = Style.Image("Fill", goalCard, new Vector2(0.5f, 0), new Vector2(0, 5), new Vector2(194, 4), Style.Square, Style.Gold);
            goalFill.type = Image.Type.Filled; goalFill.fillMethod = Image.FillMethod.Horizontal;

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

            // First-session prompt.
            prompt = Style.Rect("Prompt", safe, bc, new Vector2(0, 62 + 20), new Vector2(330, 40));
            Style.PanelOn(prompt, Style.PanelDeep);
            promptText = Style.Text("Text", prompt, 16, TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), new Vector2(0, 1), new Vector2(320, 24));

            // Unlock banner, along the top between the progress panel and the pause button.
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

        void Update() => Refresh();

        /// <summary>A banner for a new tool, carry or building: "CLIPPERS UNLOCKED".</summary>
        public void Banner(string text)
        {
            bannerText.text = text;
            bannerAge = 0f;
            banner.gameObject.SetActive(true);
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
                }
                goalFill.fillAmount = Mathf.Clamp01((float)(State.Coins / g.cost));
                goalFill.color = can ? Style.Go : Style.Gold;
                goalBg.color = can ? new Color(Style.GoDark.r, Style.GoDark.g, Style.GoDark.b, 0.92f) : Style.PanelFill;
                goalAction.text = can ? "BUY" : "";
                goalPulse.On = can;
            }

            // Tool chip.
            if (State.Tool != lastTool)
            {
                if (lastTool >= 0 && Application.isPlaying) Banner(ToolCatalog.All[State.Tool].Name.ToUpperInvariant() + " UNLOCKED");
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
            bool menu = (Shop != null && Shop.IsOpen) || (Settings != null && Settings.IsOpen) || (monetization != null && monetization.ModalOpen);
            if (safe.gameObject.activeSelf == menu) safe.gameObject.SetActive(!menu);
            reticle.enabled = reticleShade.enabled = !menu;

            UpdateStick(dt);
            UpdateMarker(); UpdateBotMarker();
            UpdatePrompt(dt);

            if (bannerAge < 2f)
            {
                bannerAge += dt;
                float a = Mathf.Clamp01(bannerAge / 0.15f) * Mathf.Clamp01((1.8f - bannerAge) / 0.3f);
                banner.localScale = Vector3.one * (1f + 0.05f * Mathf.Clamp01(1f - bannerAge / 0.2f));
                foreach (var gfx in bannerParts) { var c = gfx.color; c.a = a * (gfx == bannerText ? 1f : gfx.name == "Edge" ? 0.22f : 0.94f); gfx.color = c; }
                if (bannerAge >= 2f) banner.gameObject.SetActive(false);
            }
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
        RectTransform botMarker; Image botArrow; Text botText;
        int botMetres = -1, botCount; float botsLost;

        /// <summary>Points to the nearest Baa-bot once none has been in view for a second and a half.</summary>
        void UpdateBotMarker()
        {
            var cam = Cam != null ? Cam : Camera.main; Vector3 at = default;
            bool lost = Application.isPlaying && cam != null && Player != null && Bots != null && !Shop.IsOpen && Bots.Lost(out at);
            botsLost = lost ? botsLost + Time.deltaTime : 0f;
            bool show = botsLost > 1.5f;
            if (botMarker.gameObject.activeSelf != show) botMarker.gameObject.SetActive(show);
            if (!show) return;
            var scale = Mathf.Max(0.01f, Canvas.scaleFactor);
            var to = at + Vector3.up * 0.8f - cam.transform.position;
            float bearing = Mathf.DeltaAngle(cam.transform.eulerAngles.y, Mathf.Atan2(to.x, to.z) * Mathf.Rad2Deg);
            // Behind a rise it is "on screen" but not to be seen: then the marker stands over the spot.
            bool off = PlaceMarker(cam.transform.InverseTransformDirection(to), bearing, Mathf.Tan(cam.fieldOfView * 0.5f * Mathf.Deg2Rad),
                Canvas.pixelRect.size, 60f * scale, out var p, out var way);
            botArrow.gameObject.SetActive(off);
            if (off)
            {
                botArrow.rectTransform.anchoredPosition = way * 23f;
                botArrow.rectTransform.localRotation = Quaternion.Euler(0, 0, Mathf.Atan2(way.y, way.x) * Mathf.Rad2Deg);
            }
            var taken = Buttons();
            if (marker.gameObject.activeSelf) taken.Add(new UnityEngine.Rect(marker.anchoredPosition - Vector2.one * MarkerHalf, Vector2.one * MarkerHalf * 2f));
            botMarker.anchoredPosition = ClearOf(p / scale, 44f, taken, (transform as RectTransform).rect.size);
            int metres = Mathf.RoundToInt((Player.Feet - at).magnitude);
            if (metres != botMetres || Bots.Count != botCount)
            {
                botMetres = metres; botCount = Bots.Count;
                botText.text = botCount > 1 ? $"{botCount} bots  {metres} m" : metres + " m";
            }
        }

        Canvas canvasOf; Canvas Canvas => canvasOf != null ? canvasOf : (canvasOf = GetComponent<Canvas>());

        void UpdateMarker()
        {
            var cam = Cam != null ? Cam : Camera.main;
            bool show = Application.isPlaying && cam != null && Cutter.CarryCap > 0 && Cutter.Carry / Cutter.CarryCap >= 0.8f && !State.Baler || (Application.isPlaying && cam != null && Cutter.Full);
            if (Player != null && (Player.Feet - Basket.Position).magnitude < 6f) show = false;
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
            marker.anchoredPosition = ClearOf(p / scale, MarkerHalf, Buttons(), (transform as RectTransform).rect.size);
            float dist = Player != null ? (Player.Feet - Basket.Position).magnitude : 0f;
            int metres = Mathf.RoundToInt(dist);
            if (metres != distanceShown) { distanceShown = metres; markerText.text = metres + " m"; }
        }

        const float MarkerHalf = 38f; // disc, arrow and distance
        readonly System.Collections.Generic.List<Rect> buttons = new System.Collections.Generic.List<Rect>();
        static readonly Vector3[] corners = new Vector3[4];

        /// <summary>The panels and buttons on screen now, in points from the bottom left.</summary>
        System.Collections.Generic.List<Rect> Buttons(bool withStick = true)
        {
            buttons.Clear();
            var all = transform as RectTransform;
            void Take(RectTransform r)
            {
                if (r == null || !r.gameObject.activeSelf) return;
                r.GetWorldCorners(corners);
                Vector2 lo = (Vector2)all.InverseTransformPoint(corners[0]) - all.rect.min, hi = (Vector2)all.InverseTransformPoint(corners[2]) - all.rect.min;
                if (hi.x - lo.x < all.rect.width * 0.6f && hi.y - lo.y < all.rect.height * 0.6f && hi.x > lo.x) buttons.Add(UnityEngine.Rect.MinMaxRect(lo.x, lo.y, hi.x, hi.y));
            }
            for (int i = 0; i < safe.childCount; i++) Take(safe.GetChild(i) as RectTransform);
            if (withStick) Take(stick);
            return buttons;
        }

        /// <summary>The same without the stick, in parts of the picture (0 to 1): what the panels cover.</summary>
        public void AddPanels(System.Collections.Generic.List<Rect> into)
        {
            var size = (transform as RectTransform).rect.size; if (size.x <= 0f || size.y <= 0f) return;
            foreach (var r in Buttons(false)) into.Add(new Rect(r.x / size.x, r.y / size.y, r.width / size.x, r.height / size.y));
        }

        static readonly System.Collections.Generic.List<float> xs = new System.Collections.Generic.List<float>(), ys = new System.Collections.Generic.List<float>(); // every frame, so no garbage

        /// <summary>The spot nearest to `at` where a square of this half size covers none of the rects and stays on the screen.</summary>
        public static Vector2 ClearOf(Vector2 at, float half, System.Collections.Generic.IList<Rect> rects, Vector2 screen)
        {
            bool Free(Vector2 p)
            {
                if (p.x < half - 0.1f || p.y < half - 0.1f || p.x > screen.x - half + 0.1f || p.y > screen.y - half + 0.1f) return false;
                for (int i = 0; i < rects.Count; i++) { var r = rects[i]; if (p.x > r.xMin - half + 0.1f && p.x < r.xMax + half - 0.1f && p.y > r.yMin - half + 0.1f && p.y < r.yMax + half - 0.1f) return false; }
                return true;
            }
            if (Free(at)) return at;
            // The nearest free spot has each of its coordinates its own or at the edge of something.
            xs.Clear(); xs.Add(at.x); xs.Add(half); xs.Add(screen.x - half); ys.Clear(); ys.Add(at.y); ys.Add(half); ys.Add(screen.y - half);
            for (int i = 0; i < rects.Count; i++) { var r = rects[i]; xs.Add(r.xMin - half); xs.Add(r.xMax + half); ys.Add(r.yMin - half); ys.Add(r.yMax + half); }
            var best = at; float d = float.MaxValue;
            foreach (float x in xs) foreach (float y in ys)
            {
                var p = new Vector2(x, y); float far = (p - at).sqrMagnitude;
                if (far < d && Free(p)) { d = far; best = p; }
            }
            return best;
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
        /// <summary>A line of explanation for a few seconds, where the first hints stand.</summary>
        public void Tell(string text) { told = text; tellFor = 6f; }

        void UpdatePrompt(float dt)
        {
            string text = null;
            tellFor -= dt;
            if (tellFor > 0f) text = told;
            if (Application.isPlaying && State.Runs == 0 && Input != null && !Input.Scripted)
            {
                if (Input.Move.sqrMagnitude > 0.01f) walked += dt;
                if (State.Shorn > 0) everSnipped = true;
                if (Cutter.Full && !State.Baler) text = "Bag full! Take it to the basket";
                else if (walked < 1.5f && State.Shorn <= 0 && State.PlaySeconds < 300) text = "Drag on the left to walk. Drag on the right to look";
                else if (!everSnipped && State.PlaySeconds < 300) text = "Walk up to the wool and aim at it to snip";
            }
            prompt.gameObject.SetActive(text != null && !Shop.IsOpen);
            if (text != null) promptText.text = text;
        }

        /// <summary>A world-space "+5" that pops and rises 48 pt over 0.8 s.</summary>
        public void Popup(Vector3 world, double amount, Camera cam)
        {
            if (cam == null || amount <= 0) return;
            var sp = cam.WorldToScreenPoint(world);
            if (sp.z < 0) return;
            var t = Style.Text("Popup", popups, 24, TextAnchor.MiddleCenter, Vector2.zero, Vector2.zero, new Vector2(200, 32), Style.Gold);
            t.text = "+" + Format(amount);
            var scale = Canvas.scaleFactor;
            t.rectTransform.anchoredPosition = new Vector2(sp.x, sp.y) / Mathf.Max(0.01f, scale);
            t.gameObject.AddComponent<Rise>();
            if (coinPop != null) coinPop.Play();
        }

        /// <summary>Wool picked up at the cut: a big gold "+N" that punches in, rises and fades; bigger on a run of snips.</summary>
        public void WoolPopup(Vector3 world, double wool, Camera cam, bool big = false, int size = 40)
        {
            if (cam == null || wool < 1) return;
            var sp = cam.WorldToScreenPoint(world);
            if (sp.z < 0) return;
            var t = Style.Text("WoolPopup", popups, big ? 52 : size, TextAnchor.MiddleCenter, Vector2.zero, Vector2.zero, new Vector2(280, 64), Style.Gold);
            t.text = "+" + Format(System.Math.Floor(wool));
            var scale = Canvas.scaleFactor;
            t.rectTransform.anchoredPosition = new Vector2(sp.x, sp.y) / Mathf.Max(0.01f, scale);
            t.gameObject.AddComponent<Rise>().Punch = 1.55f;
        }

        /// <summary>Moves the popups on by dt (the feel capture steps them by hand).</summary>
        public void StepPopups(float dt)
        {
            foreach (var p in popups.GetComponentsInChildren<Rise>()) p.Step(dt);
        }

        sealed class Rise : MonoBehaviour
        {
            public float Punch = 1.25f;
            float age; Text text; Vector2 start;
            void Update() => Step(Time.unscaledDeltaTime);
            public void Step(float dt)
            {
                if (text == null) { text = GetComponent<Text>(); start = ((RectTransform)transform).anchoredPosition; }
                age += dt;
                float k = Mathf.Clamp01(age / 0.8f);
                ((RectTransform)transform).anchoredPosition = start + Vector2.up * 48f * (1f - (1f - k) * (1f - k));
                transform.localScale = Vector3.one * (age < 0.08f ? Mathf.Lerp(0.5f, Punch, age / 0.08f) : Mathf.Lerp(Punch, 1f, Mathf.Clamp01((age - 0.08f) / 0.16f)));
                var c = text.color; c.a = 1f - Mathf.Clamp01((age - 0.55f) / 0.35f); text.color = c;
                if (age > 0.9f && Application.isPlaying) Destroy(gameObject);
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

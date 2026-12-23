using System;
using System.Collections.Generic;
using ShearSize.Economy;
using UnityEngine;
using UnityEngine.UI;

namespace ShearSize.UI
{
    /// <summary>
    /// Critique v1, P1: the shop. A panel up to 760 x 360 pt, as wide as the safe area allows, over a dimmed world with four tabs
    /// (Tools, Upgrades, Helpers, Factory) and a grid of cards. Every card shows its icon,
    /// name, level, what it does, and a price button that is green when you can afford it.
    /// Locked things show as dark cards with what unlocks them, so the combine is on
    /// screen from the first minute.
    /// </summary>
    public sealed class ShopScreen : MonoBehaviour
    {
        public enum Tab { Tools, Upgrades, Helpers, Factory }

        sealed class Item
        {
            public string Id, Icon, Name;
            public Func<string> Desc;
            public Func<int> Level;              // Desc and LevelText only change when this does
            public Func<string> LevelText;       // "LV 3/25", "OWNED", or ""
            public Func<double> Cost;             // < 0: nothing to buy (owned or maxed)
            public Func<bool> Locked;
            public Func<string> LockText;          // what unlocks it
            public Func<bool> Buy;
        }

        sealed class Card
        {
            public Item Item;
            public RectTransform Root;
            public Image Bg; public RawImage Icon; public Text Letter, Name, Level, Desc, Price;
            public Button Btn; public Image BtnImg, Lock; public Style.Pop Pop;
            public (bool locked, int level, double cost, bool can)? Shown; // what the texts and colours show now
        }

        Hud hud;
        GameState State => hud.State;
        RectTransform root, frame, panel, grid, content;
        GridLayoutGroup layout;
        RectTransform rule;
        Vector2 fitted;
        double coinsKey, shornKey;
        Text coinText, shornText;
        static readonly Tab[] AllTabs = (Tab[])Enum.GetValues(typeof(Tab));
        readonly Button[] tabs = new Button[AllTabs.Length];
        readonly Image[] tabImages = new Image[AllTabs.Length];
        readonly int[] tabReady = new int[AllTabs.Length];
        static readonly Color OpenTab = new Color(0.52f, 0.33f, 0.09f, 1f); // on mid grey the green count drowned in its own outline
        readonly List<Card> cards = new List<Card>();
        Tab tab;
        ScrollRect scroll;

        public bool IsOpen => root != null && root.gameObject.activeSelf;

        public static ShopScreen Create(Hud hud)
        {
            var s = hud.gameObject.AddComponent<ShopScreen>();
            s.hud = hud;
            s.Build();
            return s;
        }

        void Build()
        {
            root = Style.Stretch("Shop", hud.transform);
            // A tap beside the panel closes the shop. The dim is the panel's sibling, not its parent, so taps on the panel don't reach it.
            var dim = Style.Stretch("Dim", root).gameObject.AddComponent<Image>(); dim.color = new Color(0, 0, 0, 0.85f); dim.raycastTarget = true;
            var away = dim.gameObject.AddComponent<Button>(); away.transition = Selectable.Transition.None; away.onClick.AddListener(Close);

            frame = hud.SafeFrame(root);
            panel = Style.Rect("Panel", frame, new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(760, 360));
            var bg = Style.PanelOn(panel, Style.PanelDeep); bg.raycastTarget = true;

            // Header.
            Style.Text("Title", panel, 26, TextAnchor.MiddleLeft, new Vector2(0, 1), new Vector2(18 + 60, -24), new Vector2(120, 32), Style.Cream).text = "SHOP";
            Style.Image("Coin", panel, new Vector2(0, 1), new Vector2(156, -24), new Vector2(24, 24), Style.Coin, Color.white);
            coinText = Style.Text("Coins", panel, 22, TextAnchor.MiddleLeft, new Vector2(0, 1), new Vector2(174 + 80, -23), new Vector2(160, 28), Style.Gold);
            shornText = Style.Text("Shorn", panel, 14, TextAnchor.MiddleLeft, new Vector2(0, 1), new Vector2(340 + 100, -24), new Vector2(200, 20), Style.Muted);
            Style.Button("Store", panel, new Vector2(1, 1), new Vector2(-70 - 100, -24), new Vector2(120, 34), "SPECIAL OFFERS", new Color(0.55f, 0.36f, 0.12f, 0.95f),
                () => hud.GetComponent<Monetization>()?.OpenCatalogue(), 13);
            Style.Button("Close", panel, new Vector2(1, 1), new Vector2(-30, -24), new Vector2(44, 44), "X", new Color(1, 1, 1, 0.12f), Close, 20);
            Style.Image("Rule", panel, new Vector2(0.5f, 1), new Vector2(0, -48), new Vector2(740, 1), Style.Square, Style.Edge);
            rule = (RectTransform)panel.Find("Rule");

            // Tabs down the left.
            var names = new[] { (Tab.Tools, "TOOLS"), (Tab.Upgrades, "UPGRADES"), (Tab.Helpers, "HELPERS"), (Tab.Factory, "FACTORY") };
            for (int i = 0; i < names.Length; i++)
            {
                var (t, label) = names[i];
                var b = Style.Button("Tab" + label, panel, new Vector2(0, 1), new Vector2(14 + 52, -60 - 34 - i * 70), new Vector2(104, 64), label, Style.Locked, () => Show(t), 15);
                tabs[(int)t] = b; tabImages[(int)t] = b.GetComponent<Image>();
            }

            // Scrolling grid of cards.
            var view = Style.Rect("View", panel, new Vector2(0, 0), Vector2.zero, Vector2.zero);
            view.anchorMin = new Vector2(0, 0); view.anchorMax = new Vector2(1, 1);
            view.offsetMin = new Vector2(132, 12); view.offsetMax = new Vector2(-12, -56);
            view.gameObject.AddComponent<RectMask2D>();
            var hit = view.gameObject.AddComponent<Image>(); hit.color = new Color(0, 0, 0, 0);
            content = Style.Rect("Content", view, new Vector2(0, 1), Vector2.zero, Vector2.zero);
            content.anchorMin = new Vector2(0, 1); content.anchorMax = new Vector2(1, 1); content.pivot = new Vector2(0.5f, 1);
            content.offsetMin = content.offsetMax = Vector2.zero;
            var gl = layout = content.gameObject.AddComponent<GridLayoutGroup>();
            gl.cellSize = new Vector2(200, 92); gl.spacing = new Vector2(8, 8);
            gl.constraint = GridLayoutGroup.Constraint.FixedColumnCount; gl.constraintCount = 3;
            var fit = content.gameObject.AddComponent<ContentSizeFitter>(); fit.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            grid = content;
            scroll = view.gameObject.AddComponent<ScrollRect>();
            scroll.content = content; scroll.horizontal = false; scroll.viewport = view;
            scroll.movementType = ScrollRect.MovementType.Elastic; scroll.scrollSensitivity = 20f;

            root.gameObject.SetActive(false);
        }

        /// <summary>
        /// Fits the panel into the safe area: 760 pt wide where there is room (iPhone Max), less on the
        /// others. An iPhone SE has 693 pt in all, a 15 Pro 728 between its insets.
        /// </summary>
        void Fit()
        {
            var room = frame.rect.size;
            if (room == fitted || room.x <= 0) return;
            fitted = room;
            var size = new Vector2(Mathf.Min(760, room.x - 8), Mathf.Min(360, room.y - 4));
            panel.sizeDelta = size;
            rule.sizeDelta = new Vector2(size.x - 20, 1);
            // The percentage sits left of the SPECIAL OFFERS button, whose left edge is 230 from the right.
            shornText.rectTransform.anchoredPosition = new Vector2(Mathf.Min(340, size.x - 230 - 126) + 100, -24);
            var cell = new Vector2((size.x - 132 - 12 - 2 * layout.spacing.x) / 3f, 92);
            layout.cellSize = cell;
            if (boost != null) PlaceBoost();
        }

        public void Open() => Open(Suggested());
        public void Open(Tab t)
        {
            root.gameObject.SetActive(true);
            root.SetAsLastSibling();
            fitted = Vector2.zero;
            Show(t);
        }
        public void Close() => root.gameObject.SetActive(false);

        /// <summary>Open on the tab with something affordable, tools first.</summary>
        Tab Suggested()
        {
            foreach (var t in AllTabs) if (Ready(t, State) > 0) return t;
            return Tab.Tools;
        }

        void Show(Tab t)
        {
            tab = t;
            foreach (var c in cards) { if (Application.isPlaying) Destroy(c.Root.gameObject); else DestroyImmediate(c.Root.gameObject); }
            cards.Clear();
            foreach (var it in Items(t, State)) cards.Add(MakeCard(it));
            if (boost != null) { if (Application.isPlaying) Destroy(boost.gameObject); else DestroyImmediate(boost.gameObject); boost = null; }
            if (t == Tab.Upgrades) MakeBoost();
            content.anchoredPosition = Vector2.zero;
            coinsKey = shornKey = -1;
            for (int i = 0; i < tabs.Length; i++) tabReady[i] = -1;
            Refresh();
        }

        Card MakeCard(Item it)
        {
            var c = new Card { Item = it };
            c.Root = Style.Rect("Card " + it.Id, grid, new Vector2(0, 1), Vector2.zero, new Vector2(200, 92));
            c.Bg = Style.PanelOn(c.Root, new Color(1, 1, 1, 0.07f));
            c.Icon = Style.IconImage("Icon", c.Root, new Vector2(0, 1), new Vector2(36, -37), 62, it.Icon);
            c.Letter = Style.Text("Letter", c.Root, 26, TextAnchor.MiddleCenter, new Vector2(0, 1), new Vector2(36, -37), new Vector2(56, 56), Style.Muted);
            c.Letter.text = c.Icon.texture == null ? it.Name.Substring(0, 1) : "";
            c.Name = Style.Text("Name", c.Root, 17, TextAnchor.UpperLeft, new Vector2(0, 1), new Vector2(72 + 62, -16), new Vector2(124, 22));
            FillRight(c.Name, 72);
            c.Name.text = it.Name.ToUpperInvariant();
            // Long names ("Sweater: collar and cuffs") shrink to one line: wrapped, they covered the level.
            c.Name.resizeTextForBestFit = true; c.Name.resizeTextMinSize = 9; c.Name.resizeTextMaxSize = 17; c.Name.verticalOverflow = VerticalWrapMode.Truncate;
            // The level goes under the picture, which leaves two lines of readable size for what the thing does.
            c.Level = Style.Text("Level", c.Root, 13, TextAnchor.MiddleCenter, new Vector2(0, 0), new Vector2(36, 13), new Vector2(66, 18), Style.Gold);
            c.Level.resizeTextForBestFit = true; c.Level.resizeTextMinSize = 9; c.Level.resizeTextMaxSize = 13; c.Level.verticalOverflow = VerticalWrapMode.Truncate;
            c.Desc = Style.Text("Desc", c.Root, 14, TextAnchor.UpperLeft, new Vector2(0, 1), new Vector2(72 + 64, -43), new Vector2(128, 34), Style.Cream, false);
            FillRight(c.Desc, 72);
            c.Desc.horizontalOverflow = HorizontalWrapMode.Wrap; c.Desc.resizeTextForBestFit = true; c.Desc.resizeTextMinSize = 10; c.Desc.resizeTextMaxSize = 14; c.Desc.verticalOverflow = VerticalWrapMode.Truncate;
            c.Btn = Style.Button("Price", c.Root, new Vector2(1, 0), new Vector2(-8 - 40, 5 + 14), new Vector2(80, 28), "", Style.Go, () => TryBuy(c), 15);
            c.BtnImg = c.Btn.GetComponent<Image>();
            Style.Image("Coin", c.Btn.transform, new Vector2(0, 0.5f), new Vector2(14, 0), new Vector2(16, 16), Style.Coin, Color.white).raycastTarget = false;
            c.Price = Style.Text("Label", c.Btn.transform, 16, TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), new Vector2(8, 1), new Vector2(60, 22));
            c.Lock = Style.Image("Lock", c.Root, new Vector2(0, 1), new Vector2(36 + 20, -37 - 18), new Vector2(22, 22), Style.Padlock, Style.Cream);
            c.Lock.raycastTarget = false;
            c.Pop = c.Root.gameObject.AddComponent<Style.Pop>(); c.Pop.Peak = 1.06f;
            return c;
        }

        // --- boosts ---------------------------------------------------------------------------

        RectTransform boost; Text boostLeft, boostDesc, boostLabel; Button boostBtn;
        (Offers.Shelf shelf, int left, int wait, bool free)? boostShown;

        /// <summary>
        /// Market day's quiet home: a card over the free places after the last upgrade. It is no Item, so it is never
        /// counted as something READY or in the shop button's badge.
        /// </summary>
        void MakeBoost()
        {
            boostShown = null;
            boost = Style.Rect("Boosts", grid, new Vector2(0, 1), Vector2.zero, new Vector2(400, 92));
            boost.gameObject.AddComponent<LayoutElement>().ignoreLayout = true;
            Style.PanelOn(boost, new Color(1, 1, 1, 0.07f));
            Style.Image("Coin", boost, new Vector2(0, 1), new Vector2(36, -37), new Vector2(50, 50), Style.Coin, Color.white);
            Style.Text("Twice", boost, 22, TextAnchor.MiddleCenter, new Vector2(0, 1), new Vector2(36, -36), new Vector2(50, 30), Color.white).text = "2X";
            Style.Text("Group", boost, 13, TextAnchor.MiddleCenter, new Vector2(0, 0), new Vector2(36, 13), new Vector2(66, 18), Style.Gold).text = "BOOSTS";
            var name = Style.Text("Name", boost, 17, TextAnchor.UpperLeft, new Vector2(0, 1), new Vector2(72 + 62, -16), new Vector2(124, 22));
            FillRight(name, 72); name.text = "MARKET DAY: 2X WOOL FOR 5 MIN";
            name.resizeTextForBestFit = true; name.resizeTextMinSize = 9; name.resizeTextMaxSize = 17; name.verticalOverflow = VerticalWrapMode.Truncate;
            boostDesc = Style.Text("Desc", boost, 14, TextAnchor.UpperLeft, new Vector2(0, 1), new Vector2(72 + 64, -36), new Vector2(128, 20), Style.Cream, false);
            FillRight(boostDesc, 72);
            boostLeft = Style.Text("Left", boost, 15, TextAnchor.MiddleLeft, new Vector2(0, 0), new Vector2(72 + 70, 19), new Vector2(140, 20), Style.Gold);
            boostBtn = Style.Button("Watch", boost, new Vector2(1, 0), new Vector2(-8 - 40, 5 + 14), new Vector2(80, 28), "WATCH", Style.Go, () => hud.GetComponent<Monetization>()?.WatchMarketDay(), 15);
            boostLabel = boostBtn.transform.Find("Label").GetComponent<Text>();
            var c = boostBtn.colors; c.disabledColor = Color.white; boostBtn.colors = c; // at rest it has its own grey, as a price out of reach
            if (fitted.x > 0f) PlaceBoost();
        }

        /// <summary>From the first free place to the end of the row.</summary>
        void PlaceBoost()
        {
            Vector2 cell = layout.cellSize, step = cell + layout.spacing; int col = cards.Count % 3, row = cards.Count / 3;
            boost.sizeDelta = new Vector2((3 - col) * step.x - layout.spacing.x, cell.y);
            boost.anchoredPosition = new Vector2(col * step.x + boost.sizeDelta.x * 0.5f, -row * step.y - cell.y * 0.5f);
        }

        void RefreshBoost()
        {
            if (boost == null) return;
            var money = hud.GetComponent<Monetization>(); var o = money != null ? money.Offers : null;
            var now = (shelf: o == null ? Offers.Shelf.Hidden : o.MarketDay(State), left: o == null ? 0 : Mathf.CeilToInt(o.Boost), wait: o == null ? 0 : Mathf.CeilToInt(o.MarketDayWait), free: o != null && o.Licence);
            if (boostShown.HasValue && boostShown.Value.Equals(now)) return;
            boostShown = now;
            boost.gameObject.SetActive(now.shelf != Offers.Shelf.Hidden);
            bool can = now.shelf == Offers.Shelf.Ready;
            boostDesc.text = now.shelf == Offers.Shelf.Stacked ? "Stacked to 15 min. Room for more in " + Clock(now.wait)
                : now.shelf == Offers.Shelf.Tomorrow ? "That was the last for today. Back tomorrow"
                : now.free ? "Free with your licence. Stacks to 15 min" : "For watching an ad. Stacks to 15 min";
            boostLeft.text = now.left > 0 ? "ON: " + Clock(now.left) + " LEFT" : "";
            boostBtn.interactable = can;
            boostBtn.image.color = can ? Style.Go : new Color(1, 1, 1, 0.12f);
            boostLabel.text = now.free ? "TAKE" : "WATCH"; boostLabel.color = can ? Color.white : Style.Muted;
        }

        static string Clock(int seconds) => seconds / 60 + ":" + (seconds % 60).ToString("00");

        /// <summary>Runs a card's text from `left` to near its right edge, however wide the card is.</summary>
        static void FillRight(Text t, float left)
        {
            var r = t.rectTransform;
            r.anchorMax = new Vector2(1, 1);
            r.offsetMin = new Vector2(left, r.offsetMin.y); r.offsetMax = new Vector2(-6, r.offsetMax.y);
        }

        void TryBuy(Card c)
        {
            if (c.Item.Locked()) return;
            double cost = c.Item.Cost();
            if (cost < 0 || State.Coins < cost) { c.Btn.GetComponent<Style.Pop>()?.Play(); return; }
            if (c.Item.Buy())
            {
                c.Pop.Play();
                hud.Bought?.Invoke();
            }
        }

        void Update() { if (IsOpen) Refresh(); }

        void Refresh()
        {
            Fit();
            double key = Hud.FormatKey(State.Coins);
            if (key != coinsKey) { coinsKey = key; coinText.text = Hud.Format(State.Coins); }
            double shorn = 100.0 - State.WoollyPercent;
            key = Hud.ShornKey(shorn);
            if (key != shornKey) { shornKey = key; shornText.text = Hud.ShornLabel(shorn); }
            foreach (var t in AllTabs)
            {
                int i = (int)t;
                tabImages[i].color = t == tab ? OpenTab : new Color(1, 1, 1, 0.07f);
                int n = Ready(t, State);
                if (n == tabReady[i]) continue;
                tabReady[i] = n;
                Style.SetLabel(tabs[i], t.ToString().ToUpperInvariant() + (n > 0 ? "\n<color=#A9EC93>" + n + " READY</color>" : ""));
            }
            RefreshBoost();
            foreach (var c in cards)
            {
                var it = c.Item;
                bool isLocked = it.Locked();
                double cost = it.Cost();
                bool owned = cost < 0;
                var now = (locked: isLocked, level: it.Level(), cost, can: !isLocked && !owned && State.Coins >= cost);
                if (c.Shown.HasValue && c.Shown.Value.Equals(now)) continue;
                c.Shown = now;
                c.Level.text = now.locked ? "LOCKED" : it.LevelText();
                c.Desc.text = now.locked ? it.LockText() : it.Desc();
                // Locked icons are only a little paler: the padlock and the grey name say the rest, and most of the art is dark already.
                c.Icon.color = c.Icon.texture == null ? new Color(1, 1, 1, 0) : now.locked ? new Color(1f, 1f, 1f, 0.88f) : Color.white;
                c.Lock.gameObject.SetActive(now.locked);
                c.Name.color = now.locked ? Style.Muted : Style.Cream;
                c.Bg.color = now.can ? new Color(0.30f, 0.69f, 0.31f, 0.16f) : now.locked ? new Color(1, 1, 1, 0.03f) : new Color(1, 1, 1, 0.07f);
                c.Btn.gameObject.SetActive(!owned && !now.locked);
                if (!owned && !now.locked)
                {
                    c.Price.text = Hud.Format(cost);
                    c.BtnImg.color = now.can ? Style.Go : new Color(1, 1, 1, 0.12f);
                    c.Price.color = now.can ? Color.white : Style.Muted;
                }
            }
        }

        // --- the catalogue of things to buy ---------------------------------------------------

        static readonly Dictionary<string, string> UpgradeDesc = new Dictionary<string, string>
        {
            { "whetstone", "+10% snip speed" }, { "stitching", "+20% bag size" }, { "boots", "+6% walk speed" },
            { "lanolin", "+10% wool value" }, { "press", "Baler presses 60% faster" }, { "truck", "Truck carries 60% more" },
            { "contract", "Wool sells for x1.5" }, { "sheepdog", "Runs your wool to the basket" },
            { "saddlebags", "Dogs carry 60% more" }, { "baabot", "A robot that mows stripes for you" },
            { "botblades", "Baa-bots cut 30% faster" }, { "silo", "Bots keep earning while you're away" },
        };

        /// <summary>The levels you can see at the camp (WoolLine).</summary>
        static string CampNews(string id, int level) =>
            id == "press" ? level + 1 == Play.WoolLine.BeltAt ? "60% faster, with a wool belt" : level + 1 == Play.WoolLine.CraneAt ? "60% faster, and a bale crane" : null
            : id != "truck" ? null : level == 0 ? "60% more, with stake sides" : level == 3 ? "60% more: a longer lorry" : level == 7 ? "60% more: three bales high" : null;

        static readonly Dictionary<string, string> UnlockText = new Dictionary<string, string>
        {
            { "shears", "Needs hand shears" }, { "baler", "Needs the baler" }, { "backlog", "When wool waits for the truck" },
            { "dog", "Needs a sheepdog" }, { "clippers", "Needs clippers" }, { "bot", "Needs a Baa-bot" },
        };

        static readonly string[] HelperIds = { "sheepdog", "saddlebags", "baabot", "botblades", "silo" };
        static readonly string[] UpgradeIds = { "whetstone", "stitching", "boots", "lanolin", "contract", "press", "truck" };

        // The items ask the state each time, so one list per state is enough.
        static GameState listedFor;
        static readonly List<Item>[] listed = new List<Item>[AllTabs.Length];

        static List<Item> Items(Tab t, GameState s)
        {
            if (listedFor != s)
            {
                foreach (var tab in AllTabs) listed[(int)tab] = new List<Item>(MakeItems(tab, s));
                listedFor = s;
            }
            return listed[(int)t];
        }

        /// <summary>How many things on a tab you can buy right now.</summary>
        static int Ready(Tab t, GameState s)
        {
            int n = 0;
            foreach (var it in Items(t, s))
            {
                if (it.Locked()) continue;
                double cost = it.Cost();
                if (cost >= 0 && s.Coins >= cost) n++;
            }
            return n;
        }

        static IEnumerable<Item> MakeItems(Tab t, GameState s)
        {
            switch (t)
            {
                case Tab.Tools:
                    for (int i = 1; i < GameState.PrototypeTools; i++)
                    {
                        int k = i; var d = ToolCatalog.All[k];
                        yield return new Item
                        {
                            Id = d.Id, Icon = "tool" + k, Name = d.Name,
                            Desc = () => d.Kind == CutKind.Stripe ? $"{d.WidthMeters:0.#} m stripes, +{d.Hopper:N0} bag" : $"Snips {d.WidthMeters * 100:0} cm at a time",
                            LevelText = () => s.Tool >= k ? (s.Tool == k ? "IN HAND" : "OWNED") : "",
                            Cost = () => s.Tool >= k ? -1 : d.Cost,
                            Level = () => s.Tool == k ? 2 : s.Tool > k ? 1 : 0,
                            Locked = () => s.Tool < k - 1,
                            LockText = () => "Needs " + ToolCatalog.All[k - 1].Name.ToLowerInvariant(),
                            Buy = s.TryBuyNextTool,
                        };
                    }
                    for (int i = 1; i < GameState.Carries.Length; i++)
                    {
                        int k = i; var d = GameState.Carries[k];
                        yield return new Item
                        {
                            Id = "carry" + k, Icon = "carry" + k, Name = d.Name,
                            Desc = () => k == 1 ? $"Holds {d.Capacity:0} wool" : $"Room for {d.Capacity - GameState.Carries[k - 1].Capacity:N0} more wool",
                            LevelText = () => s.Carry >= k ? "OWNED" : "",
                            Cost = () => s.Carry >= k ? -1 : d.Cost,
                            Level = () => s.Carry >= k ? 1 : 0,
                            Locked = () => s.Carry < k - 1,
                            LockText = () => "Needs the " + GameState.Carries[k - 1].Name.ToLowerInvariant(),
                            Buy = s.TryBuyNextCarry,
                        };
                    }
                    break;
                case Tab.Upgrades:
                    foreach (var id in UpgradeIds) yield return UpgradeItem(id, s);
                    break;
                case Tab.Helpers:
                    foreach (var id in HelperIds) yield return UpgradeItem(id, s);
                    break;
                case Tab.Factory:
                    yield return new Item
                    {
                        Id = "baler", Icon = "baler", Name = "Baler",
                        Desc = () => "Wool sells for x2.75",
                        LevelText = () => s.Baler ? "OWNED" : "",
                        Cost = () => s.Baler ? -1 : GameState.BalerCost,
                        Level = () => s.Baler ? 1 : 0,
                        Locked = () => false,
                        LockText = () => "",
                        Buy = s.TryBuyBaler,
                    };
                    foreach (var b in GameState.Buildings)
                    {
                        var d = b;
                        // GameState.Owns joins this string on every call, too often for every frame.
                        string owned = "b:" + d.Id, needs = d.Requires == null ? null : "b:" + d.Requires;
                        yield return new Item
                        {
                            Id = d.Id, Icon = BuildingIcon(d.Id), Name = d.Name,
                            Desc = () => d.Id.StartsWith("chute") ? "Slides wool down to the basket"
                                : d.Id.StartsWith("sweater") ? d.Id == "sweater_collar" ? "She wears it once she's bare" : "Knit a piece of her sweater"
                                : $"Wool sells for x{d.ValueMultiplier:0.#}",
                            LevelText = () => s.Level(owned) > 0 ? "BUILT" : "",
                            Cost = () => s.Level(owned) > 0 ? -1 : d.Cost,
                            // Without the baler everything is locked by it, so the text changes with it.
                            Level = () => s.Level(owned) > 0 ? 2 : s.Baler ? 1 : 0,
                            Locked = () => !s.Baler || needs != null && s.Level(needs) <= 0,
                            LockText = () => !s.Baler ? "Needs the baler" : "Needs " + Array.Find(GameState.Buildings, x => x.Id == d.Requires).Name.ToLowerInvariant(),
                            Buy = () => s.TryBuild(d.Id),
                        };
                    }
                    break;
            }
        }

        static Item UpgradeItem(string id, GameState s)
        {
            var u = Array.Find(GameState.Upgrades, x => x.Id == id);
            return new Item
            {
                Id = id, Icon = id, Name = u.Name,
                Desc = () => id == "baabot" && s.Level(id) > 0 ? "Yours cut " + Hud.Format(s.BotWoolPerSecond) + " wool a second"
                    : id == "contract" && s.Level(id) < GameState.ContractNames.Length
                    ? "Sell to a " + GameState.ContractNames[s.Level(id)].ToLowerInvariant() + ": x1.5"
                    : CampNews(id, s.Level(id)) ?? (UpgradeDesc.TryGetValue(id, out var d) ? d : ""),
                LevelText = () => s.Maxed(u) ? "MAX" : "LV " + s.Level(id) + " / " + u.Max,
                Cost = () => s.Maxed(u) ? -1 : s.NextCost(u),
                Level = () => id == "baabot" ? (int)Math.Min(1e9, s.BotWoolPerSecond * 10) : s.Level(id), // the text changes with this
                Locked = () => !s.Unlocked(u),
                LockText = () => UnlockText.TryGetValue(u.Unlock, out var t) ? t : "Locked",
                Buy = () => s.TryBuyUpgrade(id),
            };
        }

        static string BuildingIcon(string id) =>
            id.StartsWith("chute") ? "chute" : id.StartsWith("sweater") ? "sweater" : id;

        /// <summary>How many things in the shop you can buy right now (the HUD badge).</summary>
        public static int AffordableCount(GameState s)
        {
            int n = 0;
            foreach (var t in AllTabs) n += Ready(t, s);
            return n;
        }

        public static string GoalIconId(GameState s, (GameState.GoalKind kind, string name, double cost) g)
        {
            switch (g.kind)
            {
                case GameState.GoalKind.Tool: return "tool" + Mathf.Min(s.Tool + 1, GameState.PrototypeTools - 1);
                case GameState.GoalKind.Carry: return "carry" + Mathf.Min(s.Carry + 1, GameState.Carries.Length - 1);
                case GameState.GoalKind.Baler: return "baler";
                case GameState.GoalKind.Building:
                    var b = Array.Find(GameState.Buildings, x => x.Name == g.name);
                    return b != null ? BuildingIcon(b.Id) : "";
                default: return "";
            }
        }
    }
}

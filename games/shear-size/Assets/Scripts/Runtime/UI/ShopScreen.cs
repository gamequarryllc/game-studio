using System;
using System.Collections.Generic;
using ShearSize.Economy;
using UnityEngine;
using UnityEngine.UI;

namespace ShearSize.UI
{
    /// <summary>
    /// Critique v1, P1: the shop. A 760 x 346 pt panel over a dimmed world with four tabs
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
            public Func<string> LevelText;       // "LV 3/25", "OWNED", or ""
            public Func<double> Cost;             // < 0: nothing to buy (owned or maxed)
            public Func<string> LockedBy;          // null when unlocked
            public Func<bool> Buy;
        }

        sealed class Card
        {
            public Item Item;
            public RectTransform Root;
            public Image Bg; public RawImage Icon; public Text Letter, Name, Level, Desc, Price;
            public Button Btn; public Image BtnImg, Lock; public Style.Pop Pop;
        }

        Hud hud;
        GameState State => hud.State;
        RectTransform root, grid, content;
        Text coinText, shornText;
        readonly Dictionary<Tab, Button> tabs = new Dictionary<Tab, Button>();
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
            var dim = root.gameObject.AddComponent<Image>(); dim.color = new Color(0, 0, 0, 0.85f); dim.raycastTarget = true;

            var panel = Style.Rect("Panel", root, new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(760, 360));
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

            // Tabs down the left.
            var names = new[] { (Tab.Tools, "TOOLS"), (Tab.Upgrades, "UPGRADES"), (Tab.Helpers, "HELPERS"), (Tab.Factory, "FACTORY") };
            for (int i = 0; i < names.Length; i++)
            {
                var (t, label) = names[i];
                var b = Style.Button("Tab" + label, panel, new Vector2(0, 1), new Vector2(14 + 52, -60 - 34 - i * 70), new Vector2(104, 64), label, Style.Locked, () => Show(t), 15);
                tabs[t] = b;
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
            var gl = content.gameObject.AddComponent<GridLayoutGroup>();
            gl.cellSize = new Vector2(200, 92); gl.spacing = new Vector2(8, 8);
            gl.constraint = GridLayoutGroup.Constraint.FixedColumnCount; gl.constraintCount = 3;
            var fit = content.gameObject.AddComponent<ContentSizeFitter>(); fit.verticalFit = ContentSizeFitter.FitMode.PreferredSize;
            grid = content;
            scroll = view.gameObject.AddComponent<ScrollRect>();
            scroll.content = content; scroll.horizontal = false; scroll.viewport = view;
            scroll.movementType = ScrollRect.MovementType.Elastic; scroll.scrollSensitivity = 20f;

            root.gameObject.SetActive(false);
        }

        public void Open() => Open(Suggested());
        public void Open(Tab t)
        {
            root.gameObject.SetActive(true);
            root.SetAsLastSibling();
            Show(t);
        }
        public void Close() => root.gameObject.SetActive(false);

        /// <summary>Open on the tab with something affordable, tools first.</summary>
        Tab Suggested()
        {
            foreach (Tab t in Enum.GetValues(typeof(Tab)))
                foreach (var it in Items(t, State))
                    if (it.LockedBy() == null && it.Cost() >= 0 && State.Coins >= it.Cost()) return t;
            return Tab.Tools;
        }

        void Show(Tab t)
        {
            tab = t;
            foreach (var c in cards) { if (Application.isPlaying) Destroy(c.Root.gameObject); else DestroyImmediate(c.Root.gameObject); }
            cards.Clear();
            foreach (var it in Items(t, State)) cards.Add(MakeCard(it));
            content.anchoredPosition = Vector2.zero;
            Refresh();
        }

        Card MakeCard(Item it)
        {
            var c = new Card { Item = it };
            c.Root = Style.Rect("Card " + it.Id, grid, new Vector2(0, 1), Vector2.zero, new Vector2(200, 92));
            c.Bg = Style.PanelOn(c.Root, new Color(1, 1, 1, 0.07f));
            c.Icon = Style.IconImage("Icon", c.Root, new Vector2(0, 1), new Vector2(34, -40), 60, it.Icon);
            c.Letter = Style.Text("Letter", c.Root, 26, TextAnchor.MiddleCenter, new Vector2(0, 1), new Vector2(34, -40), new Vector2(56, 56), Style.Muted);
            c.Letter.text = c.Icon.texture == null ? it.Name.Substring(0, 1) : "";
            c.Name = Style.Text("Name", c.Root, 16, TextAnchor.UpperLeft, new Vector2(0, 1), new Vector2(68 + 62, -16), new Vector2(124, 20));
            c.Name.text = it.Name.ToUpperInvariant();
            // Long names ("Sweater: collar and cuffs") shrink to one line: wrapped, they covered the level.
            c.Name.resizeTextForBestFit = true; c.Name.resizeTextMinSize = 9; c.Name.resizeTextMaxSize = 16; c.Name.verticalOverflow = VerticalWrapMode.Truncate;
            c.Level = Style.Text("Level", c.Root, 12, TextAnchor.UpperLeft, new Vector2(0, 1), new Vector2(68 + 62, -34), new Vector2(124, 16), Style.Gold);
            c.Desc = Style.Text("Desc", c.Root, 12, TextAnchor.UpperLeft, new Vector2(0, 1), new Vector2(66 + 64, -49), new Vector2(128, 15), Style.Muted, false);
            c.Desc.horizontalOverflow = HorizontalWrapMode.Wrap; c.Desc.resizeTextForBestFit = true; c.Desc.resizeTextMinSize = 8; c.Desc.resizeTextMaxSize = 12; c.Desc.verticalOverflow = VerticalWrapMode.Truncate;
            c.Btn = Style.Button("Price", c.Root, new Vector2(1, 0), new Vector2(-8 - 40, 5 + 14), new Vector2(80, 28), "", Style.Go, () => TryBuy(c), 15);
            c.BtnImg = c.Btn.GetComponent<Image>();
            Style.Image("Coin", c.Btn.transform, new Vector2(0, 0.5f), new Vector2(14, 0), new Vector2(16, 16), Style.Coin, Color.white).raycastTarget = false;
            c.Price = Style.Text("Label", c.Btn.transform, 16, TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), new Vector2(8, 1), new Vector2(60, 22));
            c.Lock = Style.Image("Lock", c.Root, new Vector2(0, 1), new Vector2(34 + 20, -40 - 20), new Vector2(22, 22), Style.Padlock, Style.Cream);
            c.Lock.raycastTarget = false;
            c.Pop = c.Root.gameObject.AddComponent<Style.Pop>(); c.Pop.Peak = 1.06f;
            return c;
        }

        void TryBuy(Card c)
        {
            if (c.Item.LockedBy() != null) return;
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
            coinText.text = Hud.Format(State.Coins);
            double shorn = 100.0 - State.WoollyPercent;
            shornText.text = "SHEEP " + shorn.ToString(shorn < 10 ? "F2" : "F1") + "% SHORN";
            foreach (var kv in tabs)
            {
                bool on = kv.Key == tab;
                kv.Value.GetComponent<Image>().color = on ? new Color(1, 1, 1, 0.22f) : new Color(1, 1, 1, 0.07f);
                int n = 0;
                foreach (var it in Items(kv.Key, State)) if (it.LockedBy() == null && it.Cost() >= 0 && State.Coins >= it.Cost()) n++;
                Style.SetLabel(kv.Value, (kv.Key.ToString().ToUpperInvariant()) + (n > 0 ? "\n<color=#4CAF50>" + n + " READY</color>" : ""));
            }
            foreach (var c in cards)
            {
                var it = c.Item;
                string locked = it.LockedBy();
                double cost = it.Cost();
                bool owned = cost < 0;
                bool can = locked == null && !owned && State.Coins >= cost;
                c.Level.text = locked != null ? "LOCKED" : it.LevelText();
                c.Desc.text = locked ?? it.Desc();
                c.Icon.color = c.Icon.texture == null ? new Color(1, 1, 1, 0) : locked != null ? new Color(0.62f, 0.60f, 0.56f, 0.55f) : Color.white;
                c.Lock.gameObject.SetActive(locked != null);
                c.Name.color = locked != null ? Style.Muted : Style.Cream;
                c.Bg.color = can ? new Color(0.30f, 0.69f, 0.31f, 0.16f) : locked != null ? new Color(1, 1, 1, 0.03f) : new Color(1, 1, 1, 0.07f);
                c.Btn.gameObject.SetActive(!owned && locked == null);
                if (!owned && locked == null)
                {
                    c.Price.text = Hud.Format(cost);
                    c.BtnImg.color = can ? Style.Go : new Color(1, 1, 1, 0.12f);
                    c.Price.color = can ? Color.white : Style.Muted;
                }
            }
        }

        // --- the catalogue of things to buy ---------------------------------------------------

        static readonly Dictionary<string, string> UpgradeDesc = new Dictionary<string, string>
        {
            { "whetstone", "+10% snip speed" }, { "stitching", "+20% bag size" }, { "boots", "+6% walk speed" },
            { "lanolin", "+10% wool value" }, { "press", "Baler presses 60% faster" }, { "truck", "Truck carries 60% more" },
            { "contract", "Wool sells for x1.5" }, { "sheepdog", "Runs your wool to the basket" },
            { "saddlebags", "Dogs carry 40% more" }, { "baabot", "A robot that mows stripes for you" },
            { "botblades", "Baa-bots cut 30% faster" }, { "silo", "Bots keep earning while you're away" },
        };

        static readonly Dictionary<string, string> UnlockText = new Dictionary<string, string>
        {
            { "shears", "Needs hand shears" }, { "baler", "Needs the baler" }, { "backlog", "When wool waits for the truck" },
            { "dog", "Needs a sheepdog" }, { "clippers", "Needs clippers" }, { "bot", "Needs a Baa-bot" },
        };

        static readonly string[] HelperIds = { "sheepdog", "saddlebags", "baabot", "botblades", "silo" };
        static readonly string[] UpgradeIds = { "whetstone", "stitching", "boots", "lanolin", "contract", "press", "truck" };

        static IEnumerable<Item> Items(Tab t, GameState s)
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
                            Desc = () => d.Kind == CutKind.Stripe ? $"Cuts {d.WidthMeters:0.#} m stripes" : $"Snips {d.WidthMeters * 100:0} cm at a time",
                            LevelText = () => s.Tool >= k ? (s.Tool == k ? "IN HAND" : "OWNED") : "",
                            Cost = () => s.Tool >= k ? -1 : d.Cost,
                            LockedBy = () => s.Tool >= k - 1 ? null : "Needs " + ToolCatalog.All[k - 1].Name.ToLowerInvariant(),
                            Buy = s.TryBuyNextTool,
                        };
                    }
                    for (int i = 1; i < GameState.Carries.Length; i++)
                    {
                        int k = i; var d = GameState.Carries[k];
                        yield return new Item
                        {
                            Id = "carry" + k, Icon = "carry" + k, Name = d.Name,
                            Desc = () => $"Holds {d.Capacity:0} wool",
                            LevelText = () => s.Carry >= k ? "OWNED" : "",
                            Cost = () => s.Carry >= k ? -1 : d.Cost,
                            LockedBy = () => s.Carry >= k - 1 ? null : "Needs the " + GameState.Carries[k - 1].Name.ToLowerInvariant(),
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
                        LockedBy = () => null,
                        Buy = s.TryBuyBaler,
                    };
                    foreach (var b in GameState.Buildings)
                    {
                        var d = b;
                        yield return new Item
                        {
                            Id = d.Id, Icon = BuildingIcon(d.Id), Name = d.Name,
                            Desc = () => d.Id.StartsWith("chute") ? "Slides wool down to the basket"
                                : d.Id.StartsWith("sweater") ? "Knit a piece of her sweater"
                                : $"Wool sells for x{d.ValueMultiplier:0.#}",
                            LevelText = () => s.Owns(d.Id) ? "BUILT" : "",
                            Cost = () => s.Owns(d.Id) ? -1 : d.Cost,
                            LockedBy = () => !s.Baler ? "Needs the baler"
                                : d.Requires != null && !s.Owns(d.Requires) ? "Needs " + Array.Find(GameState.Buildings, x => x.Id == d.Requires).Name.ToLowerInvariant()
                                : null,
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
                Desc = () => id == "contract" && s.Level(id) < GameState.ContractNames.Length
                    ? "Sell to a " + GameState.ContractNames[s.Level(id)].ToLowerInvariant() + ": x1.5"
                    : UpgradeDesc.TryGetValue(id, out var d) ? d : "",
                LevelText = () => s.Maxed(u) ? "MAX" : "LV " + s.Level(id) + " / " + u.Max,
                Cost = () => s.Maxed(u) ? -1 : s.NextCost(u),
                LockedBy = () => s.Unlocked(u) ? null : UnlockText.TryGetValue(u.Unlock, out var t) ? t : "Locked",
                Buy = () => s.TryBuyUpgrade(id),
            };
        }

        static string BuildingIcon(string id) =>
            id.StartsWith("chute") ? "chute" : id.StartsWith("sweater") ? "sweater" : id;

        /// <summary>How many things in the shop you can buy right now (the HUD badge).</summary>
        public static int AffordableCount(GameState s)
        {
            int n = 0;
            foreach (Tab t in Enum.GetValues(typeof(Tab)))
                foreach (var it in Items(t, s))
                    if (it.LockedBy() == null && it.Cost() >= 0 && s.Coins >= it.Cost()) n++;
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

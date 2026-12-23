using System;
using ShearSize.Economy;
using UnityEngine;
using UnityEngine.UI;

namespace ShearSize.UI
{
    /// <summary>Rewarded ads. The mock shows a 5 s test card; a real SDK slots in later.</summary>
    public interface IAds { void ShowRewarded(string placement, Action<bool> done); }

    /// <summary>In-app purchases. The mock confirms with a sheet and charges nothing.</summary>
    public interface IStore { void Buy(Offers.Product p, Action<bool> done); void Restore(Action<string[]> done); }

    /// <summary>
    /// The offer tag on the HUD's left edge (one at a time and now and then, economy spec 7), its card,
    /// the catalogue booklet, and mock ads and store for this build. Nothing here is
    /// ever forced on the player: every ad is a tap on an offer they chose.
    /// </summary>
    public sealed class Monetization : MonoBehaviour, IAds, IStore
    {
        public GameState State;
        public Offers Offers;
        public IAds Ads;
        public IStore Store;
        public Action<double> Granted;   // coins granted (for the popup and sound)

        Hud hud;
        RectTransform tag, card, sheet, catalogue;
        Text tagText, cardTitle, cardBody, sheetText;
        Button watch, noThanks;
        Offers.Kind shown;
        bool busy;
        // What the tag shows, so its text is only built when that changes.
        Offers.Kind current; double currentCoins, tagCoins = -1; Offers.Kind tagKind; bool tagFree;
        (bool busy, bool licence, double find) askedFor; float askTimer;

        public bool SheetOpen => sheet.gameObject.activeSelf;

        public static Monetization Create(Hud hud, GameState state, Offers offers)
        {
            var m = hud.gameObject.AddComponent<Monetization>();
            m.hud = hud; m.State = state; m.Offers = offers;
            m.Ads = m; m.Store = m;   // mocks until the real SDKs are wired
            m.Build();
            return m;
        }

        void Build()
        {
            var safe = hud.Safe;
            // Offer tag: left edge, a third of the way down.
            tag = Hud.Rect("OfferTag", safe, new Vector2(0, 0.62f), new Vector2(0, 0.62f), new Vector2(18 + 110, 0), new Vector2(220, 30));
            var tagHit = Style.PanelOn(tag, new Color(0.55f, 0.36f, 0.12f, 0.92f)); tagHit.raycastTarget = true;
            var tagBtn = tag.gameObject.AddComponent<Button>(); tagBtn.targetGraphic = tagHit;
            tagBtn.onClick.AddListener(OpenCard);
            Style.GrowHit(tag, new Vector2(220, 30)); // looks 30 pt tall, takes a tap over 44
            tagText = Hud.Txt("Text", tag, hud.labels, 13, TextAnchor.MiddleLeft, new Vector2(0, 0.5f), new Vector2(110 + 10, 0), new Vector2(220, 20));

            card = Panel("OfferCard", new Vector2(360, 170));
            cardTitle = Hud.Txt("Title", card, hud.labels, 18, TextAnchor.UpperCenter, new Vector2(0.5f, 1), new Vector2(0, -24), new Vector2(330, 24));
            cardBody = Hud.Txt("Body", card, hud.numbers, 15, TextAnchor.UpperCenter, new Vector2(0.5f, 1), new Vector2(0, -60), new Vector2(330, 40));
            cardBody.horizontalOverflow = HorizontalWrapMode.Wrap;
            watch = Btn(card, "WATCH", new Vector2(0.5f, 0), new Vector2(70, 30), Hud.Raddle, () => { var k = shown; Close(card); Watch(k); });
            noThanks = Btn(card, "NO THANKS", new Vector2(0.5f, 0), new Vector2(-70, 30), new Color(1, 1, 1, 0.15f), () => { Offers.Decline(shown); askTimer = 0f; Close(card); });
            card.gameObject.SetActive(false);

            sheet = Panel("MockSheet", new Vector2(420, 200));
            sheetText = Hud.Txt("Text", sheet, hud.numbers, 16, TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), new Vector2(0, 30), new Vector2(380, 100));
            sheetText.horizontalOverflow = HorizontalWrapMode.Wrap;
            sheet.gameObject.SetActive(false);

            catalogue = Panel("Catalogue", new Vector2(520, 330));
            Hud.Txt("Title", catalogue, hud.labels, 20, TextAnchor.UpperCenter, new Vector2(0.5f, 1), new Vector2(0, -22), new Vector2(480, 26)).text = "THE MERCHANT'S CATALOGUE";
            for (int i = 0; i < Offers.Catalogue.Length; i++)
            {
                var p = Offers.Catalogue[i];
                float y = -66 - i * 52;
                var name = Hud.Txt("Name" + i, catalogue, hud.labels, 14, TextAnchor.MiddleLeft, new Vector2(0, 1), new Vector2(24 + 150, y), new Vector2(300, 20));
                name.text = p.Name.ToUpperInvariant();
                var blurb = Hud.Txt("Blurb" + i, catalogue, hud.numbers, 13, TextAnchor.MiddleLeft, new Vector2(0, 1), new Vector2(24 + 150, y - 18), new Vector2(300, 18));
                blurb.text = p.Blurb; blurb.color = new Color(1, 1, 1, 0.7f);
                Btn(catalogue, p.Price, new Vector2(1, 1), new Vector2(-70, y - 8), Hud.Raddle, () => Buy(p));
            }
            Btn(catalogue, "RESTORE PURCHASES", new Vector2(0.5f, 0), new Vector2(-90, 26), new Color(1, 1, 1, 0.15f), RestoreAll, 170);
            Btn(catalogue, "CLOSE", new Vector2(0.5f, 0), new Vector2(100, 26), new Color(1, 1, 1, 0.15f), () => Close(catalogue));
            catalogue.gameObject.SetActive(false);
        }

        void Update()
        {
            // Working out the offer is not free (it walks the whole economy for the next goal), so four times
            // a second is enough, and at once when an ad, a purchase or a golden find changes it.
            askTimer -= Time.unscaledDeltaTime;
            var ask = (busy, Offers.Licence, Offers.PendingFind);
            if (askTimer <= 0f || !ask.Equals(askedFor)) Ask(ask);
            if (!card.gameObject.activeSelf) shown = current;
            bool on = current != Offers.Kind.None;
            if (tag.gameObject.activeSelf != on) tag.gameObject.SetActive(on);
            if (!on || current == tagKind && currentCoins == tagCoins && Offers.Licence == tagFree) return;
            tagKind = current; tagCoins = currentCoins; tagFree = Offers.Licence;
            tagText.text = Offers.Describe(current, State) + (Offers.Licence ? "  > TAKE" : "  > WATCH");
        }

        void Ask((bool, bool, double) ask)
        {
            askTimer = 0.25f; askedFor = ask;
            current = busy ? Offers.Kind.None : Offers.Tag(State);
            currentCoins = current == Offers.Kind.DoubleFind ? Offers.PendingFind : current == Offers.Kind.ExpressTruck ? Offers.ExpressCoins(State) : 0;
        }

        void OpenCard()
        {
            if (shown == Offers.Kind.None) return;
            cardTitle.text = shown == Offers.Kind.DoubleFind ? "DOUBLE THE FIND" : shown == Offers.Kind.MarketDay ? "MARKET DAY" : "EXPRESS TRUCK";
            cardBody.text = shown == Offers.Kind.DoubleFind ? $"Another {Offers.PendingFind:N0} coins."
                : shown == Offers.Kind.MarketDay ? "Wool sells for double for 5 minutes. Stacks up to 15."
                : $"{Offers.ExpressCoins(State):N0} coins now: three minutes of income.";
            watch.GetComponentInChildren<Text>().text = Offers.Licence ? "TAKE IT" : "WATCH AN AD";
            Open(card);
        }

        void Watch(Offers.Kind k, bool fromHud = true)
        {
            if (Offers.Licence) { Give(k, fromHud); return; }
            busy = true;
            Ads.ShowRewarded(k.ToString(), ok => { busy = false; if (ok) Give(k, fromHud); });
        }

        /// <summary>The WATCH button in the shop: the same ad and the same reward as the tag's.</summary>
        public void WatchMarketDay() { if (!busy && Offers.MarketDay(State) == Offers.Shelf.Ready) Watch(Offers.Kind.MarketDay, false); }

        void Give(Offers.Kind k, bool fromHud)
        {
            double c = Offers.Grant(k, State, fromHud);
            askTimer = 0f;
            Granted?.Invoke(c);
        }

        public void OpenCatalogue() { if (!busy) Open(catalogue); }

        void Buy(Offers.Product p)
        {
            if (p.Id == "licence" && Offers.Licence) { Notice("You already hold the licence."); return; }
            busy = true;
            Store.Buy(p, ok =>
            {
                busy = false;
                if (!ok) return;
                double c = Offers.Purchased(p.Id, State);
                Granted?.Invoke(c);
            });
        }

        public void RestoreAll() => Store.Restore(ids => { foreach (var id in ids) Offers.Purchased(id, State); Notice(ids.Length > 0 ? "Purchases restored." : "Nothing to restore."); });

        // --- mocks -----------------------------------------------------------------------

        public void ShowRewarded(string placement, Action<bool> done)
        {
            Time.timeScale = 0f;
            sheetText.text = "TEST AD\n\nA real rewarded ad plays here in the store build.";
            float left = 5f;
            var close = Btn(sheet, "CLOSE (5)", new Vector2(0.5f, 0), new Vector2(0, 28), new Color(1, 1, 1, 0.15f), null);
            var label = close.GetComponentInChildren<Text>();
            close.interactable = false;
            var timer = sheet.gameObject.AddComponent<Countdown>();
            timer.Tick = dt =>
            {
                left -= dt;
                label.text = left > 0 ? $"CLOSE ({Mathf.CeilToInt(left)})" : "CLOSE";
                close.interactable = left <= 0;
            };
            close.onClick.AddListener(() =>
            {
                Destroy(timer); Destroy(close.gameObject);
                Close(sheet); Time.timeScale = 1f; done(true);
            });
            Open(sheet);
        }

        public void Buy(Offers.Product p, Action<bool> done)
        {
            sheetText.text = $"{p.Name.ToUpperInvariant()}  {p.Price}\n\nTest purchase. Nothing is charged in this build.";
            Button ok = null, cancel = null;
            ok = Btn(sheet, "BUY", new Vector2(0.5f, 0), new Vector2(70, 28), Hud.Raddle, () => { Cleanup(); done(true); });
            cancel = Btn(sheet, "CANCEL", new Vector2(0.5f, 0), new Vector2(-70, 28), new Color(1, 1, 1, 0.15f), () => { Cleanup(); done(false); });
            void Cleanup() { Destroy(ok.gameObject); Destroy(cancel.gameObject); Close(sheet); }
            Open(sheet);
        }

        /// <summary>
        /// The welcome-back card: what the robots sheared while you were away. "Collect" pays it;
        /// "Double it" (an opt-in ad, free with the licence) pays twice, when the haul is worth it.
        /// </summary>
        public void WelcomeBack(double coins, float minutes, int siloMinutes, bool doubleable, Action<double> pay)
        {
            string held = minutes > siloMinutes ? $"\nThe silo held the last {siloMinutes} minutes." : "";
            sheetText.text = $"WELCOME BACK\n\nThe Baa-bots kept shearing for {Mathf.FloorToInt(Mathf.Min(minutes, siloMinutes))} minutes.{held}\n{coins:N0} coins in the silo.";
            Button collect = null, twice = null;
            void Cleanup() { Destroy(collect.gameObject); if (twice != null) Destroy(twice.gameObject); Close(sheet); }
            collect = Btn(sheet, "COLLECT", new Vector2(0.5f, 0), new Vector2(doubleable ? -70 : 0, 28), new Color(1, 1, 1, 0.15f), () => { Cleanup(); pay(coins); });
            if (doubleable)
                twice = Btn(sheet, Offers.Licence ? "DOUBLE IT" : "DOUBLE IT (AD)", new Vector2(0.5f, 0), new Vector2(70, 28), Hud.Raddle, () =>
                {
                    Cleanup();
                    if (Offers.Licence) { pay(coins * 2); return; }
                    busy = true;
                    Ads.ShowRewarded("haul", ok => { busy = false; pay(ok ? coins * 2 : coins); });
                });
            Open(sheet);
        }

        public void Restore(Action<string[]> done) => done(Offers.Licence ? new[] { "licence" } : new string[0]);

        void Notice(string text)
        {
            sheetText.text = text;
            Button ok = null;
            ok = Btn(sheet, "OK", new Vector2(0.5f, 0), new Vector2(0, 28), new Color(1, 1, 1, 0.15f), () => { Destroy(ok.gameObject); Close(sheet); });
            Open(sheet);
        }

        sealed class Countdown : MonoBehaviour
        {
            public Action<float> Tick;
            void Update() => Tick?.Invoke(Time.unscaledDeltaTime);
        }

        // --- building blocks ---------------------------------------------------------------

        RectTransform Panel(string name, Vector2 size)
        {
            // Each modal sits on its own full-screen dim, which also hides the HUD under it (critique v4, 4).
            var dim = Style.Stretch(name + "Dim", hud.transform);
            var dimImg = dim.gameObject.AddComponent<Image>(); dimImg.color = new Color(0, 0, 0, 0.85f); dimImg.raycastTarget = true;
            modals.Add(dim);
            var r = Hud.Rect(name, hud.SafeFrame(dim), new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), Vector2.zero, size);
            Style.PanelOn(r, Style.PanelDeep).raycastTarget = true;
            dim.gameObject.SetActive(false);
            return r;
        }

        Button Btn(RectTransform parent, string label, Vector2 anchor, Vector2 pos, Color color, Action click, float width = 130)
        {
            if (color == Hud.Raddle) color = Style.Go;
            var b = Style.Button("Button", parent, anchor, pos, new Vector2(width, 40), label, color, click, 15);
            b.transform.SetAsLastSibling();
            return b;
        }

        static Image Img(string name, RectTransform parent, Vector2 anchor, Vector2 pos, Vector2 size, Color c) =>
            Hud.Img(name, parent, anchor, pos, size, Hud.Square(), c);

        readonly System.Collections.Generic.List<RectTransform> modals = new System.Collections.Generic.List<RectTransform>();
        /// <summary>True while an offer card, sheet or the catalogue is up (the HUD hides under it).</summary>
        public bool ModalOpen { get { foreach (var m in modals) if (m.gameObject.activeSelf) return true; return false; } }
        static Transform DimOf(RectTransform r) => r.parent != null && r.parent.parent != null ? r.parent.parent : r.parent;
        static void Open(RectTransform r) { r.gameObject.SetActive(true); var d = DimOf(r); d.gameObject.SetActive(true); d.SetAsLastSibling(); }
        static void Close(RectTransform r) { r.gameObject.SetActive(false); DimOf(r).gameObject.SetActive(false); }
    }
}

using System;
using ShearSize.Economy;
using ShearSize.UI;
using ShearSize.World;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.UI;

namespace ShearSize.Play
{
    /// <summary>
    /// The ending (economy spec 8, first version): when the last sweater piece is knitted the
    /// camera pulls back to the whole sheep, the giant sweater drops over it, and a card
    /// offers "It grew back" (New Game+). Tap to skip the camera move. The card comes back on the
    /// next launch if it was never answered; after "keep looking" a button under the shorn bar
    /// opens it again at any time, so a new sheep is never out of reach.
    /// </summary>
    public sealed class Ending : MonoBehaviour
    {
        public Game Game;
        public bool Playing { get; private set; }
        public static readonly Vector3 OverviewEye = new Vector3(150f, 72f, 118f);
        public static readonly Vector3 OverviewAt = new Vector3(5f, 14f, 0f);
        const float PullTime = 5f, DropAt = 5.5f, DropTime = 2.2f, CardAt = 9f;

        Transform sweater;
        GameObject card;
        UnityEngine.UI.Button again;
        float t;
        Vector3 fromEye; Quaternion fromRot;
        bool cardShown;

        public static Ending Create(Game game)
        {
            var e = game.gameObject.AddComponent<Ending>();
            e.Game = game;
            e.sweater = BuildSweater(game.transform);
            e.sweater.gameObject.SetActive(false);
            return e;
        }

        public bool CardUp => card != null;
        /// <summary>The "next sheep" button is there to tap.</summary>
        public bool Offered => again != null && again.gameObject.activeSelf;

        /// <summary>Plays the ending; with toCard it cuts straight to the card. Nothing is marked as seen before the card is up.</summary>
        public void Begin(bool toCard = false)
        {
            if (Playing) return;
            Playing = true; t = toCard ? CardAt : 0f; cardShown = false;
            if (Game.Hud.Shop.IsOpen) Game.Hud.Shop.Close();
            if (Game.Hud.Settings.IsOpen) Game.Hud.Settings.Close(); // also unpauses
            Game.Chutes.enabled = false; // no ride may start under the camera
            var cam = Game.World.Camera.transform;
            fromEye = cam.position; fromRot = cam.rotation;
            Game.Player.enabled = false;
            Game.Cutter.enabled = false;
            Game.Tool.gameObject.SetActive(false);
            Game.Hud.gameObject.SetActive(false);
            sweater.gameObject.SetActive(true);
            sweater.position = Vector3.up * (toCard ? 0f : 70f);
        }

        /// <summary>The way back to the card after "keep looking".</summary>
        void ShowButton()
        {
            var s = Game.State;
            bool show = !Playing && s.SweaterDone && s.EndingSeen && !s.EndingUnanswered;
            if (again == null)
            {
                if (!show) return;
                // Under the shorn bar, above the offer tag; it hides with the rest of the HUD in menus.
                again = Style.Button("NextSheep", Game.Hud.Safe, new Vector2(0, 1), new Vector2(16 + 80, -90 - 16), new Vector2(160, 32), "NEXT SHEEP", Style.Go, () => Game.OfferNextSheep(), 15);
            }
            if (again.gameObject.activeSelf != show) again.gameObject.SetActive(show);
        }

        void Update()
        {
            ShowButton();
            if (!Playing) return;
            float dt = Time.deltaTime;
            t += dt;
            if (!cardShown && t > 0.5f && t < CardAt && (Pointer.current?.press.wasPressedThisFrame ?? false))
                t = CardAt; // skip
            var cam = Game.World.Camera.transform;
            float p = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(t / PullTime));
            cam.position = Vector3.Lerp(fromEye, OverviewEye, p) + Vector3.up * Mathf.Sin(p * Mathf.PI) * 30f;
            cam.rotation = Quaternion.Slerp(fromRot, Quaternion.LookRotation(OverviewAt - OverviewEye), p);
            Game.World.View.Focus(Game.Player.Feet);

            // The sweater falls the last metres with a soft settle.
            float d = Mathf.Clamp01((t - DropAt) / DropTime);
            float fall = 1f - d * d;
            float settle = d >= 1f ? 0f : Mathf.Sin(d * Mathf.PI * 3f) * (1f - d) * 0.6f * d;
            sweater.position = Vector3.up * (70f * fall + settle);
            if (d >= 1f && !cardShown) { cardShown = true; Game.Sound.PlayShing(); Haptics.Play(Haptics.Purchase); ShowCard(); }
        }

        void ShowCard()
        {
            var hud = Game.Hud;
            Close();
            Game.State.MarkEndingShown();
            var canvas = hud.GetComponentInParent<Canvas>();
            // The HUD is hidden; the card goes on its own canvas so it shows on its own.
            var go = card = new GameObject("EndingCard");
            var c = go.AddComponent<Canvas>();
            c.renderMode = canvas != null ? canvas.renderMode : RenderMode.ScreenSpaceOverlay;
            if (canvas != null) { c.worldCamera = canvas.worldCamera; c.planeDistance = canvas.planeDistance; }
            var scaler = go.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(844, 390);
            scaler.matchWidthOrHeight = 1f;
            go.AddComponent<GraphicRaycaster>();
            var panel = Hud.Rect("Card", (RectTransform)go.transform, new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f), new Vector2(0, -10), new Vector2(330, 190));
            panel.gameObject.AddComponent<Image>().color = new Color(0.07f, 0.065f, 0.06f, 0.9f);
            var s = Game.State;
            var title = Hud.Txt("Title", panel, hud.labels, 22, TextAnchor.UpperCenter, new Vector2(0.5f, 1), new Vector2(0, -26), new Vector2(300, 30));
            title.text = s.Runs == 0 ? "SHE'S WARM" : $"SHEEP {s.Runs + 1}: WARM";
            int m = s.PlaySeconds / 60;
            var body = Hud.Txt("Stats", panel, hud.numbers, 16, TextAnchor.UpperCenter, new Vector2(0.5f, 1), new Vector2(0, -78), new Vector2(300, 70));
            body.text = $"Sheared in {m / 60}h {m % 60:00}m\n{Hud.Format((float)s.Shorn)} wool shorn\nNext sheep: wool worth x{2.0 * (1.0 + 0.25 * s.Runs):0.##}";
            Btn(panel, "IT GREW BACK", new Vector2(0, 30), Hud.Raddle, () => Game.NewGamePlus());
            Btn(panel, "KEEP LOOKING", new Vector2(0, -8), new Color(1, 1, 1, 0.12f), KeepLooking, 150, 26);
        }

        void Btn(RectTransform parent, string label, Vector2 pos, Color color, Action click, float w = 190, float h = 34)
        {
            var r = Hud.Rect("Button", parent, new Vector2(0.5f, 0), new Vector2(0.5f, 0), pos + new Vector2(0, h * 0.5f + 8), new Vector2(w, h));
            var img = r.gameObject.AddComponent<Image>(); img.color = color;
            var b = r.gameObject.AddComponent<Button>(); b.targetGraphic = img;
            b.onClick.AddListener(() => click());
            var txt = Hud.Txt("Label", r, Game.Hud.labels, 14, TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(w, 20));
            txt.text = label;
        }

        void Close() { if (card != null) Destroy(card); card = null; }

        /// <summary>The card's second button: the ending is answered, the new sheep can wait.</summary>
        public void KeepLooking()
        {
            Game.State.MarkEnded();
            Finish();
        }

        /// <summary>Back to play where you stood; the sweater stays on.</summary>
        public void Finish()
        {
            Close();
            Playing = false;
            Game.Chutes.enabled = true;
            Game.Player.enabled = true;
            Game.Cutter.enabled = true;
            Game.Tool.gameObject.SetActive(true);
            Game.Hud.gameObject.SetActive(true);
        }

        /// <summary>New Game+: the sweater comes off with the regrown wool.</summary>
        public void TakeOff()
        {
            Finish();
            sweater.gameObject.SetActive(false);
        }

        /// <summary>For screenshots: the sweater sitting on the sheep.</summary>
        public void ShowSweater() { sweater.gameObject.SetActive(true); sweater.position = Vector3.zero; }

        // --- the sweater ------------------------------------------------------------------

        static readonly Color32 Cream = new Color32(222, 208, 182, 235), Red = new Color32(150, 34, 30, 235), Navy = new Color32(34, 44, 78, 235);

        /// <summary>
        /// A knitted shell over the body and neck, 0.4 m above the full fleece: cream with
        /// Fair Isle bands round the girth and red ribbing where it ends.
        /// </summary>
        public static Transform BuildSweater(Transform parent)
        {
            const float step = 0.75f;
            int x0 = -94, x1 = 122, z0 = -66, z1 = 66;
            int nx = (int)((x1 - x0) / step) + 1, nz = (int)((z1 - z0) / step) + 1;
            var v = new Vector3[nx * nz];
            var col = new Color32[nx * nz];
            var inside = new bool[nx * nz];
            for (int j = 0; j < nz; j++)
            for (int i = 0; i < nx; i++)
            {
                float x = x0 + i * step, z = z0 + j * step;
                int k = j * nx + i;
                float skin = SheepShape.Skin(x, z);
                inside[k] = skin > 0.6f && SheepShape.RegionAt(x, z) == SheepShape.Region.Body;
                v[k] = new Vector3(x, skin + SheepShape.OriginalWool(x, z) + 0.4f, z);
                col[k] = Knit(x, z);
            }
            // Ribbing: a cuff 2.5 m wide along every edge.
            for (int j = 0; j < nz; j++)
            for (int i = 0; i < nx; i++)
            {
                int k = j * nx + i;
                if (!inside[k]) continue;
                bool edge = false;
                for (int dj = -3; dj <= 3 && !edge; dj += 3)
                for (int di = -3; di <= 3 && !edge; di += 3)
                {
                    int ii = Mathf.Clamp(i + di, 0, nx - 1), jj = Mathf.Clamp(j + dj, 0, nz - 1);
                    edge = !inside[jj * nx + ii];
                }
                if (edge)
                {
                    bool rib = ((int)((v[k].x + v[k].z) / 0.75f) & 1) == 0;
                    col[k] = rib ? Red : new Color32(120, 26, 24, 235);
                }
            }
            var tris = new System.Collections.Generic.List<int>();
            for (int j = 0; j < nz - 1; j++)
            for (int i = 0; i < nx - 1; i++)
            {
                int a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
                if (!(inside[a] && inside[b] && inside[c] && inside[d])) continue;
                tris.Add(a); tris.Add(c); tris.Add(b);
                tris.Add(b); tris.Add(c); tris.Add(d);
            }
            var mesh = new Mesh { name = "Sweater", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.vertices = v; mesh.colors32 = col;
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            var go = new GameObject("Sweater");
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mat = Resources.Load<Material>("Materials/Prop");
            go.AddComponent<MeshRenderer>().sharedMaterial = mat;
            return go.transform;
        }

        /// <summary>Cream body; every 16 m round the girth a band: red, navy diamonds, red.</summary>
        static Color32 Knit(float x, float z)
        {
            float u = Mathf.Repeat(x + 4f, 16f);
            if (u < 0.9f || (u > 4.1f && u < 5f)) return Red;
            if (u >= 0.9f && u <= 4.1f)
            {
                // Diamonds 3.2 m tall, 3.2 m apart along the band.
                float a = Mathf.Abs(u - 2.5f) / 1.6f;
                float b = Mathf.Abs(Mathf.Repeat(z, 3.2f) - 1.6f) / 1.6f;
                return a + b < 0.75f ? Navy : Cream;
            }
            // A row of small navy dots in the cream, offset each row.
            float row = Mathf.Repeat(u - 5f, 2.2f), dot = Mathf.Repeat(z + (((int)((u - 5f) / 2.2f)) & 1) * 1.1f, 2.2f);
            return row < 0.6f && dot < 0.6f && u > 7f && u < 13f ? Navy : Cream;
        }
    }
}

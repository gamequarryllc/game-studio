using System;
using UnityEngine;
using UnityEngine.UI;

namespace ShearSize.UI
{
    /// <summary>
    /// Critique v1, P1: one panel style for the whole game. Rounded dark panels
    /// (radius 10 pt, #1E1A16 at 78%, a faint light edge), outlined text, real
    /// buttons with a press bounce, 44 pt minimum tap targets. Sprites are drawn
    /// in code so the UI needs no imported art.
    /// </summary>
    public static class Style
    {
        public static readonly Color PanelFill = new Color(0.118f, 0.102f, 0.086f, 0.80f);   // #1E1A16
        public static readonly Color PanelDeep = new Color(0.075f, 0.065f, 0.055f, 0.94f);
        public static readonly Color Edge = new Color(0.937f, 0.914f, 0.863f, 0.22f);
        public static readonly Color Cream = new Color(0.965f, 0.945f, 0.894f);
        public static readonly Color Muted = new Color(0.965f, 0.945f, 0.894f, 0.62f);
        public static readonly Color Gold = new Color(1.0f, 0.776f, 0.231f);                 // #FFC63B
        public static readonly Color Go = new Color(0.298f, 0.686f, 0.314f);                  // #4CAF50
        public static readonly Color GoDark = new Color(0.20f, 0.49f, 0.22f);
        public static readonly Color Red = new Color(0.871f, 0.267f, 0.208f);                 // #DE4435
        public static readonly Color Locked = new Color(1f, 1f, 1f, 0.10f);
        public static readonly Color Shadow = new Color(0f, 0f, 0f, 0.75f);

        static Font font;
        public static Font Font => font != null ? font : (font = Resources.Load<Font>("Fonts/BarlowCondensed-SemiBold"));

        // --- sprites ------------------------------------------------------------------

        static Sprite panel, panelEdge, pill, disc, ring, coin, square;

        /// <summary>A rounded rectangle, 9-sliced. 64 px texture, 20 px radius = 10 pt at the canvas' 2x.</summary>
        public static Sprite Panel => panel != null ? panel : (panel = Rounded(64, 20, 0f));
        /// <summary>The same shape as an outline only, for the 1 pt edge.</summary>
        public static Sprite PanelEdge => panelEdge != null ? panelEdge : (panelEdge = Rounded(64, 20, 2.2f));
        public static Sprite Pill => pill != null ? pill : (pill = Rounded(64, 31, 0f));
        public static Sprite Disc => disc != null ? disc : (disc = Rounded(64, 31, 0f));
        public static Sprite Ring => ring != null ? ring : (ring = Rounded(128, 63, 5f));
        static Sprite thinRing, padlock, cross;
        /// <summary>A bolder ring for the reticle: about 2 pt at its 18 pt size.</summary>
        public static Sprite ThinRing => thinRing != null ? thinRing : (thinRing = Rounded(128, 63, 13f));
        /// <summary>A white cross of two round-ended strokes, for closing things.</summary>
        public static Sprite Cross
        {
            get
            {
                if (cross != null) return cross;
                const int n = 64; const float arm = 24f, half = 4.6f; // the strokes reach this far out from the middle on each axis, and are twice this thick
                var tex = new Texture2D(n, n, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
                var px = new Color32[n * n];
                for (int y = 0; y < n; y++)
                for (int x = 0; x < n; x++)
                {
                    // One quarter stands for all four: the distance to the diagonal from the middle to (arm, arm).
                    var p = new Vector2(Mathf.Abs(x + 0.5f - n * 0.5f), Mathf.Abs(y + 0.5f - n * 0.5f));
                    float along = Mathf.Clamp((p.x + p.y) * 0.5f, 0f, arm);
                    px[y * n + x] = new Color32(255, 255, 255, (byte)(Mathf.Clamp01(0.5f + half - (p - new Vector2(along, along)).magnitude) * 255));
                }
                tex.SetPixels32(px); tex.Apply();
                return cross = Sprite.Create(tex, new UnityEngine.Rect(0, 0, n, n), new Vector2(0.5f, 0.5f), 100f);
            }
        }
        /// <summary>A white padlock (body plus shackle) for locked shop cards.</summary>
        public static Sprite Padlock
        {
            get
            {
                if (padlock != null) return padlock;
                const int n = 64;
                var tex = new Texture2D(n, n, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
                var px = new Color32[n * n];
                for (int y = 0; y < n; y++)
                for (int x = 0; x < n; x++)
                {
                    float fx = x + 0.5f, fy = y + 0.5f;
                    // Body: rounded box from y 4..36, x 12..52.
                    float bx = Mathf.Abs(fx - 32f) - 16f, by = Mathf.Abs(fy - 20f) - 12f;
                    float body = new Vector2(Mathf.Max(bx, 0), Mathf.Max(by, 0)).magnitude + Mathf.Min(Mathf.Max(bx, by), 0f) - 4f;
                    // Shackle: a ring of radius 12, 5 px thick, top half plus legs down into the body.
                    float dx = fx - 32f, dy = fy - 38f;
                    float arc = dy >= 0 ? Mathf.Abs(new Vector2(dx, dy).magnitude - 12f) - 2.8f : Mathf.Abs(Mathf.Abs(dx) - 12f) - 2.8f;
                    float d = Mathf.Min(body, arc);
                    float a = Mathf.Clamp01(0.5f - d);
                    // Keyhole cut into the body.
                    float kh = Mathf.Min(new Vector2(fx - 32f, fy - 22f).magnitude - 3.5f, Mathf.Max(Mathf.Abs(fx - 32f) - 1.6f, Mathf.Abs(fy - 16f) - 5f));
                    if (body < 0) a *= Mathf.Clamp01(kh + 0.5f);
                    px[y * n + x] = new Color32(255, 255, 255, (byte)(a * 255));
                }
                tex.SetPixels32(px); tex.Apply();
                return padlock = Sprite.Create(tex, new UnityEngine.Rect(0, 0, n, n), new Vector2(0.5f, 0.5f), 100f);
            }
        }
        public static Sprite Square => square != null ? square : (square = Rounded(8, 0, 0f));

        static Sprite Rounded(int n, float radius, float stroke)
        {
            var tex = new Texture2D(n, n, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            var px = new Color32[n * n];
            float r = Mathf.Max(radius, 0.001f);
            for (int y = 0; y < n; y++)
            for (int x = 0; x < n; x++)
            {
                // Signed distance to a rounded square that fills the texture.
                float qx = Mathf.Abs(x + 0.5f - n * 0.5f) - (n * 0.5f - r);
                float qy = Mathf.Abs(y + 0.5f - n * 0.5f) - (n * 0.5f - r);
                float outside = new Vector2(Mathf.Max(qx, 0), Mathf.Max(qy, 0)).magnitude + Mathf.Min(Mathf.Max(qx, qy), 0f) - r;
                float a = Mathf.Clamp01(0.5f - outside);
                if (stroke > 0f) a *= Mathf.Clamp01(stroke + 0.5f + outside);
                px[y * n + x] = new Color32(255, 255, 255, (byte)(a * 255));
            }
            tex.SetPixels32(px); tex.Apply();
            float b = Mathf.Min(radius + 2, n / 2f - 1);
            return Sprite.Create(tex, new Rect(0, 0, n, n), new Vector2(0.5f, 0.5f), 200f, 0, SpriteMeshType.FullRect, new Vector4(b, b, b, b));
        }

        /// <summary>A minted coin: gold disc, darker rim, a raised inner ring and a highlight.</summary>
        public static Sprite Coin
        {
            get
            {
                if (coin != null) return coin;
                const int n = 96;
                var tex = new Texture2D(n, n, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
                var px = new Color32[n * n];
                var rim = new Color(0.72f, 0.48f, 0.08f); var face = new Color(1f, 0.80f, 0.26f); var hi = new Color(1f, 0.95f, 0.70f);
                for (int y = 0; y < n; y++)
                for (int x = 0; x < n; x++)
                {
                    var p = new Vector2(x + 0.5f - n / 2f, y + 0.5f - n / 2f) / (n / 2f);
                    float d = p.magnitude;
                    float a = Mathf.Clamp01((1f - d) * n * 0.5f);
                    Color c = d > 0.86f ? rim : face;
                    if (d > 0.62f && d < 0.70f) c = Color.Lerp(face, rim, 0.55f);              // inner ring
                    float light = Mathf.Clamp01(0.5f + 0.5f * Vector2.Dot(p, new Vector2(-0.6f, 0.8f)));
                    c = Color.Lerp(c * 0.82f, c, light);
                    float spec = Mathf.Clamp01(1f - (p - new Vector2(-0.35f, 0.4f)).magnitude / 0.28f);
                    c = Color.Lerp(c, hi, spec * 0.8f);
                    c.a = a;
                    px[y * n + x] = c;
                }
                tex.SetPixels32(px); tex.Apply();
                return coin = Sprite.Create(tex, new Rect(0, 0, n, n), new Vector2(0.5f, 0.5f), 100f);
            }
        }

        // --- elements ------------------------------------------------------------------

        public static RectTransform Rect(string name, Transform parent, Vector2 anchor, Vector2 pos, Vector2 size)
        {
            var go = new GameObject(name, typeof(RectTransform));
            var r = (RectTransform)go.transform;
            r.SetParent(parent, false);
            r.anchorMin = r.anchorMax = anchor;
            r.pivot = new Vector2(0.5f, 0.5f);
            r.anchoredPosition = pos; r.sizeDelta = size;
            return r;
        }

        public static RectTransform Stretch(string name, Transform parent, float inset = 0f)
        {
            var r = Rect(name, parent, Vector2.zero, Vector2.zero, Vector2.zero);
            r.anchorMin = Vector2.zero; r.anchorMax = Vector2.one;
            r.offsetMin = new Vector2(inset, inset); r.offsetMax = new Vector2(-inset, -inset);
            return r;
        }

        /// <summary>A rounded dark panel with a faint edge.</summary>
        public static Image PanelOn(RectTransform r, Color? fill = null, bool edge = true)
        {
            var img = r.gameObject.AddComponent<Image>();
            img.sprite = Panel; img.type = UnityEngine.UI.Image.Type.Sliced; img.color = fill ?? PanelFill;
            img.pixelsPerUnitMultiplier = 1f;
            img.raycastTarget = false;
            if (edge)
            {
                var e = Stretch("Edge", r);
                var ei = e.gameObject.AddComponent<Image>();
                ei.sprite = PanelEdge; ei.type = UnityEngine.UI.Image.Type.Sliced; ei.color = Edge; ei.raycastTarget = false;
                ei.pixelsPerUnitMultiplier = 1f;
            }
            return img;
        }

        public static Image Image(string name, Transform parent, Vector2 anchor, Vector2 pos, Vector2 size, Sprite sprite, Color color, bool sliced = false)
        {
            var r = Rect(name, parent, anchor, pos, size);
            var i = r.gameObject.AddComponent<Image>();
            i.sprite = sprite; i.color = color; i.raycastTarget = false;
            if (sliced) { i.type = UnityEngine.UI.Image.Type.Sliced; i.pixelsPerUnitMultiplier = 1f; }
            return i;
        }

        /// <summary>Text with a 1.5 pt dark outline, so it reads over wool and sky alike.</summary>
        public static Text Text(string name, Transform parent, int size, TextAnchor align, Vector2 anchor, Vector2 pos, Vector2 box, Color? color = null, bool outline = true)
        {
            var r = Rect(name, parent, anchor, pos, box);
            var t = r.gameObject.AddComponent<Text>();
            t.font = Font; t.fontSize = size; t.alignment = align; t.color = color ?? Cream;
            t.horizontalOverflow = HorizontalWrapMode.Wrap; t.verticalOverflow = VerticalWrapMode.Overflow;
            t.raycastTarget = false;
            if (outline)
            {
                var o = r.gameObject.AddComponent<Outline>();
                o.effectColor = Shadow; o.effectDistance = new Vector2(1.2f, -1.2f);
            }
            return t;
        }

        /// <summary>A real button: rounded fill, label, 44 pt minimum hit area, press bounce.</summary>
        public static Button Button(string name, Transform parent, Vector2 anchor, Vector2 pos, Vector2 size, string label, Color fill, Action click, int fontSize = 16)
        {
            var r = Rect(name, parent, anchor, pos, size);
            var img = r.gameObject.AddComponent<Image>();
            img.sprite = Panel; img.type = UnityEngine.UI.Image.Type.Sliced; img.color = fill; img.pixelsPerUnitMultiplier = 1f;
            var b = r.gameObject.AddComponent<Button>();
            b.targetGraphic = img;
            var colors = b.colors; colors.pressedColor = new Color(0.82f, 0.82f, 0.82f); colors.disabledColor = new Color(0.6f, 0.6f, 0.6f, 0.7f); b.colors = colors;
            if (click != null) b.onClick.AddListener(() => click());
            r.gameObject.AddComponent<Press>();
            GrowHit(r, size);
            if (!string.IsNullOrEmpty(label))
            {
                var t = Text("Label", r, fontSize, TextAnchor.MiddleCenter, new Vector2(0.5f, 0.5f), Vector2.zero, size - new Vector2(8, 0));
                t.text = label;
            }
            return b;
        }

        /// <summary>The button that closes a full screen, in its top right corner.</summary>
        public static Button CloseButton(Transform panel, Vector2 pos, Action click)
        {
            var b = Button("Close", panel, new Vector2(1, 1), pos, new Vector2(44, 44), null, new Color(1, 1, 1, 0.12f), click);
            Image("Icon", b.transform, new Vector2(0.5f, 0.5f), Vector2.zero, new Vector2(20, 20), Cross, Cream);
            return b;
        }

        /// <summary>44 pt on every iPhone: the canvas is always 390 units tall, and the smallest screen is 375 pt.</summary>
        public const float MinTap = 46f;

        /// <summary>Grows the area that takes a tap to the minimum without growing the art.</summary>
        public static void GrowHit(RectTransform r, Vector2 size)
        {
            if (size.x >= MinTap && size.y >= MinTap) return;
            var hit = Stretch("Hit", r);
            hit.offsetMin = new Vector2(-Mathf.Max(0, (MinTap - size.x) / 2), -Mathf.Max(0, (MinTap - size.y) / 2));
            hit.offsetMax = -hit.offsetMin;
            hit.gameObject.AddComponent<Image>().color = new Color(0, 0, 0, 0);
        }

        public static void SetLabel(Button b, string text)
        {
            var t = b.transform.Find("Label")?.GetComponent<Text>();
            if (t != null) t.text = text;
        }

        /// <summary>Squash to 0.92 on press, spring back over 0.18 s.</summary>
        public sealed class Press : MonoBehaviour, UnityEngine.EventSystems.IPointerDownHandler, UnityEngine.EventSystems.IPointerUpHandler
        {
            float target = 1f, scale = 1f, vel;
            public void OnPointerDown(UnityEngine.EventSystems.PointerEventData e) => target = 0.92f;
            public void OnPointerUp(UnityEngine.EventSystems.PointerEventData e) => target = 1f;
            void Update()
            {
                if (target == 1f && Mathf.Abs(scale - 1f) < 0.001f) return;
                scale = Mathf.SmoothDamp(scale, target, ref vel, 0.05f, Mathf.Infinity, Time.unscaledDeltaTime);
                transform.localScale = Vector3.one * scale;
            }
        }

        /// <summary>A one-shot pop: scale up to 'peak' and back over 'time' seconds.</summary>
        public sealed class Pop : MonoBehaviour
        {
            public float Peak = 1.15f, Time = 0.18f;
            float age = 99f;
            public void Play() => age = 0f;
            void Update()
            {
                if (age > Time) return;
                age += UnityEngine.Time.unscaledDeltaTime;
                float k = Mathf.Sin(Mathf.Clamp01(age / Time) * Mathf.PI);
                transform.localScale = Vector3.one * (1f + (Peak - 1f) * k);
            }
        }

        /// <summary>Gentle breathing scale while 'On' is set (an affordable shop, a buyable goal).</summary>
        public sealed class Pulse : MonoBehaviour
        {
            public bool On; public float Amount = 0.06f;
            float t; bool was;
            void Update()
            {
                if (!On && !was) return;
                was = On;
                t += UnityEngine.Time.unscaledDeltaTime;
                float s = On ? 1f + Amount * (0.5f + 0.5f * Mathf.Sin(t * 5f)) : 1f;
                transform.localScale = Vector3.one * s;
            }
        }

        /// <summary>Icons rendered from the game's own models (Resources/Icons/&lt;id&gt;.png), or null.</summary>
        public static Texture2D Icon(string id) => Resources.Load<Texture2D>("Icons/" + id);

        public static RawImage IconImage(string name, Transform parent, Vector2 anchor, Vector2 pos, float size, string id)
        {
            var r = Rect(name, parent, anchor, pos, new Vector2(size, size));
            var i = r.gameObject.AddComponent<RawImage>();
            i.texture = Icon(id); i.raycastTarget = false;
            if (i.texture == null) i.color = new Color(1, 1, 1, 0);
            return i;
        }
    }
}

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
    /// The ending (economy spec 8): when the last tuft has been snipped the camera leaves
    /// the player for a slow, low orbit in the evening light, the giant sweater comes down over
    /// the sheep in a puff of loose wool, and a card offers "It grew back" (New Game+).
    /// Tap to skip the camera move, but not by a thumb still busy walking, nor the first time before the sweater is down. The card comes back on the next launch if it was never
    /// answered; after "keep looking" a button beside the shorn bar opens it again at any time,
    /// so a new sheep is never out of reach. The sweater: tools/blender/sweater.py and Sweater.shader.
    /// </summary>
    public sealed class Ending : MonoBehaviour
    {
        public Game Game;
        public bool Playing { get; private set; }

        // The orbit: 6 m off the grass on the camp side, outside the factory ring, on a long
        // lens so the sheep fills the frame from hem to nose. It comes in from in front of the
        // head, where the sun is behind the sheep and the yarn's fuzz glows along the outline,
        // and swings round to where the low sun rakes across the knit; there it sways.
        public static readonly Vector3 OrbitCentre = new Vector3(27f, 13f, 0f);
        public const float OrbitRadius = 165f, OrbitHeight = 6f, OrbitFov = 40f;
        /// <summary>Degrees round from the head (+X) toward the camp (+Z).</summary>
        public const float StartAzimuth = 34f, HeroAzimuth = 68f;
        /// <summary>The highest ground under the orbit and just ahead of it, so that no hillside gets in the way.</summary>
        static readonly float OrbitGround = Highest();
        static float Highest()
        {
            float top = 0f;
            for (float a = StartAzimuth - 8f; a <= HeroAzimuth + 10f; a += 2f)
            for (float r = OrbitRadius - 60f; r <= OrbitRadius + 3f; r += 7f)
            {
                float over = Land.Height(OrbitCentre.x + r * Mathf.Cos(a * Mathf.Deg2Rad), OrbitCentre.z + r * Mathf.Sin(a * Mathf.Deg2Rad));
                top = Mathf.Max(top, over - (OrbitRadius - r) * 0.05f);
            }
            return top;
        }

        /// <summary>The view the orbit settles on, for screenshots.</summary>
        public static readonly Vector3 OverviewEye = OrbitEye(HeroAzimuth);
        public static readonly Vector3 OverviewAt = OrbitCentre;
        const float PullTime = 6f, DropAt = 4.3f, DropTime = 3.4f, DropFrom = 95f, Touch = 0.70f, StowAt = 1.2f, StowTime = 2.4f, CardAt = 9.5f;

        Transform sweater;
        ParticleSystem motes;
        GameObject card;
        UnityEngine.UI.Button again;
        KnitSurface knit;
        float t, fromFov, lift;
        Vector3 fromEye; Quaternion fromRot;
        Color sunWas;
        bool cardShown, landed, warmed;

        public static Vector3 OrbitEye(float azimuth)
        {
            float a = azimuth * Mathf.Deg2Rad;
            float x = OrbitCentre.x + OrbitRadius * Mathf.Cos(a), z = OrbitCentre.z + OrbitRadius * Mathf.Sin(a);
            return new Vector3(x, OrbitHeight + OrbitGround, z);
        }

        /// <summary>Where on the orbit the camera is, this many seconds into the ending.</summary>
        static float Azimuth(float time) =>
            HeroAzimuth + 2f - (HeroAzimuth + 2f - StartAzimuth) * Mathf.Exp(-time / 8f) + 5f * Mathf.Sin(time * 0.04f);

        /// <summary>The evening sun a little later still: lower in colour, deeper gold.</summary>
        public static Color Dusk(Color sun) => new Color(sun.r, sun.g * 0.90f, sun.b * 0.76f, sun.a);

        public static Ending Create(Game game)
        {
            var e = game.gameObject.AddComponent<Ending>();
            e.Game = game;
            e.sweater = BuildSweater(game.transform);
            e.sweater.gameObject.SetActive(false);
            e.motes = BuildMotes(game.transform);
            return e;
        }

        public bool CardUp => card != null;
        /// <summary>The "next sheep" button is there to tap.</summary>
        public bool Offered => again != null && again.gameObject.activeSelf;

        /// <summary>Plays the ending; with toCard it cuts straight to the card. Nothing is marked as seen before the card is up.</summary>
        public void Begin(bool toCard = false)
        {
            if (Playing) return;
            Playing = true; t = toCard ? CardAt : 0f; cardShown = false; landed = toCard;
            if (Game.Hud.Shop.IsOpen) Game.Hud.Shop.Close();
            if (Game.Hud.Settings.IsOpen) Game.Hud.Settings.Close(); // also unpauses
            Game.Chutes.enabled = false; // no ride may start under the camera
            var cam = Game.World.Camera;
            fromEye = cam.transform.position; fromRot = cam.transform.rotation; fromFov = cam.fieldOfView;
            if (Game.World.Sun != null) { sunWas = Game.World.Sun.color; warmed = true; }
            Game.Player.enabled = false;
            Game.Cutter.enabled = false;
            Game.Tool.gameObject.SetActive(false);
            Game.Hud.gameObject.SetActive(false);
            sweater.gameObject.SetActive(toCard); // it is out of the picture until it comes down
            Hang(toCard ? 1f : 0f); Game.Chutes.PutAway = toCard;
            if (motes != null) { motes.gameObject.SetActive(true); motes.Play(); }

            // The camera rises on its way out by as much as it takes to clear the sheep.
            var to = OrbitEye(Azimuth(PullTime));
            lift = 10f;
            for (int k = 1; k < 16; k++)
            {
                float s = k / 16f;
                var at = Vector3.Lerp(fromEye, to, s);
                float over = SheepShape.Skin(at.x, at.z) + 12f - at.y; // skin, wool, sweater and room to spare
                if (SheepShape.Skin(at.x, at.z) > 0.05f) lift = Mathf.Max(lift, over / Mathf.Max(0.2f, Mathf.Sin(s * Mathf.PI)));
            }
            lift = Mathf.Min(lift, 90f);
        }

        /// <summary>The way back to the card after "keep looking".</summary>
        void ShowButton()
        {
            var s = Game.State;
            bool show = !Playing && s.SweaterDone && s.EndingSeen && !s.EndingUnanswered;
            if (again == null)
            {
                if (!show) return;
                // Docked to the part bar, in one row with it and as high, clear of the offer tag below; it hides with the rest of the HUD in menus.
                again = Style.Button("NextSheep", Game.Hud.Safe, new Vector2(0, 1), new Vector2(16 + 200 + 6 + 58, -60 - 28), new Vector2(116, 56), "NEXT SHEEP", Style.Go, () => Game.OfferNextSheep(), 15);
            }
            if (again.gameObject.activeSelf != show) again.gameObject.SetActive(show);
        }

        void Update()
        {
            ShowButton();
            if (!Playing) return;
            t += Time.deltaTime;
            if (!cardShown && t > (Game.State.Runs == 0 ? DropAt + DropTime : 2.5f) && t < CardAt && (Pointer.current?.press.wasPressedThisFrame ?? false))
                t = CardAt; // skip
            var cam = Game.World.Camera;
            float p = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(t / PullTime));
            var eye = OrbitEye(Azimuth(t));
            cam.transform.position = Vector3.Lerp(fromEye, eye, p) + Vector3.up * (Mathf.Sin(p * Mathf.PI) * lift);
            cam.transform.rotation = Quaternion.Slerp(fromRot, Quaternion.LookRotation(OrbitCentre - eye), p);
            cam.fieldOfView = Mathf.Lerp(fromFov, OrbitFov, p);
            if (warmed) Game.World.Sun.color = Color.Lerp(sunWas, Dusk(sunWas), p);
            Game.World.View.Focus(Game.Player.Feet);

            // Before it comes the chutes go down into the fleece, or they would stick through the knit.
            if (!Game.Chutes.PutAway) { float s = Mathf.Clamp01((t - StowAt) / StowTime); if (s >= 1f) Game.Chutes.PutAway = true; else Game.Chutes.Sink = s; }
            // The sweater comes down hanging in folds, touches along the spine and opens out down the sides; loose wool puffs out from under it.
            float d = Mathf.Clamp01((t - DropAt) / DropTime);
            if (t >= DropAt && !sweater.gameObject.activeSelf) sweater.gameObject.SetActive(true);
            if (!landed) Hang(d);
            if (d >= 1f && !landed)
            {
                landed = true; Game.Chutes.PutAway = true;
                Game.Sound.PlayPuff(); Haptics.Moment();
                if (motes != null) motes.Emit(140);
            }
            if (t >= CardAt && !cardShown) { cardShown = true; Game.Sound.PlayShing(); ShowCard(); }
        }

        /// <summary>The sweater this far (0 to 1) into its drop; at 1 it is worn. The hanging is Sweater.shader's work, and while it is in the air its inside is drawn as well.</summary>
        void Hang(float d)
        {
            bool air = d < 1f; float up = DropFrom * Mathf.Pow(1f - Mathf.Clamp01(d / Touch), 1.35f);
            sweater.position = Vector3.up * (air ? up : 0f);
            if (!sweater.TryGetComponent<MeshRenderer>(out var r) || r.sharedMaterial == null || !r.sharedMaterial.HasProperty("_Fall")) return;
            var m = r.sharedMaterial;
            if (air) m.EnableKeyword("_FALLING"); else m.DisableKeyword("_FALLING");
            m.SetFloat("_Cull", air ? 0f : 2f);
            m.SetVector("_Fall", new Vector4(up, Mathf.SmoothStep(0f, 1f, (d - 0.16f) / 0.80f), t, 0f));
        }

        /// <summary>
        /// The card sits low, over the grass, so the sheep in her sweater stays in view: this
        /// is the picture people keep.
        /// </summary>
        void ShowCard()
        {
            var hud = Game.Hud;
            Close();
            Game.State.MarkEndingShown();
            var canvas = hud.GetComponent<Canvas>(); // GetComponentInParent finds nothing on a hidden HUD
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
            var panel = Hud.Rect("Card", (RectTransform)go.transform, new Vector2(0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0, 92), new Vector2(420, 138));
            Style.PanelOn(panel, Style.PanelDeep);
            var s = Game.State;
            var title = Hud.Txt("Title", panel, hud.labels, 26, TextAnchor.UpperCenter, new Vector2(0.5f, 1), new Vector2(0, -26), new Vector2(400, 34));
            title.color = Style.Gold;
            title.text = s.Runs == 0 ? "SHE'S WARM" : $"SHEEP {s.Runs + 1}: WARM";
            int m = s.PlaySeconds / 60;
            var body = Hud.Txt("Stats", panel, hud.numbers, 15, TextAnchor.UpperCenter, new Vector2(0.5f, 1), new Vector2(0, -66), new Vector2(400, 42));
            body.text = $"Sheared in {m / 60}h {m % 60:00}m    {Hud.Format((float)s.Shorn)} wool shorn\nNext sheep: wool worth x{2.0 * (1.0 + 0.25 * s.Runs):0.##}";
            Btn(panel, "IT GREW BACK", new Vector2(-88, 0), Style.Go, () => Game.NewGamePlus(), 190, 40);
            Btn(panel, "KEEP LOOKING", new Vector2(104, 0), new Color(1, 1, 1, 0.12f), KeepLooking, 170, 40);
        }

        void Btn(RectTransform parent, string label, Vector2 pos, Color color, Action click, float w, float h) =>
            Style.Button("Button", parent, new Vector2(0.5f, 0), pos + new Vector2(0, h * 0.5f + 10), new Vector2(w, h), label, color, click, 15);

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
            if (Playing)
            {
                Game.World.Camera.fieldOfView = fromFov;
                if (warmed && Game.World.Sun != null) Game.World.Sun.color = sunWas;
            }
            warmed = false;
            if (motes != null && motes.gameObject.activeSelf) motes.Stop(true, ParticleSystemStopBehavior.StopEmitting);
            Playing = false;
            Hang(1f);
            Wear();
            Game.Chutes.enabled = true;
            Game.Player.enabled = true;
            Game.Cutter.enabled = true;
            Game.Tool.gameObject.SetActive(true);
            Game.Hud.gameObject.SetActive(true);
        }

        /// <summary>New Game+: the sweater comes off with the regrown wool.</summary>
        public void TakeOff()
        {
            sweater.gameObject.SetActive(false);
            Finish();
        }

        /// <summary>The sweater sitting on the sheep: after a load, and for screenshots.</summary>
        public void ShowSweater() { sweater.gameObject.SetActive(true); Hang(1f); Wear(); }

        /// <summary>
        /// While she wears it, everyone walks on top of the knit; without it, on the fleece again.
        /// The player is set down on whichever it is, not left to climb out from under the shell.
        /// </summary>
        void Wear()
        {
            if (Game == null || Game.Player == null) return;
            var player = Game.Player;
            bool on = sweater.gameObject.activeSelf;
            if (on && knit == null && sweater.TryGetComponent<MeshFilter>(out var filter)) knit = new KnitSurface(filter.sharedMesh);
            player.Cover = on ? knit : null;
            if (Game.Chutes != null) Game.Chutes.PutAway = on;
            player.Place(player.Feet, player.Yaw, player.Pitch);
        }

        // --- the sweater ------------------------------------------------------------------

        /// <summary>
        /// The knitted shell from tools/blender/sweater.py (Models/Sweater.bytes), in world
        /// metres: it clears the full fleece everywhere, runs down the left foreleg as a sleeve,
        /// and has ribbing and a rolled welt at the hem, the cuff and the neck.
        /// </summary>
        public static Transform BuildSweater(Transform parent)
        {
            var go = new GameObject("Sweater");
            go.transform.SetParent(parent, false);
            var mesh = LoadMesh("Models/Sweater");
            if (mesh == null) { Debug.LogWarning("Shear Size: sweater model missing"); return go.transform; }
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var shader = Resources.Load<Shader>("Shaders/Sweater");
            Material mat;
            if (shader != null) { mat = new Material(shader); mat.name = "Sweater"; mat.hideFlags = HideFlags.DontSave; ShellMap(mesh, mat); }
            else mat = Resources.Load<Material>("Materials/Prop");
            go.AddComponent<MeshRenderer>().sharedMaterial = mat;
            return go.transform;
        }

        /// <summary>The height of the worn shell, metre by metre, for the shader that hangs it in the air: the model is a height field on whole metres.</summary>
        static void ShellMap(Mesh mesh, Material mat)
        {
            var v = mesh.vertices; var c = mesh.colors32; var b = mesh.bounds;
            int x0 = Mathf.FloorToInt(b.min.x) - 1, z0 = Mathf.FloorToInt(b.min.z) - 1, w = Mathf.CeilToInt(b.max.x) + 2 - x0, h = Mathf.CeilToInt(b.max.z) + 2 - z0;
            var half = new ushort[w * h]; ushort none = Mathf.FloatToHalf(-0.9f);
            for (int i = 0; i < half.Length; i++) half[i] = none;
            for (int i = 0; i < v.Length; i++)
                if (c[i].b < 128) half[(Mathf.RoundToInt(v[i].z) - z0) * w + Mathf.RoundToInt(v[i].x) - x0] = Mathf.FloatToHalf(v[i].y); // not the rolled welts
            var tex = new Texture2D(w, h, TextureFormat.RHalf, false, true) { name = "SweaterShell", hideFlags = HideFlags.DontSave, wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            tex.SetPixelData(half, 0); tex.Apply(false, true);
            mat.SetTexture("_Shell", tex); mat.SetVector("_ShellMap", new Vector4(x0, z0, 1f / w, 1f / h));
        }

        /// <summary>
        /// Reads sweater.py's layout (little endian): int32 vertex count, int32 index count,
        /// then whole arrays: positions (3 floats each), normals (3), tangents (4), UVs (2),
        /// colours (4 bytes), int32 indices.
        /// </summary>
        static Mesh LoadMesh(string resource)
        {
            var asset = Resources.Load<TextAsset>(resource);
            if (asset == null) return null;
            var b = asset.bytes;
            if (b.Length < 8) return null;
            int nv = BitConverter.ToInt32(b, 0), ni = BitConverter.ToInt32(b, 4);
            if (nv <= 0 || ni <= 0 || b.Length < 8 + nv * 52 + ni * 4) return null;
            var f = new float[nv * 12];
            Buffer.BlockCopy(b, 8, f, 0, nv * 48);
            var pos = new Vector3[nv]; var nrm = new Vector3[nv]; var tan = new Vector4[nv];
            var uv = new Vector2[nv]; var col = new Color32[nv];
            int n0 = nv * 3, t0 = nv * 6, u0 = nv * 10, c0 = 8 + nv * 48;
            for (int i = 0; i < nv; i++)
            {
                pos[i] = new Vector3(f[i * 3], f[i * 3 + 1], f[i * 3 + 2]);
                nrm[i] = new Vector3(f[n0 + i * 3], f[n0 + i * 3 + 1], f[n0 + i * 3 + 2]);
                tan[i] = new Vector4(f[t0 + i * 4], f[t0 + i * 4 + 1], f[t0 + i * 4 + 2], f[t0 + i * 4 + 3]);
                uv[i] = new Vector2(f[u0 + i * 2], f[u0 + i * 2 + 1]);
                col[i] = new Color32(b[c0 + i * 4], b[c0 + i * 4 + 1], b[c0 + i * 4 + 2], b[c0 + i * 4 + 3]);
            }
            var idx = new int[ni];
            Buffer.BlockCopy(b, 8 + nv * 52, idx, 0, ni * 4);
            var mesh = new Mesh { name = "Sweater", indexFormat = nv > 65000 ? UnityEngine.Rendering.IndexFormat.UInt32 : UnityEngine.Rendering.IndexFormat.UInt16 };
            mesh.vertices = pos; mesh.normals = nrm; mesh.tangents = tan; mesh.uv = uv; mesh.colors32 = col;
            mesh.SetTriangles(idx, 0);
            mesh.RecalculateBounds();
            var box = mesh.bounds; box.Encapsulate(new Vector3(box.center.x, -50f, 0f)); // hanging in the air its sides come lower
            mesh.bounds = box;
            return mesh;
        }

        // --- loose wool in the air --------------------------------------------------------

        /// <summary>
        /// Wisps of wool drifting up round the sheep on the evening breeze, bright against the
        /// low sun: a few hundred soft dots, off until the ending plays.
        /// </summary>
        public static ParticleSystem BuildMotes(Transform parent)
        {
            var shader = Resources.Load<Shader>("Shaders/LifeParticle");
            if (shader == null) return null;
            const int size = 32;
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false) { name = "EndingMote", hideFlags = HideFlags.DontSave, wrapMode = TextureWrapMode.Clamp };
            var px = new Color32[size * size];
            for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++)
            {
                float dx = (x + 0.5f) / size * 2f - 1f, dy = (y + 0.5f) / size * 2f - 1f;
                float a = Mathf.Clamp01(1f - Mathf.Sqrt(dx * dx + dy * dy));
                px[y * size + x] = new Color32(255, 255, 255, (byte)(a * a * 255f));
            }
            tex.SetPixels32(px);
            tex.Apply(false, true);
            var mat = new Material(shader) { name = "EndingMotes", hideFlags = HideFlags.DontSave };
            mat.SetTexture("_BaseMap", tex);
            mat.SetColor("_BaseColor", new Color(1.6f, 1.35f, 1.0f, 1f)); // warm, and bright enough to bloom
            mat.SetFloat("_OffSky", 1f); // against the sky they read as stars

            var go = new GameObject("EndingMotes");
            go.SetActive(false); // configured before it plays
            go.transform.SetParent(parent, false);
            go.transform.position = new Vector3(20f, 22f, 25f);
            var ps = go.AddComponent<ParticleSystem>();
            var main = ps.main;
            main.loop = true; main.prewarm = false; main.playOnAwake = false;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.maxParticles = 420;
            main.duration = 5f;
            main.startLifetime = new ParticleSystem.MinMaxCurve(9f, 14f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(0f, 0.3f);
            main.startSize = new ParticleSystem.MinMaxCurve(0.25f, 0.9f);
            main.startRotation = new ParticleSystem.MinMaxCurve(0f, Mathf.PI * 2f);
            main.startColor = new ParticleSystem.MinMaxGradient(new Color(1f, 0.95f, 0.84f, 0.85f), new Color(0.96f, 0.88f, 0.74f, 0.6f));
            var emission = ps.emission;
            emission.rateOverTime = 26f;
            var shape = ps.shape;
            shape.shapeType = ParticleSystemShapeType.Box;
            shape.scale = new Vector3(230f, 44f, 170f);
            var vel = ps.velocityOverLifetime;
            vel.enabled = true;
            vel.space = ParticleSystemSimulationSpace.World;
            vel.x = new ParticleSystem.MinMaxCurve(Life.Wind.x * 2f, Life.Wind.x * 4f);
            vel.y = new ParticleSystem.MinMaxCurve(0.15f, 0.9f);
            vel.z = new ParticleSystem.MinMaxCurve(Life.Wind.z * 2f, Life.Wind.z * 4f);
            var noise = ps.noise;
            noise.enabled = true;
            noise.strength = 0.6f; noise.frequency = 0.12f; noise.scrollSpeed = 0.15f;
            noise.octaveCount = 1; noise.quality = ParticleSystemNoiseQuality.Low;
            var fade = new Gradient();
            fade.SetKeys(
                new[] { new GradientColorKey(Color.white, 0f), new GradientColorKey(Color.white, 1f) },
                new[] { new GradientAlphaKey(0f, 0f), new GradientAlphaKey(1f, 0.15f), new GradientAlphaKey(1f, 0.75f), new GradientAlphaKey(0f, 1f) });
            var overLife = ps.colorOverLifetime;
            overLife.enabled = true;
            overLife.color = new ParticleSystem.MinMaxGradient(fade);
            var r = go.GetComponent<ParticleSystemRenderer>();
            r.renderMode = ParticleSystemRenderMode.Billboard;
            r.sharedMaterial = mat;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            r.receiveShadows = false;
            return ps;
        }
    }
}

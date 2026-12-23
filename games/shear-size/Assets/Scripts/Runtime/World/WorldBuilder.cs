using ShearSize.Wool;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace ShearSize.World
{
    /// <summary>
    /// Builds the first scene in code: sun, sky, fog, post, meadow, the sheep's
    /// mass, the hoof, a few human-scale props, the cuttable wool patch and the
    /// player camera. Used by the game and by the screenshot capture alike.
    /// </summary>
    public sealed class WorldBuilder : MonoBehaviour
    {
        public static readonly Vector2 PatchOrigin = new Vector2(89f, 29f);
        /// <summary>The fine grid's first window: centred on the player's start beside the basket.</summary>
        public static readonly Vector2 StartWindow = new Vector2(126.5f - WoolField.Size * 0.5f, 41f - WoolField.Size * 0.5f);
        /// <summary>
        /// An evening sun 18 degrees up, over the sheep's far flank as seen from the start. It
        /// rakes along the camp side of the body, and the camp stays out of the sheep's shadow.
        /// </summary>
        public static readonly Vector3 SunForward = new Vector3(0.909f, -0.309f, -0.278f);
        /// <summary>
        /// Where a run opens: far enough back that the whole sleeping face, the hoof with its
        /// ladder, the camp and the basket are in view, and near enough to see the two farmhands at work:
        /// past the shelter, with one man on either side of the press and the signpost before neither.
        /// </summary>
        public static readonly Vector3 StartFeet = new Vector3(122.9f, 0f, 56.6f);
        public const float StartYaw = 196f, StartPitch = 3f; // degrees; pitch is up

        public WoolField Field { get; private set; }
        public WoolView View { get; private set; }
        public Camera Camera { get; private set; }
        public Light Sun { get; private set; }

        public static WorldBuilder Build()
        {
            var root = new GameObject("World");
            var w = root.AddComponent<WorldBuilder>();
            w.BuildAll();
            return w;
        }

        void BuildAll()
        {
            Environment();
            Solids.Reset();
            Meadow();
            FarTrees.Build(transform, new Vector2(40f, 0f));
            SheepMass();
            Hoof();
            Head();
            Breathing.Set(0f);
            gameObject.AddComponent<Breathing>();
            Props();
            Solid();
            var hoof = transform.Find("Hoof");
            if (hoof != null) HoofWool.Dress(hoof.GetComponent<MeshFilter>().sharedMesh); // after Solid: you don't bump into hanging wool

            Field = new WoolField(StartWindow);
            var shader = Resources.Load<Shader>("Shaders/Wool");
            View = new GameObject("Wool").AddComponent<WoolView>();
            View.transform.SetParent(transform, false);
            View.Init(Field, shader);

            Player();
            View.Eye = Camera.transform;
            Grass.Create(transform, Camera.transform);
        }

        void Environment()
        {
            var sunGo = new GameObject("Sun");
            sunGo.transform.SetParent(transform, false);
            sunGo.transform.rotation = Quaternion.LookRotation(SunForward.normalized);
            Sun = sunGo.AddComponent<Light>();
            Sun.type = LightType.Directional;
            Sun.color = new Color(1f, 0.80f, 0.57f); // #FFCC91, an evening sun
            Sun.intensity = 2.45f;
            // The pipeline says this before every ordinary frame, but not for a picture asked for on its own (FeelCapture): those had a sun three times as bright as the game's.
            GraphicsSettings.lightsUseLinearIntensity = true;
            Sun.shadows = LightShadows.Soft;
            Sun.shadowStrength = 0.8f;
            RenderSettings.sun = Sun;

            Shader.SetGlobalVector("_SkySunDir", -SunForward.normalized);
            var sky = Resources.Load<Material>("Materials/Sky");
            if (sky != null) RenderSettings.skybox = sky;
            RenderSettings.ambientMode = AmbientMode.Skybox;
            RenderSettings.ambientIntensity = 1.3f;
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Exponential;
            RenderSettings.fogDensity = 0.0006f; // aerial perspective: soft, but the hills stay green pasture
            RenderSettings.fogColor = new Color(0.74f, 0.80f, 0.78f);
            DynamicGI.UpdateEnvironment();

            var profile = Resources.Load<VolumeProfile>("Settings/Post");
            if (profile != null)
            {
                var vol = new GameObject("Post").AddComponent<Volume>();
                vol.transform.SetParent(transform, false);
                vol.isGlobal = true;
                vol.sharedProfile = profile;
            }
        }

        void Meadow()
        {
            Land.Build(transform, Resources.Load<Material>("Materials/Meadow"));
            Waters.Build(transform);
            BakeGroundMask();
            var blades = Resources.Load<Material>("Materials/Grass");
            if (blades != null)
            {
                Shader.SetGlobalVector("_BladeRoot", blades.GetColor("_Root").linear);
                Shader.SetGlobalVector("_BladeTip", blades.GetColor("_Tip").linear);
            }
            pasture = Bake("PastureBake", "_PastureMap", 512, 512, 10, TextureWrapMode.Repeat); // what grows where (Pasture.hlsl)
            swathes = Bake("MeadowBake", "_MeadowMap", 512, 512, 10, TextureWrapMode.Repeat);     // its clumps and drifts of tone
            if (swathes != null) swathes.anisoLevel = 4;
            plants = Bake("GrassBake", "_GrassPlants", 1024, 512, 6, TextureWrapMode.Clamp);      // the tufts, clover and flowers
        }

        /// <summary>Draws a bake shader into a texture and hands it to every shader; null where shaders can't run.</summary>
        static Texture2D Bake(string shaderName, string global, int w, int h, int mips, TextureWrapMode wrap)
        {
            var shader = Resources.Load<Shader>("Shaders/" + shaderName);
            if (shader == null) return null;
            var bake = new Material(shader);
            var rt = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
            var was = RenderTexture.active;
            Graphics.Blit(null, rt, bake);
            RenderTexture.active = rt;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, mips, true) { name = shaderName, wrapMode = wrap, filterMode = FilterMode.Trilinear, hideFlags = HideFlags.DontSave };
            tex.ReadPixels(new Rect(0, 0, w, h), 0, 0);
            tex.Apply(true, true);
            RenderTexture.active = was;
            RenderTexture.ReleaseTemporary(rt);
            if (Application.isPlaying) Destroy(bake); else DestroyImmediate(bake);
            Shader.SetGlobalTexture(global, tex);
            return tex;
        }

        Texture2D pasture, plants, swathes;

        /// <summary>
        /// A 1 m mask over the meadow round the sheep (art direction v1, section 2):
        /// R the sheep's shadow and contact shading (real-time shadows stop at 25 m, so
        /// without this the sheep floats), G flattened grass beside the fleece, B mud
        /// round the basket and the path to the hoof and by the water, A how far the farm lane
        /// is (0 to 8 m). The heights of the ground go into _LandMap, for the grass and the water.
        /// </summary>
        void BakeGroundMask()
        {
            const int X0 = -150, Z0 = -130, W = 410, D = 300;
            var skin = new float[W * D];
            for (int j = 0; j < D; j++)
            for (int i = 0; i < W; i++)
                skin[j * W + i] = SheepShape.Skin(X0 + i + 0.5f, Z0 + j + 0.5f);
            float Sk(float x, float z)
            {
                int i = Mathf.Clamp(Mathf.RoundToInt(x - X0 - 0.5f), 0, W - 1), j = Mathf.Clamp(Mathf.RoundToInt(z - Z0 - 0.5f), 0, D - 1);
                return skin[j * W + i];
            }
            var toSun = -SunForward.normalized;
            var flat = new Vector2(toSun.x, toSun.z);
            float slope = toSun.y / Mathf.Max(0.01f, flat.magnitude);
            flat.Normalize();
            var px = new Color32[W * D]; var land = new ushort[W * D];
            for (int j = 0; j < D; j++)
            for (int i = 0; i < W; i++)
            {
                float x = X0 + i + 0.5f, z = Z0 + j + 0.5f;
                float here = skin[j * W + i], ground = Land.Height(x, z);
                land[j * W + i] = Mathf.FloatToHalf(ground);
                byte lane = (byte)(Mathf.Clamp01(Land.FromLane(x, z) / 8f) * 255f);
                float wet = Wet(x, z, ground);
                if (x < -112f || x > 152f || Mathf.Abs(z) > 88f) // out of the sheep's shadow
                {
                    px[j * W + i] = new Color32(255, 0, (byte)(wet * 255), lane);
                    continue;
                }
                // Sun shadow: march toward the sun over the skin (plus about a metre of wool).
                float lit = 1f;
                for (float t = 1f; t < 130f && lit > 0f; t += t < 30f ? 1f : 2f)
                {
                    float h = Sk(x + flat.x * t, z + flat.y * t);
                    if (h > 0.2f && h + 1.2f > here + t * slope) lit = Mathf.Clamp01(lit - 0.5f);
                }
                // Contact shading and trampled grass: how much sheep is close by.
                float near = 0f;
                for (int k = 0; k < 8; k++)
                {
                    float a = k * Mathf.PI / 4f;
                    near += 0.5f * Mathf.Clamp01(Sk(x + Mathf.Cos(a) * 3f, z + Mathf.Sin(a) * 3f) / 3f)
                          + 0.5f * Mathf.Clamp01(Sk(x + Mathf.Cos(a) * 7f, z + Mathf.Sin(a) * 7f) / 6f);
                }
                near /= 8f;
                bool under = here > 0.05f;
                float shade = Mathf.Min(lit * 0.75f + 0.25f, 1f - 0.45f * near);
                float trample = under ? 1f : Mathf.Clamp01(near * 2.5f);
                float chin = HeadGround.Distance(x, z, out _); // the head rests on the grass but is no part of the skin
                shade = Mathf.Min(shade, HeadGround.Shade(chin));
                trample = Mathf.Max(trample, Mathf.Clamp01(1f - (chin - 0.5f) / 2.5f));
                float mud = Mathf.Max(Mud(x, z), wet);
                px[j * W + i] = new Color32((byte)(shade * 255), (byte)(trample * 255), (byte)(mud * 255), lane);
            }
            var tex = new Texture2D(W, D, TextureFormat.RGBA32, false, true)
            {
                name = "GroundMask", wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear,
            };
            tex.SetPixels32(px);
            tex.Apply(false, true);
            Shader.SetGlobalTexture("_GroundMask", tex);
            Shader.SetGlobalVector("_GroundMaskRect", new Vector4(X0, Z0, 1f / W, 1f / D));
            var map = new Texture2D(W, D, TextureFormat.RHalf, false, true) { name = "LandMap", wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear };
            map.SetPixelData(land, 0);
            map.Apply(false, true);
            Shader.SetGlobalTexture("_LandMap", map);
        }

        /// <summary>Bare wet earth in the brook and the pond and a little way up their banks.</summary>
        static float Wet(float x, float z, float ground)
        {
            float above = Mathf.Abs(x - Land.BrookX(z)) < 8f ? ground - Land.BrookLevel : (new Vector2(x, z) - Land.Pond).sqrMagnitude < 400f ? ground - Land.PondLevel : 9f;
            return Mathf.Clamp01(1.3f - above * 2.6f);
        }

        /// <summary>Trodden mud: 2.5 m round the basket and a path toward the hoof.</summary>
        static float Mud(float x, float z)
        {
            var p = new Vector2(x, z);
            float basket = Mathf.Clamp01((3.2f - Vector2.Distance(p, new Vector2(118f, 52f))) / 1.4f);
            var a = new Vector2(118f, 52f); var b = new Vector2(116.5f, 48.6f);
            var ab = b - a;
            float t = Mathf.Clamp01(Vector2.Dot(p - a, ab) / ab.sqrMagnitude);
            float path = Mathf.Clamp01((1.0f - Vector2.Distance(p, a + ab * t)) / 0.6f) * 0.8f;
            return Mathf.Max(basket, path);
        }

        /// <summary>The body and the leg outside the cuttable patch: display only.</summary>
        void SheepMass()
        {
            const float step = 0.5f; // fine enough for the 2.5 m lumps
            const int x0 = -94, x1 = 122, z0 = -66, z1 = 66;
            int nx = (int)((x1 - x0) / step) + 1, nz = (int)((z1 - z0) / step) + 1;
            var v = new Vector3[nx * nz];
            var uv = new Vector2[nx * nz]; // x: drawn wool depth, so the shader can sink shorn spots
            var height = new float[nx * nz];
            for (int j = 0; j < nz; j++)
            for (int i = 0; i < nx; i++)
            {
                float x = x0 + i * step, z = z0 + j * step;
                float skin = SheepShape.Skin(x, z);
                float h = skin + SheepShape.OriginalWool(x, z);
                height[j * nx + i] = h;
                if (h < 0.02f) h = -0.05f;
                v[j * nx + i] = new Vector3(x, h, z);
                uv[j * nx + i] = new Vector2(Mathf.Max(0f, h - skin), 0f);
            }
            FleeceTextures(height, nx, nz, x0, z0, step);
            SkinTexture(height, uv, nx, nz, x0, z0, step);
            // How the skin slopes along x and z, for the light where it is shorn.
            var slope = new Vector2[nx * nz];
            for (int j = 0; j < nz; j++)
            for (int i = 0; i < nx; i++)
            {
                int l = j * nx + Mathf.Max(i - 1, 0), r = j * nx + Mathf.Min(i + 1, nx - 1), d = Mathf.Max(j - 1, 0) * nx + i, u = Mathf.Min(j + 1, nz - 1) * nx + i;
                float Skin(int k) => height[k] - uv[k].x;
                slope[j * nx + i] = new Vector2(Skin(r) - Skin(l), Skin(u) - Skin(d)) / (2f * step);
            }
            var tris = new System.Collections.Generic.List<int>();
            for (int j = 0; j < nz - 1; j++)
            for (int i = 0; i < nx - 1; i++)
            {
                int a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
                // No hole for the fine grid: it moves, so the shader steps aside inside its window.
                if (v[a].y < 0 && v[b].y < 0 && v[c].y < 0 && v[d].y < 0) continue;
                tris.Add(a); tris.Add(c); tris.Add(b);
                tris.Add(b); tris.Add(c); tris.Add(d);
            }
            var mesh = new Mesh { name = "SheepMass", indexFormat = IndexFormat.UInt32 };
            mesh.vertices = v;
            mesh.uv = uv;
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            var fleece = Resources.Load<Material>("Materials/Fleece");
            var normals = mesh.normals;
            Tiles("SheepMass", v, normals, uv, slope, tris, fleece, ShadowCastingMode.On);
            if (Application.isPlaying) Destroy(mesh); else DestroyImmediate(mesh);
            Fringe(v, normals, uv, nx, nz);
            if (fleece != null)
            {
                // As vectors, already linear: a global colour is not converted the way a
                // material colour is, which left the fine patch far paler than the body.
                Shader.SetGlobalVector("_FleeceTipG", fleece.GetColor("_TipColor").linear);
                Shader.SetGlobalVector("_FleeceDeepG", fleece.GetColor("_DeepColor").linear);
                Shader.SetGlobalVector("_FleeceCutG", fleece.GetColor("_CutColor").linear);
            }
        }

        /// <summary>
        /// Draws a big mesh as square tiles, so the camera and each shadow cascade skip those they
        /// cannot see. The corners and normals are the whole mesh's own, so no seam shows.
        /// </summary>
        void Tiles(string name, System.Collections.Generic.IList<Vector3> at, System.Collections.Generic.IList<Vector3> normals,
            System.Collections.Generic.IList<Vector2> uv, System.Collections.Generic.IList<Vector2> uv2,
            System.Collections.Generic.List<int> tris, Material material, ShadowCastingMode shadows)
        {
            const float size = 27f;
            var root = new GameObject(name).transform;
            root.SetParent(transform, false);
            var byTile = new System.Collections.Generic.SortedDictionary<(int, int), System.Collections.Generic.List<int>>();
            for (int k = 0; k < tris.Count; k += 3)
            {
                var p = at[tris[k]];
                var key = (Mathf.FloorToInt(p.x / size), Mathf.FloorToInt(p.z / size));
                if (!byTile.TryGetValue(key, out var list)) byTile[key] = list = new System.Collections.Generic.List<int>();
                list.Add(tris[k]); list.Add(tris[k + 1]); list.Add(tris[k + 2]);
            }
            var renumber = new int[at.Count]; // 1 + the corner's number in this tile, 0 if not in it yet
            foreach (var list in byTile.Values)
            {
                var from = new System.Collections.Generic.List<int>(); var t = new int[list.Count];
                for (int k = 0; k < t.Length; k++)
                {
                    int c = list[k];
                    if (renumber[c] == 0) { from.Add(c); renumber[c] = from.Count; }
                    t[k] = renumber[c] - 1;
                }
                foreach (int c in from) renumber[c] = 0;
                var mesh = new Mesh { name = name, indexFormat = from.Count > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
                mesh.SetVertices(from.ConvertAll(c => at[c])); mesh.SetNormals(from.ConvertAll(c => normals[c])); mesh.SetUVs(0, from.ConvertAll(c => uv[c]));
                if (uv2 != null) mesh.SetUVs(1, from.ConvertAll(c => uv2[c]));
                mesh.SetTriangles(t, 0);
                // The shaders raise it with the breath, sink it where shorn and tuck its edge under the fine grid.
                mesh.RecalculateBounds(); var bounds = mesh.bounds; bounds.Expand(4f);
                bounds.Encapsulate(new Vector3(bounds.center.x, -3f, bounds.center.z)); mesh.bounds = bounds;
                var go = new GameObject("Tile");
                go.transform.SetParent(root, false);
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var r = go.AddComponent<MeshRenderer>();
                r.sharedMaterial = material; r.shadowCastingMode = shadows;
            }
        }

        Texture2D shade, form;

        /// <summary>
        /// The textures every fleece shader shares. The shade map is baked here: a point that
        /// lies lower than the wool within 1.5 m and 4 m of it is in a hollow and gets less light.
        /// </summary>
        void FleeceTextures(float[] h, int nx, int nz, int x0, int z0, float step)
        {
            var small = Blur(h, nx, nz, 3); var big = Blur(h, nx, nz, 8);
            var px = new byte[nx * nz];
            for (int k = 0; k < px.Length; k++)
            {
                float hollow = Mathf.Clamp01((small[k] - h[k]) / 0.35f) * 0.17f + Mathf.Clamp01((big[k] - h[k]) / 1.1f) * 0.30f;
                float crown = Mathf.Clamp01((h[k] - small[k]) / 0.35f) * 0.08f;
                px[k] = (byte)Mathf.RoundToInt(255f * Mathf.Clamp01(0.92f - hollow + crown));
            }
            shade = new Texture2D(nx, nz, TextureFormat.R8, false, true)
            {
                name = "FleeceShade", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp, hideFlags = HideFlags.DontSave,
            };
            shade.SetPixelData(px, 0); shade.Apply(false, true);
            Shader.SetGlobalTexture("_FleeceShade", shade);
            Shader.SetGlobalVector("_FleeceShadeRect", new Vector4(x0 - step * 0.5f, z0 - step * 0.5f, 1f / (nx * step), 1f / (nz * step)));
            // No glow until Leftovers says so. A texture nobody has set reads as grey, which was half a glow: it gilded the whole sheep
            // in every picture taken without the game running.
            Shader.SetGlobalTexture("_WoolGlow", Texture2D.blackTexture);
            Shader.SetGlobalTexture("_FleeceLocks", Resources.Load<Texture2D>("Textures/FleeceLocks"));
            Shader.SetGlobalTexture("_ShornSkin", Resources.Load<Texture2D>("Textures/ShornSkin"));
            Shader.SetGlobalTexture("_ShornBroad", Resources.Load<Texture2D>("Textures/ShornBroad"));
            Shader.SetGlobalTexture("_FleeceFringe", Resources.Load<Texture2D>("Textures/FleeceFringe"));
        }

        /// <summary>
        /// The form of the bare skin, on the grid of the shade map. RG: slope of what lies under it (SkinForm) along x and z,
        /// B: how open it is to the light (folds, hollows, the foot of her on the grass), A: the broad tracks of the comb.
        /// </summary>
        void SkinTexture(float[] h, Vector2[] wool, int nx, int nz, int x0, int z0, float step)
        {
            var relief = new float[nx * nz]; var skin = new float[nx * nz];
            System.Threading.Tasks.Parallel.For(0, nz, j =>
            {
                for (int i = 0; i < nx; i++)
                {
                    int k = j * nx + i; skin[k] = Mathf.Max(0f, h[k] - wool[k].x);
                    if (skin[k] <= 0f) continue;
                    relief[k] = SkinForm.Relief(x0 + i * step, z0 + j * step);
                }
            });
            var small = Blur(relief, nx, nz, 2); var big = Blur(relief, nx, nz, 6); var land = Blur(skin, nx, nz, 6);
            var at = new Vector4[nx * nz];
            for (int j = 0; j < nz; j++)
            for (int i = 0; i < nx; i++)
            {
                int k = j * nx + i, l = j * nx + Mathf.Max(i - 1, 0), r = j * nx + Mathf.Min(i + 1, nx - 1), d = Mathf.Max(j - 1, 0) * nx + i, u = Mathf.Min(j + 1, nz - 1) * nx + i;
                float hollow = 0.52f * Mathf.Clamp01((small[k] - relief[k]) / 0.45f) + 0.12f * Mathf.Clamp01((big[k] - relief[k]) / 1.2f) + 0.22f * Mathf.Clamp01((land[k] - skin[k]) / 1.6f);
                float foot = Mathf.Clamp01(1f - skin[k] / 2.2f), crown = 0.10f * Mathf.Clamp01((relief[k] - small[k]) / 0.35f);
                float Slope(float a) => Mathf.Clamp01(0.5f + 0.5f * a / SkinForm.Steepest);
                at[k] = new Vector4(Slope((relief[r] - relief[l]) / (2f * step)), Slope((relief[u] - relief[d]) / (2f * step)),
                    Mathf.Clamp01(0.90f - hollow - 0.20f * foot * foot + crown), 0f);
            }
            // Twice as fine, along a smooth curve through the cells: on her steep sides half a metre is a stair of a metre or more.
            int mx = 2 * nx - 1, mz = 2 * nz - 1; var wide = new Vector4[mx * nz]; var smooth = new Vector4[mx * mz]; var px = new Color32[mx * mz];
            for (int j = 0; j < nz; j++)
            for (int i = 0; i < mx; i++)
            {
                int c = j * nx + i / 2, b = j * nx + Mathf.Max(i / 2 - 1, 0), n = j * nx + Mathf.Min(i / 2 + 1, nx - 1);
                wide[j * mx + i] = (i & 1) == 0 ? 0.125f * at[b] + 0.75f * at[c] + 0.125f * at[n] : 0.5f * (at[c] + at[n]);
            }
            for (int j = 0; j < mz; j++)
            for (int i = 0; i < mx; i++)
            {
                int c = j / 2 * mx + i, b = Mathf.Max(j / 2 - 1, 0) * mx + i, n = Mathf.Min(j / 2 + 1, nz - 1) * mx + i;
                smooth[j * mx + i] = (j & 1) == 0 ? 0.125f * wide[b] + 0.75f * wide[c] + 0.125f * wide[n] : 0.5f * (wide[c] + wide[n]);
            }
            // On the finer cells, the fine creases and the dappling of the skin.
            var fine = new float[mx * mz]; float half = step * 0.5f; bool Skin(int i, int j) => skin[j / 2 * nx + i / 2] > 0f;
            System.Threading.Tasks.Parallel.For(0, mz, j => { for (int i = 0; i < mx; i++) if (Skin(i, j)) fine[j * mx + i] = SkinForm.Fine(x0 + i * half, z0 + j * half); });
            System.Threading.Tasks.Parallel.For(0, mz, j =>
            {
                for (int i = 0; i < mx; i++)
                {
                    int k = j * mx + i; var c = smooth[k]; if (!Skin(i, j)) { px[k] = (Color)c; continue; }
                    float Lean(float a, float b) => 0.5f * (a - b) / (2f * half * SkinForm.Steepest);
                    c.x += Lean(fine[j * mx + Mathf.Min(i + 1, mx - 1)], fine[j * mx + Mathf.Max(i - 1, 0)]);
                    c.y += Lean(fine[Mathf.Min(j + 1, mz - 1) * mx + i], fine[Mathf.Max(j - 1, 0) * mx + i]);
                    c.z += 1.7f * Mathf.Min(fine[k], 0f); c.w = 0.5f + 0.5f * SkinForm.Mottle(x0 + i * half, z0 + j * half);
                    px[k] = (Color)c;
                }
            });
            form = new Texture2D(mx, mz, TextureFormat.RGBA32, false, true)
            {
                name = "ShornForm", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp, hideFlags = HideFlags.DontSave,
            };
            form.SetPixels32(px); form.Apply(false, true);
            Shader.SetGlobalTexture("_ShornForm", form);
            Shader.SetGlobalVector("_ShornFormRect", new Vector4(x0 - step * 0.25f, z0 - step * 0.25f, 2f / (mx * step), 2f / (mz * step)));
        }

        /// <summary>Box blur, run twice, `r` cells each way.</summary>
        static float[] Blur(float[] a, int nx, int nz, int r)
        {
            var b = (float[])a.Clone(); var t = new float[a.Length];
            for (int pass = 0; pass < 2; pass++)
            {
                for (int j = 0; j < nz; j++)
                {
                    float sum = 0f;
                    for (int i = -r; i <= r; i++) sum += b[j * nx + Mathf.Clamp(i, 0, nx - 1)];
                    for (int i = 0; i < nx; i++)
                    {
                        t[j * nx + i] = sum / (2 * r + 1);
                        sum += b[j * nx + Mathf.Min(i + r + 1, nx - 1)] - b[j * nx + Mathf.Max(i - r, 0)];
                    }
                }
                for (int i = 0; i < nx; i++)
                {
                    float sum = 0f;
                    for (int j = -r; j <= r; j++) sum += t[Mathf.Clamp(j, 0, nz - 1) * nx + i];
                    for (int j = 0; j < nz; j++)
                    {
                        b[j * nx + i] = sum / (2 * r + 1);
                        sum += t[Mathf.Min(j + r + 1, nz - 1) * nx + i] - t[Mathf.Max(j - r, 0) * nx + i];
                    }
                }
            }
            return b;
        }

        /// <summary>
        /// Cards of lock tips, one per metre of fleece. FleeceFringe.shader stands them up
        /// along the outline as the camera sees it and folds away the rest.
        /// </summary>
        void Fringe(Vector3[] at, Vector3[] normals, Vector2[] wool, int nx, int nz)
        {
            var v = new System.Collections.Generic.List<Vector3>(); var n = new System.Collections.Generic.List<Vector3>();
            var uv = new System.Collections.Generic.List<Vector2>(); var uv2 = new System.Collections.Generic.List<Vector2>();
            var t = new System.Collections.Generic.List<int>();
            var rng = new System.Random(5);
            for (int j = 1; j < nz - 1; j += 2)
            for (int i = 1; i < nx - 1; i += 2)
            {
                int k = j * nx + i;
                if (wool[k].x < 0.15f) continue;
                // Steep sides hold more fleece per metre of ground, so they get a second card.
                int cards = normals[k].y < 0.8f ? 2 : 1;
                for (int c = 0; c < cards; c++)
                {
                    int q = k + (c == 0 ? 0 : 1);
                    if (wool[q].x < 0.15f) continue;
                    int b = v.Count; float r = (float)rng.NextDouble();
                    for (int e = 0; e < 4; e++)
                    {
                        v.Add(at[q]); n.Add(normals[q]); uv.Add(new Vector2((e & 1) * 2 - 1, e >> 1)); uv2.Add(new Vector2(wool[q].x, r));
                    }
                    t.Add(b); t.Add(b + 2); t.Add(b + 1); t.Add(b + 1); t.Add(b + 2); t.Add(b + 3);
                }
            }
            Tiles("FleeceFringe", v, n, uv, uv2, t, Resources.Load<Material>("Materials/FleeceFringe"), ShadowCastingMode.Off);
        }

        /// <summary>Placeholder cloven hoof: two toes of dark horn. A Blender model replaces it.</summary>
        void Hoof()
        {
            // The cloven hoof from tools/blender/hoof.py, already in world metres.
            var mesh = MeshBytes.Load("Models/Hoof");
            if (mesh == null) { Debug.LogWarning("Shear Size: hoof model missing"); return; }
            var go = new GameObject("Hoof");
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = Resources.Load<Material>("Materials/Hoof");
        }

        /// <summary>The sleeping head (tools/blender/head.py), modelled in world metres.</summary>
        void Head()
        {
            var mesh = MeshBytes.Load("Models/Head");
            if (mesh == null) { Debug.LogWarning("Shear Size: head model missing"); return; }
            var go = new GameObject("Head");
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = Resources.Load<Material>("Materials/Face");
            Shader.SetGlobalTexture("_FaceHair", Resources.Load<Texture2D>("Textures/FaceHair")); // facehair.py
            Shader.SetGlobalTexture("_FaceFuzz", Resources.Load<Texture2D>("Textures/FaceFuzz"));
            var fuzz = Model("HeadFuzz", "HeadFuzz"); // hair and lock tips along the outline
            if (fuzz != null) fuzz.GetComponent<Renderer>().shadowCastingMode = ShadowCastingMode.Off;
            HeadGround.Tufts(transform);
        }

        /// <summary>A world-metre mesh from tools/blender, with the prop material unless told otherwise.</summary>
        GameObject Model(string name, string material = "Prop", bool drape = false)
        {
            var mesh = MeshBytes.Load("Models/" + name);
            if (mesh == null) { Debug.LogWarning($"Shear Size: model {name} missing"); return null; }
            if (drape) Land.Drape(mesh);
            var go = new GameObject(name);
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = Resources.Load<Material>("Materials/" + material);
            return go;
        }

        void Props()
        {
            // Scale cues (art direction v1): field fence and gate, the fence the sheep lay
            // down on, a stepladder against the hoof, and a flock of ordinary sheep.
            Model("Fence", drape: true); Model("Ladder"); Model("Trees", "Tree", drape: true);
            CampDressing.Build(transform); // the shepherd's camp and its oak (campdressing.py, trees.py)
            Scenery.Build(transform); // walls, hedge, bridge, rocks and what grows on the land (scenery.py)
            Model("Horns", "Horn"); // horns.py: the breed's spiral horns at the poll
            var wicker = Resources.Load<Material>("Materials/Wicker");
            // Basket at the dump point (camp.py), a plain cylinder if the model is missing.
            if (Model("Basket") != null) return;
            var basket = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            basket.name = "Basket";
            basket.transform.SetParent(transform, false);
            basket.transform.position = new Vector3(118f, 0.3f, 52f);
            basket.transform.localScale = new Vector3(0.9f, 0.3f, 0.9f);
            basket.GetComponent<Renderer>().sharedMaterial = wicker;
            foreach (var c in GetComponentsInChildren<Collider>()) Object.DestroyImmediate(c);
        }

        public static readonly string[] SolidModels = { "Fence", "Ladder", "Trees", "CampTimber", "CampSoft", "CampSacks", "Oak", "Basket", "Hoof", "Head", "Horns" };
        public static readonly string[] HollowModels = { "Head", "Horns" };

        /// <summary>Everything built so far that a person would bump into. Leaves, straw and hair give way.</summary>
        void Solid()
        {
            foreach (var n in SolidModels)
            {
                var t = transform.Find(n);
                if (t == null) continue;
                Solids.Add(t.gameObject);
                if (n == "Hoof") Solids.AddWhole(t.GetComponent<MeshFilter>().sharedMesh);
            }
            // The head and the horns are shells: nobody gets into them.
            foreach (var n in HollowModels)
                foreach (var r in transform.Find(n)?.GetComponentsInChildren<Renderer>() ?? new Renderer[0]) Solids.CloseHollows(r.bounds, ShearSize.Play.PlayerController.Radius);
        }

        void Player()
        {
            var go = new GameObject("PlayerCamera");
            go.transform.SetParent(transform, false);
            Camera = go.AddComponent<Camera>();
            Camera.fieldOfView = 55f;
            Camera.nearClipPlane = 0.08f;
            Camera.farClipPlane = 2500f;
            Camera.clearFlags = CameraClearFlags.Skybox;
            var data = go.AddComponent<UniversalAdditionalCameraData>();
            data.renderPostProcessing = true;
            data.antialiasing = AntialiasingMode.SubpixelMorphologicalAntiAliasing; // on top of 4x MSAA: grass and lock tips are cut out by alpha
            data.antialiasingQuality = AntialiasingQuality.Medium;
            go.tag = "MainCamera";
            go.transform.position = StartFeet + Vector3.up * 1.65f;
            go.transform.rotation = Quaternion.Euler(-StartPitch, StartYaw, 0f);
        }

        void OnDestroy()
        {
            Field?.Dispose();
            if (pasture != null) { if (Application.isPlaying) Destroy(pasture); else DestroyImmediate(pasture); }
            if (swathes != null) { if (Application.isPlaying) Destroy(swathes); else DestroyImmediate(swathes); }
            if (plants != null) { if (Application.isPlaying) Destroy(plants); else DestroyImmediate(plants); }
            if (shade != null) { if (Application.isPlaying) Destroy(shade); else DestroyImmediate(shade); }
            if (form != null) { if (Application.isPlaying) Destroy(form); else DestroyImmediate(form); }
        }
    }
}

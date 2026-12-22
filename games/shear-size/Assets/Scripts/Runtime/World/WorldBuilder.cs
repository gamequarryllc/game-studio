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
        /// ladder, the camp and the basket are in view, with ordinary sheep to show the size of her.
        /// </summary>
        public static readonly Vector3 StartFeet = new Vector3(123f, 0f, 61.8f);
        public const float StartYaw = 206f, StartPitch = 8f; // degrees; pitch is up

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
            Meadow();
            Hills();
            SheepMass();
            Hoof();
            Head();
            Breathing.Set(0f);
            gameObject.AddComponent<Breathing>();
            Props();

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
            var go = GameObject.CreatePrimitive(PrimitiveType.Plane);
            go.name = "Meadow";
            go.transform.SetParent(transform, false);
            go.transform.position = new Vector3(60f, -0.01f, 0f);
            go.transform.localScale = new Vector3(45f, 1f, 45f); // 450 m square; the hills mesh carries on beyond
            Object.DestroyImmediate(go.GetComponent<Collider>());
            go.GetComponent<Renderer>().sharedMaterial = Resources.Load<Material>("Materials/Meadow");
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
        /// Critique v1, P5: no straight horizon. A polar mesh from 160 m out: flat at first,
        /// rolling +-6 m, then a ring of hills 80-140 m tall at 1.2-1.5 km, with dark
        /// tree clumps along the nearer slopes. Uses the meadow material, which parts
        /// the far land into fields, and fogs into a soft silhouette.
        /// </summary>
        void Hills()
        {
            var centre = new Vector2(40f, 0f);
            const int rings = 48, segs = 180;
            var verts = new System.Collections.Generic.List<Vector3>();
            var tris = new System.Collections.Generic.List<int>();
            float R(int i) => Mathf.Lerp(150f, 2300f, Mathf.Pow(i / (float)(rings - 1), 1.6f));
            for (int i = 0; i < rings; i++)
            for (int j = 0; j <= segs; j++)
            {
                float a = j / (float)segs * Mathf.PI * 2f, r = R(i);
                float x = centre.x + Mathf.Cos(a) * r, z = centre.y + Mathf.Sin(a) * r;
                verts.Add(new Vector3(x, HillHeight(x, z, r, a), z));
            }
            for (int i = 0; i < rings - 1; i++)
            for (int j = 0; j < segs; j++)
            {
                int k = i * (segs + 1) + j;
                tris.Add(k); tris.Add(k + 1); tris.Add(k + segs + 1);
                tris.Add(k + 1); tris.Add(k + segs + 2); tris.Add(k + segs + 1);
            }
            var mesh = new Mesh { name = "Hills", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.SetVertices(verts); mesh.SetTriangles(tris, 0); mesh.RecalculateNormals(); mesh.RecalculateBounds();
            var go = new GameObject("Hills");
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = Resources.Load<Material>("Materials/Meadow");

            FarTrees(centre);
        }

        /// <summary>
        /// Broadleaf trees in copses and along hedge lines on the slopes between 330 m and
        /// 1.3 km: each a lumpy crown on the ground, lighter on top, all in one mesh.
        /// </summary>
        void FarTrees(Vector2 centre)
        {
            var rng = new System.Random(5);
            float Rnd(float lo, float hi) => Mathf.Lerp(lo, hi, (float)rng.NextDouble());
            var v = new System.Collections.Generic.List<Vector3>(); var nrm = new System.Collections.Generic.List<Vector3>();
            var col = new System.Collections.Generic.List<Color>(); var tri = new System.Collections.Generic.List<int>();

            void Tree(float x, float z, float height)
            {
                float r = Vector2.Distance(new Vector2(x, z), centre), a = Mathf.Atan2(z - centre.y, x - centre.x);
                if (a < 0f) a += Mathf.PI * 2f;
                if (r < 330f || r > 1400f) return;
                const int sides = 8, bands = 4;
                float wide = height * Rnd(0.5f, 0.75f), seed = Rnd(0f, 90f);
                var mid = new Vector3(x, HillHeight(x, z, r, a) + height * 0.46f, z);
                var tone = Color.Lerp(new Color(0.17f, 0.25f, 0.12f), new Color(0.27f, 0.34f, 0.15f), Rnd(0f, 1f));
                int first = v.Count;
                for (int b = 0; b <= bands; b++)
                for (int s = 0; s < sides; s++)
                {
                    float up = Mathf.Lerp(-0.42f, 0.5f, b / (float)bands) * Mathf.PI, q = (s + b * 0.5f) / sides * Mathf.PI * 2f;
                    var d = new Vector3(Mathf.Cos(up) * Mathf.Cos(q), Mathf.Sin(up), Mathf.Cos(up) * Mathf.Sin(q));
                    // Lumps in the crown; the top band is one point, so it takes no lump.
                    float lump = b == bands ? 1f : 0.62f + 0.76f * Mathf.PerlinNoise(seed + d.x * 2.1f + d.y, seed + d.z * 2.1f + d.y * 1.3f);
                    v.Add(mid + new Vector3(d.x * wide * lump, d.y * height * 0.54f * lump, d.z * wide * lump));
                    nrm.Add((d + Vector3.up * 0.25f).normalized);
                    var c = tone * Mathf.Lerp(0.55f, 1.12f, b / (float)bands); c.a = 0.95f; // roughness
                    col.Add(c);
                }
                for (int b = 0; b < bands; b++)
                for (int s = 0; s < sides; s++)
                {
                    int k0 = first + b * sides + s, k1 = first + b * sides + (s + 1) % sides;
                    tri.Add(k0); tri.Add(k0 + sides); tri.Add(k1);
                    tri.Add(k1); tri.Add(k0 + sides); tri.Add(k1 + sides);
                }
            }

            // Copses: a dozen or so crowns grown into each other, tallest in the middle.
            for (int n = 0; n < 75; n++)
            {
                float a = Rnd(0f, Mathf.PI * 2f), r = Mathf.Lerp(380f, 1300f, Mathf.Pow(Rnd(0f, 1f), 0.8f));
                var at = centre + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
                int count = rng.Next(8, 24); float spread = 3.6f * Mathf.Sqrt(count), turn = Rnd(0f, Mathf.PI), longer = Rnd(1f, 2.2f);
                for (int k = 0; k < count; k++)
                {
                    float q = Rnd(0f, Mathf.PI * 2f), t = Mathf.Sqrt(Rnd(0f, 1f));
                    float ex = Mathf.Cos(q) * t * spread * longer, ez = Mathf.Sin(q) * t * spread;
                    Tree(at.x + ex * Mathf.Cos(turn) - ez * Mathf.Sin(turn), at.y + ex * Mathf.Sin(turn) + ez * Mathf.Cos(turn), Mathf.Lerp(17f, 9f, t) * Rnd(0.8f, 1.15f));
                }
            }
            // Hedgerow trees: loose, slightly bent lines, and a few standing alone.
            for (int n = 0; n < 45; n++)
            {
                float a = Rnd(0f, Mathf.PI * 2f), r = Rnd(360f, 1150f), way = Rnd(0f, Mathf.PI * 2f);
                var at = centre + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
                int count = rng.Next(1, 11);
                for (int k = 0; k < count; k++)
                {
                    Tree(at.x + Rnd(-2f, 2f), at.y + Rnd(-2f, 2f), Rnd(6f, 13f));
                    way += Rnd(-0.12f, 0.12f);
                    at += new Vector2(Mathf.Cos(way), Mathf.Sin(way)) * Rnd(6f, 17f);
                }
            }

            var mesh = new Mesh { name = "FarTrees", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            mesh.SetVertices(v); mesh.SetNormals(nrm); mesh.SetColors(col); mesh.SetTriangles(tri, 0); mesh.RecalculateBounds();
            var go = new GameObject("FarTrees");
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var mr = go.AddComponent<MeshRenderer>(); mr.sharedMaterial = Resources.Load<Material>("Materials/Prop");
            mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            var plain = new MaterialPropertyBlock(); plain.SetFloat("_Grain", 0f); // the wood grain bleached the crowns grey
            mr.SetPropertyBlock(plain);
        }

        static float HillHeight(float x, float z, float r, float a)
        {
            // Flat to 200 m (joins the meadow plane), rolling +-6 m out to 900 m, then the ring.
            float roll = (Mathf.PerlinNoise(x * 0.006f, z * 0.006f) - 0.5f) * 12f + (Mathf.PerlinNoise(x * 0.02f + 9f, z * 0.02f) - 0.5f) * 3f;
            float rollIn = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(200f, 450f, r));
            float ringPeak = 80f + 60f * Mathf.PerlinNoise(Mathf.Cos(a) * 2.2f + 11f, Mathf.Sin(a) * 2.2f + 4f);
            float ringR = 1200f + 300f * Mathf.PerlinNoise(Mathf.Cos(a) * 1.3f + 2f, Mathf.Sin(a) * 1.3f + 8f);
            float ring = ringPeak * Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(ringR - 650f, ringR, r));
            float knobbly = 1f + 0.35f * (Mathf.PerlinNoise(x * 0.0035f + 5f, z * 0.0035f + 1f) - 0.5f);
            return -0.15f + roll * rollIn + ring * knobbly;
        }

        /// <summary>
        /// A 1 m mask over the meadow round the sheep (art direction v1, section 2):
        /// R the sheep's shadow and contact shading (real-time shadows stop at 25 m, so
        /// without this the sheep floats), G flattened grass beside the fleece, B mud
        /// round the basket and the path to the hoof.
        /// </summary>
        void BakeGroundMask()
        {
            const int X0 = -130, Z0 = -100, W = 300, D = 200;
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
            var px = new Color32[W * D];
            for (int j = 0; j < D; j++)
            for (int i = 0; i < W; i++)
            {
                float x = X0 + i + 0.5f, z = Z0 + j + 0.5f;
                float here = skin[j * W + i];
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
                float mud = Mud(x, z);
                px[j * W + i] = new Color32((byte)(shade * 255), (byte)(trample * 255), (byte)(mud * 255), 255);
            }
            var tex = new Texture2D(W, D, TextureFormat.RGBA32, false, true)
            {
                name = "GroundMask", wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear,
            };
            tex.SetPixels32(px);
            tex.Apply(false, true);
            Shader.SetGlobalTexture("_GroundMask", tex);
            Shader.SetGlobalVector("_GroundMaskRect", new Vector4(X0, Z0, 1f / W, 1f / D));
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
            Tiles("SheepMass", v, normals, uv, null, tris, fleece, ShadowCastingMode.On);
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

        Texture2D shade;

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
            Shader.SetGlobalTexture("_FleeceLocks", Resources.Load<Texture2D>("Textures/FleeceLocks"));
            Shader.SetGlobalTexture("_FleeceFringe", Resources.Load<Texture2D>("Textures/FleeceFringe"));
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
            var go = new GameObject("LeftHoof");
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
        GameObject Model(string name, string material = "Prop")
        {
            var mesh = MeshBytes.Load("Models/" + name);
            if (mesh == null) { Debug.LogWarning($"Shear Size: model {name} missing"); return null; }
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
            Model("Fence"); Model("Ladder"); Model("Flock"); Model("Trees", "Tree");
            CampDressing.Build(transform); // the shepherd's camp and its oak (campdressing.py, trees.py)
            Scenery.Build(transform); // walls, hedge, bridge, rocks and what grows on the land (scenery.py)
            var horns = Model("Horns"); // horns.py: the breed's spiral horns at the poll
            if (horns != null)
            {
                var smooth = new MaterialPropertyBlock(); smooth.SetFloat("_Grain", 0.12f); // horn, not sawn timber
                horns.GetComponent<Renderer>().SetPropertyBlock(smooth);
            }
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
        }
    }
}

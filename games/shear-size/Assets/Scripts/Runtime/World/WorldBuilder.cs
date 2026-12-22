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
        public static readonly Vector2 StartWindow = new Vector2(121f - WoolField.Size * 0.5f, 50f - WoolField.Size * 0.5f);
        public static readonly Vector3 SunForward = new Vector3(-0.533f, -0.375f, -0.758f); // critique v1, P2: low early-evening sun (22 degrees) from the camp side, lighting the face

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
            Props();

            Field = new WoolField(StartWindow);
            var shader = Resources.Load<Shader>("Shaders/Wool");
            View = new GameObject("Wool").AddComponent<WoolView>();
            View.transform.SetParent(transform, false);
            View.Init(Field, shader);

            Player();
            Grass.Create(transform, Camera.transform);
        }

        void Environment()
        {
            var sunGo = new GameObject("Sun");
            sunGo.transform.SetParent(transform, false);
            sunGo.transform.rotation = Quaternion.LookRotation(SunForward.normalized);
            Sun = sunGo.AddComponent<Light>();
            Sun.type = LightType.Directional;
            Sun.color = new Color(1f, 0.851f, 0.659f); // #FFD9A8
            Sun.intensity = 1.8f;
            Sun.shadows = LightShadows.Soft;
            Sun.shadowStrength = 0.8f;
            RenderSettings.sun = Sun;

            var sky = Resources.Load<Material>("Materials/Sky");
            if (sky != null) RenderSettings.skybox = sky;
            RenderSettings.ambientMode = AmbientMode.Skybox;
            RenderSettings.ambientIntensity = 1.1f;
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Exponential;
            RenderSettings.fogDensity = 0.0011f; // aerial perspective: distant hills go soft blue-green, not desert tan
            RenderSettings.fogColor = new Color(0.70f, 0.75f, 0.78f);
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
        }

        /// <summary>
        /// Critique v1, P5: no straight horizon. A polar mesh from 160 m out: flat at first,
        /// rolling +-6 m, then a ring of hills 80-140 m tall at 1.2-1.5 km, with dark
        /// tree clumps along the nearer slopes. Uses the meadow material so it fogs into
        /// a soft silhouette.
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

            // Tree clumps: dark rounded cones scattered on the slopes between 500 m and 1.3 km.
            var rng = new System.Random(5);
            var tv = new System.Collections.Generic.List<Vector3>(); var tc = new System.Collections.Generic.List<Color>();
            var tt = new System.Collections.Generic.List<int>();
            for (int n = 0; n < 900; n++)
            {
                float a = (float)rng.NextDouble() * Mathf.PI * 2f;
                float r = Mathf.Lerp(420f, 1350f, Mathf.Pow((float)rng.NextDouble(), 0.7f));
                // Clump them: skip most trees where a slow noise says "open field".
                float x = centre.x + Mathf.Cos(a) * r, z = centre.y + Mathf.Sin(a) * r;
                if (Mathf.PerlinNoise(x * 0.004f + 3f, z * 0.004f + 7f) < 0.48f) continue;
                float h = 10f + 14f * (float)rng.NextDouble(), w = h * (0.35f + 0.15f * (float)rng.NextDouble());
                float y = HillHeight(x, z, r, a) - 1f;
                var col = Color.Lerp(new Color(0.10f, 0.16f, 0.08f), new Color(0.18f, 0.24f, 0.11f), (float)rng.NextDouble());
                col.a = 0.9f; // roughness
                int b = tv.Count;
                const int sides = 7;
                for (int k = 0; k < sides; k++)
                {
                    float q = k / (float)sides * Mathf.PI * 2f;
                    tv.Add(new Vector3(x + Mathf.Cos(q) * w, y, z + Mathf.Sin(q) * w)); tc.Add(col * 0.8f);
                    tv.Add(new Vector3(x + Mathf.Cos(q) * w * 0.8f, y + h * 0.45f, z + Mathf.Sin(q) * w * 0.8f)); tc.Add(col);
                }
                tv.Add(new Vector3(x, y + h, z)); tc.Add(col * 1.1f);
                for (int k = 0; k < sides; k++)
                {
                    int k0 = b + k * 2, k1 = b + ((k + 1) % sides) * 2;
                    tt.Add(k0); tt.Add(k0 + 1); tt.Add(k1); tt.Add(k1); tt.Add(k0 + 1); tt.Add(k1 + 1);
                    tt.Add(k0 + 1); tt.Add(b + sides * 2); tt.Add(k1 + 1);
                }
            }
            var trees = new Mesh { name = "FarTrees", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            trees.SetVertices(tv); trees.SetColors(tc); trees.SetTriangles(tt, 0); trees.RecalculateNormals(); trees.RecalculateBounds();
            var tg = new GameObject("FarTrees");
            tg.transform.SetParent(transform, false);
            tg.AddComponent<MeshFilter>().sharedMesh = trees;
            var tr = tg.AddComponent<MeshRenderer>(); tr.sharedMaterial = Resources.Load<Material>("Materials/Prop");
            tr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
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
                for (float t = 1f; t < 45f && lit > 0f; t += 1f)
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
            const float step = 1f;
            int x0 = -94, x1 = 122, z0 = -66, z1 = 66;
            int nx = (int)((x1 - x0) / step) + 1, nz = (int)((z1 - z0) / step) + 1;
            var v = new Vector3[nx * nz];
            var uv = new Vector2[nx * nz]; // x: drawn wool depth, so the shader can sink shorn spots; y: the lumps in it
            for (int j = 0; j < nz; j++)
            for (int i = 0; i < nx; i++)
            {
                float x = x0 + i * step, z = z0 + j * step;
                float skin = SheepShape.Skin(x, z);
                float wool = SheepShape.OriginalWool(x, z);
                float h = skin + wool, flat = h;
                // Lumpy outline at metre scale so the silhouette is not a smooth dome.
                if (wool > 0.2f) h += wool * 0.22f * (Mathf.PerlinNoise(x * 0.23f + 5f, z * 0.23f + 9f) - 0.5f)
                                   + wool * 0.1f * (Mathf.PerlinNoise(x * 0.9f + 1f, z * 0.9f + 3f) - 0.5f);
                if (h < 0.02f) h = -0.05f;
                v[j * nx + i] = new Vector3(x, h, z);
                uv[j * nx + i] = new Vector2(Mathf.Max(0f, h - skin), h > 0f ? h - flat : 0f);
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
            var go = new GameObject("SheepMass");
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var fleece = Resources.Load<Material>("Materials/Fleece");
            go.AddComponent<MeshRenderer>().sharedMaterial = fleece;
            if (fleece != null)
            {
                // As vectors, already linear: a global colour is not converted the way a
                // material colour is, which left the fine patch far paler than the body.
                Shader.SetGlobalVector("_FleeceTipG", fleece.GetColor("_TipColor").linear);
                Shader.SetGlobalVector("_FleeceDeepG", fleece.GetColor("_DeepColor").linear);
            }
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
            Model("Horns"); // horns.py: the breed's spiral horns at the poll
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
            data.antialiasing = AntialiasingMode.None;
            go.tag = "MainCamera";
            go.transform.position = new Vector3(121f, 1.65f, 50f);
            go.transform.LookAt(new Vector3(113f, 3f, 44f));
        }

        void OnDestroy() => Field?.Dispose();
    }
}

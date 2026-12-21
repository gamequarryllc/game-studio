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
        public static readonly Vector3 SunForward = new Vector3(0.6f, -0.695f, 0.4f);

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
            SheepMass();
            Hoof();
            Head();
            Props();

            Field = new WoolField(PatchOrigin);
            var shader = Resources.Load<Shader>("Shaders/Wool");
            View = new GameObject("Wool").AddComponent<WoolView>();
            View.transform.SetParent(transform, false);
            View.Init(Field, shader);

            Player();
        }

        void Environment()
        {
            var sunGo = new GameObject("Sun");
            sunGo.transform.SetParent(transform, false);
            sunGo.transform.rotation = Quaternion.LookRotation(SunForward.normalized);
            Sun = sunGo.AddComponent<Light>();
            Sun.type = LightType.Directional;
            Sun.color = new Color(1f, 0.902f, 0.769f);
            Sun.intensity = 1.3f;
            Sun.shadows = LightShadows.Soft;
            Sun.shadowStrength = 0.92f;
            RenderSettings.sun = Sun;

            var sky = Resources.Load<Material>("Materials/Sky");
            if (sky != null) RenderSettings.skybox = sky;
            RenderSettings.ambientMode = AmbientMode.Skybox;
            RenderSettings.ambientIntensity = 0.7f;
            RenderSettings.fog = true;
            RenderSettings.fogMode = FogMode.Exponential;
            RenderSettings.fogDensity = 0.0022f; // art direction v1: camp crisp, far rump hazy
            RenderSettings.fogColor = new Color(0.72f, 0.75f, 0.78f);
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
            go.transform.localScale = new Vector3(80f, 1f, 80f);
            Object.DestroyImmediate(go.GetComponent<Collider>());
            go.GetComponent<Renderer>().sharedMaterial = Resources.Load<Material>("Materials/Meadow");
        }

        /// <summary>The body and the leg outside the cuttable patch: display only.</summary>
        void SheepMass()
        {
            const float step = 1f;
            int x0 = -94, x1 = 122, z0 = -66, z1 = 66;
            int nx = (int)((x1 - x0) / step) + 1, nz = (int)((z1 - z0) / step) + 1;
            var v = new Vector3[nx * nz];
            for (int j = 0; j < nz; j++)
            for (int i = 0; i < nx; i++)
            {
                float x = x0 + i * step, z = z0 + j * step;
                float skin = SheepShape.Skin(x, z);
                float wool = SheepShape.OriginalWool(x, z);
                float h = skin + wool;
                // Lumpy outline at metre scale so the silhouette is not a smooth dome.
                if (wool > 0.2f) h += wool * 0.22f * (Mathf.PerlinNoise(x * 0.23f + 5f, z * 0.23f + 9f) - 0.5f)
                                   + wool * 0.1f * (Mathf.PerlinNoise(x * 0.9f + 1f, z * 0.9f + 3f) - 0.5f);
                if (h < 0.02f) h = -0.05f;
                v[j * nx + i] = new Vector3(x, h, z);
            }
            var tris = new System.Collections.Generic.List<int>();
            for (int j = 0; j < nz - 1; j++)
            for (int i = 0; i < nx - 1; i++)
            {
                int a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
                // Leave a hole where the fine wool patch is drawn.
                float cx = x0 + (i + 0.5f) * step, cz = z0 + (j + 0.5f) * step;
                if (cx > PatchOrigin.x && cx < PatchOrigin.x + WoolField.Size &&
                    cz > PatchOrigin.y && cz < PatchOrigin.y + WoolField.Size) continue;
                if (v[a].y < 0 && v[b].y < 0 && v[c].y < 0 && v[d].y < 0) continue;
                tris.Add(a); tris.Add(c); tris.Add(b);
                tris.Add(b); tris.Add(c); tris.Add(d);
            }
            var mesh = new Mesh { name = "SheepMass", indexFormat = IndexFormat.UInt32 };
            mesh.vertices = v;
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            mesh.RecalculateBounds();
            var go = new GameObject("SheepMass");
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = Resources.Load<Material>("Materials/Fleece");
        }

        /// <summary>Placeholder cloven hoof: two toes of dark horn. A Blender model replaces it.</summary>
        void Hoof()
        {
            // The cloven hoof modelled in tools/blender/hoof.py: heel at the origin, toe along +x.
            var horn = Resources.Load<Material>("Materials/Hoof");
            var mesh = Resources.Load<GameObject>("Models/Hoof");
            if (mesh == null) { Debug.LogWarning("Shear Size: hoof model missing"); return; }
            var go = Object.Instantiate(mesh, transform, false);
            go.name = "LeftHoof";
            // Heel 2.6 m behind the hoof centre, toe pointing forward (+x) and 6° out toward camp.
            go.transform.position = new Vector3(SheepShape.LeftHoof.x - 2.6f, 0f, SheepShape.LeftHoof.y);
            go.transform.rotation = Quaternion.Euler(0f, -6f, 0f);
            foreach (var r in go.GetComponentsInChildren<Renderer>())
            {
                r.sharedMaterial = horn;
                r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.On;
            }
            foreach (var c in go.GetComponentsInChildren<Collider>()) Object.DestroyImmediate(c);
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

        void Props()
        {
            var wicker = Resources.Load<Material>("Materials/Wicker");
            var wood = Resources.Load<Material>("Materials/Wood");
            // Basket at the dump point.
            var basket = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            basket.name = "Basket";
            basket.transform.SetParent(transform, false);
            basket.transform.position = new Vector3(118f, 0.3f, 52f);
            basket.transform.localScale = new Vector3(0.9f, 0.3f, 0.9f);
            basket.GetComponent<Renderer>().sharedMaterial = wicker;
            // A short run of fence posts with a rail: human scale next to the hoof.
            for (int k = 0; k < 5; k++)
            {
                var post = GameObject.CreatePrimitive(PrimitiveType.Cube);
                post.name = "FencePost";
                post.transform.SetParent(transform, false);
                post.transform.position = new Vector3(123f + k * 2f, 0.6f, 55f - k * 0.3f);
                post.transform.localScale = new Vector3(0.1f, 1.2f, 0.1f);
                post.GetComponent<Renderer>().sharedMaterial = wood;
            }
            var rail = GameObject.CreatePrimitive(PrimitiveType.Cube);
            rail.name = "FenceRail";
            rail.transform.SetParent(transform, false);
            rail.transform.position = new Vector3(127f, 1.05f, 54.4f);
            rail.transform.rotation = Quaternion.Euler(0f, Mathf.Atan2(0.3f, 2f) * Mathf.Rad2Deg, 0f);
            rail.transform.localScale = new Vector3(8.2f, 0.08f, 0.05f);
            rail.GetComponent<Renderer>().sharedMaterial = wood;
            foreach (var c in GetComponentsInChildren<Collider>()) Object.DestroyImmediate(c);
        }

        void Player()
        {
            var go = new GameObject("PlayerCamera");
            go.transform.SetParent(transform, false);
            Camera = go.AddComponent<Camera>();
            Camera.fieldOfView = 55f;
            Camera.nearClipPlane = 0.08f;
            Camera.farClipPlane = 600f;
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

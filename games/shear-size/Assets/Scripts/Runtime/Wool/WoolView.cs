using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.Wool
{
    /// <summary>
    /// Draws the wool patch: a coarse base over the whole 32 m patch and a fine
    /// near patch with fuzz shells that follows a focus point (the player).
    /// </summary>
    public sealed class WoolView : MonoBehaviour
    {
        public const float NearSize = 6f;
        const int NearQuads = 192;      // 3.125 cm
        const int FarQuads = 256;       // 12.5 cm
        public int ShellCount = 16;

        WoolField field;
        Transform near;
        Material[] materials;
        Texture2D locks;
        Mesh farMesh, nearMesh;

        public void Init(WoolField field, Shader shader)
        {
            this.field = field;
            locks = LockMask.Create();
            farMesh = Grid("WoolFar", FarQuads, WoolField.Size);
            nearMesh = Grid("WoolNear", NearQuads, NearSize);

            materials = new Material[ShellCount + 2];
            var far = new GameObject("WoolFar");
            far.transform.SetParent(transform, false);
            far.transform.position = new Vector3(field.Origin.x, 0, field.Origin.y);
            materials[0] = MakeMaterial(shader, 0, true);
            AddRenderer(far, farMesh, materials[0], ShadowCastingMode.On);

            near = new GameObject("WoolNear").transform;
            near.SetParent(transform, false);
            for (int s = 0; s <= ShellCount; s++)
            {
                var go = new GameObject(s == 0 ? "Base" : "Shell" + s);
                go.transform.SetParent(near, false);
                materials[s + 1] = MakeMaterial(shader, s, false);
                materials[s + 1].renderQueue = 2000 + (ShellCount - s); // outermost first
                AddRenderer(go, nearMesh, materials[s + 1], s == 0 ? ShadowCastingMode.On : ShadowCastingMode.Off);
            }
            Focus(new Vector3(field.Origin.x + WoolField.Size * 0.5f, 0, field.Origin.y + WoolField.Size * 0.5f));
        }

        Material MakeMaterial(Shader shader, int shell, bool clipNear)
        {
            var m = new Material(shader) { name = "Wool" + shell, hideFlags = HideFlags.DontSave };
            m.SetTexture("_LockTex", locks);
            m.SetFloat("_ShellIndex", shell);
            m.SetFloat("_ShellCount", ShellCount);
            m.SetFloat("_FuzzLength", 0.05f);
            m.SetFloat("_ClipNear", clipNear ? 1 : 0);
            return m;
        }

        static void AddRenderer(GameObject go, Mesh mesh, Material mat, ShadowCastingMode shadows)
        {
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = mat;
            r.shadowCastingMode = shadows;
            r.receiveShadows = true;
        }

        /// <summary>Centres the near patch on a world point, snapped to the cell grid.</summary>
        public void Focus(Vector3 p)
        {
            float c = WoolField.Cell;
            float x0 = Mathf.Round((p.x - NearSize * 0.5f) / c) * c;
            float z0 = Mathf.Round((p.z - NearSize * 0.5f) / c) * c;
            x0 = Mathf.Clamp(x0, field.Origin.x, field.Origin.x + WoolField.Size - NearSize);
            z0 = Mathf.Clamp(z0, field.Origin.y, field.Origin.y + WoolField.Size - NearSize);
            near.position = new Vector3(x0, 0, z0);
            // Shrink the hole by one coarse cell so the seam overlaps instead of cracking.
            float inset = WoolField.Size / FarQuads;
            Shader.SetGlobalVector("_WoolNearRect", new Vector4(x0 + inset, z0 + inset, x0 + NearSize - inset, z0 + NearSize - inset));
        }

        static Mesh Grid(string name, int quads, float size)
        {
            int n = quads + 1;
            var v = new Vector3[n * n];
            for (int j = 0; j < n; j++)
                for (int i = 0; i < n; i++)
                    v[j * n + i] = new Vector3(i * size / quads, 0, j * size / quads);
            var t = new int[quads * quads * 6];
            int k = 0;
            for (int j = 0; j < quads; j++)
                for (int i = 0; i < quads; i++)
                {
                    int a = j * n + i, b = a + 1, c = a + n, d = c + 1;
                    t[k++] = a; t[k++] = c; t[k++] = b;
                    t[k++] = b; t[k++] = c; t[k++] = d;
                }
            var m = new Mesh { name = name, indexFormat = IndexFormat.UInt32, hideFlags = HideFlags.DontSave };
            m.vertices = v;
            m.triangles = t;
            m.bounds = new Bounds(new Vector3(size * 0.5f, 20f, size * 0.5f), new Vector3(size + 2f, 60f, size + 2f));
            return m;
        }

        void OnDestroy()
        {
            if (materials != null) foreach (var m in materials) Destroy(m);
            Destroy(locks); Destroy(farMesh); Destroy(nearMesh);
        }

        static void Destroy(Object o)
        {
            if (o == null) return;
            if (Application.isPlaying) Object.Destroy(o); else Object.DestroyImmediate(o);
        }
    }
}

using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.Wool
{
    /// <summary>
    /// Draws the fine wool grid: a coarse base over its whole 32 m window and
    /// near and mid rings with fuzz shells that follow a focus point (the player).
    /// </summary>
    public sealed class WoolView : MonoBehaviour
    {
        /// <summary>One ring of the wool: a grid that follows the focus point, with some fuzz shells.</summary>
        sealed class Ring
        {
            public float Size; public int Quads; public int Shells; public int ClipMode;
            public Transform Root; public Mesh Mesh; public string RectName;
        }

        // Feel spec 3: near 4 m at 3.125 cm with 16 shells, mid ring to 12 m at 6.25 cm with 6,
        // then the whole 32 m patch at 12.5 cm with none.
        readonly Ring near = new Ring { Size = 4f, Quads = 128, Shells = 16, ClipMode = 0, RectName = "_WoolNearRect" };
        readonly Ring mid = new Ring { Size = 12f, Quads = 192, Shells = 6, ClipMode = 1, RectName = "_WoolMidRect" };
        const int FarQuads = 256;

        WoolField field;
        readonly System.Collections.Generic.List<Material> materials = new System.Collections.Generic.List<Material>();
        Texture2D locks;
        Mesh farMesh;
        Transform farRoot;

        public void Init(WoolField field, Shader shader)
        {
            this.field = field;
            locks = LockMask.Create();
            farMesh = Grid("WoolFar", FarQuads, WoolField.Size, skirt: true);
            var far = new GameObject("WoolFar");
            far.transform.SetParent(transform, false);
            farRoot = far.transform;
            farRoot.position = new Vector3(field.Origin.x, 0, field.Origin.y);
            AddRenderer(far, farMesh, MakeMaterial(shader, 0, 1, 2, 2000), ShadowCastingMode.On);

            foreach (var ring in new[] { near, mid })
            {
                ring.Mesh = Grid("Wool" + ring.Size, ring.Quads, ring.Size);
                ring.Root = new GameObject("WoolRing" + ring.Size).transform;
                ring.Root.SetParent(transform, false);
                for (int s = 0; s <= ring.Shells; s++)
                {
                    var go = new GameObject(s == 0 ? "Base" : "Shell" + s);
                    go.transform.SetParent(ring.Root, false);
                    // Outermost shells first; the near ring before the mid ring.
                    int queue = 2000 + (ring == near ? 40 : 20) - s;
                    var mat = MakeMaterial(shader, s, ring.Shells, ring.ClipMode, queue);
                    AddRenderer(go, ring.Mesh, mat, s == 0 ? ShadowCastingMode.On : ShadowCastingMode.Off);
                }
            }
            Focus(new Vector3(field.Origin.x + WoolField.Size * 0.5f, 0, field.Origin.y + WoolField.Size * 0.5f));
        }

        Material MakeMaterial(Shader shader, int shell, int shellCount, int clipMode, int queue)
        {
            var m = new Material(shader) { name = "Wool" + shell, hideFlags = HideFlags.DontSave };
            m.SetTexture("_LockTex", locks);
            m.SetFloat("_ShellIndex", shell);
            m.SetFloat("_ShellCount", Mathf.Max(1, shellCount));
            m.SetFloat("_FuzzLength", 0.05f);
            m.SetFloat("_ClipNear", clipMode);
            m.renderQueue = queue;
            materials.Add(m);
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

        /// <summary>
        /// Centres the near and mid rings on a world point, snapped to their grids,
        /// and keeps the coarse base over the field's (moving) window.
        /// </summary>
        public void Focus(Vector3 p)
        {
            farRoot.position = new Vector3(field.Origin.x, 0, field.Origin.y);
            Place(near, p, mid.Size / mid.Quads);
            Place(mid, p, WoolField.Size / FarQuads);
        }

        void Place(Ring ring, Vector3 p, float outerCell)
        {
            float c = ring.Size / ring.Quads * 2f; // snap to two cells so the grid doesn't swim
            float x0 = Mathf.Round((p.x - ring.Size * 0.5f) / c) * c;
            float z0 = Mathf.Round((p.z - ring.Size * 0.5f) / c) * c;
            x0 = Mathf.Clamp(x0, field.Origin.x, field.Origin.x + WoolField.Size - ring.Size);
            z0 = Mathf.Clamp(z0, field.Origin.y, field.Origin.y + WoolField.Size - ring.Size);
            ring.Root.position = new Vector3(x0, 0, z0);
            // The outer ring's hole is one of its own cells smaller, so the seam overlaps.
            Shader.SetGlobalVector(ring.RectName, new Vector4(x0 + outerCell, z0 + outerCell, x0 + ring.Size - outerCell, z0 + ring.Size - outerCell));
        }

        /// <summary>
        /// A flat grid the wool shader lifts to the fleece. With a skirt, a strip hangs from
        /// its outline (marked by y = -1) and hides any gap to the far body.
        /// </summary>
        static Mesh Grid(string name, int quads, float size, bool skirt = false)
        {
            int n = quads + 1;
            var v = new Vector3[n * n + (skirt ? quads * 4 : 0)];
            for (int j = 0; j < n; j++)
                for (int i = 0; i < n; i++)
                    v[j * n + i] = new Vector3(i * size / quads, 0, j * size / quads);
            var t = new int[quads * quads * 6 + (skirt ? quads * 24 : 0)];
            int k = 0;
            for (int j = 0; j < quads; j++)
                for (int i = 0; i < quads; i++)
                {
                    int a = j * n + i, b = a + 1, c = a + n, d = c + 1;
                    t[k++] = a; t[k++] = c; t[k++] = b;
                    t[k++] = b; t[k++] = c; t[k++] = d;
                }
            if (skirt)
            {
                // Once round the outline: along -z, up +x, back along +z, down -x.
                int s0 = n * n, count = quads * 4;
                int Outline(int q)
                {
                    q %= count; int side = q / quads, o = q % quads;
                    return side == 0 ? o : side == 1 ? o * n + quads : side == 2 ? quads * n + quads - o : (quads - o) * n;
                }
                for (int q = 0; q < count; q++) { var p = v[Outline(q)]; v[s0 + q] = new Vector3(p.x, -1f, p.z); }
                for (int q = 0; q < count; q++)
                {
                    int a = Outline(q), b = Outline(q + 1), c = s0 + q, d = s0 + (q + 1) % count;
                    t[k++] = a; t[k++] = b; t[k++] = c;
                    t[k++] = b; t[k++] = d; t[k++] = c;
                }
            }
            var m = new Mesh { name = name, indexFormat = IndexFormat.UInt32, hideFlags = HideFlags.DontSave };
            m.vertices = v;
            m.triangles = t;
            m.bounds = new Bounds(new Vector3(size * 0.5f, 20f, size * 0.5f), new Vector3(size + 2f, 60f, size + 2f));
            return m;
        }

        void OnDestroy()
        {
            foreach (var m in materials) Destroy(m);
            Destroy(locks); Destroy(farMesh);
            if (near.Mesh != null) Destroy(near.Mesh);
            if (mid.Mesh != null) Destroy(mid.Mesh);
        }

        static void Destroy(Object o)
        {
            if (o == null) return;
            if (Application.isPlaying) Object.Destroy(o); else Object.DestroyImmediate(o);
        }
    }
}

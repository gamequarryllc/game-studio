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
            public Transform Root; public Mesh Mesh, LayerMesh; public string RectName;
            /// <summary>Cut into Cut x Cut chunks, so those off screen or on bare grass cost nothing.</summary>
            public int Cut; public Chunk[] Chunks;
            /// <summary>
            /// Which level of the wool textures has a texel as wide as this grid's cells. Underfoot, as wide as the
            /// layers' cells, or the layers would leave the base along a cut.
            /// </summary>
            public float Level => Mathf.Clamp(Mathf.Log(Size / Quads * (Size < 5f ? LayerCoarser : 1) / WoolField.Cell, 2f), 0f, 2f);
        }

        sealed class Chunk { public Vector2 At; public MeshRenderer[] Layers; public Vector2Int Known = new Vector2Int(int.MinValue, 0); public float Top; public bool On = true, Fuzz = true; }

        // Feel spec 3: near 4 m at 3.125 cm with fuzz shells, mid ring to 12 m at 6.25 cm with fewer,
        // then the whole 32 m patch at 12.5 cm with none.
        readonly Ring near = new Ring { Size = 4f, Quads = 128, Shells = NearLayers, ClipMode = 0, Cut = 2, RectName = "_WoolNearRect" };
        readonly Ring mid = new Ring { Size = 12f, Quads = 192, Shells = 4, ClipMode = 1, Cut = 4, RectName = "_WoolMidRect" };
        readonly Ring all = new Ring { Size = WoolField.Size, Quads = FarQuads, ClipMode = 2, Cut = 8 };
        const int FarQuads = 256;
        /// <summary>Thin layers of fuzz on the wool underfoot. More than these no longer show, and each one fills the screen again.</summary>
        public const int NearLayers = 7;
        const int LayerCoarser = 2; // the layers follow the base with a quarter of its triangles: the hairs are drawn, not modelled

        /// <summary>The camera: the shells have sunk into the base 12 m from it (FarLook in Wool.shader).</summary>
        public Transform Eye;
        const float FuzzEnds = 12.5f; // and a little for the camera's bob after this ran

        WoolField field;
        readonly System.Collections.Generic.List<Material> materials = new System.Collections.Generic.List<Material>();
        Mesh skirtMesh;

        public void Init(WoolField field, Shader shader)
        {
            KnowTheTops();
            this.field = field;
            foreach (var ring in new[] { all, near, mid })
            {
                float chunk = ring.Size / ring.Cut;
                ring.Mesh = Grid("Wool" + ring.Size, ring.Quads / ring.Cut, chunk);
                if (ring.Shells > 0) ring.LayerMesh = Grid("WoolLayer" + ring.Size, ring.Quads / ring.Cut / LayerCoarser, chunk);
                ring.Root = new GameObject("WoolRing" + ring.Size).transform;
                ring.Root.SetParent(transform, false);
                var layers = new Material[ring.Shells + 1];
                // Outermost shells first; the near ring before the mid ring, and the whole patch last. Lower
                // queues draw first: hoof and props (2000), this wool, then what mostly lies behind them
                // (head, body, meadow: see the Queue tags in their shaders), so hidden pixels are not shaded.
                for (int s = 0; s <= ring.Shells; s++)
                {
                    layers[s] = MakeMaterial(shader, s, ring.Shells, ring.ClipMode, (ring == near ? 2020 : ring == mid ? 2030 : 2040) - s);
                    layers[s].SetFloat("_Level", ring.Level); layers[s].SetFloat("_LevelOut", (ring == near ? mid : all).Level);
                }
                ring.Chunks = new Chunk[ring.Cut * ring.Cut];
                for (int c = 0; c < ring.Chunks.Length; c++)
                {
                    var k = ring.Chunks[c] = new Chunk { At = new Vector2(c % ring.Cut, c / ring.Cut) * chunk, Layers = new MeshRenderer[ring.Shells + 1] };
                    for (int s = 0; s <= ring.Shells; s++)
                    {
                        var go = new GameObject(s == 0 ? "Base" : "Shell" + s);
                        go.transform.SetParent(ring.Root, false);
                        go.transform.localPosition = new Vector3(k.At.x, 0f, k.At.y);
                        k.Layers[s] = AddRenderer(go, s == 0 ? ring.Mesh : ring.LayerMesh, layers[s], s == 0 ? ShadowCastingMode.On : ShadowCastingMode.Off);
                    }
                }
            }
            skirtMesh = Skirt(FarQuads, WoolField.Size);
            var skirt = new GameObject("Skirt");
            skirt.transform.SetParent(all.Root, false);
            AddRenderer(skirt, skirtMesh, all.Chunks[0].Layers[0].sharedMaterial, ShadowCastingMode.Off);
            Focus(new Vector3(field.Origin.x + WoolField.Size * 0.5f, 0, field.Origin.y + WoolField.Size * 0.5f));
        }

        Material MakeMaterial(Shader shader, int shell, int shellCount, int clipMode, int queue)
        {
            var m = new Material(shader) { name = "Wool" + shell, hideFlags = HideFlags.DontSave };
            m.SetFloat("_ShellIndex", shell);
            m.SetFloat("_ShellCount", Mathf.Max(1, shellCount));
            m.SetFloat("_FuzzLength", 0.05f);
            m.SetFloat("_ClipNear", clipMode);
            m.renderQueue = queue;
            materials.Add(m);
            return m;
        }

        static MeshRenderer AddRenderer(GameObject go, Mesh mesh, Material mat, ShadowCastingMode shadows)
        {
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = mat;
            r.shadowCastingMode = shadows;
            r.receiveShadows = true;
            return r;
        }

        /// <summary>
        /// Centres the near and mid rings on a world point, snapped to their grids,
        /// and keeps the coarse base over the field's (moving) window.
        /// </summary>
        public void Focus(Vector3 p)
        {
            all.Root.position = new Vector3(field.Origin.x, 0, field.Origin.y);
            Place(near, p, mid.Size / mid.Quads);
            Place(mid, p, WoolField.Size / FarQuads);
            Trim(near, default); Trim(mid, near.Root.position); Trim(all, mid.Root.position);
        }

        /// <summary>
        /// Turns off the chunks with no wool under them, and those lying wholly under the finer
        /// ring inside; the rest get a box as tall as the fleece there, so the camera and the
        /// shadow cascades can skip them. Chunks too far from the camera to show fuzz lose their shells.
        /// </summary>
        void Trim(Ring ring, Vector3 inner)
        {
            float chunk = ring.Size / ring.Cut, hole = ring == all ? mid.Size : ring == mid ? near.Size : 0f;
            const float seam = 0.3f; // the finer ring's edge overlaps by a cell or two
            foreach (var k in ring.Chunks)
            {
                float x0 = ring.Root.position.x + k.At.x, z0 = ring.Root.position.z + k.At.y;
                var cell = new Vector2Int(Mathf.FloorToInt(x0 * 4f), Mathf.FloorToInt(z0 * 4f));
                if (cell != k.Known)
                {
                    k.Known = cell;
                    float top = 0f;
                    for (int j = Mathf.FloorToInt(z0) - 1; j <= Mathf.FloorToInt(z0 + chunk) + 1; j++)
                    for (int i = Mathf.FloorToInt(x0) - 1; i <= Mathf.FloorToInt(x0 + chunk) + 1; i++)
                        top = Mathf.Max(top, Top(i, j));
                    if (top != k.Top)
                    {
                        k.Top = top;
                        var box = new Bounds(new Vector3(chunk * 0.5f, top * 0.5f - 0.5f, chunk * 0.5f), new Vector3(chunk + 0.4f, top + 2f, chunk + 0.4f));
                        foreach (var r in k.Layers) r.localBounds = box;
                    }
                }
                bool covered = x0 > inner.x + seam && z0 > inner.z + seam && x0 + chunk < inner.x + hole - seam && z0 + chunk < inner.z + hole - seam;
                bool on = k.Top > 0f && !covered;
                // Past the fuzz's reach every pixel of a shell is thrown away, so don't draw it.
                bool fuzz = on && (Eye == null || k.Layers[0].bounds.SqrDistance(Eye.position) < FuzzEnds * FuzzEnds);
                if (on != k.On) { k.On = on; k.Layers[0].enabled = on; }
                if (fuzz != k.Fuzz) { k.Fuzz = fuzz; for (int s = 1; s < k.Layers.Length; s++) k.Layers[s].enabled = fuzz; }
            }
        }

        // The fleece's height at its highest in each metre of the sheep, 0 where no wool grew; looked up as needed.
        const int TopX = -110, TopZ = -80, TopW = 250, TopD = 160;
        static readonly float[] tops = new float[TopW * TopD]; // 0 not known yet, -1 bare

        /// <summary>
        /// Looks them all up beside the game, so walking onto new wool never waits for it. Sheep that has been
        /// asked about before is only read; two threads on one metre write the same number.
        /// </summary>
        static void KnowTheTops()
        {
            if (known) return;
            known = true;
            System.Threading.Tasks.Task.Run(() =>
            {
                for (int j = 0; j < TopD; j++) for (int i = 0; i < TopW; i++) Top(TopX + i, TopZ + j);
            });
        }

        static bool known;

        /// <summary>A height no wool in this metre of the sheep reaches; 0 where none grew.</summary>
        public static float Top(int x, int z)
        {
            int i = x - TopX, j = z - TopZ;
            if (i < 0 || j < 0 || i >= TopW || j >= TopD) return 0f;
            float t = tops[j * TopW + i];
            if (t == 0f)
            {
                t = -1f;
                for (int b = 0; b < 4; b++)
                for (int a = 0; a < 4; a++)
                {
                    float px = x + (a + 0.5f) * 0.25f, pz = z + (b + 0.5f) * 0.25f;
                    var region = World.SheepShape.RegionAt(px, pz);
                    // The skin, the deepest wool that part grows (OriginalWool), and a little for the slope.
                    if (region != World.SheepShape.Region.None)
                        t = Mathf.Max(t, World.SheepShape.Skin(px, pz) + (region == World.SheepShape.Region.Body ? 8f : 2.8f));
                }
                tops[j * TopW + i] = t;
            }
            return Mathf.Max(0f, t);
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

        /// <summary>A flat grid the wool shader lifts to the fleece.</summary>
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
            return Finish(name, v, t, size);
        }

        /// <summary>A strip hanging from the patch's outline (marked by y = -1): hides any gap to the far body.</summary>
        static Mesh Skirt(int quads, float size)
        {
            int count = quads * 4;
            var v = new Vector3[count * 2]; var t = new int[count * 6];
            // Once round: along -z, up +x, back along +z, down -x.
            for (int q = 0; q < count; q++)
            {
                int side = q / quads; float o = (q % quads) * size / quads;
                var p = side == 0 ? new Vector3(o, 0, 0) : side == 1 ? new Vector3(size, 0, o) : side == 2 ? new Vector3(size - o, 0, size) : new Vector3(0, 0, size - o);
                v[q] = p; v[count + q] = new Vector3(p.x, -1f, p.z);
                int a = q, b = (q + 1) % count, k = q * 6;
                t[k] = a; t[k + 1] = b; t[k + 2] = count + a;
                t[k + 3] = b; t[k + 4] = count + b; t[k + 5] = count + a;
            }
            return Finish("WoolSkirt", v, t, size);
        }

        static Mesh Finish(string name, Vector3[] v, int[] t, float size)
        {
            var m = new Mesh { name = name, hideFlags = HideFlags.DontSave }; // under 65k corners: 16-bit indices
            m.vertices = v;
            m.triangles = t;
            m.bounds = new Bounds(new Vector3(size * 0.5f, 20f, size * 0.5f), new Vector3(size + 2f, 60f, size + 2f));
            return m;
        }

        void OnDestroy()
        {
            foreach (var m in materials) Destroy(m);
            Destroy(skirtMesh); foreach (var ring in new[] { near, mid, all }) { Destroy(ring.Mesh); Destroy(ring.LayerMesh); }
        }

        static void Destroy(Object o)
        {
            if (o == null) return;
            if (Application.isPlaying) Object.Destroy(o); else Object.DestroyImmediate(o);
        }
    }
}

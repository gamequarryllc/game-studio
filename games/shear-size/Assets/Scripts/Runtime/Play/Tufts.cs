using System.Collections.Generic;
using ShearSize.Wool;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Locks of wool thrown up by each snip (feel spec 4; critique v3, 5): crimped cream
    /// staples that burst out toward the shepherd. A few tumble right past the camera, most
    /// curve into the carry bundle, the rest settle on the wool and fade after 8 s.
    /// </summary>
    public sealed class Tufts : MonoBehaviour
    {
        const int MaxFlying = 280, MaxSettled = 150;
        static readonly Color[] LayerColors =
        {
            // The clean inside of the wool, whatever the depth: that is the reward of a cut.
            new Color(0.88f, 0.86f, 0.81f), new Color(0.93f, 0.91f, 0.86f),
            new Color(0.96f, 0.95f, 0.91f), new Color(0.96f, 0.95f, 0.91f),
        };

        sealed class Tuft
        {
            public Transform T; public MeshFilter F; public Renderer R; public Vector3 V, Axis; public float Age, Size, Spin, Delay;
            public bool ToBundle, Past, Settled, Flung; public float SettledAt;
        }

        readonly List<Tuft> all = new List<Tuft>();
        readonly Queue<Tuft> free = new Queue<Tuft>();
        readonly Mesh[] locks = new Mesh[4];
        Material material;
        MaterialPropertyBlock block;
        System.Random rng = new System.Random(11);
        public WoolField Field;
        public Transform Camera;
        public System.Action Collected;
        public Vector3 Wind = new Vector3(0.3f, 0f, 0.25f);

        public static Tufts Create(Transform parent, WoolField field, Transform camera)
        {
            var go = new GameObject("Tufts");
            go.transform.SetParent(parent, false);
            var t = go.AddComponent<Tufts>();
            t.Field = field; t.Camera = camera;
            for (int i = 0; i < t.locks.Length; i++) t.locks[i] = LockMesh(20 + i);
            t.material = new Material(Resources.Load<Material>("Materials/Tuft")) { hideFlags = HideFlags.DontSave };
            t.material.SetFloat("_Detail", 0.8f); // finer than on the armful: these are single locks
            t.block = new MaterialPropertyBlock();
            return t;
        }

        /// <summary>
        /// A small lumpy fleece blob, about 1 unit across. A heap has sixty of them, and the shader draws
        /// the locks, so it is a coarse ball: on Unity's own sphere a heap was 47,000 triangles.
        /// </summary>
        public static Mesh LumpMesh(int seed)
        {
            const int Round = 12, Rows = 8;
            var v = new Vector3[2 + Round * (Rows - 1)]; var tris = new List<int>();
            var r = new System.Random(seed);
            float ox = (float)r.NextDouble() * 10f, oz = (float)r.NextDouble() * 10f;
            for (int i = 0; i < v.Length; i++)
            {
                int row = i == 0 ? 0 : i == v.Length - 1 ? Rows : 1 + (i - 1) / Round;
                float down = row * Mathf.PI / Rows, a = ((i - 1) % Round + 0.5f * (row & 1)) * Mathf.PI * 2f / Round, flat = Mathf.Sin(down);
                var n = new Vector3(Mathf.Cos(a) * flat, Mathf.Cos(down), Mathf.Sin(a) * flat);
                float bump = Mathf.PerlinNoise(n.x * 2.3f + ox, n.z * 2.3f + n.y * 1.7f + oz);
                v[i] = Vector3.Scale(n * (0.36f + 0.22f * bump), new Vector3(1.2f, 0.75f, 1f));
            }
            int At(int row, int k) => row == 0 ? 0 : row == Rows ? v.Length - 1 : 1 + (row - 1) * Round + (k + Round) % Round;
            for (int row = 0; row < Rows; row++)
            for (int k = 0; k < Round; k++)
            {
                // Odd rows stand half a step on, so the triangles are even.
                int on = row & 1, a = At(row, k), b = At(row, k + 1), c = At(row + 1, k), d = At(row + 1, k + 1);
                if (on == 0) { if (row > 0) tris.AddRange(new[] { a, b, c }); if (row < Rows - 1) tris.AddRange(new[] { b, d, c }); }
                else { if (row > 0) tris.AddRange(new[] { a, b, d }); if (row < Rows - 1) tris.AddRange(new[] { a, d, c }); }
            }
            var m = new Mesh { name = "Tuft" };
            m.vertices = v; m.SetTriangles(tris, 0); m.RecalculateNormals(); m.RecalculateBounds();
            return m;
        }

        /// <summary>
        /// A lock of wool, 1 unit long: a few crimped strands, together at the cut end,
        /// fanning out and curling to a point at the tip.
        /// </summary>
        public static Mesh LockMesh(int seed)
        {
            const int Strands = 20, Rings = 9, Sides = 3;
            var r = new System.Random(seed);
            float R() => (float)r.NextDouble();
            var v = new List<Vector3>(); var n = new List<Vector3>(); var tris = new List<int>();
            float curl = 0.15f + 0.3f * R(), wave = R() * 6f; // the strands crimp together, as they grew
            for (int s = 0; s < Strands; s++)
            {
                float a = s * 2.4f, out0 = 0.16f * Mathf.Sqrt((s + 0.5f) / Strands), fan = 0.02f + 0.13f * R(), len = 0.55f + 0.45f * R();
                float phase = wave + 0.9f * R(), thick = 0.055f + 0.03f * R();
                Vector3 At(float u) => new Vector3(
                    Mathf.Cos(a) * (out0 + fan * u * u) + curl * u * u + 0.045f * Mathf.Sin(u * 21f + phase),
                    (u - 0.45f) * len,
                    Mathf.Sin(a) * (out0 + fan * u * u) + 0.02f * Mathf.Cos(u * 21f + phase));
                int first = v.Count;
                for (int k = 0; k < Rings; k++)
                {
                    float u = k / (Rings - 1f);
                    var c = At(u); var along = (At(u + 0.02f) - At(u - 0.02f)).normalized;
                    var x = Vector3.Cross(along, Vector3.forward).normalized; var y = Vector3.Cross(x, along);
                    float w = thick * Mathf.Sqrt(Mathf.Clamp01(u * 8f + 0.25f)) * (1f - 0.75f * u * u);
                    for (int q = 0; q < Sides; q++)
                    {
                        float b = q * Mathf.PI * 2f / Sides;
                        var o = x * Mathf.Cos(b) + y * Mathf.Sin(b);
                        v.Add(c + o * w); n.Add((o * 0.6f + new Vector3(c.x, 0f, c.z) * 3f).normalized);
                    }
                    if (k == 0) continue;
                    for (int q = 0; q < Sides; q++)
                    {
                        int p0 = first + (k - 1) * Sides + q, p1 = first + (k - 1) * Sides + (q + 1) % Sides;
                        tris.Add(p0); tris.Add(p0 + Sides); tris.Add(p1);
                        tris.Add(p1); tris.Add(p0 + Sides); tris.Add(p1 + Sides);
                    }
                }
                for (int q = 1; q < Sides - 1; q++) { tris.Add(first); tris.Add(first + q); tris.Add(first + q + 1); } // the cut end
            }
            var m = new Mesh { name = "Lock", hideFlags = HideFlags.DontSave };
            m.SetVertices(v); m.SetNormals(n); m.SetTriangles(tris, 0); m.RecalculateBounds();
            return m;
        }

        /// <summary>
        /// What a dog brings home: a piece of fleece across its mouth (+X is its left and right, +Z ahead), about 34 cm wide, its
        /// middle where the teeth hold it. A few lumps make its body and are hardly seen: over them hang the locks as they
        /// grew, crimped, three strands to each, long and loose below and at the ends. UV: how deep in the shade a point is, how creamy.
        /// For far off the same locks are one thick strand each, a third of the triangles.
        /// </summary>
        public static Mesh MouthfulMesh(int seed, bool far = false)
        {
            const int Around = 13, Along = 11, Strands = 3, Sides = 3; int Rings = far ? 4 : 7; const float Half = 0.134f;
            var r = new System.Random(seed); float R() => (float)r.NextDouble() * 2f - 1f;
            var v = new List<Vector3>(); var n = new List<Vector3>(); var uv = new List<Vector2>(); var tris = new List<int>();
            Vector3 Middle(float x) => new Vector3(x, -0.016f - 4.6f * x * x, 0.012f + 0.010f * Mathf.Sin(x * 17f));
            float Thick(float x) => 0.056f - 0.9f * x * x;
            var lump = LumpMesh(seed * 11); var lv = lump.vertices; var ln = lump.normals; var lt = lump.triangles;
            for (int k = -3; k <= 3; k++)
            {
                float x = k * 0.045f; var turn = Quaternion.Euler(25f * R(), 180f * R(), 25f * R()); int o = v.Count;
                for (int q = 0; q < lv.Length; q++) { v.Add(Middle(x) + turn * lv[q] * (Thick(x) * 1.9f)); n.Add(turn * ln[q]); uv.Add(new Vector2(0.45f, 0f)); }
                foreach (int q in lt) tris.Add(o + q);
            }
            if (Application.isPlaying) Object.Destroy(lump); else Object.DestroyImmediate(lump);
            for (int i = 0; i < Along; i++) for (int k = 0; k < Around; k++)
            {
                float x = Mathf.Clamp((i + 0.5f * (k & 1) + 0.4f * R()) / (Along - 0.5f) * 2f - 1f, -1f, 1f) * Half, a = (k + 0.4f * R()) * Mathf.PI * 2f / Around, end = Mathf.Abs(x) / Half;
                var up = new Vector3(Mathf.Sign(x) * 0.9f * end * end, Mathf.Cos(a), Mathf.Sin(a)).normalized;
                if (up.y > 0.35f && Mathf.Abs(x) < 0.05f) continue; // the jaw is there, and from ahead the face shows over it
                var root = Middle(x) + up * (Thick(x) * 0.72f); float below = Mathf.Clamp01(0.5f - up.y);
                float length = Mathf.Lerp(0.045f, 0.090f, below) * (1f + 0.45f * R()) + 0.030f * end * end;
                var fall = Vector3.down * Mathf.Lerp(0.55f, 0.95f, below) + new Vector3(0.50f * R(), 0f, 0.35f * R());
                var side = Vector3.Cross(up, Vector3.down); side = side.sqrMagnitude < 0.02f ? Vector3.right : side.normalized;
                float crimp = r.Next(100) * 0.063f, cream = 0.5f + 0.5f * R(), wide = 0.0165f + 0.004f * R();
                for (int s = 0; s < Strands; s++)
                {
                    float off = s - 1f, len = length * (1f - 0.16f * Mathf.Abs(off) + 0.10f * R()), apart = 0.010f + 0.004f * R(), fan = 0.012f + 0.010f * R();
                    if (far) { if (s != 1) continue; wide *= 1.9f; }
                    Vector3 At(float u) => root + up * (len * (0.42f * u - 0.10f * u * u)) + fall * (len * u * u * 0.95f)
                        + side * (off * (apart + fan * u * u) + 0.0085f * Mathf.Sin(u * len * 150f + crimp)) + up * (0.0065f * Mathf.Cos(u * len * 150f + crimp));
                    int first = v.Count;
                    for (int q = 0; q < Rings; q++)
                    {
                        float u = q / (Rings - 1f), w = wide * (1f - 0.86f * Mathf.Pow(u, 1.8f)); var c = At(u); var on = (At(u + 0.03f) - At(u - 0.03f)).normalized;
                        var y = Vector3.Cross(on, side).normalized; var z = Vector3.Cross(y, on);
                        for (int g = 0; g < Sides; g++)
                        {
                            float b = (g + 0.25f) * Mathf.PI * 2f / Sides; var d = y * Mathf.Cos(b) + z * Mathf.Sin(b);
                            v.Add(c + d * w); n.Add((d * 0.8f + up * 0.7f).normalized); uv.Add(new Vector2(0.38f * (1f - u) * (1f - u) + 0.06f * (s & 1), cream * (0.15f + 0.35f * u)));
                        }
                        if (q == 0) continue;
                        for (int g = 0; g < Sides; g++)
                        {
                            int p = first + (q - 1) * Sides + g, e = first + (q - 1) * Sides + (g + 1) % Sides;
                            tris.Add(p); tris.Add(p + Sides); tris.Add(e); tris.Add(e); tris.Add(p + Sides); tris.Add(e + Sides);
                        }
                    }
                }
            }
            var m = new Mesh { name = "Mouthful", hideFlags = HideFlags.DontSave };
            m.SetVertices(v); m.SetNormals(n); m.SetUVs(0, uv); m.SetTriangles(tris, 0); m.RecalculateBounds();
            return m;
        }

        /// <summary>
        /// A heap of shorn wool, about 1 unit across: many small lumps, each wearing the fleece's own
        /// locks, piled round a middle one. A single lump looked like a smeared ball up close.
        /// </summary>
        public static Mesh FluffMesh(int seed)
        {
            const int count = 60;
            var lumps = new Mesh[4];
            for (int i = 0; i < lumps.Length; i++) lumps[i] = LumpMesh(seed * 7 + i);
            var parts = new CombineInstance[count + 1];
            parts[0] = new CombineInstance { mesh = lumps[0], transform = Matrix4x4.Scale(Vector3.one * 0.85f) };
            var r = new System.Random(seed);
            float R() => (float)r.NextDouble();
            for (int i = 0; i < count; i++)
            {
                float up = 1f - 2f * (i + 0.5f) / count, a = i * 2.39996f, flat = Mathf.Sqrt(1f - up * up);
                var n = new Vector3(Mathf.Cos(a) * flat, up, Mathf.Sin(a) * flat);
                var at = Vector3.Scale(n * (0.33f + 0.07f * R()), new Vector3(1.2f, 0.75f, 1f));
                float size = 0.24f + 0.12f * R();
                parts[i + 1] = new CombineInstance { mesh = lumps[r.Next(lumps.Length)], transform = Matrix4x4.TRS(at, Quaternion.Euler(R() * 360f, R() * 360f, R() * 360f), Vector3.one * size) };
            }
            var m = new Mesh { name = "Fluff", hideFlags = HideFlags.DontSave };
            m.CombineMeshes(parts, true, true); m.RecalculateBounds();
            foreach (var l in lumps) { if (Application.isPlaying) Destroy(l); else DestroyImmediate(l); }
            return m;
        }

        /// <summary>Throws the cut wool out. Strength 1 is a snip; more is a bigger burst, less a stripe tool's steady spray.</summary>
        public void Burst(Vector3 at, int layer, float strength)
        {
            int count = Mathf.RoundToInt((22 + rng.Next(7)) * strength);
            int past = strength < 1f ? 0 : Mathf.RoundToInt(3f * strength * strength); // these tumble by the camera
            var eye = Camera != null ? Camera.position : at + Vector3.up;
            var toCam = Vector3.ProjectOnPlane(eye - at, Vector3.up).normalized;
            var side = Vector3.Cross(Vector3.up, toCam);
            for (int i = 0; i < count; i++)
            {
                var t = Get();
                if (t == null) return;
                float a = (float)rng.NextDouble() * Mathf.PI * 2f, u = (float)rng.NextDouble();
                t.Past = i < past && Camera != null;
                if (t.Past)
                {
                    // Thrown to go by the shepherd's shoulder, never through the middle of the view.
                    float when = 0.55f + 0.25f * u, wide = (0.45f + 0.35f * (float)rng.NextDouble()) * (i % 2 == 0 ? 1f : -1f);
                    var goal = eye + side * wide + Vector3.up * (0.25f * (float)rng.NextDouble() - 0.1f);
                    t.V = (goal - at) / when + Vector3.up * (0.5f * Gravity * when);
                }
                else
                {
                    var dir = (new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)) * (0.25f + 0.55f * u) + Vector3.up + toCam * 0.55f).normalized;
                    t.V = dir * (1.6f + 2.0f * (float)rng.NextDouble()) * Mathf.Lerp(1f, strength, 0.5f);
                }
                t.Age = 0f;
                t.Delay = 0.32f + 0.25f * (float)rng.NextDouble();
                t.Size = (0.11f + 0.11f * (float)rng.NextDouble() * (float)rng.NextDouble()) * (t.Past ? 0.7f : strength < 1f ? 0.8f : 1f);
                t.Axis = Random.onUnitSphere;
                t.Spin = 200f + 500f * (float)rng.NextDouble();
                t.ToBundle = !t.Past && rng.NextDouble() < 0.82;
                t.Settled = t.Flung = false;
                t.F.sharedMesh = locks[rng.Next(locks.Length)];
                t.T.position = at + Vector3.up * 0.03f + new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)) * 0.09f * u;
                t.T.rotation = Random.rotationUniform;
                t.T.localScale = Vector3.one * t.Size;
                var c = LayerColors[Mathf.Clamp(layer, 0, 3)] * (0.92f + 0.12f * (float)rng.NextDouble());
                block.SetColor("_BaseColor", c);
                t.R.SetPropertyBlock(block);
                t.T.gameObject.SetActive(true);
            }
        }

        /// <summary>One big lock flung up from a part that sheds the last of its wool; it lies on the skin a while and fades.</summary>
        public void Fling(Vector3 at, float size)
        {
            var t = Get();
            if (t == null) return;
            float a = (float)rng.NextDouble() * Mathf.PI * 2f, u = (float)rng.NextDouble();
            t.V = new Vector3(Mathf.Cos(a) * (0.4f + 1.4f * u), 2.2f + 2.4f * (float)rng.NextDouble(), Mathf.Sin(a) * (0.4f + 1.4f * u));
            t.Age = 0f; t.Delay = 0f; t.Size = size; t.Axis = Random.onUnitSphere; t.Spin = 120f + 260f * (float)rng.NextDouble();
            t.ToBundle = t.Past = t.Settled = false; t.Flung = true;
            t.F.sharedMesh = locks[rng.Next(locks.Length)];
            t.T.position = at; t.T.rotation = Random.rotationUniform; t.T.localScale = Vector3.one * size;
            block.SetColor("_BaseColor", LayerColors[2] * (0.92f + 0.12f * (float)rng.NextDouble()));
            t.R.SetPropertyBlock(block);
            t.T.gameObject.SetActive(true);
        }

        const float Gravity = 3f;

        Tuft Get()
        {
            if (free.Count > 0) return free.Dequeue();
            if (all.Count >= MaxFlying + MaxSettled) return null;
            var go = new GameObject("Tuft");
            go.transform.SetParent(transform, false);
            var f = go.AddComponent<MeshFilter>();
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = material;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            var t = new Tuft { T = go.transform, F = f, R = r };
            all.Add(t);
            return t;
        }

        void Update() => Step(Time.deltaTime);

        /// <summary>Moves every tuft on by dt (the feel capture steps them by hand).</summary>
        public void Step(float dt)
        {
            foreach (var t in all)
            {
                if (!t.T.gameObject.activeSelf) continue;
                t.Age += dt;
                if (t.Settled)
                {
                    float lie = t.Flung ? 2f : 8f; // a finished part is soon clean of what it shed
                    if (t.Age - t.SettledAt > lie)
                    {
                        float k = 1f - (t.Age - t.SettledAt - lie) / 1f;
                        if (k <= 0f) { Release(t); continue; }
                        t.T.localScale = Vector3.one * t.Size * k;
                    }
                    continue;
                }
                if (t.ToBundle && t.Age > t.Delay && Camera != null)
                {
                    var bundle = Camera.TransformPoint(CarryView.InView);
                    var to = bundle - t.T.position;
                    t.V = Vector3.Lerp(t.V, to.normalized * 4f, dt * 6f);
                    if (to.magnitude < 0.1f) { Release(t); Collected?.Invoke(); continue; }
                }
                else if (t.Past)
                {
                    t.V += Vector3.down * Gravity * dt;
                    if (Camera == null || Camera.InverseTransformPoint(t.T.position).z < -0.1f || t.Age > 1.5f) { Release(t); continue; }
                }
                else
                {
                    t.V += Vector3.down * Gravity * dt;
                    t.V += (Wind - new Vector3(t.V.x, 0f, t.V.z)) * dt * 0.8f;
                    if (t.V.y < -1.2f) t.V.y = -1.2f;
                }
                t.T.position += t.V * dt;
                t.T.Rotate(t.Axis, t.Spin * dt, Space.World);
                if (!t.Past && Camera != null)
                {
                    // Locks shrink as they near the eye (and into the armful), so none ever covers the view.
                    float near = Mathf.Clamp01((Vector3.Distance(t.T.position, Camera.position) - 0.22f) / 0.6f);
                    if (near <= 0f) { bool caught = t.ToBundle; Release(t); if (caught) Collected?.Invoke(); continue; }
                    t.T.localScale = Vector3.one * t.Size * near;
                }
                if (!t.ToBundle && !t.Past && Field != null && Field.Contains(t.T.position.x, t.T.position.z))
                {
                    float floor = Field.SurfaceHeight(t.T.position.x, t.T.position.z);
                    if (t.T.position.y <= floor && t.V.y < 0f)
                    {
                        t.T.position = new Vector3(t.T.position.x, floor, t.T.position.z);
                        t.Settled = true; t.SettledAt = t.Age;
                        if (CountSettled() > MaxSettled) Release(t);
                    }
                }
                else if (t.T.position.y < -0.5f) Release(t);
                if (t.Age > 6f && !t.Settled) Release(t);
            }
        }

        void OnDestroy()
        {
            foreach (var m in new Object[] { material, locks[0], locks[1], locks[2], locks[3] }) { if (Application.isPlaying) Destroy(m); else DestroyImmediate(m); }
        }

        int CountSettled() { int n = 0; foreach (var t in all) if (t.Settled && t.T.gameObject.activeSelf) n++; return n; }

        void Release(Tuft t) { t.T.gameObject.SetActive(false); t.Settled = false; free.Enqueue(t); }
    }
}

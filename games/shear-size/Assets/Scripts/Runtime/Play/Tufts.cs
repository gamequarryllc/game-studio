using System.Collections.Generic;
using ShearSize.Wool;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Tufts thrown up by each snip (feel spec 4): 6-10 per snip, coloured by the
    /// layer cut, launched up and out, light gravity and wind. After 0.35 s, 60% curve
    /// into the carry bundle; the rest settle on the wool and fade after 8 s.
    /// </summary>
    public sealed class Tufts : MonoBehaviour
    {
        const int MaxFlying = 280, MaxSettled = 150;
        static readonly Color[] LayerColors =
        {
            // Mostly the clean inside of the wool, whatever the depth: that is the reward of a cut.
            new Color(0.74f, 0.745f, 0.74f), new Color(0.80f, 0.815f, 0.82f),
            new Color(0.84f, 0.865f, 0.89f), new Color(0.84f, 0.865f, 0.89f),
        };

        sealed class Tuft
        {
            public Transform T; public Renderer R; public Vector3 V; public float Age, Size, Spin;
            public bool ToBundle, Settled; public float SettledAt;
        }

        readonly List<Tuft> all = new List<Tuft>();
        readonly Queue<Tuft> free = new Queue<Tuft>();
        Mesh mesh;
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
            t.mesh = LumpMesh(7);
            t.material = Resources.Load<Material>("Materials/Tuft");
            t.block = new MaterialPropertyBlock();
            return t;
        }

        /// <summary>A small lumpy fleece blob, about 1 unit across.</summary>
        public static Mesh LumpMesh(int seed)
        {
            var tmp = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            var src = tmp.GetComponent<MeshFilter>().sharedMesh;
            if (Application.isPlaying) Object.Destroy(tmp); else Object.DestroyImmediate(tmp);
            var v = src != null ? src.vertices : new Vector3[0];
            var r = new System.Random(seed);
            float ox = (float)r.NextDouble() * 10f, oz = (float)r.NextDouble() * 10f;
            for (int i = 0; i < v.Length; i++)
            {
                var n = v[i].normalized;
                float bump = Mathf.PerlinNoise(n.x * 2.3f + ox, n.z * 2.3f + n.y * 1.7f + oz);
                v[i] = Vector3.Scale(n * (0.36f + 0.22f * bump), new Vector3(1.2f, 0.75f, 1f));
            }
            var m = new Mesh { name = "Tuft" };
            if (src != null) { m.vertices = v; m.triangles = src.triangles; m.RecalculateNormals(); m.RecalculateBounds(); }
            return m;
        }

        public void Burst(Vector3 at, int layer, float strength)
        {
            // Critique v1, P3: 14-20 tufts, 4-9 cm, thrown up and toward the camera.
            int count = 14 + rng.Next(7);
            var toCam = Camera != null ? Vector3.ProjectOnPlane(Camera.position - at, Vector3.up).normalized : Vector3.zero;
            for (int i = 0; i < count; i++)
            {
                var t = Get();
                if (t == null) return;
                float a = (float)rng.NextDouble() * Mathf.PI * 2f;
                float speed = 1.5f + (float)rng.NextDouble() * 1.5f;
                var dir = (new Vector3(Mathf.Cos(a) * 0.5f, 1f, Mathf.Sin(a) * 0.5f) + toCam * 0.7f).normalized;
                t.V = dir * speed * strength;
                t.Age = 0f;
                t.Size = 0.04f + 0.05f * (float)rng.NextDouble();
                t.Spin = ((float)rng.NextDouble() - 0.5f) * 400f;
                t.ToBundle = rng.NextDouble() < 0.82;
                t.Settled = false;
                t.T.position = at + Vector3.up * 0.02f;
                t.T.rotation = Random.rotationUniform;
                t.T.localScale = Vector3.one * t.Size;
                var c = LayerColors[Mathf.Clamp(layer, 0, 3)] * (0.9f + 0.2f * (float)rng.NextDouble());
                block.SetColor("_BaseColor", c);
                t.R.SetPropertyBlock(block);
                t.T.gameObject.SetActive(true);
            }
        }

        Tuft Get()
        {
            if (free.Count > 0) return free.Dequeue();
            if (all.Count >= MaxFlying + MaxSettled) return null;
            var go = new GameObject("Tuft");
            go.transform.SetParent(transform, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = material;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            var t = new Tuft { T = go.transform, R = r };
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
                    if (t.Age - t.SettledAt > 8f)
                    {
                        float k = 1f - (t.Age - t.SettledAt - 8f) / 1f;
                        if (k <= 0f) { Release(t); continue; }
                        t.T.localScale = Vector3.one * t.Size * k;
                    }
                    continue;
                }
                if (t.ToBundle && t.Age > 0.35f && Camera != null)
                {
                    var bundle = Camera.TransformPoint(CarryView.BundleLocal);
                    var to = bundle - t.T.position;
                    t.V = Vector3.Lerp(t.V, to.normalized * 4f, dt * 6f);
                    if (to.magnitude < 0.06f) { Release(t); Collected?.Invoke(); continue; }
                }
                else
                {
                    t.V += Vector3.down * 3f * dt;
                    t.V += (Wind - new Vector3(t.V.x, 0f, t.V.z)) * dt * 0.8f;
                    if (t.V.y < -1.2f) t.V.y = -1.2f;
                }
                t.T.position += t.V * dt;
                t.T.Rotate(Vector3.up, t.Spin * dt, Space.World);
                if (!t.ToBundle && Field != null && Field.Contains(t.T.position.x, t.T.position.z))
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

        int CountSettled() { int n = 0; foreach (var t in all) if (t.Settled && t.T.gameObject.activeSelf) n++; return n; }

        void Release(Tuft t) { t.T.gameObject.SetActive(false); t.Settled = false; free.Enqueue(t); }
    }
}

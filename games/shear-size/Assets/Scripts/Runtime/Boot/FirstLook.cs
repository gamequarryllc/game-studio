using System.Collections.Generic;
using System.Linq;
using ShearSize.Play;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.Boot
{
    /// <summary>
    /// A graphics chip makes each shader ready the first time something is drawn with it, and the frame waits: up to a
    /// second for the first wool in the air, the first robot, the first dog. So while the game loads, one of every kind
    /// of thing there is, or will be, is drawn in front of the camera, as a triangle with no size: nothing to see.
    /// </summary>
    [DefaultExecutionOrder(1000)]
    public sealed class FirstLook : MonoBehaviour
    {
        const int Frames = 3;
        const float Ahead = 5f; // metres: within reach of the shadows as well

        /// <summary>What has been made ready (see KeyOf).</summary>
        public readonly HashSet<string> Ready = new HashSet<string>();
        public bool Done => frame > Frames;

        Game game;
        Transform stage, speck;
        GameObject dog, camp;
        MaterialPropertyBlock own; // things with colours of their own are drawn another way: of each kind, some with and some without
        readonly List<Mesh> meshes = new List<Mesh>();
        int frame;
        float began;

        public static FirstLook Attach(Game game)
        {
            var f = game.gameObject.AddComponent<FirstLook>();
            f.game = game;
            return f;
        }

        // After everything's first Update: the camp and its lorries are built in it.
        void LateUpdate()
        {
            if (frame == 0) { began = Time.realtimeSinceStartup; Show(); }
            if (++frame <= Frames) return;
            Clear(); enabled = false;
            Debug.Log($"[first look] {Ready.Count} kinds of thing made ready in {1000f * (Time.realtimeSinceStartup - began):F0} ms");
        }

        void OnDestroy() => Clear();

        void Show()
        {
            var cam = game.World.Camera.transform;
            own = new MaterialPropertyBlock(); own.SetFloat("_FirstLook", 1f);
            stage = new GameObject("FirstLook").transform; stage.SetParent(cam, false); stage.localPosition = Vector3.forward * Ahead;
            speck = new GameObject("Speck").transform; speck.SetParent(stage, false); speck.localScale = Vector3.one * 1e-5f;
            // Those a new game does not have yet.
            dog = Dogs.Display(game.transform, cam.position + Vector3.down * 50f, Quaternion.identity, running: false, carrying: 100f);
            camp = game.Basket.Line != null ? game.Basket.Line.Samples() : null;
            foreach (var r in FindObjectsByType<Renderer>(FindObjectsInactive.Include, FindObjectsSortMode.None))
                foreach (var m in r.sharedMaterials) Add(r, m);
            game.Bots.Look(out var body, out var paint);
            if (body != null && paint != null && Ready.Add(KeyOf(body, paint, false))) Plain(body, paint, ShadowCastingMode.On);
        }

        void Add(Renderer r, Material m)
        {
            var key = KeyOf(r, m);
            if (key == null || !Ready.Add(key)) return;
            if (r is ParticleSystemRenderer) { Puff(r.gameObject, m); return; }
            if (r is SkinnedMeshRenderer s)
            for (int i = 0; i < 2; i++)
            {
                var skin = Part("Skin").AddComponent<SkinnedMeshRenderer>();
                skin.sharedMesh = s.sharedMesh; skin.bones = s.bones.Select(_ => speck).ToArray(); skin.rootBone = speck;
                skin.sharedMaterials = Enumerable.Repeat(m, s.sharedMesh.subMeshCount).ToArray(); skin.shadowCastingMode = r.shadowCastingMode;
                skin.localBounds = new Bounds(Vector3.zero, Vector3.one * 1e4f); // of the speck's own metres
                if (i > 0) skin.SetPropertyBlock(own);
            }
            else Plain(r.GetComponent<MeshFilter>().sharedMesh, m, r.shadowCastingMode);
        }

        void Plain(Mesh like, Material m, ShadowCastingMode shadows)
        {
            var mesh = Nothing(like);
            One(mesh, false); One(mesh, true);
            // Like things are drawn together by another variant of the shader: a few of the same, and one on its own.
            if (m.enableInstancing) { One(mesh, true); One(mesh, true); One(Nothing(like), true); }

            void One(Mesh shape, bool colours)
            {
                var go = Part("Thing"); go.AddComponent<MeshFilter>().sharedMesh = shape;
                var r = go.AddComponent<MeshRenderer>(); r.sharedMaterial = m; r.shadowCastingMode = shadows;
                r.localBounds = new Bounds(Vector3.zero, Vector3.one * 0.1f);
                if (colours) r.SetPropertyBlock(own);
            }
        }

        void Puff(GameObject like, Material m)
        {
            var go = Instantiate(like, stage); go.transform.localPosition = Vector3.zero;
            foreach (Transform t in go.transform) Destroy(t.gameObject);
            var ps = go.GetComponent<ParticleSystem>(); go.SetActive(true);
            var emission = ps.emission; emission.enabled = false;
            ps.Clear(false);
            ps.Emit(new ParticleSystem.EmitParams { position = ps.main.simulationSpace == ParticleSystemSimulationSpace.World ? stage.position : Vector3.zero, velocity = Vector3.zero, startSize = 1e-3f, startLifetime = 5f, applyShapeToPosition = false }, 1);
        }

        GameObject Part(string name)
        {
            var go = new GameObject(name); go.transform.SetParent(stage, false);
            return go;
        }

        /// <summary>One triangle whose corners are the same point, its data laid out like the mesh's.</summary>
        Mesh Nothing(Mesh like)
        {
            var m = new Mesh { name = "Nothing", hideFlags = HideFlags.DontSave };
            m.SetVertexBufferParams(3, like.GetVertexAttributes());
            for (int s = 0; s < m.vertexBufferCount; s++) { var zeros = new byte[3 * m.GetVertexBufferStride(s)]; m.SetVertexBufferData(zeros, 0, 0, zeros.Length, s); } // it holds anything at all until then
            m.SetIndexBufferParams(3, IndexFormat.UInt16);
            m.SetIndexBufferData(new ushort[] { 0, 1, 2 }, 0, 0, 3);
            m.subMeshCount = 1; m.SetSubMesh(0, new SubMeshDescriptor(0, 3), MeshUpdateFlags.DontRecalculateBounds);
            meshes.Add(m);
            return m;
        }

        void Clear()
        {
            if (stage != null) Destroy(stage.gameObject);
            if (dog != null) Destroy(dog);
            if (camp != null) Destroy(camp);
            foreach (var m in meshes) Destroy(m);
            meshes.Clear();
        }

        // ---- what makes the chip start afresh: the shader and its switches, how the mesh is laid out, and how it is drawn ----

        /// <summary>The kind of thing this is, or null if it draws nothing.</summary>
        public static string KeyOf(Renderer r, Material m)
        {
            if (m == null || m.shader == null) return null;
            if (r is ParticleSystemRenderer p) return $"{m.shader.name} {string.Join(" ", m.shaderKeywords)} particles {p.renderMode}";
            var mesh = r is SkinnedMeshRenderer s ? s.sharedMesh : r.TryGetComponent<MeshFilter>(out var f) ? f.sharedMesh : null;
            return mesh == null || mesh.vertexCount == 0 ? null : KeyOf(mesh, m, r is SkinnedMeshRenderer);
        }

        static string KeyOf(Mesh mesh, Material m, bool skinned) =>
            $"{m.shader.name} {string.Join(" ", m.shaderKeywords)}{(skinned ? " skinned" : "")} {string.Join(",", mesh.GetVertexAttributes().Select(a => $"{a.attribute}:{a.format}x{a.dimension}/{a.stream}"))}";
    }
}

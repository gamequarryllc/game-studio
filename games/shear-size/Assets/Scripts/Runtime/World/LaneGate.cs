using UnityEngine;

namespace ShearSize.World
{
    /// <summary>The five-barred gate across the lane. It swings into the farm for the wool lorries, and shuts again; you it never lets out.</summary>
    public sealed class LaneGate : MonoBehaviour
    {
        public static LaneGate Instance { get; private set; }
        /// <summary>Set each frame by whoever sees a lorry coming.</summary>
        public bool Wanted;
        public float Open { get; private set; }
        const float Hinge = 0.24f, Wide = 96f, Takes = 0.9f;
        Quaternion shut;

        /// <summary>`line` runs along the gateway with the farm on its left; the stoops are Scenery's.</summary>
        public static void Hang(Transform parent, Vector2[] line)
        {
            var mesh = MeshBytes.Load("Models/LaneGate"); if (mesh == null) return;
            Vector2 a = line[0], d = (line[line.Length - 1] - a).normalized, left = new Vector2(-d.y, d.x), at = a + left * Scenery.FenceIn;
            // The model's x is measured from the stoop: move it so that it turns about its hinge.
            var v = mesh.vertices; for (int i = 0; i < v.Length; i++) v[i].x -= Hinge; mesh.vertices = v; mesh.RecalculateBounds();
            var go = new GameObject("LaneGate"); go.transform.SetParent(parent, false);
            var h = at + d * Hinge;
            go.transform.SetPositionAndRotation(new Vector3(h.x, Land.Height(h.x, h.y), h.y), Quaternion.LookRotation(new Vector3(left.x, 0f, left.y), Vector3.up));
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = Resources.Load<Material>("Materials/Scenery");
            Instance = go.AddComponent<LaneGate>();
            Instance.shut = go.transform.localRotation;
        }

        void Update()
        {
            float to = Wanted ? 1f : 0f;
            if (Mathf.Approximately(Open, to)) return;
            Open = Mathf.MoveTowards(Open, to, Time.deltaTime / (Wanted ? Takes : Takes * 1.8f));
            transform.localRotation = shut * Quaternion.Euler(0f, -Wide * Mathf.SmoothStep(0f, 1f, Open), 0f);
        }
    }
}

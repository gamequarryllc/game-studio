using ShearSize.Economy;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// The factory ring (economy spec 2): each building appears on its plot along the
    /// sheep's left side once bought. Models: tools/blender/buildings.py, in world metres.
    /// </summary>
    public sealed class Factory : MonoBehaviour
    {
        public GameState State;

        static readonly (string id, string model)[] Plots =
        {
            ("carding", "Carding"), ("spinning", "Spinning"), ("loom", "Loom"), ("knitting", "Knitting"),
        };

        readonly bool[] shown = new bool[Plots.Length];
        Material material;

        public static Factory Create(Transform parent)
        {
            var go = new GameObject("Factory");
            go.transform.SetParent(parent, false);
            var f = go.AddComponent<Factory>();
            f.material = Resources.Load<Material>("Materials/Prop");
            return f;
        }

        void Update()
        {
            if (State == null) return;
            for (int i = 0; i < Plots.Length; i++)
            {
                if (shown[i] || !State.Owns(Plots[i].id)) continue;
                shown[i] = true;
                var mesh = World.MeshBytes.Load("Models/" + Plots[i].model);
                if (mesh == null) continue;
                var go = new GameObject(Plots[i].model);
                go.transform.SetParent(transform, false);
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                go.AddComponent<MeshRenderer>().sharedMaterial = material;
            }
        }
    }
}

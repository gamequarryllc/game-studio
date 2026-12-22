using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>
    /// The shepherd's camp round the wool basket (tools/blender/campdressing.py) and the
    /// hedgerow oak that replaced the lone larch (trees.py): canvas lean-to, trestle table,
    /// hurdles, hay, sacks, trough, lantern, signpost, and straw over the trodden mud.
    /// The woolsacks are their own mesh so that the Prop shader can lay its hessian weave on them.
    /// All of it is modelled in place in world metres; WorldBuilder hands what is solid to Solids.
    /// </summary>
    public static class CampDressing
    {
        public static void Build(Transform parent)
        {
            var timber = Resources.Load<Material>("Materials/Prop");
            // The Plastic material is the Prop shader with a faint grain: canvas, enamel and leaves are not sawn wood.
            var soft = Resources.Load<Material>("Materials/Plastic") ?? timber;
            Add(parent, "CampTimber", timber, true);
            Add(parent, "CampSoft", soft, true);
            var sacks = Add(parent, "CampSacks", soft, true);
            if (sacks != null)
            {
                var weave = new MaterialPropertyBlock();
                weave.SetFloat("_Weave", 1f);
                sacks.SetPropertyBlock(weave);
            }
            Add(parent, "CampStraw", soft, false);
            Add(parent, "Oak", Resources.Load<Material>("Materials/Tree") ?? soft, true);
        }

        static MeshRenderer Add(Transform parent, string name, Material material, bool shadows)
        {
            var mesh = MeshBytes.Load("Models/" + name);
            if (mesh == null) { Debug.LogWarning($"Shear Size: model {name} missing"); return null; }
            if (name == "Oak") Land.Drape(mesh); // it stands out on the pasture
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = material;
            r.shadowCastingMode = shadows ? ShadowCastingMode.On : ShadowCastingMode.Off;
            return r;
        }
    }
}

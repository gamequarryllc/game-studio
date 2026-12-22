using ShearSize.Economy;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// The factory ring (economy spec 2): each building appears on its plot along the
    /// sheep's left side once bought, with its stretch of the mill yard. Models:
    /// tools/blender/buildings.py and yard.py, in world metres.
    /// </summary>
    public sealed class Factory : MonoBehaviour
    {
        public GameState State;

        static readonly (string id, string model)[] Plots =
        {
            ("carding", "Carding"), ("spinning", "Spinning"), ("loom", "Loom"), ("knitting", "Knitting"),
        };

        // Each building's footprint (x, z, half width, half depth) and shadow height, and the mill's
        // chimney last. The ground shades itself from these: the shadow map ends 80 m from the player.
        static readonly Vector4[] Boxes =
        {
            new Vector4(60f, 85f, 9f, 4f), new Vector4(20f, 92f, 11f, 5.5f), new Vector4(-20f, 92f, 14f, 8f),
            new Vector4(-60f, 85f, 15f, 7f), new Vector4(33f, 95f, 1.2f, 1.2f),
        };
        static readonly float[] Heights = { 6.4f, 12.6f, 9.4f, 13.8f, 24f };
        readonly Vector4[] tops = new Vector4[Boxes.Length];

        static readonly World.Solids.Layer[] Layers = { World.Solids.Layer.Carding, World.Solids.Layer.Spinning, World.Solids.Layer.Loom, World.Solids.Layer.Knitting };

        readonly bool[] shown = new bool[Plots.Length];
        readonly GameObject[] standing = new GameObject[Plots.Length];
        Material material;
        MaterialPropertyBlock walls;

        public static Factory Create(Transform parent)
        {
            var go = new GameObject("Factory");
            go.transform.SetParent(parent, false);
            var f = go.AddComponent<Factory>();
            f.material = Resources.Load<Material>("Materials/Prop");
            f.walls = new MaterialPropertyBlock(); f.walls.SetFloat("_Wall", 1f);
            f.ShadeGround();
            return f;
        }

        void Update()
        {
            if (State == null) return;
            for (int i = 0; i < Plots.Length; i++)
            {
                if (shown[i] == State.Owns(Plots[i].id)) continue;
                shown[i] = !shown[i];
                if (!shown[i]) { Clear(i); continue; }
                var mesh = World.MeshBytes.Load("Models/" + Plots[i].model);
                if (mesh == null) continue;
                var go = standing[i] = new GameObject(Plots[i].model);
                go.transform.SetParent(transform, false);
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var r = go.AddComponent<MeshRenderer>();
                r.sharedMaterial = material; r.SetPropertyBlock(walls);
                // The plot's yard (tools/blender/yard.py): track, setts, fence, bales and carts, in
                // world metres like the building. Plain prop material: no wall courses on timber.
                var yard = World.MeshBytes.Load("Models/Yard" + Plots[i].model);
                if (yard != null)
                {
                    var yardGo = new GameObject("Yard" + Plots[i].model);
                    yardGo.transform.SetParent(go.transform, false); // comes and goes with its building
                    yardGo.AddComponent<MeshFilter>().sharedMesh = yard;
                    yardGo.AddComponent<MeshRenderer>().sharedMaterial = material;
                }
                World.Solids.Add(go, Layers[i]);
                tops[i].x = Heights[i];
                if (Plots[i].id == "spinning") tops[4].x = Heights[4];
                ShadeGround();
            }
        }

        /// <summary>The plot is meadow again (a new sheep).</summary>
        void Clear(int i)
        {
            if (standing[i] != null)
            {
                foreach (var f in standing[i].GetComponentsInChildren<MeshFilter>()) Destroy(f.sharedMesh); // the yard's too
                Destroy(standing[i]);
                standing[i] = null;
            }
            World.Solids.Clear(Layers[i]);
            tops[i].x = 0f;
            if (Plots[i].id == "spinning") tops[4].x = 0f;
            ShadeGround();
        }

        public int Count { get { int n = 0; foreach (var g in standing) if (g != null) n++; return n; } }

        void ShadeGround()
        {
            Shader.SetGlobalVectorArray("_YardBox", Boxes);
            Shader.SetGlobalVectorArray("_YardTop", tops); // height 0: not built
        }

        void OnDestroy() => ClearGround();

        /// <summary>Bare meadow again. Edit mode (FeelCapture) does not call OnDestroy.</summary>
        public static void ClearGround() => Shader.SetGlobalVectorArray("_YardTop", new Vector4[Boxes.Length]);
    }
}

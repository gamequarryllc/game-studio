using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>The surface of the brook and the pond. Their beds and banks are part of the land.</summary>
    public static class Waters
    {
        public static void Build(Transform parent)
        {
            var material = Resources.Load<Material>("Materials/Water");
            if (material == null) return;
            var v = new List<Vector3>(); var uv = new List<Vector3>(); var t = new List<int>();
            // The brook: a ribbon a little wider than the water, so the banks cut its edge.
            // uv: metres across, metres along, and how fast it runs.
            const int across = 6; float along = 0f; float lastX = Land.BrookX(-400f);
            int rows = 0;
            for (float z = -400f; z <= 400f; z += Mathf.Abs(z) < 130f ? 2.5f : 8f, rows++)
            {
                float x = Land.BrookX(z);
                if (rows > 0) along += new Vector2(x - lastX, Mathf.Abs(z) < 130f ? 2.5f : 8f).magnitude;
                lastX = x;
                for (int k = 0; k <= across; k++)
                {
                    float a = (k / (float)across - 0.5f) * 9.6f;
                    v.Add(new Vector3(x + a, Land.BrookLevel, z)); uv.Add(new Vector3(a, along, 1f));
                    if (rows == 0 || k == 0) continue;
                    int q = v.Count - 1, p = q - across - 1;
                    t.Add(p - 1); t.Add(q - 1); t.Add(p); t.Add(p); t.Add(q - 1); t.Add(q);
                }
            }
            Surface(parent, "Brook", v, uv, t, material);

            v.Clear(); uv.Clear(); t.Clear();
            v.Add(new Vector3(Land.Pond.x, Land.PondLevel, Land.Pond.y)); uv.Add(Vector3.zero);
            const int sides = 40;
            for (int k = 0; k < sides; k++)
            {
                float a = k * Mathf.PI * 2f / sides;
                var d = new Vector2(Mathf.Cos(a) * Land.PondSize.x, Mathf.Sin(a) * Land.PondSize.y) * 1.17f;
                v.Add(new Vector3(Land.Pond.x + d.x, Land.PondLevel, Land.Pond.y + d.y)); uv.Add(new Vector3(d.x, d.y, 0f));
                t.Add(0); t.Add(1 + (k + 1) % sides); t.Add(1 + k);
            }
            Surface(parent, "Pond", v, uv, t, material);
        }

        static void Surface(Transform parent, string name, List<Vector3> v, List<Vector3> uv, List<int> t, Material material)
        {
            var mesh = new Mesh { name = name };
            mesh.SetVertices(v); mesh.SetUVs(0, uv); mesh.SetTriangles(t, 0); mesh.RecalculateBounds();
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = material; r.shadowCastingMode = ShadowCastingMode.Off;
            r.lightProbeUsage = LightProbeUsage.Off; r.reflectionProbeUsage = ReflectionProbeUsage.Off;
        }
    }
}

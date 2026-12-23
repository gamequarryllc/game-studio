using System;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.World
{
    /// <summary>
    /// A door that is part of a model's own mesh, so that it costs no draw call: the last points of the mesh are
    /// the door (tools/blender/press.py, hang), and turning it writes only those again. The mesh must belong to
    /// whoever makes the door, and be shut when it is made.
    /// </summary>
    public sealed class SwingDoor
    {
        [StructLayout(LayoutKind.Sequential)] struct Point { public Vector3 At, Normal; public Color32 Colour; }

        readonly Mesh mesh; readonly Vector2 hinge; readonly int first; readonly Point[] shut, now;
        /// <summary>Degrees it stands open.</summary>
        public float Angle { get; private set; }

        SwingDoor(Mesh mesh, int points, Vector2 hinge)
        {
            this.mesh = mesh; this.hinge = hinge; first = mesh.vertexCount - points; shut = new Point[points]; now = new Point[points];
            var at = mesh.vertices; var normals = mesh.normals; var colours = mesh.colors32;
            for (int i = 0; i < points; i++) shut[i] = new Point { At = at[first + i], Normal = normals[first + i], Colour = colours[first + i] };
            var box = mesh.bounds; box.Expand(new Vector3(1.4f, 0f, 1.4f)); mesh.bounds = box; // wherever it swings
        }

        /// <summary>The door of this model, or null if it has none: after the mesh its file says how many points, and where the pin stands.</summary>
        public static SwingDoor Of(Mesh mesh, string resource)
        {
            var asset = Resources.Load<TextAsset>(resource); if (mesh == null || asset == null) return null;
            var b = asset.bytes; int o = 8 + BitConverter.ToInt32(b, 0) * 28 + BitConverter.ToInt32(b, 4) * 4;
            if (b.Length < o + 12 || mesh.vertexBufferCount != 1 || mesh.GetVertexBufferStride(0) != 28) return null;
            return new SwingDoor(mesh, BitConverter.ToInt32(b, o), new Vector2(BitConverter.ToSingle(b, o + 4), BitConverter.ToSingle(b, o + 8)));
        }

        public void Turn(float degrees)
        {
            if (Mathf.Approximately(degrees, Angle)) return;
            Angle = degrees; float s = Mathf.Sin(degrees * Mathf.Deg2Rad), c = Mathf.Cos(degrees * Mathf.Deg2Rad);
            for (int i = 0; i < shut.Length; i++)
            {
                var p = shut[i]; float x = p.At.x - hinge.x, z = p.At.z - hinge.y;
                p.At = new Vector3(hinge.x + x * c + z * s, p.At.y, hinge.y + z * c - x * s);
                p.Normal = new Vector3(p.Normal.x * c + p.Normal.z * s, p.Normal.y, p.Normal.z * c - p.Normal.x * s); now[i] = p;
            }
            mesh.SetVertexBufferData(now, 0, first, now.Length, 0, MeshUpdateFlags.DontRecalculateBounds | MeshUpdateFlags.DontValidateIndices);
        }
    }
}

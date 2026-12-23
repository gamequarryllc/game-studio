using System;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// One sheepdog's skin and skeleton (tools/blender/dog.py). Every joint bends only fore and
    /// aft, so a pose is one angle per bone: how far that bone has turned from the standing dog,
    /// in degrees, measured against the dog's body and not its parent. Positive turns a hanging
    /// leg back and a level neck down.
    /// </summary>
    public sealed class DogRig
    {
        public const int Hips = 0, Chest = 1, Neck = 2, Head = 3, Tail = 4, TailEnd = 5, Fore = 6, Hind = 9, OtherSide = 6, Bones = 18;

        /// <summary>The parts every dog shares.</summary>
        public sealed class Shape
        {
            public Mesh Mesh;
            public int[] Parent;
            public Vector3[] Pivot, Tip;

            public static Shape Load()
            {
                var mesh = World.MeshBytes.Load("Models/Dog");
                var asset = Resources.Load<TextAsset>("Models/DogRig");
                if (mesh == null || asset == null) return null;
                var b = asset.bytes; int o = 0;
                int n = BitConverter.ToInt32(b, o); o += 4;
                var s = new Shape { Mesh = mesh, Parent = new int[n], Pivot = new Vector3[n], Tip = new Vector3[n] };
                var bind = new Matrix4x4[n];
                for (int i = 0; i < n; i++, o += 28)
                {
                    s.Parent[i] = BitConverter.ToInt32(b, o);
                    s.Pivot[i] = new Vector3(BitConverter.ToSingle(b, o + 4), BitConverter.ToSingle(b, o + 8), BitConverter.ToSingle(b, o + 12));
                    s.Tip[i] = new Vector3(BitConverter.ToSingle(b, o + 16), BitConverter.ToSingle(b, o + 20), BitConverter.ToSingle(b, o + 24));
                    bind[i] = Matrix4x4.Translate(-s.Pivot[i]);
                }
                int nv = BitConverter.ToInt32(b, o); o += 4;
                if (nv != mesh.vertexCount) { Debug.LogError("Dog.bytes and DogRig.bytes are from different builds"); return null; }
                var weights = new BoneWeight[nv]; var hair = new Vector4[nv]; var rest = new Vector4[nv]; var at = mesh.vertices;
                for (int i = 0; i < nv; i++, o += 12)
                {
                    weights[i] = new BoneWeight
                    {
                        boneIndex0 = b[o], boneIndex1 = b[o + 1], boneIndex2 = b[o + 2], boneIndex3 = b[o + 3],
                        weight0 = b[o + 4] / 255f, weight1 = b[o + 5] / 255f, weight2 = b[o + 6] / 255f, weight3 = b[o + 7] / 255f,
                    };
                    hair[i] = new Vector4((sbyte)b[o + 8] / 127f, (sbyte)b[o + 9] / 127f, (sbyte)b[o + 10] / 127f, 1f);
                    rest[i] = new Vector4(at[i].x, at[i].y, at[i].z, b[o + 11] / 255f);
                }
                mesh.boneWeights = weights; mesh.bindposes = bind; mesh.tangents = hair; mesh.SetUVs(0, rest);
                return s;
            }
        }

        public readonly SkinnedMeshRenderer Renderer;
        readonly Shape shape;
        readonly Transform[] bones;

        public DogRig(Shape shape, Transform root, Material material)
        {
            this.shape = shape;
            bones = new Transform[shape.Parent.Length];
            for (int i = 0; i < bones.Length; i++)
            {
                int up = shape.Parent[i];
                bones[i] = new GameObject("Bone" + i).transform;
                bones[i].SetParent(up < 0 ? root : bones[up], false);
                bones[i].localPosition = up < 0 ? shape.Pivot[i] : shape.Pivot[i] - shape.Pivot[up];
            }
            var go = new GameObject("Coat");
            go.transform.SetParent(root, false);
            Renderer = go.AddComponent<SkinnedMeshRenderer>();
            Renderer.sharedMesh = shape.Mesh; Renderer.bones = bones; Renderer.rootBone = bones[Hips]; Renderer.sharedMaterial = material;
            // Roomy enough for every pose, round the hips.
            Renderer.localBounds = new Bounds(new Vector3(0f, -0.05f, 0.05f), new Vector3(0.6f, 1.3f, 1.7f));
        }

        /// <summary>Hangs a thing from its teeth: it goes where the head goes.</summary>
        public void Hold(Transform t)
        {
            t.SetParent(bones[Head], false);
            t.localPosition = shape.Tip[Head] - shape.Pivot[Head] + new Vector3(0f, -0.050f, -0.030f);
        }

        /// <summary>Bends the dog: an angle for each bone, how far the body has moved, how much the head looks aside, and the tail.</summary>
        public void Pose(float[] angle, Vector3 shift, float look = 0f, float wag = 0f)
        {
            bones[Hips].localPosition = shape.Pivot[Hips] + shift;
            for (int i = 0; i < bones.Length; i++)
            {
                int up = shape.Parent[i];
                bones[i].localRotation = Quaternion.Euler(angle[i] - (up < 0 ? 0f : angle[up]), i == Head ? look : i == Neck ? look * 0.5f : i == Tail ? wag : i == TailEnd ? wag * 0.6f : 0f, 0f);
            }
        }
    }
}

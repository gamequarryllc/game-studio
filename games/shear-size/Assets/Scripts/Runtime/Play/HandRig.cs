using System;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// A farmhand's skin and skeleton (tools/blender/farmhand.py). A pose says where the trunk, the two
    /// grips and the soles are, in the man's own axes (x his right, z ahead); arms and legs find their own
    /// way there, so a hand stays on the shaft and a boot on the ground whatever the rest of him does.
    /// </summary>
    public sealed class HandRig
    {
        public const int Hips = 0, Spine = 1, Chest = 2, Neck = 3, Head = 4, Arm = 5, Leg = 13, Fork = 19, Bones = 20;
        /// <summary>Along the fork from its own origin: the end of the shaft, the middle of the tines, and their tips.</summary>
        public const float Butt = 0.14f, Tines = 1.40f, Tips = 1.545f;
        /// <summary>A foot's own origin is the ground under the ankle; it rolls over the ball and the heel.</summary>
        static readonly Vector3 Ball = new Vector3(0f, 0f, 0.10f), Heel = new Vector3(0f, 0f, -0.05f);
        const float Grip = 0.085f; // from the wrist to the middle of what the hand holds

        public sealed class Shape
        {
            public Mesh Mesh;
            public int[] Parent;
            public Vector3[] Pivot, Tip;

            public static Shape Load()
            {
                var mesh = MeshBytes.Load("Models/Farmhand"); var asset = Resources.Load<TextAsset>("Models/FarmhandRig");
                if (mesh == null || asset == null) return null;
                var b = asset.bytes; int o = 0, n = BitConverter.ToInt32(b, 0); o += 4;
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
                if (nv != mesh.vertexCount) { Debug.LogError("Farmhand.bytes and FarmhandRig.bytes are from different builds"); return null; }
                var weights = new BoneWeight[nv]; var rest = new Vector4[nv]; var at = mesh.vertices; var normals = mesh.normals;
                for (int i = 0; i < nv; i++, o += 8)
                {
                    weights[i] = new BoneWeight
                    {
                        boneIndex0 = b[o], boneIndex1 = b[o + 1], boneIndex2 = b[o + 2], boneIndex3 = b[o + 3],
                        weight0 = b[o + 4] / 255f, weight1 = b[o + 5] / 255f, weight2 = b[o + 6] / 255f, weight3 = b[o + 7] / 255f,
                    };
                    rest[i] = new Vector4(at[i].x, at[i].y, at[i].z, normals[i].magnitude); normals[i] = normals[i].normalized; // its length is the shade
                }
                mesh.normals = normals; mesh.boneWeights = weights; mesh.bindposes = bind; mesh.SetUVs(0, rest);
                return s;
            }
        }

        public struct Pose
        {
            public Vector3 Shift, Hip, Waist, Ribs, Look;            // how far the hips have moved; the rest are degrees (nod, turn, tilt), each on top of the one below
            public Vector3 GripR, BarR, GripL, BarL;                 // where each hand is, and which way what it holds runs, thumb end first
            public Vector3 ForkAt, ForkAlong; public float ForkRoll; // its origin and which way the tines are

            public static Pose Mix(in Pose a, in Pose b, float t) => new Pose
            {
                Shift = Vector3.Lerp(a.Shift, b.Shift, t), Hip = Vector3.Lerp(a.Hip, b.Hip, t), Waist = Vector3.Lerp(a.Waist, b.Waist, t), Ribs = Vector3.Lerp(a.Ribs, b.Ribs, t), Look = Vector3.Lerp(a.Look, b.Look, t),
                GripR = Vector3.Lerp(a.GripR, b.GripR, t), BarR = Vector3.Slerp(a.BarR, b.BarR, t), GripL = Vector3.Lerp(a.GripL, b.GripL, t), BarL = Vector3.Slerp(a.BarL, b.BarL, t),
                ForkAt = Vector3.Lerp(a.ForkAt, b.ForkAt, t), ForkAlong = Vector3.Slerp(a.ForkAlong, b.ForkAlong, t), ForkRoll = Mathf.Lerp(a.ForkRoll, b.ForkRoll, t),
            };
        }

        /// <summary>A sole in the man's own axes: the ground under the ankle, the way it points, and the heel's (+) or the toe's (-) lift in degrees.</summary>
        public struct Sole { public Vector3 At; public float Yaw, Roll; }

        public readonly SkinnedMeshRenderer Renderer;
        readonly Shape shape;
        readonly Transform[] bones;
        readonly Vector3[] at = new Vector3[Bones]; readonly Quaternion[] turn = new Quaternion[Bones];

        public HandRig(Shape shape, Transform root, Material material)
        {
            this.shape = shape; bones = new Transform[Bones];
            for (int i = 0; i < Bones; i++) { bones[i] = new GameObject("Bone" + i).transform; bones[i].SetParent(root, false); bones[i].localPosition = shape.Pivot[i]; turn[i] = Quaternion.identity; }
            var go = new GameObject("Man"); go.transform.SetParent(root, false);
            Renderer = go.AddComponent<SkinnedMeshRenderer>();
            Renderer.sharedMesh = shape.Mesh; Renderer.bones = bones; Renderer.rootBone = root; Renderer.sharedMaterial = material;
            Renderer.quality = SkinQuality.Bone4; Renderer.skinnedMotionVectors = false;
            Renderer.localBounds = new Bounds(new Vector3(0f, 1.1f, 0f), new Vector3(3.6f, 3.2f, 3.6f)); // room for the fork, whichever way it points
        }

        /// <summary>From the hip joint to the ankle with the knee straight.</summary>
        public float LegLength => (shape.Tip[Leg] - shape.Pivot[Leg]).magnitude + (shape.Tip[Leg + 1] - shape.Pivot[Leg + 1]).magnitude;
        public Vector3 GripAt(int side) { int k = Arm + side * 4 + 3; return at[k] + turn[k] * new Vector3(0f, -Grip, 0f); }
        /// <summary>The ball of a foot: what stays put while the heel comes up.</summary>
        public Vector3 BallAt(int side) { int k = Leg + side * 3 + 2; return at[k] + turn[k] * (Ball - new Vector3(0f, shape.Pivot[k].y, shape.Pivot[k].z)); }
        public Vector3 KneeAt(int side) => at[Leg + side * 3 + 1];
        public void ShowFork(bool on) => bones[Fork].localScale = on ? Vector3.one : Vector3.zero;

        void Set(int i, Vector3 p, Quaternion q) { at[i] = p; turn[i] = q; bones[i].SetLocalPositionAndRotation(p, q); }
        void Follow(int i, Vector3 bend) { int up = shape.Parent[i]; Set(i, at[up] + turn[up] * (shape.Pivot[i] - shape.Pivot[up]), turn[up] * Quaternion.Euler(bend)); }

        /// <summary>The turn that lays a bone, standing the way it was made, along `to`, its front toward `front`.</summary>
        Quaternion Lay(int i, Vector3 to, Vector3 front) =>
            Quaternion.LookRotation(to, front) * Quaternion.Inverse(Quaternion.LookRotation(shape.Tip[i] - shape.Pivot[i], Vector3.forward));

        /// <summary>The middle joint of two bones of these lengths between two points, bent toward `pole`. Out of reach they lie straight.</summary>
        static Vector3 Joint(Vector3 a, ref Vector3 b, float la, float lb, Vector3 pole)
        {
            var d = b - a; float l = Mathf.Max(1e-4f, d.magnitude); d /= l;
            float most = (la + lb) * 0.9985f, least = Mathf.Abs(la - lb) + 0.02f;
            if (l > most || l < least) { l = Mathf.Clamp(l, least, most); b = a + d * l; }
            float x = (la * la - lb * lb + l * l) / (2f * l), h = Mathf.Sqrt(Mathf.Max(0f, la * la - x * x));
            return a + d * x + Vector3.ProjectOnPlane(pole, d).normalized * h;
        }

        public void Set(in Pose p, in Sole right, in Sole left)
        {
            Set(Hips, shape.Pivot[Hips] + p.Shift, Quaternion.Euler(p.Hip));
            Follow(Spine, p.Waist); Follow(Chest, p.Ribs);
            Follow(Neck, p.Look * 0.4f); Follow(Head, p.Look * 0.6f);
            LegTo(0, right); LegTo(1, left);
            ArmTo(0, p.GripR, p.BarR); ArmTo(1, p.GripL, p.BarL);
            var along = p.ForkAlong.sqrMagnitude > 1e-6f ? p.ForkAlong.normalized : Vector3.forward;
            var up = Mathf.Abs(along.y) > 0.98f ? Vector3.forward : Vector3.up;
            Set(Fork, p.ForkAt, Quaternion.LookRotation(along, up) * Quaternion.Euler(0f, 0f, p.ForkRoll));
        }

        void LegTo(int side, in Sole sole)
        {
            int k = Leg + side * 3; float la = (shape.Tip[k] - shape.Pivot[k]).magnitude, lb = (shape.Tip[k + 1] - shape.Pivot[k + 1]).magnitude;
            var yaw = Quaternion.Euler(0f, sole.Yaw, 0f); var ankle = new Vector3(0f, shape.Pivot[k + 2].y, shape.Pivot[k + 2].z);
            Vector3 hip = at[Hips] + turn[Hips] * (shape.Pivot[k] - shape.Pivot[Hips]), to; float roll = sole.Roll; Quaternion foot;
            // The heel comes up as far as the leg needs to reach.
            for (;; roll += 4f)
            {
                foot = yaw * Quaternion.Euler(roll, 0f, 0f); var about = roll > 0f ? Ball : Heel;
                to = sole.At + yaw * about + foot * (ankle - about);
                if (roll >= 60f || (to - hip).sqrMagnitude < (la + lb) * (la + lb) * 0.996f) break;
            }
            var ahead = yaw * Vector3.forward + turn[Hips] * Vector3.forward * 0.6f;
            var knee = Joint(hip, ref to, la, lb, ahead);
            Set(k, hip, Lay(k, knee - hip, ahead)); Set(k + 1, knee, Lay(k + 1, to - knee, ahead)); Set(k + 2, to, foot);
        }

        void ArmTo(int side, Vector3 grip, Vector3 bar)
        {
            int k = Arm + side * 4; float s = side == 0 ? 1f : -1f, la = (shape.Tip[k + 1] - shape.Pivot[k + 1]).magnitude, lb = (shape.Tip[k + 2] - shape.Pivot[k + 2]).magnitude;
            // The shoulder goes a little with the arm.
            var root = at[Chest] + turn[Chest] * (shape.Pivot[k] - shape.Pivot[Chest]); var rest = turn[Chest] * (shape.Tip[k] - shape.Pivot[k]);
            var want = grip - root; float far = Mathf.Clamp01((want.magnitude - 0.35f) / 0.4f);
            var clav = Quaternion.Slerp(Quaternion.identity, Quaternion.FromToRotation(rest, want), 0.10f + 0.16f * far) * turn[Chest];
            Set(k, root, clav);
            var shoulder = root + clav * (shape.Tip[k] - shape.Pivot[k]);
            bar = bar.sqrMagnitude > 1e-6f ? bar.normalized : Vector3.forward;
            var pole = turn[Chest] * new Vector3(0.55f * s, -0.75f, -0.55f);
            // The hand points back up the arm, square to what it holds: twice round is close enough.
            var up = Vector3.ProjectOnPlane(shoulder - grip, bar).normalized; Vector3 elbow = shoulder, wrist = grip;
            for (int i = 0; i < 2; i++)
            {
                wrist = grip + up * Grip; elbow = Joint(shoulder, ref wrist, la, lb, pole);
                var back = Vector3.ProjectOnPlane(elbow - grip, bar); if (back.sqrMagnitude > 1e-6f) up = back.normalized;
            }
            wrist = grip + up * Grip; elbow = Joint(shoulder, ref wrist, la, lb, pole);
            var hinge = Vector3.Cross(wrist - elbow, elbow - shoulder); if (hinge.sqrMagnitude < 1e-8f) hinge = turn[Chest] * Vector3.right;
            Set(k + 1, shoulder, Lay(k + 1, elbow - shoulder, Vector3.Cross(elbow - shoulder, -hinge)));
            Set(k + 2, elbow, Lay(k + 2, wrist - elbow, Vector3.Cross(wrist - elbow, -hinge)));
            Set(k + 3, wrist, Quaternion.LookRotation(bar, up));
        }
    }
}

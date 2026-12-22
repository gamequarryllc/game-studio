using System;
using UnityEngine;

namespace ShearSize.World
{
    /// <summary>
    /// One ewe's skin and skeleton (tools/blender/flocksheep.py). All angles are degrees from the
    /// standing ewe, measured against her body and not the parent bone; positive turns a hanging leg
    /// back and a level neck down. Legs are given the spot their toe stands on and solve themselves.
    /// </summary>
    public sealed class EweRig
    {
        public const int Body = 0, Neck = 1, Crest = 2, Head = 3, Jaw = 4, EarR = 5, EarL = 6, Tail = 7, Legs = 8, Bones = 24;
        /// <summary>The order of the legs: right fore, left fore, right hind, left hind.</summary>
        public const int RF = 0, LF = 1, RH = 2, LH = 3;

        /// <summary>The parts every ewe shares.</summary>
        public sealed class Shape
        {
            public Mesh Near, Far;
            public int[] Parent;
            public Vector3[] Pivot, Tip;

            public static Shape Load()
            {
                var asset = Resources.Load<TextAsset>("Models/EweRig");
                var s = new Shape { Near = MeshBytes.Load("Models/Ewe"), Far = MeshBytes.Load("Models/EweFar") };
                if (asset == null || s.Near == null || s.Far == null) return null;
                var b = asset.bytes; int o = 0;
                int n = BitConverter.ToInt32(b, o); o += 4;
                s.Parent = new int[n]; s.Pivot = new Vector3[n]; s.Tip = new Vector3[n];
                var bind = new Matrix4x4[n];
                for (int i = 0; i < n; i++, o += 28)
                {
                    s.Parent[i] = BitConverter.ToInt32(b, o);
                    s.Pivot[i] = new Vector3(BitConverter.ToSingle(b, o + 4), BitConverter.ToSingle(b, o + 8), BitConverter.ToSingle(b, o + 12));
                    s.Tip[i] = new Vector3(BitConverter.ToSingle(b, o + 16), BitConverter.ToSingle(b, o + 20), BitConverter.ToSingle(b, o + 24));
                    bind[i] = Matrix4x4.Translate(-s.Pivot[i]);
                }
                foreach (var mesh in new[] { s.Near, s.Far })
                {
                    int nv = BitConverter.ToInt32(b, o); o += 4;
                    if (nv != mesh.vertexCount) { Debug.LogError(mesh.name + ".bytes and EweRig.bytes are from different builds"); return null; }
                    var weights = new BoneWeight[nv]; var rest = new Vector4[nv]; var at = mesh.vertices;
                    for (int i = 0; i < nv; i++, o += 9)
                    {
                        weights[i] = new BoneWeight
                        {
                            boneIndex0 = b[o], boneIndex1 = b[o + 1], boneIndex2 = b[o + 2], boneIndex3 = b[o + 3],
                            weight0 = b[o + 4] / 255f, weight1 = b[o + 5] / 255f, weight2 = b[o + 6] / 255f, weight3 = b[o + 7] / 255f,
                        };
                        rest[i] = new Vector4(at[i].x, at[i].y, at[i].z, b[o + 8] / 255f); // the wool's pattern stays put as she bends
                    }
                    mesh.boneWeights = weights; mesh.bindposes = bind; mesh.SetUVs(0, rest); mesh.SetUVs(1, mesh.normals);
                }
                return s;
            }
        }

        public readonly SkinnedMeshRenderer NearSkin, MidSkin, FarSkin;
        readonly Shape shape;
        readonly Transform[] bones;
        readonly Quaternion[] turn = new Quaternion[Bones]; // each bone against the body
        readonly Leg[] legs = new Leg[4];

        /// <summary>The bones of a leg from the joint in the wool down, fore and aft (x) and up (y).</summary>
        struct Leg
        {
            public Vector2 A, B, C, Foot; // the three long bones, and from the toe up to the fetlock
            public Vector3 Pivot;
            public float Reach;
        }

        public EweRig(Shape shape, Transform root, Material material, Material plain)
        {
            this.shape = shape;
            bones = new Transform[Bones];
            for (int i = 0; i < Bones; i++)
            {
                int up = shape.Parent[i];
                bones[i] = new GameObject("Bone" + i).transform;
                bones[i].SetParent(up < 0 ? root : bones[up], false);
                bones[i].localPosition = up < 0 ? shape.Pivot[i] : shape.Pivot[i] - shape.Pivot[up];
            }
            Vector2 Flat(Vector3 v) => new Vector2(v.z, v.y);
            for (int l = 0; l < 4; l++)
            {
                int k = Legs + l * 4;
                var leg = new Leg
                {
                    A = Flat(shape.Tip[k] - shape.Pivot[k]), B = Flat(shape.Tip[k + 1] - shape.Pivot[k + 1]), C = Flat(shape.Tip[k + 2] - shape.Pivot[k + 2]),
                    Foot = Flat(shape.Pivot[k + 3] - shape.Tip[k + 3]), Pivot = shape.Pivot[k],
                };
                leg.Reach = l < RH ? leg.A.magnitude + (leg.B + leg.C).magnitude : (leg.A + leg.C).magnitude + leg.B.magnitude;
                legs[l] = leg;
            }
            NearSkin = Skin("Near", shape.Near, root, material); MidSkin = Skin("Mid", shape.Near, root, plain); FarSkin = Skin("Far", shape.Far, root, plain);
        }

        SkinnedMeshRenderer Skin(string name, Mesh mesh, Transform root, Material material)
        {
            var go = new GameObject(name);
            go.transform.SetParent(root, false);
            var r = go.AddComponent<SkinnedMeshRenderer>();
            r.sharedMesh = mesh; r.bones = bones; r.rootBone = bones[Body]; r.sharedMaterial = material;
            r.quality = SkinQuality.Bone4; r.skinnedMotionVectors = false;
            r.localBounds = new Bounds(new Vector3(0f, -0.12f, 0.08f), new Vector3(1.2f, 1.2f, 1.9f)); // room for every pose, round the middle of her
            return r;
        }

        /// <summary>Where the toe of a leg stands under a ewe at rest.</summary>
        public Vector3 Rest(int leg) => shape.Tip[Legs + leg * 4 + 3];
        public Vector3 Toe(int leg) { int k = Legs + leg * 4 + 3; return bones[k].TransformPoint(shape.Tip[k] - shape.Pivot[k]); }
        public Vector3 Muzzle => bones[Head].TransformPoint(shape.Tip[Head] - shape.Pivot[Head]);

        // ---- turning in the flat of fore, aft and up ----

        static Vector2 Turn(Vector2 v, float degrees)
        {
            float s = Mathf.Sin(degrees * Mathf.Deg2Rad), c = Mathf.Cos(degrees * Mathf.Deg2Rad);
            return new Vector2(v.x * c + v.y * s, v.y * c - v.x * s);
        }
        /// <summary>How far back of straight down a bone points.</summary>
        static float Back(Vector2 v) => Mathf.Atan2(-v.x, -v.y) * Mathf.Rad2Deg;

        // ---- the pose ----

        /// <summary>Moves and tilts the trunk. Everything after is against it.</summary>
        public void SetBody(Vector3 shift, float pitch, float roll)
        {
            bones[Body].localPosition = shape.Pivot[Body] + shift;
            bones[Body].localRotation = Quaternion.Euler(pitch, 0f, roll);
            turn[Body] = Quaternion.identity;
        }

        void Set(int bone, Quaternion against)
        {
            turn[bone] = against;
            bones[bone].localRotation = Quaternion.Inverse(turn[shape.Parent[bone]]) * against;
        }

        public void SetHead(float neck, float crest, float head, float look, float jaw, float earR, float earL, float tail)
        {
            Set(Neck, Quaternion.Euler(neck, look * 0.3f, 0f));
            Set(Crest, Quaternion.Euler(crest, look * 0.62f, 0f));
            Set(Head, Quaternion.Euler(head, look, 0f));
            bones[Jaw].localRotation = Quaternion.Euler(jaw, 0f, 0f);
            // Ears: forward when she listens (positive), flicked back and down.
            bones[EarR].localRotation = Quaternion.Euler(0f, -earR, Mathf.Min(0f, earR) * 0.5f);
            bones[EarL].localRotation = Quaternion.Euler(0f, earL, Mathf.Max(0f, -earL) * 0.5f);
            bones[Tail].localRotation = Quaternion.Euler(Mathf.Abs(tail) * 0.25f, 0f, tail);
        }

        /// <summary>
        /// How high the muzzle is above her standing ground with the neck bent so far (against the body),
        /// and how fast it rises with more bend. The crest bends more than the root of the neck.
        /// </summary>
        public float MuzzleHeight(float bend, float head, float bodyPitch, out float perDegree)
        {
            Vector2 a = Side(Crest) - Side(Neck), b = Side(Head) - Side(Crest), c = new Vector2(shape.Tip[Head].z, shape.Tip[Head].y) - Side(Head), n = Side(Neck) - Side(Body);
            a = Turn(a, bend * NeckShare + bodyPitch); b = Turn(b, bend * CrestShare + bodyPitch); c = Turn(c, head + bodyPitch); n = Turn(n, bodyPitch);
            perDegree = -(a.x * NeckShare + b.x * CrestShare) * Mathf.Deg2Rad;
            return shape.Pivot[Body].y + n.y + a.y + b.y + c.y;
        }
        public const float NeckShare = 0.86f, CrestShare = 1.16f;
        Vector2 Side(int bone) => new Vector2(shape.Pivot[bone].z, shape.Pivot[bone].y);

        /// <summary>From the toe to the fetlock, in the body's frame.</summary>
        Vector3 Fetlock(int l, Vector3 toe, float pitch, Quaternion heading) { var f = Turn(legs[l].Foot, pitch); return toe + heading * new Vector3(0f, f.y, f.x); }

        // The shoulder blade glides over the ribs, which gives a fore leg much of its stride.
        Vector3 Hip(int l, Vector3 fetlock)
        {
            var p = legs[l].Pivot;
            if (l < RH) p.z += Mathf.Clamp(0.32f * (fetlock.z - shape.Pivot[Legs + l * 4 + 3].z), -0.085f, 0.085f);
            return p;
        }

        /// <summary>How far the trunk must sink for this foot to reach the ground, metres.</summary>
        public float Short(int l, Vector3 toe, float pitch, Quaternion heading)
        {
            var f = Fetlock(l, toe, pitch, heading); var d = f - Hip(l, f); float far = d.magnitude - legs[l].Reach * 0.992f;
            return far > 0f ? far * d.magnitude / Mathf.Max(0.2f, -d.y) : 0f;
        }

        /// <summary>
        /// Puts a toe on its spot (in the trunk's frame, measured from the ewe's origin). `pitch` tips the foot
        /// up on its toe; `fold` bends the knee as the leg swings. In stance the knee is locked and only the
        /// elbow gives; a hind leg folds stifle and hock together, as its tendons make it.
        /// </summary>
        public void SetLeg(int l, Vector3 toe, float pitch, float fold, Quaternion heading)
        {
            int k = Legs + l * 4; var leg = legs[l];
            var f = Fetlock(l, toe, pitch, heading); var hip = Hip(l, f); var d = f - hip;
            float aside = Mathf.Atan2(d.x, -d.y) * Mathf.Rad2Deg; var t = new Vector2(d.z, -Mathf.Sqrt(d.x * d.x + d.y * d.y));
            var side = Quaternion.Euler(0f, 0f, aside);
            bool fore = l < RH;
            Vector2 first = fore ? leg.A : leg.A + leg.C, second = fore ? leg.B + Turn(leg.C, fold) : leg.B;
            float a = first.magnitude, b = second.magnitude, r = Mathf.Clamp(t.magnitude, Mathf.Abs(a - b) + 0.004f, a + b - 0.0005f);
            t *= r / t.magnitude;
            float open = Mathf.Acos(Mathf.Clamp((a * a + r * r - b * b) / (2f * a * r), -1f, 1f)) * Mathf.Rad2Deg;
            float one = Back(t) + (fore ? open : -open) - Back(first); // elbows point back, stifles forward
            float two = Back(t - Turn(first, one)) - Back(second);
            bones[k].localPosition = hip - shape.Pivot[Body];
            Set(k, side * Quaternion.Euler(one, 0f, 0f));
            Set(k + 1, side * Quaternion.Euler(two, 0f, 0f));
            Set(k + 2, side * Quaternion.Euler(fore ? two + fold : one, 0f, 0f));
            Set(k + 3, heading * Quaternion.Euler(pitch, 0f, 0f));
        }
    }
}

using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// The tool in view, held in a gloved right hand (hand tools only; feel spec 4 had no
    /// hands, and the tools seemed to float). Procedural animation: blades close in
    /// 60 ms, hold 40 ms, reopen in 180 ms; the tool lunges 3 cm toward the cut and
    /// kicks 0.4° on close; it sways after look changes and lowers when nothing is in reach.
    /// Models: tools/blender/tools.py (two halves per tool, pivot at the origin) and
    /// tools/blender/hand.py (the glove, posed per tool in that tool's own space); the
    /// primitive scissors remain only as a fallback if a model is missing.
    /// </summary>
    public sealed class ToolView : MonoBehaviour
    {
        static readonly Vector3 Rest = new Vector3(0.12f, -0.10f, 0.30f);
        public Cutter Cutter;
        public bool InReach;
        int shownTool = -1;

        Transform pivot, bladeA, bladeB;
        float snipT = -1f, lower, swayYaw, swayPitch, swayVelYaw, swayVelPitch;
        Quaternion lastCamRot;
        bool appliedThisSnip;

        public static ToolView Create(Transform camera, Material steel)
        {
            var root = new GameObject("ToolView").transform;
            root.SetParent(camera, false);
            var v = root.gameObject.AddComponent<ToolView>();
            v.pivot = new GameObject("Scissors").transform;
            v.pivot.SetParent(root, false);
            v.pivot.localRotation = Quaternion.Euler(-12f, -48f, 62f);
            v.pivot.localScale = Vector3.one * 1.5f;
            var toolMat = Resources.Load<Material>("Materials/Tool");
            var gloveMat = Resources.Load<Material>("Materials/Glove");
            if (gloveMat == null)
            {
                // Project setup makes the material; a project set up before the glove existed still gets one.
                var gloveShader = Resources.Load<Shader>("Shaders/Glove");
                if (gloveShader != null) gloveMat = new Material(gloveShader);
            }
            for (int i = 0; i < Models.Length; i++)
            {
                var mat = toolMat;
                if (i >= HandTools && toolMat != null)
                {
                    // The vehicles live outdoors: the same enamel and steel, worn and muddy.
                    mat = new Material(toolMat) { name = "ToolUsed", hideFlags = HideFlags.DontSave };
                    mat.SetFloat("_Used", 1f); mat.SetFloat("_Ground", Ground[i - HandTools]);
                }
                var a = Load(Models[i] + "A", mat); var b = Load(Models[i] + "B", mat);
                if (a == null || b == null) { v.halves = null; break; }
                var holder = new GameObject(Models[i]).transform;
                holder.SetParent(v.pivot, false);
                holder.localScale = Vector3.one * Display[i];
                if (Models[i] == "Clippers")
                {
                    // The handpiece runs from the hand (bottom right, out of view) forward and a
                    // little up and in to the comb near the reticle, like holding it at the wool.
                    var inv = Quaternion.Inverse(v.pivot.localRotation);
                    holder.localRotation = inv * Quaternion.Euler(-28f, -22f, 0f);
                    // A little higher than before the glove, so the hand on the body shows.
                    holder.localPosition = inv * new Vector3(-0.045f, -0.02f, 0.085f);
                }
                else if (Models[i] == "Trimmer")
                {
                    // Held at the hip: the bar runs from the bottom right in toward the reticle.
                    var inv = Quaternion.Inverse(v.pivot.localRotation);
                    holder.localRotation = inv * Quaternion.Euler(-6f, -10f, 0f);
                    holder.localPosition = inv * new Vector3(0.03f, -0.13f, 0.16f);
                }
                else holder.localPosition = Quaternion.Inverse(v.pivot.localRotation) * Hand[i];
                if (i < HandTools) holder.localPosition += Quaternion.Inverse(v.pivot.localRotation) * HandLift;
                if (HandTurn[i] != 0f) holder.localRotation = Quaternion.Inverse(v.pivot.localRotation) * Quaternion.Euler(0f, 0f, HandTurn[i]) * v.pivot.localRotation;
                b.localPosition = BPart[i];
                a.SetParent(holder, false); b.SetParent(holder, false);
                if (Models[i] == "Combine") HeaderRide.Attach(holder, b, part => Load(part, mat));
                if (i < HandTools && gloveMat != null)
                {
                    // The glove is modelled in the tool's own space with the blades open, so it
                    // hangs on the holder with no offset and shows and hides with the tool.
                    v.hand[i] = LoadHand(Models[i], gloveMat, holder);
                }
                holder.gameObject.SetActive(false);
                v.halves[i] = (holder, a, b);
            }
            if (v.halves == null)
            {
                v.bladeA = Half(v.pivot, steel, 1f);
                v.bladeB = Half(v.pivot, steel, -1f);
                var screw = Part(PrimitiveType.Cylinder, v.pivot, steel, Vector3.zero, new Vector3(0.008f, 0.004f, 0.008f));
                screw.localRotation = Quaternion.Euler(90f, 0f, 0f);
            }
            else v.ShowTool(0);
            v.lastCamRot = camera.rotation;
            v.Open(1f);
            v.Fit(Rest);
            return v;
        }

        // One half: a curved blade forward of the screw, a ring behind it. Nail scissors are ~9 cm long.
        static Transform Half(Transform parent, Material steel, float side)
        {
            var half = new GameObject(side > 0 ? "BladeA" : "BladeB").transform;
            half.SetParent(parent, false);
            var blade = Part(PrimitiveType.Cube, half, steel, new Vector3(0f, 0f, 0.022f), new Vector3(0.006f, 0.0018f, 0.045f));
            blade.localRotation = Quaternion.Euler(0f, side * 2f, 0f);
            var tip = Part(PrimitiveType.Cube, half, steel, new Vector3(side * 0.002f, 0f, 0.048f), new Vector3(0.004f, 0.0016f, 0.012f));
            tip.localRotation = Quaternion.Euler(0f, side * 14f, 0f);
            var shank = Part(PrimitiveType.Cube, half, steel, new Vector3(side * 0.006f, 0f, -0.014f), new Vector3(0.004f, 0.003f, 0.024f));
            shank.localRotation = Quaternion.Euler(0f, side * -18f, 0f);
            var ring = Part(PrimitiveType.Cylinder, half, steel, new Vector3(side * 0.016f, 0f, -0.034f), new Vector3(0.022f, 0.0015f, 0.018f));
            ring.localRotation = Quaternion.Euler(90f, 0f, 0f);
            return half;
        }

        static readonly string[] Models = { "Nail", "Kitchen", "Shears", "Clippers", "Trimmer", "Mower", "RideOn", "Combine" };
        // Critique v1, P7: a hand tool shows whole and takes about 20-25% of the screen height.
        static readonly float[] Display = { 0.84f, 0.76f, 0.56f, 0.65f, 0.5f, 1f, 1f, 1f };
        // Critique v4, 6: hand tools sit up and in from the corner so the glove clears the tool chip and bag bar.
        static readonly Vector3 HandLift = new Vector3(-0.028f, 0.022f, 0f);
        // Degrees about the line of sight: the scissors' wrist comes up from the bottom edge, between the bag bar and the tool chip.
        static readonly float[] HandTurn = { -48f, -16f, 0f, 0f, 0f, 0f, 0f, 0f };
        // Where a scissor-type tool's pivot sits relative to Rest, in camera space.
        static readonly Vector3[] Hand = { new Vector3(0f, 0.005f, 0f), Vector3.zero, new Vector3(0.058f, -0.015f, 0f), Vector3.zero, Vector3.zero,
            Vector3.zero, Vector3.zero, Vector3.zero };
        // Where each moving part sits in its model (Unity axes): the mower's flywheel on top of the
        // engine, the ride-on's steering wheel in front of the seat, the combine's reel over the header.
        static readonly Vector3[] BPart = { Vector3.zero, Vector3.zero, Vector3.zero, Vector3.zero, Vector3.zero,
            new Vector3(0f, -0.57f, 1.25f), new Vector3(0f, 0.16f, 0.62f), new Vector3(0f, -2.2f, 4.6f) };
        // The ride-on's steering column runs forward and down from the wheel at this angle.
        const float WheelTilt = 55f;
        // Vehicles are modelled around the eye; this is where that origin sits relative to the camera.
        static readonly Vector3[] Seat = { Vector3.zero, Vector3.zero, Vector3.zero, Vector3.zero, Vector3.zero,
            new Vector3(0f, -0.62f, 0.32f), new Vector3(0f, -0.62f, -0.1f), new Vector3(0f, 0.2f, 0f) };
        // The ground in each vehicle's model (tools.py), for the mud.
        static readonly float[] Ground = { -1.03f, -1.03f, -2.8f };
        // The gloved hand, tools 0-4 (tools/blender/hand.py). The scissors and shears have a
        // second shape with the blades shut, blended in as they close, so the leather bends.
        const int HandTools = 5;
        const float OpenAngle = 14f; // each half swings this far; 28° between the blades
        readonly SkinnedMeshRenderer[] hand = new SkinnedMeshRenderer[HandTools];
        (Transform holder, Transform a, Transform b)[] halves = new (Transform, Transform, Transform)[Models.Length];
        /// <summary>The tool in view now.</summary>
        public int Held => shownTool;

        /// <summary>From a part's own space to the eye's, as it is held at rest; a vehicle's as on level ground, whether shown or not.</summary>
        public Matrix4x4 FromEye(Transform part)
        {
            for (int i = HandTools; halves != null && i < halves.Length; i++)
                if (part.IsChildOf(halves[i].holder)) return Matrix4x4.Translate(Seat[i]) * halves[i].holder.worldToLocalMatrix * part.localToWorldMatrix;
            return transform.parent.worldToLocalMatrix * part.localToWorldMatrix;
        }

        int Shown => halves == null ? -1 : Mathf.Clamp(shownTool, 0, halves.Length - 1);
        bool Clippers => halves != null && (Shown == 3 || Shown == 4);
        bool Vehicle => halves != null && Shown >= 5;
        float buzzT, spin, steer;

        static Transform Load(string name, Material m)
        {
            var mesh = ShearSize.World.MeshBytes.Load("Models/" + name);
            if (mesh == null || m == null) return null;
            var go = new GameObject(name);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            var r = go.AddComponent<MeshRenderer>();
            r.sharedMaterial = m;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return go.transform;
        }

        /// <summary>The glove on a tool. Returns its renderer only where the fingers work the blades.</summary>
        static SkinnedMeshRenderer LoadHand(string tool, Material m, Transform holder)
        {
            var part = Load("Hand" + tool, m);
            if (part == null) return null;
            part.SetParent(holder, false);
            var shut = ShearSize.World.MeshBytes.Load("Models/Hand" + tool + "Shut");
            var mesh = part.GetComponent<MeshFilter>().sharedMesh;
            if (shut == null || shut.vertexCount != mesh.vertexCount) return null;
            Vector3[] from = mesh.vertices, to = shut.vertices;
            for (int i = 0; i < to.Length; i++) to[i] -= from[i];
            mesh.AddBlendShapeFrame("Shut", 100f, to, null, null);
            Object.DestroyImmediate(shut);
            Object.DestroyImmediate(part.GetComponent<MeshRenderer>());
            Object.DestroyImmediate(part.GetComponent<MeshFilter>());
            var r = part.gameObject.AddComponent<SkinnedMeshRenderer>();
            r.sharedMesh = mesh;
            r.sharedMaterial = m;
            r.localBounds = mesh.bounds;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return r;
        }

        public void ShowTool(int index)
        {
            shownTool = index;
            if (halves == null) { pivot.localScale = Vector3.one * (index == 0 ? 1.5f : index == 1 ? 2.3f : 3.0f); return; }
            int k = Mathf.Clamp(index, 0, halves.Length - 1);
            for (int i = 0; i < halves.Length; i++) halves[i].holder.gameObject.SetActive(i == k);
            bladeA = halves[k].a; bladeB = halves[k].b;
            pivot.localScale = Vector3.one;
        }

        static Transform Part(PrimitiveType type, Transform parent, Material m, Vector3 pos, Vector3 scale)
        {
            var go = GameObject.CreatePrimitive(type);
            Object.DestroyImmediate(go.GetComponent<Collider>());
            go.transform.SetParent(parent, false);
            go.transform.localPosition = pos;
            go.transform.localScale = scale;
            var r = go.GetComponent<Renderer>();
            r.sharedMaterial = m;
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            return go.transform;
        }

        /// <summary>Sets the blades by hand, 1 open to 0 shut, for a still picture.</summary>
        public void Pose(float amount) { Open(amount); Fit(Rest); }

        void Open(float amount)
        {
            if (Clippers || Vehicle) return;
            float a = OpenAngle * amount; // 28° between the blades when fully open
            bladeA.localRotation = Quaternion.Euler(0f, a, 0f);
            bladeB.localRotation = Quaternion.Euler(0f, -a, 0f);
            int k = Shown;
            if (k >= 0 && k < HandTools && hand[k] != null) hand[k].SetBlendShapeWeight(0, 100f * (1f - amount));
        }

        /// <summary>Starts a snip; the cut lands when the blades close.</summary>
        public void Snip()
        {
            if (snipT >= 0f && snipT < 0.1f) return;
            snipT = 0f;
            appliedThisSnip = false;
        }

        void LateUpdate()
        {
            float dt = Time.deltaTime;
            var cam = transform.parent;
            if (Cutter != null && Cutter.ToolIndex != shownTool)
            {
                ShowTool(Cutter.ToolIndex);
            }

            // Snip timeline.
            float open = 1f, lunge = 0f, kick = 0f;
            if (snipT >= 0f)
            {
                snipT += dt;
                if (snipT < 0.06f) { float t = snipT / 0.06f; open = 1f - t * t; }
                else if (snipT < 0.10f) { open = 0f; }
                else if (snipT < 0.28f) { open = (snipT - 0.10f) / 0.18f; }
                else snipT = -1f;
                if (snipT >= 0.06f && !appliedThisSnip) { appliedThisSnip = true; Cutter?.ApplySnip(); }
                float k = snipT >= 0.06f ? Mathf.Clamp01(1f - (snipT - 0.06f) / 0.08f) : snipT / 0.06f;
                lunge = 0.03f * Mathf.Max(0f, k);
                kick = 0.4f * Mathf.Max(0f, k);
            }
            Open(open);

            // Clippers: the cutter shakes across the comb and the whole tool hums while cutting.
            Vector3 buzz = Vector3.zero;
            if (Clippers)
            {
                bool cutting = Cutter != null && Cutter.Cutting;
                buzzT += dt;
                float amp = cutting ? 1f : InReach ? 0.35f : 0.15f;
                bladeB.localPosition = new Vector3(0.004f * Mathf.Sin(buzzT * 2f * Mathf.PI * 37f) * amp, 0f, 0f);
                buzz = new Vector3(Mathf.Sin(buzzT * 211f), Mathf.Sin(buzzT * 173f + 1f), 0f) * 0.0012f * amp;
            }

            if (Vehicle)
            {
                bool cutting = Cutter != null && Cutter.Cutting;
                spin = Mathf.MoveTowards(spin, cutting ? 1f : 0.4f, dt * 2f);
                buzzT += dt;
                var bp = bladeB;
                if (Shown == 5) bp.localRotation = Quaternion.Euler(0f, buzzT * 2400f * spin, 0f);
                else if (Shown == 7) bp.localRotation = Quaternion.Euler(-buzzT * 160f * spin, 0f, 0f);
                else
                {
                    // The wheel follows how fast the view turns.
                    float yawRate = Mathf.DeltaAngle(0f, (Quaternion.Inverse(lastCamRot) * cam.rotation).eulerAngles.y) / Mathf.Max(dt, 1e-4f);
                    steer = Mathf.Lerp(steer, Mathf.Clamp(yawRate * 0.8f, -90f, 90f), dt * 6f);
                    bp.localRotation = Quaternion.Euler(WheelTilt, 0f, 0f) * Quaternion.Euler(0f, 0f, -steer);
                }
            }

            // Sway: a spring that follows look changes (12 Hz, damping 0.8, max 2°).
            var d = Quaternion.Inverse(lastCamRot) * cam.rotation;
            lastCamRot = cam.rotation;
            var e = d.eulerAngles;
            float dYaw = Mathf.DeltaAngle(0f, e.y), dPitch = Mathf.DeltaAngle(0f, e.x);
            float w = 2f * Mathf.PI * 12f, z = 0.8f;
            swayVelYaw -= dYaw;
            swayVelPitch -= dPitch;
            // This spring is too stiff for one step a frame: at 30 fps it blew up to NaN and
            // the tool vanished. Short steps keep it stable at any frame rate.
            int steps = Mathf.Clamp(Mathf.CeilToInt(dt * 240f), 1, 60);
            float h = Mathf.Min(dt, 0.25f) / steps;
            for (int i = 0; i < steps; i++)
            {
                swayVelYaw += (-w * w * swayYaw - 2f * z * w * swayVelYaw) * h;
                swayVelPitch += (-w * w * swayPitch - 2f * z * w * swayVelPitch) * h;
                swayYaw = Mathf.Clamp(swayYaw + swayVelYaw * h, -2f, 2f);
                swayPitch = Mathf.Clamp(swayPitch + swayVelPitch * h, -2f, 2f);
            }

            // Out of reach the hand sinks a little, but stays whole in the picture and clear of the bag bar.
            lower = Mathf.MoveTowards(lower, InReach ? 0f : Vehicle ? 0.06f : 0.01f, dt * 0.4f);
            Vector3 toward = Vector3.forward;
            if (Cutter != null && Cutter.HasTarget)
                toward = cam.InverseTransformPoint(Cutter.Target).normalized;
            Fit(Rest + Vector3.down * lower + toward * lunge + buzz);
            transform.localRotation = Quaternion.Euler(swayPitch - kick, swayYaw, 0f);
            PlaceVehicle();
        }

        /// <summary>
        /// Places the tool for the chosen field of view (PlayerController.HandScale). The vehicles are
        /// real machines round the player, so a wider view simply shows more of them.
        /// </summary>
        void Fit(Vector3 at)
        {
            var k = Vehicle ? Vector3.one : PlayerController.HandScale;
            transform.localScale = k; transform.localPosition = Vector3.Scale(k, at);
        }

        /// <summary>A vehicle turns with the view but does not pitch with it, and it hums a little.</summary>
        public void PlaceVehicle()
        {
            if (!Vehicle) return;
            var cam = transform.parent;
            var yaw = Quaternion.Euler(0f, cam.eulerAngles.y, 0f);
            float hum = Mathf.Sin(buzzT * 90f) * 0.003f * spin;
            var at = cam.position + yaw * Seat[Shown];
            var tilt = Quaternion.identity;
            if (Shown < 7 && Cutter != null && Cutter.Field != null) tilt = Stand(ref at, yaw, Time.deltaTime);
            halves[Shown].holder.SetPositionAndRotation(at + Vector3.up * hum, yaw * tilt);
        }

        // The push mower and the ride-on stand on their own wheels: they lean with the wool under them and
        // rise or sink with it, turning about the handle (or the seat), so that stays where the hands are.
        const float LeanMost = 30f, NodMost = 16f, RiseMost = 0.75f;
        float lean, nod, rise, leanRate, nodRate, riseRate; int stoodOn = -1; Bounds feet;
        readonly float[,] under = new float[3, 3];

        Quaternion Stand(ref Vector3 at, Quaternion yaw, float dt)
        {
            bool fresh = stoodOn != Shown;
            if (fresh) { stoodOn = Shown; feet = FeetOf(halves[Shown].holder.GetComponentInChildren<MeshFilter>().sharedMesh, Ground[Shown - HandTools]); }
            float ground = Ground[Shown - HandTools];
            var h = under;
            for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++)
            {
                var p = at + yaw * new Vector3(feet.center.x + feet.extents.x * (i - 1), 0f, feet.center.z + feet.extents.z * (j - 1));
                float top = HeaderRide.Top(Cutter.Field, p.x, p.z);
                if (Cutter.Player != null && Cutter.Player.Cover != null) top = Mathf.Max(top, Cutter.Player.Cover.Height(p.x, p.z)); // over the sweater
                h[i, j] = top - at.y;
            }
            float across = (h[2, 0] + h[2, 1] + h[2, 2] - h[0, 0] - h[0, 1] - h[0, 2]) / (6f * feet.extents.x);
            float along = (h[0, 2] + h[1, 2] + h[2, 2] - h[0, 0] - h[1, 0] - h[2, 0]) / (6f * feet.extents.z);
            float give = Shown == 5 ? 1f : 0.55f; // in the seat you lean with it, and only so far
            float wantLean = Mathf.Clamp(Mathf.Atan(across) * Mathf.Rad2Deg, -LeanMost, LeanMost) * give, wantNod = Mathf.Clamp(-Mathf.Atan(along) * Mathf.Rad2Deg, -NodMost, NodMost) * give;
            if (fresh || dt <= 0f) { lean = wantLean; nod = wantNod; leanRate = nodRate = riseRate = 0f; }
            else { lean = Mathf.SmoothDamp(lean, wantLean, ref leanRate, 0.18f, 120f, dt); nod = Mathf.SmoothDamp(nod, wantNod, ref nodRate, 0.18f, 120f, dt); }
            var tilt = Quaternion.Euler(nod, 0f, lean);
            float need = float.MinValue;
            for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++)
                need = Mathf.Max(need, h[i, j] - (tilt * new Vector3(feet.center.x + feet.extents.x * (i - 1), ground, feet.center.z + feet.extents.z * (j - 1))).y);
            need = Mathf.Clamp(need, -RiseMost, Shown == 5 ? RiseMost : 0.12f);
            rise = fresh || dt <= 0f ? need : Mathf.SmoothDamp(rise, need, ref riseRate, need > rise ? 0.08f : 0.2f, 12f, dt);
            at += Vector3.up * rise;
            return tilt;
        }

        /// <summary>Where a machine touches the ground: the box round everything within 12 cm of it.</summary>
        static Bounds FeetOf(Mesh mesh, float ground)
        {
            var b = new Bounds(); bool any = false;
            foreach (var v in mesh.vertices)
            {
                if (v.y > ground + 0.12f) continue;
                if (!any) { b = new Bounds(v, Vector3.zero); any = true; } else b.Encapsulate(v);
            }
            b.extents = Vector3.Max(b.extents, new Vector3(0.3f, 0f, 0.3f));
            return b;
        }
    }
}

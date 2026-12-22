using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace ShearSize.World
{
    /// <summary>
    /// Life around the sleeping giant (critique: "the world is empty and still"): a flock of
    /// twelve ordinary ewes grazing in three loose groups, two parties of rooks circling over
    /// the far pasture, smoke from the spinning mill's chimney once it is built, cloud shadows
    /// drifting over the land (a cookie on the sun) and a few wool motes in the air round the
    /// player. Everything is placed deterministically in Create, so a still shows it at once;
    /// Update only animates. No allocations after Create.
    /// </summary>
    public sealed class Life : MonoBehaviour
    {
        /// <summary>Neck pivot in the ewe's frame; tools/blender/flocksheep.py builds the head about it.</summary>
        public static readonly Vector3 HeadPivot = new Vector3(0f, 0.48f, 0.45f);
        /// <summary>The breeze, the same as the loose tufts' (Tufts.Wind).</summary>
        public static readonly Vector3 Wind = new Vector3(0.3f, 0f, 0.25f);
        /// <summary>Top of the spinning mill's chimney (buildings.py: mill at 20, 92; stack at +13, +3, 24.45 m tall).</summary>
        public static readonly Vector3 ChimneyTop = new Vector3(33f, 24.7f, 95f);

        // Groups: centre x, z, how far they wander, how many. Near the camp (clear of the truck),
        // on the pasture under the larch, and in the field over the fence (z = 74).
        static readonly Vector4[] Groups =
        {
            new Vector4(138f, 60f, 5f, 4f), new Vector4(161f, 15f, 6f, 4f), new Vector4(150f, 97f, 7f, 4f),
        };
        // Rooks: centre x, z, mean height, count.
        static readonly Vector4[] Rookeries = { new Vector4(178f, 42f, 38f, 6f), new Vector4(92f, 140f, 44f, 5f) };

        const float GrazePitch = 84f, WalkPitch = 28f, LookPitch = -14f, WalkSpeed = 0.3f, TurnRate = 45f;
        const float CloudSize = 220f, CloudSpeed = 1.6f, CloudDarkening = 0.3f;

        enum Mood { Graze, Walk, Look }

        sealed class Ewe
        {
            public Transform Root, Body, Head;
            public Vector2 Home, Pos, Goal;
            public float Range, Yaw, Pitch, HeadYaw, TargetHeadYaw, Timer, Phase, Stride;
            public Mood Mood;
        }

        sealed class Rook
        {
            public Transform Root, WingL, WingR;
            public Vector2 Centre;
            public float Angle, Radius, Height, Speed, Phase, Flap, FlapTarget, Timer, Bob;
        }

        Ewe[] ewes;
        Rook[] rooks;
        System.Random rng;
        Transform factory;
        ParticleSystem smoke;
        float chimneyCheck;
        Light sun;
        UniversalAdditionalLightData sunData;
        Vector2 cloudOffset;
        bool ownCookie;
        Mesh birdBody, birdWing;
        Texture2D puff, clouds;
        Material smokeMat, moteMat;
        MaterialPropertyBlock plain;

        /// <summary>Builds the life under the world. `factory` is the Factory's transform: smoke rises once its mill stands.</summary>
        public static Life Create(WorldBuilder world, Transform factory)
        {
            var go = new GameObject("Life");
            go.transform.SetParent(world.transform, false);
            var life = go.AddComponent<Life>();
            life.Build(world, factory);
            return life;
        }

        void Build(WorldBuilder world, Transform factoryRoot)
        {
            rng = new System.Random(20261222);
            factory = factoryRoot;
            plain = new MaterialPropertyBlock();
            plain.SetFloat("_Grain", 0f); // wool and feathers, not sawn timber
            var prop = Resources.Load<Material>("Materials/Prop");

            // The animated flock replaces the twelve still sheep that props.py baked into Flock.bytes.
            var still = world.transform.Find("Flock");
            if (still != null) still.gameObject.SetActive(false);

            Flock(prop);
            Birds(prop);
            puff = PuffTexture(64);
            Smoke();
            Motes(world.Camera != null ? world.Camera.transform : null);
            Clouds(world.Sun != null ? world.Sun : RenderSettings.sun);
        }

        float Rnd(float lo, float hi) => lo + (hi - lo) * (float)rng.NextDouble();

        // ---------------------------------------------------------------- flock

        void Flock(Material prop)
        {
            var bodyMesh = MeshBytes.Load("Models/FlockSheep");
            var headMesh = MeshBytes.Load("Models/FlockSheepHead");
            int total = 0;
            for (int g = 0; g < Groups.Length; g++) total += (int)Groups[g].w;
            ewes = new Ewe[total];
            int k = 0;
            for (int g = 0; g < Groups.Length; g++)
            {
                var home = new Vector2(Groups[g].x, Groups[g].y);
                float range = Groups[g].z;
                for (int i = 0; i < (int)Groups[g].w; i++, k++)
                {
                    var e = new Ewe { Home = home, Range = range };
                    float a = Rnd(0f, Mathf.PI * 2f), r = range * Mathf.Sqrt(Rnd(0.05f, 0.6f));
                    e.Pos = home + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
                    e.Yaw = Rnd(0f, 360f);
                    e.Phase = Rnd(0f, 10f);
                    // Most graze; one in each group has her head up, one is ambling.
                    e.Mood = i == 1 ? Mood.Look : i == 2 ? Mood.Walk : Mood.Graze;
                    e.Pitch = e.Mood == Mood.Graze ? GrazePitch : e.Mood == Mood.Look ? LookPitch : WalkPitch;
                    e.HeadYaw = e.TargetHeadYaw = e.Mood == Mood.Look ? Rnd(-30f, 30f) : 0f;
                    e.Timer = Rnd(2f, 9f);
                    e.Goal = PickGoal(e);
                    float s = Rnd(0.92f, 1.06f); // a little variety in size

                    e.Root = new GameObject("Ewe" + (k + 1)).transform;
                    e.Root.SetParent(transform, false);
                    e.Root.localScale = new Vector3(s, s, s);
                    e.Body = Part("Body", bodyMesh, prop, e.Root, Vector3.zero, true);
                    e.Head = Part("Head", headMesh, prop, e.Body, HeadPivot, true);
                    Pose(e, 0f);
                    ewes[k] = e;
                }
            }
        }

        Transform Part(string name, Mesh mesh, Material material, Transform parent, Vector3 at, bool shadows)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = at;
            if (mesh != null && material != null)
            {
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                var r = go.AddComponent<MeshRenderer>();
                r.sharedMaterial = material;
                r.SetPropertyBlock(plain);
                r.shadowCastingMode = shadows ? ShadowCastingMode.On : ShadowCastingMode.Off;
            }
            return go.transform;
        }

        Vector2 PickGoal(Ewe e)
        {
            float a = Rnd(0f, Mathf.PI * 2f), r = e.Range * Mathf.Sqrt(Rnd(0f, 1f));
            return e.Home + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r;
        }

        void Think(Ewe e)
        {
            float roll = (float)rng.NextDouble();
            switch (e.Mood)
            {
                case Mood.Graze:
                    if (roll < 0.25f) { e.Mood = Mood.Walk; e.Goal = PickGoal(e); e.Timer = Rnd(8f, 20f); }
                    else if (roll < 0.42f) { e.Mood = Mood.Look; e.TargetHeadYaw = Rnd(-35f, 35f); e.Timer = Rnd(2f, 4.5f); }
                    else if (roll < 0.62f)
                    {
                        // A step or two to fresh grass, head staying low.
                        e.Mood = Mood.Walk; e.Timer = Rnd(2f, 4f);
                        float yaw = (e.Yaw + Rnd(-50f, 50f)) * Mathf.Deg2Rad;
                        e.Goal = e.Pos + new Vector2(Mathf.Sin(yaw), Mathf.Cos(yaw)) * Rnd(0.6f, 1.4f);
                    }
                    else e.Timer = Rnd(4f, 10f);
                    break;
                case Mood.Look:
                    e.Mood = Mood.Graze; e.TargetHeadYaw = 0f; e.Timer = Rnd(5f, 12f);
                    break;
                default:
                    e.Mood = Mood.Graze; e.Timer = Rnd(5f, 12f);
                    break;
            }
        }

        void Graze(float dt, float t)
        {
            for (int i = 0; i < ewes.Length; i++)
            {
                var e = ewes[i];
                e.Timer -= dt;
                if (e.Timer <= 0f) Think(e);

                float targetPitch;
                if (e.Mood == Mood.Walk)
                {
                    var to = e.Goal - e.Pos;
                    float dist = to.magnitude;
                    if (dist < 0.25f) { e.Mood = Mood.Graze; e.Timer = Rnd(5f, 12f); }
                    else
                    {
                        float want = Mathf.Atan2(to.x, to.y) * Mathf.Rad2Deg;
                        e.Yaw = Mathf.MoveTowardsAngle(e.Yaw, want, TurnRate * dt);
                        // Turn first, then walk: no sliding sideways.
                        float facing = Mathf.Clamp01(Mathf.Cos(Mathf.DeltaAngle(e.Yaw, want) * Mathf.Deg2Rad));
                        float speed = WalkSpeed * facing * facing;
                        float yaw = e.Yaw * Mathf.Deg2Rad;
                        e.Pos += new Vector2(Mathf.Sin(yaw), Mathf.Cos(yaw)) * (speed * dt);
                        e.Stride += speed * dt;
                    }
                    targetPitch = WalkPitch;
                }
                else if (e.Mood == Mood.Look) targetPitch = LookPitch;
                else
                {
                    // Head down, nibbling: small quick bobs, and a lift to chew now and then.
                    float nibble = Mathf.Sin(t * 5.3f + e.Phase * 7f) * 3.5f;
                    float chew = Mathf.Max(0f, Mathf.Sin(t * 0.7f + e.Phase));
                    targetPitch = GrazePitch + nibble - 18f * chew * chew * chew * chew;
                }

                // Keep a little room between neighbours.
                for (int j = 0; j < ewes.Length; j++)
                {
                    if (j == i) continue;
                    var d = e.Pos - ewes[j].Pos;
                    float sq = d.sqrMagnitude;
                    if (sq < 1.6f && sq > 1e-4f) e.Pos += d * (0.35f * dt / Mathf.Sqrt(sq));
                }

                e.Pitch = Mathf.Lerp(e.Pitch, targetPitch, 1f - Mathf.Exp(-2.2f * dt));
                e.HeadYaw = Mathf.Lerp(e.HeadYaw, e.TargetHeadYaw, 1f - Mathf.Exp(-1.8f * dt));
                Pose(e, t);
            }
        }

        static void Pose(Ewe e, float t)
        {
            e.Root.SetPositionAndRotation(new Vector3(e.Pos.x, 0f, e.Pos.y), Quaternion.Euler(0f, e.Yaw, 0f));
            // Walking: a small rise each step and a sway; standing: breathing.
            float step = e.Stride * 9f;
            float lift = e.Mood == Mood.Walk ? 0.012f * Mathf.Abs(Mathf.Sin(step)) : 0.004f * Mathf.Sin(t * 1.9f + e.Phase);
            float sway = e.Mood == Mood.Walk ? 1.6f * Mathf.Sin(step * 0.5f) : 0f;
            e.Body.localPosition = new Vector3(0f, lift, 0f);
            e.Body.localRotation = Quaternion.Euler(0f, 0f, sway);
            e.Head.localRotation = Quaternion.Euler(e.Pitch, e.HeadYaw, 0f);
        }

        // ---------------------------------------------------------------- rooks

        void Birds(Material prop)
        {
            birdBody = BirdBodyMesh();
            birdWing = BirdWingMesh();
            int total = 0;
            for (int g = 0; g < Rookeries.Length; g++) total += (int)Rookeries[g].w;
            rooks = new Rook[total];
            int k = 0;
            for (int g = 0; g < Rookeries.Length; g++)
            {
                for (int i = 0; i < (int)Rookeries[g].w; i++, k++)
                {
                    var b = new Rook
                    {
                        Centre = new Vector2(Rookeries[g].x, Rookeries[g].y),
                        Angle = Rnd(0f, Mathf.PI * 2f), Radius = Rnd(14f, 26f),
                        Height = Mathf.Clamp(Rookeries[g].z + Rnd(-12f, 14f), 25f, 60f),
                        Speed = Rnd(7f, 9f), Phase = Rnd(0f, 6.3f), Timer = Rnd(0.5f, 4f), Bob = Rnd(0f, 6.3f),
                    };
                    b.FlapTarget = rng.NextDouble() < 0.6 ? 1f : 0f;
                    b.Flap = b.FlapTarget;
                    b.Root = new GameObject("Rook" + (k + 1)).transform;
                    b.Root.SetParent(transform, false);
                    b.Root.localScale = new Vector3(1.25f, 1.25f, 1.25f); // reads at 40 m; a rook spans about a metre
                    Part("Body", birdBody, prop, b.Root, Vector3.zero, false);
                    b.WingL = Part("WingL", birdWing, prop, b.Root, new Vector3(-0.035f, 0.01f, 0.02f), false);
                    b.WingL.localScale = new Vector3(-1f, 1f, 1f);
                    b.WingR = Part("WingR", birdWing, prop, b.Root, new Vector3(0.035f, 0.01f, 0.02f), false);
                    Fly(b, 0f, 0f);
                    rooks[k] = b;
                }
            }
        }

        void Fly(Rook b, float dt, float t)
        {
            b.Angle += b.Speed / b.Radius * dt;
            if (b.Angle > Mathf.PI * 2f) b.Angle -= Mathf.PI * 2f;
            // The circle itself wanders a little, so the party loosens and closes.
            var c = b.Centre + new Vector2(Mathf.Sin(t * 0.05f + b.Phase) * 6f, Mathf.Cos(t * 0.04f + b.Bob) * 6f);
            float ca = Mathf.Cos(b.Angle), sa = Mathf.Sin(b.Angle);
            var pos = new Vector3(c.x + ca * b.Radius, b.Height + Mathf.Sin(t * 0.3f + b.Bob) * 2.5f, c.y + sa * b.Radius);
            float yaw = Mathf.Atan2(-sa, ca) * Mathf.Rad2Deg; // along the circle, anticlockwise from above
            b.Root.SetPositionAndRotation(pos, Quaternion.Euler(0f, yaw, 14f)); // banked into the turn

            b.Timer -= dt;
            if (b.Timer <= 0f)
            {
                b.FlapTarget = b.FlapTarget > 0.5f ? 0f : 1f;
                b.Timer = b.FlapTarget > 0.5f ? Rnd(1.5f, 4f) : Rnd(1.5f, 5f);
            }
            b.Flap = Mathf.MoveTowards(b.Flap, b.FlapTarget, dt * 1.5f);
            b.Phase += dt * 3.6f * Mathf.PI * 2f;
            if (b.Phase > Mathf.PI * 200f) b.Phase -= Mathf.PI * 200f;
            float wing = 7f + b.Flap * 32f * Mathf.Sin(b.Phase); // gliding: wings held in a shallow V
            b.WingR.localRotation = Quaternion.Euler(0f, 0f, wing);
            b.WingL.localRotation = Quaternion.Euler(0f, 0f, -wing);
        }

        static readonly Color32 Rookish = new Color32(20, 19, 22, 150); // sRGB albedo, A roughness

        static Mesh BirdBodyMesh()
        {
            // A spindle (beak to tail) and a fan of tail feathers, both sides.
            var v = new[]
            {
                new Vector3(0f, 0f, 0.24f), new Vector3(0f, 0f, -0.15f),
                new Vector3(-0.045f, 0f, 0.04f), new Vector3(0.045f, 0f, 0.04f), new Vector3(0f, 0.04f, 0.04f), new Vector3(0f, -0.045f, 0.04f),
                new Vector3(-0.02f, 0f, -0.12f), new Vector3(0.02f, 0f, -0.12f), new Vector3(0.06f, 0f, -0.29f), new Vector3(-0.06f, 0f, -0.29f),
            };
            var tris = new System.Collections.Generic.List<int>();
            var mid = new Vector3(0f, 0f, 0.04f);
            void Out(int a, int b, int c)
            {
                var n = Vector3.Cross(v[b] - v[a], v[c] - v[a]);
                var centroid = (v[a] + v[b] + v[c]) / 3f;
                if (Vector3.Dot(n, centroid - mid) < 0f) { int s = b; b = c; c = s; }
                tris.Add(a); tris.Add(b); tris.Add(c);
            }
            int[] ring = { 2, 4, 3, 5 };
            for (int i = 0; i < 4; i++) { Out(0, ring[i], ring[(i + 1) % 4]); Out(1, ring[i], ring[(i + 1) % 4]); }
            tris.AddRange(new[] { 6, 7, 8, 6, 8, 9, 6, 8, 7, 6, 9, 8 }); // tail, both faces
            var mesh = new Mesh { name = "Rook" };
            mesh.vertices = v;
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            var normals = mesh.normals;
            for (int i = 6; i < 10; i++) normals[i] = Vector3.up; // the two-sided tail
            mesh.normals = normals;
            var cols = new Color32[v.Length];
            for (int i = 0; i < cols.Length; i++) cols[i] = Rookish;
            mesh.colors32 = cols;
            mesh.RecalculateBounds();
            return mesh;
        }

        static Mesh BirdWingMesh()
        {
            // One wing out along +x from the shoulder: broad arm, fingered hand swept back. Two-sided.
            var outline = new[]
            {
                new Vector3(0f, 0f, 0.07f), new Vector3(0.24f, 0f, 0.06f), new Vector3(0.44f, 0f, 0.0f),
                new Vector3(0.47f, 0f, -0.07f), new Vector3(0.26f, 0f, -0.09f), new Vector3(0f, 0f, -0.09f),
            };
            int n = outline.Length;
            var v = new Vector3[n * 2]; var nrm = new Vector3[n * 2]; var cols = new Color32[n * 2];
            for (int i = 0; i < n; i++)
            {
                v[i] = v[i + n] = outline[i];
                nrm[i] = Vector3.up; nrm[i + n] = Vector3.down;
                cols[i] = cols[i + n] = Rookish;
            }
            // Clockwise seen from above (x right, z up the page) faces up.
            int[] top = { 0, 1, 4, 0, 4, 5, 1, 2, 3, 1, 3, 4 };
            var tris = new int[top.Length * 2];
            for (int i = 0; i < top.Length; i += 3)
            {
                tris[i] = top[i]; tris[i + 1] = top[i + 1]; tris[i + 2] = top[i + 2];
                tris[top.Length + i] = top[i] + n; tris[top.Length + i + 1] = top[i + 2] + n; tris[top.Length + i + 2] = top[i + 1] + n;
            }
            var mesh = new Mesh { name = "RookWing", vertices = v, normals = nrm, colors32 = cols };
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateBounds();
            return mesh;
        }

        // ---------------------------------------------------------------- smoke and motes

        /// <summary>A soft round puff, lumpy at the rim and a touch lighter on top, white for tinting.</summary>
        static Texture2D PuffTexture(int size)
        {
            var px = new Color32[size * size];
            for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++)
            {
                float u = (x + 0.5f) / size * 2f - 1f, w = (y + 0.5f) / size * 2f - 1f;
                float r = Mathf.Sqrt(u * u + w * w);
                float lump = Mathf.PerlinNoise(u * 2.6f + 3.1f, w * 2.6f + 7.3f) - 0.5f;
                float edge = Mathf.Clamp01(1f - (r + lump * 0.35f));
                float a = edge * edge * (3f - 2f * edge);
                float shade = Mathf.Lerp(0.82f, 1f, w * 0.5f + 0.5f);
                byte s = (byte)(255f * shade);
                px[y * size + x] = new Color32(s, s, s, (byte)(255f * a));
            }
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, true)
            {
                name = "LifePuff", wrapMode = TextureWrapMode.Clamp, filterMode = FilterMode.Bilinear, hideFlags = HideFlags.DontSave,
            };
            tex.SetPixels32(px);
            tex.Apply(true, true);
            return tex;
        }

        /// <summary>
        /// URP's own Particles/Unlit, set up alpha-blended; or, if a build stripped it,
        /// Resources/Shaders/LifeParticle, which always ships.
        /// </summary>
        static Material ParticleMaterial(string name, Texture2D tex, Color colour)
        {
            Material m;
            var urp = Shader.Find("Universal Render Pipeline/Particles/Unlit");
            if (urp != null)
            {
                m = new Material(urp);
                m.SetFloat("_Surface", 1f); // transparent
                m.SetFloat("_Blend", 0f);   // alpha
                m.SetFloat("_SrcBlend", (float)UnityEngine.Rendering.BlendMode.SrcAlpha);
                m.SetFloat("_DstBlend", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
                m.SetFloat("_SrcBlendAlpha", (float)UnityEngine.Rendering.BlendMode.One);
                m.SetFloat("_DstBlendAlpha", (float)UnityEngine.Rendering.BlendMode.OneMinusSrcAlpha);
                m.SetFloat("_ZWrite", 0f);
                m.SetOverrideTag("RenderType", "Transparent");
                m.EnableKeyword("_SURFACE_TYPE_TRANSPARENT");
                m.renderQueue = (int)UnityEngine.Rendering.RenderQueue.Transparent;
            }
            else
            {
                var own = Resources.Load<Shader>("Shaders/LifeParticle");
                if (own == null) return null;
                m = new Material(own);
            }
            m.name = name;
            m.hideFlags = HideFlags.DontSave;
            m.SetTexture("_BaseMap", tex);
            m.SetColor("_BaseColor", colour);
            return m;
        }

        static ParticleSystem NewSystem(string name, Transform parent, Material material, int max)
        {
            var go = new GameObject(name);
            go.SetActive(false); // configure before it plays; activating starts it, prewarmed
            go.transform.SetParent(parent, false);
            var ps = go.AddComponent<ParticleSystem>();
            var main = ps.main;
            main.loop = true; main.prewarm = true; main.playOnAwake = true;
            main.simulationSpace = ParticleSystemSimulationSpace.World;
            main.scalingMode = ParticleSystemScalingMode.Hierarchy;
            main.maxParticles = max;
            main.duration = 5f;
            var r = go.GetComponent<ParticleSystemRenderer>();
            r.renderMode = ParticleSystemRenderMode.Billboard;
            r.sharedMaterial = material;
            r.shadowCastingMode = ShadowCastingMode.Off;
            r.receiveShadows = false;
            r.sortMode = ParticleSystemSortMode.OldestInFront;
            return ps;
        }

        void Smoke()
        {
            smokeMat = ParticleMaterial("LifeSmoke", puff, new Color(0.93f, 0.92f, 0.90f, 1f));
            if (smokeMat == null) return;
            smoke = NewSystem("ChimneySmoke", transform, smokeMat, 40);
            smoke.transform.position = ChimneyTop;
            var main = smoke.main;
            main.startLifetime = new ParticleSystem.MinMaxCurve(15f, 20f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(0.6f, 0.9f);
            main.startSize = new ParticleSystem.MinMaxCurve(1.8f, 3.2f);
            main.startRotation = new ParticleSystem.MinMaxCurve(0f, Mathf.PI * 2f);
            main.startColor = new ParticleSystem.MinMaxGradient(new Color(0.86f, 0.85f, 0.83f, 0.6f), new Color(0.72f, 0.71f, 0.70f, 0.5f));
            var emission = smoke.emission;
            emission.rateOverTime = 1.3f;
            var shape = smoke.shape;
            shape.shapeType = ParticleSystemShapeType.Cone;
            shape.angle = 7f; shape.radius = 0.8f;
            shape.rotation = new Vector3(-90f, 0f, 0f); // the cone points up
            var vel = smoke.velocityOverLifetime;
            vel.enabled = true;
            vel.space = ParticleSystemSimulationSpace.World;
            vel.x = new ParticleSystem.MinMaxCurve(Wind.x * 3f);
            vel.y = new ParticleSystem.MinMaxCurve(0.25f);
            vel.z = new ParticleSystem.MinMaxCurve(Wind.z * 3f);
            var size = smoke.sizeOverLifetime;
            size.enabled = true;
            size.size = new ParticleSystem.MinMaxCurve(1f, new AnimationCurve(new Keyframe(0f, 0.45f), new Keyframe(1f, 2.4f)));
            var rot = smoke.rotationOverLifetime;
            rot.enabled = true;
            rot.z = new ParticleSystem.MinMaxCurve(-0.12f, 0.12f);
            var col = smoke.colorOverLifetime;
            col.enabled = true;
            var fade = new Gradient();
            fade.SetKeys(
                new[] { new GradientColorKey(Color.white, 0f), new GradientColorKey(new Color(0.85f, 0.85f, 0.86f), 1f) },
                new[] { new GradientAlphaKey(0f, 0f), new GradientAlphaKey(1f, 0.08f), new GradientAlphaKey(0.55f, 0.5f), new GradientAlphaKey(0f, 1f) });
            col.color = new ParticleSystem.MinMaxGradient(fade);
            // Lit only once the mill (and its chimney) is built: see Update.
            UpdateChimney(true);
        }

        void UpdateChimney(bool force)
        {
            if (smoke == null) return;
            bool built = factory != null && factory.Find("Spinning") != null;
            if (force || built != smoke.gameObject.activeSelf) smoke.gameObject.SetActive(built);
        }

        void Motes(Transform cam)
        {
            if (cam == null) return;
            moteMat = ParticleMaterial("LifeMotes", puff, new Color(1.5f, 1.3f, 1.0f, 1f)); // warm, a little bright for the bloom
            if (moteMat == null) return;
            var ps = NewSystem("WoolMotes", cam, moteMat, 30);
            var main = ps.main;
            main.startLifetime = new ParticleSystem.MinMaxCurve(10f, 14f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(0f, 0.05f);
            main.startSize = new ParticleSystem.MinMaxCurve(0.02f, 0.045f);
            main.startColor = new ParticleSystem.MinMaxGradient(new Color(1f, 0.95f, 0.84f, 0.9f), new Color(0.95f, 0.88f, 0.75f, 0.7f));
            var emission = ps.emission;
            emission.rateOverTime = 2.5f;
            var shape = ps.shape;
            shape.shapeType = ParticleSystemShapeType.Sphere;
            shape.radius = 9f; shape.radiusThickness = 1f;
            var vel = ps.velocityOverLifetime;
            vel.enabled = true;
            vel.space = ParticleSystemSimulationSpace.World;
            vel.x = new ParticleSystem.MinMaxCurve(Wind.x * 0.6f, Wind.x * 1.3f);
            vel.y = new ParticleSystem.MinMaxCurve(-0.03f, 0.08f);
            vel.z = new ParticleSystem.MinMaxCurve(Wind.z * 0.6f, Wind.z * 1.3f);
            var noise = ps.noise;
            noise.enabled = true;
            noise.strength = 0.15f; noise.frequency = 0.4f; noise.scrollSpeed = 0.2f;
            noise.octaveCount = 1; noise.quality = ParticleSystemNoiseQuality.Low;
            var col = ps.colorOverLifetime;
            col.enabled = true;
            var fade = new Gradient();
            fade.SetKeys(
                new[] { new GradientColorKey(Color.white, 0f), new GradientColorKey(Color.white, 1f) },
                new[] { new GradientAlphaKey(0f, 0f), new GradientAlphaKey(1f, 0.15f), new GradientAlphaKey(1f, 0.8f), new GradientAlphaKey(0f, 1f) });
            col.color = new ParticleSystem.MinMaxGradient(fade);
            ps.gameObject.SetActive(true);
        }

        // ---------------------------------------------------------------- cloud shadows

        void Clouds(Light light)
        {
            if (light == null || light.type != LightType.Directional) return;
            sun = light;
            if (!sun.TryGetComponent(out sunData)) sunData = sun.gameObject.AddComponent<UniversalAdditionalLightData>();
            clouds = CloudTexture(256);
            sun.cookie = clouds;
            ownCookie = true;
            sunData.lightCookieSize = new Vector2(CloudSize, CloudSize);
            sunData.lightCookieOffset = cloudOffset;
        }

        /// <summary>Mostly white with soft darker blobs (about 30% at their middles). Tiles.</summary>
        static Texture2D CloudTexture(int size)
        {
            var px = new Color32[size * size];
            for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++)
            {
                float u = (float)x / size, v = (float)y / size;
                float n = 0.55f * TiledNoise(u, v, 4, 11) + 0.30f * TiledNoise(u, v, 8, 23) + 0.15f * TiledNoise(u, v, 16, 37);
                float cloud = Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(0.46f, 0.68f, n));
                byte s = (byte)(255f * (1f - CloudDarkening * cloud));
                px[y * size + x] = new Color32(s, s, s, s);
            }
            var tex = new Texture2D(size, size, TextureFormat.RGBA32, false, true)
            {
                name = "CloudShadows", wrapMode = TextureWrapMode.Repeat, filterMode = FilterMode.Bilinear, hideFlags = HideFlags.DontSave,
            };
            tex.SetPixels32(px);
            tex.Apply(false, false);
            return tex;
        }

        /// <summary>Value noise on a `period`-cell lattice that wraps, 0..1.</summary>
        static float TiledNoise(float u, float v, int period, int seed)
        {
            float x = u * period, y = v * period;
            int x0 = Mathf.FloorToInt(x), y0 = Mathf.FloorToInt(y);
            float fx = x - x0, fy = y - y0;
            fx = fx * fx * (3f - 2f * fx); fy = fy * fy * (3f - 2f * fy);
            float a = Hash(x0, y0, period, seed), b = Hash(x0 + 1, y0, period, seed);
            float c = Hash(x0, y0 + 1, period, seed), d = Hash(x0 + 1, y0 + 1, period, seed);
            return Mathf.Lerp(Mathf.Lerp(a, b, fx), Mathf.Lerp(c, d, fx), fy);
        }

        static float Hash(int x, int y, int period, int seed)
        {
            x = ((x % period) + period) % period; y = ((y % period) + period) % period;
            uint h = (uint)(x * 374761393 + y * 668265263 + seed * 144665);
            h = (h ^ (h >> 13)) * 1274126177u;
            h ^= h >> 16;
            return (h & 0xFFFFFF) / (float)0xFFFFFF;
        }

        // ---------------------------------------------------------------- frame

        void Update()
        {
            if (!Application.isPlaying) return;
            float dt = Mathf.Min(Time.deltaTime, 0.1f), t = Time.time;
            if (ewes != null) Graze(dt, t);
            if (rooks != null) for (int i = 0; i < rooks.Length; i++) Fly(rooks[i], dt, t);

            chimneyCheck -= dt;
            if (chimneyCheck <= 0f) { chimneyCheck = 1f; UpdateChimney(false); }

            if (sunData != null)
            {
                // Clouds run a little faster than the breeze at the ground.
                cloudOffset.x = Mathf.Repeat(cloudOffset.x + Wind.x * CloudSpeed / 0.39f * dt, CloudSize);
                cloudOffset.y = Mathf.Repeat(cloudOffset.y + Wind.z * CloudSpeed / 0.39f * dt, CloudSize);
                sunData.lightCookieOffset = cloudOffset;
            }
        }

        void OnDestroy()
        {
            if (ownCookie && sun != null && sun.cookie == clouds) sun.cookie = null;
            Release(clouds); Release(puff); Release(smokeMat); Release(moteMat); Release(birdBody); Release(birdWing);
        }

        static void Release(Object o)
        {
            if (o == null) return;
            if (Application.isPlaying) Destroy(o); else DestroyImmediate(o);
        }
    }
}

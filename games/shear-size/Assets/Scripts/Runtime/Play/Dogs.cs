using System.Collections.Generic;
using ShearSize.Economy;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Sheepdogs (economy spec 4, helpers). As long as there is wool in your bag
    /// they run to and fro between you and the basket at 9 m/s, spread out along the way, each
    /// taking what is there up to its load. One that finds the bag empty waits by you for a bite.
    /// With nothing to fetch they lie by the basket. Model: tools/blender/dog.py.
    /// </summary>
    public sealed class Dogs : MonoBehaviour
    {
        public const float RunSpeed = 9f, TakeRange = 1.6f;
        /// <summary>
        /// Where a dog stands with you: this far off and so many degrees to your left. Straight ahead it was under the
        /// bag's bar, on the right it would be behind the tool. It takes the wool from there: it runs less far, and stops as much longer.
        /// </summary>
        public const float Beside = 3.1f, ToYourLeft = 43f, Apiece = 1.1f;
        /// <summary>How long a dog waits beside you for a bite, and how long it stops to take it.</summary>
        public const float WaitFor = 6f, TakeSeconds = 0.5f;

        public GameState State;
        public Cutter Cutter;
        public PlayerController Player;
        public Basket Basket;
        public SoundKit Sound;
        /// <summary>Wool handed to a dog: for the carry view and the bot.</summary>
        public event System.Action<float> Took;

        enum Job { Home, Out, Wait, Back }

        sealed class Dog
        {
            public Transform Root;
            public DogRig Rig;
            public Job Job;
            public float Load, Phase, Speed, Rest, Age, Aside;
            public int Index;
            public float Stuck, Waited, Pause, Wag, ByYou; // the last: how long it has been near enough, but not where you see it well
            public Vector3 Home;
            public Transform Wool; public MeshFilter WoolShape; public float Grip, Full = 1f; // the wool in its mouth, how far it has it, and how big a bundle
        }

        // No two dogs alike (critique v4: six identical dogs in single file). Each has its size, coat, side of
        // the track, place in the stride and spot to lie in. None of it changes how much wool they carry.
        static readonly float[] Sizes = { 1f, 0.92f, 1.06f, 0.96f, 1.03f, 0.90f };
        static readonly float[] Browns = { 0f, 0.55f, 0f, 1f, 0.25f, 0.7f };
        static readonly float[] Lanes = { 0f, 0.75f, -0.7f, 0.35f, -0.35f, 1.0f };
        static readonly Vector2[] Beds = { Vector2.zero, new Vector2(0.06f, 0.30f), new Vector2(-0.05f, -0.22f), new Vector2(0.10f, 0.14f) };
        static readonly float[] Turns = { 0f, 17f, -12f, 26f };
        static readonly int BrownId = Shader.PropertyToID("_Brown");

        public static float Size(int index) => Sizes[index % Sizes.Length];

        /// <summary>
        /// A dog's running speed over the usual one: it surges and eases a little as it goes, in its own
        /// time, but its average is exactly 1, so the wool carried in a minute stays what the economy says.
        /// </summary>
        public static float Pace(int index, float age) => 1f + 0.07f * Mathf.Sin(age * 0.9f + index * 1.9f);

        static Quaternion Bed(int index) => Quaternion.Euler(0f, Turns[index % Turns.Length], 0f) * Quaternion.LookRotation(new Vector3(-1f, 0f, -0.6f));

        readonly List<Dog> dogs = new List<Dog>();
        Vector3 lastFeet;
        float playerSpeed;
        DogRig.Shape shape;
        Material material, wool;
        Mesh mouthful, mouthfulFar; const float FarFrom = 9f;

        public static Dogs Create(Transform parent)
        {
            var go = new GameObject("Dogs");
            go.transform.SetParent(parent, false);
            var d = go.AddComponent<Dogs>();
            d.shape = DogRig.Shape.Load();
            d.material = Resources.Load<Material>("Materials/Coat");
            d.wool = Resources.Load<Material>("Materials/Tuft");
            d.mouthful = Tufts.MouthfulMesh(8); d.mouthfulFar = Tufts.MouthfulMesh(8, far: true);
            return d;
        }

        Dog Spawn(int index)
        {
            var dog = new Dog { Root = new GameObject("Sheepdog" + (index + 1)).transform, Index = index };
            dog.Root.SetParent(transform, false);
            // Lying beside the basket, more or less in a row, facing the sheep.
            var bed = Beds[index % Beds.Length];
            dog.Home = Basket.Position + new Vector3(1.6f + 0.9f * index + bed.x, 0f, 1.4f + bed.y);
            dog.Root.position = dog.Home;
            dog.Root.rotation = Bed(index);
            Dress(dog);
            dog.Rest = 1f; dog.Age = index * 2.7f; dog.Phase = index * 2.4f;
            dogs.Add(dog);
            return dog;
        }

        /// <summary>The dog's body: its own size and coat.</summary>
        void Dress(Dog dog)
        {
            if (shape == null) return;
            dog.Root.localScale = Vector3.one * Size(dog.Index);
            dog.Rig = new DogRig(shape, dog.Root, material);
            var block = new MaterialPropertyBlock();
            var go = new GameObject("Mouthful"); dog.Wool = go.transform; dog.Rig.Hold(dog.Wool);
            go.AddComponent<MeshFilter>().sharedMesh = mouthful; var seen = go.AddComponent<MeshRenderer>(); seen.sharedMaterial = wool;
            block.SetFloat("_Detail", 0.7f); block.SetColor("_BaseColor", new Color(0.97f, 0.95f, 0.89f)); seen.SetPropertyBlock(block);
            go.SetActive(false);
            float brown = Browns[dog.Index % Browns.Length];
            if (brown <= 0f) return;
            block.Clear();
            block.SetFloat(BrownId, brown);
            dog.Rig.Renderer.SetPropertyBlock(block);
        }

        /// <summary>
        /// How fast a dog runs to you: easing in over the last metres, but always faster than you
        /// are walking, or it would trot behind you for ever.
        /// </summary>
        public static float ChaseSpeed(float distance, float playerSpeed) =>
            distance < TakeRange + 1.5f ? playerSpeed + 3f : Mathf.Max(RunSpeed, playerSpeed + 3f);

        /// <summary>
        /// Wool worth setting off for: a second and a half of cutting, but never more than a fifth of the
        /// bag, so a dog does not run for a single tuft and never waits for the bag to fill.
        /// </summary>
        public static float Bite(float woolPerSecond, float bag) => Mathf.Max(1f, Mathf.Min(1.5f * woolPerSecond, 0.2f * bag));

        /// <summary>A dog this many degrees round from where you look (left is less than 0) hides neither under the bag's bar nor behind the tool.</summary>
        public static bool OutOfTheWay(float bearing) => bearing < -34f || bearing > 75f;

        /// <summary>Seconds between one dog setting off and the next, so they arrive in turn: the round trip shared among them.</summary>
        public static float Apart(float distance, int dogs) => (2f * distance / RunSpeed + TakeSeconds) / Mathf.Max(1, dogs);

        float WorthRunning => Bite(Cutter.Tool.RatePerSecond * Cutter.SnipRateBonus, Cutter.CarryCap);
        float sinceSentOff = 99f, sinceAnyOut = 99f;

        /// <summary>Kept in the state, so a save mid-run holds the loads on their way.</summary>
        void NoteLoads()
        {
            float sum = 0f;
            foreach (var d in dogs) sum += d.Load;
            State.InTransit = Mathf.FloorToInt(sum + 0.001f);
        }

        /// <summary>A new sheep: the dogs drop what they had and lie down at home.</summary>
        public void Clear()
        {
            foreach (var d in dogs) { d.Load = d.Waited = d.Pause = d.Wag = 0f; d.Job = Job.Home; d.Speed = d.Aside = 0f; d.Root.position = d.Home; }
            NoteLoads();
        }

        void Update()
        {
            if (State == null) return;
            while (dogs.Count < State.Dogs) Spawn(dogs.Count);
            while (dogs.Count > State.Dogs)
            {
                var gone = dogs[dogs.Count - 1];
                dogs.RemoveAt(dogs.Count - 1);
                if (gone.Load > 0f) { Basket.Deposit(gone.Load); NoteLoads(); }
                Destroy(gone.Root.gameObject);
            }
            float dt = Time.deltaTime;
            var moved = Player.Feet - lastFeet; moved.y = 0f;
            lastFeet = Player.Feet;
            // Up to a sprint in the best boots; a jump (a chute, a new sheep) is not a speed.
            if (dt > 0f) playerSpeed = Mathf.Lerp(playerSpeed, Mathf.Min(moved.magnitude / dt, 13f), Mathf.Clamp01(dt * 8f));

            // Any wool in the bag and a free dog: off it goes, a fair gap behind the one before. A dog with
            // you already, waiting for a bite, is enough.
            sinceSentOff += dt; sinceAnyOut += dt;
            Dog free = null; bool waiting = false; float nearest = float.MaxValue;
            foreach (var d in dogs)
            {
                if (d.Job != Job.Home) sinceAnyOut = 0f;
                if (d.Job == Job.Wait) waiting = true;
                float to = (d.Root.position - Player.Feet).sqrMagnitude;
                var piece = to > FarFrom * FarFrom ? mouthfulFar : to < FarFrom * FarFrom * 0.8f ? mouthful : null;
                if (piece != null && d.Wool != null && d.WoolShape == null) d.WoolShape = d.Wool.GetComponent<MeshFilter>();
                if (piece != null && d.WoolShape != null && d.WoolShape.sharedMesh != piece) d.WoolShape.sharedMesh = piece;
                if (d.Job == Job.Home && to < nearest) { nearest = to; free = d; }
            }
            if (free != null && !waiting && !Basket.PlayerInRing && (Cutter.Carry >= WorthRunning || (Cutter.Carry >= 1f && sinceAnyOut > 0.5f)) // a little left over is fetched too
                && sinceSentOff >= Apart(Flat(Player.Feet - Basket.Position), dogs.Count))
            {
                if (sinceAnyOut > 20f) Sound?.PlayWhistle(); // you call them once; after that they know
                free.Job = Job.Out; sinceSentOff = 0f;
            }

            int with = 0;
            foreach (var d in dogs)
            {
                bool toYou = d.Job == Job.Out || d.Job == Job.Wait;
                var fromYou = d.Root.position - Player.Feet; fromYou.y = 0f; float off = fromYou.magnitude;
                float bearing = off > 0.1f ? Mathf.DeltaAngle(Player.Yaw, Mathf.Atan2(fromYou.x, fromYou.z) * Mathf.Rad2Deg) : 0f;
                // Not in the middle of your view, nor behind the tool; one that comes from behind you gives you the wool there.
                bool aside = OutOfTheWay(bearing), near = off < Beside + 0.35f + Apiece * Mathf.Min(1, with);
                bool seen = aside && (d.Job != Job.Wait || Mathf.Abs(bearing) < 75f); // one that waits has time to come where you see it, also when you turn
                d.ByYou = toYou && near && !seen ? d.ByYou + dt : 0f;
                bool withYou = near && (seen || d.ByYou > (d.Job == Job.Wait ? 2.5f : 0.7f)); // the sheep may be where it would stand
                // A second one stands behind the first, a little nearer the middle.
                Vector3 goal = toYou ? Player.Feet + Quaternion.Euler(0f, Player.Yaw - ToYourLeft + 6f * Mathf.Min(1, with), 0f) * Vector3.forward * (Beside + Apiece * Mathf.Min(1, with)) : d.Job == Job.Back ? Basket.Position : d.Home;
                var flat = new Vector3(goal.x - d.Root.position.x, 0f, goal.z - d.Root.position.z);
                float dist = flat.magnitude;
                float pace = Pace(d.Index, d.Age);
                d.Pause = Mathf.Max(0f, d.Pause - dt); d.Wag = Mathf.Max(0f, d.Wag - dt);
                float want = d.Pause > 0f || (d.Job == Job.Wait && withYou) ? 0f : toYou ? ChaseSpeed(dist, playerSpeed)
                    : d.Job == Job.Back || dist > 8f ? RunSpeed : dist > 0.2f ? 3f : 0f;
                // Its own pace, only where that still gains on you.
                if (want == RunSpeed && (!toYou || RunSpeed * 0.93f >= playerSpeed + 3f)) want *= pace;
                // Each keeps its own side of the track, and comes in to it at the ends.
                d.Aside = Mathf.MoveTowards(d.Aside, Lanes[d.Index % Lanes.Length] * Mathf.Clamp01((dist - 2.5f) / 5f) * Mathf.Clamp01(d.Speed / RunSpeed), dt * 1.2f);
                d.Speed = Mathf.MoveTowards(d.Speed, want, dt * 18f);
                if (dist > 0.05f)
                {
                    var step = flat / dist * Mathf.Min(dist, d.Speed * dt);
                    var p = d.Root.position + step;
                    // Round what is in the way; one that cannot get by (you may be standing in a corner) jumps it.
                    var on = Solids.Move(new Vector2(p.x - step.x, p.z - step.z), new Vector2(p.x, p.z), 0.22f);
                    d.Stuck = (on - new Vector2(d.Root.position.x, d.Root.position.z)).magnitude < 0.3f * step.magnitude ? d.Stuck + dt : Mathf.Max(0f, d.Stuck - dt * 0.5f);
                    if (d.Stuck < 0.6f) { p.x = on.x; p.z = on.y; }
                    else if (d.Stuck > 1.2f) d.Stuck = 0f;
                    p.y = Player.GroundHeight(p.x, p.z);
                    d.Root.position = p;
                    var face = Quaternion.LookRotation(d.Job == Job.Wait && withYou && off > 0.1f ? -fromYou : flat);
                    d.Root.rotation = Quaternion.RotateTowards(d.Root.rotation, face, 540f * dt);
                }
                else if (d.Job == Job.Home)
                    d.Root.rotation = Quaternion.RotateTowards(d.Root.rotation, Bed(d.Index), 180f * dt);

                // With you and nothing in the bag: it stands by, tail going, until there is a bite. If none comes it goes home.
                if (d.Job == Job.Out && withYou && Cutter.Carry < 1f) { d.Job = Job.Wait; d.Waited = 0f; }
                if (d.Job == Job.Wait)
                {
                    d.Waited += dt; d.Wag = Mathf.Max(d.Wag, 0.2f);
                    if (d.Waited > WaitFor && Cutter.Carry < 1f) { d.Job = Job.Home; d.Waited = 0f; }
                }
                if (toYou && off < 8f) with++; // the next one keeps clear of it
                bool bite = d.Job == Job.Out ? Cutter.Carry >= 1f : d.Job == Job.Wait && (Cutter.Carry >= WorthRunning || (d.Waited > WaitFor && Cutter.Carry >= 1f));
                if (bite && withYou)
                {
                    float take = Mathf.Min(State.DogLoad, Cutter.Carry);
                    Cutter.Carry -= take;
                    d.Load = take; d.Full = Bundle(take / State.DogLoad);
                    d.Job = Job.Back; d.Waited = 0f; d.Pause = TakeSeconds; d.Wag = 1.1f;
                    NoteLoads();
                    Sound?.PlayPuff(); Sound?.PlayBark();
                    Took?.Invoke(take);
                }
                else if (d.Job == Job.Back && dist < 1.2f)
                {
                    Basket.Deposit(d.Load);
                    d.Load = 0f;
                    d.Job = Job.Home;
                    NoteLoads();
                }
                Animate(d, dt);
            }
        }

        void OnDestroy() { foreach (var m in new[] { mouthful, mouthfulFar }) if (m != null) { if (Application.isPlaying) Destroy(m); else DestroyImmediate(m); } }

        /// <summary>How big a bundle this share of a full load makes: even a few locks are seen.</summary>
        public static float Bundle(float share) => Mathf.Lerp(0.50f, 0.78f, Mathf.Pow(Mathf.Clamp01(share), 0.5f));

        /// <summary>The wool swings a little behind the head: up as the dog drops, and from side to side.</summary>
        void Swing(Dog d, float run, float dt)
        {
            bool has = d.Load > 0f;
            d.Grip = Mathf.MoveTowards(d.Grip, has ? 1f : 0f, dt * (has ? 6f : 9f));
            if (d.Wool.gameObject.activeSelf != d.Grip > 0f) d.Wool.gameObject.SetActive(d.Grip > 0f);
            if (d.Grip <= 0f) return;
            d.Wool.localScale = Vector3.one * (d.Full * Mathf.SmoothStep(0.2f, 1f, d.Grip));
            float go = Mathf.Clamp01(d.Speed / 1.5f);
            d.Wool.localRotation = Quaternion.Euler(16f * run + 11f * go * Mathf.Sin(d.Phase - 0.9f), 0f, 6f * go * Mathf.Sin(d.Phase * 0.5f + d.Index) + 9f * Mathf.Clamp01(d.Wag / 0.3f) * Mathf.Sin(d.Age * 24f - 0.6f));
        }

        // Lying like a sphinx: elbows down, forearms flat ahead, hind legs folded under, tail along the grass.
        const float LieDrop = -0.222f;
        static readonly float[] LieFore = { 14f, -79f, -62f }, LieHind = { -30f, 34f, -77f };
        readonly float[] pose = new float[DogRig.Bones];

        /// <summary>
        /// A gallop: the hind legs drive together, then the fore legs reach, while the back folds and
        /// stretches between them. Slower, it is a trot with diagonal pairs. At home the dog lies down.
        /// </summary>
        void Animate(Dog d, float dt)
        {
            if (d.Rig == null) return;
            float run = Mathf.Clamp01(d.Speed / RunSpeed), go = Mathf.Clamp01(d.Speed / 1.5f), gallop = Mathf.SmoothStep(0f, 1f, (run - 0.35f) / 0.35f);
            d.Age += dt;
            d.Phase += dt * Mathf.Lerp(2.0f, 3.2f, run) * 2f * Mathf.PI * (d.Speed > 0.1f ? 1f : 0f) / Size(d.Index); // short legs, quicker steps
            // A wag from side to side: the tail up and going.
            float wag = Mathf.Clamp01(d.Wag / 0.3f);
            bool resting = d.Job == Job.Home && d.Speed < 0.1f;
            d.Rest = Mathf.MoveTowards(d.Rest, resting ? 1f : 0f, dt * (resting ? 1.6f : 5f));
            float lie = Mathf.SmoothStep(0f, 1f, d.Rest);
            float breath = Mathf.Sin(d.Age * 5.5f), stretch = Mathf.Sin(d.Phase) * gallop;

            pose[DogRig.Hips] = 9f * stretch;
            pose[DogRig.Chest] = -7f * stretch;
            pose[DogRig.Neck] = Mathf.Lerp(0f, 20f, run) - 5f * stretch;
            pose[DogRig.Head] = Mathf.Lerp(0f, 4f, run) + 2f * stretch;
            pose[DogRig.Tail] = Mathf.Lerp(0f, 38f, run) + 6f * stretch;
            pose[DogRig.TailEnd] = Mathf.Lerp(0f, 58f, run) + 12f * Mathf.Sin(d.Phase - 1f) * go;
            pose[DogRig.Tail] += 26f * wag * (1f - run); pose[DogRig.TailEnd] += 40f * wag * (1f - run);
            for (int side = 0; side < 2; side++)
            {
                int o = side * DogRig.OtherSide;
                // Where each leg is in its stride: pairs a little apart in the gallop, diagonal in the trot.
                float fore = d.Phase + Mathf.Lerp(side * Mathf.PI, side * 0.55f, gallop);
                float hind = d.Phase + Mathf.Lerp((1 - side) * Mathf.PI, Mathf.PI * 0.85f + side * 0.45f, gallop);
                Stride(fore, go, gallop, out float swing, out float lift);
                pose[DogRig.Fore + o] = swing * 0.85f; pose[DogRig.Fore + 1 + o] = swing + lift * 62f; pose[DogRig.Fore + 2 + o] = swing + lift * 105f;
                Stride(hind, go, gallop, out swing, out lift);
                pose[DogRig.Hind + o] = swing * 0.9f - lift * 22f; pose[DogRig.Hind + 1 + o] = swing + lift * 34f; pose[DogRig.Hind + 2 + o] = swing * 0.9f + lift * 12f;
            }
            if (lie > 0f)
            {
                for (int i = 0; i < pose.Length; i++)
                {
                    int leg = i < DogRig.Fore ? i : DogRig.Fore + (i - DogRig.Fore) % DogRig.OtherSide;
                    float to = leg >= DogRig.Hind ? LieHind[leg - DogRig.Hind] : leg >= DogRig.Fore ? LieFore[leg - DogRig.Fore]
                        : leg == DogRig.Tail ? 32f : leg == DogRig.TailEnd ? 62f : leg == DogRig.Head ? 3f + 0.8f * breath : leg == DogRig.Neck ? 4f + 0.8f * breath : 0f;
                    pose[i] = Mathf.Lerp(pose[i], to, lie);
                }
            }
            // Resting dogs look about now and then; working dogs look where they are going.
            float look = lie * 34f * Mathf.Sin(d.Age * 0.31f) * Mathf.SmoothStep(0f, 1f, Mathf.Sin(d.Age * 0.83f) + 0.4f);
            float bob = (Mathf.Abs(Mathf.Sin(d.Phase + 0.6f)) * 0.045f * gallop - 0.012f) * go;
            Swing(d, run, dt);
            d.Rig.Pose(pose, new Vector3(d.Aside / Size(d.Index), Mathf.Lerp(bob, LieDrop, lie), 0f), look, wag * 38f * Mathf.Sin(d.Age * 24f));
        }

        static float Flat(Vector3 v) => new Vector2(v.x, v.z).magnitude;

        /// <summary>One leg's swing, and how far it is folded up while it comes forward.</summary>
        static void Stride(float phase, float go, float gallop, out float swing, out float lift)
        {
            swing = Mathf.Sin(phase) * Mathf.Lerp(24f, 44f, gallop) * go - 4f * gallop;
            lift = Mathf.Max(0f, -Mathf.Cos(phase)) * Mathf.Lerp(0.55f, 1f, gallop) * go;
        }

        /// <summary>A dog for screenshots (FeelCapture): standing, mid-stride if running, or lying down at home.</summary>
        public static GameObject Display(Transform parent, Vector3 at, Quaternion facing, bool running, bool lying = false, float phase = 1.1f, int index = 0, float carrying = 0f)
        {
            var d = Create(parent);
            var dog = new Dog { Root = new GameObject("Sheepdog").transform, Index = index };
            dog.Root.SetParent(d.transform, false);
            dog.Root.position = at; dog.Root.rotation = facing;
            d.Dress(dog);
            dog.Speed = running ? RunSpeed * Pace(index, phase) : 0f; dog.Phase = phase; dog.Job = lying ? Job.Home : running ? Job.Out : Job.Back; dog.Rest = lying ? 1f : 0f;
            if (carrying > 0f) { dog.Load = carrying; dog.Full = Bundle(carrying); dog.Grip = 1f; dog.Job = Job.Back; }
            d.Animate(dog, 0f);
            d.enabled = false;
            return d.gameObject;
        }

        public int Count => dogs.Count;
        /// <summary>How many have wool in their mouths, seen.</summary>
        public int Carrying => dogs.FindAll(d => d.Wool != null && d.Wool.gameObject.activeSelf).Count;
        /// <summary>How many stand by you for a bite.</summary>
        public int Waiting => dogs.FindAll(d => d.Job == Job.Wait).Count;
        /// <summary>How far off the nearest dog on its way to you is.</summary>
        public float Nearest { get { float to = 999f; foreach (var d in dogs) if (d.Job == Job.Out) to = Mathf.Min(to, Flat(d.Root.position - Player.Feet)); return to; } }
        public int Busy => dogs.FindAll(d => d.Job != Job.Home).Count;
    }
}

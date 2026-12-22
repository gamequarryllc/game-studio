using System.Collections.Generic;
using ShearSize.Economy;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Sheepdogs (economy spec 4, helpers). They lie by the basket; when your bag is
    /// 60% full one runs out to you at 9 m/s, takes up to its load and carries it back
    /// to the basket, so you can keep shearing. Model: tools/blender/dog.py.
    /// </summary>
    public sealed class Dogs : MonoBehaviour
    {
        public const float RunSpeed = 9f, TakeRange = 1.6f, CallAt = 0.6f;

        public GameState State;
        public Cutter Cutter;
        public PlayerController Player;
        public Basket Basket;
        public SoundKit Sound;
        /// <summary>Wool handed to a dog: for the carry view and the bot.</summary>
        public event System.Action<float> Took;

        enum Job { Home, Out, Back }

        sealed class Dog
        {
            public Transform Root, Body;
            public Transform[] Legs = new Transform[4];
            public Job Job;
            public float Load, Phase, Speed;
            public Vector3 Home;
        }

        readonly List<Dog> dogs = new List<Dog>();
        Mesh bodyMesh, legMesh;
        Material material;

        public static Dogs Create(Transform parent)
        {
            var go = new GameObject("Dogs");
            go.transform.SetParent(parent, false);
            var d = go.AddComponent<Dogs>();
            d.bodyMesh = World.MeshBytes.Load("Models/DogBody");
            d.legMesh = World.MeshBytes.Load("Models/DogLeg");
            d.material = Resources.Load<Material>("Materials/Plastic") ?? Resources.Load<Material>("Materials/Prop");
            return d;
        }

        static readonly Vector3[] LegAt =
        {
            new Vector3(0.08f, 0.42f, 0.21f), new Vector3(-0.08f, 0.42f, 0.21f),
            new Vector3(0.08f, 0.42f, -0.25f), new Vector3(-0.08f, 0.42f, -0.25f),
        };

        Dog Spawn(int index)
        {
            var dog = new Dog { Root = new GameObject("Sheepdog" + (index + 1)).transform };
            dog.Root.SetParent(transform, false);
            // Lying in a row beside the basket, facing the sheep.
            dog.Home = Basket.Position + new Vector3(1.6f + 0.9f * index, 0f, 1.4f);
            dog.Root.position = dog.Home;
            dog.Root.rotation = Quaternion.LookRotation(new Vector3(-1f, 0f, -0.6f));
            dog.Body = Part("Body", bodyMesh, dog.Root, Vector3.zero);
            for (int i = 0; i < 4; i++) dog.Legs[i] = Part("Leg" + i, legMesh, dog.Body, LegAt[i]);
            dogs.Add(dog);
            return dog;
        }

        Transform Part(string name, Mesh mesh, Transform parent, Vector3 at)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            go.transform.localPosition = at;
            if (mesh != null && material != null)
            {
                go.AddComponent<MeshFilter>().sharedMesh = mesh;
                go.AddComponent<MeshRenderer>().sharedMaterial = material;
            }
            return go.transform;
        }

        void Update()
        {
            if (State == null) return;
            while (dogs.Count < State.Dogs) Spawn(dogs.Count);
            float dt = Time.deltaTime;

            // Call one dog when the bag passes 60%, unless one is already on its way.
            bool coming = dogs.Exists(d => d.Job == Job.Out);
            if (!coming && Cutter.Carry >= CallAt * Cutter.CarryCap && !Basket.PlayerInRing)
            {
                var free = dogs.Find(d => d.Job == Job.Home);
                if (free != null) { free.Job = Job.Out; Sound?.PlayWhistle(); }
            }

            foreach (var d in dogs)
            {
                Vector3 goal = d.Job == Job.Out ? Player.Feet : d.Job == Job.Back ? Basket.Position : d.Home;
                var flat = new Vector3(goal.x - d.Root.position.x, 0f, goal.z - d.Root.position.z);
                float dist = flat.magnitude;
                float want = d.Job == Job.Home ? (dist > 0.2f ? 3f : 0f) : RunSpeed;
                if (d.Job == Job.Out && dist < TakeRange + 1.5f) want = Mathf.Min(want, 3f);
                d.Speed = Mathf.MoveTowards(d.Speed, want, dt * 18f);
                if (dist > 0.05f)
                {
                    var step = flat / dist * Mathf.Min(dist, d.Speed * dt);
                    var p = d.Root.position + step;
                    p.y = Player.GroundHeight(p.x, p.z);
                    d.Root.position = p;
                    var face = Quaternion.LookRotation(flat);
                    d.Root.rotation = Quaternion.RotateTowards(d.Root.rotation, face, 540f * dt);
                }
                else if (d.Job == Job.Home)
                    d.Root.rotation = Quaternion.RotateTowards(d.Root.rotation, Quaternion.LookRotation(new Vector3(-1f, 0f, -0.6f)), 180f * dt);

                if (d.Job == Job.Out && dist < TakeRange)
                {
                    float take = Mathf.Min(State.DogLoad, Cutter.Carry);
                    Cutter.Carry -= take;
                    d.Load = take;
                    d.Job = Job.Back;
                    Sound?.PlayPuff();
                    Took?.Invoke(take);
                }
                else if (d.Job == Job.Back && dist < 1.2f)
                {
                    Basket.Deposit(d.Load);
                    d.Load = 0f;
                    d.Job = Job.Home;
                }
                Animate(d, dt);
            }
        }

        /// <summary>A rotary gallop: legs swing in pairs, the body pitches and bobs; lying down at home.</summary>
        void Animate(Dog d, float dt)
        {
            float run = Mathf.Clamp01(d.Speed / RunSpeed);
            d.Phase += dt * Mathf.Lerp(2.2f, 3.4f, run) * 2f * Mathf.PI * (d.Speed > 0.1f ? 1f : 0f);
            bool resting = d.Job == Job.Home && d.Speed < 0.1f;
            float swing = d.Speed > 0.1f ? Mathf.Lerp(25f, 55f, run) : 0f;
            float[] offset = { 0f, 0.35f, 0.55f, 0.85f };
            for (int i = 0; i < 4; i++)
            {
                float a = resting ? (i < 2 ? -68f : 67f) : swing * Mathf.Sin(d.Phase + offset[i] * 2f * Mathf.PI);
                d.Legs[i].localRotation = Quaternion.Euler(a, 0f, 0f);
            }
            float bob = d.Speed > 0.1f ? Mathf.Abs(Mathf.Sin(d.Phase)) * 0.06f * run : 0f;
            float pitch = d.Speed > 0.1f ? Mathf.Sin(d.Phase) * 6f * run : 0f;
            d.Body.localPosition = new Vector3(0f, resting ? -0.20f : bob, 0f);
            d.Body.localRotation = Quaternion.Euler(pitch, 0f, 0f);
        }

        /// <summary>A dog for screenshots (FeelCapture): standing, mid-stride if running, or lying down at home.</summary>
        public static GameObject Display(Transform parent, Vector3 at, Quaternion facing, bool running, bool lying = false)
        {
            var d = Create(parent);
            var dog = new Dog { Root = new GameObject("Sheepdog").transform };
            dog.Root.SetParent(d.transform, false);
            dog.Root.position = at; dog.Root.rotation = facing;
            dog.Body = d.Part("Body", d.bodyMesh, dog.Root, Vector3.zero);
            for (int i = 0; i < 4; i++) dog.Legs[i] = d.Part("Leg" + i, d.legMesh, dog.Body, LegAt[i]);
            dog.Speed = running ? RunSpeed : 0f; dog.Phase = 1.1f; dog.Job = lying ? Job.Home : running ? Job.Out : Job.Back;
            d.Animate(dog, 0f);
            d.enabled = false;
            return d.gameObject;
        }

        public int Count => dogs.Count;
        public int Busy => dogs.FindAll(d => d.Job != Job.Home).Count;
    }
}

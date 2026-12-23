using System.Collections.Generic;
using ShearSize.Economy;
using ShearSize.World;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.Play
{
    /// <summary>
    /// What happens to the wool at the camp, to watch: heap, press, bales on the dock, lorries. It only
    /// follows the money (GameState.Tick), which never waits for it: a lorry leaves on every payout and
    /// carries what was paid for. It starts scrappy, with two farmhands (Farmhand.cs): one forks the wool
    /// into the press, the other hauls the bales out of it and throws them onto the lorry, and nothing moves that they don't
    /// move. The lorries queue for one bay. "Baler press" 1 brings the belt, 3 the crane with the dock and a steel screw press, and 7 a hydraulic baler;
    /// "Bigger truck" 1 stakes for a second layer, 4 the long lorry and 8 the semi. The heap grows when the press is too slow, the
    /// bales on the dock when the lorries are too small. Places and roads: WoolYard.
    /// </summary>
    public sealed class WoolLine : MonoBehaviour
    {
        public GameState State;
        public PlayerController Player;
        public SoundKit Sound;
        public System.Action<Vector3, double> Popup; // world point, coins
        public System.Action<string> Hint;

        public const int BeltAt = 1, CraneAt = 3, HydraulicAt = 7, LongAt = 4, SemiAt = 8, DockMax = 12;
        /// <summary>Bales a full lorry carries, for a level of "Bigger truck".</summary>
        public static int Room(int level) => level >= SemiAt ? 16 : level >= LongAt ? 10 : level >= 1 ? 6 : 3;
        /// <summary>Before the crane: a lorry leaves every eight seconds, and one man can't haul out and throw on more than this. The rest of its load it brings along, from a first stop up the lane.</summary>
        public const int ByOneMan = 2;
        /// <summary>The same before the crane, when there is no semi yet: a long lorry's load is the most.</summary>
        public static int RoomByHand(int level) => Mathf.Min(Room(level), Room(LongAt));
        int RoomNow { get { int level = State.Level("truck"); return State.Level("press") >= CraneAt ? Room(level) : RoomByHand(level); } }
        /// <summary>The lorry the farm runs now. A semi has no room to be loaded by hand, so it comes with the crane.</summary>
        Build BuildNow { get { int level = State.Level("truck"); return level >= SemiAt && State.Level("press") >= CraneAt ? Semi : level >= LongAt ? Long : Small; } }
        /// <summary>1 the wooden hand press, 2 the steel screw press, 3 the hydraulic baler.</summary>
        public static int PressLook(int level) => level >= HydraulicAt ? 3 : level >= CraneAt ? 2 : 1;

        // The lorries' own measures (tools/blender/lorry.py, semi.py): x forward from the model's middle, y up, z left.
        // A semi's bed is its trailer, which turns about the king pin; Floor, FirstBale and Bed are in the bed's own axes.
        public sealed class Build
        {
            public float Tail, Front, Rear, Front0, Floor, FirstBale, Axle = 0.432f, FrontOut = 0.875f, RearOut = 0.805f, Pin; public int Row; public string Body, Stakes, Trailer, Wheels = "LorryWheel";
            public Vector3 Pipe, Cab; public float[] TrailerAxles = System.Array.Empty<float>();
            public float Length => Front0 - Tail;
        }
        public static readonly Build Small = new Build { Tail = -2.52f, Rear = -1.45f, Front = 1.70f, Front0 = 2.63f, Floor = 1.03f, FirstBale = -0.56f, Row = 3, Pipe = new Vector3(-2.57f, 0.42f, -0.36f), Body = "LorrySmall", Stakes = "LorrySmallStakes" };
        public static readonly Build Long = new Build { Tail = -4.07f, Rear = -2.62f, Front = 1.70f, Front0 = 2.69f, Floor = 1.03f, FirstBale = -0.56f, Row = 5, Pipe = new Vector3(-4.12f, 0.42f, -0.36f), Body = "LorryLong", Stakes = "LorryLongStakes" };
        public static readonly Build Semi = new Build
        {
            Tail = -6.45f, Rear = -1.10f, Front = 1.70f, Front0 = 2.71f, Floor = 1.42f, FirstBale = 0.20f, Row = 8, Axle = 0.497f, FrontOut = 0.90f, RearOut = 0.80f, Pin = -0.85f, Pipe = new Vector3(-0.36f, 0.47f, -1.04f),
            Cab = new Vector3(1.35f, 0f, 0.52f), Body = "SemiTractor", Trailer = "SemiTrailer", Wheels = "SemiWheel", TrailerAxles = new[] { -3.80f, -5.05f },
        };
        const float Pitch = 0.75f, High = 0.68f;

        // ---- the parts -------------------------------------------------------------------------

        sealed class Lorry
        {
            public Transform Root, Bed; public readonly List<Transform> Wheels = new List<Transform>(); // the front two first
            public Build Of; public int Room, Bay; public float S, Speed, Rolled; public bool Leaving, Parked;
            public bool Sold; public float Waits; // paid for, and standing a moment longer for its last bale
            public readonly List<Bale> Load = new List<Bale>(); public Transform Loose;
            public int Aboard; // bales it came with, part of its own model
            public int Count => Aboard + Load.Count; public float LooseTo;
            public Vector2 Tail; // a metre in from it
            public Solids.Mover Solid, Behind; public bool New; public float Puffs, Tooted = -9f, Sway;
        }

        sealed class Bale { public Transform T; public Vector3 From; public Quaternion Turn; public float Age, Takes; public Vector3 To; public Quaternion ToTurn; public Transform In; public int Way, Spot; public float Hop; }

        readonly List<Lorry> lorries = new List<Lorry>();
        readonly List<Bale> dock = new List<Bale>(), moving = new List<Bale>();
        readonly Stack<Bale> spare = new Stack<Bale>();
        readonly Dictionary<string, Mesh> meshes = new Dictionary<string, Mesh>();
        Material prop, lorryPaint, wool, smokeMat, coinMat;
        MaterialPropertyBlock block;
        Mesh fluff, coin; Texture2D puff;
        Transform heap, press, ram, belt, crane, jib, trolley, rope, hook, rollway, dockT, ramRope, trodden;
        Farmhand forker, loader; Material cloth;
        readonly List<Transform> slats = new List<Transform>(), riding = new List<Transform>(), tossed = new List<Transform>();
        ParticleSystem smoke, coins;
        bool built, seen;
        int press0 = -1;

        Mesh Model(string name) => meshes.TryGetValue(name, out var m) ? m : meshes[name] = MeshBytes.Load("Models/" + name);

        Transform Part(string name, Mesh mesh, Material material, Transform parent)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            if (mesh != null) { go.AddComponent<MeshFilter>().sharedMesh = mesh; go.AddComponent<MeshRenderer>().sharedMaterial = material; }
            return go.transform;
        }

        static Vector3 On(Vector2 p, float y = 0f) => new Vector3(p.x, Land.Height(p.x, p.y) + y, p.y);
        static Quaternion Facing(Vector2 d) => WoolYard.Facing(d);

        public void Init()
        {
            prop = Resources.Load<Material>("Materials/Prop"); lorryPaint = Resources.Load<Material>("Materials/Lorry"); wool = Resources.Load<Material>("Materials/Tuft"); cloth = Resources.Load<Material>("Materials/Farmhand");
            block = new MaterialPropertyBlock();
            fluff = Tufts.FluffMesh(5);
            heap = Wool("WoolPile", transform); heap.position = On(WoolYard.Heap); heap.gameObject.SetActive(false);
            State.Sent += Sent;
        }

        Transform Wool(string name, Transform parent)
        {
            var t = Part(name, fluff, wool, parent);
            block.Clear(); block.SetFloat("_Detail", 0.7f); block.SetColor("_BaseColor", new Color(0.88f, 0.87f, 0.83f));
            t.GetComponent<MeshRenderer>().SetPropertyBlock(block);
            return t;
        }

        void OnDestroy()
        {
            if (State != null) State.Sent -= Sent;
            foreach (var l in lorries) Unsolid(l);
            if (forker != null) { Solids.Movers.Remove(forker.Solid); Solids.Movers.Remove(loader.Solid); }
            foreach (var o in new Object[] { fluff, coin, puff, smokeMat, coinMat }) if (o != null) Destroy(o);
        }

        /// <summary>One of each kind of thing the camp will have, far out of sight, for FirstLook to go by. The caller destroys it.</summary>
        public GameObject Samples()
        {
            if (smoke == null) Particles();
            var all = new GameObject("CampSamples"); all.transform.SetParent(transform, false); all.transform.position = Vector3.down * 200f;
            new Farmhand(all.transform, cloth, 0);
            Part("Lorry", Model("LorrySmall"), lorryPaint, all.transform);
            return all;
        }

        // ---- the camp's own machines ----------------------------------------------------------------

        void BuildCamp()
        {
            built = true;
            press = Part("Baler", null, null, transform);
            press.SetPositionAndRotation(On(WoolYard.Press), WoolYard.PressTurn);
            SetPress(PressLook(State.Level("press")));
            Solids.Add(press.gameObject, Solids.Layer.Baler); lorryNow = BuildNow;
            for (int i = 0; i < 2; i++) { var t = Wool("Tossed", transform); t.gameObject.SetActive(false); tossed.Add(t); }
            Hire();
            if (smoke == null) Particles();
            // One standing in the first bay, one about to pull into the second, one on the lane: a load every eight seconds from the start.
            bool hand = State.Level("press") < CraneAt; if (!hand) Platform(); var first = WoolYard.Routes[WoolYard.ByHand];
            for (int i = 0; i < 3; i++)
            {
                var l = Come(hand ? WoolYard.ByHand : i % 2);
                l.S = hand ? i == 0 ? first.Stop : i == 1 ? first.Stop - Queue : first.Hold - 60f : i == 0 ? WoolYard.Routes[0].Stop : i == 1 ? WoolYard.Routes[1].Hold : WoolYard.Routes[0].Hold - 60f; Stand(l, 0f);
            }
            // The first load leaves before a new camp can have a bale ready: that lorry is full when it is first seen.
            if (hand) while (lorries[0].Count < lorries[0].Room) Load(lorries[0], NewBale(), 0f, 0);
            called = false;
            made = Mathf.Min(hand ? 1 : DockMax, Mathf.FloorToInt((float)(State.Pressed / (hand ? HandUnit : Unit))));
            for (; made >= 1f; made--) if (hand) InThePress(NewBale()); else Settle(NewBale(), dock.Count);
            press0 = -1;
        }

        /// <summary>The dock where the crane finds its bales, and the rollers that bring them there.</summary>
        void Platform()
        {
            if (dockT != null) return;
            dockT = Part("Dock", Model("Dock"), prop, transform); dockT.SetPositionAndRotation(On(WoolYard.Dock), Facing(WoolYard.Travel));
            rollway = Part("Rollway", Model("Rollway"), prop, transform); rollway.SetPositionAndRotation(On(WoolYard.Press), WoolYard.PressTurn); rollway.gameObject.SetActive(look < 3);
        }

        int look; float landing = 1f, shut; Build lorryNow; Transform inHopper;
        SwingDoor door; float open; bool pulls; // the press's door and how far open it is; he has hold of its handle
        /// <summary>Something covers the camp (the shop): a new baler waits until the player can see it come.</summary>
        public System.Func<bool> Hidden;

        const float Nearer = -0.42f; // balers.py: the hydraulic one stands off the wool behind it, its door at the dock

        /// <summary>Puts up the press of this look, in the place of the last one.</summary>
        void SetPress(int which)
        {
            look = which; door?.Turn(0f); open = 0f; pulls = false; // the next one is made from the model as it stands
            foreach (Transform t in press) { t.gameObject.SetActive(false); Destroy(t.gameObject); }
            string name = which == 1 ? "Baler" : "Baler" + which; door = SwingDoor.Of(Model(name), "Models/" + name);
            var body = Part("BalerBody", Model(name), prop, press); ramRope = null; inHopper = null;
            ram = Part("PressRam", Model(which == 1 ? "PressRam" : name + "Ram"), prop, press);
            if (which == 1)
            {
                body.localPosition = WoolYard.PressFrom;
                ramRope = Part("RamRope", RopeMesh(), prop, press); ramRope.localPosition = new Vector3(0f, RamTop, 0f);
            }
            else
            {
                // Steel: next to none of the props' wood grain.
                block.Clear(); block.SetFloat("_Grain", 0.12f);
                body.GetComponent<MeshRenderer>().SetPropertyBlock(block); ram.GetComponent<MeshRenderer>().SetPropertyBlock(block);
            }
            trodden = Wool("WoolInThePress", press);
            if (which == 3) { inHopper = Wool("WoolInTheHopper", press); inHopper.localPosition = new Vector3(0.2f + Nearer, 1.22f, 0.05f); }
        }

        /// <summary>The bigger baler drops into the old one's place: a clank, and a cloud of dust.</summary>
        void NewPress()
        {
            SetPress(PressLook(State.Level("press"))); if (rollway != null) rollway.gameObject.SetActive(look < 3);
            press.localScale = Vector3.one; press.position = On(WoolYard.Press);
            Solids.Clear(Solids.Layer.Baler);
            foreach (var t in new[] { press, belt, crane }) if (t != null) Solids.Add(t.gameObject, Solids.Layer.Baler);
            landing = 0f; thump = 0f;
        }

        void Dust(Vector3 at, int n, float wide)
        {
            if (smoke == null || Near(at) < 0.02f) return;
            for (int i = 0; i < n; i++)
            {
                float a = Random.value * Mathf.PI * 2f, g = Random.Range(0.62f, 0.78f); var d = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a));
                smoke.Emit(new ParticleSystem.EmitParams
                {
                    position = at + d * wide + Vector3.up * Random.Range(0.1f, 0.5f), velocity = d * Random.Range(0.8f, 2.2f) + Vector3.up * Random.Range(0.3f, 1.1f), startSize = Random.Range(0.6f, 1.1f), startLifetime = Random.Range(0.9f, 1.7f),
                    startColor = new Color(g, g * 0.95f, g * 0.86f, 0.55f), rotation = Random.value * 360f,
                }, 1);
            }
        }

        /// <summary>
        /// A bigger lorry was bought. Those standing here drive off with their loads as always; those still far off on
        /// the lane are the new kind already, and the first of them toots as it pulls in.
        /// </summary>
        void NewLorry()
        {
            lorryNow = BuildNow; bool first = true;
            for (int i = 0; i < lorries.Count; i++)
            {
                var l = lorries[i];
                if (l.Leaving || l.Parked || l.S > WoolYard.Routes[l.Bay].Hold - 25f || Player != null && (Player.Feet - l.Root.position).magnitude < 45f) continue;
                Unsolid(l); Destroy(l.Root.gameObject);
                var n = Make(l.Bay); n.S = l.S; n.Speed = l.Speed; n.New = first; first = false; lorries[i] = n; Stand(n, 0f);
            }
            bringsNew = first;
        }
        bool bringsNew;

        /// <summary>Everything the owned levels bring, put up when they are bought.</summary>
        void Upgrades()
        {
            int level = State.Level("press");
            if (BuildNow != lorryNow) NewLorry();
            if (PressLook(level) != look && (Hidden == null || !Hidden())) NewPress();
            if (level == press0) return;
            press0 = level;
            bool wantBelt = level >= BeltAt, wantCrane = level >= CraneAt;
            if (wantBelt && belt == null)
            {
                belt = Part("Elevator", Model("Elevator"), prop, transform); belt.SetPositionAndRotation(On(WoolYard.Belt), Facing(WoolYard.Travel));
                for (int i = 0; i < 16; i++) slats.Add(Part("Slat", Model("ElevatorSlat"), prop, belt));
                for (int i = 0; i < 7; i++) riding.Add(Wool("OnTheBelt", belt));
                Solids.Add(belt.gameObject, Solids.Layer.Baler);
                foreach (var t in tossed) t.gameObject.SetActive(false);
            }
            if (wantCrane && crane == null)
            {
                crane = Part("Crane", Model("CraneBase"), prop, transform); crane.position = On(WoolYard.Crane);
                Solids.Add(crane.gameObject, Solids.Layer.Baler);
                jib = Part("CraneJib", Model("CraneJib"), prop, crane);
                trolley = Part("CraneTrolley", Model("CraneTrolley"), prop, jib);
                rope = Part("CraneRope", RopeMesh(), prop, jib);
                hook = Part("CraneHook", Model("CraneHook"), prop, jib);
                Swing(1f);
                Platform(); HandOver();
            }
        }

        /// <summary>A new sheep, or another save: back to what the state says.</summary>
        public void Clear()
        {
            foreach (var l in lorries) { Unsolid(l); Destroy(l.Root.gameObject); }
            lorries.Clear(); dock.Clear(); moving.Clear(); spare.Clear(); slung.Clear(); slats.Clear(); riding.Clear(); tossed.Clear();
            foreach (var t in new[] { press, belt, crane, rollway, dockT }) if (t != null) Destroy(t.gameObject);
            foreach (var t in GetComponentsInChildren<Transform>()) if (t != transform && t.parent == transform && t != heap && (t.name == "Bale" || t.name == "Tossed")) Destroy(t.gameObject);
            press = belt = crane = rollway = dockT = jib = null; held = null; job = Job.Wait; pulls = false; forkful = 0f; shovelling = false; thrown = -1f;
            if (forker != null) forker.Shown = loader.Shown = false; built = false; press0 = -1; made = 0f; lift = Lift.Rest;
            if (smoke != null) { Destroy(smoke.gameObject); Destroy(coins.gameObject); smoke = coins = null; }
            Solids.Clear(Solids.Layer.Baler);
        }

        static Mesh RopeMesh()
        {
            // A square rod one metre down from its top, stretched to length.
            var v = new List<Vector3>(); var n = new List<Vector3>(); var c = new List<Color32>(); var t = new List<int>();
            for (int k = 0; k < 4; k++)
            {
                float a = k * Mathf.PI / 2f, b = a + Mathf.PI / 2f, m = a + Mathf.PI / 4f; const float r = 0.014f; int o = v.Count;
                v.Add(new Vector3(Mathf.Cos(a) * r, 0f, Mathf.Sin(a) * r)); v.Add(new Vector3(Mathf.Cos(b) * r, 0f, Mathf.Sin(b) * r));
                v.Add(new Vector3(Mathf.Cos(b) * r, -1f, Mathf.Sin(b) * r)); v.Add(new Vector3(Mathf.Cos(a) * r, -1f, Mathf.Sin(a) * r));
                for (int q = 0; q < 4; q++) { n.Add(new Vector3(Mathf.Cos(m), 0f, Mathf.Sin(m))); c.Add(new Color32(52, 48, 44, 150)); }
                t.AddRange(new[] { o, o + 1, o + 2, o, o + 2, o + 3 });
            }
            var mesh = new Mesh { name = "Rope" }; mesh.SetVertices(v); mesh.SetNormals(n); mesh.SetColors(c); mesh.SetTriangles(t, 0); mesh.RecalculateBounds();
            return mesh;
        }

        // ---- each frame -------------------------------------------------------------------------------

        /// <summary>Wool in one bale as drawn: a full lorry is always Room bales.</summary>
        double Unit => State.TruckLoad / RoomNow;
        /// <summary>Wool in one bale that the loader hauls out: with the press at work there are always his two for each lorry, also when the lorries are far too big for the press.</summary>
        double HandUnit => System.Math.Min(Unit, State.PressRate * GameState.TruckEvery / (ByOneMan * 1.2));
        float made, thump, beltAt;
        const float RamTop = 2.66f;
        float swell, heapNow;

        /// <summary>`pressed` is the wool that went through the press in this step.</summary>
        public void Step(double pressed, float dt)
        {
            if (!State.Baler) { if (built) Clear(); ShowHeap(dt); return; }
            if (!built) BuildCamp();
            Upgrades();
            ShowHeap(dt);
            bool busy = State.Pile > 0.5 || pressed > 0.0;
            RunPress(busy, dt); if (belt != null) RunBelt(busy, dt); Forking(busy, dt);
            bool hand = crane == null;
            made = Mathf.Min(hand ? 2 : DockMax, made + (float)(pressed / (hand ? HandUnit : Unit)));
            while (made >= 1f)
            {
                if (hand && dock.Count > 0) break; // it stays wool in the press until he has taken the last one out
                made--;
                if (dock.Count >= DockMax) continue; // it shows full: more would only be a taller wall
                var b = NewBale(); if (hand) { InThePress(b); continue; }
                b.T.SetPositionAndRotation(press.TransformPoint(look == 3 ? new Vector3(-0.30f + Nearer, 0.32f, 0f) : new Vector3(0f, 0.30f, 0.07f)), press.rotation);
                if (look != 3) b.T.localScale = new Vector3(0.85f, 0.95f, Squeezed);
                Settle(b, dock.Count, 1.0f, look == 3 ? 0 : 2); if (look != 3) b.Age = -OpensIn * 0.8f; // the hydraulic one's door is at the dock, and stands open
            }
            for (int i = moving.Count - 1; i >= 0; i--) if (Move(moving[i], dt)) moving.RemoveAt(i);
            Lorries(dt);
            if (crane != null) RunCrane(dt); else { Loader(dt * Haste()); foreach (var l in lorries) Shove(l); }
            SeeOff(dt);
            Door(dt);
        }

        void ShowHeap(float dt)
        {
            double w = State.Baler ? State.Pile : 0;
            heap.gameObject.SetActive(w > 0.5);
            float r = Mathf.Pow((float)w * 0.01f, 1f / 3f) * 1.15f;
            if (r > 1.5f) r = 1.5f + 0.55f * Mathf.Log(r / 1.5f); // a wool mountain would bury the camp
            // It grows with every load, but goes down by the forkful, not all at once when a lorry leaves.
            heapNow = r > heapNow || w <= 0.5 ? r : Mathf.MoveTowards(heapNow, r, dt * 0.12f); r = heapNow;
            heap.localScale = new Vector3(r * 2f, r * 1.7f, r * 2f);
        }

        float Near(Vector3 p) => Player == null ? 1f : Mathf.Clamp01(1.15f / (1f + (Player.Feet - p).sqrMagnitude / 196f) - 0.05f);

        void RunPress(bool busy, float dt)
        {
            // Down hard, up slowly. Deeper levels thump faster.
            float every = Mathf.Lerp(1.5f, 0.55f, State.Level("press") / 10f), was = thump;
            if (busy || thump > 0.02f) thump += dt / every;
            bool hit = was < 0.16f && thump >= 0.16f;
            if (thump >= 1f) thump = busy ? thump % 1f : 0f;
            float down = thump < 0.16f ? thump / 0.16f : 1f - Mathf.SmoothStep(0f, 1f, (thump - 0.16f) / 0.84f);
            float push = down * down;
            // The wool under it is pressed flat, and swells again as more falls in.
            float full = busy ? 1f : 0.35f; swell = Mathf.MoveTowards(swell, full, dt * 0.8f);
            if (look == 3)
            {
                // Lying down: the ram runs along the floor and shuts the hopper's throat as it goes.
                float at = Mathf.Lerp(0.92f, 0.22f, push), deep = at + 0.45f;
                ram.localPosition = new Vector3(at + Nearer, 0.36f, 0f);
                trodden.localPosition = new Vector3(-0.45f + Nearer + deep * 0.5f, 0.60f, 0f); trodden.localScale = new Vector3(deep, 0.30f + 0.45f * swell, 1.15f);
                inHopper.localScale = new Vector3(1.05f, 0.25f + 0.55f * swell, 1.15f) * (1f - 0.12f * push);
            }
            else
            {
                float at = look == 1 ? 1.72f - 0.40f * push : Mathf.Lerp(1.50f, 0.72f, push), tall = look == 1 ? Mathf.Min(0.34f * swell, at - 1.30f) : 0.34f * swell * (1f - 0.7f * push);
                ram.localPosition = new Vector3(0f, at, 0f); if (ramRope != null) ramRope.localScale = new Vector3(1f, RamTop - at - 0.88f, 1f);
                trodden.localPosition = new Vector3(0f, look == 1 ? 1.26f : at - 0.05f - 0.75f * tall, 0f); trodden.localScale = new Vector3(0.62f + 0.10f * down, Mathf.Max(0.05f, tall) * 1.5f, 0.52f + 0.08f * down);
            }
            float shake = thump >= 0.16f && thump < 0.5f ? Mathf.Exp(-(thump - 0.16f) * 12f) : 0f;
            float drop = 0f;
            if (landing < 1f)
            {
                landing = Mathf.Min(1f, landing + dt / 0.38f); drop = 1.1f * (1f - landing * landing);
                if (landing >= 1f) { shut = 1f; Dust(press.position, 34, 1.0f); Sound?.PlayClank(Near(press.position)); Sound?.PlayThump(Near(press.position)); }
            }
            shut = Mathf.MoveTowards(shut, 0f, dt * 2.2f); shake = Mathf.Max(shake, shut * shut);
            press.position = On(WoolYard.Press, drop) + new Vector3(Mathf.Sin(Time.time * 95f), 0f, Mathf.Cos(Time.time * 83f)) * 0.012f * shake;
            press.localScale = new Vector3(1f + 0.012f * shake, 1f - 0.02f * shake, 1f + 0.012f * shake);
            if (hit) Sound?.PlayThump(Near(press.position));
        }

        /// <summary>The loader pulls it open for each bale, or the ram's next bale pushes it; when the bale is out it falls shut.</summary>
        void Door(float dt)
        {
            if (door == null) return;
            bool wide = pulls || job == Job.Haul && Vector2.Dot(end - WoolYard.Press, WoolYard.Travel) < 0.45f;
            if (crane != null) { wide = false; foreach (var b in moving) wide |= b.Way == 2 && b.Age < 0.42f * b.Takes; }
            open = Mathf.MoveTowards(open, wide ? 1f : 0f, dt / (wide ? OpensIn : 0.55f));
            door.Turn(108f * (wide ? Mathf.SmoothStep(0f, 1f, open) : open * open * (3f - 2f * open)));
        }
        const float OpensIn = 0.36f;

        static readonly Vector2 BeltFrom = new Vector2(0.15f, 0.42f), BeltTo = new Vector2(2.62f, 2.02f);

        void RunBelt(bool busy, float dt)
        {
            var way = BeltTo - BeltFrom; float length = way.magnitude; way /= length;
            if (busy) beltAt += dt * Mathf.Lerp(1.1f, 2.4f, State.Level("press") / 10f);
            var tilt = Quaternion.Euler(0f, 0f, Mathf.Atan2(way.y, way.x) * Mathf.Rad2Deg);
            for (int i = 0; i < slats.Count; i++)
            {
                float s = (beltAt + i * length / slats.Count) % length;
                slats[i].localPosition = BeltFrom + way * s; slats[i].localRotation = tilt;
            }
            for (int i = 0; i < riding.Count; i++)
            {
                float s = (beltAt + i * length / riding.Count) % length, wide = 0.34f + 0.1f * ((i * 7) % 5) / 5f;
                riding[i].gameObject.SetActive(busy);
                riding[i].localPosition = (Vector3)(BeltFrom + way * s) + new Vector3(0f, 0.12f, ((i * 5) % 3 - 1) * 0.06f);
                riding[i].localRotation = Quaternion.Euler(0f, i * 77f, 0f) * tilt;
                riding[i].localScale = Vector3.one * wide * Mathf.Clamp01(s / 0.25f) * Mathf.Clamp01((length - s) / 0.2f + 0.3f);
            }
        }

        // ---- bales ------------------------------------------------------------------------------------

        Bale NewBale()
        {
            var b = spare.Count > 0 ? spare.Pop() : new Bale { T = Part("Bale", Model("Bale"), lorryPaint, transform) };
            b.T.gameObject.SetActive(true); b.T.localScale = Vector3.one; Lifted(b.T, 0.4f);
            return b;
        }

        void Lifted(Transform t, float by) { block.Clear(); block.SetFloat("_Lift", by); if (t.TryGetComponent<MeshRenderer>(out var r)) r.SetPropertyBlock(block); }

        void Away(Bale b) { b.T.gameObject.SetActive(false); b.T.SetParent(transform, true); spare.Push(b); }

        static Vector3 DockSpot(int k) => new Vector3((k % 3 - 1) * 0.80f, 0.16f + k / 3 * High, 0f);

        /// <summary>To its place on the dock.</summary>
        void Settle(Bale b, int k, float takes = 0f, int way = 0)
        {
            dock.Add(b);
            Send(b, dockT, DockSpot(k), Quaternion.Euler(0f, (k * 37 % 7 - 3) * 1.6f + (k % 2) * 180f, 0f), takes, way);
        }

        void Send(Bale b, Transform to, Vector3 at, Quaternion turn, float takes, int way)
        {
            b.T.SetParent(to, true); b.In = to; b.To = at; b.ToTurn = turn; b.From = b.T.localPosition; b.Turn = b.T.localRotation; b.Age = 0f; b.Takes = takes; b.Way = way;
            if (takes <= 0f) { b.T.localPosition = at; b.T.localRotation = turn; moving.Remove(b); }
            else if (!moving.Contains(b)) moving.Add(b);
        }

        /// <summary>Way 0 slides over with a small hop, 1 is thrown, 2 squeezes out of the press and rolls round its corner. True when there.</summary>
        bool Move(Bale b, float dt)
        {
            b.Age += dt; float t = Mathf.Clamp01(b.Age / b.Takes);
            if (b.Way == 1)
            {
                // Thrown: up and over, and it slides the last of it.
                b.T.localPosition = Vector3.Lerp(b.From, b.To, t * (1.25f - 0.25f * t)) + Vector3.up * b.Hop * 4f * t * (1f - t);
                b.T.localRotation = Quaternion.Slerp(b.Turn, b.ToTurn, Mathf.Clamp01(t * 1.3f)) * Quaternion.Euler(0f, 0f, -9f * Mathf.Sin(t * Mathf.PI));
            }
            else if (b.Way == 2)
            {
                // Lengthwise out of the door as the ram pushes, then round on the rollers.
                float o = Mathf.Clamp01(t / 0.35f), e = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01((t - 0.30f) / 0.70f));
                var q = WoolYard.Rollway(e); if (t < 0.35f) q.y = Mathf.Lerp(0.07f, q.y, Mathf.Sqrt(o));
                var on = b.In.InverseTransformPoint(press.TransformPoint(new Vector3(q.x, 0f, q.y))); on.y = 0f;
                float end = Mathf.SmoothStep(0f, 1f, (e - 0.6f) / 0.4f), up = Mathf.Lerp(0.30f, 0.17f, Mathf.Clamp01(e * 4f));
                b.T.localPosition = Vector3.Lerp(on, new Vector3(b.To.x, 0f, b.To.z), end) + Vector3.up * (Mathf.Lerp(up, b.To.y, end) + (b.To.y > 0.3f ? 0.35f * Mathf.Sin(e * Mathf.PI) : 0f));
                b.T.localRotation = Quaternion.Slerp(b.Turn, b.ToTurn, Mathf.SmoothStep(0f, 1f, e * 1.15f)); b.T.localScale = new Vector3(Mathf.Lerp(0.85f, 1f, e * 4f), Mathf.Lerp(0.95f, 1f, e * 4f), Mathf.Lerp(Squeezed, 1f, o));
            }
            else
            {
                float e = Mathf.SmoothStep(0f, 1f, t);
                b.T.localPosition = Vector3.Lerp(b.From, b.To, e) + Vector3.up * 0.22f * Mathf.Sin(t * Mathf.PI);
                b.T.localRotation = Quaternion.Slerp(b.Turn, b.ToTurn, e);
            }
            if (t >= 1f) { b.T.localPosition = b.To; b.T.localRotation = b.ToTurn; }
            return t >= 1f;
        }

        // ---- the lorries ------------------------------------------------------------------------------

        int lastBay; bool called;
        const float Queue = 7.4f; // at the hand-loaded bay they stand closer
        /// <summary>From one lorry to the next on the lane, tail to tail: the one behind and a gap.</summary>
        static float Between(Lorry behind) => Mathf.Max(9.5f, behind.Of.Length + 2.75f);
        /// <summary>Where it waits for its bay: a semi further back, its nose where a long lorry's would be.</summary>
        static float Hold(Lorry l) => WoolYard.Routes[l.Bay].Hold - Mathf.Max(0f, l.Of.Length - Long.Length);

        Lorry Come(int bay)
        {
            lastBay = bay == WoolYard.ByHand ? 0 : bay;
            var l = Make(bay); l.New = bringsNew; bringsNew = false;
            lorries.Add(l);
            Stand(l, 0f);
            return l;
        }

        Lorry Make(int bay)
        {
            var of = BuildNow; int level = State.Level("truck");
            var l = new Lorry { Bay = bay, Room = RoomNow, Of = of };
            if (bay == WoolYard.ByHand) l.Aboard = Mathf.Max(0, l.Room - ByOneMan);
            l.Root = l.Bed = Part("Lorry", WithBales(of, l.Aboard), lorryPaint, transform);
            if (of.Cab != Vector3.zero) { block.Clear(); block.SetVector("_Cab", of.Cab); l.Root.GetComponent<MeshRenderer>().SetPropertyBlock(block); }
            if (level >= 1 && of.Stakes != null) Part("Stakes", Model(of.Stakes), lorryPaint, l.Root);
            if (of.Trailer != null) { l.Bed = Part("Trailer", Model(of.Trailer), lorryPaint, l.Root); l.Bed.localPosition = new Vector3(of.Pin, 0f, 0f); }
            void Pair(Transform under, float x, bool front)
            {
                for (int side = 1; side >= -1; side -= 2)
                {
                    var w = Part("Wheel", Model(of.Wheels + (front ? "F" : "R")), lorryPaint, under);
                    w.localPosition = new Vector3(x, of.Axle, (front ? of.FrontOut : of.RearOut) * side);
                    Lifted(w, of.Axle); l.Wheels.Add(w);
                }
            }
            Pair(l.Root, of.Front, true); Pair(l.Root, of.Rear, false);
            foreach (float x in of.TrailerAxles) Pair(l.Bed, x, false);
            l.Loose = Wool("Loose", l.Bed); l.Loose.gameObject.SetActive(false);
            l.Solid = new Solids.Mover { Radius = 1.12f };
            Solids.Movers.Add(l.Solid);
            if (of.Trailer != null) { l.Behind = new Solids.Mover { Radius = 1.12f }; Solids.Movers.Add(l.Behind); }
            return l;
        }

        /// <summary>A lorry with bales on it already, as one mesh: they cost no draw call and no shadow of their own.</summary>
        Mesh WithBales(Build of, int n)
        {
            var body = Model(of.Body); if (n == 0) return body;
            string name = of.Body + "+" + n; if (meshes.TryGetValue(name, out var m) && m != null) return m;
            var bale = Model("Bale"); var v = new List<Vector3>(body.vertices); var nn = new List<Vector3>(body.normals); var c = new List<Color32>(body.colors32); var t = new List<int>(body.triangles);
            var bv = bale.vertices; var bn = bale.normals; var bc = bale.colors32; var bt = bale.triangles;
            for (int k = 0; k < n; k++)
            {
                // By hand and not with CombineMeshes: a normal's length is how shaded the point is.
                int o = v.Count; var at = Slot(of, k); var turn = Turned(k);
                for (int i = 0; i < bv.Length; i++) { v.Add(at + turn * bv[i]); nn.Add(turn * bn[i]); }
                c.AddRange(bc); foreach (int i in bt) t.Add(o + i);
            }
            m = new Mesh { name = name, indexFormat = v.Count > 65000 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
            m.SetVertices(v); m.SetNormals(nn); m.SetColors(c); m.SetTriangles(t, 0); m.RecalculateBounds(); return meshes[name] = m;
        }

        /// <summary>The lorry being loaded: of those standing in a bay, the one that has stood there longest.</summary>
        Lorry Loading { get { foreach (var l in lorries) if (l.Parked && !l.Leaving) return l; return null; } }
        Lorry InBay(int bay, Lorry but) { foreach (var l in lorries) if (l != but && l.Bay % 2 == bay % 2 && (l.Parked || l.Leaving && l.S < WoolYard.Routes[bay].Stop + 9f || !l.Leaving && l.S > WoolYard.Routes[bay].Hold + 0.5f)) return l; return null; }

        void Lorries(float dt)
        {
            if (LaneGate.Instance != null)
            {
                var g = LaneGate.Instance.transform.position; bool near = false;
                foreach (var l in lorries) { var d = l.Root.position - g; near |= Mathf.Abs(d.x) < 19f && Mathf.Abs(d.z) < 9f && (l.Leaving ? d.x < 7f : d.x > -7f); }
                LaneGate.Instance.Wanted = near;
            }
            // Two seconds before each load leaves, one more sets out, for the bays in turn; it is over the narrow bridge before the one that leaves.
            if (State.TruckTimer < 1f) called = false;
            else if (!called && State.TruckTimer >= GameState.TruckEvery - 2f)
            {
                called = true;
                int here = 0; foreach (var l in lorries) if (!l.Leaving) here++;
                if (here < 4) Come(crane == null ? WoolYard.ByHand : 1 - lastBay);
            }
            for (int i = 0; i < lorries.Count; i++)
            {
                var l = lorries[i]; var r = WoolYard.Routes[l.Bay];
                if (!l.Parked)
                {
                    bool hand = l.Bay == WoolYard.ByHand;
                    float to = l.Leaving ? r.Length + 50f : hand || InBay(l.Bay, l) == null ? r.Stop : Hold(l);
                    // Not into the one in front: the two roads in are one until the last bend.
                    if (!l.Leaving) foreach (var o in lorries) if (o != l && !o.Leaving && !o.Parked && (o.S > l.S || o.S == l.S && lorries.IndexOf(o) < i)) to = Mathf.Min(to, Mathf.Max(l.S, o.S - (hand && o.Bay == l.Bay && o.S > r.Hold ? Queue : Between(l))));
                    // Up to the tail of the one being loaded by hand, and in as it pulls out.
                    if (hand && !l.Leaving) foreach (var o in lorries) if (o != l && o.Bay == l.Bay && (o.Parked || o.Leaving && o.S < r.Stop + Queue)) to = Mathf.Min(to, Mathf.Max(l.S, o.S - Queue));
                    float most = Pace(l, r), left = Mathf.Max(0f, to - l.S);
                    most = Mathf.Min(most, Mathf.Sqrt(2f * 4.2f * left));
                    if (InTheWay(l)) most = 0f;
                    l.Speed = Mathf.MoveTowards(l.Speed, most, (most < l.Speed ? 11f : 4.6f) * dt);
                    float go = Mathf.Min(l.Speed * dt, left);
                    l.S += go; l.Rolled += go;
                    if (!l.Leaving && r.Stop - l.S < 0.05f)
                    {
                        l.S = r.Stop; l.Speed = 0f; l.Parked = true; l.Sway = 1f;
                        if (l.New) { l.New = false; Sound?.PlayHonk(0.7f * Near(l.Root.position)); Dust(l.Root.position, 16, 1.3f); }
                        lorries.RemoveAt(i); lorries.Add(l); i--; // last in, last loaded
                        Stand(l, dt);
                        continue;
                    }
                    if (l.Leaving && l.S >= r.Length - 6f) { Gone(l); i--; continue; }
                }
                Stand(l, dt);
            }
        }

        static float Pace(Lorry l, WoolYard.Route r)
        {
            float fromBay = Mathf.Abs(l.S - r.Stop);
            return l.Leaving ? Mathf.Lerp(6.5f, 15f, Mathf.InverseLerp(8f, 45f, fromBay)) : Mathf.Lerp(7.2f, 14.5f, Mathf.InverseLerp(38f, 62f, fromBay));
        }

        /// <summary>It stops for you, and toots.</summary>
        bool InTheWay(Lorry l)
        {
            if (Player == null) return false;
            var d = Player.Feet - l.Root.position; var f = l.Root.right;
            float ahead = Vector3.Dot(d, f) - l.Of.Front0, side = Vector3.Dot(d, l.Root.forward);
            if (ahead < -0.3f || ahead > 1.6f + l.Speed * l.Speed / 18f || Mathf.Abs(side) > 1.6f || Mathf.Abs(d.y) > 3f) return false;
            if (Time.time - l.Tooted > 4f) { l.Tooted = Time.time; Sound?.PlayHonk(0.5f * Near(l.Root.position)); }
            return true;
        }

        /// <summary>Sets a lorry down on its wheels where it has got to.</summary>
        void Stand(Lorry l, float dt)
        {
            var r = WoolYard.Routes[l.Bay]; float wheelbase = l.Of.Front - l.Of.Rear, behind = l.Of.Rear - l.Of.Tail - WoolYard.AxleFromTail;
            Vector2 back = r.At(l.S + behind), front = r.At(l.S + behind + wheelbase), ahead = r.At(l.S + behind + wheelbase + 1f);
            Vector3 b = new Vector3(back.x, WoolYard.Road(back), back.y), f = new Vector3(front.x, WoolYard.Road(front), front.y);
            var along = (f - b).normalized;
            l.Sway = Mathf.MoveTowards(l.Sway, 0f, dt * 1.2f);
            float rock = Mathf.Sin(l.S * 2.1f) * 0.006f * Mathf.Min(1f, l.Speed / 5f) + Mathf.Sin(l.Sway * 14f) * 0.012f * l.Sway;
            var turn = Quaternion.LookRotation(Vector3.Cross(along, Vector3.up), Vector3.up) * Quaternion.Euler(rock * Mathf.Rad2Deg, 0f, rock * 30f);
            l.Root.SetPositionAndRotation(b - along * l.Of.Rear, turn);
            if (l.Of.Trailer != null)
            {
                // The trailer's axles keep to the tractor's own track, so it clears whatever a lorry clears.
                float axles = 0.5f * (l.Of.TrailerAxles[0] + l.Of.TrailerAxles[1]); var pin = l.Root.TransformPoint(new Vector3(l.Of.Pin, 0f, 0f));
                var t = r.At(l.S + behind + l.Of.Pin - l.Of.Rear + axles); var pull = (pin - new Vector3(t.x, WoolYard.Road(t), t.y)).normalized;
                l.Bed.SetPositionAndRotation(pin, Quaternion.LookRotation(Vector3.Cross(pull, Vector3.up), Vector3.up) * Quaternion.Euler(rock * Mathf.Rad2Deg, 0f, 0f));
            }
            var steer = Vector2.SignedAngle(front - back, ahead - front);
            float spin = -l.Rolled / l.Of.Axle * Mathf.Rad2Deg;
            for (int k = 0; k < l.Wheels.Count; k++)
            {
                bool left = k % 2 == 0;
                l.Wheels[k].localRotation = Quaternion.Euler(0f, (k < 2 ? -Mathf.Clamp(steer, -28f, 28f) : 0f), 0f) * Quaternion.Euler(0f, 0f, spin) * (left ? Quaternion.identity : Quaternion.Euler(0f, 180f, 0f));
            }
            Vector3 nose = l.Root.TransformPoint(new Vector3(l.Of.Front0 - 1.0f, 0f, 0f)), tail = l.Bed.TransformPoint(new Vector3(l.Of.Tail - l.Of.Pin + 1.05f, 0f, 0f));
            l.Tail = new Vector2(tail.x, tail.z); l.Solid.A = l.Tail; l.Solid.B = new Vector2(nose.x, nose.z);
            if (l.Behind != null) { var pin = l.Bed.position; l.Behind.A = l.Tail; l.Behind.B = l.Solid.A = new Vector2(pin.x, pin.z); }
            if (l.LooseTo > 0f)
            {
                float s = Mathf.MoveTowards(l.Loose.localScale.y, l.LooseTo, dt * 3f);
                l.Loose.localScale = new Vector3(s * 1.5f, s, s * 1.35f);
            }
            // Exhaust: thick when it pulls away.
            if (smoke == null || dt <= 0f || Near(l.Root.position) < 0.02f) return;
            l.Puffs += dt * (l.Leaving && l.Speed < 8f ? 22f : l.Parked ? 2.5f : 7f);
            for (; l.Puffs >= 1f; l.Puffs--)
            {
                var at = l.Root.TransformPoint(l.Of.Pipe);
                float g = Random.Range(0.42f, 0.6f);
                smoke.Emit(new ParticleSystem.EmitParams
                {
                    position = at, velocity = -l.Root.right * Random.Range(0.6f, 1.6f) + Vector3.up * Random.Range(0.35f, 0.9f), startSize = Random.Range(0.35f, 0.6f) * (l.Leaving ? 1.5f : 1f), startLifetime = Random.Range(0.9f, 1.8f),
                    startColor = new Color(g, g, g, l.Leaving ? 0.5f : 0.28f), rotation = Random.value * 360f,
                }, 1);
            }
        }

        static void Unsolid(Lorry l) { Solids.Movers.Remove(l.Solid); if (l.Behind != null) Solids.Movers.Remove(l.Behind); }

        void Gone(Lorry l)
        {
            foreach (var b in l.Load) { moving.Remove(b); Away(b); } 
            Unsolid(l); lorries.Remove(l);
            Destroy(l.Root.gameObject);
        }

        /// <summary>The place of a lorry's k-th bale, in the lorry's own axes.</summary>
        static Vector3 Slot(Build of, int k) => new Vector3(of.FirstBale - k % of.Row * Pitch, of.Floor + k / of.Row * High, 0.03f * ((k * 5) % 3 - 1));
        static Quaternion Turned(int k) => Quaternion.Euler(0f, (k * 53 % 7 - 3) * 0.9f, 0f);

        void Load(Lorry l, Bale b, float takes, int way)
        {
            int k = l.Count; l.Load.Add(b);
            Send(b, l.Bed, Slot(l.Of, k), Turned(k), takes, way);
        }

        /// <summary>The payout: what it paid for is on the lorry, and the lorry goes.</summary>
        void Sent(double bales, double loose, double pay)
        {
            var l = Loading;
            var at = l != null ? l.Root.position + Vector3.up * 2.6f : On(WoolYard.Dock, 1.6f);
            Popup?.Invoke(at, pay);
            Coins(at, pay);
            if (l == null) return;
            if (!l.Sold && WaitsForHim(l)) { l.Sold = true; l.Waits = WaitsMost; Waited++; return; }
            // Bales already sold but still on the dock hop on at the last moment.
            int stay = crane == null ? DockMax : Mathf.Min(DockMax, Mathf.FloorToInt((float)(State.Pressed / Unit)));
            if (lift == Lift.Over || lift == Lift.Down) Drop(l);
            while (dock.Count > stay && l.Count < l.Room) { var b = dock[dock.Count - 1]; dock.RemoveAt(dock.Count - 1); Load(l, b, 0.35f, 0); }
            float share = (float)(loose / State.TruckLoad);
            if (share > 0.01f && crane != null) // by hand there is nobody to throw it on
            {
                int row = Row(l), layers = (l.Count + row - 1) / row;
                l.Loose.gameObject.SetActive(true); l.Loose.localScale = Vector3.one * 0.05f; l.LooseTo = Mathf.Lerp(0.6f, 1.35f, share / (float)GameState.LooseShare);
                l.Loose.localPosition = new Vector3(l.Of.FirstBale - Pitch * (row - 1) * 0.5f, l.Of.Floor + layers * High + 0.12f, 0f);
            }
            Leave(l);
        }

        void Leave(Lorry l)
        {
            l.Sold = false; l.Parked = false; l.Leaving = true; l.Tooted = Time.time; Left?.Invoke(l.Count);
            float near = Near(l.Root.position);
            Sound?.PlayHonk(0.55f * near); Sound?.PlayPull(0.6f * near);
            if (!seen && State.Level("lorryseen") == 0 && Player != null && (Player.Feet - l.Root.position).magnitude < 60f)
            {
                seen = true; State.Levels["lorryseen"] = 1;
                Hint?.Invoke("The wool lorry! Each load that drives off is sold");
            }
        }

        // ---- loading ----------------------------------------------------------------------------------

// ---- by hand, before the machines ----

        float forkful, idle, thrown = -1f; bool shovelling; Vector3 thrownFrom;
        const float Flight = 0.72f;

        void Hire()
        {
            if (forker == null)
            {
                forker = new Farmhand(transform, cloth, 0); loader = new Farmhand(transform, cloth, 1);
                loader.Rig.ShowFork(false); Solids.Movers.Add(forker.Solid); Solids.Movers.Add(loader.Solid);
            }
            forker.Shown = loader.Shown = true; forkful = 0f; shovelling = false; thrown = -1f; idle = 9f;
            var at = State.Level("press") >= BeltAt ? WoolYard.Rest : WoolYard.Forker(Heap);
            forker.Place(at, ForkerFaces(at)); loader.Place(WoolYard.Idle, IdleFaces);
        }

        float Heap => heap.gameObject.activeSelf ? heap.localScale.x * 0.5f : 0.4f;
        /// <summary>Between the heap and the press, so that he only has to turn at the waist; or toward the lorries when he rests by the belt.</summary>
        float ForkerFaces(Vector2 at)
        {
            if (State.Level("press") >= BeltAt) return Farmhand.Bearing(WoolYard.Tail[0] + WoolYard.Fore * 3f - at);
            float a = Farmhand.Bearing(WoolYard.Heap - at), b = Farmhand.Bearing(WoolYard.Press - at); return a + Mathf.DeltaAngle(a, b) * 0.5f;
        }

        /// <summary>The man with the fork: wool from the heap over the press's rim, one forkful to two strokes of the ram. Once the belt does it, he has a rest.</summary>
        void Forking(bool busy, float dt)
        {
            bool work = belt == null && busy; float r = Heap; var at = belt == null ? WoolYard.Forker(r) : WoolYard.Rest; float faces = ForkerFaces(at);
            idle = work ? 0f : idle + dt;
            if (!shovelling)
            {
                forker.HalfStance = Mathf.MoveTowards(forker.HalfStance, work ? 0.23f : 0.13f, dt * 0.3f); forker.ToesOut = Mathf.MoveTowards(forker.ToesOut, work ? 26f : 12f, dt * 60f);
                bool far = (at - forker.At).magnitude > (work ? 0.12f : 0.3f) || (forker.Velocity.magnitude > 0.05f);
                bool there = !far || forker.Go(at, faces, 1.2f, dt);
                // The wool is to land as the ram comes up.
                float phase = Mathf.Repeat(thump - 0.80f, 1f);
                if (work && there && (phase < 0.12f || forkful > 0f)) { shovelling = true; forkful = 0f; forker.Ease(0.35f); }
            }
            if (shovelling)
            {
                float was = forkful; forkful += dt; forker.Go(forker.At, faces, 1f, dt);
                if (was < Farmhand.Throws && forkful >= Farmhand.Throws) { thrown = 0f; thrownFrom = forker.OnTheTines; }
                if (forkful >= Farmhand.ForkTime)
                {
                    forkful -= Farmhand.ForkTime;
                    if (!work || (at - forker.At).magnitude > 0.12f) { shovelling = false; forkful = work ? 0.01f : 0f; forker.Ease(work ? 0.3f : 0.7f); }
                }
            }
            if (shovelling)
            {
                var d = forker.At - WoolYard.Heap; var into = WoolYard.Heap + d.normalized * r * 0.62f;
                forker.Fork(forkful, On(into, 0.12f + r * 0.42f), Mathf.DeltaAngle(faces, Farmhand.Bearing(WoolYard.Press - forker.At)), dt);
            }
            else forker.Rest(dt);
            // The wool: on the tines from the heap, then in the air, then down among the rest.
            float on = shovelling && forkful >= Farmhand.Digs && forkful < Farmhand.Throws ? Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(Farmhand.Digs, Farmhand.Lifts, forkful)) : 0f;
            tossed[0].gameObject.SetActive(on > 0f);
            if (on > 0f) { tossed[0].position = forker.OnTheTines; tossed[0].localScale = new Vector3(0.52f, 0.36f, 0.52f) * on; tossed[0].rotation = Quaternion.Euler(0f, forker.Heading + forkful * 40f, 0f); }
            tossed[1].gameObject.SetActive(thrown >= 0f);
            if (thrown < 0f) return;
            thrown += dt / Flight; if (thrown >= 1f) { thrown = -1f; tossed[1].gameObject.SetActive(false); return; }
            var mouth = press.TransformPoint(new Vector3(0f, WoolYard.PressTop + 0.02f, -0.05f)); float t = thrown;
            tossed[1].position = Vector3.Lerp(thrownFrom, mouth, t) + Vector3.up * (4f * 0.52f * t * (1f - t));
            tossed[1].rotation = Quaternion.Euler(t * 130f, forker.Heading + Farmhand.Throws * 40f + t * 60f, t * 40f);
            tossed[1].localScale = new Vector3(0.52f, 0.36f + 0.12f * t, 0.52f) * (1f - 0.35f * Mathf.SmoothStep(0f, 1f, (t - 0.8f) / 0.2f));
        }

        enum Job { Wait, Fetch, Haul, Lift, Ready, Walk, Toss, Back }
        Job job; float jobAge; Bale held; Lorry onto; Vector3 heldFrom; Quaternion heldTurn; Vector2 end; float raised;
        static readonly float ReadyFaces = Farmhand.Bearing(WoolYard.Fore), IdleFaces = 20f, ToDoor = Farmhand.Bearing(-WoolYard.Travel);
        const float LiftTakes = 0.38f, TossTakes = 0.48f, LetsGo = 0.34f, InTheAir = 0.42f, Trot = 2.25f, Hauling = 1.9f, Ears = 0.34f;
        const float BaleLong = 1.32f, Squeezed = 0.40f, Sill = 0.36f; // a bale, how much of that it is while still in the press, and how high it lies there, on the sill of the door; he has it by the ears, that far up its end

        /// <summary>Pressed, and not to be seen until he hauls it out.</summary>
        void InThePress(Bale b)
        {
            b.Spot = 0; dock.Add(b); b.T.SetParent(transform, true); b.In = transform;
            b.T.SetPositionAndRotation(On(WoolYard.Press + WoolYard.Travel * 0.03f, Sill), WoolYard.PressTurn * Quaternion.Euler(0f, 180f, 0f)); b.T.localScale = new Vector3(0.84f, 0.70f, Squeezed);
        }

        /// <summary>The door's handle, in the press's own axes: it goes round with the door.</summary>
        Vector3 Handle()
        {
            var way = Quaternion.Euler(0f, door.Angle, 0f) * new Vector3(-0.49f, 0f, 0.05f); return new Vector3(0.34f + way.x, 0.62f, 0.327f + way.z);
        }

        void Take(Job next) { job = next; jobAge = 0f; }

        /// <summary>The man with the bales: hauls one out of the press by its end, walking backwards, gets his arms under it, and throws it on behind the lorry.</summary>
        void Loader(float dt)
        {
            jobAge += dt; var l = Loading; float toBed = Farmhand.Bearing(WoolYard.Tail[WoolYard.ByHand] + WoolYard.Fore * 0.46f - WoolYard.Toss);
            if (onto != null && onto.Root == null) onto = null;
            float left = GameState.TruckEvery - State.TruckTimer; bool room = l != null && l.Count < l.Room;
            var tail = WoolYard.Tail[WoolYard.ByHand]; loader.ToLorry = Farmhand.Bearing(tail + WoolYard.Fore * 1.5f - loader.At); loader.ToPress = Farmhand.Bearing(WoolYard.Press - loader.At);
            switch (job)
            {
                case Job.Wait:
                case Job.Back:
                    if (dock.Count > 0) { Take(Job.Fetch); goto case Job.Fetch; }
                    if (loader.Go(WoolYard.Idle, IdleFaces, Trot, dt) && job == Job.Back) { Take(Job.Wait); loader.Ease(0.6f); }
                    loader.Free(dt, IdleFaces, job == Job.Wait);
                    break;
                case Job.Fetch:
                    pulls |= (WoolYard.Door - loader.At).magnitude < 0.5f; bool atDoor = loader.Go(WoolYard.Door, ToDoor, Trot, dt);
                    if (atDoor && (open > 0.8f || door == null))
                    {
                        held = dock[0]; dock.RemoveAt(0); end = WoolYard.Press - WoolYard.Travel * (BaleLong * Squeezed * 0.5f - 0.03f); raised = 0f; pulls = false;
                        loader.Ease(0.22f); Take(Job.Haul); goto case Job.Haul;
                    }
                    if (pulls && door != null) loader.Pull(press.TransformPoint(Handle()), open, dt); else loader.Free(dt, ToDoor, false);
                    break;
                case Job.Haul:
                {
                    // Hands on its near end first; then back and away with it, and it stretches as it comes out.
                    bool there = false; if (jobAge > 0.14f) there = loader.Go(WoolYard.Hauled, Farmhand.Bearing(end - loader.At), Hauling, dt);
                    Tow(dt); if (there) { heldFrom = held.T.position; heldTurn = held.T.rotation; Take(Job.Lift); }
                    break;
                }
                case Job.Lift:
                {
                    // Up with it, and round across his chest.
                    float t = jobAge / LiftTakes, e = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(t));
                    loader.Go(WoolYard.Hauled, loader.Heading, 1f, dt);
                    HoldBale(Farmhand.Carried, Mathf.Lerp(34f, -5f, e), dt, e);
                    if (t >= 1f) Take(Job.Ready);
                    break;
                }
                case Job.Ready:
                {
                    // Out of the lorries' way, until the tail is past him.
                    var r = WoolYard.Routes[WoolYard.ByHand]; bool soon = room; onto = l;
                    if (!soon && l == null) foreach (var o in lorries) if (!o.Leaving && !o.Parked && o.Bay == WoolYard.ByHand && r.Stop - o.S < 1.7f) { soon = true; onto = o; }
                    if (soon && left > (WoolYard.Toss - loader.At).magnitude / Trot + 0.2f + LetsGo) { Take(Job.Walk); goto case Job.Walk; }
                    bool here = loader.Go(WoolYard.Ready, ReadyFaces, Trot, dt); HoldBale(Farmhand.Carried, -5f, dt, 1f, here);
                    break;
                }
                case Job.Walk:
                {
                    bool there = loader.Go(WoolYard.Toss, toBed, Trot, dt); HoldBale(Farmhand.Carried, -5f, dt, 1f);
                    if (onto == null || onto.Leaving) { Take(Job.Ready); break; } // gone without it: the next one, then
                    if (there && onto.Parked && !onto.Leaving && onto.Count < onto.Room && left > LetsGo + 0.05f) { Take(Job.Toss); break; }
                    break;
                }
                case Job.Toss:
                {
                    loader.Go(WoolYard.Toss, toBed, 1f, dt); float t = jobAge; int layer = onto.Count / Row(onto); float high = layer > 0 ? 0.42f : 0f;
                    if (held != null)
                    {
                        // A dip, then all of him behind it.
                        float dip = Mathf.SmoothStep(0f, 1f, t / 0.16f), go = Mathf.SmoothStep(0f, 1f, (t - 0.14f) / (LetsGo - 0.10f));
                        var at = Farmhand.Carried + new Vector3(0f, -0.16f, -0.02f) * dip * (1f - go) + new Vector3(0f, 0.34f + high, 0.24f) * go;
                        HoldBale(at, Mathf.Lerp(12f * dip, 14f, go), dt, 1f);
                        if (t >= LetsGo)
                        {
                            Throw(onto); loader.Ease(0.35f);
                        }
                    }
                    else if (t < TossTakes) loader.Carry(new Vector3(0f, 1.22f + high, 1.0f), 16f, dt); // his arms go on after it
                    else { loader.Ease(0.3f); Take(Job.Back); goto case Job.Back; }
                    break;
                }
            }
        }

        /// <summary>Out of his hands and onto the tail of the bed.</summary>
        void Throw(Lorry l)
        {
            var b = held; held = null; int layer = l.Count / Row(l); l.Load.Add(b); b.Hop = 0.16f + 0.1f * layer;
            Send(b, l.Bed, new Vector3(l.Of.FirstBale - (Row(l) - 1) * Pitch, l.Of.Floor + layer * High, 0.02f * (l.Count % 3 - 1)), Quaternion.Euler(0f, 180f + (l.Count * 53 % 7 - 3) * 0.9f, 0f), InTheAir, 1);
        }

        /// <summary>The bale follows his hands by its near end; the far end stays in the press until it is all out, then drags after.</summary>
        void Tow(float dt)
        {
            float a = loader.Heading * Mathf.Deg2Rad; var on = new Vector2(Mathf.Sin(a), Mathf.Cos(a)); float reach = Mathf.Lerp(0.655f, 0.36f, jobAge / 0.7f);
            var hands = loader.At + on * reach; var d = hands - end; float far = d.magnitude; d /= Mathf.Max(0.01f, far);
            if (far > BaleLong) { end = hands - d * BaleLong; far = BaleLong; }
            float grown = Mathf.InverseLerp(Squeezed, 1f, far / BaleLong); raised = Mathf.MoveTowards(raised, grown, dt * 3f);
            float free = Mathf.InverseLerp(0.0f, 0.30f, Vector2.Dot(end - WoolYard.Press, WoolYard.Travel)); // through the door it is no bigger than the door
            Vector3 near = On(hands, Mathf.Lerp(Sill, 0.38f, raised)), back = On(end, Mathf.Lerp(Sill, 0.03f, free));
            held.T.SetPositionAndRotation((near + back) * 0.5f, Quaternion.LookRotation(back - near, Vector3.up)); held.T.localScale = new Vector3(Mathf.Lerp(0.84f, 1f, free), Mathf.Lerp(0.70f, 1f, free), far / BaleLong);
            loader.Carry(loader.Root.InverseTransformPoint(near) + new Vector3(0f, Ears, Farmhand.HalfBale), Mathf.Lerp(46f, 34f, jobAge / 0.7f), dt);
        }

        /// <summary>He holds the bale here, before him; `have` is how far it has come from where it stood.</summary>
        void HoldBale(Vector3 at, float lean, float dt, float have, bool waiting = false)
        {
            // It lay end on to him, so its near end is further from its middle than its side will be.
            var root = loader.Root; var stands = root.InverseTransformPoint(heldFrom); var low = root.InverseTransformPoint(heldFrom - heldTurn * Vector3.forward * (BaleLong * 0.5f));
            loader.Carry(Vector3.Lerp(low + new Vector3(0f, Ears, Farmhand.HalfBale), at, have), lean, dt, waiting);
            // Wherever his boots have put him in this very frame.
            held.T.SetPositionAndRotation(root.TransformPoint(Vector3.Lerp(stands, at, have)), Quaternion.Slerp(heldTurn, root.rotation * Quaternion.Euler(0f, 90f, 0f), have)); held.T.localScale = Vector3.one;
        }

        static int Row(Lorry l) => l.Of.Row;
        /// <summary>A bale thrown on at the tail pushes those before it along the bed.</summary>
        void Shove(Lorry l)
        {
            if (l.Bay != WoolYard.ByHand) return; int row = Row(l);
            for (int k = l.Load.Count - 2; k >= 0; k--)
            {
                if ((l.Aboard + k) / row != (l.Aboard + k + 1) / row) continue;
                Vector3 p = l.Load[k].T.localPosition, q = l.Load[k + 1].T.localPosition;
                if (q.x + Pitch > p.x && q.y < p.y + High * 0.7f) { p.x = q.x + Pitch; l.Load[k].T.localPosition = p; }
            }
        }

        /// <summary>Sold, but the last bale is still in his arms or in the air: the lorry waits for that one, and goes once it lies on the bed.</summary>
        bool WaitsForHim(Lorry l) => crane == null && (held != null && l.Count < l.Room || l.Load.Count > 0 && moving.Contains(l.Load[l.Load.Count - 1]));

        /// <summary>He steps on it when the lorry is about to go, or stands waiting, and is short of a bale: or he would fall behind, load by load.</summary>
        float Haste() { var l = Loading; return l != null && l.Count < l.Room && (l.Sold || GameState.TruckEvery - State.TruckTimer < 4.5f) ? 1.25f : 1f; }

        const float WaitsMost = 2.6f, Settles = 0.12f;

        /// <summary>The sold lorry that still stands here, if there is one, leaves when its bale is on.</summary>
        void SeeOff(float dt)
        {
            foreach (var l in lorries)
            {
                if (!l.Sold) continue;
                l.Waits -= dt;
                if (held == null && l.Waits > InTheAir + Settles) l.Waits = InTheAir + Settles; // it is in the air
                if (l.Waits > 0f && crane == null) continue;
                Leave(l); return;
            }
        }

        /// <summary>The crane is up: it takes the dock over, and the loader goes home.</summary>
        void HandOver()
        {
            loader.Shown = false; if (held != null) { dock.Add(held); held = null; } foreach (var b in dock) b.T.localScale = Vector3.one; Take(Job.Wait);
            for (int k = 0; k < dock.Count; k++) Send(dock[k], dockT, DockSpot(k), Quaternion.Euler(0f, (k * 37 % 7 - 3) * 1.6f, 0f), 0.6f, 0);
            foreach (var l in lorries) { l.Room = Mathf.Min(Room(State.Level("truck")), l.Of.Row * 3); for (int k = 0; k < l.Load.Count; k++) Send(l.Load[k], l.Bed, Slot(l.Of, l.Aboard + k), l.Load[k].T.localRotation, 0.6f, 0); if (!l.Parked && !l.Leaving && l.S < WoolYard.Routes[0].Hold) l.Bay = 0; }
        }

        enum Lift { Rest, Reach, Up, Over, Down }
        Lift lift; Lorry lifting; float liftAge, turnAt = 100f, outAt = 3f, hookAt = 3f;
        readonly List<Bale> slung = new List<Bale>();
        const float RopeTop = 4.47f, Hang = 0.55f;

        Vector2 Reach(Vector3 p) { var d = new Vector2(p.x, p.z) - WoolYard.Crane; return new Vector2(Mathf.Atan2(d.y, d.x) * Mathf.Rad2Deg, d.magnitude); }

        /// <summary>Turns the jib, runs the trolley and pays out the rope toward the wanted spot; `quick` is how briskly. True when there.</summary>
        bool Go(Vector3 to, float hookY, float quick, float dt)
        {
            var r = Reach(to);
            r.y = Mathf.Min(r.y, 4.5f); // the jib's end
            float off = Mathf.Abs(Mathf.DeltaAngle(turnAt, r.x));
            turnAt = Mathf.MoveTowardsAngle(turnAt, r.x, Mathf.Clamp(off * 5f, 12f, 150f) * quick * dt);
            outAt = Mathf.MoveTowards(outAt, r.y, 3.4f * quick * dt); hookAt = Mathf.MoveTowards(hookAt, hookY, Mathf.Clamp(Mathf.Abs(hookAt - hookY) * 6f, 1f, 5.5f) * quick * dt);
            return off < 1.5f && Mathf.Abs(outAt - r.y) < 0.05f && Mathf.Abs(hookAt - hookY) < 0.03f;
        }

        void Swing(float dt)
        {
            jib.localRotation = Quaternion.Euler(0f, -turnAt, 0f);
            trolley.localPosition = new Vector3(outAt, RopeTop, 0f);
            rope.localPosition = trolley.localPosition; rope.localScale = new Vector3(1f, Mathf.Max(0.05f, RopeTop - hookAt), 1f);
            hook.localPosition = new Vector3(outAt, hookAt, 0f);
            hook.localRotation = Quaternion.Euler(0f, 0f, 0f);
        }

        /// <summary>Four bales to a lift, laid out as they hang below the hook.</summary>
        static Vector3 InSling(int k, int of) => new Vector3(k % 2 == 0 ? -0.37f : 0.37f, -Hang - High * (of > 2 && k < 2 ? 2f : 1f), 0f);

        /// <summary>Bales that stand on the dock; those after them in the list are still on their way there.</summary>
        int OnTheDock() { int n = dock.Count; while (n > 0 && moving.Contains(dock[n - 1])) n--; return n; }

        void RunCrane(float dt)
        {
            var l = Loading; liftAge += dt;
            float ground = crane.position.y;
            // As brisk as the lorry's room asks for: four lifts in a timetable of eight seconds at the most.
            int room = Room(State.Level("truck")); float quick = Mathf.Lerp(0.85f, 1.9f, room / 16f);
            switch (lift)
            {
                case Lift.Rest:
                {
                    Go(dockT.position, ground * 0f + 2.6f, quick, dt);
                    if (l == null || dock.Count == 0 || l.Count >= l.Room) break;
                    int waiting = Mathf.Min(4, l.Room - l.Count);
                    // Not for a single bale, unless the lorry is about to go.
                    int stand = OnTheDock();
                    if (stand == 0 || stand < Mathf.Min(waiting, room >= 10 ? 4 : 2) && State.TruckTimer < GameState.TruckEvery - 3.2f) break;
                    lift = Lift.Reach; lifting = l; liftAge = 0f;
                    break;
                }
                case Lift.Reach:
                {
                    int n = Mathf.Min(4, Mathf.Min(OnTheDock(), l != null ? l.Room - l.Count : 0));
                    if (n == 0) { lift = Lift.Rest; break; }
                    float top = 0.16f + ((OnTheDock() - 1) / 3 + 1) * High;
                    if (!Go(dockT.position, top + Hang, quick, dt)) break;
                    lifting = l;
                    for (int i = 0; i < n; i++)
                    {
                        int k = OnTheDock() - 1; var b = dock[k]; dock.RemoveAt(k); slung.Add(b);
                        Send(b, hook, InSling(i, n), Quaternion.identity, 0.16f, 0);
                    }
                    // Those still on their way from the press take the freed places.
                    for (int k = OnTheDock(); k < dock.Count; k++) dock[k].To = DockSpot(k);
                    lift = Lift.Up; liftAge = 0f;
                    break;
                }
                case Lift.Up:
                    // Clear of the stack first, then round.
                    if (Go(dockT.position, RopeTop - 0.25f, quick * 1.5f, dt) || hookAt > 3.6f) { lift = Lift.Over; liftAge = 0f; }
                    break;
                case Lift.Over:
                case Lift.Down:
                {
                    if (lifting == null || !lifting.Parked) { if (l == null) { Go(dockT.position, RopeTop - 0.25f, quick, dt); break; } lifting = l; lift = Lift.Over; }
                    var bed = lifting.Bed.TransformPoint(new Vector3(lifting.Of.FirstBale - Pitch * (Row(lifting) - 1) * 0.5f, 0f, 0f));
                    float need = lifting.Of.Floor + High * (lifting.Count / Row(lifting)) + Hang + High * (slung.Count > 2 ? 2 : 1) + 0.15f;
                    if (lift == Lift.Over) { if (Go(bed, RopeTop - 0.25f, quick, dt)) lift = Lift.Down; break; }
                    if (Go(bed, Mathf.Min(RopeTop - 0.1f, need), quick * 1.3f, dt)) Drop(lifting);
                    break;
                }
            }
            Swing(dt);
        }

        /// <summary>Lets go: each bale tumbles into its place.</summary>
        void Drop(Lorry l)
        {
            foreach (var b in slung) { if (l.Count < l.Room) Load(l, b, 0.32f, 0); else Settle(b, dock.Count, 0.5f); }
            slung.Clear(); lift = Lift.Rest; l.Sway = 1f;
            Sound?.PlayThump(0.6f * Near(l.Root.position));
        }

        // ---- smoke and coins -----------------------------------------------------------------------------

        void Particles()
        {
            var shader = Resources.Load<Shader>("Shaders/LifeParticle"); if (shader == null) return;
            const int N = 32; puff ??= new Texture2D(N, N, TextureFormat.RGBA32, false) { hideFlags = HideFlags.DontSave, wrapMode = TextureWrapMode.Clamp };
            var px = new Color32[N * N];
            for (int j = 0; j < N; j++)
            for (int i = 0; i < N; i++)
            {
                float x = (i + 0.5f) / N * 2f - 1f, y = (j + 0.5f) / N * 2f - 1f, d = Mathf.Sqrt(x * x + y * y) + 0.35f * (Mathf.PerlinNoise(i * 0.22f, j * 0.22f) - 0.5f);
                px[j * N + i] = new Color32(255, 255, 255, (byte)(255f * Mathf.SmoothStep(1f, 0f, Mathf.InverseLerp(0.15f, 0.92f, d))));
            }
            puff.SetPixels32(px); puff.Apply(false);
            smokeMat ??= new Material(shader) { hideFlags = HideFlags.DontSave, mainTexture = puff }; smokeMat.SetTexture("_BaseMap", puff);
            smoke = System_("LorrySmoke", smokeMat, 160, -0.02f);
            var grow = smoke.sizeOverLifetime; grow.enabled = true; grow.size = new ParticleSystem.MinMaxCurve(1f, new AnimationCurve(new Keyframe(0f, 0.4f), new Keyframe(1f, 2.4f)));
            var fade = smoke.colorOverLifetime; fade.enabled = true;
            var g = new Gradient(); g.SetKeys(new[] { new GradientColorKey(Color.white, 0f), new GradientColorKey(Color.white, 1f) }, new[] { new GradientAlphaKey(0f, 0f), new GradientAlphaKey(1f, 0.08f), new GradientAlphaKey(0f, 1f) });
            fade.color = g;
            coin ??= CoinMesh();
            if (coinMat == null) { coinMat = new Material(Resources.Load<Material>("Materials/Plastic")) { hideFlags = HideFlags.DontSave }; coinMat.SetFloat("_Lamp", 0f); }
            coins = System_("LorryCoins", coinMat, 90, 1.1f);
            var r = coins.GetComponent<ParticleSystemRenderer>(); r.renderMode = ParticleSystemRenderMode.Mesh; r.mesh = coin; r.alignment = ParticleSystemRenderSpace.World;
            var spin = coins.rotationOverLifetime; spin.enabled = true; spin.separateAxes = true; spin.x = new ParticleSystem.MinMaxCurve(-12f, 12f); spin.y = new ParticleSystem.MinMaxCurve(-4f, 4f); spin.z = new ParticleSystem.MinMaxCurve(-12f, 12f);
            var end = coins.sizeOverLifetime; end.enabled = true; end.size = new ParticleSystem.MinMaxCurve(1f, new AnimationCurve(new Keyframe(0f, 0.6f), new Keyframe(0.1f, 1f), new Keyframe(0.75f, 1f), new Keyframe(1f, 0f)));
        }

        ParticleSystem System_(string name, Material material, int max, float falls)
        {
            var go = new GameObject(name); go.SetActive(false); go.transform.SetParent(transform, false);
            var ps = go.AddComponent<ParticleSystem>(); var main = ps.main;
            main.playOnAwake = false; main.loop = false; main.maxParticles = max; main.gravityModifier = falls; main.simulationSpace = ParticleSystemSimulationSpace.World; main.startRotation3D = falls > 0f;
            var emission = ps.emission; emission.enabled = false; var shape = ps.shape; shape.enabled = false;
            var r = go.GetComponent<ParticleSystemRenderer>(); r.sharedMaterial = material; r.shadowCastingMode = ShadowCastingMode.Off;
            go.SetActive(true);
            return ps;
        }

        static Mesh CoinMesh()
        {
            const int n = 14; const float r = 0.5f, h = 0.07f; var gold = new Color32(247, 190, 52, 70); var edge = new Color32(206, 140, 26, 80);
            var v = new List<Vector3>(); var nn = new List<Vector3>(); var c = new List<Color32>(); var t = new List<int>();
            for (int s = -1; s <= 1; s += 2)
            {
                int o = v.Count; v.Add(new Vector3(0f, h * s * 0.7f, 0f)); nn.Add(Vector3.up * s); c.Add(gold);
                for (int k = 0; k < n; k++) { float a = k * Mathf.PI * 2f / n; v.Add(new Vector3(Mathf.Cos(a) * r, h * s, Mathf.Sin(a) * r)); nn.Add(Vector3.up * s); c.Add(gold); }
                for (int k = 0; k < n; k++) { int a = o + 1 + k, b = o + 1 + (k + 1) % n; if (s > 0) t.AddRange(new[] { o, b, a }); else t.AddRange(new[] { o, a, b }); }
            }
            for (int k = 0; k < n; k++)
            {
                float a = k * Mathf.PI * 2f / n, b = (k + 1) * Mathf.PI * 2f / n; int o = v.Count;
                foreach (var (q, y) in new[] { (a, -h), (b, -h), (b, h), (a, h) }) { var d = new Vector3(Mathf.Cos(q), 0f, Mathf.Sin(q)); v.Add(d * r + Vector3.up * y); nn.Add(d); c.Add(edge); }
                t.AddRange(new[] { o, o + 2, o + 1, o, o + 3, o + 2 });
            }
            var m = new Mesh { name = "Coin", hideFlags = HideFlags.DontSave }; m.SetVertices(v); m.SetNormals(nn); m.SetColors(c); m.SetTriangles(t, 0); m.RecalculateBounds();
            return m;
        }

        void Coins(Vector3 at, double pay)
        {
            if (coins == null || Near(at) < 0.02f) return;
            int n = Mathf.Clamp(10 + Mathf.RoundToInt(5f * Mathf.Log10(1f + (float)pay)), 10, 44);
            for (int i = 0; i < n; i++)
            {
                float a = Random.value * Mathf.PI * 2f, wide = Random.Range(0.5f, 2.6f);
                coins.Emit(new ParticleSystem.EmitParams
                {
                    position = at + new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)) * 0.4f, velocity = new Vector3(Mathf.Cos(a) * wide, Random.Range(4.2f, 7.5f), Mathf.Sin(a) * wide),
                    startSize = Random.Range(0.17f, 0.26f), startLifetime = Random.Range(1.0f, 1.5f), rotation3D = new Vector3(Random.value, Random.value, Random.value) * 360f,
                }, 1);
            }
        }

        // ---- for the tests and the captures ------------------------------------------------------------------

        public int BalesWaiting => dock.Count;
        public int Standing { get { int n = 0; foreach (var l in lorries) if (l.Parked) n++; return n; } }
        public int OnTheRoad => lorries.Count - Standing;
        public int LoadedNow => Loading?.Count ?? 0;
        /// <summary>Lorries that waited a moment for their last bale.</summary>
        public int Waited { get; private set; }
        /// <summary>A lorry pulls out, with so many bales.</summary>
        public event System.Action<int> Left;
        public Farmhand Forker => forker;
        public Farmhand Loads => loader;
        /// <summary>The furthest a glove is from what it should be holding, for the bale in the loader's arms and the forker's fork.</summary>
        public Vector2 OutOfHand => new Vector2(forker.Slip, job == Job.Haul || job == Job.Walk || job == Job.Ready ? loader.Slip : 0f);
        /// <summary>The model of the lorry being loaded, "" for none; and which press stands here (PressLook).</summary>
        public string LorryHere => Loading?.Of.Body ?? "";
        public int PressHere => look;
        /// <summary>Degrees the press's door stands open.</summary>
        public float DoorOpen => door?.Angle ?? 0f;
        public bool HasBelt => belt != null;
        public bool HasCrane => crane != null;
        public IEnumerable<(Vector2 tail, Vector2 nose, int bales, bool leaving)> Where() { foreach (var l in lorries) yield return (l.Tail, l.Solid.B, l.Count, l.Leaving || l.Sold); }
    }
}

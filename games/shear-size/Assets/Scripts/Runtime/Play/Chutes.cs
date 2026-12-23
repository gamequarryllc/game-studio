using System.Collections.Generic;
using ShearSize.Economy;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Wooden chutes down the sheep's left side (economy spec 2): each top is a dump
    /// point high on the fleece, and fast travel both ways. Walk into the top ring
    /// with wool to tip it down the chute (paid like the basket); stand there with an
    /// empty bag and you slide down to the meadow. At the bottom, stand by the tow
    /// rope and you are hauled back up. The trough follows the fleece, built at run
    /// time from the sheep's shape.
    /// </summary>
    public sealed class Chutes : MonoBehaviour
    {
        public const float Ring = 1.8f, Wait = 1.0f;

        public static readonly (string id, Vector2 top)[] Tops =
        {
            ("chute1", new Vector2(55f, 35f)), ("chute2", new Vector2(0f, 32f)),
            ("chute3", new Vector2(-10f, 0f)), ("chute4", new Vector2(-60f, 15f)),
        };

        public GameState State;
        public Cutter Cutter;
        public PlayerController Player;
        public Basket Basket;
        public SoundKit Sound;

        sealed class Chute
        {
            public string Id;
            public List<Vector3> Path = new List<Vector3>(); // top to bottom, feet height
            public GameObject Go;
        }

        readonly List<Chute> built = new List<Chute>();
        public int Count => built.Count;
        bool put;
        /// <summary>Put away while the sheep wears her sweater: they would stick out through the knit, and there is no wool to send down them.</summary>
        public bool PutAway { get => put; set { put = value; foreach (var c in built) { c.Go.SetActive(!put); c.Go.transform.localPosition = Vector3.zero; } if (put) Clear(); } }
        /// <summary>On their way there: 1 is right down in the skin and the grass.</summary>
        public float Sink { set { foreach (var c in built) c.Go.transform.localPosition = Vector3.down * (8f * value * value); } }
        Material material;
        Chute riding; float rideT; bool rideUp; float waitTop, waitBottom; Chute waitAt;
        double dumpCredit;

        public static Chutes Create(Transform parent)
        {
            var go = new GameObject("Chutes");
            go.transform.SetParent(parent, false);
            var c = go.AddComponent<Chutes>();
            c.material = Resources.Load<Material>("Materials/Prop");
            return c;
        }

        /// <summary>Dump points the player (or the bot) can walk to: the basket and every chute top.</summary>
        public IEnumerable<Vector3> DumpPoints()
        {
            yield return Basket.Position;
            foreach (var c in built) yield return c.Path[0];
        }

        static float Fleece(float x, float z) => SheepShape.Skin(x, z) + SheepShape.OriginalWool(x, z);

        Chute Build(string id, Vector2 top)
        {
            var c = new Chute { Id = id };
            // Straight down the side toward the camp (+z) until it reaches the meadow, then 4 m more.
            var p = top;
            float onGround = 0f;
            for (int i = 0; i < 400 && onGround < 4f; i++)
            {
                float h = Fleece(p.x, p.y) + 0.3f;
                c.Path.Add(new Vector3(p.x, h, p.y));
                if (h < 0.4f) onGround += 1f;
                p += new Vector2(0f, 1f);
            }
            Straighten(c.Path);
            c.Go = new GameObject("Chute " + id);
            c.Go.transform.SetParent(transform, false);
            c.Go.AddComponent<MeshFilter>().sharedMesh = Trough(c.Path);
            c.Go.AddComponent<MeshRenderer>().sharedMaterial = material;
            c.Go.SetActive(!put);
            built.Add(c);
            return c;
        }

        /// <summary>Boards don't follow every lock of wool: an even slope just clear of the highest of them. Its ends stay where they are.</summary>
        static void Straighten(List<Vector3> path)
        {
            int n = path.Count; var top = new float[n];
            for (int i = 0; i < n; i++) for (int k = Mathf.Max(0, i - 2); k <= Mathf.Min(n - 1, i + 2); k++) top[i] = Mathf.Max(top[i], path[k].y);
            for (int i = 1; i < n - 3; i++)
            {
                float sum = 0f; int count = 0;
                for (int k = Mathf.Max(0, i - 3); k <= Mathf.Min(n - 1, i + 3); k++) { sum += top[k]; count++; }
                var p = path[i]; p.y = Mathf.Max(p.y, sum / count); path[i] = p;
            }
        }

        /// <summary>A pair of posts every 3 m, down into the skin: in the wool till that is shorn, and then what the chute stands on.</summary>
        static void Posts(List<Vector3> path, List<Vector3> verts, List<Color32> cols, List<int> tris)
        {
            const float half = 0.07f; var wood = new Color32(96, 70, 45, 210);
            for (int i = 1; i < path.Count - 3; i += 3)
                for (int side = -1; side <= 1; side += 2)
                {
                    var p = path[i] + new Vector3(side * 0.52f, 0f, 0f); float foot = SheepShape.Skin(p.x, p.z) - 0.15f;
                    if (p.y - foot < 0.3f) continue;
                    int at = verts.Count;
                    for (int k = 0; k < 4; k++)
                    {
                        // Each side its own corners, so that the edges are sharp.
                        var a = Corner(k); var b = Corner(k + 1);
                        verts.Add(new Vector3(p.x + a.x, p.y + 0.2f, p.z + a.y)); verts.Add(new Vector3(p.x + b.x, p.y + 0.2f, p.z + b.y));
                        verts.Add(new Vector3(p.x + a.x, foot, p.z + a.y)); verts.Add(new Vector3(p.x + b.x, foot, p.z + b.y));
                        for (int c = 0; c < 4; c++) cols.Add(wood);
                        int v = at + k * 4;
                        tris.Add(v); tris.Add(v + 1); tris.Add(v + 2); tris.Add(v + 1); tris.Add(v + 3); tris.Add(v + 2);
                    }
                }
            Vector2 Corner(int k) { float a = (k + 0.5f) * Mathf.PI * 0.5f; return new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * (half * 1.414f); }
        }

        /// <summary>A U-shaped plank trough along a path: floor 1.0 m wide, sides 0.35 m.</summary>
        static Mesh Trough(List<Vector3> path)
        {
            var verts = new List<Vector3>(); var cols = new List<Color32>(); var tris = new List<int>();
            var wood = new Color32(118, 86, 54, 200);
            var dark = new Color32(84, 60, 38, 220);
            Vector2[] section = { new Vector2(-0.6f, 0.38f), new Vector2(-0.5f, 0f), new Vector2(0.5f, 0f), new Vector2(0.6f, 0.38f) };
            for (int i = 0; i < path.Count; i++)
            {
                var a = path[Mathf.Max(0, i - 1)]; var b = path[Mathf.Min(path.Count - 1, i + 1)];
                var fwd = (b - a).normalized;
                var side = Vector3.Cross(Vector3.up, fwd).normalized;
                var up = Vector3.Cross(fwd, side);
                foreach (var s in section)
                {
                    verts.Add(path[i] + side * s.x + up * (s.y - 0.1f));
                    cols.Add(i % 2 == 0 ? wood : dark);
                }
            }
            int n = section.Length;
            for (int i = 0; i < path.Count - 1; i++)
                for (int k = 0; k < n - 1; k++)
                {
                    int a = i * n + k, b = a + 1, c = a + n, d = c + 1;
                    tris.Add(a); tris.Add(c); tris.Add(b); tris.Add(b); tris.Add(c); tris.Add(d);   // inside
                    tris.Add(a); tris.Add(b); tris.Add(c); tris.Add(b); tris.Add(d); tris.Add(c);   // outside
                }
            Posts(path, verts, cols, tris);
            var m = new Mesh { name = "Trough", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            m.SetVertices(verts); m.SetColors(cols); m.SetTriangles(tris, 0);
            m.RecalculateNormals(); m.RecalculateBounds();
            return m;
        }

        /// <summary>A new sheep: nothing left in the chute, nobody on it.</summary>
        public void Clear()
        {
            dumpCredit = 0; waitTop = waitBottom = 0f;
            if (riding != null) { riding = null; Player.Riding = false; }
        }

        void Update()
        {
            if (State == null) return;
            for (int i = built.Count - 1; i >= 0; i--)
            {
                var c = built[i];
                if (State.Owns(c.Id)) continue;
                if (riding == c) Clear();
                Destroy(c.Go.GetComponent<MeshFilter>().sharedMesh);
                Destroy(c.Go);
                built.RemoveAt(i);
            }
            foreach (var t in Tops)
                if (State.Owns(t.id) && !built.Exists(c => c.Id == t.id)) Build(t.id, t.top);
            if (put) return;
            if (riding != null) { Ride(); return; }

            var feet = new Vector2(Player.Feet.x, Player.Feet.z);
            Chute atTop = null, atBottom = null;
            foreach (var c in built)
            {
                if (Vector2.Distance(feet, new Vector2(c.Path[0].x, c.Path[0].z)) < Ring) atTop = c;
                var end = c.Path[c.Path.Count - 1];
                if (Vector2.Distance(feet, new Vector2(end.x, end.z)) < Ring) atBottom = c;
            }

            // Tip the bag down the chute.
            if (atTop != null && Cutter.Carry >= 1f)
            {
                float pour = Mathf.Min(Cutter.Carry, Mathf.Max(20f, Cutter.CarryCap) * Time.deltaTime);
                Cutter.Carry -= pour;
                dumpCredit += pour;
                if (dumpCredit >= 5.0 || Cutter.Carry < 1f) { Basket.Deposit(dumpCredit, atTop.Path[0] + Vector3.up * 1.2f); dumpCredit = 0; }
                waitTop = 0f;
                return;
            }

            // Fast travel: wait a moment in a ring with nothing to dump.
            waitTop = atTop != null ? waitTop + Time.deltaTime : 0f;
            waitBottom = atBottom != null ? waitBottom + Time.deltaTime : 0f;
            if (waitTop > Wait) StartRide(atTop, false);
            else if (waitBottom > Wait) StartRide(atBottom, true);
        }

        void StartRide(Chute c, bool up)
        {
            riding = c; rideUp = up; rideT = 0f; waitTop = waitBottom = 0f;
            Player.Riding = true;
            Sound?.PlayWhistle();
        }

        /// <summary>Down in 3 s (a whoosh), up the tow rope in 4 s.</summary>
        void Ride()
        {
            float duration = rideUp ? 4f : 3f;
            rideT += Time.deltaTime / duration;
            float t = Mathf.Clamp01(rideT);
            float u = rideUp ? 1f - Smooth(t) : t * t * (1.6f - 0.6f * t); // speeds up going down
            var path = riding.Path;
            float f = u * (path.Count - 1);
            int i = Mathf.Min(path.Count - 2, Mathf.FloorToInt(f));
            var p = Vector3.Lerp(path[i], path[i + 1], f - i);
            var along = rideUp ? path[i] - path[i + 1] : path[i + 1] - path[i];
            Player.Ride(p - Vector3.up * 0.2f, along);
            if (rideT >= 1f)
            {
                Player.Riding = false;
                var end = rideUp ? path[0] : path[path.Count - 1];
                // Step off the ring so the ride doesn't start again.
                var off = rideUp ? new Vector3(-1.5f, 0f, -2.2f) : new Vector3(0f, 0f, 2.5f);
                var feet = end + off;
                Player.Place(new Vector3(feet.x, 0f, feet.z), Player.Yaw, Player.Pitch);
                riding = null;
            }
        }

        static float Smooth(float t) => t * t * (3f - 2f * t);
    }
}

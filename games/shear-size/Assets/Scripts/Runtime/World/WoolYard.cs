using System.Collections.Generic;
using UnityEngine;

namespace ShearSize.World
{
    /// <summary>
    /// Where the wool's way through the camp runs, as plain numbers: the heap by the basket, the belt,
    /// the press, the dock, the crane, two loading bays side by side and the lorries' road. They come
    /// over the bridge, swing round the south of the bays, stop, and drive out up the spur to the lane.
    /// Angles are degrees from +X toward +Z. Models: tools/blender/woolline.py, press.py and lorry.py.
    /// </summary>
    public static class WoolYard
    {
        public static readonly Vector2 Heap = new Vector2(118.7f, 50.1f), Belt = new Vector2(119.4f, 48.85f), Travel = new Vector2(0.2f, -0.98f).normalized;
        /// <summary>From the belt's foot to the middle of the press; and to its open top, from the ground.</summary>
        public const float ToPress = 3.0f, PressTop = 1.63f;
        public static readonly Vector2 Press = Belt + Travel * ToPress;
        /// <summary>press.py models it at (119.25, 51.2) in the world, the boxes' middle 10 cm toward the basket: from there to its place. The belt feeds over its back, for there is a post on either side, and the bales come out of the door in front.</summary>
        public static Matrix4x4 PressPlace => Matrix4x4.TRS(new Vector3(Press.x, Land.Height(Press.x, Press.y), Press.y), PressTurn, Vector3.one) * Matrix4x4.Translate(PressFrom);
        public static readonly Vector3 PressFrom = new Vector3(-119.15f, 0f, -51.2f);
        public static Quaternion PressTurn => Quaternion.LookRotation(new Vector3(Travel.x, 0f, Travel.y), Vector3.up);
        /// <summary>Turns a model's +X to this direction on the ground.</summary>
        public static Quaternion Facing(Vector2 d) => Quaternion.LookRotation(new Vector3(-d.y, 0f, d.x), Vector3.up);
        /// <summary>To the travel direction's left, where the dock is.</summary>
        public static readonly Vector2 Out = new Vector2(-Travel.y, Travel.x);
        public static readonly Vector2 Dock = Press + Out * 1.95f;

        public const float BayAngle = 35f;
        public static readonly Vector2 Fore = new Vector2(Mathf.Cos(BayAngle * Mathf.Deg2Rad), Mathf.Sin(BayAngle * Mathf.Deg2Rad)), Left = new Vector2(-Fore.y, Fore.x);
        /// <summary>The back end of a lorry's bed in each bay. The third is the first bay before there is a crane (ByHand): a pace further on, so that a man with a bale gets round behind it.</summary>
        public static readonly Vector2[] Tail = { new Vector2(123.2f, 44.6f), new Vector2(123.2f, 44.6f) - Left * 4.2f, new Vector2(123.2f, 44.6f) + Fore * 1.0f - Left * 0.4f };
        public const int ByHand = 2;
        /// <summary>Where a man stands to toss a bale onto the bed in that bay.</summary>
        public static readonly Vector2 Toss = Tail[ByHand] - Fore * 1.1f + Left * 1.25f;

        /// <summary>The two bales' places on the dock before the crane, metres along Travel: the near one first.</summary>
        public static readonly float[] DockByHand = { 0f, -0.8f };
        /// <summary>The way a bale takes on the rollers from the press door to the dock (woolline.py, ROLLWAY): x to the press's right, y out of the door.</summary>
        public static Vector2 Rollway(float t)
        {
            float u = 1f - t; return new Vector2(0f, 1.16f) * (u * u * u) + new Vector2(-1.00f, 1.42f) * (3f * t * u * u) + new Vector2(-1.12f, 0.02f) * (3f * t * t * u) + new Vector2(-1.95f, 0f) * (t * t * t);
        }
        /// <summary>The ground, or the deck of the dock.</summary>
        public static float Deck(Vector2 p)
        {
            var d = p - Dock; return Mathf.Abs(Vector2.Dot(d, Travel)) < 1.32f && Mathf.Abs(Vector2.Dot(d, Out)) < 0.88f ? Land.Height(Dock.x, Dock.y) + 0.158f : Land.Height(p.x, p.y);
        }

        /// <summary>Where the man with the fork stands: beside the line from the heap to the press, a fork's reach from a heap this wide.</summary>
        public static Vector2 Forker(float heap)
        {
            var d = (Press - Heap).normalized; float far = Mathf.Max(1.14f, heap + 0.42f);
            return Heap + d * Mathf.Sqrt(far * far - 0.81f) + new Vector2(d.y, -d.x) * 0.9f;
        }
        /// <summary>And where he leans on it once the belt does his work.</summary>
        public static readonly Vector2 Rest = Belt + Travel * 0.9f + Out * 1.55f;
        public static readonly Vector2 Crane = Tail[0] - Left * 2.1f - Fore * 0.3f;

        /// <summary>A lorry's rear axle is this far ahead of its bed's back end, whichever lorry it is.</summary>
        public const float AxleFromTail = 1.07f;

        /// <summary>A lorry's way in and out again, as the rear axle runs; it stands loading at `Stop` metres.</summary>
        public sealed class Route
        {
            public Vector2[] P; public float[] S; public float Stop, Hold;
            public float Length => S[S.Length - 1];
            int near;
            public Vector2 At(float s)
            {
                s = Mathf.Clamp(s, 0f, Length);
                if (near >= S.Length - 1 || S[near] > s) near = 0;
                while (near < S.Length - 2 && S[near + 1] < s) near++;
                return Vector2.Lerp(P[near], P[near + 1], (s - S[near]) / Mathf.Max(1e-4f, S[near + 1] - S[near]));
            }
        }

        const float KeepLeft = 1.35f, From = 238f;
        /// <summary>Lorries that meet on the lane keep left; over the bridge and through the gate each has the middle.</summary>
        static float Aside(float x) => KeepLeft * Mathf.Max(Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(180f, 171f, x)), Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(203f, 212f, x)));

        static List<Vector2> LaneFrom(float x0, float x1)
        {
            var l = new List<Vector2>(); // from the hills to the camp
            for (int i = 0; i < Land.Lane.Length; i++) if (Land.Lane[i].x <= x1 && Land.Lane[i].x >= x0) l.Add(Land.Lane[i]);
            return l;
        }

        public static readonly Route[] Routes = { MakeRoute(0), MakeRoute(1), MakeRoute(ByHand) };

        static Route MakeRoute(int bay)
        {
            var axle = Tail[bay] + Fore * AxleFromTail;
            bool first = bay != 1; float r = first ? 5f : 4.5f, before = first ? 1.5f : 1f;
            var centre = axle - Fore * before - Left * r;
            var way = new List<Vector2>();
            var lane = LaneFrom(166f, From);
            for (int i = 0; i < lane.Count; i++)
            {
                var along = (lane[Mathf.Min(i + 1, lane.Count - 1)] - lane[Mathf.Max(i - 1, 0)]).normalized; // toward the camp
                way.Add(lane[i] + new Vector2(-along.y, along.x) * Aside(lane[i].x));
            }
            way.AddRange(new[] { new Vector2(159.5f, 62f), new Vector2(151.5f, 55.5f), new Vector2(145f, 48f), new Vector2(139f, 41f) });
            // Round clockwise until it points the bay's way.
            for (int k = 0; k <= 6; k++) { float a = (-55f - k * 30f) * Mathf.Deg2Rad; way.Add(centre + new Vector2(Mathf.Cos(a), Mathf.Sin(a)) * r); }
            int stop = way.Count; way.Add(axle);
            way.Add(axle + Fore * 2.6f); way.Add(axle + Fore * 5.4f);
            way.AddRange(first ? new[] { new Vector2(131.6f, 51.6f), new Vector2(134.2f, 56.6f), new Vector2(138.4f, 62.4f) }
                                  : new[] { new Vector2(133.2f, 48.4f), new Vector2(134.8f, 55f), new Vector2(138.6f, 62.2f) });
            way.Add(new Vector2(144.5f, 66.6f));
            lane = LaneFrom(150f, From); lane.Reverse();
            for (int i = 0; i < lane.Count; i++)
            {
                var along = (lane[Mathf.Min(i + 1, lane.Count - 1)] - lane[Mathf.Max(i - 1, 0)]).normalized;
                way.Add(lane[i] + new Vector2(-along.y, along.x) * Aside(lane[i].x));
            }
            var p = Land.Smooth(way.ToArray());
            var route = new Route { P = p, S = new float[p.Length] };
            float best = float.MaxValue;
            for (int i = 0; i < p.Length; i++)
            {
                if (i > 0) route.S[i] = route.S[i - 1] + (p[i] - p[i - 1]).magnitude;
                float d = (p[i] - axle).sqrMagnitude;
                if (d < best) { best = d; route.Stop = route.S[i]; }
            }
            // Where one waits while its bay is taken: out on the pasture, clear of the lane and the other bay.
            best = float.MaxValue;
            for (int i = 0; i < p.Length && route.S[i] < route.Stop; i++)
            {
                float d = (p[i] - new Vector2(148f, 51.5f)).sqrMagnitude;
                if (d < best) { best = d; route.Hold = route.S[i]; }
            }
            return route;
        }

        /// <summary>The ground under a wheel: the land, or the deck of the bridge (scenery.py, deck).</summary>
        public static float Road(Vector2 p)
        {
            float bx = Land.BrookX(Land.BridgeZ), d = Mathf.Abs(p.x - bx);
            if (d >= 7.2f || Mathf.Abs(p.y - Land.BridgeZ) > 3f) return Land.Height(p.x, p.y);
            float level = (Land.Height(bx - 6.9f, Land.BridgeZ) + Land.Height(bx + 6.9f, Land.BridgeZ)) * 0.5f;
            return level + 0.8f * (0.5f + 0.5f * Mathf.Cos(Mathf.PI * Mathf.Clamp01(d / 6.6f))) + 0.02f;
        }

        /// <summary>The middle of the ruts from the lane round to the bays, for the ground and the grass.</summary>
        public static Vector2[] Ruts(int bay)
        {
            var r = Routes[bay]; var l = new List<Vector2>();
            for (int i = 0; i < r.P.Length; i++) if (r.P[i].x < 166f) l.Add(r.P[i]);
            return l.ToArray();
        }
    }
}

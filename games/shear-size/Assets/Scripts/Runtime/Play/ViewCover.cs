using System.Collections.Generic;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// What stands between the player and the world: the tool, the hand and the armful of wool (whatever hangs on
    /// the camera) and the panels of the HUD, on a coarse grid over the picture. Anything that must be seen (a new
    /// Baa-bot) asks here for room. The models are looked over once, at the start: each part leaves a few hundred
    /// dots, evenly spread as the eye sees them. The grid is marked from those, only when what is held has
    /// changed or (a vehicle swings with the wool under it) is a little old, and never for longer than allowed in one frame.
    /// </summary>
    public sealed class ViewCover
    {
        const int W = 72, H = 40;
        const float Apart = 0.04f, Round = 0.022f; // a dot every 2.3 degrees or so, each as wide
        const int FirstVehicle = 5;

        sealed class Part { public Transform At; public GameObject Object; public Vector4[] Dots; } // xyz, radius: its own space
        readonly List<Part> parts = new List<Part>();
        bool[] held = new bool[W * H], next = new bool[W * H]; readonly bool[] panels = new bool[W * H];
        readonly List<Rect> rects = new List<Rect>();
        ToolView view; Transform armful;

        // The look of the camera now.
        Matrix4x4 toView; Vector3 eye; float sx, sy;
        // What the grid shows, and the one being marked.
        int tool = -1, marking = -1, part, dot; float wide, high, load, since = -99f, newWide, newHigh, newLoad;

        public int Dots { get { int n = 0; foreach (var p in parts) n += p.Dots.Length; return n; } }
        int Held => view != null ? view.Held : 0;
        float Load => armful != null && armful.gameObject.activeInHierarchy ? Mathf.Round(armful.lossyScale.x * 50f) : 0f;

        /// <summary>Looks over all the tools, once. The armful is a ball that grows.</summary>
        public void Learn(Camera cam, ToolView tools, CarryView carry)
        {
            view = tools; parts.Clear();
            var seen = new HashSet<Vector3Int>(); var dots = new List<Vector4>();
            foreach (var r in cam.GetComponentsInChildren<Renderer>(true))
            {
                var mesh = r is SkinnedMeshRenderer s ? s.sharedMesh : r.TryGetComponent<MeshFilter>(out var f) ? f.sharedMesh : null;
                if (mesh == null || !mesh.isReadable) continue;
                dots.Clear();
                if (carry != null && r.transform.IsChildOf(carry.transform))
                {
                    armful = r.transform; var b = mesh.bounds;
                    dots.Add(new Vector4(b.center.x, b.center.y, b.center.z, (b.extents.x + b.extents.y + b.extents.z) / 3f));
                }
                else
                {
                    // Per part: a wheel must not take the dots of the header behind it, which swings.
                    seen.Clear(); var toEye = tools.FromEye(r.transform); float size = toEye.lossyScale.x;
                    var points = mesh.vertices; var corners = mesh.triangles; var from = new Vector3[points.Length];
                    for (int i = 0; i < points.Length; i++) from[i] = toEye.MultiplyPoint3x4(points[i]);
                    for (int t = 0; t < corners.Length; t += 3)
                    {
                        Vector3 a = from[corners[t]], b = from[corners[t + 1]], c = from[corners[t + 2]];
                        float near = Mathf.Max(0.05f, Mathf.Min(a.magnitude, Mathf.Min(b.magnitude, c.magnitude)));
                        int n = Mathf.Clamp(Mathf.CeilToInt(Mathf.Max((a - b).magnitude, Mathf.Max((b - c).magnitude, (c - a).magnitude)) / (near * Apart * 0.5f)), 1, 80);
                        for (int i = 0; i <= n; i++)
                            for (int j = 0; j <= n - i; j++)
                            {
                                float u = (float)i / n, v = (float)j / n; var p = a + (b - a) * u + (c - a) * v; float far = Mathf.Max(0.05f, p.magnitude);
                                if (!seen.Add(Vector3Int.RoundToInt(p / (far * Apart)))) continue;
                                var o = points[corners[t]] + (points[corners[t + 1]] - points[corners[t]]) * u + (points[corners[t + 2]] - points[corners[t]]) * v;
                                dots.Add(new Vector4(o.x, o.y, o.z, far * Round / Mathf.Max(1e-4f, size)));
                            }
                    }
                }
                parts.Add(new Part { At = r.transform, Object = r.gameObject, Dots = dots.ToArray() });
            }
        }

        /// <summary>From where the player looks now. Before anything is asked in a frame.</summary>
        public void Look(Camera cam)
        {
            toView = cam.worldToCameraMatrix; eye = cam.transform.position;
            float tan = Mathf.Tan(cam.fieldOfView * 0.5f * Mathf.Deg2Rad); sy = 0.5f / tan; sx = sy / cam.aspect;
        }

        /// <summary>Whether the grid shows what is held now. A hand tool keeps its place in the picture; a vehicle's grid ages.</summary>
        public bool Fits(float age) => tool == Held && wide == sx && high == sy && load == Load && (tool < FirstVehicle || Time.time - since <= age);
        public bool Vehicle => Held >= FirstVehicle;

        /// <summary>Goes on marking until the clock says `until`. True once there is a grid for what is held, no older than that.</summary>
        public bool Keep(float age, long until, System.Func<long> clock, System.Action<List<Rect>> addPanels)
        {
            if (marking < 0 && Fits(age)) return true;
            if (marking != Held || newWide != sx || newHigh != sy)
            {
                marking = Held; newWide = sx; newHigh = sy; newLoad = Load; part = dot = 0;
                System.Array.Clear(next, 0, next.Length);
                System.Array.Clear(panels, 0, panels.Length); rects.Clear(); addPanels?.Invoke(rects);
                for (int i = 0; i < rects.Count; i++) { var r = rects[i]; Block(panels, r.xMin * W, r.yMin * H, r.xMax * W, r.yMax * H); }
            }
            for (; part < parts.Count; part++, dot = 0)
            {
                var p = parts[part]; if (!p.Object.activeInHierarchy) continue;
                var m = toView * p.At.localToWorldMatrix; float size = p.At.lossyScale.x, kx = sx * W, ky = sy * H; var dots = p.Dots;
                while (dot < dots.Length)
                {
                    for (int end = Mathf.Min(dots.Length, dot + 32); dot < end; dot++)
                    {
                        var d = dots[dot]; float z = -(m.m20 * d.x + m.m21 * d.y + m.m22 * d.z + m.m23); if (z < 0.02f) continue;
                        float x = (m.m00 * d.x + m.m01 * d.y + m.m02 * d.z + m.m03) * kx / z + W * 0.5f, y = (m.m10 * d.x + m.m11 * d.y + m.m12 * d.z + m.m13) * ky / z + H * 0.5f;
                        float rx = d.w * size * kx / z, ry = d.w * size * ky / z;
                        if (x + rx > 0f && y + ry > 0f && x - rx < W && y - ry < H) Block(next, x - rx, y - ry, x + rx, y + ry);
                    }
                    if (clock() > until) return tool == Held && wide == sx && high == sy && Time.time - since <= age + 0.5f; // the last one will do meanwhile
                }
            }
            (held, next) = (next, held); tool = marking; wide = newWide; high = newHigh; load = newLoad; since = Time.time; marking = -1;
            return true;
        }

        static void Block(bool[] grid, float x0, float y0, float x1, float y1)
        {
            int i0 = x0 < 0f ? 0 : (int)x0, j0 = y0 < 0f ? 0 : (int)y0, i1 = x1 >= W ? W - 1 : (int)x1, j1 = y1 >= H ? H - 1 : (int)y1;
            for (int j = j0; j <= j1; j++) for (int i = i0, k = j * W + i0; i <= i1; i++, k++) grid[k] = true;
        }

        /// <summary>Is this spot of the picture (0 to 1 both ways) covered, or outside it?</summary>
        public bool At(float x, float y)
        {
            if (!(x >= 0f && y >= 0f && x < 1f && y < 1f)) return true;
            int k = (int)(y * H) * W + (int)(x * W); return held[k] || panels[k];
        }

        /// <summary>Is this spot in the world covered, or outside the picture?</summary>
        public bool Over(Vector3 p)
        {
            float z = -(toView.m20 * p.x + toView.m21 * p.y + toView.m22 * p.z + toView.m23);
            return z <= 0f || At((toView.m00 * p.x + toView.m01 * p.y + toView.m02 * p.z + toView.m03) * sx / z + 0.5f, (toView.m10 * p.x + toView.m11 * p.y + toView.m12 * p.z + toView.m13) * sy / z + 0.5f);
        }

        /// <summary>Is this spot in the world in the picture, but behind what is held or driven? (Panels do not count.)</summary>
        public bool Behind(Vector3 p)
        {
            float z = -(toView.m20 * p.x + toView.m21 * p.y + toView.m22 * p.z + toView.m23); if (z <= 0f) return false;
            float x = (toView.m00 * p.x + toView.m01 * p.y + toView.m02 * p.z + toView.m03) * sx / z + 0.5f, y = (toView.m10 * p.x + toView.m11 * p.y + toView.m12 * p.z + toView.m13) * sy / z + 0.5f;
            return x >= 0f && y >= 0f && x < 1f && y < 1f && held[(int)(y * H) * W + (int)(x * W)];
        }

        /// <summary>The line of sight through a spot of the picture.</summary>
        public Ray Through(Vector2 v)
        {
            var d = new Vector3((v.x - 0.5f) / sx, (v.y - 0.5f) / sy, -1f);
            return new Ray(eye, new Vector3(toView.m00 * d.x + toView.m10 * d.y + toView.m20 * d.z, toView.m01 * d.x + toView.m11 * d.y + toView.m21 * d.z, toView.m02 * d.x + toView.m12 * d.y + toView.m22 * d.z));
        }
    }
}

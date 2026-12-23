using System.Collections.Generic;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// What stands between the player and the world: the tool, the hand and the armful of wool as they are
    /// drawn (whatever hangs on the camera), and the panels of the HUD, on a coarse grid over the picture.
    /// Anything that must be seen (a new Baa-bot) asks here for room. Drawn anew only when asked to.
    /// </summary>
    public sealed class ViewCover
    {
        const int W = 72, H = 40;
        readonly bool[] taken = new bool[W * H];
        readonly List<MeshFilter> filters = new List<MeshFilter>();
        readonly List<SkinnedMeshRenderer> skins = new List<SkinnedMeshRenderer>(); readonly List<Rect> panels = new List<Rect>();
        readonly Vector3[] clip = new Vector3[4]; readonly Vector2[] flat = new Vector2[4];
        int tool = -1; float aspect, drawn;

        /// <summary>
        /// Whether the grid still holds. A hand tool stays where it is in the picture; a vehicle does not nod with the view
        /// and its header follows the wool, so that grid is good for a moment only.
        /// </summary>
        public bool Fits(Camera cam, int withTool) => tool == withTool && Mathf.Abs(aspect - cam.aspect) < 0.01f && (withTool < 5 || Time.time - drawn < 1f);

        public void Draw(Camera cam, int withTool, System.Action<List<Rect>> addPanels)
        {
            tool = withTool; aspect = cam.aspect; drawn = Time.time;
            System.Array.Clear(taken, 0, taken.Length);
            cam.GetComponentsInChildren(false, filters);
            foreach (var f in filters) if (f.TryGetComponent<MeshRenderer>(out var r) && r.enabled) Project(cam, f.sharedMesh, f.transform.localToWorldMatrix);
            cam.GetComponentsInChildren(false, skins);
            foreach (var s in skins) if (s.enabled) Project(cam, s.sharedMesh, s.transform.localToWorldMatrix);
            panels.Clear(); addPanels?.Invoke(panels);
            foreach (var p in panels)
                for (int j = Mathf.Max(0, Mathf.FloorToInt(p.yMin * H)); j < Mathf.Min(H, Mathf.CeilToInt(p.yMax * H)); j++)
                    for (int i = Mathf.Max(0, Mathf.FloorToInt(p.xMin * W)); i < Mathf.Min(W, Mathf.CeilToInt(p.xMax * W)); i++) taken[j * W + i] = true;
        }

        /// <summary>Is this spot of the picture (0 to 1 both ways) covered, or outside it?</summary>
        public bool At(Vector2 v) => !(v.x >= 0f && v.y >= 0f && v.x < 1f && v.y < 1f) || taken[(int)(v.y * H) * W + (int)(v.x * W)];

        /// <summary>A model's corners and triangles, read out once: they are asked for again and again while a bot falls.</summary>
        sealed class Shape { public Vector3[] Points, Seen; public Vector2[] Flat; public int[] Corners; }
        readonly Dictionary<Mesh, Shape> shapes = new Dictionary<Mesh, Shape>();

        void Project(Camera cam, Mesh mesh, Matrix4x4 place)
        {
            if (mesh == null || !mesh.isReadable) return;
            if (!shapes.TryGetValue(mesh, out var m))
            {
                m = new Shape { Points = mesh.vertices, Corners = mesh.triangles };
                m.Seen = new Vector3[m.Points.Length]; m.Flat = new Vector2[m.Points.Length]; shapes[mesh] = m;
            }
            var to = cam.worldToCameraMatrix * place; float tan = Mathf.Tan(cam.fieldOfView * 0.5f * Mathf.Deg2Rad), near = cam.nearClipPlane;
            float sx = 0.5f * W / (tan * cam.aspect), sy = 0.5f * H / tan;
            var points = m.Points; var seen = m.Seen; var dots = m.Flat; var corners = m.Corners;
            for (int i = 0; i < points.Length; i++)
            {
                var p = points[i];
                float x = to.m00 * p.x + to.m01 * p.y + to.m02 * p.z + to.m03, y = to.m10 * p.x + to.m11 * p.y + to.m12 * p.z + to.m13, z = -(to.m20 * p.x + to.m21 * p.y + to.m22 * p.z + to.m23);
                seen[i].x = x; seen[i].y = y; seen[i].z = z;
                if (z < near) continue;
                x = x * sx / z + W * 0.5f; y = y * sy / z + H * 0.5f; dots[i].x = x; dots[i].y = y;
                if (x >= 0f && y >= 0f && x < W && y < H) taken[(int)y * W + (int)x] = true;
            }
            for (int t = 0; t < corners.Length; t += 3)
            {
                int ia = corners[t], ib = corners[t + 1], ic = corners[t + 2];
                bool a = seen[ia].z >= near, b = seen[ib].z >= near, c = seen[ic].z >= near;
                if (a && b && c)
                {
                    // Most are smaller than a square, and their corners are marked already.
                    float ax = dots[ia].x, ay = dots[ia].y, bx = dots[ib].x, by = dots[ib].y, cx = dots[ic].x, cy = dots[ic].y;
                    if (Near(ax, bx) && Near(ax, cx) && Near(bx, cx) && Near(ay, by) && Near(ay, cy) && Near(by, cy)) continue;
                    Fill(dots[ia], dots[ib], dots[ic]);
                }
                else if (a || b || c)
                {
                    // What is behind the eye is cut off at the near plane: up to four corners are left.
                    int n = 0;
                    for (int k = 0; k < 3; k++)
                    {
                        var u = seen[corners[t + k]]; var v = seen[corners[t + (k + 1) % 3]];
                        if (u.z >= near) clip[n++] = u;
                        if (u.z >= near != v.z >= near) clip[n++] = Vector3.Lerp(u, v, (near - u.z) / (v.z - u.z));
                    }
                    for (int k = 0; k < n; k++) flat[k] = new Vector2(clip[k].x * sx / clip[k].z + W * 0.5f, clip[k].y * sy / clip[k].z + H * 0.5f);
                    for (int k = 2; k < n; k++) Fill(flat[0], flat[k - 1], flat[k]);
                }
            }
        }

        static bool Near(float a, float b) => a - b < 0.7f && b - a < 0.7f;

        /// <summary>Marks the squares whose middle the triangle covers, and those its corners are in.</summary>
        void Fill(Vector2 a, Vector2 b, Vector2 c)
        {
            Mark(a); Mark(b); Mark(c);
            int x0 = Mathf.Max(0, Mathf.FloorToInt(Mathf.Min(a.x, Mathf.Min(b.x, c.x)))), x1 = Mathf.Min(W - 1, Mathf.FloorToInt(Mathf.Max(a.x, Mathf.Max(b.x, c.x))));
            int y0 = Mathf.Max(0, Mathf.FloorToInt(Mathf.Min(a.y, Mathf.Min(b.y, c.y)))), y1 = Mathf.Min(H - 1, Mathf.FloorToInt(Mathf.Max(a.y, Mathf.Max(b.y, c.y))));
            if (x0 == x1 && y0 == y1) return;
            for (int j = y0; j <= y1; j++)
                for (int i = x0; i <= x1; i++)
                {
                    var p = new Vector2(i + 0.5f, j + 0.5f);
                    float u = Side(a, b, p), v = Side(b, c, p), w = Side(c, a, p);
                    if (u >= 0f && v >= 0f && w >= 0f || u <= 0f && v <= 0f && w <= 0f) taken[j * W + i] = true;
                }
        }

        static float Side(Vector2 a, Vector2 b, Vector2 p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
        void Mark(Vector2 p) { if (p.x >= 0f && p.y >= 0f && p.x < W && p.y < H) taken[(int)p.y * W + (int)p.x] = true; }
    }
}

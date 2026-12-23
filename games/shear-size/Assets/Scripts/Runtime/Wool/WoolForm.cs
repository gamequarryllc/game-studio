using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace ShearSize.Wool
{
    /// <summary>
    /// A picture of the fine grid's slopes, hollows and cut edges for the wool shader. Sixteen layers of wool
    /// each looked these up again at every point, every frame; here the GPU works them out once for the tiles
    /// that changed, just before the next frame is drawn.
    /// </summary>
    sealed class WoolForm : IDisposable
    {
        readonly int tiles; readonly Texture cur, orig; readonly Material material; readonly RenderTexture form;
        readonly bool[] stale; readonly List<int> list = new List<int>();

        public WoolForm(int res, int tile, float cell, Texture cur, Texture orig)
        {
            tiles = res / tile; stale = new bool[tiles * tiles]; this.cur = cur; this.orig = orig;
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) return;
            material = new Material(Resources.Load<Shader>("Shaders/WoolForm")) { hideFlags = HideFlags.DontSave };
            material.SetVector("_WoolFormSize", new Vector4(res, 1f / res, cell, 1f / (res * cell)));
            form = new RenderTexture(res, res, 0, RenderTextureFormat.ARGBHalf, RenderTextureReadWrite.Linear)
            { name = "WoolForm", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Repeat, useMipMap = false, hideFlags = HideFlags.DontSave };
            RenderPipelineManager.beginContextRendering += Draw;
        }

        public void Bind() { if (form != null) Shader.SetGlobalTexture("_WoolForm", form); }

        /// <summary>A tile's wool changed. Its neighbours look across the edge, so they are done again too.</summary>
        public void Changed(int slotX, int slotY)
        {
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) Mark(((slotY + j) & (tiles - 1)) * tiles + ((slotX + i) & (tiles - 1)));
        }

        void Mark(int slot) { if (!stale[slot]) { stale[slot] = true; list.Add(slot); } }

        void Draw(ScriptableRenderContext context, List<Camera> cameras)
        {
            if (!form.IsCreated()) { form.Create(); for (int s = 0; s < stale.Length; s++) Mark(s); } // new, or the system took it
            if (list.Count == 0) return;
            var was = RenderTexture.active;
            Graphics.SetRenderTarget(form);
            material.SetTexture("_WoolFormCur", cur); material.SetTexture("_WoolFormOrig", orig);
            material.SetPass(0);
            GL.Begin(GL.QUADS);
            float w = 1f / tiles;
            foreach (int s in list)
            {
                float x = s % tiles * w, y = s / tiles * w; stale[s] = false;
                GL.Vertex3(x, y, 0f); GL.Vertex3(x, y + w, 0f); GL.Vertex3(x + w, y + w, 0f); GL.Vertex3(x + w, y, 0f);
            }
            GL.End();
            list.Clear(); RenderTexture.active = was;
        }

        public void Dispose()
        {
            if (form == null) return;
            RenderPipelineManager.beginContextRendering -= Draw;
            form.Release();
            if (Application.isPlaying) { UnityEngine.Object.Destroy(form); UnityEngine.Object.Destroy(material); }
            else { UnityEngine.Object.DestroyImmediate(form); UnityEngine.Object.DestroyImmediate(material); }
        }
    }
}

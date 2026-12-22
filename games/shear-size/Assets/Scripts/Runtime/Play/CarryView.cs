using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// What you carry, at lower left (feel spec 5): a fistful of fleece that grows
    /// through five sizes with the load. Full: it sheds a tuft a second.
    /// </summary>
    public sealed class CarryView : MonoBehaviour
    {
        public static readonly Vector3 BundleLocal = new Vector3(-0.16f, -0.12f, 0.33f);
        /// <summary>Where the armful is from the camera, at the chosen field of view.</summary>
        public static Vector3 InView => Vector3.Scale(BundleLocal, PlayerController.HandScale);
        public Cutter Cutter;
        Transform bundle;
        float shown, pulse;

        public static CarryView Create(Transform camera, Cutter cutter)
        {
            var go = new GameObject("CarryView");
            go.transform.SetParent(camera, false);
            var v = go.AddComponent<CarryView>();
            v.Cutter = cutter;
            var b = new GameObject("Bundle");
            b.transform.SetParent(go.transform, false);
            b.AddComponent<MeshFilter>().sharedMesh = Tufts.FluffMesh(3);
            var r = b.AddComponent<MeshRenderer>();
            r.sharedMaterial = Resources.Load<Material>("Materials/Tuft");
            r.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
            var block = new MaterialPropertyBlock();
            block.SetColor("_BaseColor", new Color(0.86f, 0.84f, 0.79f));
            block.SetFloat("_Detail", 0.7f); // small locks: the big ones looked smeared
            r.SetPropertyBlock(block);
            b.transform.localPosition = BundleLocal;
            b.transform.localRotation = Quaternion.Euler(10f, 30f, 0f);
            v.bundle = b.transform;
            v.Fit();
            return v;
        }

        void Fit() => transform.localScale = PlayerController.HandScale;

        /// <summary>Shows a load by hand, 0 to 1, for a still picture.</summary>
        public void Pose(float fill) { Fit(); bundle.localScale = Vector3.one * (0.03f + 0.07f * fill); }

        public void Bump() => pulse = 1f;

        void LateUpdate()
        {
            if (Cutter == null) return;
            Fit();
            float fill = Cutter.CarryCap > 0 ? Cutter.Carry / Cutter.CarryCap : 0f;
            float step = Mathf.Ceil(fill * 5f) / 5f; // five sizes
            shown = Mathf.MoveTowards(shown, step, Time.deltaTime * 2f);
            pulse = Mathf.MoveTowards(pulse, 0f, Time.deltaTime * 6f);
            float size = shown <= 0.001f ? 0f : 0.03f + 0.07f * shown;
            bundle.localScale = Vector3.one * size * (1f + 0.12f * pulse);
            bundle.gameObject.SetActive(size > 0f);
        }
    }
}

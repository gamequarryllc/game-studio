using UnityEngine;

namespace ShearSize.Boot
{
    /// <summary>
    /// Pipeline placeholder: proves the build runs on a phone. Lights a field and
    /// a very large sheep-shaped mound. Replaced by the real game in milestone 2.
    /// </summary>
    public sealed class Bootstrap : MonoBehaviour
    {
        void Start()
        {
            Application.targetFrameRate = 60;

            var ground = GameObject.CreatePrimitive(PrimitiveType.Plane);
            ground.name = "Field";
            ground.transform.localScale = new Vector3(60f, 1f, 60f);

            var body = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            body.name = "Sheep";
            body.transform.position = new Vector3(0f, 17f, 140f);
            body.transform.localScale = new Vector3(120f, 34f, 180f);
        }
    }
}

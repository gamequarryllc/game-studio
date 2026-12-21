using ShearSize.World;
using UnityEngine;

namespace ShearSize.Boot
{
    /// <summary>Builds the world when the game starts. The controller arrives in the next step.</summary>
    public sealed class Bootstrap : MonoBehaviour
    {
        void Start()
        {
            Application.targetFrameRate = 60;
            foreach (var cam in FindObjectsByType<Camera>(FindObjectsSortMode.None))
                if (cam.gameObject.scene == gameObject.scene) cam.gameObject.SetActive(false);
            foreach (var l in FindObjectsByType<Light>(FindObjectsSortMode.None))
                l.gameObject.SetActive(false);
            WorldBuilder.Build();
        }
    }
}

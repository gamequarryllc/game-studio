using ShearSize.Play;
using ShearSize.World;
using UnityEngine;

namespace ShearSize.Boot
{
    /// <summary>Builds the world and starts the game when the scene loads.</summary>
    public sealed class Bootstrap : MonoBehaviour
    {
        void Start()
        {
            Application.targetFrameRate = 60;
            foreach (var cam in FindObjectsByType<Camera>(FindObjectsSortMode.None))
                if (cam.gameObject.scene == gameObject.scene) cam.gameObject.SetActive(false);
            foreach (var l in FindObjectsByType<Light>(FindObjectsSortMode.None))
                l.gameObject.SetActive(false);
            Quality.Apply(Quality.Current);
            gameObject.AddComponent<PaceKeeper>();
            var game = Game.Start(WorldBuilder.Build());
            SaveGame.Attach(game);
            FirstLook.Attach(game);
        }
    }
}

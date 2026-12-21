using System.IO;
using ShearSize.Boot;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace ShearSize.EditorTools
{
    /// <summary>
    /// Writes every project setting in code, so the project builds the same way on
    /// a fresh CI machine with no one clicking through the editor.
    /// Run: Unity -batchmode -quit -projectPath games/shear-size -executeMethod ShearSize.EditorTools.ProjectSetup.Run
    /// </summary>
    public static class ProjectSetup
    {
        public const string BundleId = "com.gamequarry.shearsize";
        public const string ScenePath = "Assets/Scenes/Main.unity";
        const string SettingsDir = "Assets/Settings";
        const string UrpAssetPath = SettingsDir + "/ShearSize_URP.asset";
        const string RendererPath = SettingsDir + "/ShearSize_Renderer.asset";

        public static void Run()
        {
            Debug.Log($"[setup] Unity {Application.unityVersion}");
            ConfigurePlayer();
            EnsureRenderPipeline();
            EnsureScene();
            AssetDatabase.SaveAssets();
            Debug.Log("[setup] done");
        }

        static void ConfigurePlayer()
        {
            PlayerSettings.companyName = "Game Quarry";
            PlayerSettings.productName = "Shear Size";
            PlayerSettings.bundleVersion = Arg("-appVersion") ?? "0.1.0";
            PlayerSettings.iOS.buildNumber = Arg("-buildNumber") ?? "1";
            PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.iOS, BundleId);
            PlayerSettings.SetScriptingBackend(NamedBuildTarget.iOS, ScriptingImplementation.IL2CPP);
            PlayerSettings.SetGraphicsAPIs(BuildTarget.iOS, new[] { GraphicsDeviceType.Metal });
            PlayerSettings.colorSpace = ColorSpace.Linear;

            // Newer iPhones only, landscape, full screen.
            PlayerSettings.iOS.targetDevice = iOSTargetDevice.iPhoneOnly;
            PlayerSettings.iOS.targetOSVersionString = "16.0";
            PlayerSettings.defaultInterfaceOrientation = UIOrientation.AutoRotation;
            PlayerSettings.allowedAutorotateToLandscapeLeft = true;
            PlayerSettings.allowedAutorotateToLandscapeRight = true;
            PlayerSettings.allowedAutorotateToPortrait = false;
            PlayerSettings.allowedAutorotateToPortraitUpsideDown = false;
            PlayerSettings.statusBarHidden = true;
            PlayerSettings.iOS.hideHomeButton = true;
            PlayerSettings.iOS.requiresFullScreen = true;
            PlayerSettings.SplashScreen.show = false;
            PlayerSettings.SplashScreen.showUnityLogo = false;

            var team = Arg("-appleTeamId");
            if (!string.IsNullOrEmpty(team))
            {
                PlayerSettings.iOS.appleDeveloperTeamID = team;
                PlayerSettings.iOS.appleEnableAutomaticSigning = true;
            }
        }

        static void EnsureRenderPipeline()
        {
            Directory.CreateDirectory(SettingsDir);
            var urp = AssetDatabase.LoadAssetAtPath<UniversalRenderPipelineAsset>(UrpAssetPath);
            if (urp == null)
            {
                var renderer = ScriptableObject.CreateInstance<UniversalRendererData>();
                AssetDatabase.CreateAsset(renderer, RendererPath);
                urp = UniversalRenderPipelineAsset.Create(renderer);
                AssetDatabase.CreateAsset(urp, UrpAssetPath);
                Debug.Log("[setup] created URP asset");
            }

            urp.supportsHDR = true;
            urp.msaaSampleCount = 4;
            urp.renderScale = 1f;
            urp.shadowDistance = 150f;
            EditorUtility.SetDirty(urp);

            GraphicsSettings.defaultRenderPipeline = urp;
            int current = QualitySettings.GetQualityLevel();
            for (int i = 0; i < QualitySettings.names.Length; i++)
            {
                QualitySettings.SetQualityLevel(i, false);
                QualitySettings.renderPipeline = urp;
            }
            QualitySettings.SetQualityLevel(current, false);
        }

        static void EnsureScene()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(ScenePath));
            if (!File.Exists(ScenePath))
            {
                var scene = EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
                new GameObject("Bootstrap").AddComponent<Bootstrap>();
                EditorSceneManager.SaveScene(scene, ScenePath);
                Debug.Log("[setup] created " + ScenePath);
            }
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
        }

        internal static string Arg(string name)
        {
            var args = System.Environment.GetCommandLineArgs();
            for (int i = 0; i < args.Length - 1; i++)
                if (args[i] == name) return args[i + 1];
            return null;
        }
    }
}

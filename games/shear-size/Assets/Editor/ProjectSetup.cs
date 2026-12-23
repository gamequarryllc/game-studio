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
            EnsureMaterials();
            EnsurePostProfile();
            ConfigureIcons();
            EnsureScene();
            AssetDatabase.SaveAssets();
            Debug.Log("[setup] done");
        }

        /// <summary>UI icons: crisp, clamped, no mipmaps, transparent edges.</summary>
        static void ConfigureIcons()
        {
            foreach (var guid in AssetDatabase.FindAssets("t:Texture2D", new[] { "Assets/Resources/Icons" }))
            {
                var path = AssetDatabase.GUIDToAssetPath(guid);
                if (!(AssetImporter.GetAtPath(path) is TextureImporter ti)) continue;
                if (ti.textureShape == TextureImporterShape.Texture2D && ti.alphaIsTransparency && !ti.mipmapEnabled && ti.wrapMode == TextureWrapMode.Clamp) continue;
                ti.textureType = TextureImporterType.Default;
                ti.textureShape = TextureImporterShape.Texture2D; // the HDRI setup leaves new PNGs importing as cube maps
                ti.alphaIsTransparency = true; ti.mipmapEnabled = false;
                ti.wrapMode = TextureWrapMode.Clamp; ti.filterMode = FilterMode.Bilinear;
                ti.textureCompression = TextureImporterCompression.Uncompressed;
                ti.SaveAndReimport();
            }
        }

        static void ConfigurePlayer()
        {
            PlayerSettings.companyName = "Game Quarry";
            PlayerSettings.productName = "Shear Size";
            PlayerSettings.bundleVersion = Arg("-appVersion") ?? (PlayerSettings.bundleVersion == "" ? "1.0.0" : PlayerSettings.bundleVersion);
            PlayerSettings.iOS.buildNumber = Arg("-buildNumber") ?? (PlayerSettings.iOS.buildNumber == "" ? "1" : PlayerSettings.iOS.buildNumber);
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
            // The player's own music or podcast keeps playing, and the silent switch silences the game.
            PlayerSettings.muteOtherAudioSources = false;
            // App icon (tools/blender/icon.py): one 1024 px image, no alpha; Xcode gets every size from it.
            const string IconPath = "Assets/Art/AppIcon.png";
            if (AssetImporter.GetAtPath(IconPath) is TextureImporter iconImporter)
            {
                iconImporter.textureCompression = TextureImporterCompression.Uncompressed;
                iconImporter.mipmapEnabled = false;
                iconImporter.npotScale = TextureImporterNPOTScale.None;
                iconImporter.alphaSource = TextureImporterAlphaSource.None;
                iconImporter.textureShape = TextureImporterShape.Texture2D;
                iconImporter.SaveAndReimport();
                var icon = AssetDatabase.LoadAssetAtPath<Texture2D>(IconPath);
                PlayerSettings.SetIcons(NamedBuildTarget.Unknown, new[] { icon }, IconKind.Any);
            }
            // Input System for touch (2 = both, so editor tools keep working).
            var ps = AssetDatabase.LoadAllAssetsAtPath("ProjectSettings/ProjectSettings.asset");
            if (ps.Length > 0)
            {
                var so = new SerializedObject(ps[0]);
                var input = so.FindProperty("activeInputHandler");
                if (input != null && input.intValue != 2) { input.intValue = 2; so.ApplyModifiedPropertiesWithoutUndo(); }
            }
            PlayerSettings.SplashScreen.showUnityLogo = false;
            PlayerSettings.enableFrameTimingStats = true; // Pace asks how long the GPU took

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

            // Feel spec section 7: 60 fps on iPhone 13.
            urp.supportsHDR = true;
            urp.msaaSampleCount = 4;
            urp.renderScale = 0.9f;
            urp.shadowDistance = 110f; // the evening sun is low and its shadows long
            urp.shadowCascadeCount = 4;
            urp.shadowDepthBias = 1f;
            urp.shadowNormalBias = 1.5f;
            var so = new SerializedObject(urp);
            var soft = so.FindProperty("m_SoftShadowsSupported");
            if (soft != null) soft.boolValue = true;
            var res = so.FindProperty("m_MainLightShadowmapResolution");
            if (res != null) res.intValue = 2048;
            so.ApplyModifiedPropertiesWithoutUndo();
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

        const string ResDir = "Assets/Resources";

        static void EnsureMaterials()
        {
            Directory.CreateDirectory(ResDir + "/Materials");
            var lit = Shader.Find("Universal Render Pipeline/Lit");
            MeadowMaterial();
            var fleece = ShaderMaterial("Fleece", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/FleeceFar.shader"));
            FleeceTexture("FleeceLocks", TextureWrapMode.Repeat); FleeceTexture("ShornSkin", TextureWrapMode.Repeat); FleeceTexture("ShornBroad", TextureWrapMode.Repeat); FleeceTexture("FleeceFringe", TextureWrapMode.Clamp);
            // Uncut wool is weathered; a cut must stand out from it at 30 m.
            fleece.SetColor("_TipColor", new Color(0.725f, 0.695f, 0.63f));
            fleece.SetColor("_DeepColor", new Color(0.60f, 0.555f, 0.48f)); // the dingy patches
            fleece.SetColor("_CutColor", new Color(0.97f, 0.975f, 0.97f));
            ShaderMaterial("FleeceFringe", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/FleeceFringe.shader"));
            var hoof = ShaderMaterial("Hoof", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Hoof.shader"));
            hoof.SetColor("_HornColor", new Color(0.062f, 0.064f, 0.068f).gamma); // linear values
            hoof.SetColor("_StreakColor", new Color(0.165f, 0.162f, 0.155f).gamma);
            hoof.SetColor("_MudColor", new Color(0.080f, 0.057f, 0.035f).gamma);
            hoof.SetFloat("_Smoothness", 0.30f);
            ShaderMaterial("Grass", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Grass.shader")).enableInstancing = true;
            ShaderMaterial("Water", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Water.shader"));
            ShaderMaterial("Prop", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Prop.shader"));
            ShaderMaterial("Coat", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Coat.shader"));
            ShaderMaterial("Bot", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Bot.shader"));
            ShaderMaterial("Farmhand", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Farmhand.shader"));
            // Same shader as the props with little of the wood grain: canvas, enamel, coins.
            var plastic = ShaderMaterial("Plastic", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Prop.shader"));
            plastic.SetFloat("_Grain", 0.15f); plastic.SetFloat("_Lamp", 0f);
            ShaderMaterial("Ewe", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Ewe.shader"));
            ShaderMaterial("Tool", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Tool.shader"));
            ShaderMaterial("Lorry", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Lorry.shader"));
            ShaderMaterial("Glove", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Glove.shader"));
            var tree = ShaderMaterial("Tree", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Tree.shader"));
            tree.SetVector("_Leaf", new Vector4(0.013f, 0.024f, 0.010f, 1f)); // the oak, a dark olive; linear values
            tree.SetVector("_LeafLight", new Vector4(0.044f, 0.063f, 0.021f, 1f));
            tree.SetVector("_Spruce", new Vector4(0.014f, 0.027f, 0.013f, 1f)); // needles in the shade of the tree and at the tips
            tree.SetVector("_SpruceLight", new Vector4(0.036f, 0.056f, 0.022f, 1f));
            var trees = CutOutSheet("Trees", false); tree.SetTexture("_Sheet", trees);
            ShaderMaterial("FarTree", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/FarTree.shader")).SetTexture("_Sheet", trees);
            ShaderMaterial("Face", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Face.shader"));
            ShaderMaterial("HeadFuzz", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/HeadFuzz.shader"));
            ShaderMaterial("ChinGrass", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/ChinGrass.shader"));
            FleeceTexture("FaceHair", TextureWrapMode.Repeat); FleeceTexture("FaceFuzz", TextureWrapMode.Clamp);
            FleeceTexture("HornGrain", TextureWrapMode.Repeat);
            ShaderMaterial("Horn", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Horn.shader")).SetTexture("_Grain", AssetDatabase.LoadAssetAtPath<Texture2D>(ResDir + "/Textures/HornGrain.png"));
            // Walls, rocks and timber on the land, and everything there that has leaves (World/Scenery.cs).
            ShaderMaterial("Scenery", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Scenery.shader"));
            ShaderMaterial("Leaves", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Leaves.shader")).SetTexture("_Sheet", CutOutSheet("Leaves", true));
            LitMaterial(lit, "Wicker", new Color(0.54f, 0.42f, 0.24f), 0.15f);
            LitMaterial(lit, "Wood", new Color(0.42f, 0.35f, 0.27f), 0.1f);
            var tuft = ShaderMaterial("Tuft", AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Tuft.shader"));
            tuft.SetColor("_BaseColor", new Color(0.84f, 0.86f, 0.87f));
            tuft.enableInstancing = true;
            var steel = LitMaterial(lit, "Steel", new Color(0.70f, 0.70f, 0.72f), 0.45f);
            steel.SetFloat("_Metallic", 1f);

            Material sky;
            var path = ResDir + "/Materials/Sky.mat";
            AssetDatabase.DeleteAsset(path);
            sky = new Material(Shader.Find("ShearSize/Sky"));
            sky.SetFloat("_Exposure", 1f);
            AssetDatabase.CreateAsset(sky, path);
        }

        /// <summary>Import settings for the baked fleece textures (tools/blender/fleece.py): plain data, not colour.</summary>
        static void FleeceTexture(string name, TextureWrapMode wrapV)
        {
            var ti = AssetImporter.GetAtPath(ResDir + "/Textures/" + name + ".png") as TextureImporter;
            if (ti == null) { Debug.LogWarning("[setup] missing texture " + name); return; }
            if (!ti.sRGBTexture && ti.wrapModeV == wrapV && ti.anisoLevel == 4) return;
            ti.textureType = TextureImporterType.Default;
            ti.textureShape = TextureImporterShape.Texture2D;
            ti.sRGBTexture = false;
            ti.alphaSource = TextureImporterAlphaSource.FromInput;
            ti.alphaIsTransparency = false;
            ti.mipmapEnabled = true;
            ti.anisoLevel = 4;
            ti.wrapModeU = TextureWrapMode.Repeat; ti.wrapModeV = wrapV;
            ti.textureCompression = TextureImporterCompression.CompressedHQ;
            ti.SaveAndReimport();
        }

        /// <summary>
        /// A sheet of cut-out plants: Leaves (tools/blender/leaves.py) in colour, Trees (treesheet.py) plain data.
        /// Its small mips keep their cover, or hedges and woods would go thin far off.
        /// </summary>
        static Texture2D CutOutSheet(string name, bool colour)
        {
            string path = ResDir + "/Textures/" + name + ".png";
            if (!(AssetImporter.GetAtPath(path) is TextureImporter ti)) { Debug.LogWarning("[setup] missing texture " + name); return null; }
            if (!ti.mipMapsPreserveCoverage || ti.sRGBTexture != colour || ti.textureShape != TextureImporterShape.Texture2D)
            {
                ti.textureType = TextureImporterType.Default;
                ti.textureShape = TextureImporterShape.Texture2D;
                ti.sRGBTexture = colour;
                ti.alphaSource = TextureImporterAlphaSource.FromInput;
                ti.alphaIsTransparency = false; // the script has already spread the colours outward
                ti.mipmapEnabled = true; ti.mipMapsPreserveCoverage = true; ti.alphaTestReferenceValue = 0.45f;
                ti.anisoLevel = 2;
                ti.wrapMode = TextureWrapMode.Clamp;
                ti.textureCompression = TextureImporterCompression.CompressedHQ;
                ti.SaveAndReimport();
            }
            return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        }

        const string MeadowDir = "Assets/ThirdParty/Meadow";

        /// <summary>The meadow: downloaded CC0 grass and mud (CI), or a flat colour without them.</summary>
        static void MeadowMaterial()
        {
            var path = ResDir + "/Materials/Meadow.mat";
            AssetDatabase.DeleteAsset(path);
            var m = new Material(AssetDatabase.LoadAssetAtPath<Shader>(ResDir + "/Shaders/Meadow.shader"));
            bool all = true;
            foreach (var (prop, file, normal) in new[]
            {
                ("_GrassDiff", "grass_diff", false), ("_GrassNor", "grass_nor", true),
                ("_MudDiff", "mud_diff", false), ("_MudNor", "mud_nor", true),
            })
            {
                var tp = MeadowDir + "/" + file + ".jpg";
                var ti = AssetImporter.GetAtPath(tp) as TextureImporter;
                if (ti == null) { all = false; continue; }
                var type = normal ? TextureImporterType.NormalMap : TextureImporterType.Default;
                if (ti.textureType != type || ti.maxTextureSize != 1024)
                {
                    ti.textureType = type;
                    ti.maxTextureSize = 1024;
                    ti.mipmapEnabled = true;
                    ti.anisoLevel = 4;
                    ti.wrapMode = TextureWrapMode.Repeat;
                    ti.SaveAndReimport();
                }
                m.SetTexture(prop, AssetDatabase.LoadAssetAtPath<Texture2D>(tp));
            }
            m.SetFloat("_HasTextures", all ? 1f : 0f);
            AssetDatabase.CreateAsset(m, path);
            Debug.Log(all ? "[setup] meadow: textures" : "[setup] meadow: flat colour (no textures downloaded)");
        }

        static Material ShaderMaterial(string name, Shader shader)
        {
            var path = ResDir + "/Materials/" + name + ".mat";
            var m = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (m == null) { m = new Material(shader); AssetDatabase.CreateAsset(m, path); }
            m.shader = shader;
            EditorUtility.SetDirty(m);
            return m;
        }

        static Material LitMaterial(Shader lit, string name, Color color, float smoothness)
        {
            var path = ResDir + "/Materials/" + name + ".mat";
            var m = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (m == null) { m = new Material(lit); AssetDatabase.CreateAsset(m, path); }
            m.shader = lit;
            m.SetColor("_BaseColor", color);
            m.SetFloat("_Smoothness", smoothness);
            EditorUtility.SetDirty(m);
            return m;
        }

        static void EnsurePostProfile()
        {
            Directory.CreateDirectory(ResDir + "/Settings");
            var path = ResDir + "/Settings/Post.asset";
            AssetDatabase.DeleteAsset(path);
            var profile = ScriptableObject.CreateInstance<VolumeProfile>();
            AssetDatabase.CreateAsset(profile, path);
            var tm = profile.Add<Tonemapping>(true);
            // Critique v1, P2: a warm early-evening grade.
            tm.mode.Override(TonemappingMode.ACES);
            var bloom = profile.Add<Bloom>(true);
            bloom.intensity.Override(0.5f);
            bloom.threshold.Override(1.0f);
            bloom.scatter.Override(0.7f);
            bloom.tint.Override(new Color(1f, 0.93f, 0.82f));
            var grade = profile.Add<ColorAdjustments>(true);
            grade.contrast.Override(18f);
            grade.postExposure.Override(0.35f); // tuned with Sky.shader: a sunny meadow, with the fleece still off the shoulder of the curve
            grade.saturation.Override(12f);
            grade.colorFilter.Override(new Color(1f, 0.957f, 0.902f)); // #FFF4E6
            var wb = profile.Add<WhiteBalance>(true);
            wb.temperature.Override(8f);
            var smh = profile.Add<ShadowsMidtonesHighlights>(true);
            smh.shadows.Override(new Vector4(0.94f, 0.95f, 1.06f, 0f));    // shadows a touch blue-violet
            smh.highlights.Override(new Vector4(1.05f, 1.0f, 0.93f, 0f));  // highlights warm
            var vignette = profile.Add<Vignette>(true);
            vignette.intensity.Override(0.22f);
            vignette.smoothness.Override(0.45f);
            foreach (var c in profile.components) AssetDatabase.AddObjectToAsset(c, profile);
            EditorUtility.SetDirty(profile);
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

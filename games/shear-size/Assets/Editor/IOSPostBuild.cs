#if UNITY_IOS
using System.IO;
using UnityEditor;
using UnityEditor.Callbacks;
using UnityEditor.iOS.Xcode;

namespace ShearSize.EditorTools
{
    /// <summary>Links the frameworks the native plugins need and adds the app privacy manifest to the generated Xcode project.</summary>
    public static class IOSPostBuild
    {
        [PostProcessBuild(100)]
        public static void OnPostprocessBuild(BuildTarget target, string path)
        {
            if (target != BuildTarget.iOS) return;
            var projPath = PBXProject.GetPBXProjectPath(path);
            var proj = new PBXProject();
            proj.ReadFromFile(projPath);
            var framework = proj.GetUnityFrameworkTargetGuid();
            proj.AddFrameworkToProject(framework, "CoreHaptics.framework", false);
            // The app's own privacy manifest goes in the app bundle (Unity's covers only its framework).
            File.Copy("Assets/Editor/iOS/PrivacyInfo.xcprivacy", Path.Combine(path, "PrivacyInfo.xcprivacy"), true);
            var app = proj.GetUnityMainTargetGuid();
            var file = proj.AddFile("PrivacyInfo.xcprivacy", "PrivacyInfo.xcprivacy", PBXSourceTree.Source);
            proj.AddFileToBuild(app, file);
            proj.WriteToFile(projPath);

            // App icon: one 1024 px universal image, which Xcode turns into every size it needs.
            // Unity's own icon settings left the marketing icon empty and TestFlight refused the build.
            var iconSet = Path.Combine(path, "Unity-iPhone", "Images.xcassets", "AppIcon.appiconset");
            if (Directory.Exists(iconSet)) Directory.Delete(iconSet, true);
            Directory.CreateDirectory(iconSet);
            File.Copy("Assets/Art/AppIcon.png", Path.Combine(iconSet, "AppIcon-1024.png"), true);
            File.WriteAllText(Path.Combine(iconSet, "Contents.json"),
                "{\n  \"images\" : [ { \"filename\" : \"AppIcon-1024.png\", \"idiom\" : \"universal\", \"platform\" : \"ios\", \"size\" : \"1024x1024\" } ],\n" +
                "  \"info\" : { \"author\" : \"xcode\", \"version\" : 1 }\n}\n");

            // No encryption beyond the system's HTTPS: answers TestFlight's export-compliance question.
            var plistPath = Path.Combine(path, "Info.plist");
            var plist = new PlistDocument();
            plist.ReadFromFile(plistPath);
            plist.root.SetBoolean("ITSAppUsesNonExemptEncryption", false);
            plist.WriteToFile(plistPath);
        }
    }
}
#endif

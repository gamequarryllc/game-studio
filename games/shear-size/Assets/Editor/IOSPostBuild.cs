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

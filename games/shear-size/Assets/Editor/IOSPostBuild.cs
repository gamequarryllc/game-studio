#if UNITY_IOS
using UnityEditor;
using UnityEditor.Callbacks;
using UnityEditor.iOS.Xcode;

namespace ShearSize.EditorTools
{
    /// <summary>Links the frameworks the native plugins need into the generated Xcode project.</summary>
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
            proj.WriteToFile(projPath);
        }
    }
}
#endif

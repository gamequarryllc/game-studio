using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace ShearSize.EditorTools
{
    /// <summary>
    /// Writes the Xcode project. Run with -buildTarget iOS:
    /// Unity -batchmode -quit -buildTarget iOS -projectPath games/shear-size
    ///   -executeMethod ShearSize.EditorTools.IOSBuild.Build -outputPath Build/iOS
    /// </summary>
    public static class IOSBuild
    {
        public static void Build()
        {
            ProjectSetup.Run();
            var output = ProjectSetup.Arg("-outputPath") ?? "Build/iOS";
            var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
            {
                scenes = new[] { ProjectSetup.ScenePath },
                locationPathName = output,
                target = BuildTarget.iOS,
                options = BuildOptions.None,
            });
            var s = report.summary;
            Debug.Log($"[build] {s.result}: {s.totalErrors} errors, {s.totalWarnings} warnings, {s.totalTime}, {s.totalSize} bytes -> {output}");
            if (s.result != BuildResult.Succeeded)
                throw new System.Exception("iOS build failed: " + s.result);
        }
    }
}

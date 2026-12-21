# Shear Size

Shear a sheep the size of a mountain, starting with nail scissors. A 3D,
first-person, realistic hands-on incremental for newer iPhones.

- Engine: Unity 6 (URP), C#. The only one of the studio's games not on Godot:
  the owner chose Unity for the realism ceiling (2026-12-21).
- Unity never runs on a developer machine: `.github/workflows/unity-ios.yml`
  installs it on a GitHub macOS runner, activates the owner's Personal license
  from the `UNITY_EMAIL` / `UNITY_PASSWORD` secrets, runs the tests and writes
  the Xcode project. Every project setting is written in code by
  `Assets/Editor/ProjectSetup.cs`, so nothing depends on clicking in the editor.
- Economy spec and simulator live outside the repo for now (project files);
  the tool table is mirrored in `Assets/Scripts/Runtime/Economy/ToolCatalog.cs`.
- Payments and ads are mocked until launch.

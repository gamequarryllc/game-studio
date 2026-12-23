using System.Collections.Generic;
using System.IO;
using System.Text;
using ShearSize.Economy;
using ShearSize.Wool;
using ShearSize.World;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

namespace ShearSize.EditorTools
{
    /// <summary>
    /// Renders the feel-check screenshots from fixed poses (feel spec section 8)
    /// so the look can be judged without a phone. Needs a GPU: run without -nographics.
    /// Unity -batchmode -quit -projectPath games/shear-size
    ///   -executeMethod ShearSize.EditorTools.FeelCapture.Run -shotsPath Shots
    /// </summary>
    public static class FeelCapture
    {
        static int W = 1560, H = 720; // 19.5:9
        // App Store 6.9-inch iPhone, landscape. Store frames are clean (no HUD); captions are added later.
        const int StoreW = 2868, StoreH = 1320;

        static Vector3 StartEye => WorldBuilder.StartFeet + Vector3.up * 1.65f;
        static Vector3 StartAt => StartEye + Quaternion.Euler(-WorldBuilder.StartPitch, WorldBuilder.StartYaw, 0f) * Vector3.forward * 10f;

        static void Store(WorldBuilder world, string dir, string name, Vector3 eye, Vector3 target)
        {
            int w = W, h = H;
            W = StoreW; H = StoreH;
            var rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
            Shot(world, rt, dir, null, eye, target); // warm-up at the new size
            Shot(world, rt, dir, "store-" + name, eye, target, 95);
            rt.Release(); Object.DestroyImmediate(rt);
            W = w; H = h;
        }

        public static void Run()
        {
            var dir = ProjectSetup.Arg("-shotsPath") ?? "Shots";
            Directory.CreateDirectory(dir);
            // -shotsSize 2556x1179: an iPhone 15 Pro's own pixels.
            var size = ProjectSetup.Arg("-shotsSize")?.Split('x');
            if (size != null) { W = int.Parse(size[0]); H = int.Parse(size[1]); }
            ProjectSetup.Run();
            EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var world = WorldBuilder.Build();
            var cam = world.Camera;
            var rt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
            var log = new StringBuilder();
            log.AppendLine($"graphics: {SystemInfo.graphicsDeviceType} {SystemInfo.graphicsDeviceName}");
            log.AppendLine($"wool in the fine window at start: {world.Field.TotalWool():F0}");
            // The whole sheep's wool at 0.5 m, for GameState.TotalWool (the woolly % counter).
            double sheep = 0;
            for (float z = -68f; z < 68f; z += 0.5f)
                for (float x = -96f; x < 128f; x += 0.5f)
                    sheep += ShearSize.World.SheepShape.OriginalWool(x + 0.25f, z + 0.25f) * 0.25 / ShearSize.Wool.WoolField.WoolUnitM3;
            log.AppendLine($"wool on the whole sheep: {sheep:F0} (GameState.TotalWool {ShearSize.Economy.GameState.TotalWool:F0})");

            // Warm-up frame: the first render after building the world is not representative.
            Shot(world, rt, dir, null, StartEye, StartAt);
            // Game.Start never runs here, so the flock, rooks, motes and clouds are asked for by hand.
            var life = Life.Create(world, null);
            life.Still();
            // First thing: the laptop slows down as a run goes on, so only the same moment compares.
            FrameTimes(world, rt, log, life.gameObject, "busy view", new Vector3(118.3f, 1.65f, 51.0f), new Vector3(108f, 2.5f, 44f));
            FrameTimes(world, rt, log, life.gameObject, "flock view", new Vector3(121.5f, 1.65f, 55f), new Vector3(131f, 1.2f, 41f));
            // 1. The opening frame from the start position.
            Shot(world, rt, dir, "01-start", StartEye, StartAt);
            // The face: the whole head, the closed eye, and the nose at the end of each breath.
            // Shorn wool as it is seen up close: the armful at the lower left, the pile by the basket.
            {
                var eyeF = new Vector3(115.6f, 1.65f, 54.6f); var atF = new Vector3(116.6f, 0.4f, 52.6f);
                cam.transform.position = eyeF; cam.transform.LookAt(atF);
                var made = new System.Collections.Generic.List<GameObject>();
                foreach (bool armful in new[] { true, false })
                {
                    var go = new GameObject("Fluff"); made.Add(go);
                    go.AddComponent<MeshFilter>().sharedMesh = ShearSize.Play.Tufts.FluffMesh(armful ? 3 : 5);
                    var r = go.AddComponent<MeshRenderer>(); r.sharedMaterial = Resources.Load<Material>("Materials/Tuft");
                    var b = new MaterialPropertyBlock(); b.SetFloat("_Detail", 0.7f); b.SetColor("_BaseColor", new Color(0.88f, 0.87f, 0.83f)); r.SetPropertyBlock(b);
                    if (armful) { go.transform.SetParent(cam.transform, false); go.transform.localPosition = ShearSize.Play.CarryView.BundleLocal; go.transform.localScale = Vector3.one * 0.10f; }
                    else { go.transform.position = new Vector3(116.6f, 0f, 52.6f); go.transform.localScale = new Vector3(1.6f, 1.36f, 1.6f); }
                }
                Shot(world, rt, dir, "22-shorn-wool", eyeF, atF);
                foreach (var go in made) Object.DestroyImmediate(go);
            }
            // The lie of the land.
            Shot(world, rt, dir, "21-land-east", new Vector3(134f, 1.65f + ShearSize.World.Land.Height(134f, 62f), 62f), new Vector3(186f, 0f, 60f));
            Shot(world, rt, dir, "21b-land-south", new Vector3(140f, 1.65f + ShearSize.World.Land.Height(140f, -30f), -30f), new Vector3(150f, -1f, -75f));
            Shot(world, rt, dir, "21k-folded-leg", new Vector3(118f, 1.65f, -62f), new Vector3(86f, 3f, -38f));
            Shot(world, rt, dir, "21l-field-gate", new Vector3(121f, 1.65f, 67.5f), new Vector3(126f, 0.7f, 72.5f));
            Shot(world, rt, dir, "21c-land-north", new Vector3(128f, 1.65f, 66f), new Vector3(118f, 6f, 130f));
            Shot(world, rt, dir, "21d-knoll", new Vector3(-104f, 1.65f + ShearSize.World.Land.Height(-104f, 30f), 30f), new Vector3(-116f, 6f, 60f));
            Shot(world, rt, dir, "21e-from-knoll", new Vector3(-115f, 1.65f + ShearSize.World.Land.Height(-115f, 58f), 58f), new Vector3(0f, 12f, 0f));
            Shot(world, rt, dir, "21f-brook", new Vector3(ShearSize.World.Land.BrookX(24f) - 7f, 1.65f + ShearSize.World.Land.Height(ShearSize.World.Land.BrookX(24f) - 7f, 24f), 24f), new Vector3(ShearSize.World.Land.BrookX(5f) + 1f, -1.2f, 5f));
            Shot(world, rt, dir, "21j-pond-close", new Vector3(145f, 1.65f + ShearSize.World.Land.Height(145f, -56f), -56f), new Vector3(154f, -0.9f, -60f));
            Shot(world, rt, dir, "21g-pond", new Vector3(141f, 1.65f + ShearSize.World.Land.Height(141f, -48f), -48f), new Vector3(157f, -0.7f, -61f));
            Shot(world, rt, dir, "21h-from-above", new Vector3(230f, 130f, 190f), new Vector3(40f, 0f, 0f));
            Shot(world, rt, dir, "21i-south-side", new Vector3(20f, 1.65f + ShearSize.World.Land.Height(20f, -92f), -92f), new Vector3(120f, 4f, -70f));
            Shot(world, rt, dir, "16-face", new Vector3(143f, 9f, 47f), new Vector3(118f, 9f, 9f));
            Shot(world, rt, dir, "16b-eye", new Vector3(117f, 11f, 31f), new Vector3(109.5f, 11.8f, 17f));
            Shot(world, rt, dir, "16c-nose", new Vector3(147f, 4.5f, 23f), new Vector3(134f, 5f, 13f));
            Breathing.Set(0.225f);
            Shot(world, rt, dir, "16d-nose-breathing-in", new Vector3(147f, 4.5f, 23f), new Vector3(134f, 5f, 13f));
            Breathing.Set(0f);
            // 2. Standing at the hoof fringe, where play starts.
            Shot(world, rt, dir, "02-standing", new Vector3(118.3f, 1.65f, 51.0f), new Vector3(116.95f, 0.3f, 48.4f));
            // 3. Stooped at 1.0 m, close to the wool.
            Shot(world, rt, dir, "03-stooped", new Vector3(117.7f, 1.0f, 49.9f), new Vector3(116.95f, 0.3f, 48.4f));
            // 4. Grazing along the leg against the sun.
            // Along the wool with the eye almost in it, where gaps between its layers would show.
            Shot(world, rt, dir, "03b-low-angle", new Vector3(119.0f, 0.75f, 49.6f), new Vector3(115.5f, 0.42f, 48.6f));
            Shot(world, rt, dir, "04-against-sun", new Vector3(110f, 1.4f, 52.6f), new Vector3(98f, 2.4f, 50.0f));

            // Cuts: nail scissors at one spot on the flank.
            var nail = ToolCatalog.All[0];
            var spot = new Vector2(116.95f, 48.4f);
            world.Field.Follow(new Vector3(spot.x, 0f, spot.y), immediate: true);
            double removed = 0;
            int snips = 0;
            foreach (int target in new[] { 1, 4, 8 })
            {
                for (; snips < target; snips++)
                {
                    var jitter = new Vector2(Mathf.Sin(snips * 2.1f), Mathf.Cos(snips * 1.7f)) * 0.06f;
                    removed += world.Field.Snip(spot + jitter, nail.WidthMeters, nail.BiteMeters, snips);
                }
                Shot(world, rt, dir, $"05-snips-{target}", new Vector3(117.7f, 1.0f, 49.9f), new Vector3(116.95f, 0.3f, 48.4f));
                log.AppendLine($"after {target} nail snips: removed {removed:F2} wool, depth left {world.Field.WoolDepth(spot.x, spot.y):F3} m");
            }
            Shot(world, rt, dir, "06-snips-standing", new Vector3(118.3f, 1.65f, 51.0f), new Vector3(116.95f, 0.3f, 48.4f));

            // Mid-snip, as played: scissors in hand, the wool bursting out and the wool number, at three
            // moments after the blades close; then the bigger burst of every tenth snip.
            {
                var eyeS = new Vector3(118.0f, 1.25f, 50.4f); var atS = new Vector3(116.95f, 0.35f, 48.4f);
                cam.transform.position = eyeS; cam.transform.LookAt(atS);
                Random.InitState(5);
                var held = ShearSize.Play.ToolView.Create(cam.transform, Resources.Load<Material>("Materials/Steel"));
                var hitAt = world.Field.SurfaceAt(new Vector3(spot.x, 0f, spot.y));
                var cutterGo = new GameObject("SnipCutter"); var cutter = cutterGo.AddComponent<ShearSize.Play.Cutter>();
                cutter.Carry = 12; cutter.CarryCap = 40;
                foreach (bool tenth in new[] { false, true })
                {
                    world.Field.Snip(spot + new Vector2(0.16f, tenth ? 0.10f : 0f), nail.WidthMeters, nail.BiteMeters, tenth ? 91 : 90);
                    var tufts = ShearSize.Play.Tufts.Create(world.transform, world.Field, cam.transform);
                    tufts.Burst(hitAt, 2, tenth ? 1.6f : 1f);
                    var hud = ShearSize.UI.Hud.Create(new ShearSize.Economy.GameState { Shorn = 12 }, cutter, cam);
                    hud.Parts = new ShearSize.World.PartTracker(world.Field.Shorn, hud.State); hud.Parts.Sweep(); hud.FeetOverride = new Vector3(eyeS.x, 0f, eyeS.z);
                    cam.targetTexture = rt; hud.Refresh(); Canvas.ForceUpdateCanvases();
                    hud.WoolPopup(hitAt + Vector3.up * 0.45f, tenth ? 9 : 1, cam, tenth);
                    int frame = 0;
                    foreach (var (until, name) in tenth ? new[] { (15, "05c-tenth-snip") } : new[] { (5, "05b-mid-snip-1"), (14, "05b-mid-snip"), (28, "05b-mid-snip-3") })
                    {
                        for (; frame < until; frame++) { tufts.Step(1f / 60f); hud.StepPopups(1f / 60f); }
                        Canvas.ForceUpdateCanvases();
                        Shot(world, rt, dir, null, eyeS, atS);
                        Shot(world, rt, dir, name, eyeS, atS);
                    }
                    cam.targetTexture = null;
                    Object.DestroyImmediate(hud.gameObject); Object.DestroyImmediate(tufts.gameObject);
                }
                Object.DestroyImmediate(cutterGo); Object.DestroyImmediate(held.gameObject);
            }

            // A clippers stripe along the top of the foreleg, near and from 10 m.
            var clip = ToolCatalog.All[3];
            world.Field.Follow(new Vector3(101f, 0f, 45f), immediate: true);
            double stripe = world.Field.Stripe(new Vector2(96f, 45f), new Vector2(106f, 45f), clip.WidthMeters, clip.BiteMeters);
            log.AppendLine($"clippers stripe 10 m: removed {stripe:F1} wool");
            float top = world.Field.SurfaceHeight(101f, 45f);
            Shot(world, rt, dir, "07-stripe-near", new Vector3(107.5f, top + 1.65f, 45.3f), new Vector3(101f, top, 45f));
            Shot(world, rt, dir, "08-stripe-10m", new Vector3(101f, top + 6f, 54f), new Vector3(101f, top, 45f));
            // The same stripe from 30 m, and a day's shearing on the flank (stored cut, far shader) from 40 m.
            Shot(world, rt, dir, "08b-stripe-30m", new Vector3(104f, top + 12f, 73f), new Vector3(101f, top, 45f));
            for (int k = 0; k < 6; k++)
                world.Field.StripeAnywhere(new Vector2(20f, 40f + k * 0.55f), new Vector2(34f, 41f + k * 0.55f), 0.6f, 0.3f);
            Shot(world, rt, dir, "08c-flank-cut-40m", new Vector3(34f, 12f, 86f), new Vector3(27f, 18f, 42f));
            // The whole patch from a little height.
            // Standing up on the uncut fleece, as in play: on the upper back, and beside the neck and the horn.
            // SHOTS_BEFORE=1 puts the eyes where they were when you waded in the wool.
            foreach (var (name, x, z, tx, ty, tz) in new[] { ("25a-on-the-back", 34f, 6f, 62f, 24f, 2f), ("25b-by-the-horn", 84f, 12f, 101f, 17f, 13f), ("25c-against-the-flank", 30f, 51f, 38f, 10f, 40f) })
            {
                world.Field.Follow(new Vector3(x, 0f, z), immediate: true);
                float skinY = world.Field.SkinHeight(x, z), wool25 = world.Field.WoolDepth(x, z), stand = 1.65f + ShearSize.World.Land.Height(x, z);
                bool before = System.Environment.GetEnvironmentVariable("SHOTS_BEFORE") == "1";
                var on = new Vector3(x, skinY + (before ? 0.35f * wool25 : wool25 - 0.05f) + stand, z);
                log.AppendLine($"{name}: skin {skinY:F1} wool {wool25:F1} eye {on.y:F1}");
                Shot(world, rt, dir, name, on, new Vector3(tx, ty, tz));
            }
            if (Only != null && System.Array.Exists(Only, o => o.StartsWith("26"))) HornShots(world, rt, dir);
            world.Field.Follow(new Vector3(101f, 0f, 45f), immediate: true);
            Shot(world, rt, dir, "09-overview", new Vector3(128f, 9f, 64f), new Vector3(104f, 2f, 45f));

            // The nail scissors in view, stooped over fresh wool.
            var tool = ShearSize.Play.ToolView.Create(cam.transform, Resources.Load<Material>("Materials/Steel"));
            Shot(world, rt, dir, "10-tool", new Vector3(118.2f, 1.0f, 50.6f), new Vector3(116.4f, 0.3f, 48.9f));
            tool.ShowTool(3);
            Shot(world, rt, dir, "10b-clippers", new Vector3(118.2f, 1.0f, 50.6f), new Vector3(116.4f, 0.3f, 48.9f));
            var stoop = new Vector3(118.2f, 1.0f, 50.6f); var wool = new Vector3(116.4f, 0.3f, 48.9f);
            tool.ShowTool(1); tool.Pose(1f);
            Shot(world, rt, dir, "10g-kitchen", stoop, wool);
            tool.Pose(0f);
            Shot(world, rt, dir, "10h-kitchen-shut", stoop, wool);
            tool.ShowTool(2); tool.Pose(1f);
            Shot(world, rt, dir, "10i-shears", stoop, wool);
            tool.Pose(0f);
            Shot(world, rt, dir, "10j-shears-shut", stoop, wool);
            // The big tools, standing on the wool beside the stripe.
            string[] big = { "10c-trimmer", "10d-mower", "10e-rideon", "10f-combine" };
            var eye = new Vector3(109.5f, top + 1.65f, 47.5f); var at = new Vector3(101f, top - 0.5f, 44f);
            for (int k = 0; k < big.Length; k++)
            {
                cam.transform.position = eye; cam.transform.LookAt(at);
                tool.ShowTool(4 + k);
                tool.PlaceVehicle();
                if (k == 3) { world.Field.Follow(eye, immediate: true); tool.GetComponentInChildren<ShearSize.Play.HeaderRide>().Settle(world.Field); }
                Shot(world, rt, dir, big[k], eye, at);

            }
            // The combine as it is driven, up on the sheep: eyes at the height play gives them, wool all round.
            foreach (var (name, x, z, tx, tz) in new[] { ("10f2-combine-back", 40f, 12f, 25f, 16f), ("10f3-combine-flank", 30f, 33f, 45f, 36f) })
            {
                world.Field.Follow(new Vector3(x, 0f, z), immediate: true);
                var on = new Vector3(x, world.Field.SurfaceHeight(x, z) - ShearSize.Play.PlayerController.SinkIn + 1.65f, z);
                var to = new Vector3(tx, on.y - 5f, tz);
                cam.transform.position = on; cam.transform.LookAt(to);
                tool.PlaceVehicle();
                tool.GetComponentInChildren<ShearSize.Play.HeaderRide>().Settle(world.Field);
                Shot(world, rt, dir, name, on, to);
            }
            // The field of view setting: what is held must look the same at 70 as at 55, with an armful of
            // wool; a vehicle shows more of itself. -only 23 does every tool, at 50 and sprinting (74) too.
            {
                var armful = ShearSize.Play.CarryView.Create(cam.transform, null);
                string[] names = { "nail", "kitchen", "shears", "clippers", "trimmer", "mower", "rideon", "combine" };
                foreach (var (label, chosen, more) in new[] { ("50", 50f, 0f), ("55", 55f, 0f), ("70", 70f, 0f), ("70-sprint", 70f, 4f) })
                    for (int k = 0; k < names.Length; k++)
                    {
                        if (Only == null && (k != 2 && k != 3 && k != 7 || label != "55" && label != "70")) continue;
                        ShearSize.Play.PlayerController.BaseFov = chosen; cam.fieldOfView = chosen + more;
                        var (from, look) = k < 5 ? (stoop, wool) : (eye, at);
                        cam.transform.position = from; cam.transform.LookAt(look);
                        tool.ShowTool(k); tool.Pose(1f); armful.Pose(1f); tool.PlaceVehicle();
                        if (k == 7) { world.Field.Follow(from, immediate: true); tool.GetComponentInChildren<ShearSize.Play.HeaderRide>().Settle(world.Field); }
                        Shot(world, rt, dir, $"23-fov-{names[k]}-{label}", from, look);
                    }
                ShearSize.Play.PlayerController.BaseFov = cam.fieldOfView = ShearSize.Play.PlayerController.DefaultFov;
                Object.DestroyImmediate(armful.gameObject);
            }
            Object.DestroyImmediate(tool.gameObject);

            // A sheepdog running out across the meadow, and one standing by the basket.
            var dogA = ShearSize.Play.Dogs.Display(world.transform, new Vector3(119.2f, 0f, 48.6f), Quaternion.LookRotation(new Vector3(-1f, 0f, 0.3f)), true);
            var dogB = ShearSize.Play.Dogs.Display(world.transform, new Vector3(120.0f, 0f, 47.2f), Quaternion.LookRotation(new Vector3(0.4f, 0f, 1f)), false, false, 1.1f, 1);
            Shot(world, rt, dir, "12-dogs", new Vector3(122.3f, 1.35f, 48.6f), new Vector3(119.4f, 0.35f, 47.8f));
            Object.DestroyImmediate(dogA); Object.DestroyImmediate(dogB);
            // The three poses close up, side on, on the bare earth by the basket: running, standing, lying down.
            var poses = new List<GameObject>();
            for (int k = 0; k < 3; k++)
                poses.Add(ShearSize.Play.Dogs.Display(world.transform, new Vector3(119.6f - k * 1.15f, 0f, 53.4f), Quaternion.LookRotation(new Vector3(1f, 0f, 0.35f)), k == 0, k == 2));
            foreach (var pose in poses)
            {
                float low = float.MaxValue, feet = float.MaxValue;
                foreach (var r in pose.GetComponentsInChildren<SkinnedMeshRenderer>())
                {
                    var baked = new Mesh(); r.BakeMesh(baked, true);
                    var weights = r.sharedMesh.boneWeights; var skin = baked.vertices;
                    for (int v = 0; v < skin.Length; v++)
                    {
                        float y = r.transform.TransformPoint(skin[v]).y;
                        low = Mathf.Min(low, y); if (weights[v].boneIndex0 >= ShearSize.Play.DogRig.Fore) feet = Mathf.Min(feet, y);
                    }
                    Object.DestroyImmediate(baked);
                }
                log.AppendLine($"dog: lowest point {low:F3} m, lowest paw {feet:F3} m");
            }
            Shot(world, rt, dir, "12b-dog-poses", new Vector3(118.4f, 0.95f, 55.9f), new Vector3(118.4f, 0.28f, 53.4f));
            Shot(world, rt, dir, "12c-dog-close", new Vector3(118.75f, 0.72f, 54.75f), new Vector3(118.35f, 0.42f, 53.4f));
            foreach (var pose in poses) Object.DestroyImmediate(pose);
            // The pack at a gallop, each dog as the game dresses it and somewhere else in its stride:
            // how far along, how far behind the front rank, heading, phase.
            poses.Clear();
            var pack = new[]
            {
                new Vector4(121.05f, 60.65f, 2f, 1.1f), new Vector4(119.75f, 59.55f, -5f, 3.9f), new Vector4(118.45f, 61.35f, 4f, 5.6f),
                new Vector4(116.55f, 60.15f, -3f, 2.4f), new Vector4(115.25f, 61.15f, 6f, 0.2f),
            };
            for (int k = 0; k < pack.Length; k++)
                poses.Add(ShearSize.Play.Dogs.Display(world.transform, new Vector3(pack[k].x, 0f, pack[k].y), Quaternion.Euler(0f, 90f + pack[k].z, 0f), true, false, pack[k].w, k));
            Shot(world, rt, dir, "12d-dog-gallop", new Vector3(118.0f, 0.9f, 64.7f), new Vector3(118.1f, 0.35f, 60.5f));
            foreach (var pose in poses) Object.DestroyImmediate(pose);

            // The factory ring and a chute, as if bought, seen from the shoulder.
            var late = new ShearSize.Economy.GameState { Baler = true };
            foreach (var b in ShearSize.Economy.GameState.Buildings) late.Levels["b:" + b.Id] = 1;
            var factory = ShearSize.Play.Factory.Create(world.transform); factory.State = late;
            factory.SendMessage("Update");
            life.Still(factory.transform);
            Shot(world, rt, dir, "13-factory", new Vector3(60f, 30f, 40f), new Vector3(10f, 6f, 90f));
            Shot(world, rt, dir, "13b-smoke", new Vector3(62f, 5f, 62f), new Vector3(33f, 21f, 95f));
            Object.DestroyImmediate(factory.gameObject); ShearSize.Play.Factory.ClearGround();
            life.Still();

            // The flock from among them, from the camp, and the rooks over the far pasture.
            Shot(world, rt, dir, "17-flock-near", new Vector3(125.5f, 1.3f, 39.2f), new Vector3(130.5f, 0.5f, 42.2f));
            Shot(world, rt, dir, "17b-flock-far", new Vector3(121.5f, 1.65f, 55f), new Vector3(131f, 1.2f, 41f));
            EweShots(world, rt, dir);
            // The open meadow at each graphics level.
            Shot(world, rt, dir, "18-meadow-high", new Vector3(121.5f, 1.65f, 55f), new Vector3(131f, 1.2f, 41f));
            var two = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 2 };
            Quality.Apply(Quality.Level.Medium);
            Shot(world, two, dir, "18b-meadow-medium", new Vector3(121.5f, 1.65f, 55f), new Vector3(131f, 1.2f, 41f));
            Shot(world, two, dir, "18c-busy-medium", new Vector3(118.3f, 1.65f, 51.0f), new Vector3(108f, 2.5f, 44f));
            Quality.Apply(Quality.Level.High);
            Shot(world, rt, dir, "18d-busy-high", new Vector3(118.3f, 1.65f, 51.0f), new Vector3(108f, 2.5f, 44f));
            Object.DestroyImmediate(two);
            Shot(world, rt, dir, "17c-rooks", new Vector3(160f, 1.65f + ShearSize.World.Land.Height(160f, 32f), 32f), new Vector3(180f, 30f, 44f));

            // The ending as the game frames it: the sweater on the sheep with the factory that
            // knitted it, a later, warmer sun and wool in the air, from the low orbit's resting
            // view on its long lens; then the cuff, sleeve and yoke from the camp, and the knit
            // itself from 30 m.
            {
                var sweater = ShearSize.Play.Ending.BuildSweater(world.transform);
                var mill = ShearSize.Play.Factory.Create(world.transform); mill.State = late;
                mill.SendMessage("Update");
                life.Still(mill.transform);
                var fluff = ShearSize.Play.Ending.BuildMotes(world.transform);
                if (fluff != null) { fluff.gameObject.SetActive(true); fluff.Simulate(12f, true, true, true); }
                var sunWas = world.Sun.color; float fovWas = cam.fieldOfView;
                world.Sun.color = ShearSize.Play.Ending.Dusk(sunWas);
                cam.fieldOfView = ShearSize.Play.Ending.OrbitFov;
                Shot(world, rt, dir, "14-sweater", ShearSize.Play.Ending.OverviewEye, ShearSize.Play.Ending.OverviewAt);
                Shot(world, rt, dir, "14d-sweater-arrival", ShearSize.Play.Ending.OrbitEye(ShearSize.Play.Ending.StartAzimuth + 12f), ShearSize.Play.Ending.OverviewAt);
                cam.fieldOfView = fovWas;
                Shot(world, rt, dir, "14b-sweater-near", new Vector3(112f, 2.2f, 66f), new Vector3(96f, 4f, 46f));
                Shot(world, rt, dir, "14c-sweater-knit", new Vector3(-20f, 3f, 78f), new Vector3(5f, 16f, 30f));
                world.Sun.color = sunWas;
                if (fluff != null) Object.DestroyImmediate(fluff.gameObject);
                Object.DestroyImmediate(mill.gameObject); ShearSize.Play.Factory.ClearGround();
                life.Still();
                Object.DestroyImmediate(sweater.gameObject);
            }

            // What stands on the land (World/Scenery.cs), from where a walker sees it.
            float Eye(float x, float z) => Mathf.Max(Land.Height(x, z), 0f) + 1.65f;
            Vector3 Stand(float x, float z) => new Vector3(x, Eye(x, z), z);
            Vector3 Spot(float x, float z, float up = 0.7f) => new Vector3(x, Land.Height(x, z) + up, z);
            log.AppendLine($"scenery: {Scenery.Milliseconds:F0} ms, {Scenery.NearTriangles} near and {Scenery.FarTriangles} far triangles in all; {Scenery.Timing}");
            foreach (var (name, eye0, at0) in new[] { ("start", StartEye, StartAt), ("east", Stand(150f, 60f), Spot(190f, 66f, 3f)), ("north-west", Stand(-30f, 112f), Spot(-42f, 118f, 0.8f)), ("south-west", Stand(-100f, -70f), Spot(-106f, -79f)), ("from above", new Vector3(120f, 75f, -150f), new Vector3(20f, 0f, 20f)) })
            {
                cam.transform.position = eye0; cam.transform.LookAt(at0); cam.aspect = W / (float)H;
                var planes = GeometryUtility.CalculateFrustumPlanes(cam); int draws = 0; long triangles = 0;
                foreach (var r in GameObject.Find("Scenery").GetComponentsInChildren<MeshRenderer>())
                {
                    if (r.shadowCastingMode == ShadowCastingMode.ShadowsOnly || !GeometryUtility.TestPlanesAABB(planes, r.bounds)) continue;
                    var lod = r.GetComponentInParent<LODGroup>();
                    if (lod != null && (Vector3.Distance(lod.transform.TransformPoint(lod.localReferencePoint), eye0) < Scenery.NearTo) == r.name.StartsWith("Far")) continue;
                    draws++; triangles += r.GetComponent<MeshFilter>().sharedMesh.GetIndexCount(0) / 3;
                }
                log.AppendLine($"scenery in view, {name}: {draws} draws, {triangles} triangles");
            }
            Shot(world, rt, dir, "20-wall", Stand(-30f, 112f), Spot(-42f, 118f, 0.8f));
            Shot(world, rt, dir, "20-wall-close", Stand(40f, 121.8f), Spot(38.4f, 125f, 0.6f));
            Shot(world, rt, dir, "20b-hedge", Stand(60f, -86f), Spot(48f, -95f, 1f));
            Shot(world, rt, dir, "20b-hedge-close", Stand(-30f, -91.4f), Spot(-31.2f, -94.8f, 1.1f));
            Shot(world, rt, dir, "20c-bridge-gate", Stand(171f, 67f), Spot(184f, 63f, 0.9f));
            Shot(world, rt, dir, "20c-gate", Stand(176.9f, 63.4f), Spot(180.6f, 64.2f, 0.75f));
            Shot(world, rt, dir, "20c-bridge", new Vector3(180.2f, 1.7f, 50f), new Vector3(189f, 0.1f, 64f));
            Shot(world, rt, dir, "20d-rocks", Stand(-108f, 53f), Spot(-116f, 60f, 1.2f));
            Shot(world, rt, dir, "20d-rocks-far", Stand(-92f, 20f), Spot(-116f, 60f, 1f));
            Shot(world, rt, dir, "20e-pond", Stand(145.5f, -47f), Spot(157f, -62f, 0f));
            Shot(world, rt, dir, "20d-stones", new Vector3(98f, Land.Height(98f, -84f) + 1.65f, -84f), Spot(92f, -90f, 0.4f));
            Shot(world, rt, dir, "20e-brook", Stand(180f, 20f), Spot(188f, -4f, 0f));
            Shot(world, rt, dir, "20f-gorse", Stand(-100f, -70f), Spot(-106f, -79f, 0.6f));
            Shot(world, rt, dir, "20g-whole-farm-from-above", new Vector3(120f, 75f, -150f), new Vector3(20f, 0f, 20f));
            Shot(world, rt, dir, "20g-from-the-sheep", new Vector3(-20f, 38f, 0f), new Vector3(-120f, 5f, 60f));
            Shot(world, rt, dir, "20h-camp-east", Stand(150f, 60f), Spot(190f, 66f, 3f));
            Shot(world, rt, dir, "20h-north", Stand(100f, 108f), Spot(60f, 160f, 4f));

            // The camp once the baler is built: basket, box press and the wool truck.
            var camp = new GameObject("Camp");
            void Stand_(string n, string material, Vector3 at, Quaternion turn)
            {
                var part = new GameObject(n); part.transform.SetParent(camp.transform, false); part.transform.SetPositionAndRotation(at, turn);
                part.AddComponent<MeshFilter>().sharedMesh = ShearSize.World.MeshBytes.Load("Models/" + n);
                part.AddComponent<MeshRenderer>().sharedMaterial = Resources.Load<Material>("Materials/" + material);
            }
            var press_ = WoolYard.PressPlace; Stand_("Baler", "Prop", press_.GetColumn(3), press_.rotation);
            var lorryAt = WoolYard.Tail[0] + WoolYard.Fore * 2.52f; Stand_("LorrySmall", "Lorry", new Vector3(lorryAt.x, 0f, lorryAt.y), WoolYard.Facing(WoolYard.Fore));
            for (int k = 0; k < 4; k++) // the wheels are parts of their own (WoolLine.Come)
            {
                var of = ShearSize.Play.WoolLine.Small; bool front = k < 2; float side = k % 2 == 0 ? 1f : -1f; var facing = WoolYard.Facing(WoolYard.Fore);
                Stand_(front ? "LorryWheelF" : "LorryWheelR", "Lorry", new Vector3(lorryAt.x, 0f, lorryAt.y) + facing * new Vector3(front ? of.Front : of.Rear, 0.432f, (front ? 0.875f : 0.805f) * side), facing * Quaternion.Euler(0f, side > 0f ? 0f : 180f, 0f));
            }
            Shot(world, rt, dir, "02b-hoof", new Vector3(120.6f, 1.65f, 49.6f), new Vector3(115.4f, 1.9f, 45.6f));
            Shot(world, rt, dir, "15-camp", new Vector3(114.5f, 2.0f, 56.5f), new Vector3(121.5f, 0.6f, 49.5f));
            // The props an arm's length or two away: the sack's weave and the post, then the sign.
            Shot(world, rt, dir, "15b-sack", new Vector3(118.1f, 1.5f, 53.0f), new Vector3(118.75f, 0.45f, 55.0f));
            Shot(world, rt, dir, "15c-sign", new Vector3(120.4f, 1.65f, 52.6f), new Vector3(121f, 1.2f, 49.9f));
            Shot(world, rt, dir, "15d-awning", new Vector3(124.6f, 1.65f, 50.4f), new Vector3(127.2f, 0.7f, 53.9f));
            // The wool lorry from the front, the back and a wheel; the press from both sides.
            Vector3 L(float x, float y, float z) { var p = lorryAt + WoolYard.Fore * x + WoolYard.Left * z; return new Vector3(p.x, y, p.y); }
            Vector3 P(float x, float y, float z) { var p = WoolYard.Press + WoolYard.Travel * x + WoolYard.Out * z; return new Vector3(p.x, y, p.y); }
            Shot(world, rt, dir, "15e-lorry", L(5.2f, 1.65f, 3.2f), L(0.9f, 1.0f, 0f));
            Shot(world, rt, dir, "15f-lorry-back", L(-5.5f, 1.65f, 1.8f), L(-0.9f, 0.95f, 0f));
            Shot(world, rt, dir, "15h-press", P(-2.0f, 1.65f, 2.2f), P(0f, 0.9f, 0f));
            Shot(world, rt, dir, "15i-press-back", P(-1.6f, 1.65f, -1.8f), P(0f, 0.9f, 0f));
            Object.DestroyImmediate(camp);

            // The HUD at iPhone 15 Pro resolution (2556 x 1179) inside its safe area
            // (59 pt each side for the Dynamic Island in landscape, 21 pt for the home bar).
            {
                int w0 = W, h0 = H; W = 2556; H = 1179;
                var hrt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
                ShearSize.UI.Hud.SafeOverride = new Rect(59f / 852f, 21f / 393f, 1f - 118f / 852f, 1f - 21f / 393f);
                var state = new ShearSize.Economy.GameState { Coins = 4_820, Shorn = 9_400, Tool = 2, Carry = 2, Baler = true };
                state.Levels["whetstone"] = 6; state.Levels["stitching"] = 3; state.Levels["sheepdog"] = 1;
                var cutterGo = new GameObject("CaptureCutter");
                var cutter = cutterGo.AddComponent<ShearSize.Play.Cutter>();
                cutter.Carry = 97; cutter.CarryCap = 120;
                cam.targetTexture = hrt;
                var hud = ShearSize.UI.Hud.Create(state, cutter, cam);
                var heye = new Vector3(120.4f, 1.65f, 50.6f); var hat = new Vector3(116.5f, 0.6f, 47.0f);
                // The part bar, as in play: "LEFT HOOF 12%" for the part at the player's feet.
                var parts = new ShearSize.World.PartTracker(world.Field.Shorn, state);
                parts.Sweep();
                hud.Parts = parts; hud.FeetOverride = new Vector3(heye.x, 0f, heye.z);
                var inHand = ShearSize.Play.ToolView.Create(cam.transform, Resources.Load<Material>("Materials/Steel"));
                inHand.ShowTool(state.Tool); inHand.Pose(1f);
                void HudShot(string n)
                {
                    cam.transform.position = heye; cam.transform.LookAt(hat);
                    hud.Refresh(); Canvas.ForceUpdateCanvases();
                    Shot(world, hrt, dir, null, heye, hat);
                    Shot(world, hrt, dir, n, heye, hat, 92);
                }
                HudShot("11-hud");
                // Later on: a fifth of the sheep is shorn, and the banner says so.
                double few = state.Shorn; state.Shorn = 0.2005 * ShearSize.Economy.GameState.TotalWool; hud.Refresh();
                hud.Banner("20% OF THE SHEEP SHORN!");
                typeof(ShearSize.UI.Hud).GetField("bannerAge", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).SetValue(hud, 0.6f);
                HudShot("11f-milestone");
                typeof(ShearSize.UI.Hud).GetField("bannerAge", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).SetValue(hud, 1.9f);
                state.Shorn = few; hud.Refresh();
                hud.Shop.Open(ShearSize.UI.ShopScreen.Tab.Tools); HudShot("11b-shop-tools");
                hud.Shop.Open(ShearSize.UI.ShopScreen.Tab.Upgrades); HudShot("11c-shop-upgrades");
                hud.Shop.Open(ShearSize.UI.ShopScreen.Tab.Factory); HudShot("11d-shop-factory");
                hud.Shop.Close();
                hud.Settings.Open(); Time.timeScale = 1f; HudShot("11e-settings");
                hud.Settings.Close();
                cam.targetTexture = null;
                ShearSize.UI.Hud.SafeOverride = null;
                Object.DestroyImmediate(hud.gameObject); Object.DestroyImmediate(inHand.gameObject);
                Object.DestroyImmediate(cutterGo);
                hrt.Release(); Object.DestroyImmediate(hrt);
                W = w0; H = h0;
            }

            // Every menu and card on the narrowest and the notched iPhones, inside their real safe areas
            // (points: left and right notch inset, home bar): SE 2/3, 15 Pro, 14.
            foreach (var (label, w, h, pt, side, home) in new[] { ("se", 1334, 750, 375f, 0f, 0f), ("15pro", 2556, 1179, 393f, 59f, 21f), ("14", 2532, 1170, 390f, 47f, 21f) })
            {
                int w0 = W, h0 = H; W = w; H = h;
                var drt = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
                float wide = pt * w / h;
                ShearSize.UI.Hud.SafeOverride = new Rect(side / wide, home / pt, 1f - 2f * side / wide, 1f - home / pt);
                var state = new ShearSize.Economy.GameState { Coins = 987_654, Shorn = 2_700_000, Tool = 0, Carry = 1, Baler = true };
                state.Levels["sheepdog"] = 1; state.Levels["b:chute1"] = 1;
                var cutterGo = new GameObject("CaptureCutter");
                var cutter = cutterGo.AddComponent<ShearSize.Play.Cutter>();
                cutter.Carry = 25; cutter.CarryCap = 25;
                cam.targetTexture = drt;
                var hud = ShearSize.UI.Hud.Create(state, cutter, cam);
                var offers = new Offers { Played = 1000 }; offers.ShowTag();
                var money = ShearSize.UI.Monetization.Create(hud, state, offers);
                var deye = new Vector3(120.4f, 1.65f, 50.6f); var dat = new Vector3(116.5f, 0.6f, 47.0f);
                hud.Parts = new ShearSize.World.PartTracker(world.Field.Shorn, state); hud.Parts.Sweep(); hud.FeetOverride = new Vector3(deye.x, 0f, deye.z);
                var inHand = ShearSize.Play.ToolView.Create(cam.transform, Resources.Load<Material>("Materials/Steel"));
                inHand.ShowTool(state.Tool); inHand.Pose(1f);
                void MenuShot(string n)
                {
                    cam.transform.position = deye; cam.transform.LookAt(dat);
                    money.SendMessage("Update"); hud.Refresh(); Canvas.ForceUpdateCanvases();
                    Shot(world, drt, dir, null, deye, dat);
                    Shot(world, drt, dir, $"19-{label}-{n}", deye, dat, 92);
                }
                MenuShot("a-hud");
                hud.Banner("20% OF THE SHEEP SHORN!"); hud.GetType().GetField("bannerAge", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).SetValue(hud, 0.6f);
                MenuShot("a2-milestone");
                hud.GetType().GetField("bannerAge", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).SetValue(hud, 1.99f); hud.transform.Find("Safe/Banner").gameObject.SetActive(false);
                foreach (ShearSize.UI.ShopScreen.Tab tab in System.Enum.GetValues(typeof(ShearSize.UI.ShopScreen.Tab))) { hud.Shop.Open(tab); MenuShot("b-shop-" + tab.ToString().ToLowerInvariant()); }
                // Market day in the shop: running, full, and used up for today.
                hud.Shop.Open(ShearSize.UI.ShopScreen.Tab.Upgrades); offers.Boost = 227f; MenuShot("h1-boost-on"); offers.Boost = 872f; MenuShot("h2-boost-full");
                offers.Boost = 0f; offers.MarketDayToday = Offers.MarketDayDailyCap; MenuShot("h3-boost-tomorrow"); offers.MarketDayToday = 0;
                hud.Shop.Close();
                hud.Settings.Open(); Time.timeScale = 1f; MenuShot("c-settings"); hud.Settings.Close();
                // What floats over it: a sale beside the offer's tag, the wool count, and both markers, with the thumb's stick at rest.
                {
                    hud.Pointing = true; var look = Quaternion.LookRotation(dat - deye); hud.BotOverride = deye + look * new Vector3(30f, -9f, 4f);
                    var feet = hud.FeetOverride; hud.FeetOverride = new Vector3(60f, 0f, 20f); // far enough off for the basket to be pointed out
                    cam.transform.position = deye; cam.transform.LookAt(dat); hud.Refresh(); Canvas.ForceUpdateCanvases();
                    Vector3 On(float x, float y) => cam.ViewportToWorldPoint(new Vector3(x, y, 6f));
                    hud.Popup(On(0.16f, 0.62f), 38_569, cam); hud.BotPopup(On(0.62f, 0.55f), 96, cam);
                    for (int i = 0; i < 4; i++) hud.WoolPopup(On(0.5f, 0.5f), 308, cam);
                    hud.StepPopups(0.3f); MenuShot("g-floating");
                    hud.Banner("LEFT FORELEG SHORN!"); hud.GetType().GetField("bannerAge", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).SetValue(hud, 0.6f);
                    hud.Tell("A bigger lorry has come for the wool"); hud.Popup(On(0.55f, 0.93f), 1_200, cam); hud.StepPopups(0.2f); MenuShot("g2-floating-banner");
                    hud.GetType().GetField("bannerAge", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).SetValue(hud, 1.99f); hud.transform.Find("Safe/Banner").gameObject.SetActive(false); hud.GetType().GetField("tellFor", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).SetValue(hud, 0f);
                    hud.StepPopups(2f); hud.Pointing = false; hud.BotOverride = null; hud.FeetOverride = feet;
                    // Twenty seconds on, the offer's tag has gone.
                    for (int i = 0; i < 25; i++) offers.Tick(1f, state, 1);
                    money.GetType().GetField("askTimer", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).SetValue(money, 0f);
                    hud.transform.Find("BasketMarker").gameObject.SetActive(false); MenuShot("g3-tag-gone");
                    offers.ShowTag(); money.GetType().GetField("askTimer", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).SetValue(money, 0f);
                }
                void Hide(string card) { foreach (var t in hud.GetComponentsInChildren<Transform>()) if (t.name == card) t.gameObject.SetActive(false); }
                money.SendMessage("OpenCard"); MenuShot("d-offer"); Hide("OfferCard");
                money.OpenCatalogue(); MenuShot("e-catalogue"); Hide("Catalogue");
                money.WelcomeBack(123_456, 30f, 10, true, null); MenuShot("f-welcome-back");
                cam.targetTexture = null;
                ShearSize.UI.Hud.SafeOverride = null;
                Object.DestroyImmediate(hud.gameObject); Object.DestroyImmediate(inHand.gameObject); Object.DestroyImmediate(cutterGo);
                drt.Release(); Object.DestroyImmediate(drt);
                W = w0; H = h0;
            }

            // Shader debug views of the overview: wool albedo, then far / uncut / far-lit masks.
            log.AppendLine($"fleece globals tip {Shader.GetGlobalVector("_FleeceTipG")} deep {Shader.GetGlobalVector("_FleeceDeepG")}");
            Shader.SetGlobalFloat("_WoolDebug", 1f);
            Shot(world, rt, dir, "98-debug-albedo", new Vector3(128f, 9f, 64f), new Vector3(104f, 2f, 45f));
            Shader.SetGlobalFloat("_WoolDebug", 2f);
            Shot(world, rt, dir, "99-debug-masks", new Vector3(128f, 9f, 64f), new Vector3(104f, 2f, 45f));
            // The snipped hole close up (it glowed): albedo, occlusion/back/sheen, normals.
            world.Field.Follow(new Vector3(117.7f, 0f, 49.9f), immediate: true);
            for (int m = 1; m <= 4; m++)
            {
                if (m == 2) continue;
                Shader.SetGlobalFloat("_WoolDebug", m);
                Shot(world, rt, dir, $"97-debug-hole-{m}", new Vector3(117.7f, 1.0f, 49.9f), new Vector3(116.95f, 0.3f, 48.4f));
            }
            Shader.SetGlobalFloat("_WoolDebug", 0f);

            // A foreleg shorn but for some missed patches: without and with their glow, then as it sheds them.
            {
                world.Field.Regrow();
                ShearSize.World.BodyParts.BuildAll();
                var state = new ShearSize.Economy.GameState(); var leg = ShearSize.World.BodyParts.Part.LeftForeleg;
                var parts = new ShearSize.World.PartTracker(world.Field.Shorn, state); parts.Sweep();
                var nearEye = new Vector3(97f, 1.65f, 57.5f); var nearAt = new Vector3(91f, 3.2f, 47f);
                var farEye = new Vector3(118f, 1.65f, 92f); var farAt = new Vector3(88f, 3f, 45f);
                var shear = new System.Collections.Generic.List<int>();
                for (int k = 0; k < ShearSize.World.BodyParts.Cells; k++)
                {
                    float x = WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell, z = WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell;
                    if (ShearSize.World.BodyParts.PartAt(x, z) == leg && Mathf.PerlinNoise(x * 0.42f + 3.7f, z * 0.42f + 8.1f) < 0.74f) shear.Add(k);
                }
                world.Field.Follow(nearEye, immediate: true);
                world.Field.Clear(shear, 0, shear.Count, k => SheepShape.OriginalWool(WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell, WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell) * WoolField.MapCell * WoolField.MapCell);
                world.Field.Pump(float.PositiveInfinity);
                Shot(world, rt, dir, "24a-missed-near", nearEye, nearAt); Shot(world, rt, dir, "24a-missed-far", farEye, farAt);
                var left = new ShearSize.Play.Leftovers(world.Field, state, parts, () => nearEye);
                parts.Sweep(); left.Glow();
                log.AppendLine($"foreleg for the glow: {parts.Fraction(leg):P1} shorn, glow {left.GlowOf(leg):F2}");
                Shot(world, rt, dir, "24b-glow-near", nearEye, nearAt); Shot(world, rt, dir, "24b-glow-far", farEye, farAt);
                world.Field.Follow(nearEye, immediate: true);
                var fly = ShearSize.Play.Tufts.Create(world.transform, world.Field, cam.transform); int flung = 0;
                left.Dropped += (at, wool) => { for (int i = wool > 20 ? 4 : 2; i > 0 && flung < 220; i--, flung++) fly.Fling(at, 0.4f + 0.45f * Mathf.Clamp01((float)wool / 40f)); };
                state.CompletePart(ShearSize.World.BodyParts.Bit(leg), 0);
                left.Shed(leg);
                for (int f = 0; f < 22; f++) { left.Step(1f / 30f); fly.Step(1f / 30f); }
                world.Field.Pump(float.PositiveInfinity);
                Shot(world, rt, dir, "24c-shedding", nearEye, nearAt);
                for (int f = 0; f < 60; f++) { left.Step(1f / 30f); fly.Step(1f / 30f); }
                Object.DestroyImmediate(fly.gameObject); world.Field.Pump(float.PositiveInfinity);
                Shot(world, rt, dir, "24d-clean-near", nearEye, nearAt); Shot(world, rt, dir, "24d-clean-far", farEye, farAt);
                log.AppendLine($"it shed {state.Shorn:F0} wool in {flung} locks for {state.Coins:F0} coins");
                left.Dispose();
            }

            File.WriteAllText(Path.Combine(dir, "capture.txt"), log.ToString());
            Debug.Log("[capture]\n" + log);
            Object.DestroyImmediate(world.gameObject);
        }

        /// <summary>
        /// One ewe at a time, on the level ground before the giant's nose: a walk and a trot as strips of eight moments
        /// of one stride (the grass put away, so the feet show), then close up from the side, looking at you, and grazing.
        /// </summary>
        static void EweShots(WorldBuilder world, RenderTexture rt, string dir)
        {
            if (Only != null && !System.Array.Exists(Only, o => o.StartsWith("17"))) return;
            var grass = Object.FindFirstObjectByType<Grass>();
            var shown = new List<GameObject>();
            void Clear() { foreach (var g in shown) Object.DestroyImmediate(g); shown.Clear(); }
            void Close(string name, float fov, Vector3 eye, Vector3 at)
            {
                float was = world.Camera.fieldOfView; world.Camera.fieldOfView = fov;
                Shot(world, rt, dir, name, eye, at);
                world.Camera.fieldOfView = was;
            }
            void Strip(string name, Flock.Showing what, float stride)
            {
                for (int k = 0; k < 8; k++)
                    shown.Add(Flock.Display(world.transform, new Vector2(137.2f - (k % 4) * 1.75f, k < 4 ? 19.5f : 23.5f), 270f, what, stride * (3f + k / 8f)));
                if (grass != null) grass.gameObject.SetActive(false);
                Close(name, 11.5f, new Vector3(134.5f, 6.2f, 38f), new Vector3(134.5f, 0.42f, 21.6f));
                if (grass != null) grass.gameObject.SetActive(true);
                Clear();
            }
            Strip("17d-ewe-walk", Flock.Showing.Walk, 0.931f);
            Strip("17d2-ewe-trot", Flock.Showing.Trot, 0.578f);
            shown.Add(Flock.Display(world.transform, new Vector2(135f, 21f), 270f, Flock.Showing.Walk, 3.1f));
            Close("17e-ewe-side", 27f, new Vector3(135.0f, 1.15f, 24.0f), new Vector3(134.9f, 0.5f, 21f));
            Clear();
            shown.Add(Flock.Display(world.transform, new Vector2(135f, 21f), 320f, Flock.Showing.Look, 2f, 45f));
            Close("17f-ewe-looking", 27f, new Vector3(135.3f, 1.5f, 24.0f), new Vector3(134.9f, 0.55f, 21f));
            Close("17f2-ewe-face", 22f, new Vector3(134.9f, 1.15f, 22.9f), new Vector3(134.72f, 0.86f, 21.4f));
            Clear();
            shown.Add(Flock.Display(world.transform, new Vector2(135f, 21f), 300f, Flock.Showing.Graze, 4f));
            shown.Add(Flock.Display(world.transform, new Vector2(133.2f, 19.4f), 75f, Flock.Showing.Graze, 5.2f));
            Close("17g-ewe-grazing", 36f, new Vector3(134.6f, 1.4f, 24.2f), new Vector3(134.4f, 0.4f, 20.8f));
            Clear();
        }

        /// <summary>
        /// Milliseconds per frame for a fixed view (busy: wool close up, body, face, grass, sky),
        /// at both graphics levels, and at High without the flock, birds and particles. The laptop slows down as it
        /// warms, so the three take turns. Only comparable on the same machine.
        /// </summary>
        static void FrameTimes(WorldBuilder world, RenderTexture rt, StringBuilder log, GameObject life, string view, Vector3 eye, Vector3 at)
        {
            if (Only != null) return;
            var cam = world.Camera;
            var half = new RenderTexture(W, H, 24, RenderTextureFormat.ARGB32) { antiAliasing = 2 };
            var names = new[] { "High", "Medium", "High without Life" };
            var times = new[] { new List<double>(), new List<double>(), new List<double>() };
            Shot(world, rt, null, null, eye, at);
            var pixel = new Texture2D(1, 1, TextureFormat.RGB24, false);
            var watch = new System.Diagnostics.Stopwatch();
            for (int turn = 0; turn < 21; turn++)
            {
                int v = turn % 3;
                Quality.Apply(v == 1 ? Quality.Level.Medium : Quality.Level.High);
                Object.FindFirstObjectByType<Grass>().Draw();
                life.SetActive(v != 2);
                var target = v == 1 ? half : rt;
                var req = new UniversalRenderPipeline.SingleCameraRequest { destination = target };
                for (int k = 0; k < 9; k++)
                {
                    watch.Restart();
                    RenderPipeline.SubmitRenderRequest(cam, req);
                    var prev = RenderTexture.active; RenderTexture.active = target;
                    pixel.ReadPixels(new Rect(0, 0, 1, 1), 0, 0); // waits for the GPU
                    RenderTexture.active = prev;
                    if (k >= 3 && turn >= 3) times[v].Add(watch.Elapsed.TotalMilliseconds);
                }
            }
            Quality.Apply(Quality.Level.High); life.SetActive(true);
            Object.DestroyImmediate(pixel); Object.DestroyImmediate(half);
            for (int v = 0; v < 3; v++)
            {
                var t = times[v]; t.Sort();
                log.AppendLine($"frame time, {view}, {names[v]}, {W}x{H}: median {t[t.Count / 2]:F1} ms, best {t[0]:F1}, worst {t[t.Count - 1]:F1} ({SystemInfo.graphicsDeviceName})");
            }
        }

        /// <summary>-only 02,17: just the shots whose names start so, and no timing, for a quick look.</summary>
        static readonly string[] Only = ProjectSetup.Arg("-only")?.Split(',');

        /// <summary>
        /// Close up round both horns and where the wool meets them and the head (-only 26): woolly, after a few
        /// stripes beside them, and shorn to the skin. HIDE names renderers to leave out, to see which one draws what.
        /// </summary>
        static void HornShots(WorldBuilder world, RenderTexture rt, string dir)
        {
            foreach (var n in (System.Environment.GetEnvironmentVariable("HIDE") ?? "").Split(','))
                if (n != "") foreach (var r in world.transform.Find(n).GetComponentsInChildren<Renderer>()) r.enabled = false;
            // Eyes `up` metres over the wool or, where `up` is 5 or more, at that height.
            var spots = new[]
            {
                ("a-neck-left", 84f, 12f, 1.6f, 101f, 17f, 13f), ("b-under-left", 88.5f, 9f, 1.6f, 95f, 19f, 11f), ("c-beside-left", 88f, 15.5f, 1.6f, 95f, 17f, 13f),
                ("d-neck-right", 86f, -9f, 1.6f, 97f, 17f, -9f), ("e-between", 88.5f, 1f, 1.6f, 98f, 20f, 3f), ("f-into-the-curl", 89.5f, 21f, 14f, 95f, 15f, 12f),
                ("g-meadow-left", 106f, 23f, 1.65f, 95f, 14f, 12f), ("h-meadow-right", 111f, -13f, 1.65f, 99f, 12f, -8f), ("i-30m", 112f, 38f, 6f, 96f, 14f, 8f),
                ("j-from-the-crown", 101f, -2f, 27f, 93f, 18f, 11f), ("k-root-left", 91.5f, 6.5f, 22.5f, 96f, 21f, 9f), ("l-root-right", 93f, -4f, 22.5f, 98f, 20f, -6f),
                ("m-arm-length", 91f, 17.5f, 17f, 93f, 17.5f, 13f), ("n-inner-arm", 87f, 13f, 17f, 92.5f, 18f, 13.5f),
                // As in a recording from a phone: on the neck right behind the head, through the curl and up at it, and down at its root.
                ("o-through-the-curl", 90f, 8f, 1.6f, 98f, 17f, 15f), ("q-up-left", 90f, 8.5f, 1.6f, 95f, 24f, 14f), ("r-root-edge", 90.5f, 5f, 1.6f, 95.5f, 19f, 9f), ("t-right-root-edge", 92f, -5f, 1.6f, 97.5f, 19f, -7f),
            };
            for (int state = 0; state < 3; state++)
            {
                if (state == 1)
                    foreach (var (ax, az, bx, bz) in new[] { (84f, 12f, 93f, 13f), (85f, 6f, 90.5f, 7.5f), (86f, -9f, 93f, -8.5f), (89f, 16f, 97f, 17f), (88.5f, -3f, 88.5f, 4f) })
                    {
                        world.Field.Follow(new Vector3(ax, 0f, az), immediate: true);
                        for (int k = 0; k < 30; k++) world.Field.Stripe(new Vector2(ax, az), new Vector2(bx, bz), 0.9f, 0.12f);
                    }
                if (state == 2)
                {
                    var cells = new List<int>();
                    for (int k = 0; k < WoolField.MapW * WoolField.MapH; k++) if (new Vector2(CellX(k) - 92f, CellZ(k) - 3f).sqrMagnitude < 26f * 26f && SheepShape.OriginalWool(CellX(k), CellZ(k)) > 0f) cells.Add(k);
                    world.Field.Clear(cells, 0, cells.Count, k => SheepShape.OriginalWool(CellX(k), CellZ(k)) * 0.25f, null, toSkin: true);
                }
                foreach (var (name, x, z, up, tx, ty, tz) in spots)
                {
                    world.Field.Follow(new Vector3(x, 0f, z), immediate: true);
                    var at = new Vector2(x, z);
                    if (up < 5f) at = Solids.Free(at, ShearSize.Play.PlayerController.Radius, p => world.Field.SurfaceHeight(p.x, p.y)); // only where someone can stand
                    float under = world.Field.SurfaceHeight(at.x, at.y);
                    var eye = new Vector3(at.x, up < 5f ? under + up : Mathf.Max(up, under + 0.6f), at.y);
                    if (at != new Vector2(x, z)) Debug.Log($"[capture] {name}: stands at {at}");
                    Shot(world, rt, dir, null, eye, new Vector3(tx, ty, tz));
                    Shot(world, rt, dir, $"26{"wps"[state]}-{name}", eye, new Vector3(tx, ty, tz));
                }
            }
            world.Field.Regrow();
        }

        static float CellX(int k) => WoolField.MapMin.x + (k % WoolField.MapW + 0.5f) * WoolField.MapCell;
        static float CellZ(int k) => WoolField.MapMin.y + (k / WoolField.MapW + 0.5f) * WoolField.MapCell;

        static void Shot(WorldBuilder world, RenderTexture rt, string dir, string name, Vector3 eye, Vector3 target, int quality = 88)
        {
            if (Only != null && name != null && !System.Array.Exists(Only, o => name.StartsWith(o))) return; // the warm-up frame has no name
            var cam = world.Camera;
            cam.transform.position = eye;
            cam.transform.LookAt(target);
            // As in play, the fine grid follows the player (the eye); the near rings sit where they look.
            world.Field.Follow(eye, immediate: true);
            // As in play, the fine wool lies round the feet of whoever stands there; from the air, round what is looked at.
            float under = world.Field.Contains(eye.x, eye.z) ? world.Field.SurfaceHeight(eye.x, eye.z) : 0f;
            world.View.Focus(eye.y - under < 3f ? eye : target);
            cam.aspect = (float)W / H;
            var grass = Object.FindFirstObjectByType<Grass>();
            if (grass != null) grass.Draw();
            var req = new UniversalRenderPipeline.SingleCameraRequest { destination = rt };
            if (RenderPipeline.SupportsRenderRequest(cam, req)) RenderPipeline.SubmitRenderRequest(cam, req);
            else { cam.targetTexture = rt; cam.Render(); cam.targetTexture = null; }
            var prev = RenderTexture.active;
            RenderTexture.active = rt;
            var tex = new Texture2D(W, H, TextureFormat.RGB24, false);
            tex.ReadPixels(new Rect(0, 0, W, H), 0, 0);
            tex.Apply();
            RenderTexture.active = prev;
            if (name != null) File.WriteAllBytes(Path.Combine(dir, name + ".jpg"), tex.EncodeToJPG(quality));
            Object.DestroyImmediate(tex);
            if (name != null) Debug.Log("[capture] " + name);
        }
    }
}

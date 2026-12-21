using System;
using System.IO;
using System.IO.Compression;
using ShearSize.Economy;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Keeps the run between sessions: the economy, where you stand, what you carry and
    /// every cut in the fleece. Saves every 20 s, when the app goes to the background and
    /// on quit, writing a temp file first so a kill mid-write never loses the old save.
    /// </summary>
    public sealed class SaveGame : MonoBehaviour
    {
        const int Magic = 0x5A534853; // "SHSZ"
        const int Version = 3;
        public static string DefaultPath => Path.Combine(Application.persistentDataPath, "shear-size.save");

        Game game;
        string path;
        float timer;

        public static SaveGame Attach(Game g, string path = null)
        {
            var s = g.gameObject.AddComponent<SaveGame>();
            s.game = g; s.path = path ?? DefaultPath;
            s.Load();
            return s;
        }

        public bool Load()
        {
            try
            {
                if (!File.Exists(path)) return false;
                using (var f = File.OpenRead(path))
                using (var z = new GZipStream(f, CompressionMode.Decompress))
                using (var r = new BinaryReader(z))
                {
                    if (r.ReadInt32() != Magic) return false;
                    int version = r.ReadInt32();
                    if (version > Version) return false;
                    var state = GameState.Read(r, version);
                    Offers offers = null;
                    if (version >= 3) { offers = new Offers(); offers.Read(r); }
                    var feet = new Vector3(r.ReadSingle(), r.ReadSingle(), r.ReadSingle());
                    float yaw = r.ReadSingle(), pitch = r.ReadSingle(), carry = r.ReadSingle();
                    int n = r.ReadInt32();
                    var cut = r.ReadBytes(n);
                    game.Restore(state, offers, feet, yaw, pitch, carry, cut);
                }
                if (game.State.SavedAt > 0)
                    game.WelcomeBack(GameState.Clock(DateTime.UtcNow) - game.State.SavedAt);
                return true;
            }
            catch (Exception e)
            {
                Debug.LogWarning($"Shear Size: save not loaded ({e.Message}); starting fresh");
                return false;
            }
        }

        public void Save()
        {
            if (game == null || game.State == null) return;
            try
            {
                string tmp = path + ".tmp";
                using (var f = File.Create(tmp))
                using (var z = new GZipStream(f, System.IO.Compression.CompressionLevel.Fastest))
                using (var w = new BinaryWriter(z))
                {
                    w.Write(Magic); w.Write(Version);
                    game.State.SavedAt = GameState.Clock(DateTime.UtcNow);
                    game.State.Write(w);
                    game.Offers.Write(w);
                    var p = game.Player;
                    w.Write(p.Feet.x); w.Write(p.Feet.y); w.Write(p.Feet.z);
                    w.Write(p.Yaw); w.Write(p.Pitch); w.Write(game.Cutter.Carry);
                    var cut = game.World.Field.ExportCut();
                    w.Write(cut.Length); w.Write(cut);
                }
                if (File.Exists(path)) File.Replace(tmp, path, null);
                else File.Move(tmp, path);
            }
            catch (Exception e) { Debug.LogWarning($"Shear Size: save failed ({e.Message})"); }
        }

        void Update()
        {
            timer += Time.unscaledDeltaTime;
            if (timer >= 20f) { timer = 0f; Save(); }
        }

        void OnApplicationPause(bool paused) { if (paused) Save(); }
        void OnApplicationQuit() => Save();
    }
}

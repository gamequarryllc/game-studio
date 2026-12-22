using System;
using System.IO;
using System.IO.Compression;
using System.Threading.Tasks;
using ShearSize.Economy;
using ShearSize.Wool;
using UnityEngine;

namespace ShearSize.Play
{
    /// <summary>
    /// Keeps the run between sessions: the economy, where you stand, what you carry and
    /// every cut in the fleece. Saves every 20 s on another thread, and at once when the app
    /// goes to the background and on quit. Each save writes a whole temp file, waits until it is
    /// on disk and only then swaps it in, so a kill mid-write never loses the old save.
    /// </summary>
    public sealed class SaveGame : MonoBehaviour
    {
        const int Magic = 0x5A534853; // "SHSZ"
        const int Version = 4; // 4: not gzipped as a whole; the fleece is packed tile by tile (WoolField)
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
                using (var r = new BinaryReader(Unzipped(f)))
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
                    if (cut.Length != n) throw new EndOfStreamException("cut short");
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

        /// <summary>Saves up to version 3 are one gzip stream; later ones are not.</summary>
        static Stream Unzipped(FileStream f)
        {
            bool zipped = f.ReadByte() == 0x1f && f.ReadByte() == 0x8b;
            f.Position = 0;
            return zipped ? new GZipStream(f, CompressionMode.Decompress) : (Stream)new BufferedStream(f, 1 << 16);
        }

        // One save at a time: both start only when the last write is over, so they can share these.
        readonly MemoryStream head = new MemoryStream();
        Task writing;

        /// <summary>Saves now; the file is on disk when this returns.</summary>
        public void Save()
        {
            Wait();
            var cut = Snapshot();
            if (cut != null) Write(cut);
        }

        /// <summary>The regular save: copies what changed and leaves the rest to another thread. False if the last one is still writing.</summary>
        public bool SaveInBackground()
        {
            if (writing != null && !writing.IsCompleted) return false;
            var cut = Snapshot();
            writing = cut == null ? null : Task.Run(() => Write(cut));
            return true;
        }

        /// <summary>Until a save that is still being written is on disk.</summary>
        public void Wait()
        {
            writing?.Wait(); // Write never throws
            writing = null;
        }

        /// <summary>Everything that needs the main thread: the small values in full, the fleece as far as it changed.</summary>
        CutSnapshot Snapshot()
        {
            if (game == null || game.State == null) return null;
            try
            {
                head.SetLength(0);
                var w = new BinaryWriter(head);
                w.Write(Magic); w.Write(Version);
                game.State.SavedAt = GameState.Clock(DateTime.UtcNow);
                game.State.Write(w);
                game.Offers.Write(w);
                var p = game.Player;
                w.Write(p.Feet.x); w.Write(p.Feet.y); w.Write(p.Feet.z);
                w.Write(p.Yaw); w.Write(p.Pitch); w.Write(game.Cutter.Carry);
                w.Flush();
                return game.World.Field.TakeSnapshot();
            }
            catch (Exception e) { Debug.LogWarning($"Shear Size: save failed ({e.Message})"); return null; }
        }

        /// <summary>Runs on any thread.</summary>
        void Write(CutSnapshot cut)
        {
            try
            {
                cut.Pack(); // first, so the changes are kept for the next save even if the disk is full
                string tmp = path + ".tmp";
                using (var f = new FileStream(tmp, FileMode.Create, FileAccess.Write, FileShare.None, 1 << 16))
                using (var w = new BinaryWriter(f))
                {
                    w.Write(head.GetBuffer(), 0, (int)head.Length);
                    w.Write(cut.Length);
                    cut.Write(w);
                    w.Flush();
                    f.Flush(true); // on the disk itself before it takes the old save's place
                }
                if (File.Exists(path)) File.Replace(tmp, path, null);
                else File.Move(tmp, path);
            }
            catch (Exception e) { Debug.LogWarning($"Shear Size: save failed ({e.Message})"); }
        }

        void Update()
        {
            timer += Time.unscaledDeltaTime;
            if (timer >= 20f && SaveInBackground()) timer = 0f;
        }

        void OnApplicationPause(bool paused) { if (paused) Save(); }
        void OnApplicationQuit() => Save();
        void OnDestroy() => Wait();
    }
}

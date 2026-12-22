using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;

namespace ShearSize.Wool
{
    /// <summary>
    /// Every cut tile in the form it goes to disk: compressed one by one and kept from save to
    /// save, so a save only has to compress what was cut since the last one. Used by one thread
    /// at a time: the save thread, or the main thread when nothing is being saved.
    /// </summary>
    public sealed class CutPack
    {
        public const int Side = 64, Cells = Side * Side;
        /// <summary>Packed form of a tile that is shorn down to the stubble everywhere.</summary>
        static readonly byte[] Shorn = new byte[0];

        readonly Dictionary<long, byte[]> tiles = new Dictionary<long, byte[]>();
        readonly byte[] planes = new byte[Cells * 2];
        readonly MemoryStream packed = new MemoryStream();
        /// <summary>A snapshot was taken and its tiles have not arrived here (yet, or because packing failed).</summary>
        internal volatile bool Pending;
        internal byte[] Map = new byte[0], Bare = new byte[0]; // copies, reused by every save

        internal int Count => tiles.Count;
        internal IEnumerable<KeyValuePair<long, byte[]>> Tiles => tiles;
        internal void Put(long key, byte[] pack) => tiles[key] = pack;
        /// <summary>Compresses one tile; null means shorn down to the stubble.</summary>
        internal void Put(long key, ushort[] cut) => tiles[key] = cut == null ? Shorn : Pack(cut);

        /// <summary>Neighbours are alike, so each cell is stored as its step from the last one, low and high bytes apart.</summary>
        byte[] Pack(ushort[] cut)
        {
            for (int k = 0; k < Cells; k++)
            {
                int before = k % Side > 0 ? cut[k - 1] : k > 0 ? cut[k - Side] : 0;
                short step = (short)(cut[k] - before);
                ushort v = (ushort)((step << 1) ^ (step >> 15)); // small steps either way become small numbers
                planes[k] = (byte)v; planes[Cells + k] = (byte)(v >> 8);
            }
            packed.SetLength(0);
            using (var z = new DeflateStream(packed, System.IO.Compression.CompressionLevel.Fastest, true)) z.Write(planes, 0, planes.Length);
            return packed.ToArray();
        }

        /// <summary>The cut of a packed tile, or null when it is shorn down to the stubble.</summary>
        internal static ushort[] Unpack(byte[] pack, byte[] planes)
        {
            if (pack.Length == 0) return null;
            using (var z = new DeflateStream(new MemoryStream(pack), CompressionMode.Decompress))
                for (int at = 0; at < planes.Length;)
                {
                    int got = z.Read(planes, at, planes.Length - at);
                    if (got <= 0) throw new EndOfStreamException();
                    at += got;
                }
            var cut = new ushort[Cells];
            for (int k = 0; k < Cells; k++)
            {
                int v = planes[k] | (planes[Cells + k] << 8);
                int before = k % Side > 0 ? cut[k - 1] : k > 0 ? cut[k - Side] : 0;
                cut[k] = (ushort)(before + ((v >> 1) ^ -(v & 1)));
            }
            return cut;
        }
    }

    /// <summary>
    /// What was cut since the last snapshot, copied out of the field on the main thread.
    /// Pack and Write touch nothing of Unity's, so they can run on any thread.
    /// </summary>
    public sealed class CutSnapshot
    {
        const int PoolMax = 64;
        static readonly Stack<ushort[]> pool = new Stack<ushort[]>();

        readonly CutPack pack;
        readonly List<(long key, ushort[] cut)> stored = new List<(long, ushort[])>();
        readonly List<(long key, ushort[] live)> loaded = new List<(long, ushort[])>();
        readonly int magic, stubble;

        internal CutSnapshot(CutPack pack, int magic, int stubble, byte[] map, byte[] bare)
        {
            this.pack = pack; this.magic = magic; this.stubble = stubble;
            if (pack.Map.Length != map.Length) { pack.Map = new byte[map.Length]; pack.Bare = new byte[bare.Length]; }
            Buffer.BlockCopy(map, 0, pack.Map, 0, map.Length); Buffer.BlockCopy(bare, 0, pack.Bare, 0, bare.Length);
        }

        /// <summary>A tile from the store, by reference: the field copies it before changing it again.</summary>
        internal void AddStored(long key, ushort[] cut) => stored.Add((key, cut));
        /// <summary>A tile of the live grid: its current, original and skin heights after one another.</summary>
        internal void AddLoaded(long key, ushort[] live) => loaded.Add((key, live));

        internal static ushort[] Rent()
        {
            lock (pool) if (pool.Count > 0) return pool.Pop();
            return new ushort[CutPack.Cells * 3];
        }

        internal static void Return(ushort[] live)
        {
            lock (pool) if (pool.Count < PoolMax) pool.Push(live);
        }

        /// <summary>Fills in how much was cut from each cell. True when all of it is down to the stubble, or barer.</summary>
        internal static bool CutOf(ushort[] live, ushort[] cut, int stubble)
        {
            bool shorn = true;
            for (int k = 0; k < CutPack.Cells; k++)
            {
                int now = live[k], before = live[CutPack.Cells + k];
                cut[k] = (ushort)Math.Max(0, before - now);
                shorn &= now <= Math.Min(before, live[CutPack.Cells * 2 + k] + stubble);
            }
            return shorn;
        }

        /// <summary>Compresses the changed tiles. Must have run before Write.</summary>
        public void Pack()
        {
            foreach (var (key, cut) in stored) pack.Put(key, cut);
            var scratch = new ushort[CutPack.Cells];
            foreach (var (key, live) in loaded)
            {
                pack.Put(key, CutOf(live, scratch, stubble) ? null : scratch);
                Return(live);
            }
            stored.Clear(); loaded.Clear();
            pack.Pending = false;
        }

        /// <summary>How many bytes Write writes.</summary>
        public int Length
        {
            get
            {
                int n = 4 + 4 + 4 + pack.Map.Length + pack.Bare.Length;
                foreach (var kv in pack.Tiles) n += 8 + 4 + kv.Value.Length;
                return n;
            }
        }

        /// <summary>Every cut tile, not only the changed ones, and the two maps.</summary>
        public void Write(BinaryWriter w)
        {
            w.Write(magic);
            w.Write(pack.Count);
            foreach (var kv in pack.Tiles) { w.Write(kv.Key); w.Write(kv.Value.Length); w.Write(kv.Value); }
            w.Write(pack.Map.Length); w.Write(pack.Map); w.Write(pack.Bare);
        }
    }
}

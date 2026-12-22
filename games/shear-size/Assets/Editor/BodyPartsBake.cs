using System;
using System.IO;
using ShearSize.World;
using UnityEditor;
using UnityEngine;

namespace ShearSize.EditorTools
{
    /// <summary>
    /// Writes Resources/Models/BodyParts.bytes, the wool counts per body part. Run it again after
    /// any change to SheepShape or to the part borders (BodyPartsTests fails until then):
    /// -executeMethod ShearSize.EditorTools.BodyPartsBake.Run
    /// </summary>
    public static class BodyPartsBake
    {
        [MenuItem("Shear Size/Bake body parts")]
        public static void Run()
        {
            var table = new ushort[BodyParts.Cells];
            for (int k = 0; k < table.Length; k++) table[k] = BodyParts.Pack(k);
            var bytes = new byte[table.Length * 2];
            Buffer.BlockCopy(table, 0, bytes, 0, bytes.Length);
            File.WriteAllBytes(Path.Combine(Application.dataPath, "Resources/Models/BodyParts.bytes"), bytes);
            AssetDatabase.Refresh();
            Debug.Log($"[bake] body parts: {bytes.Length} bytes");
        }
    }
}

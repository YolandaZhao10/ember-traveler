using System;
using System.Collections.Generic;
using HarmonyLib;
using MegaCrit.Sts2.Core.Localization;
using MegaCrit.Sts2.Core.Models;

namespace EmberTraveler.Localization;

/// <summary>
/// 不打包 .pck 时，游戏不会读取 mod 自带的本地化文件，所以在游戏装载文本表时把 mod 的文本合并进去。
/// 每条文本按模型类型登记，键名用游戏（含 BaseLib 加的 mod 前缀）算出的 ID，避免手写 ID 出错。
/// 简体中文（zhs）用中文，其他语言一律用英文。
/// </summary>
public static class ModLoc
{
    private sealed record Entry(string Table, Type Model, string Field, string Zhs, string Eng);

    private static readonly List<Entry> Entries = new();

    public static void Add<T>(string table, string field, string zhs, string eng)
        where T : AbstractModel
    {
        Entries.Add(new Entry(table, typeof(T), field, zhs, eng));
    }

    public static void Card<T>(string zhsTitle, string zhsDescription, string engTitle, string engDescription)
        where T : CardModel
    {
        Add<T>("cards", "title", zhsTitle, engTitle);
        Add<T>("cards", "description", zhsDescription, engDescription);
    }

    public static void MergeInto(string language, Dictionary<string, LocTable> tables)
    {
        bool chinese = language == "zhs";
        Dictionary<string, Dictionary<string, string>> byTable = new();
        foreach (Entry entry in Entries)
        {
            if (!byTable.TryGetValue(entry.Table, out Dictionary<string, string>? values))
            {
                values = new Dictionary<string, string>();
                byTable[entry.Table] = values;
            }
            values[$"{ModelDb.GetEntry(entry.Model)}.{entry.Field}"] = chinese ? entry.Zhs : entry.Eng;
        }
        foreach (KeyValuePair<string, Dictionary<string, string>> table in byTable)
        {
            if (tables.TryGetValue(table.Key, out LocTable? target))
            {
                target.MergeWith(table.Value);
            }
        }
    }
}

[HarmonyPatch(typeof(LocManager), "SetLanguageInternal")]
internal static class SetLanguagePatch
{
    private static void Prefix(string language, Dictionary<string, LocTable> tables)
    {
        ModLoc.MergeInto(language, tables);
    }
}

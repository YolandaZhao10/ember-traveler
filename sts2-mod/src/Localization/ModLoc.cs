using System.Collections.Generic;
using HarmonyLib;
using MegaCrit.Sts2.Core.Localization;

namespace EmberTraveler.Localization;

/// <summary>
/// 不打包 .pck 时，游戏不会读取 mod 自带的本地化文件，所以在游戏切换语言、装载文本表时把 mod 的文本合并进去。
/// 英文作为所有语言的兜底，简体中文（zhs）覆盖在上面。
/// </summary>
public static class ModLoc
{
    private static readonly Dictionary<string, Dictionary<string, string>> Eng = new()
    {
        ["cards"] = new()
        {
            ["EMBER_IGNITE.title"] = "Ignite",
            ["EMBER_IGNITE.description"] = "Deal {Damage:diff()} damage.\nApply {PoisonPower:diff()} [gold]Poison[/gold].",
        },
    };

    private static readonly Dictionary<string, Dictionary<string, string>> Zhs = new()
    {
        ["cards"] = new()
        {
            ["EMBER_IGNITE.title"] = "点燃",
            ["EMBER_IGNITE.description"] = "造成{Damage:diff()}点伤害。\n给予{PoisonPower:diff()}层[gold]中毒[/gold]。",
        },
    };

    public static void MergeInto(string language, Dictionary<string, LocTable> tables)
    {
        Merge(Eng, tables);
        if (language == "zhs")
        {
            Merge(Zhs, tables);
        }
    }

    private static void Merge(Dictionary<string, Dictionary<string, string>> source, Dictionary<string, LocTable> tables)
    {
        foreach (KeyValuePair<string, Dictionary<string, string>> table in source)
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

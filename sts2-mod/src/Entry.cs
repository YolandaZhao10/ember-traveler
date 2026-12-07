using System;
using EmberTraveler.Cards;
using Godot;
using HarmonyLib;
using MegaCrit.Sts2.Core.Modding;
using MegaCrit.Sts2.Core.Models.CardPools;

namespace EmberTraveler;

/// <summary>
/// mod 入口：游戏启动时 ModManager 在主线程调用一次 Init，早于文本表和 ModelDb 初始化。
/// </summary>
[ModInitializer("Init")]
public static class Entry
{
    public const string Version = "0.1.0";

    public static readonly Harmony Harmony = new Harmony("yolanda.embertraveler");

    public static void Init()
    {
        try
        {
            Harmony.PatchAll(typeof(Entry).Assembly);
            // 工具链测试：先把「点燃」放进静默猎手的卡池，能在图鉴和奖励里看到，也能用控制台生成。
            ModHelper.AddModelToPool<SilentCardPool, EmberIgnite>();
            GD.Print($"[EmberTraveler] {Version} 已加载");
        }
        catch (Exception e)
        {
            GD.PrintErr("[EmberTraveler] 初始化失败: " + e);
        }
    }
}

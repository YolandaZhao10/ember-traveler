using System;
using EmberTraveler.Localization;
using Godot;
using HarmonyLib;
using MegaCrit.Sts2.Core.Modding;

namespace EmberTraveler;

/// <summary>
/// mod 入口：游戏启动时 ModManager 在主线程调用一次 Init，早于文本表和 ModelDb 初始化。
/// 角色、卡牌、遗物、能力都是 mod 程序集里的模型子类，由游戏和 BaseLib 自动发现并按 [Pool] 放进对应池子。
/// </summary>
[ModInitializer("Init")]
public static class Entry
{
    public const string Version = "0.2.0";

    public static readonly Harmony Harmony = new Harmony("yolanda.embertraveler");

    public static void Init()
    {
        try
        {
            Texts.Register();
            Harmony.PatchAll(typeof(Entry).Assembly);
            GD.Print($"[EmberTraveler] {Version} 已加载");
        }
        catch (Exception e)
        {
            GD.PrintErr("[EmberTraveler] 初始化失败: " + e);
        }
    }
}

using BaseLib.Abstracts;
using EmberTraveler.Art;
using Godot;
using HarmonyLib;
using MegaCrit.Sts2.Core.Entities.Cards;
using MegaCrit.Sts2.Core.Models;

namespace EmberTraveler.Cards;

/// <summary>
/// 余烬旅人所有卡牌的基类：卡图使用网页版的流派卡面（Archetype 对应 art/cards/ 里的文件名）。
/// 继承 BaseLib 的 CustomCardModel，用 [Pool] 标注放进哪个角色的卡池。
/// </summary>
public abstract class EmberCardModel : CustomCardModel
{
    protected EmberCardModel(int cost, CardType type, CardRarity rarity, TargetType target)
        : base(cost, type, rarity, target)
    {
    }

    /// <summary>网页版的流派：cinder、ash、ember、combo、bulwark、blood、might、echo、focus、basic、curse。</summary>
    public abstract string Archetype { get; }

    // 游戏预加载用的路径仍指向自带占位图，真正显示的图由下面的补丁替换。
    public override string PortraitPath => MissingPortraitPath;

    public override string BetaPortraitPath => MissingPortraitPath;
}

/// <summary>卡牌显示卡图时换成 mod 自带的卡面；读图失败就保留游戏占位图。</summary>
[HarmonyPatch(typeof(CardModel), nameof(CardModel.Portrait), MethodType.Getter)]
internal static class EmberCardPortraitPatch
{
    private static void Postfix(CardModel __instance, ref Texture2D __result)
    {
        if (__instance is EmberCardModel card && ModArt.CardPortrait(card.Archetype) is Texture2D portrait)
        {
            __result = portrait;
        }
    }
}

using System.Collections.Generic;
using BaseLib.Abstracts;
using BaseLib.Utils.NodeFactories;
using EmberTraveler.Art;
using EmberTraveler.Cards;
using EmberTraveler.Relics;
using Godot;
using MegaCrit.Sts2.Core.Entities.Characters;
using MegaCrit.Sts2.Core.Models;
using MegaCrit.Sts2.Core.Nodes.Combat;

namespace EmberTraveler.Character;

/// <summary>
/// 拾灰者：照搬网页版（生命 66、金币 80、初始牌组与「拾灰者的铃」）。
/// 战斗立绘用网页版的 char_picker；选人界面、营火、商店等暂用铁甲战士的素材占位。
/// </summary>
public sealed class AshPicker : PlaceholderCharacterModel
{
    public static readonly Color Color = new("d0582a");

    /// <summary>战斗中立绘的高度（像素），杀戮尖塔2原版角色大约这么高。</summary>
    private const float CombatHeight = 330f;

    public override string PlaceholderID => "ironclad";

    public override Color NameColor => Color;

    public override CharacterGender Gender => CharacterGender.Neutral;

    public override int StartingHp => 66;

    public override int StartingGold => 80;

    public override CardPoolModel CardPool => ModelDb.CardPool<AshPickerCardPool>();

    public override RelicPoolModel RelicPool => ModelDb.RelicPool<AshPickerRelicPool>();

    public override PotionPoolModel PotionPool => ModelDb.PotionPool<AshPickerPotionPool>();

    public override IEnumerable<CardModel> StartingDeck =>
    [
        ModelDb.Card<PickerStrike>(),
        ModelDb.Card<PickerStrike>(),
        ModelDb.Card<PickerStrike>(),
        ModelDb.Card<PickerStrike>(),
        ModelDb.Card<PickerDefend>(),
        ModelDb.Card<PickerDefend>(),
        ModelDb.Card<PickerDefend>(),
        ModelDb.Card<PickerDefend>(),
        ModelDb.Card<PickerIgnite>(),
        ModelDb.Card<PickerPickUp>(),
    ];

    public override IReadOnlyList<RelicModel> StartingRelics => [ModelDb.Relic<PickerBell>()];

    public override NCreatureVisuals? CreateCustomVisuals()
    {
        Texture2D? texture = ModArt.Character("picker", CombatHeight);
        if (texture == null)
        {
            return null; // 读图失败就退回铁甲战士的占位形象
        }
        NCreatureVisuals visuals = NodeFactory<NCreatureVisuals>.CreateFromResource(texture);
        // 网页版战斗中把玩家立绘水平翻转成朝右，这里保持一致。
        Sprite2D? sprite = visuals.GetNodeOrNull<Sprite2D>("%Visuals") ?? FindSprite(visuals);
        if (sprite != null)
        {
            sprite.FlipH = true;
        }
        return visuals;
    }

    private static Sprite2D? FindSprite(Node node)
    {
        foreach (Node child in node.GetChildren())
        {
            if (child is Sprite2D sprite)
            {
                return sprite;
            }
            if (FindSprite(child) is Sprite2D nested)
            {
                return nested;
            }
        }
        return null;
    }
}

public sealed class AshPickerCardPool : CustomCardPoolModel
{
    public override string Title => "ash_picker"; // 内部名，不显示

    // 能量图标暂用铁甲战士的红色。
    public override string EnergyColorName => "ironclad";

    // 卡框沿用默认的红色卡框，不调色。
    public override float H => 1f;

    public override float S => 1f;

    public override float V => 1f;

    public override Color DeckEntryCardColor => AshPicker.Color;

    public override bool IsColorless => false;
}

public sealed class AshPickerRelicPool : CustomRelicPoolModel
{
    public override string EnergyColorName => "ironclad";
}

public sealed class AshPickerPotionPool : CustomPotionPoolModel
{
    public override string EnergyColorName => "ironclad";
}

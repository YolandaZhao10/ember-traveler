using BaseLib.Abstracts;
using MegaCrit.Sts2.Core.Entities.Powers;

namespace EmberTraveler.Powers;

/// <summary>
/// 余烬（网页版共享资源）：战斗内跨回合保留，战斗结束清空。先做成玩家身上的计数能力，
/// 「余烬爆发」等消耗余烬的牌之后再接上。图标暂用原版「灰烬之魂」能力的图标。
/// </summary>
public sealed class EmberPower : CustomPowerModel
{
    public override PowerType Type => PowerType.Buff;

    public override PowerStackType StackType => PowerStackType.Counter;

    public override string? CustomPackedIconPath => "res://images/atlases/power_atlas.sprites/spirit_of_ash_power.tres";

    public override string? CustomBigIconPath => "res://images/powers/spirit_of_ash_power.png";
}

using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using BaseLib.Abstracts;
using MegaCrit.Sts2.Core.Combat;
using MegaCrit.Sts2.Core.Commands;
using MegaCrit.Sts2.Core.Entities.Creatures;
using MegaCrit.Sts2.Core.Entities.Powers;
using MegaCrit.Sts2.Core.GameActions.Multiplayer;
using MegaCrit.Sts2.Core.ValueProps;

namespace EmberTraveler.Powers;

/// <summary>
/// 燃烧（网页版规则）：带燃烧的单位在自己行动开始时受到等于层数的伤害（无视格挡），然后层数 -1。
/// 图标暂用原版「燃烧（Inferno）」能力的图标。
/// </summary>
public sealed class BurnPower : CustomPowerModel
{
    public override PowerType Type => PowerType.Debuff;

    public override PowerStackType StackType => PowerStackType.Counter;

    public override string? CustomPackedIconPath => "res://images/atlases/power_atlas.sprites/inferno_power.tres";

    public override string? CustomBigIconPath => "res://images/powers/inferno_power.png";

    public override async Task AfterSideTurnStart(CombatSide side, IReadOnlyList<Creature> participants, ICombatState combatState)
    {
        if (!participants.Contains(Owner) || Amount <= 0)
        {
            return;
        }
        await CreatureCmd.Damage(new ThrowingPlayerChoiceContext(), Owner, Amount, ValueProp.Unblockable | ValueProp.Unpowered, null, null);
        if (Owner.IsAlive)
        {
            await PowerCmd.Decrement(this);
        }
    }
}

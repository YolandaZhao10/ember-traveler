using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using BaseLib.Abstracts;
using BaseLib.Utils;
using EmberTraveler.Character;
using EmberTraveler.Powers;
using MegaCrit.Sts2.Core.Combat;
using MegaCrit.Sts2.Core.Commands;
using MegaCrit.Sts2.Core.Entities.Creatures;
using MegaCrit.Sts2.Core.Entities.Relics;
using MegaCrit.Sts2.Core.GameActions.Multiplayer;
using MegaCrit.Sts2.Core.HoverTips;
using MegaCrit.Sts2.Core.Localization.DynamicVars;

namespace EmberTraveler.Relics;

/// <summary>拾灰者的铃（初始遗物）：每场战斗开始时，所有敌人获得 2 层燃烧。图标暂用原版「召唤铃」。</summary>
[Pool(typeof(AshPickerRelicPool))]
public sealed class PickerBell : CustomRelicModel
{
    public override RelicRarity Rarity => RelicRarity.Starter;

    protected override string IconBaseName => "calling_bell";

    protected override IEnumerable<DynamicVar> CanonicalVars => [new PowerVar<BurnPower>(2m)];

    protected override IEnumerable<IHoverTip> ExtraHoverTips => [HoverTipFactory.FromPower<BurnPower>()];

    public override async Task BeforeSideTurnStart(PlayerChoiceContext choiceContext, CombatSide side, IReadOnlyList<Creature> participants, ICombatState combatState)
    {
        if (participants.Contains(Owner.Creature) && Owner.PlayerCombatState!.TurnNumber <= 1)
        {
            Flash();
            await PowerCmd.Apply<BurnPower>(choiceContext, combatState.HittableEnemies, DynamicVars["BurnPower"].BaseValue, Owner.Creature, null);
        }
    }
}

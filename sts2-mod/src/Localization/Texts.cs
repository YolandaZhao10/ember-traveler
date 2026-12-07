using EmberTraveler.Cards;
using EmberTraveler.Character;
using EmberTraveler.Powers;
using EmberTraveler.Relics;

namespace EmberTraveler.Localization;

/// <summary>
/// mod 的全部文本。中文照搬网页版的卡牌、遗物与角色文案；描述里的 {Damage:diff()} 等是游戏的数值占位符。
/// </summary>
public static class Texts
{
    public static void Register()
    {
        // ---------- 角色 ----------
        Character<AshPicker>("title", "拾灰者", "The Ash Picker");
        Character<AshPicker>("titleObject", "拾灰者", "the Ash Picker");
        Character<AshPicker>("shortTitle", "拾灰者", "Ash Picker");
        Character<AshPicker>("description",
            "在灰烬中翻找遗物的人。\n初始铃铛让所有敌人一开场就燃烧；擅长叠加燃烧并引爆，或主动消耗手牌换取资源。",
            "One who sifts the ashes for relics.\nRings a bell that sets every enemy aflame, then stokes the fire or burns cards for resources.");
        Character<AshPicker>("pronounObject", "TA", "them");
        Character<AshPicker>("pronounSubject", "TA", "they");
        Character<AshPicker>("pronounPossessive", "TA的", "theirs");
        Character<AshPicker>("possessiveAdjective", "TA的", "their");
        Character<AshPicker>("aromaPrinciple", "[sine]……灰里……总有能用的……[/sine]", "[sine]...something useful... in the ashes...[/sine]");
        Character<AshPicker>("banter.alive.endTurnPing", "[sine]……[/sine]", "[sine]...[/sine]");
        Character<AshPicker>("banter.dead.endTurnPing", "……", "...");
        Character<AshPicker>("eventDeathPrevention", "灰还没拾完……", "Not done picking through the ashes...");
        Character<AshPicker>("goldMonologue", "[sine]这些也能拾回去……[/sine]", "[sine]I'll take these too...[/sine]");
        Character<AshPicker>("cardsModifierTitle", "拾灰者卡牌", "Ash Picker Cards");
        Character<AshPicker>("cardsModifierDescription", "拾灰者的卡牌会出现在奖励和商店中。", "Ash Picker cards will now appear in rewards and shops.");
        Character<AshPicker>("bestiaryQuote", "还没有记录。", "Not yet recorded.");
        Character<AshPicker>("unlockText", "已解锁。", "Unlocked.");

        // ---------- 能力 ----------
        Power<BurnPower>("燃烧", "Burn",
            "带燃烧的单位在自己的回合开始时受到等于层数的伤害（无视格挡），然后层数减少1。",
            "At the start of its turn, a creature with Burn takes damage equal to its Burn, ignoring Block. Then Burn is reduced by 1.",
            "{OnPlayer:你的|它的}回合开始时，受到[blue]{Amount}[/blue]点伤害（无视格挡），然后[gold]燃烧[/gold]减少[blue]1[/blue]层。",
            "At the start of {OnPlayer:your|its} turn, {OnPlayer:take|takes} [blue]{Amount}[/blue] damage, ignoring Block. Then reduce [gold]Burn[/gold] by [blue]1[/blue].");
        Power<EmberPower>("余烬", "Ember",
            "战斗内跨回合保留的资源，战斗结束时清空。部分卡牌会积累或消耗余烬。",
            "A resource kept between turns and cleared at the end of combat. Some cards build up or spend Ember.",
            "拥有[blue]{Amount}[/blue]点余烬。",
            "Has [blue]{Amount}[/blue] Ember.");

        // ---------- 遗物 ----------
        ModLoc.Add<PickerBell>("relics", "title", "拾灰者的铃", "Ash Picker's Bell");
        ModLoc.Add<PickerBell>("relics", "description",
            "每场战斗开始时，所有敌人获得[blue]{BurnPower}[/blue]层[gold]燃烧[/gold]。",
            "At the start of each combat, apply [blue]{BurnPower}[/blue] [gold]Burn[/gold] to ALL enemies.");
        ModLoc.Add<PickerBell>("relics", "flavor", "在灰烬中翻找遗物的人。", "One who sifts the ashes for relics.");

        // ---------- 拾灰者初始牌 ----------
        ModLoc.Card<PickerStrike>("打击", "造成{Damage:diff()}点伤害。", "Strike", "Deal {Damage:diff()} damage.");
        ModLoc.Card<PickerDefend>("防御", "获得{Block:diff()}点[gold]格挡[/gold]。", "Defend", "Gain {Block:diff()} [gold]Block[/gold].");
        ModLoc.Card<PickerIgnite>("点燃",
            "造成{Damage:diff()}点伤害。\n给予{BurnPower:diff()}层[gold]燃烧[/gold]。",
            "Ignite",
            "Deal {Damage:diff()} damage.\nApply {BurnPower:diff()} [gold]Burn[/gold].");
        ModLoc.Card<PickerPickUp>("拾取",
            "抽{Cards:diff()}张牌。\n获得{EmberPower:diff()}点[gold]余烬[/gold]。",
            "Pick Up",
            "Draw {Cards:diff()} cards.\nGain {EmberPower:diff()} [gold]Ember[/gold].");
    }

    private static void Character<T>(string field, string zhs, string eng)
        where T : MegaCrit.Sts2.Core.Models.CharacterModel
    {
        ModLoc.Add<T>("characters", field, zhs, eng);
    }

    private static void Power<T>(string zhsTitle, string engTitle, string zhsDescription, string engDescription, string zhsSmart, string engSmart)
        where T : MegaCrit.Sts2.Core.Models.PowerModel
    {
        ModLoc.Add<T>("powers", "title", zhsTitle, engTitle);
        ModLoc.Add<T>("powers", "description", zhsDescription, engDescription);
        ModLoc.Add<T>("powers", "smartDescription", zhsSmart, engSmart);
    }
}

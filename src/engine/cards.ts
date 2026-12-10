import { convertResource, conversionText, temporaryStrength } from './resourceConversion';
import { appliedBurn, recordBurn } from './burnHistory';
import { RELIC_TUNING as T } from '../data/relicBalance';
import { EMBER_MAX, chargeLimit, clampCharge } from './constants';
import { CARDS } from '../data/cards';
import { STATUSES } from '../data/statuses';
import { kindredVowText, signatureCount, signatureEachText, signatureReachedText } from './signature';
import type { CardDef, CardInstance, CharacterId, Condition, Effect, Entity, PlayerCombat, StatusId, Statuses } from './types';

/** 当前卡牌（含升级）生效的定义视图 */
export interface CardView {
  id: string;
  name: string;
  type: CardDef['type'];
  rarity: CardDef['rarity'];
  archetype: CardDef['archetype'];
  cost: number;
  target: CardDef['target'];
  effects: Effect[];
  handEndEffects: Effect[];
  exhaust: boolean;
  ethereal: boolean;
  retain: boolean;
  /** 条件保留所需的余烬；0 表示没有条件保留 */
  retainAtEmber: number;
  charge?: { damage?: number; block?: number; ember?: number; max?: number; uncapped?: true };
  requireEmber: number;
  /** 卡面是否省略「需要 N 点余烬」 */
  hideRequireText: boolean;
  /** 余烬不足时代付的生命；0 表示不能代付 */
  hpFallback: number;
  flavor?: string;
  upgraded: boolean;
  /** 蓄力层数 */
  bonus: number;
}

export function viewCard(card: CardInstance): CardView {
  const d = CARDS[card.defId];
  if (!d) throw new Error(`未知卡牌 ${card.defId}`);
  const u = card.upgraded ? d.upgrade : {};
  return {
    id: d.id,
    name: card.upgraded ? (u.name ?? d.name + '+') : d.name,
    type: d.type,
    rarity: d.rarity,
    archetype: d.archetype,
    cost: u.cost ?? d.cost,
    target: d.target,
    effects: u.effects ?? d.effects,
    handEndEffects: d.handEndEffects ?? [],
    exhaust: u.exhaust ?? d.exhaust ?? false,
    ethereal: d.ethereal ?? false,
    retain: d.retain ?? false,
    retainAtEmber: d.retainAtEmber ?? 0,
    charge: d.charge,
    requireEmber: u.requireEmber ?? d.requireEmber ?? 0,
    hideRequireText: d.hideRequireText ?? false,
    hpFallback: d.hpFallback ?? 0,
    flavor: d.flavor,
    upgraded: card.upgraded,
    bonus: clampCharge(card.bonus ?? 0, chargeLimit(d.charge)),
  };
}

/** 这张牌实际能达到的蓄力层数上限；不设上限的牌返回 Infinity。 */
export function chargeCap(view: Pick<CardView, 'charge'>): number {
  return chargeLimit(view.charge);
}

/** 回合结束时这张牌是否留在手里：固定保留，或余烬达到条件保留的门槛。 */
export function retainsAtTurnEnd(view: Pick<CardView, 'retain' | 'retainAtEmber'>, ember: number): boolean {
  return view.retain || (view.retainAtEmber > 0 && ember >= view.retainAtEmber);
}

/** 余烬不足且可用生命代付时，本次结算改为失去生命并跳过余烬消耗。 */
export function usesHpFallback(view: Pick<CardView, 'hpFallback' | 'requireEmber'>, ember: number): boolean {
  return view.hpFallback > 0 && ember < view.requireEmber;
}

export function viewDef(defId: string, upgraded = false): CardView {
  return viewCard({ uid: 'preview', defId, upgraded });
}

// ---------- 伤害 / 格挡计算 ----------
export function calcDamage(base: number, attacker: Statuses, target: Statuses | null, extra = 0): number {
  let dmg = base + (attacker.strength ?? 0) + extra;
  if (attacker.weak) dmg = Math.floor(dmg * 0.75);
  if (target?.vulnerable) dmg = Math.floor(dmg * 1.5);
  return Math.max(0, dmg);
}

export function calcBlock(base: number, owner: Statuses): number {
  let b = base + (owner.dexterity ?? 0);
  if (owner.frail) b = Math.floor(b * 0.75);
  return Math.max(0, b);
}

export function checkCondition(cond: Condition, p: PlayerCombat, target: Entity | null = null, charge = 0): boolean {
  switch (cond.kind) {
    case 'strengthAtLeast': return (p.statuses.strength ?? 0) >= cond.value;
    case 'exhaustedThisTurn': return (p.turnFlags.exhausted ?? 0) > 0;
    case 'charged': return charge >= cond.value;
    case 'targetBurning':
      return !!target && (target.statuses.burn ?? 0) > 0;
    case 'lostHpThisTurn':
      return p.hpLostThisTurn > 0;
    case 'hasEcho':
      return (p.statuses.echo ?? 0) > 0;
    case 'emberAtLeast':
      return p.ember >= cond.value;
    case 'attacksThisTurnAtLeast':
      return p.attacksPlayedThisTurn >= cond.value;
    case 'cardsThisTurnAtLeast':
      return p.cardsPlayedThisTurn >= cond.value;
    case 'hasBlock':
      return p.block > 0;
    case 'signatureThisTurnAtLeast':
      return signatureCount(p) >= cond.value;
  }
}

/** 状态提示：涉及招牌动作的状态按当前角色写出具体动作。 */
export function statusDescription(status: StatusId, amount: number, character?: CharacterId | null): string {
  return status === 'kindredVow' ? kindredVowText(amount, character) : STATUSES[status].description(amount);
}

function condText(cond: Condition, character?: CharacterId | null): string {
  switch (cond.kind) {
    case 'strengthAtLeast': return `若力量 ≥ ${cond.value}`;
    case 'exhaustedThisTurn': return '若本回合消耗过牌';
    case 'charged': return `若本牌已蓄力至少 ${cond.value} 层`;
    case 'emberAtLeast':
      return `若余烬 ≥ ${cond.value}`;
    case 'attacksThisTurnAtLeast':
      return `若本回合已打出 ${cond.value} 张以上攻击牌`;
    case 'cardsThisTurnAtLeast':
      return `若本回合已打出 ${cond.value} 张以上卡牌`;
    case 'hasBlock':
      return '若拥有格挡';
    case 'targetBurning':
      return '若目标正在燃烧';
    case 'lostHpThisTurn':
      return '若本回合失去过生命';
    case 'hasEcho':
      return '若拥有回响';
    case 'signatureThisTurnAtLeast':
      return `若本回合${signatureReachedText(character, cond.value)}`;
  }
}

export interface DescribeContext {
  player: PlayerCombat;
  target: Entity | null;
  relics: string[];
  /** 此牌打出时是否为本回合第一张攻击牌 */
  isFirstAttack: boolean;
  /** 打出本牌时已记入的战鼓加成 */
  crescendoBonus: number;
}

/** 将伤害数值按当前状态修正；无上下文时返回基础值 */
function dmgText(base: number, ctx: DescribeContext | null, extra = 0): string {
  if (!ctx) return `${base}`;
  const bonus = extra + ctx.crescendoBonus + (ctx.isFirstAttack && ctx.relics.includes('flint') ? T.flintDamage : 0);
  const v = calcDamage(base, ctx.player.statuses, ctx.target?.statuses ?? null, bonus);
  if (v !== base) return `${v}`;
  return `${base}`;
}

function blockText(base: number, ctx: DescribeContext | null): string {
  if (!ctx) return `${base}`;
  const v = calcBlock(base, ctx.player.statuses);
  return `${v}`;
}

function emberSpendAmount(ctx: DescribeContext | null): number | null {
  if (!ctx) return null;
  let e = ctx.player.ember;
  if (ctx.relics.includes('ember_censer')) e = Math.max(T.censerMinimumEmber, e);
  return e;
}

/** character 决定招牌动作的具体写法；缺省（图鉴等）时用通用说法。 */
export function describeEffects(effects: Effect[], ctx: DescribeContext | null, view?: CardView, character?: CharacterId | null): string {
  // 同一张牌先增力量再攻击时，后续数字要使用增长后的力量；预览不能修改战斗。
  if (ctx) ctx = {
    ...ctx,
    player: { ...ctx.player, hand: ctx.player.hand.map(c => ({ ...c })), statuses: { ...ctx.player.statuses }, turnFlags: { ...ctx.player.turnFlags } },
    target: ctx.target ? { ...ctx.target, statuses: { ...ctx.target.statuses } } : null,
  };
  // 余烬也是费用：结算时已先付过这张牌的费用，预览按付完后剩下的余烬计算。
  if (ctx && view) ctx.player.ember = Math.max(0, ctx.player.ember - Math.max(0, view.cost));
  const previewStrength = (amount: number) => {
    if (!ctx || amount <= 0) return;
    if (ctx.relics.includes('war_horn') && !ctx.player.turnFlags.warHorn) {
      ctx.player.turnFlags.warHorn = 1;
      amount++;
    }
    ctx.player.statuses.strength = (ctx.player.statuses.strength ?? 0) + amount;
  };
  const previewEmberSpend = (amount: number) => {
    if (!ctx) return;
    const spent = Math.min(ctx.player.ember, amount);
    ctx.player.ember -= spent;
    if (spent <= 0) return;
    if (ctx.player.statuses.sparkCrown && !ctx.player.turnFlags.sparkCrown) {
      ctx.player.turnFlags.sparkCrown = 1;
      previewStrength(Math.min(spent, ctx.player.statuses.sparkCrown));
    }
    if (spent >= 3 && ctx.player.statuses.emberConduit && !ctx.player.turnFlags.emberConduit) {
      ctx.player.turnFlags.emberConduit = 1;
      if (ctx.target) {
        recordBurn(ctx.target, ctx.player.statuses.emberConduit);
        ctx.target.statuses.burn = (ctx.target.statuses.burn ?? 0) + ctx.player.statuses.emberConduit;
      }
    }
  };
  const parts: string[] = [];
  const chargeDmg = view?.charge?.damage ? view.charge.damage * view.bonus : 0;
  const chargeBlk = view?.charge?.block ? view.charge.block * view.bonus : 0;
  const chargeEmber = view?.charge?.ember ? view.charge.ember * view.bonus : 0;
  // 战斗中余烬不足：与结算一致，先失去生命并触发失血联动，本牌的余烬消耗全部跳过。
  const fallback = !!ctx && !!view && usesHpFallback(view, ctx.player.ember);
  if (ctx && view && fallback) {
    parts.push(`失去 ${view.hpFallback} 点生命（余烬不足，不消耗余烬）`);
    ctx.player.hpLostThisTurn += view.hpFallback;
    previewStrength(ctx.player.statuses.bloodRage ?? 0);
    if (ctx.player.statuses.emberOath && !ctx.player.turnFlags.emberOath) {
      ctx.player.turnFlags.emberOath = 1;
      ctx.player.ember = Math.min(EMBER_MAX, ctx.player.ember + ctx.player.statuses.emberOath);
    }
  }
  for (const e of effects) {
    switch (e.kind) {
      case 'takeDamage':
        parts.push(`受到 ${e.amount} 点伤害（可用格挡抵挡）`);
        break;
      case 'damage': {
        const t = e.aoe ? '对所有敌人' : '';
        const times = e.times && e.times > 1 ? ` × ${e.times}` : '';
        let extra = chargeDmg;
        const notes: string[] = [];
        if (e.strengthMult) {
          notes.push(`（额外 +力量 × ${e.strengthMult}）`);
          if (ctx) extra += (ctx.player.statuses.strength ?? 0) * e.strengthMult;
        }
        if (e.perHandCard) {
          notes.push(`，手牌中每有一张牌 +${e.perHandCard}`);
          if (ctx) extra += Math.max(0, ctx.player.hand.length - 1) * e.perHandCard;
        }
        if (e.perExhaustedCard) {
          notes.push(`，消耗区每张牌 +${e.perExhaustedCard}${e.exhaustBonusMax === undefined ? '' : `（最多 +${e.exhaustBonusMax}）`}`);
          if (ctx) extra += Math.min(ctx.player.exhaust.length * e.perExhaustedCard, e.exhaustBonusMax ?? Infinity);
        }
        if (e.perSignature) {
          const s = signatureEachText(character, e.perSignature);
          const limit = [s.heavy ? `${s.heavy.label} +${s.heavy.value}` : '', e.signatureMax === undefined ? '' : `最多 +${e.signatureMax}`].filter(Boolean).join('，');
          const bonus = ctx ? Math.min(signatureCount(ctx.player) * e.perSignature, e.signatureMax ?? Infinity) : null;
          notes.push(`，本回合${s.each} +${s.value}${limit ? `（${limit}）` : ''}${bonus !== null ? `（当前 +${bonus}）` : ''}`);
          if (bonus) extra += bonus;
        }
        const healing = e.lifesteal ? `，按实际扣除的敌人生命回复生命${e.lifestealCap === undefined ? '' : `（每次命中最多 ${e.lifestealCap} 点）`}` : '';
        parts.push(`${t}造成 ${dmgText(e.amount, ctx, extra)} 点伤害${times}${notes.join('')}${healing}`);
        break;
      }
      case 'damagePerHpLost': {
        const cur = ctx ? `（当前 +${dmgText(ctx.player.hpLostThisTurn * e.mult, ctx) }）` : '';
        parts.push(`额外造成本回合失去生命 × ${e.mult} 的伤害${cur}`);
        break;
      }
      case 'loseHp':
        parts.push(`失去 ${e.amount} 点生命`);
        break;
      case 'tempStrength':
        parts.push(`获得 ${e.amount} 点力量，回合结束时失去`);
        previewStrength(e.amount);
        break;
      case 'doubleEmber':
        parts.push(`余烬翻倍${e.max === undefined ? '' : `（最多获得 ${e.max} 点）`}${ctx ? `（${ctx.player.ember} → ${Math.min(EMBER_MAX, ctx.player.ember + Math.min(ctx.player.ember, e.max ?? Infinity))}）` : ''}`);
        break;
      case 'discardRandom':
        parts.push(e.count === 'all' ? '弃置所有手牌' : e.choose ? `选择 ${e.count} 张手牌弃置` : `随机弃置 ${e.count} 张手牌`);
        break;
      case 'clearDebuffs':
        if (e.scope === 'all') {
          parts.push('清除自身的所有效果（增益与能力也一并清除）');
          if (ctx) ctx.player.statuses = {};
          break;
        }
        parts.push('清除自身的虚弱、易伤、脆弱与燃烧');
        if (ctx) for (const status of ['weak', 'vulnerable', 'frail', 'burn'] as const) delete ctx.player.statuses[status];
        break;
      case 'removeBlock':
        parts.push('移除目标全部格挡');
        break;
      case 'damageByBlock': {
        const t = e.aoe ? '对所有敌人' : '';
        const consume = e.consume ? '消耗所有格挡，' : '';
        const multiplier = e.mult && e.mult !== 1 ? ` × ${e.mult}` : '';
        if (ctx) {
          // 若同一张牌先获得格挡，描述时考虑该格挡
          let blk = ctx.player.block;
          for (const pre of effects) {
            if (pre === e) break;
            if (pre.kind === 'block') blk += calcBlock(pre.amount, ctx.player.statuses);
          }
          parts.push(`${consume}${t}造成等于当前格挡${multiplier}${e.bonus ? ` +${e.bonus}` : ''}的伤害（${dmgText(blk * (e.mult ?? 1) + (e.bonus ?? 0), ctx)}）`);
        } else {
          parts.push(`${consume}${t}造成等于当前格挡${multiplier}${e.bonus ? ` +${e.bonus}` : ''}的伤害`);
        }
        break;
      }
      case 'damagePerAttack': {
        const n = ctx ? ctx.player.attacksPlayedThisTurn + 1 : null;
        parts.push(`造成 ${dmgText(e.amount, ctx)} 点伤害，次数等于本回合打出的攻击牌数（含本牌）${n !== null ? `（当前 ${n} 次）` : ''}`);
        break;
      }
      case 'damagePerEmber': {
        const per = e.per ?? 1;
        const bonus = ctx ? Math.floor(ctx.player.ember / per) * e.amount : null;
        parts.push(`每 ${per} 点余烬额外 +${e.amount} 伤害（不消耗）${bonus !== null ? `（当前 +${bonus}）` : ''}`);
        break;
      }
      case 'block':
        parts.push(`获得 ${blockText(e.amount + chargeBlk, ctx)} 点格挡`);
        break;
      case 'blockPerBurn': {
        const current = ctx?.target ? (ctx.target.hp > 0 ? blockText(Math.min((ctx.target.statuses.burn ?? 0) * e.amount, e.max ?? Infinity), ctx) : '0') : null;
        parts.push(`获得等于目标燃烧层数${e.amount === 1 ? '' : ` × ${e.amount} `}的基础格挡${e.max === undefined ? '' : `（基础上限 ${e.max}）`}${current !== null ? `（当前 ${current} 点格挡）` : ''}`);
        break;
      }
      case 'blockPerHand':
        // 前置抽牌、消耗触发可能改变手牌；只给出结算公式，不假报抽牌结果。
        parts.push(`结算时每张手牌获得 ${e.amount} 点基础格挡（基础上限 ${e.max}）`);
        break;
      case 'consumeVulnerable':
        parts.push(`移除${e.aoe ? '所有敌人' : '目标'}的全部易伤，每层造成 ${e.damagePer} 点基础伤害（移除后结算攻击修正）`);
        if (ctx?.target) delete ctx.target.statuses.vulnerable;
        break;
      case 'convertResource': {
        const beforeEmber = ctx?.player.ember;
        const earned = ctx ? convertResource(ctx.player, ctx.target, e) : null;
        if (ctx && beforeEmber !== undefined && ctx.player.ember < beforeEmber) {
          const spent = beforeEmber - ctx.player.ember;
          ctx.player.ember = beforeEmber;
          previewEmberSpend(spent);
        }
        parts.push(conversionText(e) + (earned === null ? '' : `（当前 ${earned}）`));
        break;
      }
      case 'draw': {
        // 紧跟在按次数抽牌的兑换后面时写成「另抽」，避免读成同一句的重复。
        const before = effects[effects.indexOf(e) - 1];
        parts.push(`${before?.kind === 'convertResource' && before.reward === 'draw' ? '另抽' : '抽'} ${e.amount} 张牌`);
        break;
      }
      case 'chargeHand':
        parts.push(`手中所有蓄力牌立即蓄力 ${e.amount} 回合`);
        break;
      case 'energy':
        parts.push(`获得 ${e.amount} 点余烬`);
        break;
      case 'gainEmber':
        if (e.perSignature) {
          const s = signatureEachText(character, e.perSignature);
          const max = e.signatureMax ?? Infinity;
          // 一次动作就到上限时，不再写「每次多少、大额多少」，直接写完成一次就给满。
          const once = s.value >= max;
          const limit = once ? '' : [s.heavy && s.heavy.value < max ? `${s.heavy.label}获得 ${s.heavy.value} 点` : '', Number.isFinite(max) ? `最多 ${max} 点` : ''].filter(Boolean).join('，');
          const earned = ctx ? Math.min(signatureCount(ctx.player) * e.perSignature, max) : null;
          const total = earned === null ? null : e.amount + earned + (e.amount + earned > 0 && ctx!.relics.includes('ash_hourglass') ? 1 : 0);
          const rule = once
            ? `${condText({ kind: 'signatureThisTurnAtLeast', value: s.value / e.perSignature }, character)}，获得 ${max} 点余烬`
            : `本回合${s.each}获得 ${s.value} 点余烬`;
          parts.push(`${e.amount > 0 ? `获得 ${e.amount} 点余烬，` : ''}${rule}${limit ? `（${limit}）` : ''}${total !== null ? `（当前共 ${total} 点）` : ''}`);
          if (ctx && total) ctx.player.ember = Math.min(EMBER_MAX, ctx.player.ember + total);
        } else if (e.amount >= 0) {
          const bonus = (e.amount > 0 ? chargeEmber : 0) + (ctx && e.amount > 0 && ctx.relics.includes('ash_hourglass') ? 1 : 0);
          parts.push(`获得 ${e.amount + bonus} 点余烬`);
          if (ctx) ctx.player.ember = Math.min(EMBER_MAX, ctx.player.ember + e.amount + bonus);
        } else if (fallback) {
          // 已在开头说明改为失去生命。
        } else {
          parts.push(`消耗 ${-e.amount} 点余烬`);
          previewEmberSpend(-e.amount);
        }
        break;
      case 'emberBurst': {
        const spend = emberSpendAmount(ctx);
        if (ctx) previewEmberSpend(ctx.player.ember);
        const segs: string[] = [];
        if (e.damagePer) {
          const t = e.aoe ? '对所有敌人' : '';
          const base = (e.base ?? 0) + chargeDmg;
          const total = spend !== null ? `（当前 ${dmgText(base + e.damagePer * spend, ctx)}）` : '';
          segs.push(e.base === undefined ? `${t}造成每点余烬 ${e.damagePer} 的伤害${total}` : `${t}造成 ${base} 点伤害，每点余烬 +${e.damagePer}${total}`);
        }
        if (e.blockPer) {
          const total = spend !== null ? `（当前 ${blockText(e.blockPer * spend, ctx)}）` : '';
          segs.push(`获得每点余烬 ${e.blockPer} 的格挡${total}`);
        }
        parts.push(`消耗所有余烬：${segs.join('，')}`);
        break;
      }
      case 'status': {
        const name = STATUSES[e.status].name;
        const tgt = e.target === 'self' ? '' : e.target === 'all' ? '对所有敌人' : '对目标';
        if (e.status === 'comboBlock' && e.target === 'self' && effects.some(x => x.kind === 'status' && x.status === 'comboFlow')) {
          // 已并入续势那一句。
        } else if (e.status === 'comboFlow' && e.target === 'self') {
          const guard = effects.find((x): x is Extract<Effect, { kind: 'status' }> => x.kind === 'status' && x.status === 'comboBlock');
          parts.push(`每回合打出第 3 张攻击牌后，获得 ${e.amount} 点余烬${guard ? `和 ${guard.amount} 点格挡` : ''}。回响与镜像重放也计数`);
        } else if (e.status === 'energyNext' && e.target === 'self') {
          parts.push(`下回合获得 ${e.amount} 点余烬`);
        } else if (e.status === 'drawNext' && e.target === 'self') {
          parts.push(`下回合多抽 ${e.amount} 张牌`);
        } else if (e.status === 'freeIgnite' && e.target === 'self') {
          parts.push('本回合点燃卡牌不额外支付余烬');
        } else if ((STATUSES[e.status].kind === 'power' || ['guardOnce', 'tempThorns', 'blockNext', 'barricadeOnce'].includes(e.status)) && e.target === 'self') {
          parts.push(statusDescription(e.status, e.amount, character).replace(/。$/, ''));
        } else if (e.target === 'self') {
          parts.push(`获得 ${e.amount} 层${name}${e.status === 'regen' ? '（回合末治疗后减少1层）' : ''}`);
        } else {
          parts.push(`${tgt}施加 ${e.amount} 层${name}`);
        }
        if (e.target === 'self' && e.status === 'strength') previewStrength(e.amount);
        if (ctx?.target && e.target !== 'self' && e.status === 'burn') {
          recordBurn(ctx.target, e.amount);
          ctx.target.statuses.burn = Math.max(0, (ctx.target.statuses.burn ?? 0) + e.amount);
        }
        break;
      }
      case 'heal':
        parts.push(`回复 ${e.amount} 点生命`);
        break;
      case 'exhaustHand': {
        const junk = e.filter === 'junk' ? '诅咒牌和状态牌' : '诅咒牌';
        const what = e.filter
          ? (e.count === 'all' ? `手牌中的所有${junk}` : `手牌中随机 ${e.count} 张${junk}`)
          : (e.count === 'all' ? '手牌中的所有牌' : `手牌中随机 ${e.count} 张牌`);
        const n = ctx && e.count === 'all'
          ? (e.filter ? ctx.player.hand.filter(c => viewCard(c).type === 'curse' || (e.filter === 'junk' && viewCard(c).type === 'status')).length : Math.max(0, ctx.player.hand.length - 1))
          : null;
        const segs: string[] = [e.choose && e.count !== 'all' ? `选择手牌中 ${e.count} 张牌消耗` : `消耗${what}`];
        if (e.damagePerCard) segs.push(`每消耗一张造成 ${dmgText(e.damagePerCard, ctx)} 点伤害${n !== null ? `（当前 ${n} 张）` : ''}`);
        if (e.energyPerCard) segs.push(`每消耗一张获得 ${e.energyPerCard} 点余烬`);
        parts.push(segs.join('，'));
        break;
      }
      case 'damagePerBurn': {
        const t = e.aoe ? '对所有敌人' : '';
        const cur = ctx?.target ? `（当前 ${dmgText((ctx.target.statuses.burn ?? 0) * e.amount, ctx)}）` : '';
        parts.push(`${t}造成等于其燃烧层数 × ${e.amount} 的伤害${cur}`);
        break;
      }
      case 'reapplyBurn': {
        const layers = ctx?.target ? appliedBurn(ctx.target) : null;
        parts.push(`再次施加本场对目标累计施加过的燃烧（含已消退或移除）${layers !== null ? `（当前 ${layers} 层）` : ''}`);
        if (ctx?.target && layers !== null) {
          recordBurn(ctx.target, layers);
          ctx.target.statuses.burn = (ctx.target.statuses.burn ?? 0) + layers;
        }
        break;
      }
      case 'spreadBurn':
        parts.push('将目标当前的燃烧层数施加给其他所有存活敌人（不移除目标燃烧）');
        break;
      case 'burnToEmber': {
        let current: number | null = null;
        if (ctx?.target) {
          const layers = ctx.target.hp > 0 ? (ctx.target.statuses.burn ?? 0) : 0;
          const base = Math.min(layers * e.amount, e.max ?? Infinity);
          current = layers > 0 && base > 0
            ? Math.max(0, Math.min(EMBER_MAX - ctx.player.ember, base + (ctx.relics.includes('ash_hourglass') ? 1 : 0)))
            : 0;
          if (layers > 0) delete ctx.target.statuses.burn;
          ctx.player.ember += current;
        }
        parts.push(`消耗目标所有燃烧：每层获得 ${e.amount} 点余烬${e.max === undefined ? '' : `（基础上限 ${e.max} 点）`}${current !== null ? `（当前获得 ${current} 点余烬）` : ''}${e.energyPer ? `，每 ${e.energyPer} 层获得 1 点余烬` : ''}`);
        break;
      }
      case 'burnTick':
        parts.push(`立即结算一次${e.aoe ? '所有敌人的' : '目标的'}燃烧伤害${e.relay ? '；若有敌人因此死亡，将其剩余燃烧施加给其他所有敌人' : ''}`);
        break;
      case 'consumeTempStrength': {
        let current = '';
        if (ctx) {
          const spent = temporaryStrength(ctx.player.statuses);
          ctx.player.statuses.strength = (ctx.player.statuses.strength ?? 0) - spent;
          ctx.player.statuses.strengthDown = (ctx.player.statuses.strengthDown ?? 0) - spent;
          current = `（当前消耗 ${spent} 点，造成 ${dmgText(e.base + spent * e.damagePer, ctx, chargeDmg)} 点伤害）`;
        }
        parts.push(`消耗全部临时力量：造成 ${e.base} 点基础伤害，每消耗 1 点额外 +${e.damagePer} 伤害${current}`);
        break;
      }
      case 'consumeBurn': {
        const cur = ctx?.target ? `（当前 ${dmgText((ctx.target.statuses.burn ?? 0) * e.damagePer, ctx)}）` : '';
        parts.push(`移除目标所有燃烧，每层造成 ${e.damagePer} 点伤害${cur}`);
        if (ctx?.target) delete ctx.target.statuses.burn;
        break;
      }
      case 'doubleStatus':
        parts.push(`使${e.target === 'self' ? '自身' : '目标'}的${STATUSES[e.status].name}层数翻倍`);
        if (e.target === 'self' && e.status === 'strength') previewStrength(ctx?.player.statuses.strength ?? 0);
        if (ctx?.target && e.target !== 'self' && e.status === 'burn') {
          recordBurn(ctx.target, ctx.target.statuses.burn ?? 0);
          ctx.target.statuses.burn = (ctx.target.statuses.burn ?? 0) * 2;
        }
        break;
      case 'replayDiscard':
        parts.push('选择弃牌堆中一张攻击或技能，免费重放一次（不能选择重放或牌堆选牌效果的牌；其他代价照付，原牌结算后弃置或消耗）');
        break;
      case 'moveCard': {
        const source = e.from === 'draw' ? '抽牌堆' : e.from === 'exhaust' ? '消耗区' : '弃牌堆';
        const filter = e.filter === 'action' ? '攻击或技能' : e.filter === 'attack' ? '攻击牌' : e.filter === 'skill' ? '技能牌' : e.filter === 'exhaust' ? '带消耗的牌' : '牌';
        const action = e.to === 'hand' ? '加入手牌' : e.to === 'draw' ? '放到抽牌堆顶' : e.to === 'exhaust' ? '消耗' : '移入弃牌堆';
        parts.push(`${e.sample ? `从${source}随机 ${e.sample} 张${filter}中` : `从${source}`}选择 1 张${e.sample ? '' : filter}${action}`);
        break;
      }
      case 'retainHand':
        parts.push('本回合结束时保留当前手牌（之后新抽到的牌不保留）');
        break;
      case 'returnExhausted':
        parts.push(e.to === 'draw' ? `将消耗区随机 ${e.count} 张牌放入抽牌堆`
          : e.selection === 'highestCost' ? `从消耗区取回 ${e.count} 张费用最高的牌` : `从消耗区随机取回 ${e.count} 张牌`);
        break;
      case 'conditional':
        // 分号明确结束条件范围，后面的无条件效果不能被误读为也需要条件。
        parts.push(`${condText(e.cond, character)}：${describeEffects(e.then, ctx, undefined, character).replace(/。$/, '')}${e.oncePerTurn ? '（每回合限 1 次）' : ''}${e.else ? `；否则${describeEffects(e.else, ctx, undefined, character).replace(/。$/, '')}` : ''}；`);
        break;
    }
  }
  let text = parts.join('，').replace(/；，/g, '；').replace(/；$/, '');
  if (view) {
    const tail: string[] = [];
    if (view.hpFallback) tail.unshift(`余烬不足时改为失去 ${view.hpFallback} 点生命`);
    else if (view.requireEmber && !view.hideRequireText) tail.unshift(`需要 ${view.requireEmber} 点余烬`);
    if (view.retain) tail.push('保留');
    else if (view.retainAtEmber) tail.push(`余烬 ≥ ${view.retainAtEmber} 时保留`);
    if (view.charge) {
      const seg = [view.charge.damage ? `伤害 +${view.charge.damage}` : '', view.charge.block ? `格挡 +${view.charge.block}` : '', view.charge.ember ? `获得的余烬 +${view.charge.ember}` : ''].filter(Boolean).join('、');
      const cap = chargeCap(view);
      tail.push(Number.isFinite(cap)
        ? `每保留一回合${seg}，最多蓄力 ${cap} 层${view.bonus ? `（已蓄力 ${view.bonus}/${cap}）` : ''}`
        : `每保留一回合${seg}${view.bonus ? `（已蓄力 ${view.bonus} 层）` : ''}`);
    }
    if (view.exhaust) tail.push('消耗');
    if (view.cost < 0) tail.push('无法打出');
    if (view.type === 'status') {
      if (view.cost >= 0 && view.effects.length === 0) tail.push('打出以清除此状态牌');
      tail.push('仅本场战斗');
    }
    if (view.ethereal && !view.handEndEffects.length) tail.push('占用抽牌位，不补抽。回合结束时若仍在手中，自动消耗（优先于保留）');
    if (view.handEndEffects.length) tail.push(`回合结束时，若仍在手中：${describeEffects(view.handEndEffects, null, undefined, character).replace(/。$/, '')}${view.ethereal ? '，然后自动消耗（优先于保留）' : ''}`);
    if (tail.length) text = (text ? text + '。' : '') + tail.join('。');
  }
  return text ? text + '。' : '';
}

export function describeCard(card: CardInstance, ctx: DescribeContext | null, character?: CharacterId | null): string {
  const v = viewCard(card);
  return describeEffects(v.effects, ctx, v, character);
}

export function cardTypeName(t: CardDef['type']): string {
  return { attack: '攻击', skill: '技能', power: '能力', curse: '诅咒', status: '状态' }[t];
}
export function rarityName(r: CardDef['rarity']): string {
  return { starter: '基础', common: '普通', uncommon: '罕见', rare: '稀有', curse: '诅咒', status: '状态' }[r];
}
export function archetypeName(a: CardDef['archetype']): string {
  return { basic: '基础', combo: '连击', bulwark: '壁垒', ember: '余烬', cinder: '焚烧', ash: '灰烬', blood: '血誓', might: '狂力', echo: '回响', focus: '专注', curse: '诅咒', status: '干扰' }[a];
}

import { RELIC_TUNING as T } from '../data/relicBalance';
import { CARD_LIST, CARDS, cardAvailableTo } from '../data/cards';
import { CHARACTERS } from '../data/characters';
import { difficultyPercent, normalizeDifficulty } from '../data/difficulty';
import { CHAPTERS, CHAPTER_RECOVERY, FINAL_CHAPTER, nextChapter, TOTAL_FLOORS } from '../data/chapters';
import { ENCOUNTERS, ENEMIES } from '../data/enemies';
import { debtCollectorId } from '../data/debtCollectors';
import { LOAN_AMOUNT, LOAN_REPAY } from './constants';
import { EVENTS, EVENT_LIST } from '../data/events';
import { RELICS, relicPool, relicAvailableTo } from '../data/relics';
import { CHAPTER_RELICS } from '../data/chapterRelics';
import { EVENT_RELICS, SHOP_RELICS } from '../data/specialRelics';
import { createCombat, endPlayerTurn, enemyAct, playCard, startPlayerTurn, type ExhaustChoiceRequest, type PlayChoice, type StepResult } from './combat';
import { availableNodes, generateMap, validateMap } from './map';
import { generateJourneyMap, isExplored, isJourneyMap, journeyFloor, journeyPath, LAMP_OIL_MAX, SHOP_OIL_AMOUNT, SHOP_OIL_PRICE, travelCost, usesJourneyMap, VICTORY_OIL } from './journey';
import { encounterDifficulty, rarityBias } from './difficulty';
import { ensureEncounterPlan, plannedEncounter } from './encounters';
import { resolveMystery } from './mystery';
import { distinctRewardPool } from './cardChoices';
import { describeCard } from './cards';
import { STATUSES } from '../data/statuses';
import { chance, makeRng, nextInt, pick, shuffle, weightedPick, type RngState } from './rng';
import type { CardDef, CardInstance, ChapterId, CharacterId, GameMap, MapNode, CombatEvent, DifficultyLevel, EncounterDef, EventOutcome, Rarity, RelicRarity, RelicJourneyRule, RunDifficulty, RunState, ShopState } from './types';

export const SAVE_VERSION = 21;

/** 数据定义新增字段不写入存档；计数沿用已保存的 turnFlags。 */
export function relicJourneyBonus(run: RunState, trigger: RelicJourneyRule['trigger'], kind: 'heal' | 'gold' | 'maxHp', tier?: RelicJourneyRule['tier']): number {
  return run.relics.reduce((total, id) => {
    const relic = RELICS[id];
    if (relic?.owner && relic.owner !== run.character) return total;
    return total + (relic?.journey ?? []).filter(r => r.trigger === trigger && (!r.tier || r.tier === tier))
      .reduce((sum, r) => sum + r.effects.filter(e => e.kind === kind).reduce((n, e) => n + e.amount, 0), 0);
  }, 0);
}

function applyJourneyHealth(run: RunState, trigger: RelicJourneyRule['trigger'], tier?: RelicJourneyRule['tier']) {
  run.maxHp += relicJourneyBonus(run, trigger, 'maxHp', tier);
  run.hp = Math.min(run.maxHp, run.hp + relicJourneyBonus(run, trigger, 'heal', tier));
}

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}

function recordCheckpoint(run: RunState): RunState {
  const { checkpoint: _previous, ...snapshot } = run;
  run.checkpoint = clone(snapshot);
  return run;
}

function uid(run: RunState): string {
  run.uidCounter += 1;
  return `d${run.uidCounter}`;
}

export function makeCard(run: RunState, defId: string, upgraded = false): CardInstance {
  return { uid: uid(run), defId, upgraded };
}

// ---------- 新局 ----------
export function newRun(seed: string, character: CharacterId = 'traveler', difficulty?: RunDifficulty): RunState {
  const ch = CHARACTERS[character];
  const run: RunState = {
    version: SAVE_VERSION,
    elapsedMs: 0,
    difficulty: normalizeDifficulty(difficulty),
    checkpoint: null,
    seed,
    character,
    rng: {
      map: makeRng(seed, 'map'),
      reward: makeRng(seed, 'reward'),
      combat: makeRng(seed, 'combat'),
      event: makeRng(seed, 'event'),
      shop: makeRng(seed, 'shop'),
    },
    screen: 'map',
    chapter: 1,
    map: { rows: 0, cols: 0, nodes: {}, startIds: [], bossId: 'boss' },
    currentNodeId: null,
    visited: [],
    floor: 0,
    hp: ch.maxHp,
    maxHp: ch.maxHp,
    gold: ch.gold,
    deck: [],
    relics: [ch.starterRelic],
    combat: null,
    reward: null,
    shop: null,
    event: null,
    rest: null,
    campRefined: false,
    shopRemovals: 0,
    usedEvents: [],
    seenEncounters: [],
    stats: { floorsCleared: 0, enemiesKilled: 0, cardsPlayed: 0, damageDealt: 0, elitesKilled: 0 },
    uidCounter: 0,
    endMessage: null,
  };
  run.map = chapterMap(run.rng.map, 1);
  if (isJourneyMap(run.map)) run.lampOil = LAMP_OIL_MAX;
  ensureEncounterPlan(run);
  run.deck = ch.starterDeck.map((id) => makeCard(run, id));
  return run;
}

// ---------- 地图 ----------
/** 前三章生成旅途区域图，终章仍是固定五站。 */
export function chapterMap(rng: RngState, chapter: ChapterId): GameMap {
  const make = () => usesJourneyMap(chapter) ? generateJourneyMap(rng, chapter) : generateMap(rng, chapter);
  let map = make();
  let guard = 0;
  while (!validateMap(map) && guard++ < 20) map = make();
  return map;
}

export function canTravelTo(run: RunState, nodeId: string): boolean {
  if (run.screen !== 'map') return false;
  if (isJourneyMap(run.map)) return !!journeyPath(run, nodeId);
  return availableNodes(run.map, run.currentNodeId).includes(nodeId);
}

/** 旅途地图上商店可以回头再进：沿用首次进入时的货架。 */
function enterShop(run: RunState) {
  const node = run.currentNodeId ? run.map.nodes[run.currentNodeId] : undefined;
  // 货架先照常生成，再了结借款：有没有借款，进店看到的货架都一样。
  run.shop = isJourneyMap(run.map) && node?.shopState ? clone(node.shopState) : generateShop(run);
  if (run.loan?.outstanding) {
    run.loan.stage = 'choice';
    run.screen = 'debt';
  } else run.screen = 'shop';
}

/**
 * 旅途地图：沿最短的已探索路线走到目标，每段路消耗 1 灯油，灯油耗尽改为失去生命（最多扣到 1）。
 * 首次到达的地点照常触发；回到已探索的地点只是停留，商店可以再次进入。
 */
function journeyTravel(input: RunState, nodeId: string): RunState {
  const path = journeyPath(input, nodeId);
  if (!path) return input;
  const run = clone(input);
  const cost = travelCost(run, path.length);
  run.lampOil = (run.lampOil ?? 0) - cost.oil;
  run.hp -= cost.hpLoss;
  const node = run.map.nodes[nodeId];
  const explored = isExplored(run, nodeId);
  run.currentNodeId = nodeId;
  if (explored) {
    if (node.type === 'shop' || (node.type === 'event' && node.mysteryType === 'shop')) enterShop(run);
    return recordCheckpoint(run);
  }
  run.floor = journeyFloor(run, node);
  run.visited.push(nodeId);
  return enterNode(run, node);
}

export function travelTo(input: RunState, nodeId: string): RunState {
  if (!canTravelTo(input, nodeId)) return input;
  if (isJourneyMap(input.map)) return journeyTravel(input, nodeId);
  const run = clone(input);
  const node = run.map.nodes[nodeId];
  run.currentNodeId = nodeId;
  run.visited.push(nodeId);
  run.floor = CHAPTERS[run.chapter].startFloor + node.row;
  return enterNode(run, node);
}

function enterNode(run: RunState, node: MapNode): RunState {
  const type = node.type === 'event' ? resolveMystery(run, node) : node.type;
  switch (type) {
    case 'combat':
      startEncounter(run, 'normal');
      break;
    case 'elite':
      startEncounter(run, 'elite');
      break;
    case 'boss':
      startEncounter(run, 'boss');
      break;
    case 'event':
      startEvent(run);
      break;
    case 'shop':
      enterShop(run);
      break;
    case 'rest':
      // 旅途地图：首次点燃营火时补满灯油。
      if (isJourneyMap(run.map)) run.lampOil = LAMP_OIL_MAX;
      run.rest = { used: false, picking: false };
      run.screen = 'rest';
      break;
  }
  return recordCheckpoint(run);
}

/** 回退节点或战后领奖阶段：包含牌组、奖励、统计、所有随机流，不能累积收益。 */
export function resetCurrentNode(run: RunState): RunState {
  // 战败即终局：任何战斗倒下后都不能回退重打。
  if (run.screen === 'gameover') return run;
  const snapshot = ensureRewardCheckpoint(run).checkpoint;
  if (!snapshot || snapshot.chapter !== run.chapter || snapshot.currentNodeId !== run.currentNodeId) return run;
  return { ...clone(snapshot), elapsedMs: run.elapsedMs, checkpoint: clone(snapshot) };
}

/** 兼容更新前停留在领奖页的存档；保留现有进度，只补齐领奖前的回退点。 */
export function ensureRewardCheckpoint(input: RunState): RunState {
  if (input.screen !== 'reward' || !input.reward || input.checkpoint?.screen === 'reward') return input;
  const start = clone(input);
  const reward = start.reward!;
  if (reward.goldTaken) start.gold -= reward.gold;
  if (reward.cardTaken) {
    const ids = new Set(reward.cards.map((card) => card.uid));
    start.deck = start.deck.filter((card) => !ids.has(card.uid));
  }
  if (reward.relicTaken && reward.relic && start.relics.includes(reward.relic)) {
    start.relics = start.relics.filter((id) => id !== reward.relic);
    if (reward.relic === 'blood_charm') { start.maxHp -= 12; start.hp -= 12; }
  }
  reward.goldTaken = false;
  reward.cardTaken = false;
  reward.relicTaken = false;
  return { ...input, checkpoint: recordCheckpoint(start).checkpoint };
}

// ---------- 战斗 ----------
/**
 * 普通战和精英战同一敌组本局只出现一次：预排的敌组已经打过时，换成当前楼层可用、还没打过的一组；
 * 可用的都打过了，就换成最久没遇到的那一组。这两类敌组不在地图上预告，入场时改换不影响已显示的信息。
 * 用独立的种子流挑选，不推进战斗随机流。首领不受影响。
 */
function variedEncounter(run: RunState, planned: EncounterDef, pool: EncounterDef[], nodeId: string): EncounterDef {
  if (!run.seenEncounters.includes(planned.id)) return planned;
  const fresh = pool.filter((e) => !run.seenEncounters.includes(e.id));
  if (fresh.length) return pick(makeRng(run.seed, `${planned.tier}-vary:${run.chapter}:${nodeId}`), fresh);
  const last = (e: EncounterDef) => run.seenEncounters.lastIndexOf(e.id);
  return pool.reduce((oldest, e) => (last(e) < last(oldest) ? e : oldest), planned);
}

function startEncounter(run: RunState, tier: 'normal' | 'elite' | 'boss'): RunState {
  const localFloor = run.floor - CHAPTERS[run.chapter].startFloor;
  const pool = ENCOUNTERS.filter(
    (e) => (e.chapter ?? 1) === run.chapter && e.tier === tier && (e.minFloor === undefined || localFloor >= e.minFloor) && (e.maxFloor === undefined || localFloor <= e.maxFloor),
  );
  const fresh = pool.filter((e) => !run.seenEncounters.includes(e.id));
  const node = run.currentNodeId ? run.map.nodes[run.currentNodeId] : undefined;
  const planned = node && plannedEncounter(run, node);
  const enc = planned ? (tier === 'boss' ? planned : variedEncounter(run, planned, pool, node!.id)) : pick(run.rng.combat, fresh.length ? fresh : pool);
  if (node) node.encounterId = enc.id;
  run.seenEncounters.push(enc.id);
  const res = createCombat(enc.id, enc.enemies, tier, run.deck, run.hp, run.maxHp, run.relics, run.rng.combat, run.uidCounter, run.character, encounterDifficulty(run.floor, tier, run.difficulty), run.gold);
  run.rng.combat.s = res.state.rng.s;
  run.combat = res.state;
  run.gold = res.state.gold;
  run.screen = 'combat';
  return run;
}

function applyCombatStep(input: RunState, step: StepResult): { run: RunState; events: CombatEvent[]; pending?: ExhaustChoiceRequest } {
  if (step.events.length === 0 && step.state === input.combat) return { run: input, events: [], pending: step.pending };
  const run = clone(input);
  run.combat = step.state;
  run.gold = step.state.gold;
  // 讨债战斗用独立随机流，不推进其他战斗的种子。
  if (run.loan?.stage !== 'fight') run.rng.combat.s = step.state.rng.s;
  run.hp = step.state.player.hp;
  return { run, events: step.events, pending: step.pending };
}

export function combatPlayCard(run: RunState, cardUid: string, targetId: string | null, replayUid?: string | PlayChoice) {
  if (!run.combat) return { run, events: [] as CombatEvent[], pending: undefined as ExhaustChoiceRequest | undefined };
  const step = playCard(run.combat, cardUid, targetId, replayUid);
  const out = applyCombatStep(run, step);
  if (out.events.length) {
    out.run.stats.cardsPlayed += step.events.filter(e => e.type === 'cardPlayed').length;
    out.run.stats.damageDealt += step.events.filter((e) => e.type === 'damage' && e.source === 'player').reduce((s, e) => s + (e.type === 'damage' ? e.amount : 0), 0);
  }
  return out;
}

export function combatEndTurn(run: RunState) {
  if (!run.combat) return { run, events: [] as CombatEvent[] };
  return applyCombatStep(run, endPlayerTurn(run.combat));
}

export function combatEnemyAct(run: RunState, enemyId: string) {
  if (!run.combat) return { run, events: [] as CombatEvent[] };
  return applyCombatStep(run, enemyAct(run.combat, enemyId));
}

export function combatStartTurn(run: RunState) {
  if (!run.combat) return { run, events: [] as CombatEvent[] };
  return applyCombatStep(run, startPlayerTurn(run.combat));
}

/** 战斗结束 → 奖励 / 死亡 / 通关 */
/** 基础金币按战斗类型固定区间；难度倍率仍生效，SL 不重掷。 */
export function combatGoldRange(_floor: number, tier: 'normal' | 'elite' | 'boss', level: DifficultyLevel = 'normal'): [number, number] {
  const [low, high] = tier === 'boss' ? [75, 75] : tier === 'elite' ? [20, 30] : [15, 20];
  const multiplier = difficultyPercent('gold', level) / 100;
  return [Math.round(low * multiplier), Math.round(high * multiplier)];
}

export function finishCombat(input: RunState): RunState {
  const cs = input.combat;
  if (!cs || cs.outcome === 'ongoing') return input;
  const run = clone(input);
  run.hp = cs.player.hp;
  run.gold = cs.gold;
  run.uidCounter = Math.max(run.uidCounter, cs.uidCounter);
  if (cs.outcome === 'lost') {
    run.screen = 'gameover';
    run.endMessage = `你在第 ${run.floor + 1} 层倒下，火种熄灭了。`;
    run.combat = null;
    return run;
  }
  const defeated = cs.enemies.filter(e => !e.flags.escaped);
  run.stats.enemiesKilled += defeated.length;
  if (run.loan?.stage === 'fight') return settleDebtVictory(run, cs.player.selfHpLost);
  if (cs.tier === 'elite' && defeated.some(e => ENEMIES[e.defId].tier === 'elite')) run.stats.elitesKilled += 1;
  run.stats.floorsCleared += 1;
  if (!defeated.length) {
    // 全部逃离没有击败奖励或战后遗物收益，仍可从地图 SL 重打本节点。
    run.combat = null; run.reward = null; run.screen = 'map';
    return run;
  }
  // 战斗中新增的牌（如诅咒）不会进入牌组——仅战斗内有效
  if (run.relics.includes('canteen')) run.hp = Math.min(run.maxHp, run.hp + T.canteenHeal);
  if (run.relics.includes('red_vial') && cs.player.selfHpLost > 0) run.hp = Math.min(run.maxHp, run.hp + Math.floor(cs.player.selfHpLost / 2));
  applyJourneyHealth(run, 'victory', cs.tier);
  const bonusGold = relicJourneyBonus(run, 'victory', 'gold', cs.tier);
  if (cs.tier === 'boss') {
    return chapterBossReward(run);
  }
  const gold = nextInt(run.rng.reward, ...combatGoldRange(run.floor, cs.tier, run.difficulty.gold)) + (run.relics.includes('coin_purse') ? 5 : 0) + bonusGold;
  // 旅途地图：胜利补充灯油，直接加上，奖励页只做展示。
  const oilBefore = run.lampOil ?? 0;
  if (isJourneyMap(run.map)) run.lampOil = Math.min(LAMP_OIL_MAX, oilBefore + VICTORY_OIL[cs.tier]);
  run.reward = {
    ...(isJourneyMap(run.map) ? { oil: (run.lampOil ?? 0) - oilBefore } : {}),
    gold,
    goldTaken: false,
    cards: generateCardChoices(run, cs.tier === 'elite' ? 'elite' : 'normal', 3),
    cardTaken: false,
    relic: cs.tier === 'elite' && defeated.some(e => ENEMIES[e.defId].tier === 'elite') ? pickRelic(run) : null,
    relicTaken: false,
  };
  run.combat = null;
  run.screen = 'reward';
  return recordCheckpoint(run);
}

/** 已完成第一章的胜利结算使用同一奖励流程，不重复计算战斗收益。 */
function chapterBossReward(run: RunState): RunState {
  const gold = nextInt(run.rng.reward, ...combatGoldRange(run.floor, 'boss', run.difficulty.gold)) + relicJourneyBonus(run, 'victory', 'gold', 'boss');
  if (run.chapter === FINAL_CHAPTER) return finalVictory(run, gold);
  run.combat = null;
  run.screen = 'reward';
  run.endMessage = null;
  run.reward = {
    gold, goldTaken: false,
    cards: generateCardChoices(run, 'boss', 3), cardTaken: false,
    relic: null, relicTaken: false,
    relicChoices: shuffle(run.rng.reward, CHAPTER_RELICS.filter(r => r.chapter === run.chapter && !run.relics.includes(r.id))).slice(0, 3).map(r => r.id),
    chapterComplete: run.chapter,
  };
  return recordCheckpoint(run);
}

function finalVictory(run: RunState, gold: number): RunState {
  run.gold += gold;
  run.combat = null;
  run.reward = null;
  run.screen = 'victory';
  run.endMessage = `无昼之主终于倒下。你走过灰烬古城、熔炉深城与星骸天穹，在余火终庭点亮了黎明。${TOTAL_FLOORS} 层旅程完成。首领金币已自动领取。`;
  return recordCheckpoint(run);
}

/** 旧版终章领奖直接收束；只补未领金币，保留已经领取的卡牌和遗物。 */
export function resumeFinalVictory(input: RunState): RunState {
  if (input.chapter !== FINAL_CHAPTER) return input;
  if (input.screen === 'victory') return finalVictory(clone(input), 0);
  if (input.screen !== 'reward' || input.reward?.chapterComplete !== FINAL_CHAPTER) return input;
  return finalVictory(clone(input), input.reward.goldTaken ? 0 : input.reward.gold);
}

/** v4/v5 的结局现在是第一章通关；保留现有牌组与统计，补上过章奖励。 */
export function resumeLegacyVictory(input: RunState): RunState {
  if (input.chapter !== 1 || input.screen !== 'victory') return input;
  return chapterBossReward(clone(input));
}

export function enterNextChapter(input: RunState): RunState {
  const next = nextChapter(input.chapter);
  if (input.screen !== 'chapter' || !next) return input;
  const run = clone(input);
  run.chapter = next;
  run.map = chapterMap(run.rng.map, next);
  run.lampOil = isJourneyMap(run.map) ? LAMP_OIL_MAX : undefined;
  run.currentNodeId = null;
  run.visited = [];
  run.floor = CHAPTERS[next].startFloor;
  run.hp = Math.min(run.maxHp, run.hp + Math.ceil(run.maxHp * CHAPTER_RECOVERY));
  run.combat = null;
  run.reward = null;
  run.shop = null;
  run.event = null;
  run.rest = null;
  run.campRefined = false;
  run.endMessage = null;
  run.screen = 'map';
  ensureEncounterPlan(run);
  // 新章独立回退点，不能通过 SL 反复领取过章恢复或返回上一章。
  return recordCheckpoint(run);
}

function pickRelic(run: RunState, rarity?: 'common' | 'uncommon' | 'rare'): string | null {
  const pool = relicPool(run.relics, run.character, rarity);
  if (!pool.length) return null;
  const weights = relicRarityWeights(run.floor, run.difficulty.relicRarity);
  const selected = rarity ?? weightedPick(run.rng.reward, (['common', 'uncommon', 'rare'] as const)
    .filter(tier => pool.some(r => r.rarity === tier)).map(item => ({ item, weight: weights[item] })));
  return pick(run.rng.reward, pool.filter(r => r.rarity === selected)).id;
}

/** 精英与随机事件先抽稀有度再抽遗物，不受各角色可用遗物数量影响。 */
export function relicRarityWeights(floor: number, level: DifficultyLevel = 'normal'): Record<'common' | 'uncommon' | 'rare', number> {
  const progress = Math.max(0, Math.min(1, floor / (TOTAL_FLOORS - 1)));
  const weights = { common: (60 - 40 * progress) * rarityBias('common', level), uncommon: (35 + 5 * progress) * rarityBias('uncommon', level), rare: (5 + 35 * progress) * rarityBias('rare', level) };
  const total = weights.common + weights.uncommon + weights.rare;
  return { common: weights.common / total * 100, uncommon: weights.uncommon / total * 100, rare: weights.rare / total * 100 };
}

export type CardRewardTier = 'normal' | 'elite' | 'shop' | 'boss';
/** 整局楼层从 0 开始，连续线性提升稀有度；首领始终为稀有牌。 */
export function cardRarityWeights(floor: number, tier: CardRewardTier, level: DifficultyLevel = 'normal'): Record<'common' | 'uncommon' | 'rare', number> {
  if (tier === 'boss') return { common: 0, uncommon: 0, rare: 100 };
  const progress = Math.max(0, Math.min(1, floor / (TOTAL_FLOORS - 1)));
  const [start, end] = tier === 'elite' ? [[60, 35, 5], [15, 40, 45]]
    : tier === 'shop' ? [[40, 42, 18], [20, 40, 40]] : [[70, 29, 1], [25, 45, 30]];
  const common = start[0] + (end[0] - start[0]) * progress;
  const rare = start[2] + (end[2] - start[2]) * progress;
  const weights = { common, uncommon: 100 - common - rare, rare };
  if (level === 'normal') return weights;
  for (const key of ['common', 'uncommon', 'rare'] as const) weights[key] *= rarityBias(key, level);
  const total = weights.common + weights.uncommon + weights.rare;
  for (const key of ['common', 'uncommon', 'rare'] as const) weights[key] = weights[key] / total * 100;
  return weights;
}

/** 战斗奖励每个牌位抽共享池的概率；牌组里已有足够多共享牌时提高。 */
export const SHARED_REWARD_CHANCE = 0.35;
export const SHARED_REWARD_CHANCE_INVESTED = 0.45;
/** 未指定牌名的卡牌事件沿用调整前的概率。 */
export const SHARED_EVENT_CHANCE = 0.25;
export const SHARED_EVENT_CHANCE_INVESTED = 0.35;
export const SHARED_INVESTED_AT = 3;

/** 只数会出现在奖励里的共享牌：打击、防御、引火等初始牌与诅咒不算。 */
export function sharedRewardChance(deck: CardInstance[], source: 'battle' | 'event' = 'battle'): number {
  const picked = deck.filter(c => {
    const d = CARDS[c.defId];
    return !!d && !d.owner && (d.rarity === 'common' || d.rarity === 'uncommon' || d.rarity === 'rare');
  }).length;
  const invested = picked >= SHARED_INVESTED_AT;
  if (source === 'event') return invested ? SHARED_EVENT_CHANCE_INVESTED : SHARED_EVENT_CHANCE;
  return invested ? SHARED_REWARD_CHANCE_INVESTED : SHARED_REWARD_CHANCE;
}

/** 先决定来源，再选具体牌；扩充通用卡池不会稀释角色专属牌的来源权重。固定消耗一次随机数。 */
function rewardOwnerPool(pool: CardDef[], character: CharacterId, rng: RngState, deck: CardInstance[], source: 'battle' | 'event' = 'battle'): CardDef[] {
  const shared = pool.filter(c => !c.owner), owned = pool.filter(c => c.owner === character);
  if (!shared.length) return owned;
  if (!owned.length) return shared;
  return chance(rng, sharedRewardChance(deck, source)) ? shared : owned;
}

/**
 * 从共享池抽具体牌时的权重：本角色的接口牌与共鸣牌更常出现。其他角色的接口牌不在池里（见 cardAvailableTo）。
 * 专属牌恒为 1；旅人暂不加权，全部为 1。
 */
export function sharedRewardWeight(card: CardDef, character: CharacterId): number {
  if (card.owner || character === 'traveler') return 1;
  return card.kindred || card.hook === character ? 1.5 : 1;
}

/** 与均匀抽取同样只消耗一次随机数；权重全为 1 时结果与原先的均匀抽取完全相同。 */
function pickRewardCard(rng: RngState, cards: CardDef[], character: CharacterId): CardDef {
  const weighted = cards.map(item => ({ item, weight: sharedRewardWeight(item, character) }));
  return weighted.every(w => w.weight === 1) ? pick(rng, cards) : weightedPick(rng, weighted);
}

export function generateCardChoices(run: RunState, tier: CardRewardTier, n: number): CardInstance[] {
  const weights = cardRarityWeights(run.floor, tier, run.difficulty.cardRarity);
  const chosen: string[] = [];
  let guard = 0;
  while (chosen.length < n && guard++ < 100) {
    const r = weightedPick(run.rng.reward, (['common', 'uncommon', 'rare'] as const).map((k) => ({ item: k, weight: weights[k] })));
    const pool = CARD_LIST.filter((c) => c.rarity === r && !chosen.includes(c.id) && (tier === 'boss' ? c.owner === run.character : cardAvailableTo(c, run.character)));
    if (!pool.length) continue;
    // 来源比例与共享池加权只用于普通和精英奖励；首领与商店沿用原规则。
    const battle = tier === 'normal' || tier === 'elite';
    const sourced = battle ? rewardOwnerPool(pool, run.character, run.rng.reward, run.deck) : pool;
    const choices = n === 3 && tier !== 'shop' ? distinctRewardPool(sourced, chosen.map(id => CARDS[id])) : sourced;
    chosen.push((battle ? pickRewardCard(run.rng.reward, choices, run.character) : pick(run.rng.reward, choices)).id);
  }
  return chosen.map((id) => makeCard(run, id));
}

// ---------- 奖励 ----------
export function rewardTakeGold(input: RunState): RunState {
  if (!input.reward || input.reward.goldTaken) return input;
  const run = clone(input);
  run.gold += run.reward!.gold;
  run.reward!.goldTaken = true;
  return run;
}
export function rewardTakeCard(input: RunState, cardUid: string): RunState {
  if (!input.reward || input.reward.cardTaken) return input;
  const card = input.reward.cards.find((c) => c.uid === cardUid);
  if (!card) return input;
  const run = clone(input);
  run.deck.push(card);
  run.reward!.cardTaken = true;
  return run;
}
export function rewardSkipCard(input: RunState): RunState {
  if (!input.reward || input.reward.cardTaken) return input;
  const run = clone(input);
  run.reward!.cardTaken = true;
  return run;
}
export function rewardTakeRelic(input: RunState, relicId?: string): RunState {
  if (!input.reward || input.reward.relicTaken) return input;
  const choices = input.reward.relicChoices;
  const selected = choices?.length ? relicId && choices.includes(relicId) ? relicId : null : input.reward.relic;
  if (!selected || !RELICS[selected] || (RELICS[selected].owner && RELICS[selected].owner !== input.character) || input.relics.includes(selected)) return input;
  const run = clone(input);
  addRelic(run, selected);
  run.reward!.relic = selected;
  run.reward!.relicTaken = true;
  return run;
}
export function rewardLeave(input: RunState): RunState {
  if (input.screen !== 'reward') return input;
  if (input.reward?.relicChoices?.length && !input.reward.relicTaken) return input;
  let run = ensureRewardCheckpoint(input);
  if (run.reward && !run.reward.goldTaken) run = rewardTakeGold(run);
  if (run.reward && run.reward.relic && !run.reward.relicTaken) run = rewardTakeRelic(run);
  run = clone(run);
  const completed = run.reward?.chapterComplete ?? (run.currentNodeId && run.map.nodes[run.currentNodeId]?.type === 'boss' ? run.chapter : null);
  const bossGold = run.reward?.gold ?? 0;
  run.reward = null;
  run.screen = completed === FINAL_CHAPTER ? 'victory' : completed ? 'chapter' : 'map';
  if (completed === FINAL_CHAPTER) run.endMessage = `无昼之主终于倒下。你走过灰烬古城、熔炉深城与星骸天穹，在余火终庭点亮了黎明。${TOTAL_FLOORS} 层旅程完成。首领战利品：${bossGold} 金币。`;
  return run;
}

export function addRelic(run: RunState, relicId: string) {
  const relic = RELICS[relicId];
  if (!relic || (relic.owner && relic.owner !== run.character) || run.relics.includes(relicId)) return;
  run.relics.push(relicId);
  if (relicId === 'blood_charm') {
    run.maxHp += 12;
    run.hp = Math.min(run.maxHp, run.hp + 12);
  }
  for (const rule of relic.journey ?? []) if (rule.trigger === 'obtain') {
    for (const effect of rule.effects) {
      if (effect.kind === 'maxHp') run.maxHp += effect.amount;
      if (effect.kind === 'heal') run.hp = Math.min(run.maxHp, run.hp + effect.amount);
      if (effect.kind === 'gold') run.gold += effect.amount;
    }
  }
}

// ---------- 商店 ----------
const BASE_CARD_PRICES: Record<Rarity, [number, number]> = { common: [45, 55], uncommon: [70, 80], rare: [120, 150], starter: [30, 30], curse: [0, 0], status: [0, 0] };
const BASE_RELIC_PRICES: Record<RelicRarity, [number, number]> = { common: [150, 180], uncommon: [200, 250], rare: [280, 300], starter: [0, 0] };
export function relicShopPriceRange(run: RunState, rarity: RelicRarity): [number, number] {
  const [low, high] = BASE_RELIC_PRICES[rarity];
  const mul = run.shop?.priceMultiplier ?? priceMul(run);
  return [Math.round(low * mul), Math.round(high * mul)];
}
export function cardShopPriceRange(run: RunState, rarity: Rarity): [number, number] {
  const [low, high] = BASE_CARD_PRICES[rarity];
  const mul = run.shop?.priceMultiplier ?? priceMul(run);
  return [Math.round(low * mul), Math.round(high * mul)];
}
function priceMul(run: RunState) {
  return run.relics.includes('merchant_scale') ? 0.75 : 1;
}

/** 两排五张：攻击、攻击、技能、技能、能力；通用、通用、随机、随机、随机。 */
export function generateShopCards(run: RunState): CardInstance[] {
  const tiers = ['common', 'uncommon', 'rare'] as const;
  const weights = cardRarityWeights(run.floor, 'shop', run.difficulty.cardRarity);
  const pool = CARD_LIST.filter(c => cardAvailableTo(c, run.character) && tiers.some(r => r === c.rarity));
  const rarities = Array.from({ length: 10 }, () => weightedPick(run.rng.reward, tiers.map(item => ({ item, weight: weights[item] }))));
  const powerTiers = tiers.filter(r => pool.some(c => c.type === 'power' && c.rarity === r));
  if (!powerTiers.includes(rarities[4])) {
    // 先交换已有稀有度位置，保持整店的随机稀有度配比；不把普通牌直接升级。
    const swaps = rarities.flatMap((r, i) => i !== 4 && powerTiers.includes(r) ? [i] : []);
    if (swaps.length) {
      const index = pick(run.rng.reward, swaps);
      [rarities[4], rarities[index]] = [rarities[index], rarities[4]];
    } else {
      // 极端全普通货架且该角色没有普通能力牌时，只为必需的能力位抽取可用档位。
      rarities[4] = weightedPick(run.rng.reward, powerTiers.map(item => ({ item, weight: weights[item] })));
    }
  }
  const types = ['attack', 'attack', 'skill', 'skill', 'power'] as const;
  const chosen: string[] = [];
  return rarities.map((rarity, i) => {
    const choices = pool.filter(c => c.rarity === rarity && !chosen.includes(c.id)
      && (i >= 5 || c.type === types[i]) && (i !== 5 && i !== 6 || !c.owner));
    const card = pick(run.rng.reward, choices);
    chosen.push(card.id);
    return makeCard(run, card.id);
  });
}

function generateShop(run: RunState): ShopState {
  const cards = generateShopCards(run);
  const special = SHOP_RELICS.filter(r => !run.relics.includes(r.id));
  const relicIds: string[] = special.length ? [pick(run.rng.shop, special).id] : [];
  for (let i = relicIds.length; i < 6; i++) {
    const pool = relicPool([...run.relics, ...relicIds], run.character);
    if (pool.length) relicIds.push(weightedPick(run.rng.shop, pool.map(r => ({ item: r.id, weight: rarityBias(r.rarity, run.difficulty.relicRarity) }))));
  }
  const mul = priceMul(run);
  return {
    priceMultiplier: mul,
    discounted: run.relics.includes('merchant_scale'),
    cards: cards.map((card) => ({
      card,
      price: Math.round(nextInt(run.rng.shop, ...BASE_CARD_PRICES[CARDS[card.defId].rarity]) * mul),
      sold: false,
    })),
    relics: relicIds.map((id) => ({
      relicId: id,
      price: Math.round(nextInt(run.rng.shop, ...BASE_RELIC_PRICES[RELICS[id].rarity]) * mul),
      sold: false,
    })),
    removePrice: Math.round((75 + 50 * (run.shopRemovals ?? 0)) * mul),
    removeUsed: false,
  };
}
export function shopBuyCard(input: RunState, index: number): RunState {
  const item = input.shop?.cards[index];
  if (!item || item.sold || input.gold < item.price) return input;
  const run = clone(input);
  run.gold -= item.price;
  run.shop!.cards[index].sold = true;
  run.deck.push(item.card);
  applyJourneyHealth(run, 'purchase');
  run.gold += relicJourneyBonus(run, 'purchase', 'gold');
  return run;
}
export function shopBuyRelic(input: RunState, index: number): RunState {
  const item = input.shop?.relics[index];
  if (!item || item.sold || input.gold < item.price || !RELICS[item.relicId] || !relicAvailableTo(RELICS[item.relicId], input.character) || input.relics.includes(item.relicId)) return input;
  const run = clone(input);
  run.gold -= item.price;
  run.shop!.relics[index].sold = true;
  // 先结算已持有的交易遗物，买入的遗物从下一笔交易开始生效。
  applyJourneyHealth(run, 'purchase');
  run.gold += relicJourneyBonus(run, 'purchase', 'gold');
  addRelic(run, item.relicId);
  return run;
}
export function shopRemoveCard(input: RunState, cardUid: string): RunState {
  const s = input.shop;
  if (input.screen !== 'shop' || !s || s.removeUsed || input.gold < s.removePrice) return input;
  if (!input.deck.some((c) => c.uid === cardUid)) return input;
  const run = clone(input);
  run.gold -= s.removePrice;
  run.shop!.removeUsed = true;
  run.shopRemovals = (run.shopRemovals ?? 0) + 1;
  run.deck = run.deck.filter((c) => c.uid !== cardUid);
  applyJourneyHealth(run, 'remove');
  run.gold += relicJourneyBonus(run, 'remove', 'gold');
  return run;
}
/** 旅途地图的商店出售灯油，可以反复购买直到装满。 */
export function shopOilPrice(run: RunState): number {
  return Math.round(SHOP_OIL_PRICE * (run.shop?.priceMultiplier ?? priceMul(run)));
}
export function canBuyOil(run: RunState): boolean {
  return run.screen === 'shop' && !!run.shop && isJourneyMap(run.map) && (run.lampOil ?? 0) < LAMP_OIL_MAX && run.gold >= shopOilPrice(run);
}
export function shopBuyOil(input: RunState): RunState {
  if (!canBuyOil(input)) return input;
  const run = clone(input);
  run.gold -= shopOilPrice(run);
  run.lampOil = Math.min(LAMP_OIL_MAX, (run.lampOil ?? 0) + SHOP_OIL_AMOUNT);
  return run;
}

// ---------- 商店借款 ----------
/** 终章商店不放贷；有未了结的借款时不能再借。 */
export function canBorrow(run: RunState): boolean {
  return run.screen === 'shop' && !!run.shop && run.chapter !== FINAL_CHAPTER && !run.loan?.outstanding;
}

export function shopBorrow(input: RunState): RunState {
  if (!canBorrow(input)) return input;
  const run = clone(input);
  run.gold += LOAN_AMOUNT;
  run.loan = { outstanding: true, settled: run.loan?.settled ?? 0 };
  return run;
}

function settleLoan(run: RunState) {
  run.loan = { outstanding: false, settled: (run.loan?.settled ?? 0) + 1 };
  run.screen = 'shop';
}

/** 归还后进店并更新回退点：不能回退改选，也不会重复扣款。 */
export function debtRepay(input: RunState): RunState {
  if (input.screen !== 'debt' || input.loan?.stage !== 'choice' || input.gold < LOAN_REPAY) return input;
  const run = clone(input);
  run.gold -= LOAN_REPAY;
  settleLoan(run);
  return recordCheckpoint(run);
}

/**
 * 讨债人的强度：以本章章末首领的倍率为底，章内每深入一层再按首领的逐层步长往上加。
 * 所以任何商店遇到的都不弱于章末首领的倍率，越靠后越强。
 */
export function debtCollectorDifficulty(run: Pick<RunState, 'chapter' | 'floor' | 'difficulty'>) {
  const chapter = CHAPTERS[run.chapter];
  const base = encounterDifficulty(chapter.startFloor + chapter.floors - 1, 'boss', run.difficulty);
  const start = encounterDifficulty(chapter.startFloor, 'boss', run.difficulty);
  const here = encounterDifficulty(Math.max(chapter.startFloor, run.floor), 'boss', run.difficulty);
  return {
    ...base,
    floor: here.floor,
    healthMultiplier: base.healthMultiplier + here.healthMultiplier - start.healthMultiplier,
    attackMultiplier: base.attackMultiplier + here.attackMultiplier - start.attackMultiplier,
    blockMultiplier: base.blockMultiplier + here.blockMultiplier - start.blockMultiplier,
  };
}

/** 迎战讨债人；按普通战斗结算遗物效果。 */
export function debtFight(input: RunState): RunState {
  if (input.screen !== 'debt' || input.loan?.stage !== 'choice') return input;
  const run = clone(input);
  const id = debtCollectorId(run.chapter);
  // 独立随机流：不读写 rng.combat，也不记入已遇到的遭遇，其他节点的结果不变。
  const rng = makeRng(run.seed, `debt:${run.loan!.settled}`);
  const res = createCombat(id, [id], 'normal', run.deck, run.hp, run.maxHp, run.relics, rng, run.uidCounter, run.character,
    debtCollectorDifficulty(run), run.gold);
  run.loan!.stage = 'fight';
  run.combat = res.state;
  run.gold = res.state.gold;
  run.screen = 'combat';
  // 回退点落在开战时：进行中可以重来，但不能退回去改成归还。
  return recordCheckpoint(run);
}

/** 讨债战胜利：没有金币、卡牌、遗物奖励；战后遗物效果按普通战斗结算，随后进入已生成的商店。 */
function settleDebtVictory(run: RunState, selfHpLost: number): RunState {
  if (run.relics.includes('canteen')) run.hp = Math.min(run.maxHp, run.hp + T.canteenHeal);
  if (run.relics.includes('red_vial') && selfHpLost > 0) run.hp = Math.min(run.maxHp, run.hp + Math.floor(selfHpLost / 2));
  applyJourneyHealth(run, 'victory', 'normal');
  run.gold += (run.relics.includes('coin_purse') ? 5 : 0) + relicJourneyBonus(run, 'victory', 'gold', 'normal');
  run.combat = null;
  settleLoan(run);
  return recordCheckpoint(run);
}

export function shopLeave(input: RunState): RunState {
  if (input.screen !== 'shop') return input;
  const run = clone(input);
  const node = run.currentNodeId ? run.map.nodes[run.currentNodeId] : undefined;
  if (isJourneyMap(run.map) && node && run.shop) node.shopState = clone(run.shop);
  run.shop = null;
  run.screen = 'map';
  return run;
}

// ---------- 营火 ----------
export function restHealAmount(run: RunState): number {
  return Math.min(run.maxHp + relicJourneyBonus(run, 'rest', 'maxHp') - run.hp, Math.floor(run.maxHp * 0.3) + (run.relics.includes('ration_pack') ? 5 : 0) + relicJourneyBonus(run, 'rest', 'heal'));
}

export function restUpgradeHealAmount(run: RunState): number {
  return Math.min(run.maxHp + relicJourneyBonus(run, 'upgrade', 'maxHp') - run.hp, (run.relics.includes('pilgrim_seal') ? 5 : 0) + relicJourneyBonus(run, 'upgrade', 'heal'));
}

export function restHeal(input: RunState): RunState {
  if (!input.rest || input.rest.used) return input;
  const run = clone(input);
  const heal = restHealAmount(run);
  run.maxHp += relicJourneyBonus(run, 'rest', 'maxHp');
  run.hp += heal;
  run.gold += relicJourneyBonus(run, 'rest', 'gold');
  run.rest!.used = true;
  return run;
}
export function restStartUpgrade(input: RunState): RunState {
  if (!input.rest || input.rest.used) return input;
  const run = clone(input);
  run.rest!.picking = true;
  return run;
}
export function restCancelUpgrade(input: RunState): RunState {
  if (!input.rest) return input;
  const run = clone(input);
  run.rest!.picking = false;
  return run;
}
export function restUpgrade(input: RunState, cardUid: string): RunState {
  if (!input.rest || input.rest.used) return input;
  const run = clone(input);
  const card = run.deck.find((c) => c.uid === cardUid);
  if (!card || card.upgraded || CARDS[card.defId].cost < 0) return input;
  card.upgraded = true;
  const heal = restUpgradeHealAmount(run);
  run.maxHp += relicJourneyBonus(run, 'upgrade', 'maxHp');
  run.hp += heal;
  run.gold += relicJourneyBonus(run, 'upgrade', 'gold');
  run.rest!.used = true;
  run.rest!.picking = false;
  return run;
}
export function restLeave(input: RunState): RunState {
  if (input.screen !== 'rest') return input;
  const run = clone(input);
  run.rest = null;
  run.screen = 'map';
  return run;
}

/** 精简只消耗营火行动，不触发描述为商店付费移除的遗物。 */
export function restRefine(input: RunState, cardUid: string): RunState {
  if (input.screen !== 'rest' || !input.rest || input.rest.used || input.campRefined || input.deck.length <= 1) return input;
  if (!input.deck.some(card => card.uid === cardUid)) return input;
  const run = clone(input);
  run.deck = run.deck.filter(card => card.uid !== cardUid);
  run.rest!.used = true;
  run.rest!.picking = false;
  run.campRefined = true;
  return run;
}

export function canUpgrade(card: CardInstance): boolean {
  return !card.upgraded && CARDS[card.defId].cost >= 0 && !['curse', 'status'].includes(CARDS[card.defId].type);
}

// ---------- 事件 ----------
/** 随机遗物事件有25%机会发现问号专属；池耗尽后回到常规池。 */
function pickEventRelic(run: RunState): string | null {
  const special = EVENT_RELICS.filter(r => !run.relics.includes(r.id) && relicAvailableTo(r, run.character));
  if (special.length && (!relicPool(run.relics, run.character).length || chance(run.rng.event, 0.25))) return pick(run.rng.event, special).id;
  return pickRelic(run);
}

function startEvent(run: RunState): RunState {
  const pool = EVENT_LIST.filter((e) => (e.chapter ?? 1) === run.chapter);
  // 先抽未见事件；耗尽后按出现次数轮换，且不连续遇到同一事件。
  const counts = new Map<string, number>();
  for (const id of run.usedEvents) counts.set(id, (counts.get(id) ?? 0) + 1);
  const last = run.usedEvents[run.usedEvents.length - 1];
  const candidates = pool.length > 1 ? pool.filter(e => e.id !== last) : pool;
  const least = Math.min(...candidates.map(e => counts.get(e.id) ?? 0));
  const ev = weightedPick(run.rng.event, candidates.filter(e => (counts.get(e.id) ?? 0) === least)
    .map(e => ({ item: e, weight: e.weight ?? 1 })));
  run.usedEvents.push(ev.id);
  run.event = { eventId: ev.id, resolvedText: null, pendingPick: null, done: false };
  run.screen = 'event';
  return run;
}

function eventOutcomes(outcomes: EventOutcome[]): EventOutcome[] {
  return outcomes.flatMap(o => o.kind === 'chance' ? [o, ...eventOutcomes(o.success), ...eventOutcomes(o.fail)] : [o]);
}

export function eventChoiceUnavailableReason(run: RunState, choiceId: string): string | null {
  const ev = run.event && EVENTS[run.event.eventId];
  const ch = ev?.choices.find(c => c.id === choiceId);
  if (!ch) return '选项不存在';
  if (ch.requireGold && run.gold < ch.requireGold) return `需要 ${ch.requireGold} 金币`;
  if (ch.requireHp && run.hp < ch.requireHp) return `至少需要 ${ch.requireHp} 点生命`;
  const outcomes = eventOutcomes(ch.outcomes);
  if (outcomes.some(o => o.kind === 'upgradeCard') && !run.deck.some(canUpgrade)) return '没有可升级的卡牌';
  if (outcomes.some(o => o.kind === 'removeCard') && !run.deck.length) return '没有可移除的卡牌';
  return null;
}

export function eventChoiceAvailable(run: RunState, choiceId: string): boolean {
  return eventChoiceUnavailableReason(run, choiceId) === null;
}

/** 专属奖励的替代规则在支付代价前告知玩家。 */
export function eventRelicChoiceNote(run: RunState, choiceId: string): string | null {
  const choice = run.event && EVENTS[run.event.eventId]?.choices.find(c => c.id === choiceId);
  const gifts = choice ? eventOutcomes(choice.outcomes).filter(o => o.kind === 'eventRelic') : [];
  if (!gifts.length) return null;
  if (EVENT_RELICS.every(r => run.relics.includes(r.id))) return '问号专属已集齐：该遗物奖励改为 50 金币。';
  if (gifts.some(o => o.relicId && run.relics.includes(o.relicId))) return '已拥有此遗物：改为随机一件未持有的问号专属遗物。';
  return null;
}

export interface EventRelicPreview { name: string; description: string; icon: string; probability: number }

/** 只读规则说明，不提前抽取随机结果，也不消耗事件或奖励随机流。 */
export function eventRelicPreviews(run: RunState, choiceId: string): EventRelicPreview[] {
  const choice = run.event && EVENTS[run.event.eventId]?.choices.find(c => c.id === choiceId);
  const previews: EventRelicPreview[] = [];
  const walk = (outcomes: EventOutcome[], probability = 1) => {
    for (const outcome of outcomes) {
      if (outcome.kind === 'chance') {
        walk(outcome.success, probability * outcome.p);
        walk(outcome.fail, probability * (1 - outcome.p));
      } else if (probability > 0 && (outcome.kind === 'relic' || outcome.kind === 'eventRelic')) {
        const eventPool = EVENT_RELICS.filter(r => !run.relics.includes(r.id) && relicAvailableTo(r, run.character));
        const specified = outcome.relicId ? RELICS[outcome.relicId] : undefined;
        const fixed = specified && !run.relics.includes(specified.id) && relicAvailableTo(specified, run.character)
          && (outcome.kind === 'relic' || eventPool.includes(specified)) ? specified : undefined;
        const pool = outcome.kind === 'eventRelic' ? eventPool : [...eventPool, ...relicPool(run.relics, run.character)];
        const known = fixed ?? (pool.length === 1 ? pool[0] : undefined);
        previews.push(known ? { name: known.name, description: known.description, icon: known.icon, probability }
          : pool.length ? { name: outcome.kind === 'eventRelic' ? '随机问号专属遗物' : '随机遗物', icon: '🎁', probability,
            description: outcome.kind === 'eventRelic' ? '从尚未持有的问号专属遗物中随机获得一件，具体效果在获得后揭晓。' : '从可获得的常规或问号专属遗物中随机获得一件，具体效果在获得后揭晓。' }
          : { name: '50 金币', icon: '🪙', probability, description: '可获得的遗物已集齐，此次遗物奖励改为 50 金币。' });
      }
    }
  };
  if (choice) walk(choice.outcomes);
  return previews;
}

export interface EventCursePreview {
  cardId: string;
  name: string;
  description: string;
  probability: number;
}

/** 只读实际分支，不抽取随机结果；说明与诅咒结算共用卡牌定义。 */
export function eventCursePreviews(run: RunState, choiceId: string): EventCursePreview[] {
  const choice = run.event && EVENTS[run.event.eventId]?.choices.find(c => c.id === choiceId);
  const previews: EventCursePreview[] = [];
  const walk = (outcomes: EventOutcome[], probability = 1) => {
    for (const outcome of outcomes) {
      if (probability <= 0) continue;
      if (outcome.kind === 'chance') {
        walk(outcome.success, probability * outcome.p);
        walk(outcome.fail, probability * (1 - outcome.p));
      } else if (outcome.kind === 'curse' || outcome.kind === 'card' && outcome.cardId && CARDS[outcome.cardId]?.type === 'curse') {
        const cardId = outcome.cardId!;
        const def = CARDS[cardId];
        if (!def || def.type !== 'curse') continue;
        const statusNotes = (def.handEndEffects ?? []).flatMap(e => e.kind === 'status' ? [STATUSES[e.status].description(e.amount)] : []);
        previews.push({ cardId, name: def.name, probability,
          description: [describeCard({ uid: 'curse-preview', defId: cardId, upgraded: false }, null), ...statusNotes].join(' ') });
      }
    }
  };
  if (choice) walk(choice.outcomes);
  return previews;
}

export function eventChoose(input: RunState, choiceId: string): RunState {
  if (!input.event || input.event.done || input.event.resolvedText !== null) return input;
  if (!eventChoiceAvailable(input, choiceId)) return input;
  const run = clone(input);
  const ev = EVENTS[run.event!.eventId];
  const ch = ev.choices.find((c) => c.id === choiceId)!;
  const texts: string[] = [];
  applyOutcomes(run, ch.outcomes, texts);
  run.event!.resolvedText = texts.length ? texts.join(' ') : '你转身离开。';
  if (!run.event!.pendingPick) run.event!.done = true;
  if (run.hp <= 0) {
    run.screen = 'gameover';
    run.endMessage = '你在一次草率的决定中失去了最后的火种。';
    run.event = null;
  }
  return run;
}

function applyOutcomes(run: RunState, outcomes: EventOutcome[], texts: string[]) {
  for (const o of outcomes) {
    switch (o.kind) {
      case 'hp':
        if (o.amount < 0) {
          run.hp = Math.max(0, run.hp + o.amount);
          texts.push(`失去 ${-o.amount} 点生命。`);
        } else {
          const before = run.hp;
          run.hp = Math.min(run.maxHp, run.hp + o.amount);
          texts.push(`回复 ${run.hp - before} 点生命。`);
        }
        break;
      case 'maxHp':
        run.maxHp = Math.max(1, run.maxHp + o.amount);
        run.hp = Math.min(run.hp, run.maxHp);
        texts.push(`最大生命 ${o.amount > 0 ? '+' : ''}${o.amount}。`);
        break;
      case 'gold':
        run.gold = Math.max(0, run.gold + o.amount);
        texts.push(o.amount >= 0 ? `获得 ${o.amount} 金币。` : `支付 ${-o.amount} 金币。`);
        break;
      case 'relic': {
        const id = o.relicId && RELICS[o.relicId] && relicAvailableTo(RELICS[o.relicId], run.character) && !run.relics.includes(o.relicId) ? o.relicId : pickEventRelic(run);
        if (id) {
          addRelic(run, id);
          texts.push(`获得遗物「${RELICS[id].name}」。`);
        } else {
          run.gold += 50;
          texts.push('没有可获得的遗物，改为获得 50 金币。');
        }
        break;
      }
      case 'eventRelic': {
        const pool = EVENT_RELICS.filter(r => !run.relics.includes(r.id) && relicAvailableTo(r, run.character));
        const relic = pool.find(r => r.id === o.relicId) ?? (pool.length ? pick(run.rng.event, pool) : null);
        if (relic) {
          addRelic(run, relic.id);
          texts.push(`获得问号专属遗物「${relic.name}」。`);
        } else {
          run.gold += 50;
          texts.push('问号专属遗物已全部获得，改为获得 50 金币。');
        }
        break;
      }
      case 'card': {
        let defId = o.cardId;
        if (!defId) {
          const weights = cardRarityWeights(run.floor, 'normal', run.difficulty.cardRarity);
          const rarity = o.rarity ?? weightedPick(run.rng.event, (['common', 'uncommon', 'rare'] as const).map(item => ({ item, weight: weights[item] })));
          const pool = CARD_LIST.filter(c => cardAvailableTo(c, run.character) && c.rarity === rarity);
          defId = pickRewardCard(run.rng.event, rewardOwnerPool(pool, run.character, run.rng.event, run.deck, 'event'), run.character).id;
        }
        run.deck.push(makeCard(run, defId));
        texts.push(`获得卡牌「${CARDS[defId].name}」。`);
        break;
      }
      case 'curse':
        run.deck.push(makeCard(run, o.cardId));
        texts.push(`「${CARDS[o.cardId].name}」混入了你的牌组。`);
        break;
      case 'removeCard':
        run.event!.pendingPick = 'remove';
        texts.push('选择一张要移除的牌。');
        break;
      case 'upgradeCard':
        run.event!.pendingPick = 'upgrade';
        texts.push('选择一张要升级的牌。');
        break;
      case 'chance': {
        const ok = chance(run.rng.event, o.p);
        texts.push(ok ? o.successText : o.failText);
        applyOutcomes(run, ok ? o.success : o.fail, texts);
        break;
      }
    }
  }
}

export function eventPickCard(input: RunState, cardUid: string): RunState {
  const ev = input.event;
  if (!ev || !ev.pendingPick) return input;
  const run = clone(input);
  const card = run.deck.find((c) => c.uid === cardUid);
  if (!card) return input;
  if (ev.pendingPick === 'remove') {
    run.deck = run.deck.filter((c) => c.uid !== cardUid);
    run.event!.resolvedText += ` 移除了「${CARDS[card.defId].name}」。`;
  } else {
    if (!canUpgrade(card)) return input;
    card.upgraded = true;
    run.event!.resolvedText += ` 升级了「${CARDS[card.defId].name}」。`;
  }
  run.event!.pendingPick = null;
  run.event!.done = true;
  return run;
}

export function eventLeave(input: RunState): RunState {
  if (input.screen !== 'event' || !input.event) return input;
  // 未做选择直接离开 = 选择“离开”
  const run = clone(input);
  run.event = null;
  run.screen = 'map';
  return run;
}

// ---------- 工具 ----------
export function sortedDeck(deck: CardInstance[]): CardInstance[] {
  const order: Record<string, number> = { attack: 0, skill: 1, power: 2, curse: 3, status: 4 };
  return deck.slice().sort((a, b) => {
      const da = CARDS[a.defId];
      const db = CARDS[b.defId];
      if (order[da.type] !== order[db.type]) return order[da.type] - order[db.type];
      if (da.cost !== db.cost) return da.cost - db.cost;
      return da.name.localeCompare(db.name, 'zh');
    });
}

export function enemyName(defId: string): string {
  return ENEMIES[defId]?.name ?? defId;
}

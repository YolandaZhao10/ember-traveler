import type { RngState } from './rng';

// ---------- 卡牌 ----------
export type CardType = 'attack' | 'skill' | 'power' | 'curse' | 'status';
export type Rarity = 'starter' | 'common' | 'uncommon' | 'rare' | 'curse' | 'status';
export type Archetype = 'basic' | 'combo' | 'bulwark' | 'ember' | 'cinder' | 'ash' | 'blood' | 'might' | 'echo' | 'focus' | 'curse' | 'status';
export type CharacterId = 'traveler' | 'picker' | 'oathbound' | 'scholar';
export type ChapterId = 1 | 2 | 3 | 4;
/** 百分比；字符串只用于兼容旧存档/规则调用。新界面与存档统一使用 50–200。 */
export type DifficultyLevel = number | 'low' | 'normal' | 'high';
export interface RunDifficulty {
  enemyHealth: DifficultyLevel;
  enemyIntent: DifficultyLevel;
  bossHealth: DifficultyLevel;
  bossIntent: DifficultyLevel;
  gold: DifficultyLevel;
  relicRarity: DifficultyLevel;
  cardRarity: DifficultyLevel;
}
export type TargetMode = 'enemy' | 'all_enemies' | 'self' | 'none';

export type StatusId =
  | 'strength'
  | 'dexterity'
  | 'weak'
  | 'vulnerable'
  | 'frail'
  | 'thorns'
  | 'tempThorns'
  | 'freeIgnite'
  | 'burn'
  | 'metallicize'
  | 'barricade'
  | 'ritual'
  | 'emberHeart'
  | 'flameAura'
  | 'tempo'
  | 'crescendo'
  | 'forge'
  | 'enrage'
  | 'vengeance'
  | 'regen'
  | 'ashFeast'
  | 'kindling'
  | 'pyre'
  | 'everburn'
  | 'strengthDown'
  | 'bloodRage'
  | 'bloodArmor'
  | 'sanguine'
  | 'demonHeart'
  | 'echo'
  | 'resonance'
  | 'mirror'
  | 'energyNext'
  | 'study'
  | 'comboFlow'
  | 'guardReserve'
  | 'guardOnce'
  | 'ashInsight'
  | 'bloodDraw'
  | 'chargeMaster'
  | 'spentEmberDraw'
  | 'bloodOath' | 'recoveryArmor' | 'temperedMight' | 'furyWard'
  | 'vanguardCycle' | 'patientGuard' | 'drawNext'
  | 'emberConduit' | 'ashRecall' | 'burningRelay' | 'sparkCrown'
  | 'chargedEcho' | 'repriseStudy' | 'retainedWard' | 'emberBastion'
  | 'arcaneWard' | 'emberOath' | 'kindredVow'
  | 'blockNext' | 'barricadeOnce' | 'comboBlock' | 'emberDraw' | 'emberEngine';

export type Condition =
  | { kind: 'strengthAtLeast'; value: number }
  | { kind: 'emberAtLeast'; value: number }
  | { kind: 'attacksThisTurnAtLeast'; value: number }
  | { kind: 'cardsThisTurnAtLeast'; value: number }
  | { kind: 'hasBlock' }
  | { kind: 'targetBurning' }
  | { kind: 'lostHpThisTurn' }
  | { kind: 'charged'; value: number }
  | { kind: 'exhaustedThisTurn' }
  | { kind: 'hasEcho' }
  /** 本回合招牌动作计数达到 value；具体动作由角色定义 */
  | { kind: 'signatureThisTurnAtLeast'; value: number };

export type Effect =
  | { kind: 'damage'; amount: number; times?: number; aoe?: boolean; strengthMult?: number; lifesteal?: boolean; lifestealCap?: number; perHandCard?: number; perExhaustedCard?: number; exhaustBonusMax?: number; /** 本回合每次招牌动作计数的加伤及其上限 */ perSignature?: number; signatureMax?: number }
  | { kind: 'damagePerHpLost'; mult: number }
  | { kind: 'loseHp'; amount: number }
  | { kind: 'takeDamage'; amount: number }
  | { kind: 'tempStrength'; amount: number }
  | { kind: 'doubleEmber'; max?: number }
  /** choose：由玩家在手牌里选择要弃置的牌，规则同 exhaustHand 的 choose；缺省为随机。 */
  | { kind: 'discardRandom'; count: number | 'all'; choose?: true }
  /** 缺省清除虚弱、易伤、脆弱与燃烧；scope 为 all 时清除自身的全部状态，增益与能力也一并清除。 */
  | { kind: 'clearDebuffs'; scope?: 'all' }
  | { kind: 'removeBlock' }
  | { kind: 'damageByBlock'; bonus?: number; aoe?: boolean; mult?: number; consume?: boolean }
  | { kind: 'damagePerAttack'; amount: number }
  | { kind: 'damagePerEmber'; amount: number; per?: number }
  | { kind: 'block'; amount: number }
  | { kind: 'blockPerBurn'; amount: number; max?: number }
  | { kind: 'blockPerHand'; amount: number; max: number }
  | { kind: 'consumeVulnerable'; damagePer: number; aoe?: boolean }
  | { kind: 'draw'; amount: number }
  /** to 为 exhaust 时选中的牌被消耗并触发消耗联动；optional：没有可选的牌时仍可打出，只是不移动任何牌。 */
  | { kind: 'moveCard'; from: 'draw' | 'discard' | 'exhaust'; to: 'hand' | 'draw' | 'discard' | 'exhaust'; filter?: 'attack' | 'skill' | 'action' | 'exhaust'; sample?: number; optional?: true }
  | { kind: 'retainHand' }
  | { kind: 'convertResource'; resource: 'attacks' | 'block' | 'exhausts' | 'burn' | 'healing' | 'tempStrength' | 'echoes' | 'charge' | 'ember'; per: number; /** 单次兑换的上限；缺省表示没有上限。 */ max?: number; reward: 'draw' | 'energy'; /** 仅余烬与燃烧：把来源全部消耗，不足一份的余数也一并消耗。 */ consumeAll?: true }
  | { kind: 'chargeHand'; amount: number }
  | { kind: 'energy'; amount: number }
  | { kind: 'gainEmber'; amount: number; /** 本回合每次招牌动作计数额外获得的余烬及其上限 */ perSignature?: number; signatureMax?: number }
  | { kind: 'emberBurst'; damagePer?: number; blockPer?: number; aoe?: boolean; /** 不随余烬变化的基础伤害，与每点余烬加成合并为一次命中 */ base?: number }
  /** plain 只影响卡面写法：蓄能写成「下回合获得 N 点余烬」。 */
  | { kind: 'status'; status: StatusId; amount: number; target: 'target' | 'all' | 'self'; plain?: true }
  | { kind: 'heal'; amount: number }
  /** choose：由玩家在手牌里选择要消耗的牌（必须选满，手牌不足时选完为止）；缺省为随机。 */
  | { kind: 'exhaustHand'; count: number | 'all'; /** junk 为诅咒牌和状态牌 */ filter?: 'curse' | 'junk'; damagePerCard?: number; energyPerCard?: number; choose?: true }
  | { kind: 'damagePerBurn'; amount: number; aoe?: boolean }
  | { kind: 'reapplyBurn' }
  | { kind: 'spreadBurn' }
  /** max 缺省表示没有上限；energyPer：每消耗这么多层燃烧另得 1 点余烬。 */
  | { kind: 'burnToEmber'; amount: number; max?: number; energyPer?: number }
  /** 立即结算一次燃烧伤害（与敌人回合开始时的结算相同）；relay：因此死亡的敌人把剩余燃烧施加给其他所有敌人。 */
  | { kind: 'burnTick'; aoe?: boolean; relay?: boolean }
  | { kind: 'consumeBurn'; damagePer: number }
  | { kind: 'consumeTempStrength'; base: number; damagePer: number }
  | { kind: 'doubleStatus'; status: StatusId; target?: 'self' }
  | { kind: 'replayDiscard' }
  /** to 缺省回到手牌；draw 表示放入抽牌堆的随机位置。 */
  | { kind: 'returnExhausted'; count: number; selection?: 'highestCost'; to?: 'draw' }
  /** else 在条件不满足时结算；oncePerTurn 为回合内计数键：then 每回合只生效一次，之后改走 else */
  | { kind: 'conditional'; cond: Condition; then: Effect[]; else?: Effect[]; oncePerTurn?: string };

export interface CardDef {
  id: string;
  name: string;
  type: CardType;
  rarity: Rarity;
  archetype: Archetype;
  /** 专属角色；省略表示所有角色可用 */
  owner?: CharacterId;
  /** 仅共享牌：接口角色。只有这名角色能从奖励、商店、事件随机拿到，且更常出现。 */
  hook?: CharacterId;
  cost: number;
  target: TargetMode;
  effects: Effect[];
  /** 回合结束时仍在手中的诅咒或状态牌，在减益递减后触发。 */
  handEndEffects?: Effect[];
  exhaust?: boolean;
  /** 回合结束时仍在手中则自动消耗，优先于保留。 */
  ethereal?: boolean;
  /** 回合结束时保留在手牌 */
  retain?: boolean;
  /** 条件保留：回合结束时余烬不少于这个数才保留。 */
  retainAtEmber?: number;
  /** 每保留一回合，伤害 / 格挡 / 获得的余烬增加；max 为低于全局上限的单牌蓄力上限；uncapped 表示不设上限 */
  charge?: { damage?: number; block?: number; ember?: number; max?: number; uncapped?: true };
  requireEmber?: number;
  /** 只影响卡面：效果里已写明消耗余烬时，不再重复「需要 N 点余烬」。 */
  hideRequireText?: true;
  /** 共鸣牌：效果按当前角色的招牌动作计数结算，奖励加权时一并提高 */
  kindred?: boolean;
  /** 余烬不足 requireEmber 时仍可打出：改为失去这么多生命，并跳过本次余烬消耗。 */
  hpFallback?: number;
  flavor?: string;
  upgrade: {
    name?: string;
    cost?: number;
    effects?: Effect[];
    exhaust?: boolean;
    requireEmber?: number;
  };
}

export interface CardInstance {
  uid: string;
  defId: string;
  upgraded: boolean;
  /** 蓄力层数（保留回合数），仅战斗内有效 */
  bonus?: number;
}

// ---------- 状态 / 实体 ----------
export interface StatusDef {
  id: StatusId;
  name: string;
  kind: 'buff' | 'debuff' | 'power';
  /** 持续类：拥有者回合结束时 -1 */
  decays?: boolean;
  description: (amount: number) => string;
}

export type Statuses = Partial<Record<StatusId, number>>;

export interface Entity {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  block: number;
  statuses: Statuses;
}

// ---------- 敌人 ----------
export type Intent =
  | { kind: 'attack'; amount: number; times: number; piercing?: boolean }
  | { kind: 'attack_debuff'; amount: number; times: number; piercing?: boolean }
  | { kind: 'defend' }
  | { kind: 'buff' }
  | { kind: 'debuff' }
  | { kind: 'special' }
  | { kind: 'escape' }
  | { kind: 'defend_buff' }
  | { kind: 'defend_debuff' };

export type EnemyAction =
  | { kind: 'attack'; amount: number; times?: number; piercing?: boolean }
  | { kind: 'block'; amount: number }
  | { kind: 'status'; status: StatusId; amount: number; target: 'player' | 'self' | 'allies' }
  | { kind: 'heal'; amount: number }
  | { kind: 'healWeakest'; amount: number }
  | { kind: 'escape' }
  | { kind: 'loseHp'; amount: number }
  | { kind: 'stealGold'; amount: number }
  | { kind: 'addCardToDiscard'; cardId: string; count: number }
  | { kind: 'addCardToDraw'; cardId: string; count: number }
  | { kind: 'clearDebuffs'; keepBurnRatio?: number };

export interface EnemyMove {
  id: string;
  name: string;
  intent: Intent['kind'];
  actions: EnemyAction[];
  /** 高难度的完整替代行动，固定出招顺序不变。 */
  hardActions?: EnemyAction[];
}

export interface EnemyState extends Entity {
  defId: string;
  /** 本场对该敌人实际施加过的燃烧总层数，消退/消耗不扣除。 */
  burnApplied: number;
  moveId: string | null;
  moveHistory: string[];
  turn: number;
  phase: number;
  flags: Record<string, number>;
  /** 从本次玩家回合开始到下次开始，所有来源共用的实际生命损失额度。 */
  damageGuard?: { limit: number; lost: number };
}

export interface EnemyAiContext {
  enemy: EnemyState;
  allies: EnemyState[];
  player: Entity;
  rng: RngState;
}

export interface EnemyDef {
  id: string;
  name: string;
  hp: [number, number];
  /** 挑战难度（复合招式启用时）改用的基础生命区间；不填则与 hp 相同。 */
  hardHp?: [number, number];
  tier: 'normal' | 'elite' | 'boss';
  sprite: string;
  /** 每回合最多失去最大生命的比例；战斗创建时向上取整并固定额度。 */
  maxHpLossPerTurn?: number;
  moves: EnemyMove[];
  /** 选择下一步行动 */
  chooseMove: (ctx: EnemyAiContext) => string;
  /** 战斗开始 / 受伤 / 盟友死亡等钩子 */
  onCombatStart?: (ctx: EnemyAiContext) => EnemyAction[];
  onAllyDeath?: (ctx: EnemyAiContext) => EnemyAction[];
  /** 自身死亡时执行（可对玩家施加状态 / 伤害） */
  onDeath?: EnemyAction[];
  /** 阶段切换：返回新阶段编号（否则 null） */
  checkPhase?: (enemy: EnemyState) => number | null;
  description: string;
}

export interface EncounterDef {
  id: string;
  enemies: string[];
  tier: 'normal' | 'elite' | 'boss';
  /** 省略表示第一章；层数范围均为章内 0–19。 */
  chapter?: ChapterId;
  minFloor?: number;
  maxFloor?: number;
}

// ---------- 遗物 ----------
export type RelicRarity = 'starter' | 'common' | 'uncommon' | 'rare';
export type RelicCombatTrigger = 'turnStart' | 'turnEnd' | 'cardPlayed' | 'attackPlayed' | 'skillPlayed' | 'powerPlayed' | 'exhaust' | 'selfHpLoss' | 'echo' | 'enemyKilled';
export type RelicCondition =
  | { kind: 'hpBelowHalf' | 'retainedHand' | 'burningEnemy' }
  | { kind: 'emberAtLeast' | 'blockAtLeast' | 'attacksAtLeast' | 'skillsAtLeast' | 'cardsAtMost' | 'exhaustedAtLeast' | 'handAtLeast' | 'energyAtLeast' | 'hpLostAtLeast'; value: number };
export type RelicCombatEffect =
  | { kind: 'block' | 'draw' | 'energy' | 'ember' | 'heal' | 'damageAll' | 'damageLowest' | 'charge'; amount: number }
  | { kind: 'status'; status: StatusId; amount: number }
  | { kind: 'enemyStatus'; status: StatusId; amount: number; target: 'all' | 'lowest' }
  | { kind: 'cleanse'; status: 'burn' | 'weak' | 'vulnerable' | 'frail'; amount: number };
export interface RelicCombatRule {
  trigger: RelicCombatTrigger;
  /** 指定战斗回合数，或本回合事件第几次；每 N 次与指定次数互斥。 */
  nth?: number;
  every?: number;
  when?: RelicCondition[];
  effects: RelicCombatEffect[];
}
export interface RelicJourneyRule {
  trigger: 'obtain' | 'victory' | 'rest' | 'upgrade' | 'purchase' | 'remove';
  tier?: 'normal' | 'elite' | 'boss';
  effects: { kind: 'heal' | 'gold' | 'maxHp'; amount: number }[];
}
export interface RelicDef {
  id: string;
  name: string;
  rarity: RelicRarity;
  icon: string;
  description: string;
  archetype?: Archetype;
  /** 真正的角色专属遗物，只能由对应角色获得。 */
  owner?: CharacterId;
  combat?: RelicCombatRule[];
  journey?: RelicJourneyRule[];
  /** 章节首领独立三选一池，不进入普通掉落和商店。 */
  chapter?: ChapterId;
  /** 独立获取渠道，不进入常规遗物池。 */
  source?: 'event' | 'shop';
}

// ---------- 事件 ----------
export type EventOutcome =
  | { kind: 'hp'; amount: number }
  | { kind: 'maxHp'; amount: number }
  | { kind: 'gold'; amount: number }
  | { kind: 'relic'; relicId?: string }
  | { kind: 'eventRelic'; relicId?: string }
  | { kind: 'card'; cardId?: string; rarity?: Rarity }
  | { kind: 'curse'; cardId: string }
  | { kind: 'removeCard' }
  | { kind: 'upgradeCard' }
  | { kind: 'chance'; p: number; success: EventOutcome[]; fail: EventOutcome[]; successText: string; failText: string };

export interface EventChoice {
  id: string;
  label: string;
  detail: string;
  outcomes: EventOutcome[];
  requireGold?: number;
  requireHp?: number;
}

export interface EventDef {
  id: string;
  chapter?: ChapterId;
  /** 同等出现次数的候选之间使用的相对权重，缺省为1。 */
  weight?: number;
  title: string;
  text: string;
  icon: string;
  choices: EventChoice[];
}

// ---------- 战斗 ----------
export type Pile = 'draw' | 'hand' | 'discard' | 'exhaust';
export interface PowerInstance {
  status: 'tempo' | 'flameAura' | 'mirror' | 'emberEngine';
  amount: number;
  /** 余音跨回合累计出牌数；镜像为本回合是否已触发；薪火不绝为跨回合累计获得的余烬。 */
  progress: number;
}

export interface PlayerCombat extends Entity {
  powerInstances?: PowerInstance[];
  /** 唯一的战斗资源：打牌的费用、点燃与余烬类效果都用它。能量已并入余烬，原「能量」效果一律获得余烬。 */
  ember: number;
  draw: CardInstance[];
  hand: CardInstance[];
  discard: CardInstance[];
  exhaust: CardInstance[];
  cardsPlayedThisTurn: number;
  attacksPlayedThisTurn: number;
  skillsPlayedThisTurn: number;
  blockGainedThisTurn: number;
  hpLostThisTurn: number;
  selfHpLost: number;
  /** 每回合遗物触发标记 */
  turnFlags: Record<string, number>;
}

export type CombatEvent =
  | { type: 'cardPlayed'; uid: string; name: string }
  | { type: 'cardRemoved'; card: CardInstance; destination: 'exhaust' | 'discard'; random: boolean }
  | { type: 'damage'; targetId: string; amount: number; blocked: number; prevented?: number; source: 'player' | 'enemy' | 'thorns' | 'burn' | 'aura' }
  | { type: 'block'; targetId: string; amount: number }
  | { type: 'status'; targetId: string; status: StatusId; amount: number }
  | { type: 'heal'; targetId: string; amount: number }
  | { type: 'ember'; amount: number; total: number }
  | { type: 'draw'; count: number }
  | { type: 'shuffle' }
  | { type: 'death'; targetId: string }
  | { type: 'enemyMove'; enemyId: string; moveName: string }
  | { type: 'relic'; relicId: string }
  | { type: 'phase'; enemyId: string; phase: number }
  | { type: 'log'; text: string };

export interface CombatDifficulty {
  complexIntents?: boolean;
  floor: number;
  healthMultiplier: number;
  attackMultiplier: number;
  blockMultiplier: number;
}

export interface CombatState {
  /** 当前可用金币；偷窃立即扣除，击杀对应敌人时返还。 */
  gold: number;
  /** 旧存档中的当前战斗可不带强化；新遭遇按楼层固定强化。 */
  difficulty?: CombatDifficulty;
  encounterId: string;
  tier: 'normal' | 'elite' | 'boss';
  player: PlayerCombat;
  enemies: EnemyState[];
  turn: number;
  phase: 'player' | 'enemy' | 'ended';
  outcome: 'ongoing' | 'won' | 'lost';
  log: string[];
  rng: RngState;
  relics: string[];
  uidCounter: number;
  character: CharacterId;
}

// ---------- 地图 ----------
export type NodeType = 'combat' | 'elite' | 'event' | 'shop' | 'rest' | 'boss';
export type MysteryType = 'event' | 'combat' | 'shop';
export interface MapNode {
  id: string;
  row: number;
  col: number;
  type: NodeType;
  next: string[];
  /** 开章时固定，地图预览与实际进入使用同一个敌组。 */
  encounterId?: string;
  /** 问号进入后揭示并固定；未访问节点不提前显示内容。 */
  mysteryType?: MysteryType;
  /** 旅途地图：地点在区域图上的位置，0–1 归一化（x 向右、y 向下）。 */
  x?: number;
  y?: number;
  /** 旅途地图：商店首次进入后保存货架，回头再来仍是同一家店。 */
  shopState?: ShopState;
}
export interface GameMap {
  /** journey：可以沿路往返的区域图，next 为双向相邻地点；缺省为旧的逐层路线图。 */
  kind?: 'journey';
  rows: number;
  cols: number;
  nodes: Record<string, MapNode>;
  /** 旅途地图：入口营地相邻的地点，即开章后第一步可去的地方。 */
  startIds: string[];
  bossId: string;
  /** 旅途地图：入口营地。开章时站在这里（currentNodeId 为 null），视为已探索。 */
  entryId?: string;
}

// ---------- 局内状态 ----------
export type Screen =
  | 'title'
  | 'map'
  | 'combat'
  | 'reward'
  | 'event'
  | 'shop'
  /** 进店前了结借款：二选一，或金币不足时的迎战提示。 */
  | 'debt'
  | 'rest'
  | 'chapter'
  | 'gameover'
  | 'victory';

export interface RewardState {
  gold: number;
  goldTaken: boolean;
  cards: CardInstance[];
  cardTaken: boolean;
  relic: string | null;
  relicTaken: boolean;
  relicChoices?: string[];
  chapterComplete?: ChapterId;
  /** 旅途地图：战斗胜利已自动补充的灯油，仅用于奖励页展示。 */
  oil?: number;
}

export interface ShopItemCard {
  card: CardInstance;
  price: number;
  sold: boolean;
}
export interface ShopItemRelic {
  relicId: string;
  price: number;
  sold: boolean;
}
export interface ShopState {
  /** 进店时固定；旧存档货架没有这些字段，仍保留原标价。 */
  priceMultiplier?: number;
  discounted?: boolean;
  cards: ShopItemCard[];
  relics: ShopItemRelic[];
  removePrice: number;
  removeUsed: boolean;
}

export interface EventState {
  eventId: string;
  resolvedText: string | null;
  pendingPick: 'remove' | 'upgrade' | null;
  done: boolean;
}

export interface RestState {
  used: boolean;
  picking: boolean;
}

export interface RunStats {
  floorsCleared: number;
  enemiesKilled: number;
  cardsPlayed: number;
  damageDealt: number;
  elitesKilled: number;
}

export interface RunState {
  version: number;
  /** 与随机种子无关的本局记录标识，刷新、跨章与 SL 均保留。 */
  recordId?: string;
  /** 前台游玩累计毫秒；SL 不回退，首页、后台与结算暂停。 */
  elapsedMs: number;
  difficulty: RunDifficulty;
  /** 当前节点或战后奖励阶段开始时的完整状态，不递归保存历史回退点。 */
  checkpoint: Omit<RunState, 'checkpoint'> | null;
  seed: string;
  character: CharacterId;
  rng: {
    map: RngState;
    reward: RngState;
    combat: RngState;
    event: RngState;
    shop: RngState;
  };
  screen: Screen;
  chapter: ChapterId;
  map: GameMap;
  currentNodeId: string | null;
  visited: string[];
  /** 整局层数，从 0 开始；前三章各 20 层，终章 5 层。 */
  floor: number;
  hp: number;
  maxHp: number;
  gold: number;
  deck: CardInstance[];
  /** 本局商店成功付费删牌次数，跨章节累计；营火和事件删牌不计入。 */
  shopRemovals: number;
  relics: string[];
  combat: CombatState | null;
  reward: RewardState | null;
  shop: ShopState | null;
  event: EventState | null;
  rest: RestState | null;
  /** 旅途地图的灯油：每走一段路减 1，耗尽后走路失去生命；营火首次点燃时补满。旧地图不使用。 */
  lampOil?: number;
  /** 每章可用一次营火精简；与休息、锻造共用本次营火行动。 */
  campRefined?: boolean;
  /** 商店借款。缺省表示从未借过；stage 仅在进店了结期间存在（choice：等待选择，fight：讨债战斗中）。 */
  loan?: { outstanding: boolean; settled: number; stage?: 'choice' | 'fight' };
  usedEvents: string[];
  seenEncounters: string[];
  stats: RunStats;
  uidCounter: number;
  endMessage: string | null;
}

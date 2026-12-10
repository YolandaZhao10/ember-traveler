import { JourneyClock, journeyClockRunning } from './journeyClock';
import { setArtStylePreference } from './art';
import { useSyncExternalStore } from 'react';
import { randomSeedString } from '../engine/rng';
import * as R from '../engine/run';
import { clearSave, loadRun, loadSettings, saveRun, saveSettings, visualPreferences, type VisualPreferences, type Settings } from '../engine/save';
import type { CardInstance, CharacterId, CombatEvent, RunDifficulty, RunState, StatusId } from '../engine/types';
import { setSoundEnabled, sfx } from './sound';
import { STATUSES } from '../data/statuses';
import { canIgniteCard, canPlayCard, needsDiscardReplay, type ExhaustChoiceRequest, type PlayChoice } from '../engine/combat';
import { cardTransferChoices, cardTransferEffect } from '../engine/cardTransfer';
import { viewCard } from '../engine/cards';
import { impactCues, type ImpactItem } from './combatFx';
import { cardExitCues, type CardExitItem } from './cardExitFx';
import { ensureRecordId, recordJourney } from '../engine/history';

export interface FxItem {
  id: number;
  targetId: string;
  text: string;
  kind: 'damage' | 'block' | 'heal' | 'status' | 'ember' | 'miss';
  delayMs?: number;
}

export type Overlay =
  | { kind: 'cardTransfer'; cardUid: string }
  | { kind: 'exhaustChoice'; cardUid: string; targetId: string | null; replayUid?: string; exhaust: string[][]; request: ExhaustChoiceRequest }
  | { kind: 'replay'; cardUid: string }
  | { kind: 'history' }
  | { kind: 'help' }
  | { kind: 'relicCatalog' }
  | { kind: 'catalog'; character?: CharacterId }
  | { kind: 'pile'; pile: 'deck' | 'draw' | 'discard' | 'exhaust' }
  | { kind: 'card'; card: CardInstance; inCombat: boolean }
  | { kind: 'status'; status: StatusId; amount: number; ownerName: string; detail?: string }
  | { kind: 'ember' }
  | { kind: 'relic'; relicId: string }
  | { kind: 'loan'; settled: boolean }
  | { kind: 'log' }
  | { kind: 'map' }
  | { kind: 'enemy'; enemyId: string }
  | { kind: 'pick'; title: string; filter: (c: CardInstance) => boolean; onPick: (uid: string) => void; onCancel?: () => void; previewUpgrade?: boolean; previewRemove?: boolean }
  | { kind: 'upgrade'; card: CardInstance; onConfirm: () => void; onBack: () => void }
  | { kind: 'remove'; card: CardInstance; onConfirm: () => void; onBack: () => void }
  | { kind: 'confirm'; title: string; text: string; onYes: () => void }
  | { kind: 'menu'; character?: CharacterId };

export interface UIState {
  run: RunState | null;
  showTitle: boolean;
  hasSave: boolean;
  busy: boolean;
  selectedCard: string | null;
  /** 点燃开关：打开后下一张可点燃的牌以点燃方式打出，打出后自动关闭。 */
  igniteArmed: boolean;
  fx: FxItem[];
  impacts: ImpactItem[];
  cardExits: CardExitItem[];
  playing: string | null;
  attacking: string | null;
  overlay: Overlay | null;
  toast: string | null;
  banner: string | null;
  settings: Settings;
  lastEvents: CombatEvent[];
}

let state: UIState = {
  run: null,
  showTitle: true,
  hasSave: false,
  busy: false,
  selectedCard: null,
  igniteArmed: false,
  fx: [],
  impacts: [],
  cardExits: [],
  playing: null,
  attacking: null,
  overlay: null,
  toast: null,
  banner: null,
  settings: loadSettings(),
  lastEvents: [],
};
setSoundEnabled(state.settings.sound);
setArtStylePreference(visualPreferences(state.settings));
state.hasSave = loadRun() !== null;

const listeners = new Set<() => void>();
function emit() {
  for (const l of listeners) l();
}
let pendingRun: RunState | null = null;
const clock = new JourneyClock(performance.now());
const clockRunning = () => journeyClockRunning(state.run, state.showTitle, typeof document !== 'undefined' && document.hidden);
function set(patch: Partial<UIState>) {
  const now = performance.now();
  const delta = clock.sample(now, clockRunning());
  if (state.run && delta) state = { ...state, run: { ...state.run, elapsedMs: state.run.elapsedMs + delta } };
  // 动画前计算的结果或 SL 快照不能覆盖动画期间已经累计的时间。
  if (patch.run && state.run && patch.run.recordId && patch.run.recordId === state.run.recordId) {
    patch = { ...patch, run: { ...patch.run, elapsedMs: Math.max(patch.run.elapsedMs, state.run.elapsedMs) } };
  }
  state = { ...state, ...patch };
  clock.sample(now, clockRunning());
  emit();
}
if (typeof window !== 'undefined') {
  let ticks = 0;
  const timer = window.setInterval(() => {
    if (!clockRunning()) return;
    set({});
    if (++ticks % 10 === 0 && !state.busy) persist(state.run);
  }, 1000);
  const flush = () => { set({}); if (state.run) persist(pendingRun ?? state.run); };
  document.addEventListener('visibilitychange', flush);
  window.addEventListener('pagehide', flush);
  if (import.meta.hot) import.meta.hot.dispose(() => {
    flush();
    clearInterval(timer);
    document.removeEventListener('visibilitychange', flush);
    window.removeEventListener('pagehide', flush);
  });
}
export function useGame(): UIState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
export function getState() {
  return state;
}

let fxId = 0;
function delay(ms: number) {
  const m = state.settings.fastAnim ? 0.45 : 1;
  return new Promise<void>((r) => setTimeout(r, ms * m));
}

function persist(run: RunState | null) {
  set({});
  if (run && state.run && run.recordId === state.run.recordId) run = { ...run, elapsedMs: Math.max(run.elapsedMs, state.run.elapsedMs) };
  saveRun(run);
}

function setRun(run: RunState, save = true) {
  pendingRun = null;
  set({ run });
  if (save) persist(state.run);
}

// ---------- 标题 ----------
export function newGame(seed?: string, character: CharacterId = 'traveler', difficulty?: RunDifficulty) {
  recordJourney(loadRun(), true);
  const s = (seed?.trim() || randomSeedString()).toUpperCase();
  const run = R.newRun(s, character, difficulty);
  ensureRecordId(run);
  clearSave();
  set({ showTitle: false, selectedCard: null, overlay: null, hasSave: true, impacts: [], cardExits: [], fx: [] });
  setRun(run);
  sfx('click');
}

export function continueGame() {
  const run = loadRun();
  if (!run) return;
  ensureRecordId(run, JSON.stringify(run));
  recordJourney(run);
  set({ showTitle: false, selectedCard: null, overlay: null, impacts: [], cardExits: [], fx: [] });
  setRun(run, false);
  // 战斗已结束但未结算（例如在结算动画期间刷新）
  if (run.combat && run.combat.outcome !== 'ongoing') {
    setRun(R.finishCombat(run));
  } else if (run.combat && run.combat.phase === 'enemy') {
    void runEnemyPhase();
  }
}

export function toTitle() {
  set({ showTitle: true, hasSave: loadRun() !== null, overlay: null, selectedCard: null });
  persist(state.run);
}

export function abandonRun() {
  set({});
  recordJourney(state.run, true);
  clearSave();
  set({ run: null, showTitle: true, hasSave: false, overlay: null });
}

/** 已结算的旅程正式结束，保留胜负记录与最终牌组，不计为放弃。 */
export function finishRun() {
  if (!state.run || state.busy || !['victory', 'gameover'].includes(state.run.screen)) return;
  recordJourney(state.run);
  clearSave();
  set({ run: null, showTitle: true, hasSave: false, overlay: null, selectedCard: null });
}

export function confirmFinishRun() {
  if (!state.run || !['victory', 'gameover'].includes(state.run.screen)) return;
  openOverlay({ kind: 'confirm', title: '结束旅程', text: `${state.run.screen === 'victory' ? '通关' : '本局结算'}记录、用时和最终牌组将保留在旅程记录中。结束后返回首页，清除本局存档与回退点。`, onYes: finishRun });
}

export function toggleSound() {
  const settings = { ...state.settings, sound: !state.settings.sound };
  setSoundEnabled(settings.sound);
  saveSettings(settings);
  set({ settings });
  if (settings.sound) sfx('click');
}
export function toggleFastAnim() {
  const settings = { ...state.settings, fastAnim: !state.settings.fastAnim };
  saveSettings(settings);
  set({ settings });
}

export function changeVisualStyle<K extends keyof VisualPreferences>(category: K, value: VisualPreferences[K]) {
  const visuals = { ...visualPreferences(state.settings), [category]: value };
  const settings = { ...state.settings, visuals };
  saveSettings(settings);
  setArtStylePreference(visuals);
  set({ settings });
}

// ---------- 覆盖层 ----------
export function openOverlay(o: Overlay) {
  set({ overlay: o });
}
export function closeOverlay() {
  set({ overlay: null });
}
let bannerTimer: ReturnType<typeof setTimeout> | null = null;
export function banner(text: string) {
  set({ banner: text });
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => set({ banner: null }), 1100);
}
let toastTimer: ReturnType<typeof setTimeout> | null = null;
export function toast(text: string) {
  set({ toast: text });
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => set({ toast: null }), 1600);
}

// ---------- 地图 ----------
export function travel(nodeId: string) {
  if (!state.run || state.busy) return;
  if (!R.canTravelTo(state.run, nodeId)) return;
  sfx('click');
  const before = state.run;
  const next = R.travelTo(state.run, nodeId);
  set({ impacts: [], cardExits: [], fx: [] });
  setRun(next);
  const darkLoss = before.hp - next.hp;
  if (darkLoss > 0) toast(`灯油耗尽，在黑暗中摸索：失去 ${darkLoss} 点生命`);
  else if (next.map.kind === 'journey' && next.lampOil === 0 && (before.lampOil ?? 0) > 0) toast('灯油用完了，之后走路会失去生命');
  if (next.combat) banner(next.combat.tier === 'boss' ? '首领战' : next.combat.tier === 'elite' ? '精英战' : '遭遇战');
}

export function quickReset() {
  if (!state.run || state.busy) return;
  const next = R.resetCurrentNode(state.run);
  if (next === state.run) return;
  if (bannerTimer) clearTimeout(bannerTimer);
  if (toastTimer) clearTimeout(toastTimer);
  set({ selectedCard: null, overlay: null, fx: [], impacts: [], cardExits: [], playing: null, attacking: null, lastEvents: [], banner: null, toast: null });
  setRun(next);
  sfx('click');
  toast(next.currentNodeId === null ? `已回到第 ${next.chapter} 章地图起点` : `已回到第 ${next.floor + 1} 层${next.screen === 'reward' ? '奖励选择' : '节点开始'}`);
}

// ---------- 战斗 ----------
function pushFx(items: Omit<FxItem, 'id'>[]) {
  if (!items.length) return;
  const added = items.map((i) => ({ ...i, id: ++fxId }));
  set({ fx: [...state.fx, ...added] });
  setTimeout(() => {
    const ids = new Set(added.map((a) => a.id));
    set({ fx: state.fx.filter((f) => !ids.has(f.id)) });
  }, 1100 + Math.max(...added.map((f) => f.delayMs ?? 0)));
}

function showEvents(events: CombatEvent[]) {
  const fx: Omit<FxItem, 'id'>[] = [];
  const cues = impactCues(events);
  const impacts = cues.map((cue) => ({ ...cue, id: ++fxId, delayMs: cue.delayMs * (state.settings.fastAnim ? 0.45 : 1) }));
  const cardExits = cardExitCues(events, state.settings.fastAnim).map(cue => ({ ...cue, id: ++fxId }));
  const cardExitTime = Math.max(0, ...cardExits.map(cue => cue.delayMs + cue.durationMs));
  let hit = false;
  let blk = false;
  let ember = false;
  let death = false;
  let heal = false;
  for (const [eventIndex, e] of events.entries()) {
    switch (e.type) {
      case 'damage':
        if (e.amount > 0 || e.blocked > 0 || (e.prevented ?? 0) > 0) {
          fx.push({ targetId: e.targetId, text: e.amount > 0 ? `-${e.amount}` : e.prevented ? '屏障抵消' : `挡下 ${e.blocked}`, kind: e.amount > 0 ? 'damage' : 'miss', delayMs: impacts.find((cue) => cue.eventIndex === eventIndex)?.delayMs });
          if (e.amount > 0) {
            hit = true;
          }
          if (e.blocked > 0 || (e.prevented ?? 0) > 0) blk = true;
        }
        break;
      case 'block':
        fx.push({ targetId: e.targetId, text: `+${e.amount} 格挡`, kind: 'block' });
        blk = true;
        break;
      case 'heal':
        if (e.amount > 0) {
          fx.push({ targetId: e.targetId, text: `+${e.amount}`, kind: 'heal' });
          heal = true;
        }
        break;
      case 'ember':
        fx.push({ targetId: 'player', text: `${e.amount > 0 ? '+' : ''}${e.amount} 余烬`, kind: 'ember' });
        ember = true;
        break;
      case 'status':
        if (e.amount > 0) fx.push({ targetId: e.targetId, text: `+${e.amount} ${statusLabel(e.status)}`, kind: 'status' });
        break;
      case 'death':
        death = true;
        break;
      case 'phase': {
        const en = state.run?.combat?.enemies.find((x) => x.id === e.enemyId);
        banner(`${en?.name ?? '敌人'} 进入第 ${e.phase} 阶段！`);
        break;
      }
    }
  }
  pushFx(fx);
  set({ impacts, cardExits, lastEvents: events });
  if (cardExits.length) {
    const ids = new Set(cardExits.map(cue => cue.id));
    setTimeout(() => set({ cardExits: state.cardExits.filter(cue => !ids.has(cue.id)) }), cardExitTime);
  }
  if (impacts.length) {
    const ids = new Set(impacts.map((cue) => cue.id));
    setTimeout(() => set({ impacts: state.impacts.filter((cue) => !ids.has(cue.id)) }), 650 + Math.max(...impacts.map((cue) => cue.delayMs)));
  }
  if (hit) sfx('hit');
  else if (blk) sfx('block');
  if (ember) sfx('ember');
  if (heal) sfx('heal');
  if (death) sfx('death');
  return Math.max(420 + Math.max(0, ...cues.map(cue => cue.delayMs)), cardExitTime / (state.settings.fastAnim ? 0.45 : 1));
}

function statusLabel(id: StatusId) {
  return STATUSES[id]?.name ?? id;
}

export function selectCardByIndex(i: number) {
  const hand = state.run?.combat?.player.hand;
  if (!hand || !hand[i]) return;
  selectCard(hand[i].uid);
}

export function selectCard(uid: string | null) {
  if (state.busy) return;
  if (state.selectedCard === uid) uid = null;
  set({ selectedCard: uid });
  if (uid) sfx('click');
}

/** 点燃开关只对攻击和技能生效；能力牌照常打出。 */
export function igniting(card: CardInstance): boolean {
  return state.igniteArmed && canIgniteCard(card);
}

export function toggleIgnite(on?: boolean) {
  const next = on ?? !state.igniteArmed;
  if (next === state.igniteArmed) return;
  set({ igniteArmed: next });
  if (next) sfx('ember');
}

export async function playSelected(targetId: string | null, input?: string | PlayChoice) {
  const replayUid = typeof input === 'string' ? input : input?.replayUid;
  const uid = state.selectedCard;
  const run = state.run;
  if (!uid || !run || !run.combat || state.busy) return;
  const card = run.combat.player.hand.find((c) => c.uid === uid);
  if (!card) return;
  const ignite = igniting(card);
  const choice: PlayChoice | undefined = ignite ? { ...(typeof input === 'string' ? { replayUid: input } : input ?? {}), ignite } : typeof input === 'string' ? { replayUid: input } : input;
  // 可选的牌堆选牌在没有任何候选时直接打出，不弹选牌窗口。
  const transfer = cardTransferEffect(card);
  const picksPile = needsDiscardReplay(card) || (!!transfer && !(transfer.optional && !cardTransferChoices(run.combat, card).length));
  if (picksPile && !replayUid) {
    const check = canPlayCard(run.combat, card, ignite);
    if (!check.ok) { toast(check.reason ?? '无法打出'); return; }
    openOverlay({ kind: needsDiscardReplay(card) ? 'replay' : 'cardTransfer', cardUid: uid });
    return;
  }
  const res = R.combatPlayCard(run, uid, targetId, choice);
  if (res.pending) {
    // 还缺一组「选择手牌消耗／弃置」：此时没有提交任何结果，选完后带着全部选择重新出牌。
    openOverlay({ kind: 'exhaustChoice', cardUid: uid, targetId, replayUid, exhaust: typeof choice === 'object' ? choice.exhaust ?? [] : [], request: res.pending });
    return;
  }
  if (res.run === run) {
    toast('无法打出');
    return;
  }
  const replay = needsDiscardReplay(card) ? run.combat.player.discard.find(c => c.uid === replayUid) : undefined;
  const attacks = viewCard(card).type === 'attack' || (replay && viewCard(replay).type === 'attack');
  set({ busy: true, overlay: null, selectedCard: null, igniteArmed: ignite ? false : state.igniteArmed, playing: uid, attacking: attacks ? 'player' : null, impacts: [] });
  // 先保存结算结果，前摇期间刷新也不会回滚出牌或重复结算。
  pendingRun = res.run;
  persist(res.run);
  sfx(attacks ? 'swing' : 'play');
  if (attacks) await delay(150);
  setRun(res.run, false);
  const recovery = showEvents(res.events);
  await delay(recovery);
  set({ playing: null, attacking: null });
  await afterStep();
}

export async function playCardDirect(uid: string, targetId: string | null, choice?: string | PlayChoice) {
  set({ selectedCard: uid });
  await playSelected(targetId, choice);
}

async function afterStep() {
  const run = state.run;
  if (run?.combat && run.combat.outcome !== 'ongoing') {
    if (run.combat.outcome === 'won') sfx('win');
    else sfx('lose');
    await delay(900);
    const next = R.finishCombat(state.run!);
    set({ busy: false, selectedCard: null });
    setRun(next);
    if (next.screen === 'map') toast('敌人已逃离，未获得战利品；被带走的金币无法追回。');
    return;
  }
  set({ busy: false });
  persist(state.run);
}

export async function endTurn() {
  const run = state.run;
  if (!run || !run.combat || state.busy || run.combat.phase !== 'player') return;
  set({ busy: true, selectedCard: null, igniteArmed: false });
  sfx('click');
  const res = R.combatEndTurn(run);
  setRun(res.run);
  const recovery = showEvents(res.events);
  if (res.run.combat?.outcome === 'ongoing') banner('敌人回合');
  await delay(Math.max(350, recovery));
  await runEnemyPhase();
}

async function runEnemyPhase() {
  set({ busy: true });
  let run = state.run!;
  if (run.combat && run.combat.outcome === 'ongoing') {
    for (const e of run.combat.enemies) {
      run = state.run!;
      if (!run.combat || run.combat.outcome !== 'ongoing') break;
      if (e.hp <= 0) continue;
      const cur = run.combat.enemies.find((x) => x.id === e.id);
      if (!cur || cur.hp <= 0 || cur.flags.acted) continue;
      sfx('intent');
      const res = R.combatEnemyAct(run, e.id);
      // 若敌人先被燃烧击败，就不会制造一次不存在的挥击。
      const attacks = res.events.some((event) => event.type === 'damage' && event.source === 'enemy');
      pendingRun = res.run;
      persist(res.run);
      set({ playing: e.id, attacking: attacks ? e.id : null, impacts: [] });
      if (attacks) sfx('swing');
      await delay(attacks ? 150 : 300);
      setRun(res.run, false);
      const recovery = showEvents(res.events);
      await delay(recovery);
      set({ playing: null, attacking: null });
    }
  }
  run = state.run!;
  if (run.combat && run.combat.outcome === 'ongoing') {
    const res = R.combatStartTurn(run);
    setRun(res.run, false);
    showEvents(res.events);
    if (res.run.combat) banner(`第 ${res.run.combat.turn} 回合`);
    sfx('draw');
    await delay(300);
  }
  await afterStep();
}

// ---------- 奖励 / 商店 / 营火 / 事件 ----------
function simple(fn: (r: RunState) => RunState, sound?: Parameters<typeof sfx>[0]) {
  return (...args: unknown[]) => {
    void args;
    if (!state.run || state.busy) return;
    const next = fn(state.run);
    if (next !== state.run) {
      if (sound) sfx(sound);
      setRun(next);
    }
  };
}

export const rewardTakeGold = simple(R.rewardTakeGold, 'gold');
export function rewardTakeRelic(relicId?: string) {
  if (!state.run || state.busy) return;
  const next = R.rewardTakeRelic(state.run, relicId);
  if (next !== state.run) { sfx('heal'); setRun(next); }
}
export const rewardSkipCard = simple(R.rewardSkipCard, 'click');
export const rewardLeave = simple(R.rewardLeave, 'click');
export const enterNextChapter = simple(R.enterNextChapter, 'heal');
export function rewardTakeCard(uid: string) {
  if (!state.run || state.busy) return;
  sfx('draw');
  setRun(R.rewardTakeCard(state.run, uid));
}

export function shopBuyCard(i: number) {
  if (!state.run) return;
  const next = R.shopBuyCard(state.run, i);
  if (next === state.run) toast('金币不足');
  else {
    sfx('gold');
    setRun(next);
  }
}
export function shopBuyRelic(i: number) {
  if (!state.run) return;
  const next = R.shopBuyRelic(state.run, i);
  if (next === state.run) toast('金币不足');
  else {
    sfx('gold');
    setRun(next);
  }
}
export function shopBuyOil() {
  if (!state.run) return;
  const next = R.shopBuyOil(state.run);
  if (next === state.run) toast('金币不足或灯油已满');
  else {
    sfx('gold');
    setRun(next);
  }
}
export function shopRemove(uid: string) {
  if (!state.run) return;
  const next = R.shopRemoveCard(state.run, uid);
  if (next === state.run) toast('无法移除');
  else {
    sfx('death');
    setRun(next);
  }
  closeOverlay();
}
export const shopLeave = simple(R.shopLeave, 'click');
export function shopBorrow() {
  if (!state.run) return;
  const next = R.shopBorrow(state.run);
  if (next === state.run) return;
  sfx('gold');
  setRun(next);
}
export function debtRepay() {
  if (!state.run) return;
  const next = R.debtRepay(state.run);
  if (next === state.run) return;
  sfx('gold');
  setRun(next);
}
export function debtFight() {
  if (!state.run || state.busy) return;
  const next = R.debtFight(state.run);
  if (next === state.run) return;
  sfx('click');
  set({ impacts: [], cardExits: [], fx: [] });
  setRun(next);
  banner('讨债战');
}

export const restHeal = simple(R.restHeal, 'heal');
export const restLeave = simple(R.restLeave, 'click');
export function restUpgrade(uid: string) {
  if (!state.run) return;
  const next = R.restUpgrade(state.run, uid);
  if (next !== state.run) sfx('ember');
  setRun(next);
  closeOverlay();
}

export function restRefine(uid: string) {
  if (!state.run || state.busy) return;
  const next = R.restRefine(state.run, uid);
  if (next === state.run) toast('本次无法精简牌组');
  else {
    sfx('death');
    setRun(next);
  }
  closeOverlay();
}

export function eventChoose(id: string) {
  if (!state.run) return;
  const next = R.eventChoose(state.run, id);
  if (next !== state.run) {
    sfx('click');
    setRun(next);
  }
}
export function eventPick(uid: string) {
  if (!state.run) return;
  setRun(R.eventPickCard(state.run, uid));
  closeOverlay();
}
export const eventLeave = simple(R.eventLeave, 'click');

// ---------- 开发调试钩子（仅 dev 模式） ----------
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __ember: unknown }).__ember = {
    getState,
    setRun: (run: RunState) => setRun(run),
    engine: R,
  };
}

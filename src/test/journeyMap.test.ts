import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAPTERS } from '../data/chapters';
import {
  DARK_STEP_HP_RATIO, ELITE_MIN_DISTANCE, LAMP_OIL_MAX, SHOP_OIL_AMOUNT, VICTORY_OIL,
  generateJourneyMap, isExplored, isJourneyMap, journeyPath, travelCost, validateJourneyMap,
} from '../engine/journey';
import { makeRng } from '../engine/rng';
import * as R from '../engine/run';
import { loadRun, saveRun } from '../engine/save';
import type { NodeType, RunState } from '../engine/types';
import { toLegacyMap } from './legacyRun';

afterEach(() => vi.unstubAllGlobals());
function memoryStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
}
/** 从当前位置出发到相邻的某个未探索地点，并把它改成指定类型。 */
function neighbour(run: RunState, type?: NodeType): string {
  const here = run.currentNodeId ?? run.map.entryId!;
  const id = run.map.nodes[here].next.find(n => n !== run.map.bossId && !isExplored(run, n))!;
  if (type) run.map.nodes[id].type = type;
  return id;
}
/** 走到相邻地点并直接结束那里的战斗或事件，回到地图上。 */
function settle(run: RunState): RunState {
  if (run.combat) { run.combat.outcome = 'won'; run = R.finishCombat(run); run = R.rewardSkipCard(run); }
  run.screen = 'map'; run.event = null; run.rest = null; run.shop = null;
  return run;
}

describe('旅途地图的生成', () => {
  it.each(Array.from({ length: 30 }, (_, i) => `JOURNEY-GEN-${i}`))('%s：地点连通、双向相邻，入口营地在左、首领在右，路途 6–10 段', seed => {
    const map = generateJourneyMap(makeRng(seed, 'map'), 1);
    expect(isJourneyMap(map)).toBe(true);
    expect(validateJourneyMap(map)).toBe(true);
    expect(Object.keys(map.nodes)).toHaveLength(23);
    const entry = map.nodes[map.entryId!], boss = map.nodes[map.bossId];
    expect([entry.type, boss.type]).toEqual(['rest', 'boss']);
    expect(entry.x!).toBeLessThan(boss.x!);
    // 首领门前一定有营火。
    expect(boss.next.some(id => map.nodes[id].type === 'rest')).toBe(true);
    // 入口至少两条路；第一步都是普通战斗或营火，不会直接撞上精英、商店或问号。
    expect(entry.next.length).toBeGreaterThanOrEqual(2);
    for (const id of entry.next) expect(['combat', 'rest']).toContain(map.nodes[id].type);
    // 精英离入口至少 ELITE_MIN_DISTANCE 段路。
    const steps: Record<string, number> = { [map.entryId!]: 0 };
    const queue = [map.entryId!];
    while (queue.length) { const id = queue.shift()!; for (const n of map.nodes[id].next) if (steps[n] === undefined) { steps[n] = steps[id] + 1; queue.push(n); } }
    for (const n of Object.values(map.nodes)) if (n.type === 'elite') expect(steps[n.id]).toBeGreaterThanOrEqual(ELITE_MIN_DISTANCE);
    const types = Object.values(map.nodes).map(n => n.type);
    expect(types.filter(t => t === 'elite').length).toBeGreaterThanOrEqual(1);
    expect(types.filter(t => t === 'shop').length).toBeGreaterThanOrEqual(1);
    expect(types.filter(t => t === 'rest').length).toBeGreaterThanOrEqual(3);
    const run = { map, visited: [] as string[], currentNodeId: null };
    // 首领必须走过去：开章时不能直接到达。
    expect(journeyPath(run, map.bossId)).toBeNull();
  });

  it('同一种子生成同一张图；新局前三章用旅途地图，终章仍是固定五站', () => {
    const a = generateJourneyMap(makeRng('SAME', 'map'), 1), b = generateJourneyMap(makeRng('SAME', 'map'), 1);
    expect(a).toEqual(b);
    const run = R.newRun('JOURNEY-NEW');
    expect(isJourneyMap(run.map)).toBe(true);
    expect([run.lampOil, run.currentNodeId, run.visited]).toEqual([LAMP_OIL_MAX, null, []]);
    expect(R.chapterMap(makeRng(run.seed, 'map'), 4).kind).not.toBe('journey');
  });
});

describe('在旅途地图上移动', () => {
  it('开章时只能去入口旁的地点；走一段路消耗 1 灯油，首次到达照常触发', () => {
    const run = R.newRun('JOURNEY-MOVE');
    const reachable = Object.keys(run.map.nodes).filter(id => R.canTravelTo(run, id));
    expect(reachable.sort()).toEqual([...run.map.nodes[run.map.entryId!].next].sort());
    const target = neighbour(run, 'combat');
    const arrived = R.travelTo(run, target);
    expect(arrived.lampOil).toBe(LAMP_OIL_MAX - 1);
    expect(arrived.currentNodeId).toBe(target);
    expect(arrived.visited).toEqual([target]);
    expect(arrived.screen).toBe('combat');
    expect(arrived.floor).toBe(CHAPTERS[1].startFloor);
  });

  it('只能经过已探索的地点；回到探索过的地点只是停留，按最短路扣灯油，不再触发遭遇', () => {
    let run = R.newRun('JOURNEY-BACK');
    const first = neighbour(run, 'combat');
    run = settle(R.travelTo(run, first));
    const second = neighbour(run, 'combat');
    // 第二步之外的未探索地点不能越过未探索的地点直接到达。
    const beyond = run.map.nodes[second].next.find(id => !run.map.nodes[first].next.includes(id) && id !== first && !run.visited.includes(id) && id !== run.map.entryId);
    if (beyond) expect(R.canTravelTo(run, beyond)).toBe(false);
    run = settle(R.travelTo(run, second));
    const oil = run.lampOil!;
    const path = journeyPath(run, run.map.entryId!)!;
    expect(path[path.length - 1]).toBe(run.map.entryId);
    const home = R.travelTo(run, run.map.entryId!);
    expect(home.screen).toBe('map');
    expect(home.combat).toBeNull();
    expect(home.lampOil).toBe(oil - path.length);
    expect(home.visited).toEqual(run.visited);
    expect(home.floor).toBe(run.floor);
  });

  it('灯油耗尽后每段路失去最大生命的 5%（向上取整），最多扣到剩 1 点', () => {
    let run = R.newRun('JOURNEY-DARK');
    run.lampOil = 0; run.hp = 50; run.maxHp = 70;
    const perStep = Math.ceil(70 * DARK_STEP_HP_RATIO);
    expect(travelCost(run, 3)).toEqual({ oil: 0, dark: 3, hpLoss: 3 * perStep });
    expect(travelCost({ ...run, lampOil: 1 }, 3)).toEqual({ oil: 1, dark: 2, hpLoss: 2 * perStep });
    expect(travelCost({ ...run, hp: 5 }, 3).hpLoss).toBe(4);
    const target = neighbour(run, 'combat');
    run = R.travelTo(run, target);
    expect([run.lampOil, run.hp]).toEqual([0, 50 - perStep]);
  });

  it('营火首次到达补满灯油；普通战斗和精英胜利都补灯油，不超过上限', () => {
    let run = R.newRun('JOURNEY-OIL');
    run.lampOil = 2;
    const camp = neighbour(run, 'rest');
    const rested = R.travelTo(run, camp);
    expect(rested.screen).toBe('rest');
    expect(rested.lampOil).toBe(LAMP_OIL_MAX);

    for (const tier of ['combat', 'elite'] as const) {
      let fight = R.newRun(`JOURNEY-WIN-${tier}`);
      fight.lampOil = 3;
      fight = R.travelTo(fight, neighbour(fight, tier));
      fight.combat!.outcome = 'won';
      const won = R.finishCombat(fight);
      expect(won.lampOil).toBe(2 + VICTORY_OIL[tier === 'combat' ? 'normal' : 'elite']);
    }
    let full = R.newRun('JOURNEY-WIN-FULL');
    full = R.travelTo(full, neighbour(full, 'combat'));
    full.combat!.outcome = 'won';
    expect(R.finishCombat(full).lampOil).toBe(LAMP_OIL_MAX);
  });

  it('商店卖灯油；离开后再回来，货架和买过的东西都保留，不会重新进货', () => {
    let run = R.newRun('JOURNEY-SHOP');
    run.gold = 500; run.lampOil = 3;
    const shopId = neighbour(run, 'shop');
    run = R.travelTo(run, shopId);
    expect(run.screen).toBe('shop');
    expect(R.canBuyOil(run)).toBe(true);
    const price = R.shopOilPrice(run);
    run = R.shopBuyOil(run);
    expect([run.lampOil, run.gold]).toEqual([3 - 1 + SHOP_OIL_AMOUNT, 500 - price]);
    const bought = run.shop!.cards[0];
    run = R.shopBuyCard(run, 0);
    expect(run.deck.some(c => c.uid === bought.card.uid)).toBe(true);
    const shelf = structuredClone(run.shop);
    run = R.shopLeave(run);
    expect(run.screen).toBe('map');
    run = R.travelTo(run, run.map.entryId!);
    run = R.travelTo(run, shopId);
    expect(run.screen).toBe('shop');
    expect(run.shop).toEqual(shelf);
  });

  it('层数按本章已探索的地点数折算，首领固定在本章最后一层', () => {
    let run = R.newRun('JOURNEY-FLOOR');
    for (let step = 0; step < 3; step++) {
      run = settle(R.travelTo(run, neighbour(run, 'combat')));
      expect(run.floor).toBe(CHAPTERS[1].startFloor + step);
    }
    const gate = Object.values(run.map.nodes).find(n => n.id !== run.map.bossId && n.next.includes(run.map.bossId))!;
    run.currentNodeId = gate.id; run.visited.push(gate.id);
    run = R.travelTo(run, run.map.bossId);
    expect(run.screen).toBe('combat');
    expect(run.floor).toBe(CHAPTERS[1].startFloor + 19);
  });

  it('存档读档保留旅途地图、位置和灯油；旧路线图存档继续按旧路线走', () => {
    memoryStorage();
    let run = R.newRun('JOURNEY-SAVE');
    run = settle(R.travelTo(run, neighbour(run, 'combat')));
    saveRun(run);
    const loaded = loadRun()!;
    expect(isJourneyMap(loaded.map)).toBe(true);
    expect([loaded.currentNodeId, loaded.lampOil, loaded.visited]).toEqual([run.currentNodeId, run.lampOil, run.visited]);

    const legacy = toLegacyMap(R.newRun('JOURNEY-LEGACY'));
    expect(isJourneyMap(legacy.map)).toBe(false);
    expect(legacy.lampOil).toBeUndefined();
    const start = legacy.map.startIds[0];
    expect(R.canTravelTo(legacy, start)).toBe(true);
    expect(R.travelTo(legacy, start).lampOil).toBeUndefined();
  });

  it('灯油上限下调后，读档时多出的灯油按新上限截断', () => {
    memoryStorage();
    const run = R.newRun('JOURNEY-OIL-CAP');
    run.lampOil = LAMP_OIL_MAX + 1;
    saveRun(run);
    expect(loadRun()!.lampOil).toBe(LAMP_OIL_MAX);
  });
});

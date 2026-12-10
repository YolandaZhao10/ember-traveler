import { chance, nextFloat, pick, shuffle, type RngState } from './rng';
import type { ChapterId, GameMap, MapNode, NodeType, RunState } from './types';
import { CHAPTERS, FLOORS_PER_CHAPTER } from '../data/chapters';

/**
 * 旅途地图：前三章每章一张可以往返的区域图。
 * 地点之间用路相连（next 为双向相邻），走一段路消耗 1 灯油；入口营地在左，首领巢穴在右。
 */
export const LAMP_OIL_MAX = 6;
/** 灯油耗尽后，每走一段路失去最大生命的比例（向上取整），最多扣到剩 1 点。 */
export const DARK_STEP_HP_RATIO = 0.05;
/** 战斗胜利补充的灯油。 */
export const VICTORY_OIL: Record<'normal' | 'elite', number> = { normal: 1, elite: 1 };
/** 商店每次出售的灯油数量与基础价格（再乘商店折扣）。 */
export const SHOP_OIL_AMOUNT = 2;
export const SHOP_OIL_PRICE = 18;
/** 精英与入口的最少路段数。 */
export const ELITE_MIN_DISTANCE = 4;

const POINTS = 23;
const VIEW_W = 1000;
const VIEW_H = 600;
const ENTRY_ID = 'entry';
const BOSS_ID = 'boss';

export function isJourneyMap(map: GameMap | undefined | null): boolean {
  return map?.kind === 'journey';
}

/** 旅途章节（前三章）使用区域图；终章仍是固定五站。 */
export function usesJourneyMap(chapter: ChapterId): boolean {
  return chapter !== 4;
}

type Point = { x: number; y: number };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function scatter(rng: RngState): Point[] {
  const points: Point[] = [{ x: 40, y: VIEW_H / 2 }, { x: VIEW_W - 40, y: VIEW_H / 2 }];
  let minDist = 150;
  let failures = 0;
  while (points.length < POINTS) {
    const p = { x: 110 + nextFloat(rng) * (VIEW_W - 220), y: 50 + nextFloat(rng) * (VIEW_H - 100) };
    if (points.every(q => dist(p, q) >= minDist)) { points.push(p); failures = 0; continue; }
    if (++failures > 300) { minDist *= 0.94; failures = 0; }
  }
  return points;
}

/** 相对邻域图（连通、平面、不交叉）加上一部分 Gabriel 边，形成少量环路。 */
function connect(rng: RngState, points: Point[]): Set<number>[] {
  const adj = points.map(() => new Set<number>());
  const link = (i: number, j: number) => { adj[i].add(j); adj[j].add(i); };
  const extras: [number, number][] = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const d = dist(points[i], points[j]);
      if (d > 340) continue;
      const others = points.filter((_, k) => k !== i && k !== j);
      if (!others.some(r => Math.max(dist(points[i], r), dist(points[j], r)) < d)) { link(i, j); continue; }
      const mid = { x: (points[i].x + points[j].x) / 2, y: (points[i].y + points[j].y) / 2 };
      if (d <= 280 && !others.some(r => dist(mid, r) < d / 2)) extras.push([i, j]);
    }
  }
  for (const [i, j] of shuffle(rng, extras)) {
    if (i <= 1 || j <= 1) continue;
    if (adj[i].size < 4 && adj[j].size < 4 && chance(rng, 0.35)) link(i, j);
  }
  // 入口最多三条路，首领巢穴最多两条路：留下最近的。
  for (const [index, limit] of [[0, 3], [1, 2]] as const) {
    const near = [...adj[index]].sort((a, b) => dist(points[index], points[a]) - dist(points[index], points[b]));
    for (const far of near.slice(limit)) { adj[index].delete(far); adj[far].delete(index); }
  }
  return adj;
}

function distances(adj: Set<number>[], from: number): number[] {
  const d = adj.map(() => Infinity);
  d[from] = 0;
  const queue = [from];
  while (queue.length) {
    const i = queue.shift()!;
    for (const j of adj[i]) if (d[j] === Infinity) { d[j] = d[i] + 1; queue.push(j); }
  }
  return d;
}

export function generateJourneyMap(rng: RngState, _chapter: ChapterId): GameMap {
  let points: Point[] = [];
  let adj: Set<number>[] = [];
  let fromEntry: number[] = [];
  for (let attempt = 0; attempt < 40; attempt++) {
    points = scatter(rng);
    adj = connect(rng, points);
    fromEntry = distances(adj, 0);
    const toBoss = fromEntry[1];
    // 入口至少两条路，开局第一步就有得选。
    if (fromEntry.every(Number.isFinite) && toBoss >= 6 && toBoss <= 10 && adj[0].size >= 2) break;
  }
  const bossDistance = fromEntry[1];
  const fromBoss = distances(adj, 1);
  const types: NodeType[] = points.map(() => 'combat');
  types[0] = 'rest';
  types[1] = 'boss';
  const free = (i: number) => i > 1 && types[i] === 'combat';
  const near = (i: number, type: NodeType) => [...adj[i]].some(j => types[j] === type);
  // 首领门前营火：与首领相邻、离入口最远的一个。
  const door = [...adj[1]].sort((a, b) => fromEntry[b] - fromEntry[a] || a - b)[0];
  types[door] = 'rest';
  // 途中两处营火：大约在入口到首领的三分之一、三分之二处，彼此不相邻。
  for (const share of [1 / 3, 2 / 3]) {
    const goal = Math.max(2, Math.round(bossDistance * share));
    const candidates = points.map((_, i) => i).filter(i => free(i) && !near(i, 'rest') && fromBoss[i] > 1)
      .sort((a, b) => Math.abs(fromEntry[a] - goal) - Math.abs(fromEntry[b] - goal) || a - b);
    const best = candidates.filter(i => Math.abs(fromEntry[i] - goal) === Math.abs(fromEntry[candidates[0]] - goal));
    if (best.length) types[pick(rng, best)] = 'rest';
  }
  const place = (type: NodeType, count: number, minDistance: number) => {
    const pool = shuffle(rng, points.map((_, i) => i).filter(i => free(i) && fromEntry[i] >= minDistance && !near(i, type)));
    for (const i of pool) {
      if (count <= 0) break;
      if (near(i, type)) continue;
      types[i] = type;
      count--;
    }
  };
  // 精英离入口至少 4 段路，最早也是第 4 个探索的地点。
  place('elite', 3, ELITE_MIN_DISTANCE);
  place('shop', 2, 2);
  // 入口旁第一步一定是普通战斗；其余地点约四成为问号。
  const rest = shuffle(rng, points.map((_, i) => i).filter(i => free(i) && fromEntry[i] >= 2));
  rest.slice(0, Math.max(3, Math.round(rest.length * 0.4))).forEach(i => { types[i] = 'event'; });

  const span = Math.max(1, bossDistance - 2);
  const ids = points.map((_, i) => i === 0 ? ENTRY_ID : i === 1 ? BOSS_ID : `j${i}`);
  const nodes: Record<string, MapNode> = {};
  points.forEach((p, i) => {
    // 章内层数只用于安排遭遇：按离入口的远近折算到 0–18，首领固定第 20 层。
    const row = i === 1 ? FLOORS_PER_CHAPTER - 1 : i === 0 ? 0 : Math.min(FLOORS_PER_CHAPTER - 2, Math.round((fromEntry[i] - 1) / span * (FLOORS_PER_CHAPTER - 2)));
    nodes[ids[i]] = {
      id: ids[i], row, col: 0, type: types[i],
      next: [...adj[i]].sort((a, b) => a - b).map(j => ids[j]),
      x: Math.round(p.x / VIEW_W * 1000) / 1000,
      y: Math.round(p.y / VIEW_H * 1000) / 1000,
    };
  });
  return { kind: 'journey', rows: FLOORS_PER_CHAPTER, cols: 0, nodes, startIds: nodes[ENTRY_ID].next.slice(), bossId: BOSS_ID, entryId: ENTRY_ID };
}

/** 当前位置：开章时 currentNodeId 为空，表示站在入口营地。 */
export function journeyPosition(run: Pick<RunState, 'map' | 'currentNodeId'>): string | null {
  return run.currentNodeId ?? run.map.entryId ?? null;
}

export function isExplored(run: Pick<RunState, 'map' | 'visited'>, id: string): boolean {
  return id === run.map.entryId || run.visited.includes(id);
}

/**
 * 从当前位置走到目标的最短路径（不含起点、含终点）。中途只能经过已探索的地点；
 * 终点可以是未探索的地点，但必须与已探索的路相连。无法到达时返回 null。
 */
export function journeyPath(run: Pick<RunState, 'map' | 'visited' | 'currentNodeId'>, target: string): string[] | null {
  const from = journeyPosition(run);
  const map = run.map;
  if (!from || !map.nodes[target] || from === target) return null;
  const previous = new Map<string, string>([[from, from]]);
  const queue = [from];
  while (queue.length) {
    const id = queue.shift()!;
    if (id === target) break;
    // 未探索的地点只能作为终点，不能穿过。
    if (id !== from && !isExplored(run, id)) continue;
    for (const next of map.nodes[id].next) {
      if (previous.has(next)) continue;
      previous.set(next, id);
      queue.push(next);
    }
  }
  if (!previous.has(target)) return null;
  const path: string[] = [];
  for (let id = target; id !== from; id = previous.get(id)!) path.unshift(id);
  return path;
}

/** 走 steps 段路的灯油与生命消耗，不改动存档。 */
export function travelCost(run: Pick<RunState, 'lampOil' | 'hp' | 'maxHp'>, steps: number): { oil: number; dark: number; hpLoss: number } {
  const oil = Math.min(steps, run.lampOil ?? 0);
  const dark = steps - oil;
  const perStep = Math.ceil(run.maxHp * DARK_STEP_HP_RATIO);
  return { oil, dark, hpLoss: Math.min(Math.max(0, run.hp - 1), dark * perStep) };
}

/** 首次进入地点时的层数：每探索一个地点算一层，最多第 19 层；首领固定为本章最后一层。 */
export function journeyFloor(run: Pick<RunState, 'chapter' | 'visited'>, node: MapNode): number {
  const start = CHAPTERS[run.chapter].startFloor;
  if (node.type === 'boss') return start + FLOORS_PER_CHAPTER - 1;
  return start + Math.min(FLOORS_PER_CHAPTER - 2, run.visited.length);
}

/** 校验：所有地点都能从入口走到，首领可达。 */
export function validateJourneyMap(map: GameMap): boolean {
  if (!map.entryId || !map.nodes[map.entryId] || !map.nodes[map.bossId]) return false;
  const seen = new Set([map.entryId]);
  const queue = [map.entryId];
  while (queue.length) for (const next of map.nodes[queue.shift()!].next) if (!seen.has(next) && map.nodes[next]) { seen.add(next); queue.push(next); }
  const symmetric = Object.values(map.nodes).every(n => n.next.every(id => map.nodes[id]?.next.includes(n.id)));
  return symmetric && seen.size === Object.keys(map.nodes).length;
}

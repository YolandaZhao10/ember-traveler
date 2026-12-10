import { availableNodes } from '../engine/map';
import { isExplored, isJourneyMap, journeyPath, journeyPosition } from '../engine/journey';
import { pick, type RngState } from '../engine/rng';
import type { MapNode, RunState } from '../engine/types';

/**
 * 测试机器人的走图：旧路线图在可选节点里随机挑；旅途地图优先探索最近的未探索地点，
 * 探索到一定数量或无处可去时前往首领。avoid 可排除某些地点（例如低血时的精英）。
 */
export function botDestination(run: RunState, rng: RngState, avoid: (node: MapNode) => boolean = () => false, exploreTarget = 12): string | null {
  if (!isJourneyMap(run.map)) {
    const opts = availableNodes(run.map, run.currentNodeId);
    const safe = opts.filter(id => !avoid(run.map.nodes[id]));
    return opts.length ? pick(rng, safe.length ? safe : opts) : null;
  }
  const here = journeyPosition(run);
  const reachable = Object.values(run.map.nodes).filter(n => n.id !== here && !isExplored(run, n.id) && journeyPath(run, n.id));
  const boss = reachable.find(n => n.type === 'boss');
  const others = reachable.filter(n => n.type !== 'boss');
  if (boss && (run.visited.length >= exploreTarget || !others.length)) return boss.id;
  const safe = others.filter(n => !avoid(n));
  const pool = safe.length ? safe : others;
  if (!pool.length) return boss?.id ?? null;
  const dist = (n: MapNode) => journeyPath(run, n.id)!.length;
  const nearest = Math.min(...pool.map(dist));
  return pick(rng, pool.filter(n => dist(n) === nearest)).id;
}

import { ensureEncounterPlan } from '../engine/encounters';
import { generateMap } from '../engine/map';
import { makeRng } from '../engine/rng';
import * as R from '../engine/run';
import type { CharacterId, RunState } from '../engine/types';

/** 旧版存档的样子：分叉路线图、没有灯油。用于检查旧档迁移，不影响新局。 */
export function toLegacyMap<T extends Pick<RunState, 'map' | 'lampOil' | 'seed' | 'chapter' | 'visited' | 'currentNodeId' | 'combat'>>(run: T): T {
  run.map = generateMap(makeRng(run.seed, `legacy-map:${run.chapter}`), run.chapter);
  delete run.lampOil;
  ensureEncounterPlan(run as unknown as RunState);
  return run;
}
export function legacyRun(seed: string, character?: CharacterId): RunState {
  return toLegacyMap(R.newRun(seed, character));
}

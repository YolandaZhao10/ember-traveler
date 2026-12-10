import { afterEach, describe, expect, it, vi } from 'vitest';
import { canIgniteCard, canPlayCard, createCombat, endPlayerTurn, enemyAct, playCard, playCost, startPlayerTurn } from '../engine/combat';
import { EMBER_PER_TURN, IGNITE_ASH_CARD, IGNITE_COST } from '../engine/constants';
import { makeRng } from '../engine/rng';
import * as R from '../engine/run';
import { loadRun } from '../engine/save';
import type { CardInstance, CombatState } from '../engine/types';
import { legacyRun } from './legacyRun';

afterEach(() => vi.unstubAllGlobals());
const card = (defId: string, uid = defId, upgraded = false): CardInstance => ({ uid, defId, upgraded, bonus: 0 });

function battle(hand: CardInstance[], ember = 3): CombatState {
  const cs = createCombat('ignite', ['tomb_puppet'], 'normal', [], 50, 80, [], makeRng('IGNITE', 'combat'), 100, 'traveler').state;
  for (const enemy of cs.enemies) { enemy.hp = enemy.maxHp = 1000; enemy.block = 0; enemy.statuses = {}; }
  cs.player.hand = hand;
  cs.player.draw = Array.from({ length: 12 }, (_, i) => card('defend', `draw-${i}`));
  cs.player.discard = [];
  cs.player.ember = ember;
  return cs;
}
function nextTurn(input: CombatState): CombatState {
  let cs = endPlayerTurn(input).state;
  for (const e of cs.enemies) { e.moveId = 'wall'; cs = enemyAct(cs, e.id).state; }
  return startPlayerTurn(cs).state;
}

describe('余烬取代能量', () => {
  it(`战斗开始添 ${EMBER_PER_TURN} 点余烬；没用完的保留到下回合，再添 ${EMBER_PER_TURN} 点`, () => {
    const deck = Array.from({ length: 10 }, (_, i) => card('defend', `d${i}`));
    let cs = createCombat('ignite', ['tomb_puppet'], 'normal', deck, 50, 80, [], makeRng('EMBER-TURN', 'combat'), 100, 'traveler').state;
    expect(cs.player.ember).toBe(EMBER_PER_TURN);
    expect('energy' in cs.player).toBe(false);
    const defend = cs.player.hand.find(c => c.defId === 'defend')!;
    cs = playCard(cs, defend.uid, null).state;
    expect(cs.player.ember).toBe(EMBER_PER_TURN - 1);
    cs = nextTurn(cs);
    expect(cs.player.ember).toBe(2 * EMBER_PER_TURN - 1);
  });

  it('打出卡牌支付的是余烬；余烬不足时不能打出', () => {
    const cs = battle([card('strike', 's1')], 0);
    expect(canPlayCard(cs, cs.player.hand[0])).toEqual({ ok: false, reason: '余烬不足' });
    cs.player.ember = 1;
    expect(canPlayCard(cs, cs.player.hand[0]).ok).toBe(true);
    const after = playCard(cs, 's1', cs.enemies[0].id).state;
    expect([after.player.ember, 1000 - after.enemies[0].hp]).toEqual([0, 6]);
    expect(after.player.discard.map(c => c.uid)).toEqual(['s1']);
  });
});

describe('点燃卡牌', () => {
  it('只有攻击和技能能点燃；能力、诅咒、状态牌都不行', () => {
    expect(canIgniteCard(card('strike'))).toBe(true);
    expect(canIgniteCard(card('defend'))).toBe(true);
    expect(canIgniteCard(card('tempo'))).toBe(false);
    expect(canIgniteCard(card(IGNITE_ASH_CARD))).toBe(false);
    const cs = battle([card('tempo', 'p1'), card(IGNITE_ASH_CARD, 'a1')], 9);
    expect(canPlayCard(cs, cs.player.hand[0], true)).toEqual({ ok: false, reason: '能力牌不能点燃' });
    expect(canPlayCard(cs, cs.player.hand[1], true).ok).toBe(false);
  });

  it(`点燃要多付 ${IGNITE_COST} 点余烬，不够时说明需要多少`, () => {
    const cs = battle([card('strike', 's1')], 1);
    expect(playCost(cs.player.hand[0], true, cs.player)).toBe(1 + IGNITE_COST);
    expect(canPlayCard(cs, cs.player.hand[0], true)).toEqual({ ok: false, reason: `点燃需要 ${1 + IGNITE_COST} 点余烬` });
    expect(playCard(cs, 's1', cs.enemies[0].id, { ignite: true }).state).toBe(cs);
  });

  it.each([false, true])('点燃的攻击结算两次，本体烧掉，弃牌堆多一张灰烬（升级=%s）', up => {
    const cs = battle([card('strike', 's1', up)], 3);
    const after = playCard(cs, 's1', cs.enemies[0].id, { ignite: true }).state;
    expect(1000 - after.enemies[0].hp).toBe(2 * (up ? 9 : 6));
    expect(after.player.ember).toBe(3 - 1 - IGNITE_COST);
    expect(after.player.exhaust.map(c => c.uid)).toEqual(['s1']);
    expect(after.player.discard.map(c => c.defId)).toEqual([IGNITE_ASH_CARD]);
    expect(after.player.hand).toHaveLength(0);
  });

  it('点燃的技能同样结算两次', () => {
    const cs = battle([card('defend', 'd1')], 2);
    const after = playCard(cs, 'd1', null, { ignite: true }).state;
    expect(after.player.block).toBe(10);
    expect(after.player.ember).toBe(0);
  });

  it('灰烬无法打出，只存在于本场战斗：战后牌组里没有灰烬，被点燃的牌也还在', () => {
    let run = R.newRun('IGNITE-RUN');
    const target = run.map.nodes[run.map.entryId!].next.find(id => id !== run.map.bossId)!;
    run.map.nodes[target].type = 'combat';
    run = R.travelTo(run, target);
    const cs = run.combat!;
    const strike = cs.player.hand.find(c => c.defId === 'strike') ?? cs.player.draw.find(c => c.defId === 'strike')!;
    cs.player.hand = [strike, ...cs.player.hand.filter(c => c.uid !== strike.uid)];
    cs.player.draw = cs.player.draw.filter(c => c.uid !== strike.uid);
    cs.player.ember = 5;
    const deckSize = run.deck.length;
    const after = playCard(cs, strike.uid, cs.enemies[0].id, { ignite: true }).state;
    const ash = after.player.discard.find(c => c.defId === IGNITE_ASH_CARD)!;
    expect(canPlayCard(after, ash).ok).toBe(false);
    run.combat = after;
    run.combat.outcome = 'won';
    run = R.finishCombat(run);
    expect(run.deck).toHaveLength(deckSize);
    expect(run.deck.some(c => c.defId === IGNITE_ASH_CARD)).toBe(false);
    expect(run.deck.some(c => c.uid === strike.uid)).toBe(true);
  });
});

describe('旧存档', () => {
  it('战斗中的旧存档：剩余能量折成余烬，能量字段移除', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
    let run = legacyRun('IGNITE-OLD');
    const first = run.map.nodes[Object.keys(run.map.nodes).find(id => run.map.nodes[id].row === 0)!];
    first.type = 'combat';
    run = R.travelTo(run, first.id);
    expect(run.combat).toBeTruthy();
    const old = structuredClone(run) as unknown as { version: number; combat: { player: Record<string, unknown> } };
    old.version = 20;
    old.combat.player.ember = 4;
    old.combat.player.energy = 2;
    old.combat.player.maxEnergy = 3;
    values.set('ember-traveler:save', JSON.stringify(old));
    const loaded = loadRun()!;
    expect(loaded.version).toBe(R.SAVE_VERSION);
    expect(loaded.combat!.player.ember).toBe(6);
    expect('energy' in loaded.combat!.player).toBe(false);
    expect('maxEnergy' in loaded.combat!.player).toBe(false);
  });
});

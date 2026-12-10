import { useEffect } from 'react';
import { CARDS } from '../../data/cards';
import { ENEMIES } from '../../data/enemies';
import { RELICS } from '../../data/relics';
import { CHARACTERS } from '../../data/characters';
import { CHAPTERS } from '../../data/chapters';
import { STATUSES } from '../../data/statuses';
import { enemyDamageGuard, enemyIntent, enemyMoveActions, enemyMoveName, previewEnemyAttack } from '../../engine/combat';
import { calcBlock, describeCard, statusDescription } from '../../engine/cards';
import { scaleEnemyValue } from '../../engine/difficulty';
import { EMBER_PER_TURN, IGNITE_COST } from '../../engine/constants';
import { canUpgrade, sortedDeck } from '../../engine/run';
import type { CardInstance, CombatState, EnemyState, EnemyAction } from '../../engine/types';
import { closeOverlay, openOverlay, useGame, type Overlay } from '../store';
import { Card } from './Card';
import { LOAN_ICON, loanText } from './Common';
import { DiscardReplay } from './DiscardReplay';
import { HandExhaustChoice, PileCardChoice } from './PileCardChoice';
import { CardCatalog } from './CardCatalog';
import { RelicCatalog } from './RelicCatalog';
import { GameMenu } from './GameMenu';
import { Help } from './Help';
import { JourneyHistory } from './JourneyHistory';
import { MapScreen } from '../screens/MapScreen';
import { Modal, StatusChips, intentText } from './Common';

export function Overlays() {
  const { overlay, run } = useGame();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (overlay && event.key === 'Escape') closeOverlay(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlay]);
  if (!overlay) return null;
  if (overlay.kind === 'history') return <JourneyHistory />;
  if (overlay.kind === 'help') return <Help />;
  if (overlay.kind === 'catalog') return <CardCatalog initialCharacter={overlay.character} />;
  if (overlay.kind === 'relicCatalog') return <RelicCatalog />;
  if (overlay.kind === 'menu') return <GameMenu character={overlay.character} />;
  if (!run) return null;
  return <OverlayBody overlay={overlay} />;
}

function OverlayBody({ overlay }: { overlay: Overlay }) {
  const { run } = useGame();
  if (!run) return null;
  switch (overlay.kind) {
    case 'cardTransfer': return <PileCardChoice cardUid={overlay.cardUid} />;
    case 'exhaustChoice': return <HandExhaustChoice key={`${overlay.cardUid}-${overlay.request.group}`} cardUid={overlay.cardUid} targetId={overlay.targetId} replayUid={overlay.replayUid} exhaust={overlay.exhaust} request={overlay.request} />;
    case 'replay': return <DiscardReplay cardUid={overlay.cardUid} />;
    case 'history': return null;
    case 'help': return null;
    case 'map':
      return <Modal title="旅途地图" onClose={closeOverlay} wide><MapScreen preview /></Modal>;
    case 'pile': {
      const cs = run.combat;
      let cards: CardInstance[] = [];
      let title = '';
      if (overlay.pile === 'deck') {
        cards = sortedDeck(run.deck);
        title = `牌组（${cards.length} 张）`;
      } else if (cs) {
        const raw = overlay.pile === 'draw' ? cs.player.draw : overlay.pile === 'discard' ? cs.player.discard : cs.player.exhaust;
        cards = overlay.pile === 'draw' ? sortedDeck(raw) : raw.slice().reverse();
        title = `${{ draw: '抽牌堆（顺序已打乱显示）', discard: '弃牌堆', exhaust: '消耗区' }[overlay.pile]}（${cards.length} 张）`;
      }
      return (
        <Modal title={title} onClose={closeOverlay} wide>
          <div className="cardgrid">
            {cards.length === 0 && <p className="subtitle">空</p>}
            {cards.map((c) => (
              <div className="cardwrap" key={c.uid}>
                <Card card={c} size="sm" onClick={() => void 0} />
              </div>
            ))}
          </div>
        </Modal>
      );
    }
    case 'card':
      return (
        <Modal title="卡牌详情" onClose={closeOverlay}>
          <div className="detail">
            <Card card={overlay.card} size="lg" showFlavor />
            <div className="info">
              <p>点击卡牌外区域关闭。</p>
              {canUpgrade(overlay.card) && <><p>升级后的版本：</p><Card card={{ ...overlay.card, upgraded: true }} size="sm" showFlavor /></>}
              {overlay.card.upgraded && <p className="subtitle">（已升级）</p>}
            </div>
          </div>
        </Modal>
      );
    case 'ember':
      return <Modal title="余烬" onClose={closeOverlay}>
        <p>当前余烬：<b>{run.combat?.player.ember ?? 0}</b></p>
        <p>余烬是打牌的唯一费用：卡牌左上角的数字就是打出它要付的余烬。每回合开始添火 +{EMBER_PER_TURN}，没用完的余烬留到下回合，战斗结束清空。卡牌、能力和遗物也能获得余烬，部分卡牌会额外消耗余烬换取伤害、格挡或其他收益。</p>
        <p><b>点燃</b>（F 键或余烬旁的按钮）：多付 {IGNITE_COST} 点余烬，下一张攻击或技能结算两次，两次都计入出牌次数；结算后这张牌烧掉（算作消耗），一张「灰烬」放入弃牌堆。灰烬不能打出，只占手牌，战斗结束后消失，被点燃的牌仍留在牌组里。</p>
      </Modal>;
    case 'status': {
      const def = STATUSES[overlay.status];
      return (
        <Modal title={`${def.name} · ${overlay.ownerName}`} onClose={closeOverlay}>
          <p>{statusDescription(overlay.status, overlay.amount, run.character)}</p>
          {overlay.detail && <p>{overlay.detail}</p>}
          <p className="subtitle">
            {def.kind === 'debuff' ? '负面状态' : def.kind === 'buff' ? '增益状态' : '持续能力'}
            {def.decays ? '，拥有者回合结束时层数 -1。' : '。'}
          </p>
        </Modal>
      );
    }
    case 'relic': {
      const r = RELICS[overlay.relicId];
      return (
        <Modal title={`${r.icon} ${r.name}`} onClose={closeOverlay}>
          <p>{r.description}</p>
          <p className="subtitle">{{ starter: '初始遗物', common: '普通', uncommon: '罕见', rare: '稀有' }[r.rarity]}</p>
          {r.owner && <p className="relic-owner">{CHARACTERS[r.owner].name}专属</p>}
          {r.chapter && <p className="relic-owner">{CHAPTERS[r.chapter].label}首领奖励</p>}
        </Modal>
      );
    }
    case 'loan':
      return (
        <Modal title={`${LOAN_ICON} 贷款`} onClose={closeOverlay}>
          <p>{loanText(overlay.settled)}</p>
          <p className="subtitle">借款凭据。没有任何战斗或旅程效果，不计入遗物数量。</p>
        </Modal>
      );
    case 'log': {
      const lines = run.combat?.log ?? [];
      return (
        <Modal title="战斗记录" onClose={closeOverlay}>
          <div className="loglist">
            {lines.map((l, i) => (
              <div key={i} className={l.startsWith('——') ? 'turn' : ''}>
                {l}
              </div>
            ))}
          </div>
        </Modal>
      );
    }
    case 'enemy': {
      const cs = run.combat;
      const e = cs?.enemies.find((x) => x.id === overlay.enemyId);
      if (!cs || !e) return null;
      const def = ENEMIES[e.defId];
      const intent = enemyIntent(cs, e);
      const it = intentText(intent);
      const move = def.moves.find((m) => m.id === e.moveId);
      const guard = enemyDamageGuard(e);
      return (
        <Modal title={e.name} onClose={closeOverlay}>
          <p>{cs.difficulty?.complexIntents && def.moves.some(m => m.hardActions) && <b>常规难度行为：</b>}{def.description}</p>
          {cs.difficulty?.complexIntents && def.moves.some(m => m.hardActions) && <p>当前启用困难复合招式：部分整备回合会追加攻击、格挡、强化或塞牌。以下「下一步」为本次实际行动。</p>}
          {guard && (
            <div className="damage-guard-detail">
              <p><b>每回合承伤上限：{guard.limit}</b>{def.maxHpLossPerTurn && <>（最大生命的 {def.maxHpLossPerTurn * 100}%，向上取整）</>}<br />本回合已失去 {guard.lost} 点生命，还能受到 {guard.remaining} 点生命伤害。</p>
              <p>每个玩家回合开始时刷新。单次攻击、多段攻击、回响、燃烧、荆棘及遗物伤害共用此上限；只累计实际失去的生命，格挡吸收的伤害不计入。达到上限后，本回合不再失去生命。回复生命与切换阶段均不会重置额度。</p>
            </div>
          )}
          {(e.flags.stolenGold ?? 0) > 0 && <p>已偷走 <b>{e.flags.stolenGold}</b> 金币，击败它后全额返还。</p>}
          {cs.difficulty && <p className="subtitle">第 {cs.difficulty.floor} 层 · {cs.tier === 'elite' ? '精英额外强化' : cs.tier === 'boss' ? '首领强化' : '逐层强化'}<br />生命 ×{cs.difficulty.healthMultiplier.toFixed(2)} · 攻击 ×{cs.difficulty.attackMultiplier.toFixed(2)} · 格挡 ×{cs.difficulty.blockMultiplier.toFixed(2)}</p>}
          <p>
            <b>下一步：</b>
            {move ? `「${enemyMoveName(e)}」` : '—'} <span className={`intent ${it.cls}`}>{it.icon} {it.text}</span>
          </p>
          {move && (
            <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-dim)', fontSize: 13 }}>
              {enemyMoveActions(cs, move).map((a, i) => (
                <li key={i}>{describeAction(a, e, cs)}</li>
              ))}
            </ul>
          )}
          <StatusChips statuses={e.statuses} ownerName={e.name} />
        </Modal>
      );
    }
    case 'pick': {
      const cards = sortedDeck(run.deck);
      return (
        <Modal title={overlay.title} onClose={overlay.onCancel ?? closeOverlay} wide>
          <div className="cardgrid">
            {cards.map((c) => {
              const ok = overlay.filter(c);
              return (
                <div className={`cardwrap ${ok ? '' : 'disabled'}`} key={c.uid}>
                  <Card card={c} size="sm" onClick={() => {
                    if (!ok) return;
                    if (overlay.previewUpgrade) openOverlay({ kind: 'upgrade', card: c, onConfirm: () => overlay.onPick(c.uid), onBack: () => openOverlay(overlay) });
                    else if (overlay.previewRemove) openOverlay({ kind: 'remove', card: c, onConfirm: () => overlay.onPick(c.uid), onBack: () => openOverlay(overlay) });
                    else overlay.onPick(c.uid);
                  }} />
                </div>
              );
            })}
          </div>
        </Modal>
      );
    }
    case 'upgrade':
      return <Modal title="确认升级" onClose={closeOverlay} wide>
        <p className="subtitle">确认后才会升级这张牌。</p>
        <div className="upgrade-comparison">
          <div><h4>升级前</h4><Card card={overlay.card} presentation /></div>
          <span className="upgrade-arrow" aria-hidden="true">→</span>
          <div><h4>升级后</h4><Card card={{ ...overlay.card, upgraded: true }} presentation /></div>
        </div>
        <div className="upgrade-actions">
          <button className="btn ghost" onClick={closeOverlay}>取消</button>
          <button className="btn" onClick={overlay.onBack}>重新选择</button>
          <button className="btn primary" onClick={overlay.onConfirm}>确认升级</button>
        </div>
      </Modal>;
    case 'remove':
      return <Modal title="确认精简牌组" onClose={closeOverlay}>
        <div className="camp-refine-preview">
          <Card card={overlay.card} presentation />
          <p>永久移除这张牌。牌组将从 <b>{run.deck.length}</b> 张变为 <b>{Math.max(0, run.deck.length - 1)}</b> 张。</p>
          <p className="subtitle">这会用掉本章唯一一次精简机会；本次营火无法再休息或锻造。确认前可以取消或重新选择。</p>
        </div>
        <div className="camp-refine-actions">
          <button className="btn ghost" onClick={closeOverlay}>取消</button>
          <button className="btn" onClick={overlay.onBack}>重新选择</button>
          <button className="btn danger" onClick={overlay.onConfirm}>确认精简</button>
        </div>
      </Modal>;
    case 'confirm':
      return (
        <Modal title={overlay.title} onClose={closeOverlay}>
          <p>{overlay.text}</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button className="btn ghost" onClick={closeOverlay}>
              取消
            </button>
            <button
              className="btn danger"
              onClick={() => {
                closeOverlay();
                overlay.onYes();
              }}
            >
              确定
            </button>
          </div>
        </Modal>
      );
  }
}

function describeAction(a: EnemyAction, enemy: EnemyState, cs: CombatState): string {
  const self = enemy.statuses, difficulty = cs.difficulty;
  switch (a.kind) {
    case 'attack':
      return `${a.piercing ? '穿透攻击（无视格挡）' : '攻击'}：${previewEnemyAttack(cs, enemy, a.amount)} 点伤害${a.times && a.times > 1 ? ` × ${a.times}` : ''}`;
    case 'block':
      return `获得 ${calcBlock(scaleEnemyValue(a.amount, difficulty?.blockMultiplier), self)} 点格挡`;
    case 'status':
      return `${a.target === 'player' ? '对你' : a.target === 'self' ? '自身' : '全体同伴'}${a.amount < 0 ? '移除' : '施加'} ${Math.abs(a.amount)} 层${STATUSES[a.status].name}`;
    case 'heal':
      return `回复 ${a.amount} 点生命`;
    case 'healWeakest':
      return `为当前生命比例最低的存活敌人回复 ${a.amount} 点生命（包括自身）`;
    case 'escape':
      return '行动时逃离并带走偷到的金币；在它行动前击败才能追回。逃离不算击杀，不触发击杀奖励。';
    case 'loseHp':
      return `失去 ${a.amount} 点生命`;
    case 'stealGold':
      return `偷走最多 ${a.amount} 金币（击败它后返还）`;
    case 'addCardToDiscard':
    case 'addCardToDraw':
      return `向${a.kind === 'addCardToDraw' ? '抽牌堆随机位置' : '弃牌堆'}塞入 ${a.count} 张「${CARDS[a.cardId].name}」（仅本场战斗）：${describeCard({ uid: 'intent', defId: a.cardId, upgraded: false }, null)}`;
    case 'clearDebuffs':
      return a.keepBurnRatio ? `清除其他负面状态，保留 ${Math.round(a.keepBurnRatio * 100)}% 燃烧（向上取整）` : '清除自身所有负面状态';
  }
}

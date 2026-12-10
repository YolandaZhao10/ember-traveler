import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { nodeTypeName } from '../../engine/map';
import { plannedEncounter } from '../../engine/encounters';
import { isExplored, journeyPath, journeyPosition, LAMP_OIL_MAX, travelCost, VICTORY_OIL } from '../../engine/journey';
import { CHAPTERS } from '../../data/chapters';
import { ENEMIES } from '../../data/enemies';
import type { MapNode, RunState } from '../../engine/types';
import { Backdrop } from '../components/Art';
import { MapInk, useMapInk } from '../components/MapInk';
import { mapNoteScope, MAX_MAP_STROKES, useMapNotes, writeMapNotes } from '../mapNotes';
import { getState, travel, useGame } from '../store';

const W = 1000;
const H = 600;
const ICONS: Record<MapNode['type'], string> = { combat: '⚔', elite: '☠', event: '?', shop: '$', rest: '♨', boss: '👑' };
const COLORS: Partial<Record<MapNode['type'], string>> = { elite: '#ff9d8a', rest: '#ffb347', shop: '#ffd27a' };

const DESCRIPTIONS: Record<MapNode['type'], string> = {
  combat: `胜利后获得金币、灯油 +${VICTORY_OIL.normal}，并从卡牌奖励中选一张；也可以跳过选牌。`,
  elite: `比普通战斗更强。胜利后获得金币、灯油 +${VICTORY_OIL.elite}、随机遗物，并从卡牌奖励中选一张。`,
  boss: '本章首领。胜利后获得金币、本角色稀有卡牌三选一，以及章节遗物三选一，然后前往下一章。',
  event: '可能遇到事件、普通战斗或商店，进入后揭晓。',
  shop: '购买卡牌、遗物、灯油，或付费移除一张牌。离开后可以回头再来，货架不变。',
  rest: `首次到达时点燃营火：灯油补满到 ${LAMP_OIL_MAX}，并可以休息、锻造或精简一次。之后营火熄灭，只能路过。`,
};

/** 每个地点之后能看到的状态说明。 */
function exploredNote(node: MapNode): string {
  if (node.type === 'rest') return '营火已经熄灭，可以路过。';
  if (node.type === 'shop' || node.mysteryType === 'shop') return '已经来过，可以再次进店。';
  return '已经探索，可以路过。';
}

function OilMeter({ run }: { run: RunState }) {
  const oil = run.lampOil ?? 0;
  return <span className={`oil-meter ${oil === 0 ? 'empty' : oil <= 2 ? 'low' : ''}`} title={`灯油：每走一段路消耗 1 点。耗尽后在黑暗中走路会失去生命。营火首次点燃时补满。`}>
    <b>灯油</b>
    <span className="oil-pips" aria-hidden="true">{Array.from({ length: LAMP_OIL_MAX }, (_, i) => <i key={i} className={i < oil ? 'full' : ''} />)}</span>
    <span>{oil}/{LAMP_OIL_MAX}</span>
  </span>;
}

export function JourneyMapScreen({ preview = false }: { preview?: boolean }) {
  const { run } = useGame();
  const [selectedId, selectNode] = useState<string | null>(null);
  useEffect(() => selectNode(null), [run?.chapter, run?.currentNodeId]);
  const noteScope = useMemo(() => run ? mapNoteScope(run) : null, [run?.recordId, run?.character, run?.seed, run?.chapter, run?.map]);
  const notes = useMapNotes(noteScope);
  const ink = useMapInk(noteScope, W, H);
  if (!run) return null;
  const map = run.map;
  const chapter = CHAPTERS[run.chapter];
  const here = journeyPosition(run);
  const selected = selectedId ? map.nodes[selectedId] : undefined;
  const explored = run.visited.length;
  return (
    <div className={`screen map-screen journey-map ${preview ? 'map-preview' : ''}`}
      onKeyDownCapture={event => {
        if (ink.editing && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); ink.stop(); }
      }}>
      <div className="map-heading-row">
        <div className="chapter-map-heading"><b>{chapter.label} · {chapter.name}</b><span>已探索 {explored} 处 · 当前第 {run.floor + 1} 层</span></div>
        <OilMeter run={run} />
        <div className="map-note-tools" role="group" aria-label="个人路线标注">
          <button className={`btn small map-pen ${ink.drawing ? 'active' : ''}`} aria-pressed={ink.drawing} onClick={() => ink.selectTool('pen')} title="自由绘制绿色计划路线，仅作个人参考">{ink.drawing ? '完成标注' : '绿色标注'}</button>
          <button className={`btn small map-eraser ${ink.erasing ? 'active' : ''}`} aria-pressed={ink.erasing} onClick={() => ink.selectTool('eraser')} title="擦去绿色笔迹中碰到的部分">{ink.erasing ? '完成擦除' : '橡皮擦'}</button>
          <button className="btn small ghost" disabled={!notes.length || !!ink.draft.length} onClick={() => noteScope && writeMapNotes(noteScope, notes.slice(0, -1))}>撤销一笔</button>
          <button className="btn small ghost" disabled={!notes.length || !!ink.draft.length} onClick={() => noteScope && writeMapNotes(noteScope, [])}>清空标注</button>
        </div>
      </div>
      <div className="map-legend">
        <span><b>{ICONS.combat}</b>战斗</span>
        <span><b>{ICONS.elite}</b>精英</span>
        <span><b>{ICONS.event}</b>问号</span>
        <span><b>{ICONS.shop}</b>商店</span>
        <span><b>{ICONS.rest}</b>营地</span>
        <span><b>{ICONS.boss}</b>首领</span>
        <span style={{ marginLeft: 'auto' }}>种子 {run.seed}</span>
      </div>
      <div className="map-route-layout">
        <div className="map-stage">
          <Backdrop id={chapter.mapArt} dim={0.68} />
          <div className="map-wrap grain">
            <JourneySvg run={run} here={here} selectedId={selectedId} onSelect={selectNode} notes={notes} ink={ink} preview={preview} />
          </div>
        </div>
        <JourneyPanel run={run} selected={selected} preview={preview} editing={ink.editing} onSelect={selectNode} />
      </div>
      <p className="subtitle" style={{ textAlign: 'center', margin: 0 }}>
        {ink.erasing ? '点击或划过绿线，只擦掉碰到的部分 · 右键或 Esc 结束擦除。'
          : ink.drawing ? notes.length >= MAX_MAP_STROKES ? '标注已满，请使用橡皮擦、撤销或清空后继续。' : '拖动绘制绿色计划路线 · 右键或 Esc 结束标注。'
            : preview ? '查看模式 · 方向键查看地点，关闭地图继续当前进度。'
              : '沿路可以往任意方向走，回到已探索的地点只是路过 · 方向键选择地点 · Enter 前往。'}
      </p>
    </div>
  );
}

function JourneySvg({ run, here, selectedId, onSelect, notes, ink, preview }: {
  run: RunState;
  here: string | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  notes: ReturnType<typeof useMapNotes>;
  ink: ReturnType<typeof useMapInk>;
  preview: boolean;
}) {
  const glow = useId().replace(/:/g, '');
  const map = run.map;
  const nodes = Object.values(map.nodes);
  const pos = (n: MapNode) => ({ x: (n.x ?? 0.5) * W, y: (n.y ?? 0.5) * H });
  const nodeRefs = useRef(new Map<string, SVGGElement>());
  const adjacent = new Set(here ? map.nodes[here]?.next ?? [] : []);
  const path = selectedId ? journeyPath(run, selectedId) : null;
  const pathSteps = new Set(path ? [here, ...path].slice(0, -1).map((id, i) => `${id}>${path[i]}`) : []);
  const focusNode = (id: string) => { onSelect(id); nodeRefs.current.get(id)?.focus({ preventScroll: true }); };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || ink.editing) return;
      const current = getState();
      if (current.busy || current.showTitle || (preview ? current.overlay?.kind !== 'map' : current.overlay || current.run?.screen !== 'map')) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable]')) return;
      const direction = ({ w: 'ArrowUp', a: 'ArrowLeft', s: 'ArrowDown', d: 'ArrowRight' } as Record<string, string>)[event.key.toLowerCase()] ?? event.key;
      const moving = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(direction);
      if (!moving && event.key !== 'Enter') return;
      if (!moving && target?.closest('button, a') && !target.closest('[data-map-enter]')) return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (event.repeat) return;
      const from = selectedId ?? here;
      if (!from) return;
      if (!moving) {
        if (!preview && selectedId && journeyPath(run, selectedId)) travel(selectedId);
        return;
      }
      if (!selectedId) { focusNode(from); return; }
      // 在按键方向上找最近的地点：方向夹角越小、距离越近越优先。
      const origin = pos(map.nodes[from]);
      const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[direction as 'ArrowUp']!;
      const best = nodes.filter(n => n.id !== from).map(n => {
        const p = pos(n);
        const dx = p.x - origin.x, dy = p.y - origin.y;
        const length = Math.hypot(dx, dy);
        const along = (dx * dir[0] + dy * dir[1]) / length;
        return { id: n.id, along, score: length * (2 - along) };
      }).filter(c => c.along > 0.35).sort((a, b) => a.score - b.score)[0];
      if (best) focusNode(best.id);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selectedId, here, ink.editing, preview, run]);
  const edges = nodes.flatMap(n => n.next.filter(id => id > n.id).map(id => [n, map.nodes[id]] as const));
  return (
    <svg className={`map-svg journey-svg ${ink.editing ? 'editing' : ''} ${ink.drawing ? 'drawing' : ''} ${ink.erasing ? 'erasing' : ''}`} viewBox={`0 0 ${W} ${H}`} {...ink.handlers}
      onClickCapture={event => { if (ink.editing) { event.preventDefault(); event.stopPropagation(); } }}
      onContextMenu={event => { if (ink.editing) { event.preventDefault(); event.stopPropagation(); ink.stop(); } }}>
      <defs>
        <radialGradient id={glow}>
          <stop offset="0%" stopColor="#ff7a2a" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#ff7a2a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <MapInk strokes={notes} draft={ink.draft} W={W} H={H} />
      {edges.map(([a, b]) => {
        const pa = pos(a), pb = pos(b);
        const lit = isExplored(run, a.id) && isExplored(run, b.id);
        const next = (a.id === here || b.id === here);
        const onPath = pathSteps.has(`${a.id}>${b.id}`) || pathSteps.has(`${b.id}>${a.id}`);
        return <line key={`${a.id}-${b.id}`} className={`map-edge ${lit ? 'lit' : ''} ${next ? 'next' : ''} ${onPath ? 'branch' : ''}`} x1={pa.x} y1={pa.y} x2={pb.x} y2={pb.y} />;
      })}
      {nodes.map(n => {
        const p = pos(n);
        const isHere = n.id === here;
        const known = isExplored(run, n.id);
        const reachable = !isHere && !!journeyPath(run, n.id);
        const r = n.type === 'boss' ? 30 : n.type === 'rest' ? 21 : 18;
        const encounter = n.type === 'boss' ? plannedEncounter(run, n) : undefined;
        const label = isHere ? '你在这里' : known && n.type === 'rest' ? '已熄' : adjacent.has(n.id) ? nodeTypeName(n.type) : '';
        return (
          <g key={n.id}
            ref={element => { if (element) nodeRefs.current.set(n.id, element); else nodeRefs.current.delete(n.id); }}
            className={`map-node ${isHere ? 'current' : ''} ${known ? 'visited' : ''} ${adjacent.has(n.id) ? 'available' : ''} ${!reachable && !isHere && !known ? 'unreached' : ''} ${selectedId === n.id ? 'selected' : ''} ${known && n.type === 'rest' ? 'spent-camp' : ''}`}
            transform={`translate(${p.x} ${p.y})`}
            onClick={() => onSelect(n.id)}
            onKeyDown={event => { if (event.key === ' ') { event.preventDefault(); onSelect(n.id); } }}
            role="button"
            tabIndex={n.id === (selectedId ?? here) ? 0 : -1}
            aria-pressed={selectedId === n.id}
            aria-label={`${nodeTypeName(n.type)}${isHere ? ' · 当前位置' : known ? ' · 已探索' : reachable ? ' · 可前往' : ''}${encounter ? ` · ${encounter.enemies.map(id => ENEMIES[id].name).join('、')}` : ''} · 查看详情`}>
            {n.type === 'boss' && <circle r="60" fill={`url(#${glow})`} />}
            <circle className="node-ring" r={r} />
            <text textAnchor="middle" dominantBaseline="central" fontSize={n.type === 'boss' ? 26 : 18} fill={COLORS[n.type] ?? '#e8d9b5'} fontWeight="700">{ICONS[n.type]}</text>
            {known && !isHere && n.type !== 'rest' && n.id !== run.map.entryId && <text className="explored-mark" x={r - 2} y={-r + 4} textAnchor="middle" fontSize="11">✓</text>}
            {label && <text y={-r - 7} textAnchor="middle" fontSize="11" fill={isHere ? '#ffd27a' : '#ffb347'}>{label}</text>}
          </g>
        );
      })}
    </svg>
  );
}

export function JourneyPanel({ run, selected, preview, editing, onSelect }: {
  run: RunState;
  selected: MapNode | undefined;
  preview: boolean;
  editing: boolean;
  onSelect: (id: string | null) => void;
}) {
  const here = journeyPosition(run);
  const path = selected ? journeyPath(run, selected.id) : null;
  const cost = path ? travelCost(run, path.length) : null;
  const known = selected ? isExplored(run, selected.id) : false;
  const encounter = selected?.type === 'boss' ? plannedEncounter(run, selected) : undefined;
  const enemies = encounter ? [...new Set(encounter.enemies)].map(id => ({ enemy: ENEMIES[id], count: encounter.enemies.filter(e => e === id).length })) : [];
  const canGo = !preview && !editing && run.screen === 'map' && !!path;
  return <aside className="route-panel" aria-label="地点与路程">
    <div className="route-panel-content">
      {selected ? <>
        <div className="route-panel-heading"><span>{selected.id === here ? '当前位置' : known ? '已探索' : '未探索'}</span><h3>{ICONS[selected.type]} {selected.id === run.map.entryId ? '入口营地' : nodeTypeName(selected.type)}</h3></div>
        {enemies.length > 0 && <section className="route-enemies" aria-label="遭遇敌人">
          <h4>敌方阵容 · 共 {encounter!.enemies.length} 名</h4>
          {enemies.map(({ enemy, count }) => <div className="route-enemy" key={enemy.id}><b>{enemy.name}{count > 1 ? ` ×${count}` : ''}</b><p>{enemy.description}</p></div>)}
        </section>}
        <section className="route-reward"><h4>{known ? '现在' : selected.type === 'rest' || selected.type === 'shop' ? '可以做什么' : '收获'}</h4><p>{known ? exploredNote(selected) : DESCRIPTIONS[selected.type]}</p></section>
        {selected.id !== here && <section className="route-outlook"><h4>路程</h4>
          {path && cost ? <><dl>
            <div><dt>距离</dt><dd>{path.length} 段路</dd></div>
            <div><dt>消耗灯油</dt><dd>{cost.oil}（剩 {(run.lampOil ?? 0) - cost.oil}）</dd></div>
            {cost.dark > 0 && <div><dt>黑暗中摸索</dt><dd className="danger">{cost.dark} 段 · 失去 {cost.hpLoss} 生命</dd></div>}
          </dl><p className="route-note">只能沿已探索的地点走过去，系统按最短路线计算。</p></>
            : <p className="route-note">还走不到这里：先探索与它相连的地点。</p>}
        </section>}
      </> : <div className="route-panel-empty">
        <h3>规划这段旅程</h3>
        <p>沿着道路可以往任意方向走，也可以回头。每走一段路消耗 1 点灯油，灯油耗尽后在黑暗中走路会失去生命。</p>
        <p>营地第一次点燃时补满灯油，并能休息、锻造或精简一次。探索得越多，奖励越多，敌人也越强。</p>
      </div>}
    </div>
    <div className="route-panel-actions">
      {selected && canGo && <button className="btn primary" data-map-enter aria-keyshortcuts="Enter" onClick={() => travel(selected.id)}>
        {known ? '前往' : '前往探索'} · {cost!.dark ? `灯油 ${cost!.oil}，失血 ${cost!.hpLoss}` : `灯油 −${cost!.oil}`} · Enter
      </button>}
      {selected && !canGo && <span className="route-note">{preview ? '查看模式 · 关闭地图继续当前进度' : selected.id === here ? '当前位置' : '暂时走不到这里'}</span>}
      {selected?.id !== run.map.bossId && <button className="btn small ghost" onClick={() => onSelect(run.map.bossId)}>查看本章首领</button>}
    </div>
  </aside>;
}

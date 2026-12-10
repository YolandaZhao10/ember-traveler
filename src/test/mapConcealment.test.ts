import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { RunState } from '../engine/types';
import { newRun } from '../engine/run';
import { plannedEncounter } from '../engine/encounters';
import { ENCOUNTERS, ENEMIES } from '../data/enemies';
import { generateMap } from '../engine/map';
import { makeRng } from '../engine/rng';
const fixture=vi.hoisted(()=>({run:null as RunState|null}));
vi.mock('../ui/store',()=>({useGame:()=>({run:fixture.run}),travel:vi.fn()}));
vi.mock('../ui/art',()=>({useArt:()=>({})}));
import { MapScreen, RoutePanel } from '../ui/screens/MapScreen';
import { JourneyPanel } from '../ui/screens/JourneyMapScreen';
/** 第四章仍用固定路线图；这里用同一套生成器检查旧面板。 */
const classicRun=(seed:string)=>{const run=newRun(seed);run.map=generateMap(makeRng(seed,'classic-map'),1);return run;};
it.each([false,true])('旅途地图查看模式=%s：普通、精英地点不泄露人数和敌名，首领仍可预览',preview=>{
 fixture.run=newRun('HIDDEN-ENCOUNTER');
 const html=renderToStaticMarkup(React.createElement(MapScreen,{preview}));
 for(const kind of ['战斗','精英']) {
  const labels=[...html.matchAll(new RegExp(`aria-label="(${kind}[^"]*)"`,'g'))].map(m=>m[1]);
  expect(labels.length).toBeGreaterThan(0);
  for(const label of labels)expect(label).toMatch(new RegExp(`^${kind}(?: · (?:可前往|已探索|当前位置))? · 查看详情$`));
 }
 expect(html).not.toMatch(/\d+ 名敌人/);
 expect(html).toMatch(/aria-label="首领 · [^"]+ · 查看详情"/);
});
it('旅途地图选中精英或战斗地点时不泄露阵容，选中首领时显示敌方资料',()=>{
 const run=newRun('HIDDEN-JOURNEY');
 for(const node of Object.values(run.map.nodes).filter(n=>n.type==='elite'||n.type==='combat')) {
  const html=renderToStaticMarkup(React.createElement(JourneyPanel,{run,selected:node,preview:false,editing:false,onSelect:()=>{}}));
  expect(html).not.toMatch(/敌方阵容|名敌人|遭遇敌人/);
  expect(html).toContain('收获');
 }
 const boss=renderToStaticMarkup(React.createElement(JourneyPanel,{run,selected:run.map.nodes[run.map.bossId],preview:false,editing:false,onSelect:()=>{}}));
 expect(boss).toContain('敌方阵容');
 for(const id of plannedEncounter(run,run.map.nodes[run.map.bossId])!.enemies)expect(boss).toContain(ENEMIES[id].name);
});
it.each(ENCOUNTERS.filter(e=>(e.chapter??1)===1 && (e.tier==='elite'||e.tier==='normal')).map(e=>e.id))('%s：选择节点后的详情也不泄露阵容，并保留收获和路线取舍',encounterId=>{
 const encounter=ENCOUNTERS.find(e=>e.id===encounterId)!;
 const run=classicRun('HIDDEN-PANEL');
 const selected=Object.values(run.map.nodes).find(n=>n.row===(encounter.minFloor??0))!;
 selected.type=encounter.tier==='elite'?'elite':'combat'; selected.encounterId=encounterId;
 expect(plannedEncounter(run,selected)).toBeDefined();
 for(const preview of [false,true]) {
  const html=renderToStaticMarkup(React.createElement(RoutePanel,{run,selected,preview,canEnter:true,reachable:true,onSelect:()=>{}}));
  expect(html).not.toMatch(/敌方阵容|名敌人|遭遇敌人/);
  for(const id of encounter.enemies)expect(html).not.toContain(ENEMIES[id].name);
  expect(html).toContain('收获'); expect(html).toContain('沿此分支');
 }
});
it('首领选中详情继续显示敌方资料',()=>{
 const run=newRun('HIDDEN-BOSS'),selected=run.map.nodes[run.map.bossId];
 const html=renderToStaticMarkup(React.createElement(RoutePanel,{run,selected,preview:false,canEnter:false,reachable:true,onSelect:()=>{}}));
 expect(html).toContain('敌方阵容');
 for(const id of plannedEncounter(run,selected)!.enemies)expect(html).toContain(ENEMIES[id].name);
});
it('问号预览只说明三种可能，不提前揭示类型、阵容或商店库存，也不改随机状态',()=>{
 const run=classicRun('HIDDEN-MYSTERY'),selected=Object.values(run.map.nodes).find(n=>n.type==='event')!;
 const before=structuredClone(run);
 for(const preview of [false,true]) {
  const html=renderToStaticMarkup(React.createElement(RoutePanel,{run,selected,preview,canEnter:true,reachable:true,onSelect:()=>{}}));
  expect(html).toContain('可能遇到事件、普通战斗或商店');
  expect(html).toContain('已知商店');
  expect(html).not.toMatch(/敌方阵容|名敌人|遭遇敌人/);
 }
 expect(run).toEqual(before);
});

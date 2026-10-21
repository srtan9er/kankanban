import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tutorialCards} from '../src/core/tutorial-template.ts';
import {ensureTutorial} from '../src/core/tutorial.ts';
import {uiText} from '../src/i18n/text.ts';
import {openSession} from '../src/core/workspace.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {validInk} from '../src/core/drawing.ts';

test('the removed B undo chapter and its practice cards are not recreated',()=>{
 assert.ok(tutorialCards.every(c=>!['b7','b7_a','b7_b'].includes(c.key)));
});

test('the authored edition retains renamed pages, deletions, ordering and the added task',()=>{
 const get=(key:string)=>tutorialCards.find(c=>c.key===key)!;
 assert.equal(uiText(get('a1').title),'1A · 第一张卡片！');
 assert.equal(tutorialCards.some(c=>c.key==='a3_extend'),false);
 assert.deepEqual(tutorialCards.filter(c=>c.parent==='a4').map(c=>c.key),['a4_target']);
 assert.equal(get('a4_move').parent,'a4_target');
 assert.equal(uiText(get('a8_coffee').title),'Buy Me some Token...');
 assert.ok(tutorialCards.some(c=>uiText(c.title)==='安装kankanban软件'));
});
test('authored ink survives new tutorial creation with fresh identities and local card bindings',()=>{
 const s=openSession('/authored-guide',{ops:createMemoryFs().ops});
 ensureTutorial(s);ensureTutorial(s,undefined,0);
 const planes=[...s.state.cards.values()].filter(c=>c.title==='6A · 灵感平面');
 assert.equal(planes.length,2);
 for(const plane of planes){
  assert.ok(validInk(plane.doodle));assert.equal(plane.doodle!.strokes.length,14);
  const children=new Set((s.state.children.get(plane.id) ?? []).map(c=>c.id));
  const strokes=new Set(plane.doodle!.strokes.map(c=>c.id));
  assert.equal(plane.doodle!.groups?.[0]?.cards.length,4);
  assert.ok(plane.doodle!.groups!.every(g=>g.cards.every(id=>children.has(id))&&g.strokes.every(id=>strokes.has(id))));
 }
 assert.notEqual(planes[0]!.doodle!.id,planes[1]!.doodle!.id);
 assert.notEqual(planes[0]!.doodle!.strokes[0]!.id,planes[1]!.doodle!.strokes[0]!.id);
});

test('the latest author edits stay intact and A teaches undo locally before graduation',()=>{
 const get=(key:string)=>tutorialCards.find(c=>c.key===key)!;
 assert.match(uiText(get('a1').content),/左键单击标题/);
 assert.match(uiText(get('a1_windows').content),/编辑模式下可以用右键直接移动窗口/);
 assert.equal(uiText(get('a2_lists').content),'- 一本书\n- 一杯茶\n\n1. 选个座位\n2. 开始阅读');
 assert.equal(uiText(get('a2_quote').content),'> 本喵明明什么坏事都没有干喵~ ——《尼古喵喵》\n> “给我去看！本世纪最朋克的番剧。”——我自己说的\n');
 const chapters=tutorialCards.filter(c=>c.parent==='faceA');
 assert.equal(chapters.length,9);assert.equal(chapters.at(-2)?.key,'a9');assert.equal(chapters.at(-1)?.key,'a8');
 assert.equal(uiText(get('a9').title),'8A · 撤销与重做');assert.equal(uiText(get('a8').title),'9A · 出师！');
 const text=uiText(get('a9').content);assert.match(text,/Ctrl\+Z/);assert.match(text,/Ctrl\+Y/);assert.match(text,/Ctrl\+Shift\+Z/);assert.match(text,/涂鸦/);assert.match(text,/删除/);
 assert.equal(tutorialCards.filter(c=>c.parent==='a9').length,1);
 assert.equal(get('a9_trash').parent,'a9');assert.equal(get('a9_trash').role,'practice');
});

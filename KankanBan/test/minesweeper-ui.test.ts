import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {extensionView} from '../src/webview/extension-views.tsx';
import {ExtensionWindow} from '../src/webview/ExtensionWindow.tsx';
import {WorkspaceController} from '../src/webview/controller.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession} from '../src/core/workspace.ts';
import {emptyViewState} from '../src/core/view-state.ts';
import {newGame,readGame,play} from '../src/extensions/minesweeper/game.ts';
import {uiText} from '../src/i18n/text.ts';

Object.assign(globalThis,{ResizeObserver:class{observe(){}disconnect(){}},requestAnimationFrame:(fn:FrameRequestCallback)=>setTimeout(()=>fn(0),0),cancelAnimationFrame:clearTimeout});
test('minesweeper has a registered extension view',()=>assert.ok(extensionView('minesweeper')));

async function fixture(run:(f:{host:HTMLElement;c:WorkspaceController;drags:unknown[]})=>Promise<void>){
 const buffer=createBufferedFs(),view=emptyViewState(),game=newGame('easy',9);view.extensions={minesweeper:{installed:true,enabled:true,config:{game}}};
 const c=new WorkspaceController(openSession('/mine-ui',{ops:buffer.ops}),view,buffer,toAsync(createMemoryFs().ops));await c.attachExtensions();
 const host=document.createElement('div'),root=createRoot(host),drags:unknown[]=[];document.body.append(host);
 try{
  await act(async()=>root.render(createElement('div',null,...['one','two'].map(key=>createElement(ExtensionWindow,{key,controller:c,windowId:`ext-minesweeper__${key}`,send:r=>c.execute(r),close:()=>{},startDrag:(_id,event,mode)=>{drags.push({button:event.button,mode});}})))));
  await run({host,c,drags});
 }finally{await act(async()=>root.unmount());host.remove();}
}
const press=(target:Element,button:number)=>{const event=new MouseEvent('pointerdown',{bubbles:true,cancelable:true,button,buttons:button===2?2:1});Object.defineProperty(event,'pointerId',{value:1});target.dispatchEvent(event);};

test('right click flags exactly once without dragging the window, left click reveals and every window updates',()=>fixture(async f=>{
 const panels=[...f.host.querySelectorAll<HTMLElement>('.minesweeper-panel')];assert.equal(panels.length,2);
 const cell=(panel:HTMLElement,index:number)=>panel.querySelector<HTMLButtonElement>(`[data-mine-cell="${index}"]`)!;
 await act(async()=>press(cell(panels[0]!,0),2));
 assert.deepEqual(readGame(f.c.view.extensions!.minesweeper!.state!.value.game).flags,[0]);assert.equal(cell(panels[1]!,0).dataset.state,'flagged');assert.equal(f.drags.length,0);
 const context=new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2});await act(async()=>cell(panels[0]!,0).dispatchEvent(context));assert.ok(context.defaultPrevented);assert.equal(readGame(f.c.view.extensions!.minesweeper!.state!.value.game).flags.length,1);
 await act(async()=>press(cell(panels[0]!,0),2));await act(async()=>cell(panels[0]!,40).click());
 assert.equal(cell(panels[1]!,40).dataset.state,'revealed');assert.equal(f.drags.length,0);
 await act(async()=>press(panels[0]!.querySelector('.minesweeper-status')!,2));assert.deepEqual(f.drags,[{button:2,mode:'window-desktop'}]);
}));

test('keyboard focus and flag controls work without Tab; a new game resets both windows',()=>fixture(async f=>{
 const first=f.host.querySelector<HTMLElement>('.minesweeper-panel')!,button=first.querySelector<HTMLButtonElement>('[data-mine-cell="0"]')!;
 await act(async()=>button.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'ArrowRight'})));assert.equal(document.activeElement,first.querySelector('[data-mine-cell="1"]'));
 await act(async()=>document.activeElement!.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'f'})));assert.deepEqual(readGame(f.c.view.extensions!.minesweeper!.state!.value.game).flags,[1]);
 await act(async()=>first.querySelector('[data-mine-cell="40"]')!.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key:'Enter'})));assert.equal(first.querySelector<HTMLElement>('[data-mine-cell="40"]')!.dataset.state,'revealed');
 const id=readGame(f.c.view.extensions!.minesweeper!.state!.value.game).id;
 await act(async()=>first.querySelector<HTMLButtonElement>('.minesweeper-new')!.click());
 const game=readGame(f.c.view.extensions!.minesweeper!.state!.value.game);assert.notEqual(game.id,id);assert.equal(game.flags.length,0);assert.equal(game.phase,'ready');assert.equal(f.host.querySelectorAll('[data-state="flagged"]').length,0);
}));

test('winning and losing show clear results and stop further board input',()=>fixture(async f=>{
 let game=play(readGame(f.c.view.extensions!.minesweeper!.state!.value.game),'reveal',40);
 for(let i=0;i<game.field!.length;i++)if(game.field![i]!==9)game=play(game,'reveal',i);
 await act(async()=>{await f.c.execute({kind:'extension-state',id:'minesweeper',state:{version:1,value:{game}}});});
 assert.ok(f.host.textContent!.includes(uiText('extension/minesweeper.won')));assert.ok([...f.host.querySelectorAll<HTMLButtonElement>('[data-mine-cell]')].every(cell=>cell.disabled));
 game=play(newGame('easy',9),'reveal',40);game=play(game,'reveal',game.field!.indexOf(9));
 await act(async()=>{await f.c.execute({kind:'extension-state',id:'minesweeper',state:{version:1,value:{game}}});});
 assert.ok(f.host.textContent!.includes(uiText('extension/minesweeper.lost')));assert.equal(f.host.querySelectorAll('[data-state="hit"]').length,2);
}));

test('game undo shortcuts cannot escape into the workspace card-tree undo handler',()=>fixture(async f=>{
 let escaped=0;const listener=()=>{escaped++;};document.addEventListener('keydown',listener);
 try{
  const panel=f.host.querySelector<HTMLElement>('.minesweeper-panel')!;
  for(const target of [panel.querySelector('[data-mine-cell="0"]')!,panel.querySelector('.minesweeper-new')!])for(const key of ['z','y']){
   const event=new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key,ctrlKey:true});await act(async()=>target.dispatchEvent(event));assert.ok(event.defaultPrevented);
  }
  assert.equal(escaped,0);
 }finally{document.removeEventListener('keydown',listener);}
}));

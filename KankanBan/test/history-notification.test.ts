import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {HistoryNotification} from '../src/webview/UndoControl.tsx';
import {editorHistoryFeedback,LOCAL_EDITOR_HISTORY,type LocalHistoryFeedback} from '../src/webview/history-feedback.ts';
test('editor undo feedback carries bounded excerpts and no-op input emits no notification',()=>{
 const host=document.createElement('div'),received:LocalHistoryFeedback[]=[];host.addEventListener(LOCAL_EDITOR_HISTORY,event=>received.push((event as CustomEvent<LocalHistoryFeedback>).detail));
 editorHistoryFeedback(host,false,'old '.repeat(100),'new '.repeat(100));editorHistoryFeedback(host,true,'same','same');
 assert.equal(received.length,1);assert.equal(received[0]?.direction,'undo');assert.ok(received[0]!.before.length<=60);assert.ok(received[0]!.after.length<=60);
});

test('undo and redo notifications show action and card name without dumping Markdown changes',async()=>{
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 const entry={key:'edit-body',cardId:'issue',kind:'修改正文',title:'问题汇总',detail:'1 请312312 - 1 - 2 - 3 asdf > 1123 → > 12312 **修改后正文**'};
 try{
  await act(async()=>root.render(createElement(HistoryNotification,{notice:null,manager:true})));
  for(const direction of ['undo','redo'] as const){
   await act(async()=>root.render(createElement(HistoryNotification,{notice:{key:direction,direction,entry},manager:true})));
   const status=host.querySelector('[role=status]')!;
   assert.equal(status.textContent,`${direction==='undo'?'已撤销':'已重做'}：修改正文问题汇总`);
   assert.equal(status.querySelector('.history-notification-card')?.textContent,'问题汇总');
   assert.ok(!status.textContent!.includes('312312'));
   assert.ok(!status.textContent!.includes('→'));
  }
 }finally{await act(async()=>root.unmount());host.remove();}
});
test('notifications stack upward, keep three active messages, and fade the oldest on overflow',async context=>{
 context.mock.timers.enable({apis:['setTimeout','Date']});
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 const render=async(n:number)=>act(async()=>root.render(createElement(HistoryNotification,{notice:{key:`notice-${n}`,direction:'undo',entry:{key:`edit-${n}`,cardId:'a',kind:'修改正文',title:`Card ${n}`,detail:''}},manager:true})));
 try{
  await act(async()=>root.render(createElement(HistoryNotification,{notice:null,manager:true})));
  for(let n=1;n<=4;n++)await render(n);
  const active=()=>Array.from(host.querySelectorAll('.history-notification:not(.is-leaving)'));
  assert.deepEqual(active().map(node=>node.querySelector('.history-notification-card')?.textContent),['Card 4','Card 3','Card 2']);
  assert.deepEqual(active().map(node=>(node as HTMLElement).style.getPropertyValue('--notification-offset')),['0','1','2']);
  assert.equal(host.querySelector('.is-leaving .history-notification-card')?.textContent,'Card 1');
  await act(async()=>context.mock.timers.tick(200));
  assert.equal(host.querySelectorAll('.history-notification').length,3);
  await render(4);assert.equal(active().length,3,'repeated snapshot must not duplicate a notice');
  for(let n=5;n<=10;n++)await render(n);
  assert.equal(active().length,3);assert.equal(host.querySelectorAll('.is-leaving').length,1,'rapid input bounds exiting messages too');
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('each notification expires independently and fades before removal',async context=>{
 context.mock.timers.enable({apis:['setTimeout','Date']});
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 const render=async(n:number)=>act(async()=>root.render(createElement(HistoryNotification,{notice:{key:`expiry-${n}`,direction:'undo',entry:{key:`edit-${n}`,cardId:'a',kind:'修改正文',title:`Card ${n}`,detail:''}},manager:true,duration:1000})));
 try{
  await act(async()=>root.render(createElement(HistoryNotification,{notice:null,manager:true,duration:1000})));
  await render(1);await act(async()=>context.mock.timers.tick(500));await render(2);
  await act(async()=>context.mock.timers.tick(500));
  assert.equal(host.querySelector('.is-leaving .history-notification-card')?.textContent,'Card 1');
  assert.equal(host.querySelector('.history-notification:not(.is-leaving) .history-notification-card')?.textContent,'Card 2');
  await act(async()=>context.mock.timers.tick(200));assert.equal(host.querySelectorAll('.history-notification').length,1);
  await act(async()=>context.mock.timers.tick(300));assert.equal(host.querySelectorAll('.is-leaving').length,1);
  await act(async()=>context.mock.timers.tick(200));assert.equal(host.querySelector('.history-notification'),null);
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('history feedback permits an explicit duration and has no extra buttons',async context=>{
 context.mock.timers.enable({apis:['setTimeout','Date']});
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 try{
  await act(async()=>root.render(createElement(HistoryNotification,{notice:null,manager:true,duration:20})));
  assert.equal(host.textContent,'');
  const notice={key:'notice-1',direction:'undo' as const,entry:{key:'edit-1',cardId:'a',kind:'修改正文',title:'A',detail:'before → after'}};
  await act(async()=>root.render(createElement(HistoryNotification,{notice,manager:true,duration:20})));
  assert.match(host.querySelector('[role=status]')?.textContent??'',/已撤销.*修改正文.*A/);assert.equal(host.querySelector('button'),null);
  await act(async()=>context.mock.timers.tick(20));assert.ok(host.querySelector('.is-leaving'));
  await act(async()=>context.mock.timers.tick(200));assert.equal(host.querySelector('[role=status]'),null);
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('notifications persist by default until the message itself is clicked',async context=>{
 context.mock.timers.enable({apis:['setTimeout','Date']});
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 try{
  await act(async()=>root.render(createElement(HistoryNotification,{notice:null,manager:true})));
  const notice={key:'persistent',direction:'undo' as const,entry:{key:'persistent-edit',cardId:'a',kind:'修改正文',title:'A',detail:''}};
  await act(async()=>root.render(createElement(HistoryNotification,{notice,manager:true})));
  await act(async()=>context.mock.timers.tick(60_000));
  assert.ok(host.querySelector('.history-notification:not(.is-leaving)'),'no automatic expiry unless requested');
  assert.equal(host.querySelector('button'),null,'no separate dismiss button');
  await act(async()=>(host.querySelector('.history-notification') as HTMLElement).click());
  await act(async()=>context.mock.timers.tick(200));
  assert.equal(host.querySelector('.history-notification'),null);
  await act(async()=>root.render(createElement(HistoryNotification,{notice,manager:true})));
  assert.equal(host.querySelector('.history-notification'),null,'dismissed unchanged messages stay dismissed');
 }finally{await act(async()=>root.unmount());host.remove();}
});

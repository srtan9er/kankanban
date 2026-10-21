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
test('history feedback is a passive transient notification, with no undo button or next-operation row',async()=>{
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);
 try{
  await act(async()=>root.render(createElement(HistoryNotification,{notice:null,manager:true,duration:20})));
  assert.equal(host.textContent,'');
  const notice={key:'notice-1',direction:'undo' as const,entry:{key:'edit-1',cardId:'a',kind:'修改正文',title:'A',detail:'before → after'}};
  await act(async()=>root.render(createElement(HistoryNotification,{notice,manager:true,duration:20})));
  assert.match(host.querySelector('[role=status]')?.textContent??'',/已撤销.*修改正文.*A/);assert.equal(host.querySelector('button'),null);
  await act(async()=>new Promise(resolve=>setTimeout(resolve,30)));assert.equal(host.querySelector('[role=status]'),null);
 }finally{await act(async()=>root.unmount());host.remove();}
});

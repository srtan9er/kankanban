import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {MessageProvider} from '../src/webview/MessageCenter.tsx';
import {OperationNotifications} from '../src/webview/OperationNotifications.tsx';
import {OperationFeedbackHub} from '../src/webview/operation-feedback.ts';

test('operation progress updates one toast; AI details open by action and remain plain text',async()=>{
 const host=document.createElement('div'),root=createRoot(host),source=new OperationFeedbackHub();document.body.append(host);
 try{
  await act(async()=>root.render(createElement(MessageProvider,{manager:true,children:createElement(OperationNotifications,{source,manager:true})})));
  for(let n=0;n<3;n++)await act(async()=>source.publish({id:'images',kind:'info',text:`Progress ${n}`}));
  assert.equal(host.querySelectorAll('.app-message').length,1);assert.equal(host.querySelector('.app-message')?.textContent,'Progress 2');
  await act(async()=>source.clear('images'));assert.equal(host.querySelector('.app-message'),null);
  await act(async()=>source.publish({id:'ai:test',kind:'success',text:'Test AI updated 1 card',actor:{kind:'ai',id:'test',name:'Test AI'},timestamp:1000,cardCount:1,changes:[{key:'change',cardId:'card',title:'<script>title</script>',kind:'修改正文',detail:'before → <img src=x>'}]}));
  await act(async()=>(host.querySelector('.message-action') as HTMLButtonElement).click());
  const dialog=host.querySelector('[role=dialog]');assert.ok(dialog);assert.match(dialog.textContent!,/Test AI/);assert.match(dialog.textContent!,/before → <img src=x>/);assert.equal(dialog.querySelector('script,img'),null);assert.equal(host.querySelector('.app-message'),null);
  await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Escape'})));assert.equal(host.querySelector('[role=dialog]'),null);
 }finally{await act(async()=>root.unmount());host.remove();}
});

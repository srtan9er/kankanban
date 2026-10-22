import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {MessageStore,postMessage} from '../src/webview/messages.ts';
import {MessageNotice,MessageProvider,MessageCenter} from '../src/webview/MessageCenter.tsx';

test('keyed updates keep position, refresh the three-second deadline, and only errors persist',()=>{
 const store=new MessageStore();store.upsert({id:'page',text:'100%'},10);store.upsert({id:'error',text:'disk',kind:'error'},20);
 for(let n=101;n<150;n++)store.upsert({id:'page',text:`${n}%`},n);
 assert.deepEqual(store.snapshot().map(item=>item.id),['error','page']);assert.equal(store.snapshot()[1]?.text,'149%');
 assert.equal(store.snapshot()[1]?.expiresAt,3149);store.advance(3148);assert.equal(store.snapshot()[1]?.exitAt,undefined);
 store.advance(3149);assert.equal(store.snapshot()[1]?.exitAt,3149);store.advance(3349);assert.equal(store.snapshot().length,1);assert.equal(store.snapshot()[0]?.expiresAt,Infinity);
 store.upsert({id:'page',text:'150%'},3350);
 store.upsert({id:'third',text:'third'});store.upsert({id:'fourth',text:'fourth'});
 assert.equal(store.snapshot().filter(item=>item.exitAt===undefined).length,3);assert.equal(store.snapshot().filter(item=>item.exitAt!==undefined).length,1);
});

test('one provider renders errors and posted updates in a shared queue, dismisses by click and clears resolved errors',async context=>{
 context.mock.timers.enable({apis:['setTimeout','Date']});
 const host=document.createElement('div'),root=createRoot(host);document.body.append(host);let clicks=0;
 const render=async(error:string)=>act(async()=>root.render(createElement('div',{onClick:()=>clicks++},createElement(MessageProvider,{manager:true,children:createElement(MessageNotice,{id:'save',text:error})}))));
 try{
  await render('save failed');await act(async()=>postMessage({id:'page',text:'100%'}));
  const page=host.querySelector('[data-message-id=page]');
  await act(async()=>postMessage({id:'page',text:'150%'}));assert.equal(host.querySelectorAll('.app-messages').length,1);assert.equal(host.querySelectorAll('.app-message').length,2);assert.equal(host.querySelector('[data-message-id=page]'),page);
  assert.equal(page?.textContent,'150%');assert.equal(host.querySelector('[role=alert]')?.textContent,'save failed');
  await act(async()=>(host.querySelector('[data-message-id=save]') as HTMLElement).click());await act(async()=>context.mock.timers.tick(200));
  assert.equal(clicks,0,'dismissing must not activate the window/body underneath');assert.equal(host.querySelector('[role=alert]'),null);
  await render('save failed');assert.equal(host.querySelector('[role=alert]'),null,'same state is not republished');
  await render('new failure');assert.equal(host.querySelector('[role=alert]')?.textContent,'new failure');
  await render('');assert.equal(host.querySelector('[role=alert]'),null,'successful save clears the error');
  await act(async()=>(page as HTMLElement).dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:'Enter'})));await act(async()=>context.mock.timers.tick(200));assert.equal(host.querySelector('.app-message'),null);
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('retry remains visible while pending and a failed retry updates the same error',async()=>{
 const host=document.createElement('div'),root=createRoot(host),store=new MessageStore();document.body.append(host);
 let reject!:(error:Error)=>void,calls=0;
 const action={label:'Retry',run:()=>{calls++;return new Promise<void>((_,fail)=>{reject=fail;});}};
 store.upsert({id:'save',text:'failed',kind:'error',action});
 try{
  await act(async()=>root.render(createElement(MessageCenter,{store})));
  await act(async()=>(host.querySelector('button') as HTMLButtonElement).click());assert.equal(calls,1);assert.ok(host.querySelector('[role=alert]'));assert.equal((host.querySelector('button') as HTMLButtonElement).disabled,true);
  await act(async()=>reject(new Error('still failed')));assert.equal(store.snapshot().length,1);assert.match(host.querySelector('[role=alert]')!.textContent!,/still failed/);
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('an older retry cannot clear or overwrite a newer message with the same key',async()=>{
 const host=document.createElement('div'),root=createRoot(host),store=new MessageStore();document.body.append(host);let finish!:()=>void;
 store.upsert({id:'save',text:'first failure',kind:'error',action:{label:'Retry',run:()=>new Promise<void>(resolve=>{finish=resolve;})}});
 try{
  await act(async()=>root.render(createElement(MessageCenter,{store})));await act(async()=>(host.querySelector('button') as HTMLButtonElement).click());
  await act(async()=>store.upsert({id:'save',text:'newer failure',kind:'error'}));await act(async()=>finish());
  assert.equal(host.querySelector('[role=alert]')?.textContent,'newer failure');
 }finally{await act(async()=>root.unmount());host.remove();}
});

test('messages with different heights stack above each other without overlapping',async()=>{
 const host=document.createElement('div'),root=createRoot(host),store=new MessageStore();document.body.append(host);
 const original=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'offsetHeight')!;
 Object.defineProperty(HTMLElement.prototype,'offsetHeight',{configurable:true,get(){return ({short:20,long:80,third:30} as Record<string,number>)[(this as HTMLElement).dataset.messageId??'']??0;}});
 try{
  store.upsert({id:'short',text:'short'});store.upsert({id:'long',text:'long error',kind:'error'});store.upsert({id:'third',text:'third'});
  await act(async()=>root.render(createElement(MessageCenter,{store})));
  const offsets=Array.from(host.querySelectorAll<HTMLElement>('.app-message')).map(node=>node.style.getPropertyValue('--message-y'));
  assert.deepEqual(offsets,['0px','36px','122px']);
 }finally{Object.defineProperty(HTMLElement.prototype,'offsetHeight',original);await act(async()=>root.unmount());host.remove();}
});

test('hidden feedback still expires normal messages, while errors remain until clicked',async context=>{
 context.mock.timers.enable({apis:['setTimeout','Date']});
 const host=document.createElement('div'),root=createRoot(host),store=new MessageStore();document.body.append(host);
 const render=async(hidden:boolean)=>act(async()=>root.render(createElement(MessageCenter,{store,hidden})));
 try{
  store.upsert({id:'info',text:'info'});store.upsert({id:'success',text:'saved',kind:'success'});store.upsert({id:'error',text:'failed',kind:'error'});
  await render(true);assert.equal(host.textContent,'');
  await act(async()=>context.mock.timers.tick(3000));await act(async()=>context.mock.timers.tick(200));
  await render(false);assert.equal(host.querySelectorAll('.app-message').length,1);assert.equal(host.querySelector('[role=alert]')?.textContent,'failed');
  await act(async()=>context.mock.timers.tick(60_000));assert.ok(host.querySelector('[role=alert]'));
  await act(async()=>(host.querySelector('.app-message') as HTMLElement).click());await act(async()=>context.mock.timers.tick(200));assert.equal(host.textContent,'');
 }finally{await act(async()=>root.unmount());host.remove();}
});

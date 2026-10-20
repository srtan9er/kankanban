import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {installTabFocusGuard,wasTabFocusGuarded} from '../src/webview/tab-focus-guard.ts';

test('all ordinary Tab variants cancel default focus traversal across app controls',()=>{
 const pane=document.createElement('div');pane.innerHTML='<button>a</button><input/><textarea></textarea><select><option>a</option></select><div contenteditable="true" tabindex="0">text</div>';document.body.append(pane);const dispose=installTabFocusGuard(document);
 try{for(const target of pane.children)for(const modifiers of [{},{shiftKey:true},{ctrlKey:true},{altKey:true}]){
  (target as HTMLElement).focus();const active=document.activeElement,event=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true,...modifiers});
  assert.equal(target.dispatchEvent(event),false);assert.equal(event.defaultPrevented,true);assert.equal(wasTabFocusGuarded(event),true);assert.equal(document.activeElement,active);
 }}finally{dispose();pane.remove();}
});
test('capturing the default does not suppress local key handlers even when bubbling stops',()=>{
 const target=document.createElement('button');document.body.append(target);const dispose=installTabFocusGuard(document);let seen=false,cancelled=false,marked=false;
 target.addEventListener('keydown',event=>{seen=true;cancelled=event.defaultPrevented;marked=wasTabFocusGuarded(event);event.stopPropagation();});
 try{const event=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});target.dispatchEvent(event);assert.equal(seen,true);assert.equal(cancelled,true);assert.equal(marked,true);assert.equal(event.defaultPrevented,true);}finally{dispose();target.remove();}
});
test('non-Tab keys and other handlers cancellation stay distinguishable and cleanup removes the guard',()=>{
 const first=(event:Event)=>event.preventDefault();window.addEventListener('keydown',first,true);const dispose=installTabFocusGuard(document);
 try{const event=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});document.body.dispatchEvent(event);assert.equal(wasTabFocusGuarded(event),false);}finally{window.removeEventListener('keydown',first,true);dispose();}
 const remove=installTabFocusGuard(document);const enter=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});document.body.dispatchEvent(enter);assert.equal(enter.defaultPrevented,false);remove();
 const tab=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});document.body.dispatchEvent(tab);assert.equal(tab.defaultPrevented,false);assert.equal(wasTabFocusGuarded(tab),false);
});
test('the shared webview startup installs the guard before booting manager, card and extension views',()=>{
 const source=readFileSync(new URL('../src/webview/main.tsx',import.meta.url),'utf8');assert.match(source,/import\s*\{installTabFocusGuard\}\s*from\s*['"]\.\/tab-focus-guard\.ts['"]/);assert.ok(source.indexOf('installTabFocusGuard(document)')<source.indexOf('async function boot('));
});
test('separate window documents install independently and repeated setup does not duplicate the handler',()=>{
 const other=new JSDOM('<input/>'),first=installTabFocusGuard(document),same=installTabFocusGuard(document),second=installTabFocusGuard(other.window.document);
 try{
  assert.equal(same,first);first();
  const local=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}),remote=new other.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});
  document.body.dispatchEvent(local);other.window.document.body.dispatchEvent(remote);assert.equal(local.defaultPrevented,false);assert.equal(remote.defaultPrevented,true);assert.equal(wasTabFocusGuarded(remote),true);
 }finally{first();second();other.window.close();}
});

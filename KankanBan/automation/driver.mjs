import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {uiText} from '../src/i18n/text.ts';
import {dragPath,screenPoint,clickGestureDelay} from './model.mjs';
export const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function until(check,label,timeout=10000){
 const end=Date.now()+timeout;let last;
 do{try{const value=await check();if(value)return value;}catch(error){last=error;}await pause(50);}while(Date.now()<end);
 throw new Error(uiText('automation.timeout',{arg0:label}),{cause:last});
}
export class DesktopInput{
 constructor(pid,record=()=>{}){
  this.sequence=0;this.pending=new Map();this.record=record;this.bound=false;
  this.child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./native.ps1',import.meta.url))],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  this.stderr='';this.child.stderr.on('data',chunk=>{this.stderr=(this.stderr+chunk).slice(-16000);});
  this.closed=new Promise(resolve=>this.child.once('close',resolve));
  createInterface({input:this.child.stdout}).on('line',line=>{
   try{const reply=JSON.parse(line),pending=this.pending.get(reply.id);if(!pending)return;clearTimeout(pending.timer);this.pending.delete(reply.id);reply.error?pending.reject(new Error(uiText('automation.nativeError',{arg0:reply.error}))):pending.resolve(reply.value);}catch{}
  });
  const failed=error=>{this.failure??=error;for(const entry of this.pending.values()){clearTimeout(entry.timer);entry.reject(error);}this.pending.clear();};
  this.child.on('error',failed);this.child.stdin.on('error',failed);this.child.on('exit',(code,signal)=>{this.record({kind:'bridge-exit',code,signal,stderr:this.stderr});failed(new Error(uiText('automation.nativeError',{arg0:this.stderr||'bridge_exit:'+code})));});
  this.ready=this.call('bind',{pid}).then(value=>{this.bound=true;this.doubleClickMs=value.doubleClickMs;});
 }
 call(op,args={}){
  if(this.failure)return Promise.reject(this.failure);
  if(this.cancelled&&op!=='release')return Promise.reject(new Error(uiText('automation.cancelled')));
  const id=++this.sequence;this.record({kind:'native',op,...args});
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error(uiText('automation.timeout',{arg0:op})));},10000);this.pending.set(id,{resolve,reject,timer});this.child.stdin.write(JSON.stringify({id,op,...args})+'\n',error=>{if(error){clearTimeout(timer);this.pending.delete(id);reject(error);}});});
 }
 async windows(){await this.ready;return this.call('windows');}
 async rect(info){return until(async()=>{const windows=await this.windows();return windows.find(w=>w.handle===info.handle);},info.label);}
 async focus(info){await this.ready;const result=await this.call('focus',{handle:info.handle});this.record({kind:'focus-ready',...result});}
 async point(target,locator){
  const box=await locator.boundingBox();if(!box)throw new Error(uiText('automation.notReady'));
  const native=await this.rect(target.info);this.record({kind:'target-geometry',handle:target.info.handle,box,native});return screenPoint(native,box);
 }
 async click(target,locator,{button='left',count=1}={}){
  await this.ready;if(count===2)await pause(clickGestureDelay(this.lastClickAt,Date.now(),this.doubleClickMs));
  await locator.waitFor({state:'visible'});await until(()=>locator.isEnabled(),'control-enabled');await this.focus(target.info);const point=await this.point(target,locator);
  await this.call('mouse',{...point,action:'move'});
  for(let i=0;i<count;i++){await this.call('mouse',{...point,handle:target.info.handle,action:'down',button});await pause(35);await this.call('mouse',{...point,action:'up',button});this.lastClickAt=Date.now();if(i+1<count)await pause(90);}
 }
 async chord(info,keys){
  await this.focus(info);const pressed=[];let failure;
  try{for(const key of keys){await this.call('key',{key,up:false});pressed.push(key);}}catch(error){failure=error;}
  finally{for(const key of pressed.reverse()){try{await this.call('key',{key,up:true});}catch(error){failure??=error;}}}
  if(failure)throw failure;
 }
 async text(info,text){await this.focus(info);await this.call('text',{text});}
 async arrange(info,rect){await this.ready;this.record({kind:'fixture',operation:'arrange-window',handle:info.handle,...rect});await this.call('arrange',{handle:info.handle,...rect});}
 async dragTo(target,position,recordFrame=()=>{}){
  await this.focus(target.info);const from=await this.point(target,target.page.locator('.title')),rect=await this.rect(target.info),to={x:from.x+position.x-rect.x,y:from.y+position.y-rect.y};
  await this.call('mouse',{...from,action:'move'});await this.call('mouse',{...from,handle:target.info.handle,action:'down',button:'right'});
  try{let i=0;for(const point of dragPath(from,to,800)){await this.call('mouse',{...point,action:'move'});if(i++%6===0)recordFrame(await this.windows());await pause(16);}}
  finally{await this.call('mouse',{...to,action:'up',button:'right'});}
 }
 async dispose(){try{if(this.bound)await this.call('release');}finally{this.child.stdin.end();await Promise.race([this.closed,pause(2000)]);}}
 cancel(){this.cancelled=true;}
}

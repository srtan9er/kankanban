import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {until,pause} from './driver.mjs';
import {chainSettled} from './model.mjs';
export function desktopScenarios(world){
 const {input,profile}=world;let cards=[];
 async function open(id,count=1){
  const main=await world.main();await input.click(main,main.page.locator('[data-card-id="'+id+'"] h3'),{count:2});
  return until(async()=>{const found=(await world.targets()).filter(t=>t.info.label.startsWith('card-'+id+'__'));return found.length>=count?found:null;},'open:'+id);
 }
 async function windows(count=2){
  if(cards.length<2){await open(profile.ids[0].a,1);cards=(await open(profile.ids[0].a,2)).slice(0,2);}
  if(count===3&&cards.length<3){const third=await open(profile.ids[0].b);cards.push(third[0]);}
  return cards.slice(0,count);
 }
 async function snapshot(targets){return Promise.all(targets.map(target=>input.rect(target.info)));}
 async function collapse(target){
  const before=await input.rect(target.info);if(before.height/before.dpi*96>80){
   await input.click(target,target.page.locator('button.collapse'));
   await until(async()=>{const rect=await input.rect(target.info);return rect.height/rect.dpi*96<65;},'collapse');
  }
 }
 async function preparePair(){
  const pair=await windows(2),area=await input.call('area');await input.arrange((await world.main()).info,{x:area.x+Math.max(0,area.width-650),y:area.y+20,width:600,height:600});
  for(const target of pair)await collapse(target);
  const rect=await input.rect(pair[0].info),width=Math.min(420*rect.dpi/96,area.width-100);
  await input.arrange(pair[0].info,{x:area.x+40,y:area.y+120,width,height:rect.height});
  const tail=await input.rect(pair[1].info);await input.arrange(pair[1].info,{x:area.x+80,y:area.y+300,width,height:tail.height});
  return pair;
 }
 async function joinAfter(head,tail){
  const rect=await input.rect(head.info);await input.dragTo(tail,{x:rect.x+3,y:rect.y+rect.height+3},world.sample);
  await until(async()=>{
   const [a,b]=await snapshot([head,tail]);if(Math.abs(a.x-b.x)>8||Math.abs(b.y-a.y-a.height)>8)return false;
   const persisted=JSON.parse(readFileSync(join(profile.workspaces[0],'.kkb/window-chains.json'),'utf8'));
   return persisted.next?.[head.info.label]===tail.info.label;
  },'snap-link');
 }
 return {
  async multiwindow(){
   const pair=await windows(2);assert.notEqual(pair[0].info.handle,pair[1].info.handle);
   const first=pair[0],title=first.page.locator('input.title');await input.click(first,title);
   await until(async()=>!await title.evaluate(element=>element.readOnly),'title-edit');
   await input.chord(first.info,[17,65]);await input.text(first.info,'Automation 中文同步');await input.click(first,title,{button:'right'});
   await until(async()=>(await Promise.all(pair.map(t=>t.page.locator('input.title').inputValue()))).every(value=>value==='Automation 中文同步'),'shared-title');
   await until(()=>readFileSync(join(profile.workspaces[0],'.kkb/cards',profile.ids[0].a+'.md'),'utf8').includes('Automation 中文同步'),'saved-title');
  },
  async snap(){const pair=await preparePair();await joinAfter(pair[0],pair[1]);},
  async chain(){
   const pair=await preparePair();await joinAfter(pair[0],pair[1]);await windows(3);const third=cards[2];await collapse(third);
   const area=await input.call('area'),r=await input.rect(third.info);await input.arrange(third.info,{x:area.x+80,y:area.y+400,width:r.width,height:r.height});
   await joinAfter(pair[1],third);
   const before=await snapshot(cards),delta={x:130,y:70};await input.dragTo(cards[0],{x:before[0].x+delta.x,y:before[0].y+delta.y},world.sample);
   await until(async()=>{const after=await snapshot(cards);world.sample(after);return chainSettled(before,after,delta);},'chain-settle',6000);
   const middleBefore=await snapshot(cards),middleDelta={x:90,y:65};await input.dragTo(cards[1],{x:middleBefore[1].x+90,y:middleBefore[1].y+65},world.sample);
   await until(async()=>{const after=await snapshot(cards);world.sample(after);return Math.abs(after[0].x-middleBefore[0].x)<=8&&Math.abs(after[0].y-middleBefore[0].y)<=8&&chainSettled(middleBefore.slice(1),after.slice(1),middleDelta);},'middle-chain-settle',6000);
  },
  async workspace(){
   const tree0=JSON.parse(readFileSync(join(profile.workspaces[0],'.kkb/tree.json'),'utf8'));
   const mainBefore=await world.main(),firstTitle=await mainBefore.page.locator('[data-card-id="'+profile.ids[0].a+'"] h3').textContent();
   const contents=profile.workspaces.map((root,i)=>readFileSync(join(root,'.kkb/cards',profile.ids[i].a+'.md'),'utf8'));
   for(const destination of [profile.workspaces[1],profile.workspaces[0]]){
    const index=profile.workspaces.indexOf(destination);
    const main=await world.main();await input.click(main,main.page.locator('.workspace-history-toggle'));
    const item=main.page.locator('.workspace-history-list button').filter({hasText:destination.endsWith('second')?'second':'first'});await input.click(main,item);
    await until(async()=>{const current=await world.main();return current.info.workspace.replaceAll('\\','/').toLowerCase()===destination.replaceAll('\\','/').toLowerCase()&&await current.page.locator('.manager-home [data-card-id="'+profile.ids[index].a+'"]').isVisible();},'workspace-switch',15000);
    if(index===1)await until(async()=>(await world.targets()).every(target=>target.info.label==='main'),'workspace-old-windows-closed');
   }
   cards=[];assert.deepEqual(JSON.parse(readFileSync(join(profile.workspaces[0],'.kkb/tree.json'),'utf8')),tree0);
   assert.deepEqual(JSON.parse(readFileSync(join(profile.workspaces[1],'.kkb/tree.json'),'utf8')),profile.treeBefore[1]);
   assert.equal(await (await world.main()).page.locator('[data-card-id="'+profile.ids[0].a+'"] h3').textContent(),firstTitle);
   profile.workspaces.forEach((root,i)=>assert.equal(readFileSync(join(root,'.kkb/cards',profile.ids[i].a+'.md'),'utf8'),contents[i]));
   await pause(100);
  }
 };
}

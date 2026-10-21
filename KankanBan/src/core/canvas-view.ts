import type {PlaneEntry} from './types.ts';
import {CARD_MIN_WIDTH,CARD_MIN_HEIGHT} from './layout-metrics.ts';
import {inkEntries,type InkDocument,type InkStroke} from './drawing.ts';
import type {Point,PlaneSize} from './plane-geometry.ts';
export type CanvasCamera={x:number;y:number;zoom:number};
export type CanvasView={camera:CanvasCamera;extent:PlaneSize;period:PlaneSize;offsets:Record<string,Point>};
export type CanvasGroup={key:string;members:string[];bounds:{x:number;y:number;width:number;height:number};cards:PlaneEntry[];strokes:InkStroke[]};
export type CanvasCopy={group:CanvasGroup;offset:Point};
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e12;
const point=(v:unknown):v is Point=>!!v&&typeof v==='object'&&finite((v as Point).x)&&finite((v as Point).y);
const size=(v:unknown):v is PlaneSize=>!!v&&typeof v==='object'&&finite((v as PlaneSize).width)&&finite((v as PlaneSize).height)&&(v as PlaneSize).width>0&&(v as PlaneSize).height>0;
export function validCanvasView(value:unknown):value is CanvasView{
 if(!value||typeof value!=='object')return false;const v=value as CanvasView;
 return point(v.camera)&&finite(v.camera.zoom)&&v.camera.zoom>=.25&&v.camera.zoom<=3&&size(v.extent)&&size(v.period)&&!!v.offsets&&typeof v.offsets==='object'&&!Array.isArray(v.offsets)&&Object.keys(v.offsets).length<=12000&&Object.entries(v.offsets).every(([key,p])=>key.length<=220&&/^(card|stroke):/.test(key)&&point(p));
}
const keyCard=(id:string)=>`card:${id}`,keyStroke=(id:string)=>`stroke:${id}`;
function groupsOf(entries:readonly PlaneEntry[],ink:InkDocument):CanvasGroup[]{
 const cards=new Map(entries.map(e=>[e.id,e])),strokes=new Map(ink.strokes.map(e=>[e.id,e])),boxes=new Map(inkEntries(ink).map((e,i)=>[ink.strokes[i]!.id,e])),used=new Set<string>(),groups:CanvasGroup[]=[];
 const add=(cardIds:readonly string[],strokeIds:readonly string[])=>{
  const cs=cardIds.flatMap(id=>{const e=cards.get(id),key=keyCard(id);if(!e||used.has(key))return [];used.add(key);return [e];}),ss=strokeIds.flatMap(id=>{const e=strokes.get(id),key=keyStroke(id);if(!e||used.has(key))return [];used.add(key);return [e];});
  const members=[...cs.map(c=>keyCard(c.id)),...ss.map(s=>keyStroke(s.id))].sort();if(!members.length)return;
  const rects=[...cs.map(e=>({x:e.x,y:e.y,w:Math.max(CARD_MIN_WIDTH,e.w),h:Math.max(CARD_MIN_HEIGHT,e.h)})),...ss.map(s=>boxes.get(s.id)!)],x=Math.min(...rects.map(e=>e.x)),y=Math.min(...rects.map(e=>e.y));
  groups.push({key:members[0]!,members,bounds:{x,y,width:Math.max(...rects.map(e=>e.x+e.w))-x,height:Math.max(...rects.map(e=>e.y+e.h))-y},cards:cs,strokes:ss});
 };
 for(const g of ink.groups??[])add(g.cards,g.strokes);
 for(const c of entries)add([c.id],[]);for(const s of ink.strokes)add([],[s.id]);return groups;
}
/** Private window state. Content coordinates and group ownership are never changed here. */
export class CanvasPresentation{
 camera:CanvasCamera={x:0,y:0,zoom:1};extent:PlaneSize={width:1,height:1};period:PlaneSize={width:1,height:1};groups:CanvasGroup[]=[];
 private offsets=new Map<string,Point>();
 constructor(entries:readonly PlaneEntry[],ink:InkDocument,saved?:CanvasView){
  this.groups=groupsOf(entries,ink);
  if(saved&&validCanvasView(saved)){this.camera={...saved.camera};this.extent={...saved.extent};this.period={...saved.period};this.offsets=new Map(Object.entries(saved.offsets).map(([k,p])=>[k,{...p}]));}
  if(!saved||!validCanvasView(saved))this.period=this.periodFor();
  this.retile();
 }
 private periodFor(camera=this.camera,extent=this.extent):PlaneSize{
  const bounds=this.groups.map(g=>g.bounds),w=Math.max(CARD_MIN_WIDTH,...bounds.map(b=>b.width)),h=Math.max(CARD_MIN_HEIGHT,...bounds.map(b=>b.height));
  const left=Math.min(0,...bounds.map(b=>b.x)),top=Math.min(0,...bounds.map(b=>b.y));
  return {width:Math.max(1,extent.width/camera.zoom,...bounds.map(b=>b.x+b.width-left))+w,height:Math.max(1,extent.height/camera.zoom,...bounds.map(b=>b.y+b.height-top))+h};
 }
 copies():CanvasCopy[]{
  const {x,y,zoom}=this.camera,center={x:(this.extent.width/2-x)/zoom,y:(this.extent.height/2-y)/zoom};
  return this.groups.map(group=>{const origin=this.offsets.get(group.key)??{x:0,y:0},b=group.bounds;return {group,offset:{x:origin.x+Math.round((center.x-b.x-b.width/2-origin.x)/this.period.width)*this.period.width,y:origin.y+Math.round((center.y-b.y-b.height/2-origin.y)/this.period.height)*this.period.height}};});
 }
 private retile(camera=this.camera,extent=this.extent):void{
  const period=this.periodFor(camera,extent);
  if(period.width!==this.period.width||period.height!==this.period.height){for(const copy of this.copies()){const b=copy.group.bounds,c=this.camera,z=c.zoom,x=(b.x+copy.offset.x)*z+c.x,y=(b.y+copy.offset.y)*z+c.y;if(this.extent.width>1&&this.extent.height>1&&x+b.width*z>0&&x<this.extent.width&&y+b.height*z>0&&y<this.extent.height)this.offsets.set(copy.group.key,copy.offset);}this.period=period;}
  this.camera={...camera};this.extent={...extent};
 }
 setCamera(camera:CanvasCamera):void{this.retile(camera);}
 resize(extent:PlaneSize):void{this.retile(this.camera,extent);}
 update(entries:readonly PlaneEntry[],ink:InkDocument):void{
  const inherited=new Map<string,Point>();for(const g of this.groups){const offset=this.offsets.get(g.key)??{x:0,y:0};for(const member of g.members)inherited.set(member,offset);}
  this.groups=groupsOf(entries,ink);this.offsets=new Map(this.groups.map(g=>[g.key,this.offsets.get(g.key)??g.members.map(member=>inherited.get(member)).find((p):p is Point=>!!p)??{x:0,y:0}]));this.retile();
 }
 seedMember(member:string,offset:Point):boolean{const group=this.groups.find(g=>g.members.includes(member));if(!group)return false;if(group.key===member)this.offsets.set(group.key,{...offset});return true;}
 seedStroke(id:string,offset:Point):void{this.seedMember(keyStroke(id),offset);}
 entityOffsets():Record<string,Point>{return Object.fromEntries(this.copies().flatMap(copy=>copy.group.members.map(key=>[key,{...copy.offset}])));}
 snapshot():CanvasView{return {camera:{...this.camera},extent:{...this.extent},period:{...this.period},offsets:Object.fromEntries([...this.offsets].map(([key,p])=>[key,{...p}]))};}
}

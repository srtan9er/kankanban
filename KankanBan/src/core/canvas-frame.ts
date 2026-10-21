import {uiText} from '../i18n/text.ts';
import {validInk,linkCanvasInk,type InkDocument} from './drawing.ts';
import type {PlaneEntry} from './types.ts';
import type {Point} from './plane-geometry.ts';
export type CanvasFrame={offsets:Record<string,Point>};
export function validCanvasFrame(frame:unknown):frame is CanvasFrame{
 if(!frame||typeof frame!=='object')return false;const o=(frame as CanvasFrame).offsets;
 return !!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length<=12000&&Object.entries(o).every(([key,p])=>/^(card|stroke):/.test(key)&&key.length<=220&&p&&[p.x,p.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e12));
}
/** A genuine drawing edit can join display frames; unrelated content stays in its original frame. */
export function linkPresentedInk(entries:readonly PlaneEntry[],document:InkDocument,frame:CanvasFrame):{entries:PlaneEntry[];document:InkDocument}{
 const at=(type:string,id:string)=>frame.offsets[`${type}:${id}`]??{x:0,y:0},oldCards=new Map(entries.map(c=>[c.id,c])),oldStrokes=new Map(document.strokes.map(s=>[s.id,s]));
 const projectedCards=entries.map(c=>({...c,x:c.x+at('card',c.id).x,y:c.y+at('card',c.id).y})),projectedInk={...document,strokes:document.strokes.map(s=>({...s,points:s.points.map(p=>({x:p.x+at('stroke',s.id).x,y:p.y+at('stroke',s.id).y}))}))};
 const linked=linkCanvasInk(projectedCards,projectedInk),anchors=new Map<string,Point>();
 for(const group of linked.document.groups??[]){const card=[...group.cards].sort()[0],stroke=[...group.strokes].sort()[0]!,anchor=card?at('card',card):at('stroke',stroke);for(const id of group.cards)anchors.set(`card:${id}`,anchor);for(const id of group.strokes)anchors.set(`stroke:${id}`,anchor);}
 const result={entries:linked.entries.map(c=>{const anchor=anchors.get(`card:${c.id}`);return anchor?{...c,x:c.x-anchor.x,y:c.y-anchor.y}:oldCards.get(c.id)!;}),document:{...linked.document,strokes:linked.document.strokes.map(s=>{const anchor=anchors.get(`stroke:${s.id}`);return anchor?{...s,points:s.points.map(p=>({x:p.x-anchor.x,y:p.y-anchor.y}))}:oldStrokes.get(s.id)!;})}};
 if(!validInk(result.document))throw new Error(uiText('drawing.limit'));
 return result;
}

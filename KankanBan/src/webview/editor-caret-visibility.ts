export type EditorCaretRect={left:number;top:number;width?:number;height:number};
export type EditorCaretFollower={request:()=>void;dispose:()=>void};
type Rect={left:number;top:number;right:number;bottom:number};
const scrollable=(overflow:string)=>/^(auto|scroll|overlay)$/.test(overflow);
const clipped=(overflow:string)=>overflow!==''&&overflow!=='visible';
const axisOverflow=(style:CSSStyleDeclaration,axis:'X'|'Y')=>{
 const value=style[`overflow${axis}`];
 // Some CSSOMs retain the initial longhand after a uniform overflow shorthand.
 return !value||value==='visible'&&/^(auto|scroll|overlay|hidden|clip)$/.test(style.overflow)?style.overflow:value;
};
function caretBox(rect:EditorCaretRect|null):Rect|null{
 if(!rect||![rect.left,rect.top,rect.width??0,rect.height].every(Number.isFinite)||rect.height<=0)return null;
 return {left:rect.left,top:rect.top,right:rect.left+Math.max(1,rect.width??0),bottom:rect.top+rect.height};
}
function clientBox(element:HTMLElement):Rect{
 const rect=element.getBoundingClientRect(),left=rect.left+element.clientLeft,top=rect.top+element.clientTop;
 return {left,top,right:left+element.clientWidth,bottom:top+element.clientHeight};
}
function visibleBox(element:HTMLElement,win:Window):Rect{
 const result=clientBox(element);
 for(let parent=element.parentElement;parent&&parent!==element.ownerDocument.body&&parent!==element.ownerDocument.documentElement;parent=parent.parentElement){
  const style=win.getComputedStyle(parent),box=clientBox(parent);
  if(clipped(axisOverflow(style,'X'))){result.left=Math.max(result.left,box.left);result.right=Math.min(result.right,box.right);}
  if(clipped(axisOverflow(style,'Y'))){result.top=Math.max(result.top,box.top);result.bottom=Math.min(result.bottom,box.bottom);}
 }
 result.left=Math.max(0,result.left);result.top=Math.max(0,result.top);result.right=Math.min(win.innerWidth,result.right);result.bottom=Math.min(win.innerHeight,result.bottom);
 return result;
}
/** A native fallback always measures the focus/head, never the union of a selected range. */
function nativeCaretBox(host:HTMLElement):Rect|null{
 const doc=host.ownerDocument,selection=doc.getSelection(),node=selection?.focusNode,offset=selection?.focusOffset??0;if(!node||!host.contains(node))return null;
 const range=doc.createRange();
 try{
  range.setStart(node,offset);range.collapse(true);const measured=caretBox(range.getBoundingClientRect?.()??null);if(measured)return measured;
  if(node.nodeType===3&&node.textContent?.length){
   const text=node.textContent,after=offset<text.length,part=new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text).containing(after?offset:offset-1);
   if(part){range.setStart(node,part.index);range.setEnd(node,part.index+part.segment.length);const glyph=range.getBoundingClientRect?.();if(glyph&&glyph.height>0)return caretBox({left:after?glyph.left:glyph.right,top:glyph.top,height:glyph.height});}
  }
  const element=node.nodeType===1?node as HTMLElement:node.parentElement;if(!element)return null;
  const next=node.nodeType===1?node.childNodes[offset]:undefined,previous=node.nodeType===1?node.childNodes[offset-1]:undefined,adjacent=next??previous,target=adjacent?.nodeType===1?adjacent as HTMLElement:element;
  const box=target.getBoundingClientRect(),style=doc.defaultView!.getComputedStyle(target),height=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.6||20.8;
  return caretBox({left:next?box.left:previous?box.right:box.left,top:box.top,height:Math.min(box.height||height,height)});
 }catch{return null;}
}
const delta=(start:number,end:number,low:number,high:number)=>start<low?start-low:end>high?end-high:0;
function scrollAxis(element:HTMLElement,axis:'X'|'Y',amount:number,style:CSSStyleDeclaration):number{
 const property=axis==='X'?'scrollLeft':'scrollTop',before=element[property],limit=axis==='X'?element.scrollWidth-element.clientWidth:element.scrollHeight-element.clientHeight;
 const reverse=axis==='X'&&style.direction==='rtl',low=reverse?-Math.max(0,limit):0,high=reverse?0:Math.max(0,limit);
 element[property]=Math.max(low,Math.min(high,before+amount));return element[property]-before;
}

/** Follow local input after its editor has restored the DOM selection. */
export function createEditorCaretFollower(host:HTMLElement,getCaretRect:()=>EditorCaretRect|null,enabled:()=>boolean=()=>true):EditorCaretFollower {
 const doc=host.ownerDocument,win=doc.defaultView;let disposed=false,frame:number|null=null,timer=false;
 const cancel=()=>{if(frame!==null&&win){if(timer)win.clearTimeout(frame);else win.cancelAnimationFrame(frame);}frame=null;};
 const allowed=()=>!disposed&&host.isConnected&&enabled()&&doc.hasFocus()&&doc.activeElement===host&&host.dataset.visualActive!=='false'&&host.getAttribute('aria-disabled')!=='true'&&host.getAttribute('aria-readonly')!=='true'&&host.getAttribute('contenteditable')!=='false'&&host.closest('.card-body-editor')?.getAttribute('data-body-editing')!=='false'&&(!doc.getSelection()?.focusNode||host.contains(doc.getSelection()!.focusNode));
 const follow=()=>{
  frame=null;if(!win||!allowed())return;
  let caret:Rect|null=caretBox(getCaretRect())??nativeCaretBox(host);if(!caret)return;
  const boundary=host.closest('.card-body-editor'),focus=doc.getSelection()?.focusNode;
  // A code pane can be inside the contenteditable host; start at the actual head.
  const head=focus?.nodeType===1?focus as HTMLElement:focus?.parentElement;
  for(let pane:HTMLElement|null=head&&host.contains(head)?head:host;pane&&pane!==doc.body&&pane!==doc.documentElement;pane=pane.parentElement){
   const style=win.getComputedStyle(pane),box=visibleBox(pane,win);
   if(pane!==host&&host.contains(pane)){
    // Its parent may still need scrolling. First reveal the head inside this pane.
    const own=clientBox(pane);
    if(box.right<=box.left){box.left=own.left;box.right=own.right;}
    if(box.bottom<=box.top){box.top=own.top;box.bottom=own.bottom;}
   }
   if(style.display!=='none'&&style.visibility!=='hidden'&&box.right>box.left&&box.bottom>box.top){
    const dx:number=scrollable(axisOverflow(style,'X'))?delta(caret.left,caret.right,box.left,box.right):0,dy:number=scrollable(axisOverflow(style,'Y'))?delta(caret.top,caret.bottom,box.top,box.bottom):0;
    const x:number=dx?scrollAxis(pane,'X',dx,style):0,y:number=dy?scrollAxis(pane,'Y',dy,style):0;
    caret={left:caret.left-x,right:caret.right-x,top:caret.top-y,bottom:caret.bottom-y};
   }
   if(pane===boundary)break;
  }
 };
 win?.addEventListener('blur',cancel);
 return {
  request(){if(!win||frame!==null||!allowed())return;timer=!win.requestAnimationFrame;frame=timer?win.setTimeout(follow,0):win.requestAnimationFrame(follow);},
  dispose(){disposed=true;cancel();win?.removeEventListener('blur',cancel);},
 };
}

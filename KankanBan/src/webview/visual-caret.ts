export type VisualCaret={update:(restart?:boolean)=>void;request:()=>void;dispose:()=>void};
const properties=['--visual-caret-x','--visual-caret-y','--visual-caret-height','--visual-caret-color'] as const;
/** Paint only. Native Selection remains the sole input, clipboard and IME position. */
export function createVisualCaret(root:HTMLElement,rectForSelection:()=>DOMRect|null,enabled:()=>boolean):VisualCaret{
 const doc=root.ownerDocument,view=doc.defaultView;let disposed=false,frame:number|undefined,composing=false,windowActive=true,pulse=false,body:Element|null=null;
 const hide=()=>{delete root.dataset.visualCaretVisible;};
 const resize=view&&typeof ResizeObserver!=='undefined'?new ResizeObserver(()=>request()):null;
 const update=(restart=true)=>{
  if(disposed)return;
  const selection=doc.getSelection();
  if(!enabled()||composing||!windowActive||doc.visibilityState==='hidden'||doc.activeElement!==root||!selection?.rangeCount||!selection.isCollapsed||!selection.focusNode||!root.contains(selection.focusNode)){hide();return;}
  const rect=rectForSelection();if(!rect||![rect.left,rect.top,rect.height].every(Number.isFinite)||rect.height<=0){hide();return;}let top=rect.top,bottom=rect.bottom;
  // A root-level pseudo-element must not paint beyond an internally scrolled code box.
  for(let parent=selection.focusNode.nodeType===1?selection.focusNode as HTMLElement:selection.focusNode.parentElement;parent&&parent!==root;parent=parent.parentElement){
   const style=view?.getComputedStyle(parent),clips=(value:string|undefined)=>/^(auto|scroll|hidden|clip)$/.test(value??'');
   if(!style||!clips(style.overflowX||style.overflow)&&!clips(style.overflowY||style.overflow))continue;
   const box=parent.getBoundingClientRect(),scaleX=parent.offsetWidth>0?box.width/parent.offsetWidth:1,scaleY=parent.offsetHeight>0?box.height/parent.offsetHeight:1,left=box.left+parent.clientLeft*scaleX,right=parent.offsetWidth>0?left+parent.clientWidth*scaleX:box.right,innerTop=box.top+parent.clientTop*scaleY,innerBottom=parent.offsetHeight>0?innerTop+parent.clientHeight*scaleY:box.bottom;
   if(clips(style.overflowX||style.overflow)&&(right<=left||rect.left<left||rect.left>right)){hide();return;}
   if(clips(style.overflowY||style.overflow)){top=Math.max(top,innerTop);bottom=Math.min(bottom,innerBottom);if(bottom<=top){hide();return;}}
  }
  const box=root.getBoundingClientRect(),scaleX=box.width>0&&root.offsetWidth>0?box.width/root.offsetWidth:1,scaleY=box.height>0&&root.offsetHeight>0?box.height/root.offsetHeight:1;
  root.style.setProperty(properties[0],`${(rect.left-box.left)/scaleX-root.clientLeft+root.scrollLeft}px`);
  root.style.setProperty(properties[1],`${(top-box.top)/scaleY-root.clientTop+root.scrollTop}px`);
  root.style.setProperty(properties[2],`${(bottom-top)/scaleY}px`);
  const colorElement=selection.focusNode.nodeType===1?selection.focusNode as Element:selection.focusNode.parentElement;root.style.setProperty(properties[3],colorElement?view?.getComputedStyle(colorElement).color||'currentColor':'currentColor');
  if(restart||root.dataset.visualCaretVisible!=='true'){pulse=!pulse;root.dataset.visualCaretPulse=pulse?'a':'b';}
  root.dataset.visualCaretVisible='true';
  const nextBody=root.querySelector('.rich-image-body');if(resize&&nextBody!==body){if(body)resize.unobserve?.(body);body=nextBody;if(body)resize.observe(body);}
 };
 const request=()=>{if(disposed||frame!==undefined)return;if(view?.requestAnimationFrame)frame=view.requestAnimationFrame(()=>{frame=undefined;update(false);});else update(false);};
 const selectionChanged=()=>update(),focusOut=()=>{hide();request();},start=()=>{composing=true;hide();},end=()=>{composing=false;request();},blur=()=>{windowActive=false;hide();},focus=()=>{windowActive=true;request();};
 doc.addEventListener('selectionchange',selectionChanged);root.addEventListener('focusin',request);root.addEventListener('focusout',focusOut);root.addEventListener('keydown',request);root.addEventListener('input',request);root.addEventListener('compositionstart',start,true);root.addEventListener('compositionend',end);doc.addEventListener('scroll',request,true);doc.addEventListener('visibilitychange',request);view?.addEventListener('resize',request);view?.addEventListener('blur',blur);view?.addEventListener('focus',focus);doc.fonts?.addEventListener?.('loadingdone',request);resize?.observe(root);
 // Editor layout calls update after source/presentation changes. Observing DOM mutations
 // here would recursively observe the temporary metric probes used by empty caret lines.
 return {update,request,dispose(){if(disposed)return;disposed=true;if(frame!==undefined)view?.cancelAnimationFrame(frame);resize?.disconnect();doc.removeEventListener('selectionchange',selectionChanged);root.removeEventListener('focusin',request);root.removeEventListener('focusout',focusOut);root.removeEventListener('keydown',request);root.removeEventListener('input',request);root.removeEventListener('compositionstart',start,true);root.removeEventListener('compositionend',end);doc.removeEventListener('scroll',request,true);doc.removeEventListener('visibilitychange',request);view?.removeEventListener('resize',request);view?.removeEventListener('blur',blur);view?.removeEventListener('focus',focus);doc.fonts?.removeEventListener?.('loadingdone',request);hide();delete root.dataset.visualCaretPulse;for(const property of properties)root.style.removeProperty(property);}};
}

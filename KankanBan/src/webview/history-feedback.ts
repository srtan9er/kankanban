export const LOCAL_EDITOR_HISTORY='kkb:local-editor-history';
export const HISTORY_FEEDBACK='kkb:history-feedback';
export type LocalHistoryFeedback={direction:'undo'|'redo';before:string;after:string;field:'title'|'content'};
/** Notifications contain excerpts only, never editor DOM, selections or entire documents. */
export function editorHistoryFeedback(element:HTMLElement,redo:boolean,before:string,after:string,field:'title'|'content'='content'):void{
 if(before===after)return;
 const excerpt=(text:string)=>text.replace(/\s+/g,' ').trim().slice(0,60);
 element.dispatchEvent(new element.ownerDocument.defaultView!.CustomEvent(LOCAL_EDITOR_HISTORY,{bubbles:true,detail:{direction:redo?'redo':'undo',before:excerpt(before),after:excerpt(after),field} satisfies LocalHistoryFeedback}));
}

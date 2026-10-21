import {createContext,useContext,useRef,useState,type ReactNode} from 'react';
import {rebaseBlockFolds,type BlockFolds,type CardBlockFolds} from '../core/block-folds.ts';

export const CardBlockFolding=createContext<{cards:CardBlockFolds;contentOf:(id:string)=>string;save:(id:string,key:string,collapsed:boolean)=>Promise<unknown>}|null>(null);
type Folding={folds:BlockFolds;set:(key:string,collapsed:boolean)=>Promise<void>};
const EditorBlockFolding=createContext<Folding|null>(null);
const empty:BlockFolds={};
function useOwnedFolds(id:string|undefined,text:string,enabled:boolean):Folding{
 const saved=useContext(CardBlockFolding),record=id?saved?.cards[id]??empty:empty,stamp=JSON.stringify(record),source=id?saved?.contentOf(id)??text:text;
 const pending=useRef(new Map<string,{version:number;collapsed:boolean}>()),serial=useRef(0);
 const [state,setState]=useState(()=>({id,text,stamp,folds:rebaseBlockFolds(record,source,text)}));
 let current=state;
 if(enabled&&(state.id!==id||state.text!==text||state.stamp!==stamp)){
  current={id,text,stamp,folds:state.id!==id||state.stamp!==stamp?rebaseBlockFolds(record,source,text):rebaseBlockFolds(state.folds,state.text,text)};
  for(const [key,value] of pending.current)current.folds={...current.folds,[key]:value.collapsed};
  setState(current);
 }
 return {folds:current.folds,set:async(key,collapsed)=>{
  const before=current.folds[key],version=++serial.current;pending.current.set(key,{version,collapsed});setState(value=>({...value,folds:{...value.folds,[key]:collapsed}}));
  try{if(id&&saved)await saved.save(id,key,collapsed);if(pending.current.get(key)?.version===version)pending.current.delete(key);}
  catch(error){if(pending.current.get(key)?.version!==version)return;pending.current.delete(key);setState(value=>{if(value.folds[key]!==collapsed)return value;const folds={...value.folds};if(before===undefined)delete folds[key];else folds[key]=before;return {...value,folds};});throw error;}
 }};
}
/** Lives outside the renderer's IME repair key, so rebuilding DOM keeps disclosure. */
export function MarkdownBlockFolds({id,text,children}:{id?:string|undefined;text:string;children:ReactNode}){
 const folding=useOwnedFolds(id,text,true);
 return <EditorBlockFolding.Provider value={folding}>{children}</EditorBlockFolding.Provider>;
}
export function useBlockFolds(id:string|undefined,text:string):Folding{
 const shared=useContext(EditorBlockFolding),owned=useOwnedFolds(id,text,!shared);return shared??owned;
}

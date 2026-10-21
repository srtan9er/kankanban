/** Per-card browsing state. Keys are source block starts, never Markdown content. */
export type BlockFolds=Record<string,boolean>;
export type CardBlockFolds=Record<string,BlockFolds>;
export const validBlockKey=(key:string)=>/^(pre|blockquote):(?:0|[1-9]\d{0,9})$/.test(key);
export function readCardBlockFolds(value:unknown):CardBlockFolds{
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).filter(([id,folds])=>id.length>0&&folds&&typeof folds==='object'&&!Array.isArray(folds)).map(([id,folds])=>[id,Object.fromEntries(Object.entries(folds as Record<string,unknown>).filter(([key,state])=>validBlockKey(key)&&typeof state==='boolean').map(([key,state])=>[key,state as boolean]))]));
}
export function rebaseBlockFolds(folds:BlockFolds,before:string,after:string):BlockFolds{
 if(before===after||!Object.keys(folds).length)return folds;
 let prefix=0;while(prefix<before.length&&prefix<after.length&&before[prefix]===after[prefix])prefix++;
 let oldEnd=before.length,newEnd=after.length;while(oldEnd>prefix&&newEnd>prefix&&before[oldEnd-1]===after[newEnd-1]){oldEnd--;newEnd--;}
 const next:BlockFolds={};
 for(const [key,collapsed] of Object.entries(folds)){
  const [tag,raw]=key.split(':'),offset=Number(raw);
  const start=offset<prefix?offset:offset>=oldEnd?offset+newEnd-oldEnd:prefix+Math.min(offset-prefix,newEnd-prefix);
  const line=after.slice(start).split(/\r?\n/,1)[0]!;
  if(start>=0&&(start===0||after[start-1]==='\n')&&(tag==='pre'?/^ {0,3}(?:`{3,}|~{3,})/.test(line):/^ {0,3}>(?:\s|$)/.test(line)))next[`${tag}:${start}`]=collapsed;
 }
 return next;
}

import type {Root,Plugin} from 'postcss';
import valueParser from 'postcss-value-parser';
const factor='var(--window-font-scale, 1)';
/** Scale authored font sizes only. Relative em/% sizes inherit the scale once.
 * Measured inline typography is already scaled, and object geometry is untouched. */
export function scaleFontSizes(root:Root):void{
 const variables=new Map<string,string>();root.walkDecls(decl=>{if(decl.prop.startsWith('--'))variables.set(decl.prop,decl.value);});
 const relative=(value:string,seen=new Set<string>()):boolean=>{
  if(/(?:\d|\.)(?:em|ex|ch|cap|ic|lh|%)\b/i.test(value)||/\d%/.test(value))return true;
  for(const match of value.matchAll(/var\(\s*(--[\w-]+)/g)){const name=match[1]!;if(!seen.has(name)&&variables.has(name)){seen.add(name);if(relative(variables.get(name)!,seen))return true;}}
  return false;
 };
 const scaled=(value:string)=>value.includes('--window-font-scale')||relative(value)||/^(?:inherit|initial|unset|revert(?:-layer)?|0|small|medium|large|smaller|larger|xx?-small|xx?-large)$/i.test(value)?value:`calc((${value}) * ${factor})`;
 const length=/^-?[\d.]+(?:px|pt|pc|in|cm|mm|q|rem|em|ex|ch|%|vw|vh)$/i;
 const shorthand=(value:string,seen=new Set<string>()):string=>{
  const parsed=valueParser(value);
  for(const node of parsed.nodes){
   let size=node.type==='word'&&length.test(node.value)||node.type==='function'&&['calc','clamp','min','max'].includes(node.value);
   if(node.type==='function'&&node.value==='var'){
    const name=valueParser.stringify(node.nodes).split(',')[0]!.trim(),definition=variables.get(name);
    if(definition&&!seen.has(name)){
     seen.add(name);size=length.test(definition)||/^(?:calc|clamp|min|max)\(/.test(definition);
     if(!size){const next=shorthand(definition,seen);if(next!==definition){root.walkDecls(name,decl=>{decl.value=next;});variables.set(name,next);}}
    }
   }
   if(size){const text=valueParser.stringify(node),next=scaled(text);return value.slice(0,node.sourceIndex)+next+value.slice(node.sourceEndIndex);}
  }
  return value;
 };
 root.walkDecls(decl=>{
  if(decl.parent?.type==='atrule'&&decl.parent.name==='font-face')return;
  if(decl.prop==='font-size')decl.value=scaled(decl.value);
  else if(decl.prop==='font')decl.value=shorthand(decl.value);
 });
}
export const windowFontScaleCss=():Plugin=>({postcssPlugin:'kkb-window-font-scale',Once:scaleFontSizes});

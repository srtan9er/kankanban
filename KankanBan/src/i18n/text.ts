import catalog from './zh-CN.json' with {type:'json'};

export const locale = 'zh-CN';
type Catalog=typeof catalog;
type CoreTextKey={ [Group in keyof Catalog]: `${Group & string}.${keyof Catalog[Group] & string}` }[keyof Catalog];
export type TextKey=CoreTextKey|`extension/${string}.${string}`;
const extensionCatalogs=new Map<string,Readonly<Record<string,string>>>();
export function registerTextCatalog(namespace:`extension/${string}`,messages:Readonly<Record<string,string>>):void{
 if(!/^extension\/[a-z][a-z0-9-]*$/.test(namespace)||Object.values(messages).some(value=>typeof value!=='string'))throw new Error(catalog.extensions.invalid);
 const old=extensionCatalogs.get(namespace);
 if(old&&JSON.stringify(old)!==JSON.stringify(messages))throw new Error(catalog.extensions.duplicate);
 extensionCatalogs.set(namespace,Object.freeze({...messages}));
}
/** Parameter substitution preserves values containing dollar signs, braces or HTML. */
export function uiText(key:TextKey,values:Readonly<Record<string,unknown>>={}):string {
 const split=key.lastIndexOf('.'),group=key.slice(0,split),entry=key.slice(split+1);
 const text=extensionCatalogs.get(group)?.[entry]??(catalog as Record<string,Record<string,string>>)[group]?.[entry];
 if(text===undefined)throw new Error(catalog.app.missingKey.replace('{arg0}',key));
 return text.replace(/\{(arg\d+)\}/g,(match,name:string)=>Object.hasOwn(values,name)?String(values[name]):match);
}

import {buildSharePackage,parseSharePackage,shareAssetIds,MAX_SHARE_ASSETS,MAX_SHARE_BASE64} from '../core/share-package.ts';
import {readCard,type Session} from '../core/workspace.ts';
import type {CardImage} from '../core/card-images.ts';
import {uiText} from '../i18n/text.ts';
import type {OperationFeedbackHub} from './operation-feedback.ts';
export type AssetInvoke=(command:string,args:Record<string,unknown>)=>Promise<unknown>;
type Descriptor={assetId:string;mime:CardImage['mime'];width:number;height:number;name:string};

export async function exportShare(session:Session,id:string,feedbackId:string,feedback:OperationFeedbackHub,native:AssetInvoke){
 const assets=new Map<string,string>(),descriptors=new Map<string,Descriptor>(),ids=shareAssetIds(session.state,id);
 if(ids.length>MAX_SHARE_ASSETS)throw new Error(uiText('share.tooLarge'));
 for(let start=0;start<ids.length;start+=64){
  const batch=await native('verify_image_assets',{assetIds:ids.slice(start,start+64)}) as Descriptor[];for(const asset of batch)descriptors.set(asset.assetId,asset);
 }
 let encodedSize=0;
 for(const [index,assetId] of ids.entries()){
  const base64=(await native('read_image_asset',{assetId}) as string).split(',')[1]!;encodedSize+=base64.length;if(encodedSize>MAX_SHARE_BASE64)throw new Error(uiText('share.tooLarge'));assets.set(assetId,base64);
  feedback.publish({id:feedbackId,kind:'info',text:uiText('feedback.exportProgress',{arg0:index+1,arg1:ids.length})});
 }
 const pkg=buildSharePackage(session.state,id,assets,descriptors);
 if(pkg.cards.some(card=>card.images.some(image=>{const actual=descriptors.get(image.assetId);return !actual||actual.mime!==image.mime||actual.width!==image.width||actual.height!==image.height;})))throw new Error(uiText('share.assetMismatch'));
 feedback.publish({id:feedbackId,kind:'info',text:uiText('feedback.exportSaving')});
 const path=await native('save_share_package',{data:JSON.stringify(pkg),name:`${readCard(session,id).title.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').slice(0,100)||id}.kkbpack`}) as string|null;
 return path?{path,cards:pkg.cards.length,assets:pkg.assets.length}:null;
}

export async function importShare(feedbackId:string,feedback:OperationFeedbackHub,native:AssetInvoke){
 const data=await native('pick_share_package',{}) as string|null;if(data===null)return null;
 let value:unknown;try{value=JSON.parse(data);}catch{throw new Error(uiText('share.invalid'));}
 const pkg=parseSharePackage(value);
 for(let start=0;start<pkg.assets.length;start+=64){
  feedback.publish({id:feedbackId,kind:'info',text:uiText('feedback.importProgress',{arg0:start,arg1:pkg.assets.length})});
  const batch=pkg.assets.slice(start,start+64),stored=await native('import_image_assets',{inputs:batch.map(asset=>({name:asset.assetId,base64:asset.base64}))}) as Descriptor[];
  if(stored.length!==batch.length||stored.some((asset,index)=>asset.assetId!==batch[index]!.assetId))throw new Error(uiText('share.assetMismatch'));
  for(const card of pkg.cards)for(const image of card.images){const actual=stored.find(asset=>asset.assetId===image.assetId);if(actual&&(actual.mime!==image.mime||actual.width!==image.width||actual.height!==image.height))throw new Error(uiText('share.assetMismatch'));}
  feedback.publish({id:feedbackId,kind:'info',text:uiText('feedback.importProgress',{arg0:Math.min(start+batch.length,pkg.assets.length),arg1:pkg.assets.length})});
 }
 return pkg;
}

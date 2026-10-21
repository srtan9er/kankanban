import {HoverHint} from './HoverHint.tsx';
import {uiText} from '../i18n/text.ts';

export type ImageHoverPoint={index:number;x:number;y:number;name?:string};
/** Image and title hints use the same immediate, non-interactive pointer surface. */
export function ImageHoverHint({point}:{point:ImageHoverPoint|null}){
 return <HoverHint point={point} className="image-hover-hint">{point?uiText('images.editorToken',{arg0:point.name ?? `image_${point.index}`}):null}</HoverHint>;
}

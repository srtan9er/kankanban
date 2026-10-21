import {Icon} from './icons/Icon.tsx';
import type {ImageLayout} from '../core/image-markdown.ts';
import {uiText} from '../i18n/text.ts';
const layouts:ImageLayout[]=['inline','float','overlay','underlay'];
const layoutGlyphs={inline:'layoutInline',float:'layoutFloat',overlay:'layoutOverlay',underlay:'layoutUnderlay'} as const;
function LayoutIcon({mode}:{mode:ImageLayout}){return <Icon name={layoutGlyphs[mode]}/>;}
export function ImageToolbar({layout,busy,choose,layerUp,layerDown,canUp=false,canDown=false,modes=layouts,label=uiText('images.layout')}:{layout:ImageLayout;busy:boolean;choose:(layout:ImageLayout)=>void;layerUp?:()=>void;layerDown?:()=>void;canUp?:boolean;canDown?:boolean;modes?:ImageLayout[];label?:string}){
 return <div className="image-layout-toolbar" role="toolbar" aria-label={label} onPointerDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()}>
  <div className="image-tool-row image-layer-row toolbar-capsule">{(['up','down'] as const).map(direction=><button key={direction} data-image-layer={direction} disabled={busy || (direction==='up'?!canUp:!canDown)} title={uiText(direction==='up'?'images.layerUp':'images.layerDown')} aria-label={uiText(direction==='up'?'images.layerUp':'images.layerDown')} onClick={direction==='up'?layerUp:layerDown}><Icon name={direction==='up'?'layerUp':'layerDown'}/></button>)}{modes.filter(mode=>mode==='inline' || mode==='float').map(mode=><button key={mode} data-layout-mode={mode} disabled={busy} aria-pressed={mode===layout} title={uiText(`images.${mode}`)} aria-label={uiText(`images.${mode}`)} onClick={()=>choose(mode)}><LayoutIcon mode={mode}/></button>)}</div>
  {modes.length>2 && <div className="image-tool-row image-layout-row toolbar-capsule">{modes.filter(mode=>mode==='overlay' || mode==='underlay').map(mode=><button key={mode} data-layout-mode={mode} disabled={busy} aria-pressed={mode===layout} title={uiText(`images.${mode}`)} aria-label={uiText(`images.${mode}`)} onClick={()=>choose(mode)}><LayoutIcon mode={mode}/></button>)}</div>}
 </div>;
}

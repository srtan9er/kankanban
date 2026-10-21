/** The active text surface and its blank body wrappers own selection; idle text moves its window. */
export function bodyTextHit(target:Element):boolean{
 const body=target.closest('.card-body-editor[data-body-editing="true"]');if(!body)return false;
 if(target.closest('button,input,textarea,select,.image-placement,.editable-table,[data-drawing-surface]'))return false;
 const editor=body.querySelector('[data-markdown-editor][contenteditable="true"]');
 return !!editor && (editor.contains(target)||target.contains(editor));
}

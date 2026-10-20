import './dom-setup.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {act,createElement,createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {MarkdownEditor,insertMarkdownEditorMarkup,type MarkdownEditorProps} from '../src/webview/MarkdownEditor.tsx';
import {getMarkdownEditorRange,readMarkdownEditor,renderMarkdownEditor,setMarkdownEditorSelection} from '../src/webview/markdown-editor-model.ts';
import {MarkdownEditorPreferences} from '../src/webview/MarkdownEditorPreferences.ts';
import {DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';
import {installTabFocusGuard} from '../src/webview/tab-focus-guard.ts';
import {emptyTableMarkup} from '../src/core/table-markdown.ts';

type Fixture={editor:HTMLDivElement;source:()=>string;changes:string[];select:(start:number,end?:number,backward?:boolean)=>void;input:(data:string,inputType?:string)=>void;external:(value:string)=>void};
async function fixture(initial:string,run:(f:Fixture)=>Promise<void>,props:Partial<MarkdownEditorProps>={}){
 const host=document.createElement('div'),root=createRoot(host),ref=createRef<HTMLDivElement>(),changes:string[]=[];document.body.append(host);let value=initial;
 const render=()=>root.render(createElement(MarkdownEditorPreferences,{value:{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,autoCloseCodeFences:true,autoContinueBlocks:true,mergeAdjacentFormatting:true,formatShortcuts:true}},createElement(MarkdownEditor,{ref,value,onChange:next=>{value=next;changes.push(next);render();},...props})));
 try{await act(async()=>render());const editor=ref.current!;editor.focus();const select=(start:number,end=start,backward=false)=>setMarkdownEditorSelection(editor,start,end,backward);
  const input=(data:string,inputType='insertText')=>{const event=new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType,data});editor.dispatchEvent(event);if(event.defaultPrevented)return;const source=readMarkdownEditor(editor),selection=getMarkdownEditorRange(editor),from=inputType==='deleteContentBackward'&&selection.start===selection.end?Math.max(0,selection.start-1):selection.start,replacement=inputType.startsWith('delete')?'':data;renderMarkdownEditor(editor,source.slice(0,from)+replacement+source.slice(selection.end));select(from+replacement.length);editor.dispatchEvent(new window.InputEvent('input',{bubbles:true,inputType,data}));};
  await run({editor,source:()=>value,changes,select,input,external:next=>{value=next;render();}});
 }finally{await act(async()=>root.unmount());host.remove();}
}
const key=(editor:HTMLElement,name:string,ctrlKey=false,shiftKey=false)=>{const event=new KeyboardEvent('keydown',{key:name,code:name==='+'?'Equal':'',ctrlKey,shiftKey,bubbles:true,cancelable:true});editor.dispatchEvent(event);return event;};
const paste=(editor:HTMLElement,text:string,internal='')=>{const event=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:(mime:string)=>mime==='application/x-kankanban-markdown'?internal:mime==='text/plain'?text:''}});editor.dispatchEvent(event);};

test('source typing keeps adjacent Markdown runs and the third backtick literal with every automatic option enabled',async()=>{
 for(const text of ['**a****b**','```'])await fixture('',async f=>{await act(async()=>f.select(0));for(const char of text)await act(async()=>f.input(char));assert.equal(f.source(),text);assert.equal(getMarkdownEditorRange(f.editor).start,text.length);await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),text.slice(0,-1));await act(async()=>key(f.editor,'y',true));assert.equal(f.source(),text);});
});
test('source Backspace changes only the deleted source character and retains one local undo transaction',()=>fixture('**a****b** ',async f=>{
 await act(async()=>f.select(f.source().length));await act(async()=>f.input('','deleteContentBackward'));assert.equal(f.source(),'**a****b**');assert.equal(f.changes.length,1);await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),'**a****b** ');
}));
test('source Enter and insertParagraph insert only LF without continuing or exiting Markdown blocks',async()=>{
 for(const beforeInput of [false,true])for(const source of ['> quote','> ','- item','- ','9. item','- [x] done','```\n> code\n```','before\r\n> quote'])await fixture(source,async f=>{const at=source.endsWith('```')?source.indexOf('code')+4:source.length;await act(async()=>f.select(at));await act(async()=>beforeInput?f.input('\n','insertParagraph'):key(f.editor,'Enter'));assert.equal(f.source(),source.slice(0,at)+'\n'+source.slice(at));assert.equal(f.changes.length,1);await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),source);});
});
test('source Tab inserts one raw tab at the selection while Shift+Tab only cancels focus traversal',async()=>{
 const dispose=installTabFocusGuard(document);try{for(const source of ['plain','```\n    code\n```'])await fixture(source,async f=>{const at=source.indexOf('code')>=0?source.indexOf('code'):2;await act(async()=>f.select(at));let event!:KeyboardEvent;await act(async()=>{event=key(f.editor,'Tab');});assert.equal(event.defaultPrevented,true);assert.equal(f.source(),source.slice(0,at)+'\t'+source.slice(at));assert.equal(getMarkdownEditorRange(f.editor).start,at+1);await act(async()=>{event=key(f.editor,'Tab',false,true);});assert.equal(event.defaultPrevented,true);assert.equal(f.changes.length,1);await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),source);});
  await fixture('one\ntwo',async f=>{await act(async()=>f.select(0,7,true));await act(async()=>key(f.editor,'Tab'));assert.equal(f.source(),'\t');await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),'one\ntwo');assert.equal(getMarkdownEditorRange(f.editor).backward,true);});
 }finally{dispose();}
});
test('source formatting and heading shortcuts never rewrite source or move its selection',async()=>{
 for(const selected of [false,true])await fixture('**alpha** beta',async f=>{await act(async()=>f.select(2,selected?7:2));const before=getMarkdownEditorRange(f.editor);for(const [name,shift] of [['b',false],['i',false],['X',true],['=',false],['+',true],['`',false],['1',false],['2',false],['3',false]] as const)await act(async()=>key(f.editor,name,true,shift));assert.equal(f.source(),'**alpha** beta');assert.deepEqual(getMarkdownEditorRange(f.editor),before);assert.equal(f.changes.length,0);});
});
test('source native browser formatting input is cancelled before it can create rich DOM',()=>fixture('plain',async f=>{
 await act(async()=>f.select(0,5));for(const inputType of ['formatBold','formatItalic','formatIndent','insertOrderedList','insertUnorderedList']){const event=new window.InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType});await act(async()=>f.editor.dispatchEvent(event));assert.equal(event.defaultPrevented,true,inputType);}assert.equal(f.source(),'plain');assert.equal(f.changes.length,0);
}));
test('source plain and internal paste plus drop retain CRLF, Markdown, HTML text and existing object names byte for byte',async()=>{
 const image='<image src="../assets/images/'+'a'.repeat(64)+'.png" name="image_0" width="80">caption</image>',table=emptyTableMarkup(''),source=image+'\r\n'+table,payload='\r\n\t**a****b**\r\n```\r\n'+image+'\r\n'+table+'\r<script>literal</script>';
 for(const internal of [false,true])await fixture(source,async f=>{await act(async()=>f.select(source.length));await act(async()=>paste(f.editor,internal?'external replacement':payload,internal?payload:''));assert.equal(f.source(),source+payload);assert.equal(f.editor.querySelector('script'),null);await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),source);});
 await fixture('',async f=>{await act(async()=>f.select(0));const event=new Event('drop',{bubbles:true,cancelable:true});Object.defineProperty(event,'dataTransfer',{value:{files:[],getData:()=>payload}});await act(async()=>f.editor.dispatchEvent(event));assert.equal(f.source(),payload);});
});
test('source explicit object insertion still names a copied image and is undoable',()=>{
 const image='<image src="../assets/images/'+'b'.repeat(64)+'.png" name="image_0">caption</image>';
 return fixture(image,async f=>{await act(async()=>f.select(image.length));await act(async()=>assert.equal(insertMarkdownEditorMarkup(f.editor,image),true));assert.equal(f.source().startsWith(image),true);assert.ok(f.source().slice(image.length).includes('name="image_1"'));await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),image);});
});
test('source IME and external updates retain literal Markdown while composition remains one undo step',()=>fixture('base ',async f=>{
 await act(async()=>f.select(5));await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionstart',{bubbles:true})));await act(async()=>f.input('**a****b**'));await act(async()=>f.editor.dispatchEvent(new window.CompositionEvent('compositionend',{bubbles:true,data:'**a****b**'})));assert.equal(f.source(),'base **a****b**');await act(async()=>key(f.editor,'z',true));assert.equal(f.source(),'base ');await act(async()=>f.external('> raw\r\n**a****b**\r\n```'));assert.equal(readMarkdownEditor(f.editor),'> raw\r\n**a****b**\r\n```');assert.equal(f.source(),'> raw\r\n**a****b**\r\n```');
}));

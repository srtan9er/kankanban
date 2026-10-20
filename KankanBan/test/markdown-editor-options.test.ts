import {test} from 'node:test';
import assert from 'node:assert/strict';
import {markdownEditorOptions,DEFAULT_MARKDOWN_EDITOR_OPTIONS} from '../src/core/markdown-editor-options.ts';
import {emptyViewState,readViewState} from '../src/core/view-state.ts';
import {createMemoryFs} from '../src/platform/memory-fs-ops.ts';
import {createBufferedFs} from '../src/platform/buffered-fs-ops.ts';
import {toAsync} from '../src/platform/async-fs-ops.ts';
import {openSession} from '../src/core/workspace.ts';
import {WorkspaceController} from '../src/webview/controller.ts';

test('missing or invalid editor preferences use safe defaults without sharing mutable state',()=>{
  for(const value of [undefined,null,[],3,{revealScope:'invalid',markerStyle:'red',spellcheck:'no'}])assert.deepEqual(markdownEditorOptions(value),DEFAULT_MARKDOWN_EDITOR_OPTIONS);
  const first=markdownEditorOptions(undefined);first.spellcheck=false;
  assert.equal(markdownEditorOptions(undefined).spellcheck,true);
});

test('editor settings persist partial updates and do not become collaboration edits',async()=>{
  const disk=createMemoryFs(),buffer=createBufferedFs();
  const c=new WorkspaceController(openSession('/w',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(disk.ops));
  const actor={kind:'ai' as const,id:'codex',name:'Codex'};
  const initial=(await c.execute({kind:'mcp',tool:'read_operations',args:{},context:{actor}})).toolResult as {reviewToken:string};
  await c.execute({kind:'markdown-editor-options',options:{revealScope:'all',spellcheck:false}});
  await c.execute({kind:'markdown-editor-options',options:{markerStyle:'accent'}});
  const expected={...DEFAULT_MARKDOWN_EDITOR_OPTIONS,revealScope:'all',markerStyle:'accent',spellcheck:false};
  assert.deepEqual(readViewState('/w',disk.ops).markdownEditor,expected);
  const next=(await c.execute({kind:'mcp',tool:'read_operations',args:{},context:{actor,reviewToken:initial.reviewToken}})).toolResult as {sourceCount:number};
  assert.equal(next.sourceCount,0);
});

test('malformed persisted options are normalized field by field',()=>{
  const disk=createMemoryFs();disk.ops.mkdirp('/w/.kkb');
  disk.ops.writeFile('/w/.kkb/view-state.json',JSON.stringify({...emptyViewState(),markdownEditor:{revealScope:'block',markerStyle:'injected',copyFormat:'plain',formatShortcuts:false}}));
  assert.deepEqual(readViewState('/w',disk.ops).markdownEditor,{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,revealScope:'block',copyFormat:'plain',formatShortcuts:false});
});

test('code fence and caret preferences default on, validate booleans and persist disabled choices',async()=>{
  for(const field of ['revealCodeFences','autoCloseCodeFences','autoContinueBlocks','followCaret','mergeAdjacentFormatting'] as const){
    assert.equal(markdownEditorOptions(undefined)[field],true);
    assert.equal(markdownEditorOptions({[field]:'false'})[field],true);
    assert.equal(markdownEditorOptions({[field]:false})[field],false);
  }
  const disk=createMemoryFs(),buffer=createBufferedFs();
  const c=new WorkspaceController(openSession('/fences',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(disk.ops));
  const options={revealCodeFences:false,autoCloseCodeFences:false,autoContinueBlocks:false,followCaret:false};
  await c.execute({kind:'markdown-editor-options',options});
  assert.deepEqual(readViewState('/fences',disk.ops).markdownEditor,{...DEFAULT_MARKDOWN_EDITOR_OPTIONS,...options});
});

test('indent width defaults to four and only accepts supported numeric widths',async()=>{
  assert.equal(markdownEditorOptions(undefined).indentSize,4);
  for(const width of [2,4,8])assert.equal(markdownEditorOptions({indentSize:width}).indentSize,width);
  for(const width of [0,-1,3,16,'2',null])assert.equal(markdownEditorOptions({indentSize:width}).indentSize,4);
  const disk=createMemoryFs(),buffer=createBufferedFs();
  const c=new WorkspaceController(openSession('/indent',{ops:buffer.ops}),emptyViewState(),buffer,toAsync(disk.ops));
  await c.execute({kind:'markdown-editor-options',options:{indentSize:2}});
  assert.equal(readViewState('/indent',disk.ops).markdownEditor?.indentSize,2);
});

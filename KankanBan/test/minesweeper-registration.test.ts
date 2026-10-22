import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AVAILABLE_EXTENSIONS,extensionAvailable} from '../src/extensions/registry.ts';
import {validExtensionTutorial} from '../src/core/tutorial-schema.ts';

test('minesweeper is a managed extension card with its own tutorial',()=>{
 const manifest=AVAILABLE_EXTENSIONS.find(extension=>extension.id==='minesweeper');
 assert.ok(manifest,'the manager must offer a minesweeper extension card');
 assert.ok(validExtensionTutorial(manifest.tutorial));
 assert.ok(extensionAvailable('ext-minesweeper'));
 assert.equal(extensionAvailable('ext-minesweeper',{minesweeper:{installed:true,enabled:false,config:{}}}),false);
});

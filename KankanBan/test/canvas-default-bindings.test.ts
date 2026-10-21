import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canvasBindings} from '../src/core/canvas-drag.ts';
test('default gestures move the window on left/right and pan with middle/chord; custom bindings survive',()=>{
 assert.deepEqual(canvasBindings({}),{left:'window-fixed',right:'window-desktop',combined:'pan'});
 const custom={left:'pan',right:'window-fixed',combined:'window-desktop'} as const;
 assert.deepEqual(canvasBindings({canvasDragBindings:custom}),custom);
});

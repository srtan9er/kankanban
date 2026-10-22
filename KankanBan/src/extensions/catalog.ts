import {gitExtension} from './git/definition.ts';
import {minesweeperExtension} from './minesweeper/definition.ts';
import type {ExtensionDefinition} from './contracts.ts';

/** The sole TypeScript registration point. Views are lazy: core/MCP never load React UI. */
export const BUILTIN_EXTENSIONS:readonly ExtensionDefinition[]=[gitExtension,minesweeperExtension];
export const AVAILABLE_EXTENSIONS=BUILTIN_EXTENSIONS.map(extension=>extension.manifest);
export const GIT_EXTENSION=gitExtension.manifest;
export const MINESWEEPER_EXTENSION=minesweeperExtension.manifest;

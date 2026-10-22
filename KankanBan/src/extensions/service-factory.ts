import type {ExtensionService} from './registry.ts';
import {DesktopExtensionService,type ExtensionTransport} from './desktop-service.ts';
import {MinesweeperService} from './minesweeper/service.ts';

/** Built-in local and native services share the same host and lifecycle. */
export function createExtensionService(id:string,transport?:ExtensionTransport):ExtensionService|undefined{
 if(id==='minesweeper')return new MinesweeperService();
 return transport?new DesktopExtensionService(id,transport):undefined;
}

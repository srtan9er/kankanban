import texts from './zh-CN.json' with {type:'json'};
import {defineExtension} from '../definition.ts';
import {EXTENSION_API_VERSION} from '../contracts.ts';
import {MinesweeperService} from './service.ts';
import {minesweeperTutorial} from './tutorial.ts';

export const minesweeperExtension=defineExtension({
 manifest:{id:'minesweeper',version:'0.1.0',apiVersion:EXTENSION_API_VERSION,nameKey:'extension/minesweeper.title',descriptionKey:'extension/minesweeper.description',capabilities:['local-game'],tutorial:minesweeperTutorial},
 createService:()=>new MinesweeperService(),
 loadView:()=>import('./MinesweeperPanel.tsx').then(module=>({default:module.MinesweeperPanel})),
 initialSize:{width:640,height:600},stateVersion:1,
 restorePreference:preference=>{
  const {game,...config}=preference.config;
  return {...preference,config,...(!preference.state&&game!==undefined?{state:{version:1,value:{game}}}:{})};
 }
},{namespace:'extension/minesweeper',messages:texts});

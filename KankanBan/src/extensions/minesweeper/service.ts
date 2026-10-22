import type {ExtensionService} from '../registry.ts';
import {uiText} from '../../i18n/text.ts';
import {newGame,play,readGame,isDifficulty,type MineGame} from './game.ts';

/** A local extension still runs only in the workspace's authoritative writer. */
export class MinesweeperService implements ExtensionService{
 private game:MineGame|null=null;
 private enabled=false;
 async initialize(config:Record<string,unknown>){await this.configure(config);}
 async configure(config:Record<string,unknown>){
  let game:MineGame;
  if(config.game!==undefined)game=readGame(config.game);
  else{
   const difficulty=config.difficulty??'easy';if(!isDifficulty(difficulty))throw new Error(uiText('minesweeper.invalidGame'));
   game=newGame(difficulty);
  }
  this.game=game;
 }
 async enable(){if(!this.game)throw new Error(uiText('extensions.missing'));this.enabled=true;}
 async disable(){this.enabled=false;}
 async dispose(){this.enabled=false;this.game=null;}
 status(){return {enabled:this.enabled,game:this.game?readGame(this.game):null};}
 serialize(){if(!this.game)throw new Error(uiText('extensions.missing'));return {game:readGame(this.game)};}
 async invoke(method:string,args:Record<string,unknown>){
  if(!this.enabled||!this.game)throw new Error(uiText('extensions.notEnabled'));
  if(method==='state')return this.status();
  if(args.gameId!==this.game.id)throw new Error(uiText('minesweeper.staleGame'));
  if(method==='new-game'){
   if(!isDifficulty(args.difficulty))throw new Error(uiText('minesweeper.invalidAction'));
   this.game=newGame(args.difficulty);
  }else if(method==='reveal'||method==='flag'||method==='chord')this.game=play(this.game,method,args.index as number);
  else throw new Error(uiText('extensions.invalid'));
  return this.status();
 }
}

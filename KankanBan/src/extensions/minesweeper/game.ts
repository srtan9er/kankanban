import {uiText} from './text.ts';

export const DIFFICULTIES={easy:{width:9,height:9,mines:10},medium:{width:16,height:16,mines:40},hard:{width:30,height:16,mines:99}} as const;
export type Difficulty=keyof typeof DIFFICULTIES;
export type MineGame={version:1;id:string;difficulty:Difficulty;width:number;height:number;mines:number;seed:number;phase:'ready'|'playing'|'won'|'lost';field:number[]|null;revealed:number[];flags:number[];exploded:number|null;moves:number};
export type MineAction='reveal'|'flag'|'chord';
export const isDifficulty=(value:unknown):value is Difficulty=>typeof value==='string'&&Object.hasOwn(DIFFICULTIES,value);
const integer=(value:unknown,min:number,max:number):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=min&&value<=max;
const invalid=()=>new Error(uiText('extension/minesweeper.invalidGame'));

export function newGame(difficulty:Difficulty='easy',seed=crypto.getRandomValues(new Uint32Array(1))[0]!):MineGame{
 if(!isDifficulty(difficulty)||!integer(seed,0,0xffffffff))throw invalid();
 return {version:1,id:crypto.randomUUID(),difficulty,...DIFFICULTIES[difficulty],seed,phase:'ready',field:null,revealed:[],flags:[],exploded:null,moves:0};
}
export function neighbors(game:Pick<MineGame,'width'|'height'>,index:number):number[]{
 const x=index%game.width,y=Math.floor(index/game.width),result:number[]=[];
 for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if((dx||dy)&&x+dx>=0&&x+dx<game.width&&y+dy>=0&&y+dy<game.height)result.push((y+dy)*game.width+x+dx);
 return result;
}

/** Stored games are bounded, versioned data, never executable plugin content. */
export function readGame(value:unknown):MineGame{
 if(!value||typeof value!=='object')throw invalid();const g=value as MineGame;
 if(g.version!==1||typeof g.id!=='string'||!/^[a-zA-Z0-9._-]{1,80}$/.test(g.id)||!isDifficulty(g.difficulty))throw invalid();
 const preset=DIFFICULTIES[g.difficulty],size=preset.width*preset.height;
 if(g.width!==preset.width||g.height!==preset.height||g.mines!==preset.mines||!integer(g.seed,0,0xffffffff)||!integer(g.moves,0,1e9)||!['ready','playing','won','lost'].includes(g.phase))throw invalid();
 const indices=(v:unknown):v is number[]=>Array.isArray(v)&&v.length<=size&&v.every(i=>integer(i,0,size-1))&&new Set(v).size===v.length;
 if(!indices(g.revealed)||!indices(g.flags)||g.flags.some(i=>g.revealed.includes(i)))throw invalid();
 if(g.phase==='ready'){
  if(g.field!==null||g.revealed.length||g.exploded!==null)throw invalid();
 }else{
  if(!Array.isArray(g.field)||g.field.length!==size||!g.field.every(n=>integer(n,0,9))||g.field.filter(n=>n===9).length!==g.mines)throw invalid();
  const field=g.field;
  if(field.some((n,i)=>n!==9&&n!==neighbors(g,i).filter(j=>field[j]===9).length))throw invalid();
  if(g.phase==='lost'){
   if(!integer(g.exploded,0,size-1)||field[g.exploded]!==9||!g.revealed.includes(g.exploded))throw invalid();
  }else if(g.exploded!==null||g.revealed.some(i=>field[i]===9)||(g.phase==='won')!==(g.revealed.length===size-g.mines))throw invalid();
 }
 return {version:1,id:g.id,difficulty:g.difficulty,...preset,seed:g.seed,phase:g.phase,field:g.field?[...g.field]:null,revealed:[...g.revealed],flags:[...g.flags],exploded:g.exploded,moves:g.moves};
}

function layMines(game:MineGame,first:number):number[]{
 const excluded=new Set([first,...neighbors(game,first)]),candidates=Array.from({length:game.width*game.height},(_,i)=>i).filter(i=>!excluded.has(i));let seed=game.seed;
 const random=()=>{seed=(seed+0x6d2b79f5)>>>0;let n=Math.imul(seed^(seed>>>15),1|seed);n^=n+Math.imul(n^(n>>>7),61|n);return ((n^(n>>>14))>>>0)/4294967296;};
 const field=Array<number>(game.width*game.height).fill(0);
 for(let i=0;i<game.mines;i++){const j=i+Math.floor(random()*(candidates.length-i));[candidates[i],candidates[j]]=[candidates[j]!,candidates[i]!];field[candidates[i]!]=9;}
 return field.map((n,i)=>n===9?9:neighbors(game,i).filter(j=>field[j]===9).length);
}

/** One input produces one immutable turn; flood fill uses a bounded work queue. */
export function play(game:MineGame,action:MineAction,index:number):MineGame{
 if(!integer(index,0,game.width*game.height-1)||!['reveal','flag','chord'].includes(action))throw new Error(uiText('extension/minesweeper.invalidAction'));
 if(game.phase==='won'||game.phase==='lost')return game;
 if(action==='flag'){
  if(game.revealed.includes(index))return game;
  return {...game,flags:game.flags.includes(index)?game.flags.filter(i=>i!==index):[...game.flags,index].sort((a,b)=>a-b),moves:game.moves+1};
 }
 if(game.flags.includes(index))return game;
 if(action==='reveal'&&game.revealed.includes(index))return play(game,'chord',index);
 let starts=[index];
 if(action==='chord'){
  if(!game.field||!game.revealed.includes(index)||!game.field[index])return game;
  const around=neighbors(game,index);
  if(around.filter(i=>game.flags.includes(i)).length!==game.field[index])return game;
  starts=around.filter(i=>!game.revealed.includes(i)&&!game.flags.includes(i));if(!starts.length)return game;
 }
 const field=game.field??layMines(game,index),flags=new Set(game.flags),opened=new Set(game.revealed),queued=new Set(starts),queue=[...starts];let exploded:number|null=null;
 for(let head=0;head<queue.length;head++){
  const i=queue[head]!;if(opened.has(i)||flags.has(i))continue;opened.add(i);
  if(field[i]===9){exploded=i;break;}
  if(field[i]===0)for(const j of neighbors(game,i))if(!opened.has(j)&&!flags.has(j)&&!queued.has(j)){queued.add(j);queue.push(j);}
 }
 const won=exploded===null&&opened.size===field.length-game.mines;
 return {...game,field,revealed:[...opened].sort((a,b)=>a-b),flags:won?field.flatMap((n,i)=>n===9?[i]:[]):game.flags,exploded,phase:exploded!==null?'lost':won?'won':'playing',moves:game.moves+1};
}

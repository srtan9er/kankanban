import {useEffect,useMemo,useRef,useState,useSyncExternalStore,type KeyboardEvent} from 'react';
import {uiText} from './text.ts';
import {DIFFICULTIES,readGame,type Difficulty} from './game.ts';
import type {ExtensionViewProps} from '../contracts.ts';
import {MessageNotice,Icon,ExtensionSurface} from '../ui.tsx';
import './minesweeper.css';

export function MinesweeperPanel({context}:ExtensionViewProps){
 const config=useSyncExternalStore(context.subscribe,context.getSnapshot,context.getSnapshot),stored=config.state?.value.game;
 const parsed=useMemo(()=>{try{return {game:stored===undefined?null:readGame(stored),error:''};}catch(reason){return {game:null,error:String(reason)};}},[stored]);
 const [error,setError]=useState(''),[pending,setPending]=useState(0),[active,setActive]=useState(0),[help,setHelp]=useState(false),board=useRef<HTMLTableElement>(null),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
 const game=parsed.game;
 useEffect(()=>{setActive(0);},[game?.id]);
 const enabled=config?.installed!==false&&config?.enabled!==false;
 if(!game)return <ExtensionSurface className="minesweeper-panel" interactive={false}><p>{uiText('extension/minesweeper.unavailable')}</p><MessageNotice text={parsed.error}/></ExtensionSurface>;
 const finished=game.phase==='won'||game.phase==='lost',revealed=new Set(game.revealed),flags=new Set(game.flags);
 const perform=async(method:string,args:Record<string,unknown>={})=>{
  if(!enabled)return;setPending(n=>n+1);setError('');
  try{await context.invoke(method,{...args,gameId:game.id});}
  catch(reason){if(alive.current)setError(String(reason));}
  finally{if(alive.current)setPending(n=>n-1);}
 };
 const keyboard=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  if(event.altKey||event.ctrlKey||event.metaKey)return;
  const row=Math.floor(index/game.width),column=index%game.width;
  const next=event.key==='ArrowLeft'?row*game.width+Math.max(0,column-1):event.key==='ArrowRight'?row*game.width+Math.min(game.width-1,column+1):event.key==='ArrowUp'?Math.max(0,row-1)*game.width+column:event.key==='ArrowDown'?Math.min(game.height-1,row+1)*game.width+column:null;
  if(next!==null){event.preventDefault();event.stopPropagation();setActive(next);board.current?.querySelector<HTMLButtonElement>(`[data-mine-cell="${next}"]`)?.focus();}
  else if(['f','F','Enter',' '].includes(event.key)){event.preventDefault();event.stopPropagation();if(!finished)void perform(event.key.toLowerCase()==='f'?'flag':'reveal',{index});}
 };
 const safeLeft=game.width*game.height-game.mines-game.revealed.filter(i=>game.field?.[i]!==9).length;
 return <ExtensionSurface className="minesweeper-panel" data-game-id={game.id} interactive={false}>
  <header className="minesweeper-toolbar">
   <select aria-label={uiText('extension/minesweeper.difficulty')} value={game.difficulty} disabled={!enabled||pending>0} onPointerDown={event=>event.stopPropagation()} onChange={event=>void perform('new-game',{difficulty:event.target.value as Difficulty})}>{(Object.keys(DIFFICULTIES) as Difficulty[]).map(difficulty=><option value={difficulty} key={difficulty}>{uiText(`extension/minesweeper.${difficulty}`)}</option>)}</select>
   <div className="toolbar-capsule"><button className="minesweeper-new" disabled={!enabled||pending>0} title={uiText('extension/minesweeper.newGameHint')} onClick={()=>void perform('new-game',{difficulty:game.difficulty})}><Icon name="refresh"/>{uiText('extension/minesweeper.newGame')}</button></div>
   <div className="toolbar-capsule"><button aria-expanded={help} onClick={()=>setHelp(value=>!value)}>{uiText('extension/minesweeper.help')}</button></div>
  </header>
  <dl className="minesweeper-counters">
   <div><dt><Icon name="flag"/>{uiText('extension/minesweeper.remainingMines')}</dt><dd>{game.mines-game.flags.length}</dd></div>
   <div><dt>{uiText('extension/minesweeper.safeLeft')}</dt><dd>{safeLeft}</dd></div>
   <div><dt>{uiText('extension/minesweeper.moves')}</dt><dd>{game.moves}</dd></div>
  </dl>
  <p className="minesweeper-status" data-phase={game.phase} role="status">{uiText(`extension/minesweeper.${game.phase}`)}</p>
  <ExtensionSurface className="minesweeper-board-scroll" onContextMenu={event=>{event.preventDefault();event.stopPropagation();}} onDoubleClick={event=>event.stopPropagation()}>
   <table ref={board} className="minesweeper-board" role="grid" aria-label={uiText('extension/minesweeper.board')} aria-rowcount={game.height} aria-colcount={game.width}><tbody>
    {Array.from({length:game.height},(_,row)=><tr key={row}>{Array.from({length:game.width},(_,column)=>{
     const index=row*game.width+column,number=game.field?.[index]??0,open=revealed.has(index),flag=flags.has(index),mine=number===9&&game.phase==='lost',wrong=flag&&game.phase==='lost'&&number!==9;
     const state=game.exploded===index?'hit':wrong?'wrong-flag':flag?'flagged':mine?'mine':open?'revealed':'hidden';
     const description=state==='hit'?uiText('extension/minesweeper.hit'):wrong?uiText('extension/minesweeper.wrongFlag'):flag?uiText('extension/minesweeper.flagged'):mine?uiText('extension/minesweeper.mine'):open?number?uiText('extension/minesweeper.number',{arg0:number}):uiText('extension/minesweeper.empty'):uiText('extension/minesweeper.hidden');
     return <td key={column} role="gridcell"><button className="mine-cell" data-mine-cell={index} data-state={state} data-number={open?number:undefined} disabled={!enabled||finished} tabIndex={active===index?0:-1} aria-label={uiText('extension/minesweeper.cell',{arg0:row+1,arg1:column+1,arg2:description})} onFocus={()=>setActive(index)} onKeyDown={event=>keyboard(event,index)} onPointerDown={event=>{event.stopPropagation();if(event.button===2){event.preventDefault();void perform('flag',{index});}}} onClick={event=>{event.stopPropagation();if(event.button===0)void perform('reveal',{index});}}>
      {wrong?<Icon name="close"/>:flag?<Icon name="flag"/>:mine?<Icon name="mine"/>:open&&number>0?number:null}
     </button></td>;
    })}</tr>)}
   </tbody></table>
  </ExtensionSurface>
  <footer className="minesweeper-footer"><p>{uiText('extension/minesweeper.controls')}</p>{help&&<div className="minesweeper-help"><p>{uiText('extension/minesweeper.helpBody')}</p><p>{uiText('extension/minesweeper.shared')}</p></div>}</footer>
  <MessageNotice text={error||parsed.error}/>
 </ExtensionSurface>;
}

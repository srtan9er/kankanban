import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newGame,play,readGame,neighbors,DIFFICULTIES,type MineGame} from '../src/extensions/minesweeper/game.ts';
import {MinesweeperService} from '../src/extensions/minesweeper/service.ts';

test('all three boards start covered and the first cell and its neighbors are always safe',()=>{
 for(const difficulty of Object.keys(DIFFICULTIES) as (keyof typeof DIFFICULTIES)[])for(let seed=0;seed<20;seed++){
  const fresh=newGame(difficulty,seed),index=seed%2===0?0:Math.floor(fresh.width*fresh.height/2);
  const game=play(fresh,'reveal',index);
  assert.equal(fresh.field,null);assert.equal(fresh.revealed.length,0);
  assert.equal(game.field!.filter(n=>n===9).length,game.mines);
  assert.ok([index,...neighbors(game,index)].every(i=>game.field![i]!==9));assert.equal(game.field![index],0);
  assert.ok(game.revealed.length>1);assert.deepEqual(readGame(JSON.parse(JSON.stringify(game))),game);
 }
});

test('the seeded shuffle is reproducible and flags before the first move never generate a board',()=>{
 const fresh=newGame('easy',42),flagged=play(fresh,'flag',0);
 assert.deepEqual(flagged.flags,[0]);assert.equal(flagged.phase,'ready');assert.equal(play(flagged,'reveal',0),flagged);
 const game=play(play(flagged,'flag',0),'reveal',0),other=play(newGame('easy',42),'reveal',0);
 assert.deepEqual(game.field,other.field);assert.deepEqual(game.revealed,other.revealed);assert.equal(fresh.moves,0);
});

test('hitting a mine loses, opening all safe cells wins, and finished games cannot be changed',()=>{
 const started=play(newGame('easy',9),'reveal',40),mine=started.field!.indexOf(9),lost=play(started,'reveal',mine);
 assert.equal(lost.phase,'lost');assert.equal(lost.exploded,mine);assert.equal(play(lost,'flag',1),lost);
 let won=started;for(let i=0;i<won.field!.length;i++)if(won.field![i]!==9)won=play(won,'reveal',i);
 assert.equal(won.phase,'won');assert.equal(won.revealed.length,71);assert.equal(won.flags.length,10);assert.equal(play(won,'reveal',mine),won);
 assert.deepEqual(readGame(won),won);assert.deepEqual(readGame(lost),lost);
});

function chordFixture():{game:MineGame;index:number;hidden:number[]}{
 for(let seed=0;seed<40;seed++){
  const game=play(newGame('easy',seed),'reveal',40);
  for(const index of game.revealed){const around=neighbors(game,index),hidden=around.filter(i=>!game.revealed.includes(i));if(game.field![index]!>0&&hidden.some(i=>game.field![i]!==9))return {game,index,hidden};}
 }
 throw new Error('fixture must contain an unresolved boundary');
}
test('chording requires matching flags, reveals neighbors, and wrong flags can still lose',()=>{
 const {game,index,hidden}=chordFixture();assert.equal(play(game,'chord',index),game);
 let flagged=game;for(const i of hidden)if(game.field![i]===9)flagged=play(flagged,'flag',i);
 const opened=play(flagged,'chord',index);assert.ok(opened.revealed.length>game.revealed.length);assert.notEqual(opened.phase,'lost');
 const mine=hidden.find(i=>game.field![i]===9)!,safe=hidden.find(i=>game.field![i]!==9)!;
 const wrong=play(play(flagged,'flag',mine),'flag',safe);assert.equal(play(wrong,'chord',index).phase,'lost');
});

test('invalid indices and malformed stored boards are rejected without altering a game',()=>{
 const fresh=newGame('easy',1),started=play(fresh,'reveal',0),before=JSON.stringify(started);
 for(const index of [-1,81,NaN,1.5])assert.throws(()=>play(started,'reveal',index));
 for(const malformed of [{...fresh,width:9999},{...fresh,flags:[0,0]},{...started,field:started.field!.map(()=>0)},{...fresh,phase:'won'},{...started,revealed:[...started.revealed,started.revealed[0]!]}])assert.throws(()=>readGame(malformed));
 assert.equal(JSON.stringify(started),before);
});

test('the extension service uses the shared lifecycle, validates requests and rejects stale game windows',async()=>{
 const service=new MinesweeperService();await service.initialize({game:newGame('easy',5)});await service.enable();
 const id=service.serialize().game.id;
 await service.invoke('flag',{gameId:id,index:0});assert.deepEqual(service.serialize().game.flags,[0]);
 const snapshot=service.serialize();snapshot.game.flags.push(1);assert.deepEqual(service.serialize().game.flags,[0]);
 const saved=service.serialize();await assert.rejects(service.configure({game:{bad:true}}));assert.deepEqual(service.serialize(),saved);
 await service.invoke('new-game',{difficulty:'medium',gameId:id});assert.equal(service.serialize().game.width,16);
 await assert.rejects(service.invoke('reveal',{gameId:id,index:0}));
 await assert.rejects(service.invoke('reveal',{gameId:service.serialize().game.id,index:10000}));
 await service.disable();await assert.rejects(service.invoke('flag',{index:0}));await service.enable();assert.equal(service.serialize().game.width,16);
 await service.dispose();await assert.rejects(service.invoke('state',{}));
});

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { create, defaults } from '../src/index.ts';
import { GroupChat } from '../src/group-chat.ts';

function fixture(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'coo-rooms-'));
  const ctx={ dataDir:dir,botDir:dir,id:'companion',timezone:'Asia/Shanghai',cfg:{...defaults(), displayName:'鱼鱼'},
    secret:()=>'',storeSecret(){},persist(){},async restart(){} };
  const w:any=create(ctx as never);
  const pending:any[]=[];
  w.host={modelFacts:{accepts:()=>true},pushDeferred(event:any){ pending.push(event); }};
  t.after(()=>{w.memoryStore.close();rmSync(dir,{recursive:true,force:true});});
  const ui=(panel:string,input:object)=>Promise.resolve().then(()=>w.webUi().invoke(panel,panel,[{clientId:'my-window-1234',...input}]));
  const bot=(name:string,input:object)=>w.tools().find((spec:any)=>spec.name==='companion_'+name).handler(input);
  return {w,pending,ui,bot};
}

test('棋局走宿主事件，迟到消息作废，独占期间暂缓闲时唤醒',async t=>{
  const {w,pending,ui,bot}=fixture(t);
  await bot('gomoku',{action:'invite',text:'下棋吗'});
  const invitation=await ui('gomoku',{action:'get'});
  assert.equal(invitation.status,'invited');
  const game=await ui('gomoku',{action:'start',rev:invitation.rev,gameId:invitation.id,first:'assistant'});
  assert.equal(game.modelEnabled,true);
  assert.equal(pending[0].origin,'external');
  assert.equal(w.gameEngaged(),true);
  assert.equal(w.idleContext(new Date()),null);
  assert.equal(pending.at(-1).type,'companion.gomoku');
  assert.match(pending.at(-1).render().text,/五子棋/);
  const result=await bot('gomoku',{action:'move',gameId:game.id,ply:0,at:'H8'});
  assert.equal(typeof result,'string');
  assert.equal(pending.at(-1).render(),null);
  const board=await ui('gomoku',{action:'get'});
  assert.equal(board.turn,'player');
  await ui('gomoku',{action:'exit',gameId:board.id,rev:board.rev});
  assert.equal(w.gameEngaged(),false);
});

test('同批投递群消息与棋局时不能把内容发到群里',()=>{
  const type='companion.gomoku';
  const groups=new GroupChat();
  groups.queued();
  groups.phase({state:'delivering', running:[],enteredAt:new Date().toISOString()} as any,{
    latestCursor:()=>1,range:()=>[{type,source:'companion',origin:'external',text:'私人发言'}]
  } as any);
  groups.settled('12345',true,'33333');
  assert.equal(groups.target,'blocked');
});

test('棋局回合只允许使用五子棋工具，回合结束后恢复',async t=>{
  const {w,bot}=fixture(t);
  const game={type:'companion.gomoku',source:'companion',contextDelivery:'deliver'};
  const group={type:'qq.message',source:'companion',meta:{companionGroupId:'45678'}};
  w.onEventsSettled([game],'delivered');
  assert.doesNotMatch(await bot('gomoku',{action:'get'}),/房间/);
  assert.match(await bot('journal',{action:'today'}),/房间/);
  assert.match(await w.dispatch('qq_recent',{}),/房间/);
  w.onEventsSettled([group],'delivered');
  assert.equal(w.groups.target,'blocked');
  w.onRunPhase({state:'idle'});
  assert.doesNotMatch(await bot('gomoku',{action:'get'}),/房间|群聊/);
});

test('群聊不能读写私人工具，离线可本地对弈，放置棋局不会一直阻塞日常',async t=>{
  const {w,pending,ui,bot}=fixture(t);
  w.inGroupTurn=()=>true;
  assert.match(await bot('gomoku',{action:'get'}),/群聊/);
  assert.match(await bot('journal',{action:'today'}),/群聊/);
  w.inGroupTurn=()=>false;
  w.host=null;
  const initial=await ui('gomoku',{action:'get'});
  assert.equal(initial.modelEnabled,false);
  await ui('gomoku',{action:'start',first:'assistant',rev:initial.rev,gameId:initial.id});
  assert.equal(w.gameEngaged(),true);
  assert.equal(pending.length,0);
  w.gomoku.lastActivityAt=()=>Date.now()-3_600_000;
  assert.equal(w.gameEngaged(),false);
});

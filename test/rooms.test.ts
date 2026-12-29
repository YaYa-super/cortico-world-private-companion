import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { create, defaults } from '../src/index.ts';
import { RoomResponseError } from '../src/room-model.ts';
import { GroupChat } from '../src/group-chat.ts';
import { evaluate } from '../src/proactive.ts';

function fixture(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'coo-rooms-'));
  const ctx={ dataDir:dir,botDir:dir,id:'companion',timezone:'Asia/Shanghai',cfg:{...defaults(), displayName:'鱼鱼'},
    secret:()=>'',storeSecret(){},persist(){},async restart(){} };
  const w:any=create(ctx as never);
  const pending:any[]=[];
  w.host={modelFacts:{accepts:()=>true},pushDeferred(event:any){ pending.push(event); }};
  t.after(()=>{w.chessDialogue.close();w.chessTurns.close();w.callRoom?.close();w.memoryStore.close();rmSync(dir,{recursive:true,force:true});});
  const ui=(method:string,input:object)=>Promise.resolve().then(()=>w.webUi().invoke(method==='call'?'call':'chess',method,[{clientId:'my-window-1234',...input}]));
  const bot=(name:string,input:object)=>w.tools().find((spec:any)=>spec.name==='companion_'+name).handler(input);
  return {w,pending,ui,bot};
}

const noon = Date.parse('2026-12-28T12:00:00+08:00');
test('通话文字一次刷新冷却并送入本机私聊，主会话房间提示和鱼鱼回复不算人话',async t=>{
  t.mock.timers.enable({apis:['Date'],now:noon});
  const {w,pending,ui,bot}=fixture(t);
  const {callId}=await ui('call',{action:'start'});
  await bot('call',{action:'accept',callId});
  const live=await ui('call',{action:'get'});
  assert.equal(w.probeLastUser(noon),null);
  const message=await ui('call',{action:'say',turn:live.turn,callId,text:'今晚想一起看烟花'});
  const event={...pending.at(-1),...pending.at(-1).render(),source:'companion',contextDelivery:'deliver',ts:new Date().toISOString()};
  w.host.store={latestCursor:()=>1,range:()=>[event],get:()=>event};
  w.onEventsSettled([event],'delivered');
  w.captureIncoming();
  assert.equal(w.probeLastUser(noon),noon);
  assert.equal(w.state.lastTalkAt,new Date(noon).toISOString());
  assert.equal(w.state.sleepInteractionAt,noon);
  t.mock.timers.tick(3000);
  assert.match(await bot('call',{action:'reply',turn:message.turn,callId,text:'好呀'}),/通话内/);
  await ui('call',{action:'hangup',callId});
  assert.equal(w.probeLastUser(Date.now()),noon);
  assert.equal(w.memoryStore.eventCursor,1);
  assert.deepEqual(w.memoryStore.recentEvents().map((e:any)=>[e.text,e.scope,e.source]),[['今晚想一起看烟花','main','companion.call']]);
  assert.equal(w.spokenCount(),0);
  assert.equal(w.state.roomMoments.length,1);
  assert.equal(w.anniversaryBook.list().length,1);
  assert.match(w.consolidatePlanText(),/共同经历.*\n.*通话/);
  assert.doesNotMatch(JSON.stringify(w.state.roomMoments),/烟花|好呀/);
  assert.match(await bot('state',{}),/近期共同经历/);
  assert.equal(w.roomInvitation(new Date()),undefined);
  w.ctx.cfg.proactiveEnabled=true;
  const later=new Date(noon+70*60_000);
  const cue=w.roomInvitation(later);
  assert.match(cue.reason,/上次通话/);
  w.state.triggerSeen={[cue.key]:later.toISOString()};
  assert.equal(w.roomInvitation(new Date(+later+1000)),undefined);
});

test('静默挂断仅保留免打扰，未接和拒绝均无记录，真人输入与结束时钟互不冒充',async t=>{
  t.mock.timers.enable({apis:['Date'],now:noon});
  const {w,ui,bot}=fixture(t);
  const first=await ui('call',{action:'start'});
  await bot('call',{action:'decline',callId:first.callId});
  assert.equal(w.state.lastRoomEndAt,undefined);
  const {callId}=await ui('call',{action:'start'});
  await bot('call',{action:'accept',callId});
  await ui('call',{action:'hangup',callId});
  assert.equal(w.state.lastRoomEndAt,noon);
  const gate=(ms:number)=>evaluate({cfg:{...w.cfg(),proactiveEnabled:true,idleGateMin:15},
    state:{...w.state,sleeping:false},tz:w.tz(),now:new Date(noon+ms),lastUserAt:null,countToday:0});
  assert.equal(gate(1000).code,'idle');
  assert.ok(gate(15*60_000).ok);
  assert.equal(w.probeLastUser(noon),null);
  assert.deepEqual(w.memoryStore.recentEvents(),[]);
  assert.deepEqual(w.anniversaryBook.list(),[]);
  assert.equal(w.roomHistory(),'');
});

test('三种房间可以查记忆、写日记，禁止跨平台和清库，混入群消息时关闭私人权限',async t=>{
  const {w,bot}=fixture(t);
  await bot('remember',{kind:'fact',text:'海螺暗号是蓝色',scope:'desktop-pet.voice'});
  await bot('remember',{kind:'fact',text:'海螺暗号是绿色',scope:'qq:100001'});
  for(const type of ['companion.call','companion.chess','companion.gomoku']){
    w.onEventsSettled([{type,source:'companion',contextDelivery:'deliver'}],'delivered');
    const found=await bot('recall',{query:'海螺暗号'});
    assert.match(found,/蓝色/);
    assert.doesNotMatch(found,/绿色/);
    assert.match(await bot('recall',{query:'海螺暗号',scope:'*'}),/本机私聊/);
    assert.match(await bot('remember',{text:'不能写进另一个会话',scope:'qq:100001'}),/本机私聊/);
    const [other]=w.memoryStore.search('海螺暗号',{scope:'qq:100001'});
    assert.doesNotMatch(JSON.stringify(await bot('memory_read',{id:other.id})),/绿色/);
    assert.match(await bot('journal',{action:'write',text:'记一下今天的对局'}),/已记入/);
    assert.match(await bot('remember',{text:'约好了周末继续'+type,kind:'thread'}),/记下了/);
    assert.match(await bot('state',{action:'update',mood:76}),/已更新/);
    for(const name of ['qq_send','bili_search','companion_proactive','companion_memory','companion_screen'])
      assert.match(await w.dispatch(name,{action:'forget',query:'海螺暗号'}),/房间/);
    w.onEventsSettled([{type:'qq.message',source:'companion',meta:{companionGroupId:'45678'}}],'delivered');
    assert.match(await bot('recall',{query:'海螺暗号'}),/群聊/);
    w.onTurnEnded();
  }
});

test('闲置后才能提议续局，退出清除候选并重算空闲，不伪造发言或战绩',async t=>{
  t.mock.timers.enable({apis:['Date'],now:noon});
  const {w,ui,bot}=fixture(t);
  w.ctx.cfg.proactiveEnabled=true;
  const start=await ui('gomoku',{action:'start',first:'player',gameId:'',rev:0});
  await ui('gomoku',{action:'move',gameId:start.id,rev:start.rev,at:'H8'});
  await bot('gomoku',{action:'move',gameId:start.id,ply:1,at:'I8'});
  t.mock.timers.tick(59*60_000);
  assert.equal(w.roomInvitation(new Date()),undefined);
  t.mock.timers.tick(11*60_000);
  w.scheduleProactiveTriggers(new Date());
  assert.equal(w.state.pendingTrigger?.key,'room:resume:'+start.id);
  assert.match(w.state.pendingTrigger.reason,/五子棋/);
  assert.equal(w.roomInvitation(new Date()),undefined);
  const board=await ui('gomoku',{action:'get'});
  await ui('gomoku',{action:'exit',gameId:start.id,rev:board.rev});
  assert.equal(w.state.pendingTrigger,null);
  assert.equal(w.idleSince(noon,new Date()),Date.now());
  assert.equal(w.probeLastUser(Date.now()),noon);
  assert.equal(w.roomHistory(),'');
});

test('棋室联动覆盖普通与独立走棋，只有玩家操作刷新时间，只有真人聊天写原文',async t=>{
  t.mock.timers.enable({apis:['Date'],now:noon});
  const {w,ui,bot}=fixture(t);
  let game=await ui('chess',{action:'get',kind:'chess'});
  const send=async(action:string,extra={})=>game=await ui('chess',{action,kind:'chess',gameId:game.id,rev:game.rev,...extra});
  await send('start',{first:'player'});
  await send('chat',{text:'今天想试个新开局'});
  await send('move',{at:'f2f3'});
  t.mock.timers.tick(2000);
  await bot('chess',{action:'move',gameId:game.id,ply:1,at:'e7e5'});
  game=await ui('chess',{action:'get',kind:'chess'});
  assert.equal(game.moves.length,2);
  assert.equal(w.probeLastUser(Date.now()),noon);
  await send('move',{at:'g2g4'});
  t.mock.timers.tick(1000);
  w.chessTurns.hooks.play('chess',{action:'move',gameId:game.id,ply:3,at:'d8h4'});
  assert.equal(w.probeLastUser(Date.now()),noon+2000);
  assert.deepEqual(w.memoryStore.recentEvents().map((e:any)=>e.text),['今天想试个新开局']);
  assert.equal(w.state.roomMoments.length,1);
  assert.match(w.roomHistory(),/国际象棋.*4手.*我方获胜/);
  assert.equal(w.anniversaryBook.list().length,1);
  assert.equal(w.state.lastRoomEndAt,noon+3000);
  assert.equal(w.spokenCount(),0);
});

test('关闭捕获仍记互动时间，免打扰跨重启保留，不留下原文、摘要、邀约或纪念日',async t=>{
  t.mock.timers.enable({apis:['Date'],now:noon});
  const {w,ui,bot}=fixture(t);
  w.ctx.cfg.memoryCapture=false;
  const {callId}=await ui('call',{action:'start'});
  await bot('call',{action:'accept',callId});
  const live=await ui('call',{action:'get'});
  await ui('call',{action:'say',callId,turn:live.turn,text:'不留在记忆里'});
  await ui('call',{action:'hangup',callId});
  assert.equal(w.probeLastUser(noon),noon);
  assert.deepEqual(w.memoryStore.recentEvents(),[]);
  assert.equal(w.roomHistory(),'');
  assert.deepEqual(w.anniversaryBook.list(),[]);
  assert.equal(w.roomInvitation(new Date(noon+70*60_000)),undefined);
  w.memoryStore.close();
  const restarted:any=create(w.ctx);
  try {
    assert.equal(restarted.probeLastUser(noon+2000),noon);
    assert.equal(restarted.state.lastRoomEndAt,noon);
    assert.equal(restarted.roomHistory(),'');
  } finally {restarted.memoryStore.close();}
});

test('棋室一次读取三盘，仅返回有变化的棋种，互不覆盖',async t=>{
  const {ui,pending}=fixture(t);
  const boards=await ui('tables',{});
  const revs: Record<string,number>={};
  for(const kind of ['chess','xiangqi','gomoku']) {
    const board=boards[kind];
    assert.equal(board.kind,kind);
    const next=await ui(kind==='gomoku'?'gomoku':'chess',{kind,action:'start',gameId:board.id,rev:board.rev,first:'player'});
    revs[kind]=next.rev;
  }
  assert.deepEqual(await ui('tables',revs),{chess:null,xiangqi:null,gomoku:null});
  const all=await ui('tables',{});
  assert.equal(new Set(Object.values(all).map((b:any)=>b.id)).size,3);
  assert.equal(pending.length,0);
  await ui('gomoku',{action:'move',at:'H8',gameId:all.gomoku.id,rev:all.gomoku.rev});
  const changed=await ui('tables',revs);
  assert.equal(changed.chess,null);
  assert.equal(changed.xiangqi,null);
  assert.equal(changed.gomoku.moves[0].at,'H8');
  assert.equal(pending.at(-1).type,'companion.gomoku');
});

test('通话与棋室走宿主事件，迟到消息作废，独占期间暂缓闲时唤醒',async t=>{
  const {w,pending,ui,bot}=fixture(t);
  const {callId}=await ui('call',{action:'start'});
  assert.ok(callId);
  assert.equal(pending[0].type,'companion.call');
  assert.equal(pending[0].origin,'external');
  assert.equal(w.roomEngaged(),true);
  assert.equal(w.idleContext(new Date()),null);
  assert.equal((await bot('gomoku',{action:'invite'})).failed,true);
  assert.match(await bot('call',{action:'accept',callId}),/处理/);
  const live=await ui('call',{action:'get'});
  assert.equal(live.name,'鱼鱼');
  const sent=await ui('call',{action:'say',callId,turn:live.turn,text:'你好'});
  assert.match(pending.at(-1).render().text,/你好/);
  await ui('call',{action:'hangup',callId});
  assert.equal(pending.at(-1).render(),null);
  assert.equal((await bot('call',{action:'reply',callId,turn:sent.turn,text:'好'})).failed,true);
  assert.equal(w.roomEngaged(),false);
  await bot('gomoku',{action:'invite',text:'下棋吗'});
  const invitation=await ui('gomoku',{action:'get'});
  assert.equal(invitation.status,'invited');
  const game=await ui('gomoku',{action:'start',rev:invitation.rev,gameId:invitation.id,first:'assistant'});
  assert.equal(game.modelEnabled,true);
  assert.equal(pending.at(-1).type,'companion.gomoku');
  assert.match(pending.at(-1).render().text,/五子棋/);
  const blocked=await ui('call',{action:'start'});
  assert.equal(blocked.status,'idle');
  assert.match(blocked.dialBlock,/正在走棋/);
  assert.equal(pending.at(-1).type,'companion.gomoku');
  const result=await bot('gomoku',{action:'move',gameId:game.id,ply:0,at:'H8'});
  assert.equal(typeof result,'string');
  assert.equal(pending.at(-1).render(),null);
  const board=await ui('gomoku',{action:'get'});
  assert.equal(board.turn,'player');
  await ui('gomoku',{action:'exit',gameId:board.id,rev:board.rev});
  assert.equal(w.roomEngaged(),false);
});

test('同批投递群消息与通话或棋局时不能把内容发到群里',()=>{
  for (const type of ['companion.call','companion.gomoku','companion.chess']) {
    const groups=new GroupChat();
    groups.queued();
    groups.phase({state:'delivering', running:[],enteredAt:new Date().toISOString()} as any,{
      latestCursor:()=>1,range:()=>[{type,source:'companion',origin:'external',text:'私人发言'}]
    } as any);
    groups.settled('12345',true,'33333');
    assert.equal(groups.target,'blocked');
  }
});

test('结清后只允许用对应房间的工具回答，不跨房间操作，回合结束后恢复',async t=>{
  const {w,bot}=fixture(t);
  const call={type:'companion.call',source:'companion',contextDelivery:'deliver'};
  const group={type:'qq.message',source:'companion',meta:{companionGroupId:'45678'}};
  w.onEventsSettled([call],'delivered');
  assert.match(await bot('gomoku',{action:'get'}),/房间/);
  assert.match(await w.dispatch('qq_recent',{}),/房间/);
  w.onEventsSettled([group],'delivered');
  assert.equal(w.groups.target,'blocked');
  w.onRunPhase({state:'idle'});
  assert.doesNotMatch(await bot('gomoku',{action:'get'}),/房间|群聊/);
});

test('群聊不能读写私人工具，离线可本地对弈，放置棋局不会一直阻塞日常',async t=>{
  const {w,pending,ui,bot}=fixture(t);
  w.inGroupTurn=()=>true;
  assert.match(await bot('call',{action:'invite'}),/群聊/);
  assert.match(await bot('gomoku',{action:'get'}),/群聊/);
  assert.match(await bot('chess',{action:'get'}),/群聊/);
  assert.match(await bot('journal',{action:'today'}),/群聊/);
  w.inGroupTurn=()=>false;
  w.host=null;
  assert.match((await ui('call',{action:'start'})).dialBlock,/尚未连接/);
  const initial=await ui('gomoku',{action:'get'});
  assert.equal(initial.modelEnabled,false);
  await ui('gomoku',{action:'start',first:'assistant',rev:initial.rev,gameId:initial.id});
  assert.equal(w.roomEngaged(),true);
  assert.equal(pending.length,0);
  w.gomoku.lastActivityAt=()=>Date.now()-3_600_000;
  assert.equal(w.roomEngaged(),false);
});

for (const kind of ['chess','xiangqi']) {
  test(kind+' 在自己的房间用纯文本传盘，悔棋作废待投递提示，群聊与通话不能串场',async t=>{
    const {w,pending,ui,bot}=fixture(t);
    await bot('chess',{action:'invite',kind,text:'要来一局吗'});
    const invite=await ui('chess',{action:'get'});
    assert.equal(invite.kind,kind);
    const start=await ui('chess',{action:'start',kind,first:'player',rev:invite.rev,gameId:invite.id});
    assert.equal(w.roomEngaged(),true);
    assert.equal(w.idleContext(new Date()),null);
    const call=await ui('call',{action:'start'});
    assert.equal(call.status,'ringing');
    assert.equal(pending.at(-1).type,'companion.call');
    await ui('call',{action:'hangup',callId:call.callId});
    assert.deepEqual(await ui('chess',{action:'get',kind}),start);
    const board=await ui('chess',{action:'move',at:kind==='chess'?'e2e4':'b2e2',rev:start.rev,gameId:start.id});
    const e=pending.at(-1);
    assert.equal(e.type,'companion.chess');
    assert.equal(e.origin,'external');
    assert.equal(e.render().blobs,undefined);
    assert.match(e.render().text,/companion_chess/);
    assert.ok(e.render().text.includes(board.id));
    w.onEventsSettled([{...e,source:'companion'}],'delivered');
    assert.match(await bot('gomoku',{action:'get'}),/房间/);
    assert.match(await w.dispatch('qq_recent',{}),/房间/);
    assert.doesNotMatch(await bot('chess',{action:'get'}),/请只在当前互动房间/);
    w.askUndo=async()=>({agree:true});
    const request=await ui('chess',{action:'undo',rev:board.rev,gameId:board.id});
    assert.equal(request.undoRequest.status,'pending');
    await tick();
    const undo=await ui('chess',{action:'get',kind});
    assert.equal(undo.undoRequest.status,'accepted');
    assert.equal(e.render(),null);
    await bot('chess',{action:'move',gameId:board.id,ply:1,at:board.legal[0]});
    assert.equal((await ui('chess',{action:'get'})).moves.length,0);
    w.onRunPhase({state:'idle'});
    await ui('chess',{action:'exit',gameId:undo.id,rev:undo.rev});
    assert.equal(w.roomEngaged(),false);
    const {callId}=await ui('call',{action:'start'});
    assert.equal((await bot('chess',{action:'invite',kind})).failed,true);
    await ui('call',{action:'hangup',callId});
  });
}

const cutoff={kind:'response-incomplete',incompleteReason:'max_output_tokens'};
const settle=(w:any,event:any)=>w.onEventsSettled([{...event,source:'companion',contextDelivery:'deliver'}],'delivered');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('困难五子棋刚落子即可拨号，响铃和通话期间保留棋谱，挂断后原位续局',async t=>{
  const {w,ui,bot,pending}=fixture(t);
  let finish!:(arg:{at:string})=>void;
  w.thinkMove=()=>new Promise(resolve=>{finish=resolve;});
  const get=()=>ui('gomoku',{action:'get'});
  await ui('gomoku',{action:'start',hard:true,first:'assistant',rev:0,gameId:''});
  assert.match((await ui('call',{action:'get'})).dialBlock,/正在走棋/);
  assert.match((await ui('call',{action:'start'})).dialBlock,/正在走棋/);
  assert.equal(pending.length,0);
  finish({at:'H8'});
  await tick();
  const before=await get();
  assert.equal(before.turn,'player');
  assert.equal(w.gameEngaged(),true);
  assert.equal((await bot('call',{action:'invite'})).failed,true);
  assert.equal((await ui('call',{action:'get'})).dialBlock,undefined);
  const call=await ui('call',{action:'start'});
  assert.equal(call.status,'ringing');
  assert.equal(pending.length,1);
  assert.match(pending[0].render().text,/私人视频来电/);
  const move=()=>ui('gomoku',{action:'move',at:'I8',gameId:before.id,rev:before.rev});
  await assert.rejects(move(),/通话/);
  assert.match(await bot('call',{action:'accept',callId:call.callId}),/处理/);
  assert.equal((await ui('call',{action:'get'})).status,'connected');
  await assert.rejects(move(),/通话/);
  assert.deepEqual(await get(),before);
  await ui('call',{action:'hangup',callId:call.callId});
  assert.deepEqual(await get(),before);
  const resumed=await move();
  assert.equal(resumed.moves.length,2);
  assert.equal(resumed.id,before.id);
});

test('拨号等待已投递的棋室消息，过期的棋室聊天在挂断后不能补投',async t=>{
  const {w,ui,bot,pending}=fixture(t);
  const initial=await ui('gomoku',{action:'start',first:'player',rev:0,gameId:''});
  const chat=(rev:number)=>ui('gomoku',{action:'chat',gameId:initial.id,rev,text:'下哪里好'});
  const first=await chat(initial.rev);
  settle(w,pending[0]);
  assert.match((await ui('call',{action:'start'})).dialBlock,/棋室消息/);
  w.onRunPhase({state:'idle'});
  w.togetherActive=true;
  assert.match((await ui('call',{action:'start'})).dialBlock,/一起看/);
  w.togetherActive=false;
  await chat(first.rev);
  const late=pending.at(-1);
  const call=await ui('call',{action:'start'});
  assert.equal(call.status,'ringing');
  assert.equal(late.render(),null);
  await bot('call',{action:'decline',callId:call.callId,text:'等一下'});
  assert.equal((await ui('call',{action:'get'})).notice,'等一下');
  assert.equal(late.render(),null);
});

for (const kind of ['chess','xiangqi','gomoku']) {
  const method=kind==='gomoku'?'gomoku':'chess';
  const at=kind==='gomoku'?'H8':kind==='xiangqi'?'b2e2':'e2e4';

  test(kind+' 只在请求已投递且仍未走棋时恢复，同一手连续截断不会无限重试',async t=>{
    const {ui,pending,w,bot}=fixture(t);
    const s=await ui(method,{action:'start',kind,first:'assistant',rev:0,gameId:''});
    const id={gameId:s.id,rev:s.rev,kind};
    assert.equal(s.moveStatus,'thinking');
    await ui(method,{action:'ask',...id});
    assert.equal(pending.length,1);
    w.onTurnEnded(cutoff); // 另一个对话截断，本手还没有送进模型
    assert.equal(pending.length,1);
    const first=pending[0];
    assert.ok(first.render().text.includes(s.id));
    settle(w,first);
    const current=await ui('tables',{statusRev:0});
    w.onTurnEnded(cutoff);
    assert.equal(pending.length,2);
    assert.equal(first.render(),null);
    assert.match(pending[1].render().text,/只从当前合法走法/);
    const update=await ui('tables',{statusRev:current.statusRev,[kind]:s.rev});
    assert.equal(update[kind].moveStatus,'recovering');
    assert.equal(update[kind].rev,s.rev);
    settle(w,first); // 重复结清旧事件不能让新事件提前失败
    w.onTurnEnded(cutoff);
    assert.ok(pending[1].render());
    settle(w,pending[1]);
    w.onTurnEnded(cutoff);
    assert.equal((await ui(method,{action:'get',kind})).moveStatus,'stalled');
    assert.equal(pending.length,2);
    assert.equal((await ui(method,{action:'get',kind})).moves.length,0);
    const asked=await ui(method,{action:'ask',...id});
    settle(w,pending[2]);
    await bot(method,{action:'move',kind,gameId:asked.id,ply:0,at});
    w.onTurnEnded(cutoff);
    const done=await ui(method,{action:'get',kind});
    assert.equal(done.moves.length,1);
    assert.equal(done.moves[0].by,'assistant');
    assert.equal(done.turn,'player');
    assert.equal(done.moveStatus,undefined);
    assert.equal(pending.length,3);
  });

  test(kind+' 困难模式直接选一手，通过原规则校验并附言，结算不唤醒主会话',async t=>{
    const {ui,pending,w}=fixture(t);
    const inputs:any[]=[];
    w.thinkMove=async(input:any)=>{ inputs.push(input); return {at,text:'接住啦'}; };
    await ui(method,{action:'start',kind,hard:true,first:'assistant',rev:0,gameId:''});
    await tick();
    assert.equal(inputs.length,1);
    assert.equal(inputs[0].kind,kind);
    assert.match(inputs[0].prompt,/困难模式/);
    assert.doesNotMatch(inputs[0].prompt,/companion_|"action"|调用工具/);
    assert.match(inputs[0].prompt,/轮到你/);
    assert.equal(pending.length,0);
    const s=await ui(method,{action:'get',kind});
    assert.equal(s.moves[0].by,'assistant');
    assert.equal(s.moves[0].at,at);
    assert.equal(s.chat.at(-1).text,'接住啦');
    assert.equal(s.turn,'player');
  });
}

test('切换难度、电脑代下、悔棋、退出会取消在途的长推理，旧回复到达时丢弃',async t=>{
  const {ui,pending,w,bot}=fixture(t);
  let signal!:AbortSignal, reply!:(v:any)=>void;
  w.thinkMove=(_:any,s:AbortSignal)=>{ signal=s; return new Promise(resolve=>{reply=resolve;}); };
  const get=()=>ui('chess',{action:'get',kind:'xiangqi'});
  for (const action of ['difficulty','computer','undo','exit']) {
    const old=await get();
    const start=await ui('chess',{action:'start',kind:'xiangqi',first:'player',hard:true,gameId:old.id,rev:old.rev});
    const s=await ui('chess',{action:'move',kind:'xiangqi',gameId:start.id,rev:start.rev,at:'b2e2'});
    const blocked=await bot('chess',{action:'move',gameId:s.id,ply:1,at:'b9c7'});
    assert.match(blocked,/新.*走棋/);
    assert.equal(signal.aborted,false);
    w.askUndo=async()=>({agree:true});
    let changed=await ui('chess',{action,kind:'xiangqi',gameId:s.id,rev:s.rev,hard:false});
    if (action==='undo') {await tick(); changed=await get();}
    assert.equal(signal.aborted,true);
    const count=pending.length;
    reply({at:'b9c7',text:'迟到'});
    await tick();
    const latest=await get();
    assert.deepEqual(latest.moves,changed.moves);
    assert.equal(latest.rev,changed.rev);
    assert.equal(pending.length,count);
    if (action!=='exit') await ui('chess',{action:'exit',kind:'xiangqi',gameId:latest.id,rev:latest.rev});
  }
});

test('困难请求失败或非法走法只按原难度重试一次，不降级到主会话',async t=>{
  for(const bad of [true,false]) {
    const {ui,w,pending,bot}=fixture(t);
    const calls:any[]=[],logs:any[]=[];
    w.host.log={info:(_:string,d:any)=>logs.push(d)};
    w.thinkMove=(input:any,signal:AbortSignal)=>new Promise((resolve,reject)=>calls.push({input,signal,resolve,reject}));
    const start=await ui('chess',{action:'start',first:'assistant',hard:true,gameId:'',rev:0,kind:'chess'});
    if (bad) calls[0].reject(new SyntaxError('private-response-body'));
    else calls[0].resolve({at:'a1a7'});
    await tick();
    const s=await ui('chess',{action:'get',kind:'chess'});
    assert.equal(s.moveStatus,'recovering');
    assert.match(s.moveHint,/困难/);
    assert.equal(s.moveStartedAt,start.moveStartedAt);
    assert.equal(s.moves.length,0);
    assert.equal(pending.length,0);
    assert.equal(calls.length,2);
    assert.match(calls[1].input.prompt,/困难模式/);
    assert.doesNotMatch(calls[1].input.prompt,/companion_|普通额度/);
    assert.equal(calls[1].input.canRequestUndo,false);
    assert.match(await bot('chess',{action:'move',gameId:start.id,ply:0,at:'g1f3'}),/新.*走棋/);
    w.onTurnEnded();
    calls[1].resolve({at:'e2e4'});
    await tick();
    assert.equal(pending.length,0);
    assert.equal((await ui('chess',{action:'get'})).moves[0].at,'e2e4');
    const retry=logs.find(log=>log.event==='retry');
    assert.equal(retry.hard,true);
    assert.equal(retry.ply,0);
    assert.ok(retry.elapsedMs>=0);
    assert.match(retry.reason,bad?/JSON|格式|失败|异常/:/走法.*校验/);
    assert.doesNotMatch(JSON.stringify(logs),/private-response-body/);
  }
});

test('困难模式每次有完整四分钟，首次超时后旧请求不能覆盖下一次的计时或棋步',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:noon});
  const {ui,w,pending}=fixture(t);
  const calls:any[]=[];
  w.thinkMove=(input:any,signal:AbortSignal,progress:()=>void)=>new Promise(resolve=>calls.push({input,signal,resolve,progress}));
  const start=await ui('gomoku',{action:'start',first:'assistant',hard:true,gameId:'',rev:0});
  const get=()=>ui('gomoku',{action:'get'});
  assert.equal(start.moveStartedAt,noon);
  t.mock.timers.tick(18_000);
  calls[0].progress();
  assert.equal((await get()).moveHint,'正在雷霆大思考中');
  assert.equal((await get()).moveLastActivityAt,noon+18_000);
  t.mock.timers.tick(221_999);
  assert.equal(calls[0].signal.aborted,false);
  assert.equal(calls.length,1);
  t.mock.timers.tick(1);
  assert.ok(calls[0].signal.aborted);
  assert.equal(calls.length,2);
  calls[0].progress();
  calls[0].resolve({at:'H8'});
  await tick();
  const retry=await get();
  assert.equal(retry.moveStatus,'recovering');
  assert.equal(retry.moveLastActivityAt,undefined);
  assert.equal(retry.moveStartedAt,noon);
  t.mock.timers.tick(239_999);
  assert.equal(calls[1].signal.aborted,false);
  t.mock.timers.tick(1);
  assert.equal(calls[1].signal.aborted,true);
  calls[1].resolve({at:'I9'});
  await tick();
  const s=await get();
  assert.equal(s.moveStatus,'stalled');
  assert.equal(s.moveStartedAt,undefined);
  assert.equal(s.moves.length,0);
  assert.equal(calls.length,2);
  assert.equal(pending.length,0);
});

for (const [kind,at] of [['chess','e2e4'],['xiangqi','b2e2'],['gomoku','H8']]) {
  test(kind+' 连续先回两句再落子，保留同一个困难请求和起始时间，互不占用回复',async t=>{
    t.mock.timers.enable({apis:['Date','setTimeout'],now:noon});
    const {ui,w,pending}=fixture(t);
    const panel=kind==='gomoku'?'gomoku':'chess';
    const get=()=>ui(panel,{kind,action:'get'});
    const jobs:any[]=[];
    w.thinkMove=(input:any,signal:AbortSignal)=>new Promise(resolve=>jobs.push({input,signal,resolve}));
    w.replyToChessChat=async(input:any,signal:AbortSignal)=>{
      assert.notEqual(signal,jobs[0].signal);
      return '接到'+input.chat.at(-1).text;
    };
    const initial=await ui(panel,{kind,action:'start',first:'assistant',hard:true,gameId:'',rev:0});
    for(const text of ['第一句','第二句']){
      const s=await get();
      t.mock.timers.tick(3000);
      await ui(panel,{kind,action:'chat',text,gameId:s.id,rev:s.rev});
      t.mock.timers.tick(350);await tick();
      const after=await get();
      assert.equal(after.chat.at(-1).text,'接到'+text);
      assert.equal(after.moveStatus,'thinking');
      assert.equal(after.moveStartedAt,noon);
      assert.equal(after.chatHint,undefined);
      assert.equal(jobs.length,1);
      assert.equal(jobs[0].signal.aborted,false);
      assert.deepEqual(jobs[0].input.chat,[]);
      await ui(panel,{kind,action:'ask',gameId:s.id,rev:after.rev});
    }
    jobs[0].resolve({at,text:'旧的附言'});
    await tick();
    const done=await get();
    assert.equal(done.id,initial.id);
    assert.equal(done.moves.at(-1).at,at);
    assert.equal(done.chat.length,4);
    assert.equal(done.moveStartedAt,undefined);
    assert.equal(done.turn,'player');
    assert.equal(pending.length,0);
  });
}

test('聊天后检查丢失或停滞的走棋，每手只救一次，轮询和继续聊都不会反复扣费',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for (const missing of [true,false]) {
    const {ui,w,pending}=fixture(t);
    const calls:any[]=[];
    const get=()=>ui('gomoku',{action:'get'});
    const tell=async()=>{
      const s=await get();
      await ui('gomoku',{action:'chat',gameId:s.id,rev:s.rev,text:'还在想吗'});
      t.mock.timers.tick(350);await tick();
    };
    w.thinkMove=(input:any,signal:AbortSignal)=>new Promise((resolve,reject)=>calls.push({input,signal,resolve,reject}));
    w.replyToChessChat=async()=> '还在下呀';
    await ui('gomoku',{action:'start',first:'assistant',hard:true,gameId:'',rev:0});
    if(missing) w.chessTurns.close();
    else {
      calls[0].reject(Error('network'));await tick();
      calls[1].reject(Error('network'));await tick();
    }
    const n=missing?1:2;
    assert.equal((await get()).moveStatus,'stalled');
    await ui('tables',{statusRev:0});
    assert.equal(calls.length,n);
    await tell();
    assert.equal(calls.length,n+1);
    assert.match(calls[n].input.prompt,/困难模式/);
    assert.equal((await get()).moveStatus,'recovering');
    calls[n].reject(Error('offline'));await tick();
    await tell();await tell();
    assert.equal((await get()).moveStatus,'stalled');
    assert.equal(calls.length,n+1);
    assert.equal(pending.length,0);
    const s=await get();
    await ui('gomoku',{action:'ask',gameId:s.id,rev:s.rev});
    calls[n+1].resolve({at:'H8'});await tick();
    assert.equal((await get()).moves.length,1);
  }
});

test('普通模式聊棋先回复，投递中的走棋保持有效；宿主丢失任务时可恢复，明确过滤后不重试',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {ui,w,bot,pending}=fixture(t);
  w.replyToChessChat=async()=> '收到';
  const get=()=>ui('gomoku',{action:'get'});
  const tell=async()=>{
    const s=await get();
    await ui('gomoku',{action:'chat',gameId:s.id,rev:s.rev,text:'你觉得呢'});
    t.mock.timers.tick(350);await tick();
  };
  const start=await ui('gomoku',{action:'start',first:'assistant',gameId:'',rev:0});
  settle(w,pending[0]);
  await tell();
  assert.equal(pending.length,1);
  assert.equal((await get()).chat.at(-1).text,'收到');
  await bot('gomoku',{action:'move',gameId:start.id,ply:0,at:'H8',text:'不要重复'});
  w.onTurnEnded();
  const moved=await get();
  assert.equal(moved.moves[0].at,'H8');
  assert.equal(moved.chat.length,2);
  await ui('gomoku',{action:'move',gameId:start.id,rev:moved.rev,at:'G8'});
  w.chessTurns.close();
  await tell();
  assert.equal(pending.length,3);
  assert.equal(pending[1].render(),null);
  assert.equal((await get()).moveStatus,'recovering');
  settle(w,pending[2]);
  w.onTurnEnded({kind:'response-incomplete',incompleteReason:'content_filter'});
  await tell();await tell();
  assert.equal(pending.length,3);
  assert.equal((await get()).moveStatus,'stalled');
});

test('困难走棋在聊天请求期间丢失，回复收尾补一次，迟到的旧动作和进度不会覆盖',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:noon});
  const {w,ui,pending}=fixture(t);
  const get=()=>ui('gomoku',{action:'get'});
  const calls:any[]=[];
  w.thinkMove=(input:any,signal:AbortSignal,progress:()=>void)=>new Promise(resolve=>calls.push({input,signal,progress,resolve}));
  let answer!:(v:string)=>void;
  w.replyToChessChat=()=>new Promise(resolve=>{answer=resolve;});
  const s=await ui('gomoku',{action:'start',first:'assistant',gameId:'',rev:0,hard:true});
  await ui('gomoku',{action:'chat',gameId:s.id,rev:s.rev,text:'还在想吗'});
  t.mock.timers.tick(350);
  w.chessTurns.cancel('gomoku');
  answer('我再看看。');
  await tick();
  const now=await get();
  assert.equal(now.moveStatus,'recovering');
  assert.equal(calls.length,2);
  assert.equal(calls[0].signal.aborted,true);
  assert.equal(calls[1].signal.aborted,false);
  calls[0].progress();
  calls[0].resolve({at:'H8'});
  await tick();
  assert.equal((await get()).moveLastActivityAt,undefined);
  assert.equal((await get()).moves.length,0);
  calls[1].resolve({at:'G6',text:'不重复说'});
  await tick();
  const done=await get();
  assert.equal(done.turn,'player');
  assert.equal(done.moves.length,1);
  assert.equal(done.moves[0].at,'G6');
  assert.equal(done.chat.at(-1).text,'我再看看。');
  assert.equal(pending.length,0);
});

test('困难走棋遇到过滤、鉴权或上下文错误不自动重试，聊天故障只留下分类',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for (const error of [
    new RoomResponseError({status:'incomplete',incomplete_details:{reason:'content_filter'}}),
    Object.assign(Error('私人信息'),{status:401}),
    Object.assign(Error('私人信息'),{status:413}),
  ]) {
    const {ui,w,pending}=fixture(t);
    const logs:any[]=[];
    let attempts=0;
    w.host.log={info:(msg:string,data:any)=>logs.push({msg,...data})};
    w.thinkMove=async()=>{attempts++;throw error;};
    w.replyToChessChat=async()=>{throw Object.assign(Error('私人信息'),{code:'ECONNRESET'});};
    const s=await ui('gomoku',{action:'start',first:'assistant',hard:true,gameId:'',rev:0});
    await tick();
    await ui('gomoku',{action:'chat',gameId:s.id,rev:s.rev,text:'私人信息'});
    t.mock.timers.tick(350);await tick();
    assert.equal((await ui('gomoku',{action:'get'})).moveStatus,'stalled');
    assert.equal(attempts,1);
    assert.equal(pending.length,0);
    assert.equal(logs[0].event,'stalled');
    assert.match(logs[0].reason,/过滤|鉴权|上下文/);
    assert.match(logs[1].msg,/棋室聊天/);
    assert.equal(logs[1].reason,'网络连接中断');
    assert.doesNotMatch(JSON.stringify(logs),/私人信息/);
  }
});

test('只聊天没落子时补一步，已退出或被过滤的请求不唤醒',async t=>{
  const {ui,w,bot,pending}=fixture(t);
  const start=await ui('gomoku',{action:'start',first:'assistant',gameId:'',rev:0});
  settle(w,pending[0]);
  await bot('gomoku',{action:'chat',gameId:start.id,ply:0,text:'我想想'});
  w.onTurnEnded();
  assert.equal(pending.length,2);
  const current=await ui('gomoku',{action:'get'});
  assert.equal(current.moves.length,0);
  assert.equal(current.moveStatus,'recovering');
  await ui('gomoku',{action:'exit',gameId:start.id,rev:current.rev});
  assert.equal(pending[1].render(),null);
  settle(w,pending[1]);
  w.onTurnEnded(cutoff);
  assert.equal(pending.length,2);
  const idle=await ui('gomoku',{action:'get'});
  await ui('gomoku',{action:'start',first:'assistant',gameId:'',rev:idle.rev});
  settle(w,pending[2]);
  w.onTurnEnded({kind:'response-incomplete',incompleteReason:'content_filter'});
  assert.equal(pending.length,3);
  assert.equal((await ui('gomoku',{action:'get'})).moveStatus,'stalled');
});

test('同一手普通切困难再切普通，首次请求不能替换当前落子或附言',async t=>{
  const {ui,w,pending,bot}=fixture(t);
  w.thinkMove=(_:unknown,signal:AbortSignal)=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('取消'))));
  const s=await ui('gomoku',{action:'start',first:'assistant',gameId:'',rev:0});
  settle(w,pending[0]);
  const hard=await ui('gomoku',{action:'difficulty',hard:true,gameId:s.id,rev:s.rev});
  await ui('gomoku',{action:'difficulty',hard:false,gameId:s.id,rev:hard.rev});
  for (const action of ['chat','move']) {
    assert.match(await bot('gomoku',{action,gameId:s.id,ply:0,at:'H8',text:'旧消息'}),/新的走棋/);
  }
  w.onTurnEnded(cutoff);
  assert.equal(pending.length,2);
  settle(w,pending[1]);
  await bot('gomoku',{action:'move',gameId:s.id,ply:0,at:'H9'});
  w.onTurnEnded();
  const end=await ui('gomoku',{action:'get'});
  assert.equal(end.moves[0].at,'H9');
  assert.equal(end.chat.length,0);
});

test('困难结果回来时房间暂时不可用，恢复连接后可再请求，不会卡在思考中',async t=>{
  const {ui,w,pending}=fixture(t);
  let reply!:(v:unknown)=>void;
  w.thinkMove=()=>new Promise(resolve=>{reply=resolve;});
  const s=await ui('chess',{kind:'xiangqi',action:'start',first:'assistant',hard:true,gameId:'',rev:0});
  const host=w.host;
  w.host=null;
  reply({at:'b2e2'});
  await tick();
  w.host=host;
  const stalled=await ui('chess',{kind:'xiangqi',action:'get'});
  assert.equal(stalled.moveStatus,'stalled');
  assert.equal(stalled.moves.length,0);
  w.thinkMove=async()=>({at:'b2e2'});
  await ui('chess',{kind:'xiangqi',action:'ask',gameId:s.id,rev:s.rev});
  await tick();
  assert.equal((await ui('chess',{kind:'xiangqi',action:'get'})).moves.length,1);
  assert.equal(pending.length,0);
});

test('两盘棋同批投递可分别落子，只为缺失的一手恢复，其他房间仍不可用',async t=>{
  const {ui,w,pending,bot}=fixture(t);
  const a=await ui('chess',{kind:'chess',action:'start',first:'assistant',gameId:'',rev:0});
  const b=await ui('gomoku',{action:'start',first:'assistant',gameId:'',rev:0});
  w.onEventsSettled(pending.map(e=>({...e,source:'companion'})),'delivered');
  assert.match(await w.dispatch('qq_recent',{}),/房间/);
  assert.match(await bot('call',{action:'invite'}),/房间/);
  await bot('chess',{action:'move',gameId:a.id,ply:0,at:'e2e4'});
  w.onTurnEnded();
  assert.equal((await ui('chess',{action:'get',kind:'chess'})).moves.length,1);
  assert.equal(pending.length,3);
  assert.equal(pending[2].type,'companion.gomoku');
  settle(w,pending[2]);
  await bot('gomoku',{action:'move',gameId:b.id,ply:0,at:'H8'});
  w.onTurnEnded();
  assert.equal((await ui('gomoku',{action:'get'})).moves.length,1);
  assert.equal(pending.length,3);
});

for (const [kind,first,reply] of [['chess','e2e4','e7e5'],['xiangqi','b2e2','b9c7'],['gomoku','H8','I8']]) {
  const panel=kind==='gomoku'?'gomoku':'chess';

  test(kind+' 申请悔棋先冻结，再按鱼鱼决定撤回一对着法，不重复请求或跨桌',async t=>{
    const {w,ui,bot}=fixture(t);
    let count=0, decide!:(arg:any)=>void;
    w.askUndo=(input:any)=>{count++;assert.equal(input.kind,kind);assert.equal(input.moves.length,2);
      return new Promise(r=>{decide=r;});};
    const get=()=>ui(panel,{action:'get',kind});
    const start=await ui(panel,{action:'start',kind,first:'player',gameId:'',rev:0});
    await ui(panel,{kind,action:'move',at:first,gameId:start.id,rev:start.rev});
    await bot(panel,{kind,action:'move',gameId:start.id,ply:1,at:reply});
    const before=await get();
    const undo={kind,action:'undo',gameId:start.id,rev:before.rev,agree:true};
    const pending=await ui(panel,undo);
    assert.deepEqual(pending.moves,before.moves);
    assert.equal(pending.undoRequest.status,'pending');
    await ui(panel,undo);
    assert.equal(count,1);
    await assert.rejects(ui(panel,{...undo,action:'chat',text:'先暂停'}),/等待/);
    assert.match(await bot(panel,{action:'chat',gameId:start.id,kind,text:'旧回复'}),/暂停/);
    const poll=(statusRev:number)=>w.webUi().invoke('chess','tables',[{statusRev,[kind]:before.rev}]);
    const update=await poll(-1);
    assert.equal(update[kind].undoRequest.status,'pending');
    assert.equal(update[kind==='gomoku'?'chess':'gomoku'].undoRequest,undefined);
    assert.equal((await poll(update.statusRev))[kind],null);
    decide({agree:true,text:'好，重来吧。'}); await tick();
    const after=(await poll(update.statusRev))[kind];
    assert.deepEqual(after.undoRequest,{status:'accepted',text:'好，重来吧。'});
    assert.equal(after.moves.length,0);
    assert.equal(after.chat.at(-1).text,'好，重来吧。');
    assert.equal(after.turn,'player');
    assert.notEqual(after.id,before.id);
    await assert.rejects(ui(panel,undo),/已更新|变更/);
    assert.equal(count,1);
  });

  test(kind+' 普通思考中连发两句只单独回复一次，已投递走棋继续，落子不重复附言',async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const {w,ui,bot,pending}=fixture(t);
    const get=()=>ui(panel,{action:'get',kind});
    const start=await ui(panel,{kind,action:'start',gameId:'',rev:0,first:'assistant'});
    settle(w,pending[0]);
    const messages:any[]=[];
    w.replyToChessChat=async(input:any)=>{ messages.push(input);return '我也喜欢这个开局'; };
    const chat=async (text:string)=>ui(panel,{kind,action:'chat',gameId:start.id,rev:(await get()).rev,text});
    await chat('开局'); await chat('你喜欢吗？');
    assert.equal(pending.length,1);
    assert.equal((await get()).moveStatus,'thinking');
    t.mock.timers.tick(350);await tick();
    assert.equal(messages.length,1);
    assert.deepEqual(messages[0].chat.map((c:any)=>c.text),['开局','你喜欢吗？']);
    await bot(panel,{kind,action:'move',gameId:start.id,ply:0,at:first,text:'过期附言'});
    w.onTurnEnded();
    const after=await get();
    assert.equal(after.moves.length,1);
    assert.equal(after.turn,'player');
    assert.equal(pending.length,1);
    assert.deepEqual(after.chat.map((c:any)=>c.text),['开局','你喜欢吗？','我也喜欢这个开局']);
  });
}

test('困难局中聊天不打断长推演，超过原短时限仍由原请求落子',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {w,ui,pending}=fixture(t);
  let answer!:(text:string)=>void;
  w.replyToChessChat=()=>new Promise(r=>{answer=r;});
  const jobs:any[]=[];
  w.thinkMove=(input:any,signal:AbortSignal)=>new Promise(resolve=>jobs.push({input,signal,resolve}));
  const start=await ui('gomoku',{action:'start',gameId:'',rev:0,first:'assistant',hard:true});
  t.mock.timers.tick(15000);
  const chat=await ui('gomoku',{action:'chat',gameId:start.id,rev:start.rev,text:'下在哪好呢'});
  assert.match(chat.chatHint,/消息/);
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].signal.aborted,false);
  t.mock.timers.tick(5000);await tick();
  assert.equal(jobs.length,1);
  assert.equal(jobs[0].signal.aborted,false);
  jobs[0].resolve({at:'H8',text:'旧附言'});await tick();
  answer('我喜欢靠近中间。');await tick();
  const s=await ui('gomoku',{action:'get'});
  assert.equal(s.moves.length,1);
  assert.equal(s.chat.at(-1).text,'我喜欢靠近中间。');
  assert.equal(s.chatHint,undefined);
  assert.equal(pending.length,0);
});

test('拒绝悔棋或请求超时都不改盘面，恢复原来在想的那一步，迟到的同意无效',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {w,ui,pending}=fixture(t);
  const start=await ui('gomoku',{action:'start',gameId:'',rev:0,first:'player'});
  const s=await ui('gomoku',{action:'move',gameId:start.id,rev:start.rev,at:'A1'});
  const ask=async()=>ui('gomoku',{action:'undo',gameId:s.id,rev:(await get()).rev});
  const get=()=>ui('gomoku',{action:'get'});
  w.askUndo=async()=>({agree:false,text:'这步下得挺好的呀'});
  await ask();await tick();
  assert.equal(pending[0].render(),null);
  assert.ok(pending[1].render());
  assert.deepEqual((await get()).undoRequest,{status:'declined',text:'这步下得挺好的呀'});
  assert.equal((await get()).chat.at(-1).text,'这步下得挺好的呀');
  let late!:(arg:any)=>void;
  w.askUndo=()=>new Promise(r=>{late=r;});
  await ask();
  t.mock.timers.tick(12000);
  late({agree:true});await tick();
  const after=await get();
  assert.equal(after.undoRequest.status,'failed');
  assert.match(after.undoRequest.text,/超时/);
  assert.deepEqual(after.moves,s.moves);
  assert.equal(after.moveStatus,'thinking');
  assert.equal(pending.length,3);
});

test('中途退出，迟到的聊天和同意均不能写到新局',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {w,ui}=fixture(t);
  const start=await ui('gomoku',{action:'start',first:'player',gameId:'',rev:0});
  const s=await ui('gomoku',{action:'move',gameId:start.id,rev:start.rev,at:'G8'});
  let talk!:(arg:string)=>void, decide!:(arg:any)=>void;
  w.replyToChessChat=()=>new Promise(r=>{talk=r;});
  w.askUndo=()=>new Promise(r=>{decide=r;});
  const chat=await ui('gomoku',{action:'chat',gameId:s.id,rev:s.rev,text:'这手怎么样'});
  t.mock.timers.tick(350);
  await ui('gomoku',{action:'undo',gameId:s.id,rev:chat.rev});
  const exit=await ui('gomoku',{action:'exit',gameId:s.id,rev:chat.rev});
  const fresh=await ui('gomoku',{action:'start',gameId:'',rev:exit.rev,first:'player'});
  talk('旧消息');decide({agree:true});
  await tick();
  assert.deepEqual(await ui('gomoku',{action:'get'}),fresh);
});

test('聊天撞上鱼鱼落子可接在新一手后，同一条旧请求不重复接收',async t=>{
  const {w,ui}=fixture(t);
  w.thinkMove=async()=>({at:'H8'});
  const start=await ui('gomoku',{action:'start',first:'assistant',hard:true,gameId:'',rev:0});
  const message={action:'chat',gameId:start.id,rev:start.rev,ply:0,text:'怎么想的呀'};
  await tick();
  const s=await ui('gomoku',message);
  assert.equal(s.moves.length,1);
  assert.equal(s.chat.at(-1).text,message.text);
  await assert.rejects(ui('gomoku',message),/已更新/);
});

test('困难模式悔棋没收到答复，仍按困难盘面恢复且不采用旧请求走法',async t=>{
  const {w,ui,pending}=fixture(t);
  const jobs:any[]=[];
  w.thinkMove=(input:any,signal:AbortSignal)=>new Promise(resolve=>jobs.push({input,signal,resolve}));
  w.askUndo=async()=>{throw Error('模型未回复');};
  const start=await ui('chess',{kind:'xiangqi',action:'start',first:'player',hard:true,gameId:'',rev:0});
  const s=await ui('chess',{kind:'xiangqi',action:'move',gameId:start.id,rev:start.rev,at:'b2e2'});
  await ui('chess',{kind:'xiangqi',action:'undo',gameId:s.id,rev:s.rev});
  await tick();
  assert.equal(jobs.length,2);
  assert.ok(jobs[0].signal.aborted);
  assert.match(jobs[1].input.prompt,/困难模式/);
  assert.doesNotMatch(jobs[1].input.prompt,/companion_chess/);
  jobs[0].resolve({at:'b9c7',text:'过期'});
  jobs[1].resolve({at:'b9c7',text:'继续'});
  await tick();
  const after=await ui('chess',{kind:'xiangqi',action:'get'});
  assert.equal(after.undoRequest.status,'failed');
  assert.equal(after.moves.length,2);
  assert.deepEqual(after.chat.map((c:any)=>c.text),['继续']);
  assert.equal(pending.length,0);
});

test('聊天即使失败也不会卡住困难走棋或重复请求',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {ui,w}=fixture(t);
  let play!:(v:unknown)=>void;
  w.thinkMove=()=>new Promise(resolve=>{play=resolve;});
  w.replyToChessChat=async()=>{throw Error('模拟断线');};
  const start=await ui('gomoku',{action:'start',first:'assistant',hard:true,gameId:'',rev:0});
  await ui('gomoku',{action:'chat',gameId:start.id,rev:start.rev,text:'你下哪'});
  t.mock.timers.tick(350);await tick();
  const waiting=await ui('gomoku',{action:'get'});
  assert.equal(waiting.moveStatus,'thinking');
  assert.match(waiting.chatHint,/没能回复/);
  play({at:'H8'});await tick();
  assert.equal((await ui('gomoku',{action:'get'})).moves.length,1);
});

for (const [kind,first,reply] of [['chess','e2e4','e7e5'],['xiangqi','b2e2','b9c7'],['gomoku','H8','I8']]) {
  test(kind+' 鱼鱼本人可附原话申请，指定玩家明确同意后才重走，旧答复作废',async t=>{
    const {w,ui,bot,pending}=fixture(t);
    const panel=kind==='gomoku'?'gomoku':'chess';
    const get=()=>ui(panel,{kind,action:'get'});
    const start=await ui(panel,{action:'start',kind,gameId:'',rev:0,first:'assistant'});
    settle(w,pending[0]);
    await bot(panel,{kind,action:'move',gameId:start.id,ply:0,at:first});
    w.onTurnEnded();
    const moved=await get();
    const s=await ui(panel,{kind,action:'move',gameId:moved.id,rev:moved.rev,at:reply});
    const movePrompt=pending[1].render().text;
    assert.match(movePrompt,/允许申请悔棋/);
    assert.ok(movePrompt.includes('你上一手走了 '+first+'，玩家应了 '+reply));
    assert.match(movePrompt,/先回顾自己上一手.*威胁.*性格.*心情.*胜负欲.*关系.*主动.*request_undo/s);
    assert.doesNotMatch(movePrompt,/本轮先落|通常请直接走棋/);
    const request={kind,action:'request_undo',gameId:s.id,ply:2,text:'哎，看漏了，我能换一步吗？'};
    assert.match(await bot(panel,request),/不能申请/);
    settle(w,pending[1]);
    for (const args of [{text:''},{ply:0},{at:'A5'},{gameId:'wrong'}])
      assert.match(await bot(panel,{...request,...args}),/不能申请/);
    assert.match(await bot(panel,request),/等待玩家/);
    w.onTurnEnded();
    const asking=await get();
    assert.equal(asking.undoRequest.by,'assistant');
    assert.equal(asking.undoRequest.text,request.text);
    assert.deepEqual(asking.undoRequest.moves,[first,reply]);
    assert.deepEqual(asking.moves,s.moves);
    assert.equal(pending.length,2);
    assert.match(await bot(panel,{kind,action:'move',gameId:s.id,ply:2,at:s.legal?.[0]||'H9'}),/暂停/);
    const answer={kind,action:'answerUndo',gameId:s.id,rev:s.rev,requestId:asking.undoRequest.requestId,agree:true};
    await assert.rejects(ui(panel,{...answer,agree:'true'}));
    await assert.rejects(ui(panel,{...answer,requestId:'stale'}));
    assert.equal((await get()).moves.length,2);
    const back=await ui(panel,answer);
    assert.equal(back.undoRequest.status,'accepted');
    assert.equal(back.undoRequest.by,'assistant');
    assert.equal(back.moves.length,0);
    assert.notEqual(back.id,s.id);
    assert.equal(back.turn,'assistant');
    assert.equal(pending.length,3);
    assert.match(pending[2].render().text,/玩家同意/);
    assert.doesNotMatch(pending[2].render().text,/允许申请悔棋|先回顾自己上一手/);
    await assert.rejects(ui(panel,answer));
  });
}

for (const result of ['accept','decline','timeout']) {
  test('困难模式鱼鱼申请悔棋 '+result+'，处理后恢复思考，不能连续索要悔棋',async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const {ui,w,pending}=fixture(t);
    const inputs:any[]=[],reactions:any[]=[];
    w.replyToChessChat=async(input:any)=>{reactions.push(input.reaction);return input.reaction.agreed?'谢啦！':'好吧，我再想想';};
    w.thinkMove=async(input:any)=>{
      inputs.push(input);
      if(inputs.length===1) return {at:'H8'};
      if(inputs.length===2) return {action:'request_undo',text:'我想换个位置，可以吗？'};
      return {at:'I9'};
    };
    const get=()=>ui('gomoku',{action:'get'});
    await ui('gomoku',{action:'start',gameId:'',rev:0,hard:true,first:'assistant'});
    await tick();
    const s=await get();
    await ui('gomoku',{action:'move',gameId:s.id,rev:s.rev,at:'J8'});
    await tick();
    const ask=await get();
    assert.deepEqual(inputs.map(x=>x.canRequestUndo),[false,true]);
    assert.match(inputs[1].prompt,/你上一手走了 H8，玩家应了 J8/);
    assert.equal(ask.undoRequest.status,'pending');
    assert.equal(ask.undoRequest.text,'我想换个位置，可以吗？');
    const answer={action:'answerUndo',gameId:s.id,rev:ask.rev,agree:result==='accept',requestId:ask.undoRequest.requestId};
    if(result==='timeout') {
      t.mock.timers.tick(89999);
      assert.equal((await get()).undoRequest.status,'pending');
      t.mock.timers.tick(1);
    } else await ui('gomoku',answer);
    await tick();
    const after=await get();
    assert.equal(after.undoRequest.status,result==='accept'?'accepted':result==='decline'?'declined':'failed');
    assert.deepEqual(after.moves.map((m:any)=>m.at),result==='accept'?['I9']:['H8','J8','I9']);
    assert.equal(after.turn,'player');
    assert.equal(inputs.length,3);
    assert.equal(inputs[2].canRequestUndo,false);
    assert.deepEqual(reactions,result==='timeout'?[]:[{agreed:result==='accept',reason:'我想换个位置，可以吗？'}]);
    assert.deepEqual(after.chat.map((c:any)=>c.text),result==='timeout'?[]:[result==='accept'?'谢啦！':'好吧，我再想想']);
    assert.equal(pending.length,0);
    await assert.rejects(ui('gomoku',{...answer,agree:true}));
  });
}

// 困难模式的走棋是独立请求，但玩家回合的棋室聊天仍由主会话调用工具。
for (const result of ['accept','decline','timeout']) {
  test('困难五子棋第 20 手刚走完，聊天中可申请单步悔棋 '+result,async t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const {w,ui,bot,pending}=fixture(t);
    const mine=['H8','J8','L8','N8','B8','D8','F8','A3','C3','F6'];
    const theirs=['H9','J9','L9','N9','B9','D9','F9','A4','C4','G4'];
    const inputs:any[]=[], replies:any[]=[];
    w.thinkMove=async(input:any)=>{
      inputs.push(input);
      return {at:theirs[inputs.length-1]??'G5'};
    };
    w.replyToChessChat=async(input:any)=>{replies.push(input.reaction);return '好呀';};
    const get=()=>ui('gomoku',{action:'get'});
    let s=await ui('gomoku',{action:'start',gameId:'',rev:0,first:'player',hard:true});
    for (const at of mine) {
      await ui('gomoku',{action:'move',gameId:s.id,rev:s.rev,at});
      await tick();
      s=await get();
    }
    assert.equal(s.turn,'player');
    assert.equal(s.moves.length,20);
    assert.equal(s.moves.at(-1).at,'G4');
    const chat=await ui('gomoku',{action:'chat',gameId:s.id,rev:s.rev,text:'要不要自己发个悔棋申请？'});
    assert.equal(pending.length,1);
    const chatPrompt=pending[0].render().text;
    assert.match(chatPrompt,/允许申请悔棋.*G4/);
    assert.match(chatPrompt,/先回顾自己上一手.*性格.*心情.*胜负欲.*关系.*主动.*request_undo/s);
    assert.match(chatPrompt,/不申请.*chat/);
    const request={action:'request_undo',gameId:s.id,ply:20,text:'刚才看漏了，可以让我再试一次吗？'};
    assert.match(await bot('gomoku',request),/不能申请/);
    settle(w,pending[0]);
    for (const args of [{text:undefined},{text:' '},{ply:19},{at:'G4'},{gameId:'old'},{kind:'xiangqi'}])
      assert.match(await bot('gomoku',{...request,...args}),/不能申请/);
    assert.match(await bot('gomoku',request),/等待玩家/);
    w.onTurnEnded();
    const ask=await get();
    assert.equal(ask.undoRequest.text,request.text);
    assert.deepEqual(ask.undoRequest.moves,['G4']);
    assert.equal(ask.undoRequest.by,'assistant');
    assert.deepEqual(ask.moves,s.moves);
    await assert.rejects(ui('gomoku',{action:'move',gameId:s.id,rev:chat.rev,at:'G6'}),/等待/);
    const answer={action:'answerUndo',requestId:ask.undoRequest.requestId,rev:chat.rev,gameId:s.id,agree:result==='accept'};
    if (result==='timeout') t.mock.timers.tick(90_000);
    else await ui('gomoku',answer);
    await tick();
    const done=await get();
    assert.equal(done.turn,'player');
    assert.equal(done.undoRequest.status,result==='accept'?'accepted':result==='decline'?'declined':'failed');
    assert.deepEqual(replies,result==='timeout'?[]:[{agreed:result==='accept',reason:request.text}]);
    if (result==='accept') {
      assert.equal(inputs.length,11);
      assert.match(inputs[10].prompt,/已撤回你走的 G4/);
      assert.doesNotMatch(inputs[10].prompt,/和随后的应手/);
      assert.notEqual(done.id,s.id);
      assert.deepEqual(done.moves.slice(0,19).map((m:any)=>m.at),s.moves.slice(0,19).map((m:any)=>m.at));
      assert.equal(done.moves.at(-1).at,'G5');
    } else {
      assert.equal(inputs.length,10);
      assert.deepEqual(done.moves,s.moves);
      assert.equal(done.id,s.id);
    }
    await assert.rejects(ui('gomoku',answer));
    const again=await ui('gomoku',{action:'chat',gameId:done.id,rev:done.rev,text:'继续吧'});
    assert.doesNotMatch(pending[1].render().text,/允许申请悔棋|先回顾自己上一手/);
    settle(w,pending[1]);
    assert.match(await bot('gomoku',{...request,gameId:again.id}),/不能申请/);
    w.onTurnEnded();
    await ui('gomoku',{action:'move',gameId:again.id,rev:again.rev,at:'G6'});
    assert.equal(inputs.at(-1).canRequestUndo,false);
  });
}

for (const [kind,first,reply] of [['chess','e2e4','e7e5'],['xiangqi','b2e2','b9c7'],['gomoku','F6','G4']]) {
  test(kind+' 玩家回合的申请仅限本轮已投递的聊天，过期、跨桌或已结算的消息无效',async t=>{
    const {w,ui,bot,pending}=fixture(t);
    const panel=kind==='gomoku'?'gomoku':'chess';
    const get=()=>ui(panel,{kind,action:'get'});
    const send=(s:any)=>ui(panel,{kind,action:'chat',gameId:s.id,rev:s.rev,text:'你想换一步吗？'});
    w.replyToChessChat=async()=> '多谢啦';
    const start=await ui(panel,{action:'start',kind,gameId:'',rev:0,first:'player'});
    await ui(panel,{kind,action:'move',gameId:start.id,rev:start.rev,at:first});
    settle(w,pending[0]);
    await bot(panel,{kind,action:'move',gameId:start.id,ply:1,at:reply});
    w.onTurnEnded();
    const request={action:'request_undo',gameId:start.id,ply:2,text:'我想换一步行吗？'};
    const firstChat=await send(await get());
    const event=pending[1];
    w.onEventsSettled([{...event,source:'companion'}],'discarded');
    w.onEventsSettled([{...event,source:'companion',contextDelivery:'archive-only'}],'delivered');
    assert.match(await bot(panel,request),/不能申请/);
    settle(w,event);
    const second=await send(firstChat);
    assert.equal(event.render(),null);
    assert.match(await bot(panel,request),/不能申请/);
    settle(w,pending[2]);
    w.onTurnEnded();
    assert.match(await bot(panel,request),/不能申请/);
    const third=await send(second);
    settle(w,pending[3]);
    const description=await bot(panel,{action:'get',gameId:third.id,kind});
    assert.match(description,/轮到玩家.*不能落子/);
    assert.doesNotMatch(description,/只能聊天|只能 chat/);
    assert.match(await bot(panel,{...request,kind:kind==='chess'?'xiangqi':'chess'}),/不能申请/);
    assert.match(await bot(panel,request),/等待玩家/);
    w.onTurnEnded();
    const ask=await get();
    assert.deepEqual(ask.undoRequest.moves,[reply]);
    const back=await ui(panel,{kind,action:'answerUndo',gameId:start.id,rev:third.rev,requestId:ask.undoRequest.requestId,agree:true});
    assert.equal(back.undoRequest.status,'accepted');
    assert.equal(back.turn,'assistant');
    assert.deepEqual(back.moves.map((m:any)=>m.at),[first]);
    assert.match(pending[4].render().text,new RegExp('已撤回你走的 '+reply));
    assert.doesNotMatch(pending[4].render().text,/允许申请悔棋/);
  });
}

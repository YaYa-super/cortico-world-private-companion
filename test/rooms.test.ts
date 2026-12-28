import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { create, defaults } from '../src/index.ts';
import { GroupChat } from '../src/group-chat.ts';
import { evaluate } from '../src/proactive.ts';

function fixture(t:TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'coo-rooms-'));
  const ctx={ dataDir:dir,botDir:dir,id:'companion',timezone:'Asia/Shanghai',cfg:{...defaults(), displayName:'鱼鱼'},
    secret:()=>'',storeSecret(){},persist(){},async restart(){} };
  const w:any=create(ctx as never);
  const pending:any[]=[];
  w.host={modelFacts:{accepts:()=>true},pushDeferred(event:any){ pending.push(event); }};
  t.after(()=>{w.chessTurns.close();w.callRoom?.close();w.memoryStore.close();rmSync(dir,{recursive:true,force:true});});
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
    const undo=await ui('chess',{action:'undo',rev:board.rev,gameId:board.id});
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
    const changed=await ui('chess',{action,kind:'xiangqi',gameId:s.id,rev:s.rev,hard:false});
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

test('困难请求失败或走法不合法，仅用主会话补一次，旧响应不会串局',async t=>{
  for(const bad of [true,false]) {
    const {ui,w,pending,bot}=fixture(t);
    w.thinkMove=async()=>{ if(bad)throw new Error('incomplete'); return {at:'a1a7'}; };
    const start=await ui('chess',{action:'start',first:'assistant',hard:true,gameId:'',rev:0,kind:'chess'});
    await tick();
    const s=await ui('chess',{action:'get',kind:'chess'});
    assert.equal(s.moveStatus,'recovering');
    assert.equal(s.moves.length,0);
    assert.equal(pending.length,1);
    settle(w,pending[0]);
    await bot('chess',{action:'move',gameId:start.id,ply:0,at:'e2e4'});
    w.onTurnEnded();
    assert.equal(pending.length,1);
    assert.equal((await ui('chess',{action:'get'})).moves[0].by,'assistant');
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

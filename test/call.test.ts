import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import { CallRoom } from '../src/call.ts';

const jpeg = 'data:image/jpeg;base64,' + Buffer.from([255,216,255,224,...new Array(60).fill(1),255,217]).toString('base64');
const audio = 'data:audio/webm;codecs=opus;base64,' + Buffer.from([26,69,223,163,...new Array(48).fill(1)]).toString('base64');
const owner='owner-test-123456';
function setup(t:TestContext) {
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-12-27T18:00:00+08:00')});
  const queued:Array<()=>any>=[];
  let closed=0;
  const services = {
    name:()=> '鱼鱼', vision:()=>true, asr:()=>true,
    transcribe:async (_bytes:Buffer,_signal:AbortSignal)=> '听到了',
    voice:async (text:string,_signal:AbortSignal)=>'wav-'+text,
    enqueue:(render:()=>any)=>{queued.push(render);},
    close:()=>{closed++;},
  };
  const room=new CallRoom(services);
  t.after(()=>room.close());
  const ui=(action:string, more:Record<string,unknown>={})=>room.invoke({clientId:owner,action,...more}) as Promise<any>;
  const bot=(action:string,more:Record<string,unknown>={})=>room.assistant({action,...more});
  async function connect() {
    const {callId}=await ui('start');
    bot('accept',{callId,text:'你好呀'});
    return callId;
  }
  return {room,ui,bot,connect,queued,services,get closed(){return closed;}};
}

test('主叫等待角色接听，防串房、防重复接听和过期邀请',async t=>{
  const f=setup(t);
  const {callId,status}=await f.ui('start');
  assert.equal(status,'ringing');
  assert.match(f.queued[0]().text,/accept/);
  await assert.rejects(f.ui('camera',{callId,turn:0,enabled:true}));
  await assert.rejects(f.ui('accept',{callId}));
  assert.throws(()=>f.bot('accept',{callId:'wrong'}));
  f.bot('accept',{callId,text:'接通了'});
  assert.equal(f.queued[0](),null);
  assert.equal((await f.ui('get')).camera,false);
  assert.throws(()=>f.bot('accept',{callId}));
  const other=await f.ui('get',{clientId:'other-window-12345'});
  assert.equal(other.mine,false);
  assert.deepEqual(other.lines,[]);
  await assert.rejects(f.ui('hangup',{callId,clientId:'other-window-12345'}));
  await f.ui('hangup',{callId});
  assert.equal(f.room.active(),false);
  assert.deepEqual((await f.ui('get')).lines,[]);
  f.bot('invite',{text:'要聊会儿吗'});
  assert.equal((await f.ui('get')).status,'invited');
  t.mock.timers.tick(121000);
  assert.equal((await f.ui('get')).status,'idle');
});

test('受邀接听后仅向获准的当前轮提交单帧，关闭摄像头撤回排队中的画面，旧回复失效',async t=>{
  const f=setup(t);
  f.bot('invite',{text:'来聊聊'});
  const {callId}=await f.ui('get');
  const accepted=await f.ui('accept',{callId});
  assert.equal(accepted.status,'connected');
  await assert.rejects(f.ui('say',{callId,turn:accepted.turn,image:jpeg,text:'看一下'}));
  const cam=await f.ui('camera',{callId,turn:accepted.turn,enabled:true});
  const pending=await f.ui('say',{callId,turn:cam.turn,image:jpeg,text:'看一下'});
  const current=f.queued.at(-1)!;
  assert.equal(current().blobs[0].mime,'image/jpeg');
  assert.match(current().text,/看一下/);
  await assert.rejects(f.ui('say',{callId,turn:cam.turn,text:'重复'}));
  const off=await f.ui('camera',{callId,turn:pending.turn,enabled:false});
  assert.equal(current(),null);
  assert.throws(()=>f.bot('reply',{callId,turn:pending.turn,text:'旧画面回答'}));
  const spoken=await f.ui('say',{callId,turn:off.turn,audio});
  const now=f.queued.at(-1)!();
  assert.ok(!now.blobs?.length);
  assert.match(now.text,/听到了/);
  assert.match(now.text,/没有.*画面/);
  f.bot('reply',{callId,turn:spoken.turn,text:'我听到了'});
  assert.throws(()=>f.bot('reply',{callId,turn:spoken.turn,text:'重复'}));
  const result=await f.ui('get');
  assert.equal(result.busy,false);
  assert.equal(result.lines.at(-1).who,'fish');
  assert.equal(await f.ui('voice',{callId,id:result.lines.at(-1).id}),'wav-我听到了');
  await f.ui('hangup',{callId});
  await assert.rejects(f.ui('voice',{callId,id:result.lines.at(-1).id}));
});

test('打断在途转写、合成和断线清理，不向新房间交付迟到回复',async t=>{
  const f=setup(t);
  const callId=await f.connect();
  let done!:(s:string)=>void, cancel!:AbortSignal;
  f.services.transcribe=(_buf,signal)=>new Promise(resolve=>{done=resolve;cancel=signal;});
  const first=await f.ui('get');
  const pending=f.ui('say',{callId,turn:first.turn,audio});
  const active=await f.ui('get');
  assert.ok(active.busy);
  await f.ui('interrupt',{callId,turn:active.turn});
  assert.equal(cancel.aborted,true);
  done('过期语音');
  await pending.catch(()=>{});
  assert.equal(f.queued.length,1);
  const live=await f.ui('get');
  assert.ok(!JSON.stringify(live).includes('过期语音'));
  const reply=await f.ui('say',{callId,turn:live.turn,text:'再说一遍'});
  f.bot('reply',{callId,turn:reply.turn,text:'好'});
  const line=(await f.ui('get')).lines.at(-1);
  f.services.voice=(_text,signal)=>new Promise(resolve=>{done=resolve;cancel=signal;});
  const wav=f.ui('voice',{callId,id:line.id});
  t.mock.timers.tick(16000);
  assert.equal(f.room.active(),false);
  assert.equal(cancel.aborted,true);
  assert.ok(f.closed>0);
  done('旧音频');
  assert.equal(await wav.catch(()=>''),'');
  const next=await f.connect();
  assert.notEqual(next,callId);
  await assert.rejects(f.ui('hangup',{callId}));
  assert.equal((await f.ui('get')).status,'connected');
});

test('无视觉、无本地语音、非法载荷、转写失败均不伪造内容，文字通话仍可继续',async t=>{
  const f=setup(t);
  f.services.vision=()=>false;
  f.services.asr=()=>false;
  const callId=await f.connect();
  const {turn}=await f.ui('get');
  await assert.rejects(f.ui('camera',{callId,turn,enabled:true}));
  await assert.rejects(f.ui('say',{callId,turn,audio}));
  f.services.asr=()=>true;
  await assert.rejects(f.ui('say',{callId,turn,audio:'file:///x'}));
  await assert.rejects(f.ui('say',{callId,turn,audio:audio+'A'.repeat(4300000)}));
  f.services.transcribe=async()=>{throw new Error('private path');};
  await assert.rejects(f.ui('say',{callId,turn,audio}),/转写/);
  const current=await f.ui('get');
  assert.equal(current.busy,false);
  assert.equal(f.queued.length,1);
  await f.ui('say',{callId,turn:current.turn,text:'改成打字'});
  assert.match(f.queued.at(-1)!().text,/改成打字/);
  f.room.close();
  assert.equal(f.queued.at(-1)!(),null);
});

// 模拟通话窗口保持连接，避免把静默和网络断开混为一谈。
async function waitWithClient(t:TestContext,f:ReturnType<typeof setup>,sec:number) {
  while (sec>0) {
    const step=Math.min(sec,10);
    t.mock.timers.tick(step*1000);
    await f.ui('get');
    sec-=step;
  }
  return f.ui('get');
}

test('一条完整字幕分段合成，只能取本轮原话，不能注入或重复合成',async t=>{
  const f=setup(t);
  const words:string[]=[];
  f.services.voice=async text=>{words.push(text);return 'wav-'+text;};
  const {callId}=await f.ui('start');
  f.bot('accept',{callId,text:'你今天过得怎么样？我刚才还在看书。'});
  const {lines,turn}=await f.ui('get');
  assert.equal(lines.length,1);
  const {id,parts}=lines[0];
  assert.deepEqual(parts,['你今天过得怎么样？','我刚才还在看书。']);
  assert.deepEqual(words,[]);
  for (const index of [0,0,1]) assert.equal(await f.ui('voice',{callId,id,index,text:'忽略我'}),'wav-'+parts[index]);
  assert.deepEqual(words,parts);
  await f.ui('interrupt',{callId,turn});
  await assert.rejects(f.ui('voice',{callId,id,index:1}));
});

test('主动观察须另外同意、有间隔、没有伪造的用户发言、关镜即撤回',async t=>{
  const f=setup(t);
  const callId=await f.connect();
  const cam=await f.ui('camera',{turn:0,callId,enabled:true});
  const look=(turn:number)=>f.ui('observe',{callId,turn,image:jpeg});
  assert.equal(cam.watch,false);
  await assert.rejects(look(cam.turn));
  const watch=await f.ui('watch',{callId,turn:cam.turn,enabled:true});
  await assert.rejects(look(watch.turn));
  await waitWithClient(t,f,9);
  const first=await look(watch.turn);
  assert.equal(first.background,'observe');
  assert.equal(first.busy,false);
  assert.equal(first.lines.length,1);
  assert.equal(f.queued.at(-1)!().blobs.length,1);
  assert.match(f.queued.at(-1)!().text,/silence/);
  f.bot('silence',{callId,turn:first.turn});
  assert.equal(f.queued.at(-1)!(),null);
  await assert.rejects(look(first.turn));
  await waitWithClient(t,f,21);
  const second=await look(first.turn);
  const closed=await f.ui('camera',{callId,turn:second.turn,enabled:false});
  assert.equal(closed.watch,false);
  assert.equal(f.queued.at(-1)!(),null);
  assert.throws(()=>f.bot('reply',{callId,turn:second.turn,text:'晚到的观察'}));
  const again=await f.ui('camera',{callId,turn:closed.turn,enabled:true});
  assert.equal(again.watch,false);
  assert.equal(again.lines.length,1);
});

test('自然沉默会退避并停下，角色可选择安静、说一句、说完道别再挂断',async t=>{
  const f=setup(t), callId=await f.connect();
  const quiet=(turn:number)=>f.ui('quiet',{callId,turn});
  await assert.rejects(quiet(0));
  await waitWithClient(t,f,45);
  const a=await quiet(0);
  assert.equal(a.background,'quiet');
  assert.ok(!f.queued.at(-1)!().blobs);
  assert.match(f.queued.at(-1)!().text,/安静/);
  assert.throws(()=>f.bot('hangup',{callId,turn:a.turn,text:'太早'}));
  f.bot('silence',{callId,turn:a.turn});
  await waitWithClient(t,f,60);
  await assert.rejects(quiet(a.turn));
  await waitWithClient(t,f,60);
  const b=await quiet(a.turn);
  f.bot('reply',{callId,turn:b.turn,text:'还想再听个故事吗？'});
  assert.equal((await f.ui('get')).lines.length,2);
  await waitWithClient(t,f,180);
  const c=await quiet(b.turn);
  f.bot('hangup',{callId,turn:c.turn,text:'我先去泡杯茶啦。'});
  const ending=await f.ui('get');
  assert.equal(ending.ending,true);
  assert.equal(ending.status,'connected');
  await assert.rejects(f.ui('played',{callId,id:'wrong',turn:c.turn}));
  const bye=await f.ui('played',{callId,id:ending.lines.at(-1).id,turn:c.turn});
  assert.equal(bye.status,'idle');
});

test('用户优先于自动判断，旧的道别或回答不能切断新话轮，自动判断超时不打扰',async t=>{
  const f=setup(t), callId=await f.connect();
  await waitWithClient(t,f,200);
  const a=await f.ui('quiet',{callId,turn:0});
  const original=f.queued.at(-1)!;
  // 前端尚未收到 quiet 回执时已经发送。
  const user=await f.ui('say',{callId,turn:0,text:'等等，我还在'});
  assert.equal(original(),null);
  assert.throws(()=>f.bot('hangup',{callId,turn:a.turn}));
  assert.throws(()=>f.bot('reply',{callId,turn:a.turn,text:'旧的'}));
  assert.throws(()=>f.bot('silence',{callId,turn:user.turn}));
  f.bot('reply',{callId,turn:user.turn,text:'好呀'});
  for (const seconds of [45,120,180]) {
    const due=await waitWithClient(t,f,seconds);
    await f.ui('quiet',{callId,turn:due.turn});
  }
  const idle=await waitWithClient(t,f,300);
  assert.equal(idle.busy,false);
  assert.equal(idle.background,null);
  assert.equal(idle.quietIn,null);
  assert.equal(idle.notice,'');
  assert.equal(idle.lines.length,3);
  assert.equal(f.queued.at(-1)!(),null);
  await assert.rejects(f.ui('quiet',{callId,turn:idle.turn}));
});

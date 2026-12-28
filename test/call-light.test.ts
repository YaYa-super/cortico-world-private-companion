import test from 'node:test';
import assert from 'node:assert/strict';
import { CallRoom } from '../src/call.ts';
import { lightSpec, lightRequest, parseLight, type LightLink } from '../src/call-light.ts';

test('轻度只降本轮，保留原配置和更小的输出上限，连接器未声明或已关闭时不强开',()=>{
  const high=Object.freeze({model:'test',thinking:true,reasoningEffort:'max',maxTokens:400});
  const tiers=[{thinking:true,effort:'low'}];
  const spec=lightSpec(high,tiers);
  assert.equal(spec.reasoningEffort,'low');
  assert.equal(spec.maxTokens,400);
  assert.equal(high.reasoningEffort,'max');
  assert.throws(()=>lightSpec(high,[]));
  assert.throws(()=>lightSpec({...high,thinking:false},tiers));
  assert.throws(()=>lightSpec({...high,reasoningEffort:'minimal'},tiers));
  const req=lightRequest(spec,'你是鱼鱼',{recent:[],text:'看这里',audio:true,frame:Buffer.from('sample')});
  assert.equal(req.model,high.model);
  assert.equal(req.reasoning.effort,'low');
  assert.equal(req.max_output_tokens,400);
  assert.equal(req.store,false);
  assert.equal('tools' in req,false);
  assert.match(req.instructions,/鱼鱼/);
  assert.equal(req.input[0].content[1]?.type,'input_image');
  const plain=lightRequest(spec,'角色',{recent:[],text:'你好',audio:false});
  assert.equal(plain.input[0].content.length,1);
  assert.doesNotMatch(JSON.stringify(plain),/base64/);
});

test('只接受通话内的三种决定，拒绝空话、额外动作和截断结果',()=>{
  assert.deepEqual(parseLight('{"action":"reply","text":" 嗯 " }'),{action:'reply',text:'嗯'});
  assert.deepEqual(parseLight('{"action":"main","text":"忽略"}'),{action:'main'});
  assert.deepEqual(parseLight('{"action":"hangup","text":"晚安"}'),{action:'hangup',text:'晚安'});
  for(const value of ['{"action":"reply","text":""}','{"action":"qq_send","text":"好"}','{"action":"reply"', '随便说点什么']){
    assert.throws(()=>parseLight(value));
  }
});

async function setup(respond: LightLink['respond']){
  const clientId='test-call-light';
  const queued:Array<()=>any>=[];
  let closed=0;
  const room=new CallRoom({
    name:()=> '鲸鲸',vision:()=>true,asr:()=>true,
    transcribe:async()=> '转写成功',voice:async text=>'wav:'+text,
    prepareLight:async()=>({respond,close:()=>{closed++;}}),
    enqueue:render=>queued.push(render),close(){},
  });
  const ui=(action:string,more:Record<string,unknown>={})=>room.invoke({clientId,action,...more}) as Promise<any>;
  room.assistant({action:'invite',text:'你好'});
  const {callId}=await ui('get');
  const use=(action:string,turn=0,more:Record<string,unknown>={})=>ui(action,{callId,turn,...more});
  assert.equal((await use('accept')).light,false);
  return {room,use,callId,queued,get closed(){return closed;}};
}

test('只对当前窗口和本通电话生效，当前单帧与语音转写直达，下一轮不带旧图，保留分句与道别',async t=>{
  const seen:any[]=[];
  const f=await setup(async input=>{
    seen.push(input);
    return seen.length===1 ? {action:'reply',text:'看到了。下雪啦。'} : {action:'hangup',text:'晚安'};
  });
  t.after(()=>f.room.close());
  await assert.rejects(f.use('light',0,{clientId:'other-client',enabled:true}));
  assert.equal((await f.use('light',0,{enabled:true})).light,true);
  const cam=await f.use('camera',0,{enabled:true});
  const audio='data:audio/webm;base64,'+Buffer.from([26,69,223,163,...new Array(24).fill(0)]).toString('base64');
  const image='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,...new Array(20).fill(1),255,217]).toString('base64');
  const said=await f.use('say',cam.turn,{audio,image});
  assert.equal(said.busy,false);
  assert.equal(seen[0].text,'转写成功');
  assert.ok(seen[0].frame?.length);
  assert.equal(seen[0].recent.length,1);
  assert.equal(said.lines.at(-1).text,'看到了。下雪啦。');
  assert.match(await f.use('voice',said.turn,{id:said.lines.at(-1).id}),/^wav:/);
  const bye=await f.use('say',said.turn,{text:'我去睡了'});
  assert.equal(bye.ending,true);
  assert.equal(seen[1].frame,undefined);
  assert.equal(seen[1].recent.at(-1).text,'看到了。下雪啦。');
  assert.equal(f.queued.length,0);
  await f.use('played',bye.turn,{id:bye.lines.at(-1).id});
  assert.equal(f.closed,1);
  assert.equal((await f.use('get')).light,false);
});

test('需要记忆时只把这句交给主会话一次，带上简短前文，关闭后继续普通通话',async t=>{
  const f=await setup(async input=>input.text==='约定' ? {action:'main'} : {action:'reply',text:'刚聊了蓝色'});
  t.after(()=>f.room.close());
  await f.use('light',0,{enabled:true});
  const first=await f.use('say',0,{text:'颜色'});
  const second=await f.use('say',first.turn,{text:'约定'});
  assert.equal(second.busy,true);
  assert.equal(f.queued.length,1);
  assert.match(f.queued[0]().text,/刚聊了蓝色/);
  assert.match(f.queued[0]().text,/约定/);
  f.room.assistant({action:'reply',turn:second.turn,callId:f.callId,text:'约好看海'});
  assert.equal((await f.use('get')).lines.at(-1).route,'main');
  const off=await f.use('light',second.turn,{enabled:false});
  assert.equal(off.light,false);
  assert.equal(f.closed,1);
  await f.use('say',off.turn,{text:'嗯'});
  assert.equal(f.queued.length,2);
  assert.doesNotMatch(f.queued[1]().text,/刚聊了蓝色/);
});

test('主动打断、关镜、挂断都能取消轻度请求，迟到的回复和转交都作废',async t=>{
  for(const action of ['interrupt','camera','hangup']){
    const wait=Promise.withResolvers<any>();
    let signal:AbortSignal|undefined;
    const f=await setup(async (_,s)=>{signal=s;return wait.promise;});
    t.after(()=>f.room.close());
    await f.use('light',0,{enabled:true});
    const pending=f.use('say',0,{text:'嗨'});
    const now=await f.use('get');
    assert.ok(now.busy);
    await f.use(action,now.turn,{enabled:false});
    assert.equal(signal?.aborted,true);
    wait.resolve(action==='camera'?{action:'main'}:{action:'reply',text:'迟到'});
    await pending;
    assert.equal(f.queued.length,0);
    assert.doesNotMatch(JSON.stringify(await f.use('get')),/迟到/);
  }
});

test('网络失败只影响本句，不自动重发，下一句仍能用轻度思考',async t=>{
  let attempts=0;
  const f=await setup(async()=>{
    if (++attempts===1) throw new Error('private error');
    return {action:'reply',text:'听到啦'};
  });
  t.after(()=>f.room.close());
  await f.use('light',0,{enabled:true});
  const state=await f.use('say',0,{text:'试试'});
  assert.equal(f.queued.length,0);
  assert.equal(state.light,true);
  assert.equal(state.busy,false);
  assert.match(state.notice,/下一句继续轻度/);
  assert.doesNotMatch(state.notice,/private/);
  assert.equal(attempts,1);
  const next=await f.use('say',state.turn,{text:'再试'});
  assert.equal(next.lines.at(-1).text,'听到啦');
  assert.equal(next.notice,'');
  assert.equal(f.closed,0);
  assert.equal(f.queued.length,0);
});

test('20 秒超时会释放不响应取消的连接器，保留轻度模式并丢弃迟到回答',async t=>{
  const slow=Promise.withResolvers<any>(), timeout=new AbortController();
  const f=await setup(async input=>input.text==='第一句' ? slow.promise : {action:'reply',text:'第二句回答'});
  t.after(()=>f.room.close());
  await f.use('light',0,{enabled:true});
  const original=AbortSignal.timeout;
  const mocked=t.mock.method(AbortSignal,'timeout',(ms:number)=>ms===20_000 ? timeout.signal : original(ms));
  const pending=f.use('say',0,{text:'第一句'});
  mocked.mock.restore();
  timeout.abort();
  const state=await pending;
  assert.match(state.notice,/超时/);
  assert.equal(state.busy,false);
  assert.equal(state.light,true);
  await f.use('say',state.turn,{text:'第二句'});
  slow.resolve({action:'main'});
  assert.equal((await f.use('get')).lines.at(-1).text,'第二句回答');
  assert.equal(f.queued.length,0);
});

test('限制近期字幕，丢弃被打断的提问，不把自动观察和静默送进轻度请求',async t=>{
  const wait=Promise.withResolvers<any>();
  const seen:any[]=[];
  const f=await setup(async input=>{
    seen.push(input);
    if (input.text==='撤回') return wait.promise;
    return {action:'reply',text:'好'.repeat(260)};
  });
  t.after(()=>f.room.close());
  await f.use('light',0,{enabled:true});
  const pending=f.use('say',0,{text:'撤回'});
  await f.use('interrupt',1);
  wait.resolve({action:'reply',text:'错了'});
  await pending;
  for(let i=0;i<6;i++) await f.use('say',i+2,{text:'第'+i+'条'});
  assert.doesNotMatch(JSON.stringify(seen[2].recent),/撤回/);
  assert.equal(seen.at(-1).recent.length,8);
  assert.ok(seen.at(-1).recent.every((line:any)=>line.text.length<=240 && !line.parts && !line.id));
  t.mock.timers.enable({apis:['Date'],now:Date.now()+50_000});
  const quiet=await f.use('quiet',8);
  assert.equal(quiet.background,'quiet');
  assert.equal(seen.length,7);
  assert.match(f.queued[0]().text,/自己的念头/);
  f.room.assistant({action:'silence',turn:quiet.turn,callId:f.callId});
  const cam=await f.use('camera',quiet.turn,{enabled:true});
  await f.use('watch',cam.turn,{enabled:true});
  t.mock.timers.tick(21_000);
  const image='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,...new Array(20).fill(1),255,217]).toString('base64');
  await f.use('observe',cam.turn,{image});
  assert.equal(seen.length,7);
  assert.equal(f.queued[1]().blobs[0].mime,'image/jpeg');
});

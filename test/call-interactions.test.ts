import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { CallRoom, type CallExperience } from '../src/call.ts';
import type { LightLink } from '../src/call-light.ts';

const image='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,...Array(20).fill(0),255,217]).toString('base64');
const audio='data:audio/webm;base64,'+Buffer.from([26,69,223,163,...Array(24).fill(0)]).toString('base64');
const now=Date.parse('2026-12-28T12:00:00+08:00');
function setup(t:TestContext) {
  t.mock.timers.enable({apis:['Date','setTimeout'],now});
  const human:string[]=[], ended:CallExperience[]=[], queue:Array<()=>any>=[];
  let disconnected=0;
  const link:LightLink={
    respond:async input=>input.text==='以前呢' ? {action:'main'} : {action:'reply',text:'好呀'},
    close(){},
  };
  const services={
    name:()=> '鱼鱼',vision:()=>true,asr:()=>true,
    disconnected(){disconnected++;},
    human(text:string){human.push(text);}, ended(info:CallExperience){ended.push(info);},
    transcribe:async()=> '说了一句', voice:async()=> '模拟语音',
    prepareLight:async()=>link, enqueue:(render:()=>any)=>{queue.push(render);}, close(){},
  };
  const room=new CallRoom(services);
  t.after(()=>room.close());
  const ui=(action:string,args:Record<string,unknown>={})=>room.invoke({clientId:'private-call-test',action,...args}) as Promise<any>;
  const connect=async()=>{
    const {callId}=await ui('start');
    room.assistant({action:'accept',callId,text:'接听问候'});
    return callId;
  };
  return {room,ui,connect,services,human,ended,queue,link,get disconnected(){return disconnected;}};
}

test('打字、转写、轻度转交各只记一次，实际播放道别后结束，保留最近的简短对话',async t=>{
  const f=setup(t),callId=await f.connect();
  await f.ui('light',{callId,turn:0,enabled:true});
  const cam=await f.ui('camera',{callId,turn:0,enabled:true});
  const one=await f.ui('say',{callId,turn:cam.turn,audio,image});
  assert.equal(f.queue.length,1);
  const two=await f.ui('say',{callId,turn:one.turn,text:' 以前呢 '});
  const render=f.queue.at(-1)!;
  assert.match(render().text,/companion_recall.*companion_remember.*companion_journal/);
  assert.match(render().text,/说了一句.*好呀.*以前呢/);
  assert.deepEqual(f.human,['说了一句','以前呢']);
  f.room.assistant({action:'reply',turn:two.turn,callId,text:'旧的事情'});
  const off=await f.ui('camera',{callId,turn:two.turn,enabled:false});
  await f.ui('light',{callId,turn:off.turn,enabled:false});
  const three=await f.ui('say',{callId,turn:off.turn,text:'晚安'});
  await assert.rejects(f.ui('say',{callId,turn:off.turn,text:'重复'}));
  f.room.assistant({action:'hangup',turn:three.turn,callId,text:'好梦'});
  assert.equal(f.ended.length,0);
  const id=(await f.ui('get')).lines.at(-1).id;
  await f.ui('played',{callId,turn:three.turn,id});
  f.room.close();
  assert.equal(f.disconnected,1);
  assert.deepEqual(f.human,['说了一句','以前呢','晚安']);
  assert.deepEqual(f.ended,[{id:callId,startedAt:now,turns:3,camera:true}]);
});

test('未接通、单图按钮、主动观察和鱼鱼独白都不能制造真人互动或共同经历',async t=>{
  const f=setup(t);
  f.room.assistant({action:'invite',text:'在吗'});
  await f.ui('decline',{callId:(await f.ui('get')).callId});
  assert.equal(f.disconnected,0);
  const callId=await f.connect();
  const cam=await f.ui('camera',{callId,turn:0,enabled:true});
  const pic=await f.ui('say',{callId,turn:cam.turn,image,pictureOnly:true,text:'看看我现在的画面。'});
  assert.ok(f.queue.at(-1)!().blobs);
  f.room.assistant({action:'reply',callId,turn:pic.turn,text:'看到啦'});
  await f.ui('watch',{callId,turn:pic.turn,enabled:true});
  t.mock.timers.tick(9000);
  const auto=await f.ui('observe',{callId,turn:pic.turn,image});
  assert.ok(f.queue.at(-1)!().blobs);
  f.room.assistant({action:'reply',callId,turn:auto.turn,text:'有变化'});
  await f.ui('hangup',{callId});
  assert.equal(f.disconnected,1);
  assert.deepEqual(f.human,[]);
  assert.deepEqual(f.ended,[]);
});

test('未接来电断线不触发勿扰，已接通即使没有发言断线也只触发一次',async t=>{
  const f=setup(t);
  await f.ui('start');
  t.mock.timers.tick(16000);
  assert.equal(f.disconnected,0);
  await f.connect();
  t.mock.timers.tick(16000);
  f.room.close();
  assert.equal(f.disconnected,1);
  assert.deepEqual(f.human,[]);
  assert.deepEqual(f.ended,[]);
});

test('转写失败或迟到不计入新通话，关镜撤回的排队画面不算已分享',async t=>{
  const f=setup(t),old=await f.connect();
  f.services.transcribe=async()=> ' ';
  await assert.rejects(f.ui('say',{callId:old,turn:0,audio}),/没听清/);
  const stale=Promise.withResolvers<string>();
  f.services.transcribe=()=>stale.promise;
  const pending=f.ui('say',{callId:old,turn:(await f.ui('get')).turn,audio});
  await f.ui('hangup',{callId:old});
  const callId=await f.connect();
  stale.resolve('上一次通话的旧音频');
  await pending;
  const cam=await f.ui('camera',{callId,turn:0,enabled:true});
  const pic=await f.ui('say',{callId,turn:cam.turn,image});
  const off=await f.ui('camera',{callId,turn:pic.turn,enabled:false});
  assert.equal(f.queue.at(-1)!(),null);
  const text='看看我现在的画面。'+'长'.repeat(300);
  await f.ui('say',{callId,turn:off.turn,text});
  t.mock.timers.tick(16000);
  assert.deepEqual(f.human,[text]);
  assert.deepEqual(f.ended,[{id:callId,startedAt:now,turns:1,camera:false}]);
});

test('切回普通通话能接上最近轻度对话，记录服务故障不会阻塞通话',async t=>{
  const f=setup(t);
  f.services.human=()=>{throw Error('记录失败');};
  f.services.ended=async()=>{throw Error('结算失败');};
  f.room.assistant({action:'invite',text:'你好'});
  const {callId}=await f.ui('get');
  await f.ui('accept',{callId});
  await f.ui('light',{callId,turn:0,enabled:true});
  const first=await f.ui('say',{callId,turn:0,text:'轻度前文'});
  await f.ui('light',{callId,turn:first.turn,enabled:false});
  const second=await f.ui('say',{callId,turn:first.turn,text:'下一句'});
  assert.match(f.queue.at(-1)!().text,/轻度前文.*好呀.*下一句/);
  f.room.assistant({action:'reply',callId,turn:second.turn,text:'接上了'});
  assert.equal((await f.ui('hangup',{callId})).status,'idle');
});

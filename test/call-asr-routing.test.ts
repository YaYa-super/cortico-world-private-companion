import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CallRoom } from '../src/call.ts';
import { DeepSeekCallError } from '../src/channels/call-asr.ts';
import { resolveFfmpeg } from '../src/channels/image-view.ts';
import { create, defaults } from '../src/index.ts';

const audio='data:audio/webm;base64,'+Buffer.from([26,69,223,163,...Array(24).fill(0)]).toString('base64');
const owner='private-window-1', other='private-window-2';
type Transcribe=(bytes:Buffer,signal:AbortSignal,mode:'local'|'deepseek'|import('../src/channels/tiny-asr.ts').TinyMode)=>Promise<string>;

async function call(t:TestContext,transcribe:Transcribe=async()=>'模拟识别') {
  t.mock.timers.enable({apis:['Date','setTimeout'],now:Date.parse('2026-12-28T15:00:00+08:00')});
  const human:string[]=[], modes:string[]=[];
  const ready={local:true,deepseek:true,tiny:false};
  const room=new CallRoom({
    name:()=> '鲸鲸',vision:()=>false,asr:()=>ready.local,tinyReady:()=>ready.tiny,
    officialAsr:()=>({configured:ready.deepseek,dedicated:false,ready:ready.deepseek}),
    transcribe:(bytes,signal,mode)=>{modes.push(mode);return transcribe(bytes,signal,mode);},
    voice:async()=>'',enqueue(){},close(){},human:text=>human.push(text),
  });
  t.after(()=>room.close());
  const {callId}=await room.invoke({action:'start',clientId:owner}) as any;
  room.assistant({action:'accept',callId});
  const ui=(action:string,fields={})=>room.invoke({clientId:owner,callId,action,...fields}) as Promise<any>;
  return {room,human,modes,ready,ui};
}

test('通话按句保留选中的 TinyASR 语言，未安装时不外发',async t=>{
  const {ready,ui,modes}=await call(t);
  await assert.rejects(ui('say',{audio,turn:0,asrMode:'tiny-auto'}),/不可用/);
  ready.tiny=true;
  ready.local=false;
  ready.deepseek=false;
  let turn=0;
  for (const asrMode of ['tiny-auto','tiny-zh','tiny-ja','tiny-en']) {
    const result=await ui('say',{turn,audio,asrMode});
    turn=(await ui('interrupt',{turn:result.turn})).turn;
  }
  assert.deepEqual(modes,['tiny-auto','tiny-zh','tiny-ja','tiny-en']);
});

test('通话录音默认本地，明确选择官方才会外发，任一不可用都不切换到另一方',async t=>{
  const {ui,ready,modes}=await call(t);
  ready.local=false;
  await assert.rejects(ui('say',{audio,turn:0}),/所选转写服务不可用/);
  await assert.rejects(ui('say',{audio,turn:0,asrMode:'auto'}),/语音/);
  ready.local=true;
  ready.deepseek=false;
  await assert.rejects(ui('say',{audio,turn:0,asrMode:'deepseek'}),/所选转写服务不可用/);
  assert.deepEqual(modes,[]);
  ready.deepseek=true;
  const one=await ui('say',{audio,turn:0});
  const two=await ui('interrupt',{turn:one.turn});
  ready.local=false;
  const three=await ui('say',{audio,turn:two.turn,asrMode:'deepseek'});
  const four=await ui('interrupt',{turn:three.turn});
  ready.local=true;
  await ui('say',{audio,turn:four.turn});
  assert.deepEqual(modes,['local','deepseek','local']);
});

test('官方异常只显示已清洗的提示，未知错误不回显，失败不写发言也不再调用本地',async t=>{
  let failure:Error=new DeepSeekCallError('DeepSeek 余额不足，可切换到本地转写。');
  const {ui,modes,human}=await call(t,async()=>{throw failure;});
  await assert.rejects(ui('say',{audio,turn:0,asrMode:'deepseek'}),/余额不足/);
  const snapshot=await ui('get');
  assert.match(snapshot.notice,/余额不足/);
  failure=new Error('fake-sensitive-data');
  await assert.rejects(ui('say',{audio,turn:snapshot.turn,asrMode:'deepseek'}),error=>{
    assert.ok(error instanceof Error);
    assert.doesNotMatch(error.message,/fake-sensitive-data/);
    return true;
  });
  const failed=await ui('get');
  assert.equal(failed.busy,false);
  assert.doesNotMatch(JSON.stringify(failed),/fake-sensitive-data/);
  assert.deepEqual(modes,['deepseek','deepseek']);
  assert.deepEqual(human,[]);
});

test('打断官方转写会撤销旧录音，迟到的文本不能混入新话轮',async t=>{
  let done!:(text:string)=>void, signal!:AbortSignal;
  const {ui,human}=await call(t,(_,s)=>new Promise(resolve=>{signal=s;done=resolve;}));
  const pending=ui('say',{audio,turn:0,asrMode:'deepseek'});
  const busy=await ui('get');
  assert.equal(busy.busy,true);
  const interrupted=await ui('interrupt',{turn:busy.turn});
  assert.equal(signal.aborted,true);
  await ui('say',{turn:interrupted.turn,text:'新问题'});
  done('旧录音');
  await pending;
  assert.deepEqual(human,['新问题']);
  assert.doesNotMatch(JSON.stringify(await ui('get')),/旧录音/);
});

test('只有持有通话的窗口可延长最小化租期，其他窗口轮询既不延长也不缩短',async t=>{
  const {ui,room}=await call(t);
  t.mock.timers.tick(14_000);
  assert.equal((await ui('get',{clientId:other,minimized:true})).mine,false);
  t.mock.timers.tick(1_001);
  assert.equal(room.active(),false);
  const {callId}=await ui('start');
  room.assistant({action:'accept',callId});
  await ui('get',{callId,minimized:true});
  t.mock.timers.tick(50_000);
  await ui('get',{callId,clientId:other,minimized:false});
  t.mock.timers.tick(39_999);
  assert.equal(room.active(),true);
  t.mock.timers.tick(2);
  assert.equal(room.active(),false);
});

test('从最小化恢复后，失联窗口在 15 秒关闭并释放通话',async t=>{
  const {ui,room}=await call(t);
  await ui('get',{minimized:true});
  t.mock.timers.tick(32_000);
  assert.equal((await ui('get',{minimized:false})).status,'connected');
  t.mock.timers.tick(14_999);
  assert.equal(room.active(),true);
  t.mock.timers.tick(2);
  assert.equal(room.active(),false);
});

const modelsUrl='https://api.deepseek.com/models', asrUrl='https://api.deepseek.com/v1/tools/asr';
const lightUrl='https://api.deepseek.com/chat/completions';
const qq='fixture-qq-private-key', dedicated='fixture-call-private-key';
const ffmpeg=resolveFfmpeg();
const rejectedKeys=[[401,'auth'],[403,'permission'],[402,'balance']] as const;

function world(t:TestContext) {
  const status={models:200,asr:200,chat:200,reply:'{"action":"reply","text":"直连答复","face":"wink"}'};
  const chatBodies:any[]=[];
  const requests:Array<{url:string;method:string;auth:string|null;hasBody:boolean}>=[];
  t.mock.method(globalThis,'fetch',async(url:string,options:RequestInit={})=>{
    const auth=new Headers(options.headers).get('authorization');
    requests.push({url:String(url),method:options.method??'GET',auth,hasBody:!!options.body});
    if (options.redirect!=='error') throw Error('验证或转写请求不能跟随重定向');
    if (url===lightUrl) {
      chatBodies.push(JSON.parse(String(options.body)));
      if (status.chat!==200) return Response.json({error:'private error'},{status:status.chat});
      return Response.json({choices:[{finish_reason:'stop',message:{content:status.reply}}],
        usage:{prompt_tokens:12,completion_tokens:8}});
    }
    if (url!==modelsUrl && url!==asrUrl) throw Error('意外请求');
    const code=url===modelsUrl ? status.models : status.asr;
    if (!code) throw Error('连接失败 '+auth);
    if (code!==200) return Response.json({error:{message:'服务拒绝 '+auth}},{status:code});
    return Response.json(url===modelsUrl ? {object:'list',data:[]} : {text:'模拟识别'});
  });
  const dir=mkdtempSync(join(tmpdir(),'coo-asr-routing-'));
  const secrets=new Map<string,string>();
  const cfg={...defaults(),deepseekBaseUrl:'https://not-the-call-host.invalid'};
  const w:any=create({
    id:'companion',botDir:dir,dataDir:dir,timezone:'Asia/Shanghai',cfg,async restart(){},persist(){},
    secret:(k:string)=>secrets.get(k)??'',storeSecret:(k:string,v:string)=>secrets.set(k,v),
  } as never);
  w.host={modelFacts:{accepts:()=>false},pushDeferred(){}};
  t.after(()=>{ w.callRoom.close();w.chessTurns.close();w.memoryStore.close();rmSync(dir,{recursive:true,force:true}); });
  const ui=async(method:string,fields={})=>w.webUi().invoke('call',method,[{clientId:owner,...fields}]);
  return {secrets,w,ui,cfg,status,requests,chatBodies};
}

test('主动选择直连才复用转写密钥，语音只传给转写接口，单次格式错误不掉档，转主会话不重复请求', {skip:!ffmpeg}, async t=>{
  const {ui,w,callId,requests,say,status,chatBodies}=await connected(t);
  const queued:any[]=[];
  w.host.pushDeferred=(event:any)=>queued.push(event);
  w.host.reportUsage=()=>{throw new Error('计量失败');};
  w.roomHistory=()=>{throw new Error('直连不得读取旧的互动');};
  await assert.rejects(ui('call',{action:'light',callId,turn:0,enabled:true,source:'other'}),/来源/);
  assert.equal(requests.length,0);
  await ui('speechKey',{key:dedicated});
  const active=await ui('call',{action:'light',callId,turn:0,enabled:true,source:'deepseek'});
  assert.equal(active.lightSource,'deepseek');
  assert.equal(requests.length,1);
  status.reply='{"action":"reply"';
  const failed=await say(0);
  assert.equal(failed.light,true);
  assert.match(failed.notice,/不完整/);
  assert.equal(queued.length,0);
  assert.deepEqual(requests.map(r=>r.url),[modelsUrl,asrUrl,lightUrl]);
  assert.ok(requests.every(r=>r.auth==='Bearer '+dedicated));
  assert.match(JSON.stringify(chatBodies[0]),/模拟识别/);
  assert.doesNotMatch(JSON.stringify(chatBodies[0]),/data:audio|fixture-|callId/);
  status.reply='{"action":"reply","text":"第二句答复","face":"wink"}';
  const sayText=(turn:number,text:string)=>ui('call',{action:'say',callId,turn,text});
  const first=await sayText(failed.turn,'第二句');
  assert.equal(first.lines.at(-1).text,'第二句答复');
  assert.equal(first.lines.at(-1).face,'wink');
  assert.equal(first.lightSource,'deepseek');
  status.reply='{"action":"main"}';
  const next=await sayText(first.turn,'我们有约定吗');
  assert.equal(next.light,true);
  assert.equal(queued.length,1);
  assert.match(queued[0].render().text,/第二句答复/);
  assert.equal(chatBodies.length,3);
  assert.equal(requests.filter(r=>r.url===asrUrl).length,1);
});

test('通话优先独立密钥，可复用本扩展的 QQ 转写密钥，保存回执和面板不会返回凭据',async t=>{
  const {w,secrets,ui,cfg,requests}=world(t);
  assert.equal((await ui('call',{action:'get'})).officialAsr.configured,false);
  secrets.set('COMPANION_DEEPSEEK_API_KEY',qq);
  const shared=await ui('call',{action:'get'});
  assert.equal(shared.officialAsr.configured,true);
  assert.equal(shared.officialAsr.dedicated,false);
  assert.equal(shared.officialAsr.ready,!!ffmpeg);
  assert.ok(!shared.officialAsr.verified);
  assert.equal(w.callApiKey(),qq);
  await assert.rejects(ui('speechKey',{key:'abc'}),/格式/);
  assert.deepEqual(requests,[]);
  const result=await ui('speechKey',{key:'  '+dedicated+'  '});
  const after=await ui('call',{action:'get'});
  assert.deepEqual(result,after.officialAsr);
  assert.equal(result.dedicated,true);
  assert.equal(result.verified,true);
  assert.deepEqual(requests,[{url:modelsUrl,method:'GET',auth:'Bearer '+dedicated,hasBody:false}]);
  assert.equal(secrets.get('COMPANION_CALL_DEEPSEEK_API_KEY'),dedicated);
  assert.equal(secrets.get('COMPANION_DEEPSEEK_API_KEY'),qq);
  assert.equal(w.voice.getKey(),qq);
  assert.equal(w.callApiKey(),dedicated);
  assert.doesNotMatch(JSON.stringify([shared,result,after,cfg]),/fixture-(qq|call)-private-key/);
});

test('候选密钥验证失败或网络异常不覆盖旧密钥，不回显服务原文',async t=>{
  const {secrets,ui,status,requests}=world(t);
  const saved=await ui('speechKey',{key:dedicated});
  for (const [code,error] of [...rejectedKeys,[0,'network'] as const]) {
    status.models=code;
    const rejected=await ui('speechKey',{key:'fixture-bad-key'});
    assert.equal(rejected.error,error);
    assert.doesNotMatch(JSON.stringify(rejected),/fixture-|连接失败|服务拒绝/);
    assert.equal(secrets.get('COMPANION_CALL_DEEPSEEK_API_KEY'),dedicated);
    assert.deepEqual((await ui('call',{action:'get'})).officialAsr,saved);
    assert.deepEqual(requests.at(-1),{url:modelsUrl,method:'GET',auth:'Bearer fixture-bad-key',hasBody:false});
  }
  assert.equal(requests.length,5);
});

test('并发保存以最后一次申请为准，旧密钥的验证结果不能覆盖新设置',async t=>{
  const {secrets,ui}=world(t);
  const [older,newer]=await Promise.all([
    ui('speechKey',{key:'fixture-older-key'}),
    ui('speechKey',{key:dedicated}),
  ]);
  assert.equal(older.error,'changed');
  assert.equal(newer.verified,true);
  assert.equal(secrets.get('COMPANION_CALL_DEEPSEEK_API_KEY'),dedicated);
});

test('复核已有密钥不用录音，拒绝后停用，复核通过或更换密钥可恢复',async t=>{
  const {secrets,ui,status,requests}=world(t);
  secrets.set('COMPANION_DEEPSEEK_API_KEY',qq);
  const info=async()=>(await ui('call',{action:'get'})).officialAsr;
  for (const [code,error] of rejectedKeys) {
    status.models=code;
    const rejected=await ui('speechKey',{check:true});
    assert.equal(rejected.error,error);
    assert.deepEqual(requests.at(-1),{url:modelsUrl,method:'GET',auth:'Bearer '+qq,hasBody:false});
    const blocked=await info();
    assert.equal(blocked.ready,false);
    assert.equal(blocked.reason,error);
    assert.doesNotMatch(JSON.stringify([blocked,rejected]),/fixture-|服务拒绝/);
    assert.equal(secrets.has('COMPANION_CALL_DEEPSEEK_API_KEY'),false);
    status.models=200;
    if (code===402) await ui('speechKey',{key:dedicated});
    else await ui('speechKey',{check:true});
    const fresh=await info();
    assert.equal(fresh.verified,true);
    assert.equal(fresh.ready,!!ffmpeg);
    assert.ok(!fresh.reason);
    assert.equal(fresh.dedicated,code===402);
  }
  assert.equal(requests.length,6);
});

async function connected(t:TestContext) {
  const fixture=world(t);
  const {w,secrets,ui}=fixture;
  const bytes=execFileSync(ffmpeg!,['-nostdin','-hide_banner','-loglevel','error','-f','lavfi','-i',
    'sine=frequency=440:duration=0.12','-c:a','libopus','-f','webm','pipe:1'],{windowsHide:true,timeout:10_000});
  const recording='data:audio/webm;base64,'+bytes.toString('base64');
  secrets.set('COMPANION_DEEPSEEK_API_KEY',qq);
  const {callId}=await ui('call',{action:'start'});
  w.callRoom.assistant({action:'accept',callId});
  const say=(turn:number)=>ui('call',{action:'say',callId,turn,audio:recording,asrMode:'deepseek'});
  return {...fixture,callId,say};
}

test('完整通话路径发送模拟录音时沿用专用密钥优先级，始终请求官方域名', {skip:!ffmpeg},async t=>{
  const {ui,callId,say,requests}=await connected(t);
  const first=await say(0);
  const next=await ui('call',{action:'interrupt',callId,turn:first.turn});
  await ui('speechKey',{key:dedicated});
  const last=await say(next.turn);
  assert.equal(last.lines.at(-1).text,'模拟识别');
  assert.deepEqual(requests,[
    {url:asrUrl,method:'POST',auth:'Bearer '+qq,hasBody:true},
    {url:modelsUrl,method:'GET',auth:'Bearer '+dedicated,hasBody:false},
    {url:asrUrl,method:'POST',auth:'Bearer '+dedicated,hasBody:true},
  ]);
});

for (const [code,reason] of rejectedKeys) {
  test('官方转写返回 '+code+' 后立即通知、阻止重复上传，换密钥可继续同一通话',{skip:!ffmpeg},async t=>{
    const {ui,say,requests,status,callId}=await connected(t);
    await ui('speechKey',{check:true});
    status.asr=code;
    const failed=await say(0);
    assert.equal(failed.status,'connected');
    assert.equal(failed.callId,callId);
    assert.equal(failed.busy,false);
    assert.ok(failed.notice);
    assert.equal(failed.officialAsr.ready,false);
    assert.equal(failed.officialAsr.reason,reason);
    assert.doesNotMatch(JSON.stringify(failed),/fixture-|服务拒绝/);
    await assert.rejects(say(failed.turn),/所选转写服务不可用/);
    assert.deepEqual(requests.map(r=>r.url),[modelsUrl,asrUrl]);
    await ui('speechKey',{key:dedicated});
    status.asr=200;
    const resumed=await say(failed.turn);
    assert.equal(resumed.lines.at(-1).text,'模拟识别');
    assert.equal(resumed.callId,callId);
    assert.deepEqual(requests.map(r=>r.url),[modelsUrl,asrUrl,modelsUrl,asrUrl]);
    assert.equal(requests.at(-1)?.auth,'Bearer '+dedicated);
  });
}

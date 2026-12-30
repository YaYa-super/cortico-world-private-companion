import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { generateSelfie } from '../src/selfie-image.ts';
import { create, defaults } from '../src/index.ts';

const NOW = Date.parse('2026-12-28T14:00:00+08:00');
const image = readFileSync(new URL('../assets/icon.png', import.meta.url));
function setup(t: TestContext, overrides = {}) {
  t.mock.timers.enable({ apis:['Date'], now:NOW });
  const dir = mkdtempSync(join(tmpdir(), 'companion-selfies-'));
  const cfg = { ...defaults(), idleActivitiesEnabled:true, agendaEnabled:false, proactiveEnabled:true,
    qqChannelEnabled:true, biliChannelEnabled:false, selfieEnabled:true, selfieShareEnabled:true,
    selfieBaseUrl:'http://127.0.0.1:45678/v1', selfieModel:'paint', selfieOutfit:'蓝裙子',
    companionOwnerQq:'898989', ...overrides };
  const secrets = new Map<string,string>();
  const ctx = { cfg, id:'companion', dataDir:dir, botDir:dir, packageDir:dir, repoRoot:dir, timezone:'Asia/Shanghai',
    secret:(key:string) => secrets.get(key) || '', storeSecret:(k:string,v:string) => secrets.set(k,v),
    persist:(patch:object) => Object.assign(cfg,patch), async restart() {} };
  const requests:any[] = [], calls:any[] = [], events:any[] = [];
  let w:any;
  function restart() {
    w?.memoryStore.close();
    w = create(ctx as never);
    w.host = { modelFacts:{accepts:()=>false}, async pushEvent(event:any) {
      events.push(event); return { cursor:events.length, contextDelivery:'deliver' };
    }};
    w.probeLastUser = () => Date.now() - 50 * 60000;
    Object.assign(w.state, { agenda:[], sleeping:false, energy:70, mood:55, activity:'在窗边看书' });
    w.oneBot.status = () => ({selfId:'998877', state:'online'});
    w.oneBot.call = async (...args:any[]) => { calls.push(args); return { status:'ok', retcode:0, data:{message_id:123} }; };
    if (w.selfies) w.selfies.generate = async (options:object,_signal:AbortSignal,submit:()=>void) => { submit(); requests.push(options); return {bytes:image, mime:'image/png'}; };
  }
  restart();
  t.after(()=>{w.memoryStore.close(); rmSync(dir,{recursive:true,force:true});});
  const panel = (method:string,...args:unknown[]) => w.webUi().invoke('life',method,args);
  const settings = (method:string,...args:unknown[]) => w.webUi().invoke('settings',method,args);
  const tool = (name = 'companion_selfie') => w.tools().find((x:any)=>x.name===name);
  const act = (action:string,args={}) => tool().handler({action, opportunity:events.at(-1)?.meta.opportunity, ...args});
  async function invite() {
    const before = events.length;
    await w.offerIdleActivity(new Date());
    assert.equal(events.length,before+1);
    return events.at(-1);
  }
  async function take() {
    await invite();
    assert.ok(tool(), '应有自拍工具');
    const result = await act('take',{scene:'在窗边看书'});
    const photo = (await panel('selfies')).items[0];
    assert.ok(photo,JSON.stringify(result));
    return photo.id;
  }
  async function schedule(delay_minutes = 0, extra = {}) {
    const id = await take();
    await act('share',{photo_id:id, delay_minutes, caption:'看，窗外的光真好',...extra});
    assert.equal((await panel('selfies')).items[0].status,'pending');
    return id;
  }
  return { cfg, dir, events, calls, requests, secrets, restart, get w(){return w;}, invite, act, take, schedule, tool, settings, panel };
}

test('学习、自拍生成与私聊发送默认全部关闭，缺配置不会调用生成接口',async t=>{
  const f=setup(t,{...defaults()});
  assert.equal(f.cfg.expressionLearningEnabled,false);
  assert.equal(f.cfg.selfieEnabled,false);
  assert.equal(f.cfg.selfieShareEnabled,false);
  assert.equal(f.cfg.selfiePreviewEnabled,false);
  assert.equal(f.cfg.selfieDailyLimit,1);
  assert.equal(f.cfg.companionOwnerQq,'');
  assert.equal(f.tool(),undefined);
  assert.doesNotMatch((await f.invite()).text,/companion_selfie/);
  f.cfg.selfieEnabled=true;
  assert.equal((await f.panel('selfies')).ready,false);
  assert.equal(f.requests.length,0);
});

test('私密生图凭据只绑定保存时的服务地址，永不返回设置和相册',async t=>{
  const f=setup(t,{selfieBaseUrl:'https://a.invalid/v1'});
  assert.equal((await f.panel('selfies')).ready,false);
  await f.settings('selfieKey',{key:'local-fixture-key',baseUrl:f.cfg.selfieBaseUrl});
  assert.equal((await f.panel('selfies')).ready,true);
  assert.ok(f.secrets.has('COMPANION_SELFIE_CREDENTIAL'));
  assert.doesNotMatch(JSON.stringify([f.cfg,await f.settings('fields'),await f.panel('selfies')]),/local-fixture-key/);
  f.cfg.selfieBaseUrl='https://b.invalid/v1';
  assert.equal((await f.panel('selfies')).ready,false);
  await assert.rejects(f.settings('selfieKey',{baseUrl:'https://a.invalid/v1',key:'wrong'}));
  f.cfg.selfieBaseUrl='https://a.invalid/v1';
  await f.take();
  assert.equal(f.requests[0].apiKey,'local-fixture-key');
  await f.settings('selfieKey',{clear:true});
  assert.equal((await f.panel('selfies')).ready,false);
});

test('轻度通话与未指定穿搭的自拍沿用已显示的桌宠装扮，离开后清除',async t=>{
  const f=setup(t,{selfieOutfit:''});
  const ui=f.w.webUi();
  await ui.invoke('call','petLook',[{source:'a',figure:'whale',scheme:'deepseek-cape'}]);
  assert.match(f.w.roomPersona(),/冬装/);
  await f.take();
  assert.match(f.requests[0].outfit,/冬装/);
  await ui.invoke('call','petLook',[{source:'a'}]);
  assert.doesNotMatch(f.w.roomPersona(),/冬装/);
});

test('一次空闲只拍一次，默认留存，重启后可翻阅、延后再决定，也能删除',async t=>{
  const f=setup(t);
  await f.w.webUi().invoke('call','petLook',[{source:'a',figure:'whale',scheme:'deepseek-cape'}]);
  const id=await f.take();
  assert.match(f.events[0].text,/companion_selfie/);
  assert.equal(f.requests[0].activity,'在窗边看书');
  assert.equal(f.requests[0].outfit,'蓝裙子');
  assert.equal((await f.panel('selfies')).items[0].status,'saved');
  await f.act('keep',{photo_id:id});
  await f.act('take',{scene:'第二次'});
  await f.act('share',{photo_id:id});
  assert.equal(f.requests.length,1);
  assert.equal(f.calls.length,0);
  assert.equal((await f.panel('selfies')).items[0].status,'saved');
  f.restart();
  assert.equal(await f.panel('selfieImage',id),'data:image/png;base64,'+image.toString('base64'));
  await assert.rejects(f.panel('selfieImage','../state.json'));
  t.mock.timers.setTime(NOW+3600000);
  assert.ok((await f.invite()).text.includes(id));
  await f.act('take',{scene:'又拍'});
  assert.equal(f.requests.length,1);
  await f.act('share',{photo_id:id,delay_minutes:10});
  assert.equal((await f.panel('selfies')).items[0].status,'pending');
  await f.panel('selfieUpdate',{id,action:'cancel'});
  assert.equal((await f.panel('selfies')).items[0].status,'saved');
  await f.panel('selfieUpdate',{id,action:'delete'});
  assert.deepEqual((await f.panel('selfies')).items,[]);
  await assert.rejects(f.panel('selfieImage',id));
});

test('自拍可放弃，关闭私聊分享后不能把自拍发到任何地方',async t=>{
  const f=setup(t,{selfieShareEnabled:false});
  const id=await f.take();
  await f.act('share',{photo_id:id,target_id:'123456'});
  assert.equal((await f.panel('selfies')).items[0].status,'saved');
  await f.act('discard',{photo_id:id});
  assert.deepEqual((await f.panel('selfies')).items,[]);
  assert.equal(f.calls.length,0);
});

test('重复调用和生成报错只消耗一次额度，不泄露异常正文，不产生虚构的照片',async t=>{
  const f=setup(t);
  await f.invite();
  let n=0;
  f.w.selfies.generate=async(_o:unknown,_s:AbortSignal,submit:()=>void)=>{ submit(); n++;throw new Error('secret-request'); };
  await f.act('take',{scene:'越权',opportunity:'fake'});
  assert.equal(n,0);
  const res=await Promise.all([f.act('take',{scene:'窗边'}),f.act('take',{scene:'窗边'})]);
  assert.equal(n,1);
  assert.doesNotMatch(JSON.stringify(res),/secret-request/);
  assert.deepEqual((await f.panel('selfies')).items,[]);
  f.restart();
  t.mock.timers.setTime(NOW+3600000);
  await f.invite();
  await f.act('take',{scene:'窗边'});
  assert.equal(f.requests.length,0);
  assert.equal(f.calls.length,0);
});

test('分享跨重启，遵守延迟、免打扰、上限和真实发送回执，图片与文案合为一次主人私聊',async t=>{
  const f=setup(t);
  const id=await f.schedule(30);
  f.restart();
  await f.w.maybeProactive(new Date());
  assert.equal(f.calls.length,0);
  t.mock.timers.setTime(NOW+31*60000);
  f.cfg.quietStart='14:00'; f.cfg.quietEnd='15:00';
  await f.w.maybeProactive(new Date());
  assert.equal(f.calls.length,0);
  f.cfg.quietStart='23:00'; f.cfg.quietEnd='08:00';
  f.cfg.proactiveDailyCap=1; f.w.state.proactiveCount=1;
  await f.w.maybeProactive(new Date());
  assert.equal(f.calls.length,0);
  f.w.state.proactiveCount=0;
  await Promise.all([f.w.maybeProactive(new Date()),f.w.maybeProactive(new Date())]);
  assert.equal(f.calls.length,1);
  const [action,params]=f.calls[0];
  assert.equal(action,'send_private_msg');
  assert.equal(params.user_id,'898989');
  assert.deepEqual(params.message.map((s:any)=>s.type),['image','text']);
  assert.equal(params.message[0].data.file,'base64://'+image.toString('base64'));
  assert.equal(params.message[1].data.text,'看，窗外的光真好');
  assert.equal((await f.panel('selfies')).items[0].status,'sent');
  assert.equal((await f.panel('dashboard')).counts.proactiveToday,1);
  assert.equal(f.w.state.cognitionAwaitingReply,true);
  f.restart();
  t.mock.timers.setTime(NOW+2*3600000);
  await f.invite();
  await f.act('share',{photo_id:id});
  await f.w.maybeProactive(new Date());
  assert.equal(f.calls.length,1);
});

test('换主人、换账号或关闭发送开关会撤销预约，不能转发给新对象',async t=>{
  const f=setup(t,{selfieDailyLimit:3});
  for(const reason of ['owner','account','off']){
    await f.schedule();
    const original=f.w.oneBot.status;
    if(reason==='owner') f.cfg.companionOwnerQq='112233';
    if(reason==='account') f.w.oneBot.status=()=>({state:'online',selfId:'334455'});
    if(reason==='off') f.cfg.selfieShareEnabled=false;
    await f.w.maybeProactive(new Date());
    assert.equal((await f.panel('selfies')).items[0].status,'saved');
    assert.equal(f.calls.length,0);
    f.cfg.companionOwnerQq='898989';f.w.oneBot.status=original;
    t.mock.timers.setTime(Date.now()+3600000);
  }
});

test('回执不明时不计数、不改发群或空间，跨重启也不重复发送',async t=>{
  const f=setup(t);
  await f.schedule();
  let count=0;
  f.w.oneBot.call=async()=>{count++;throw new Error('OneBot action 超时');};
  await f.w.maybeProactive(new Date());
  assert.equal(count,1);
  assert.equal((await f.panel('dashboard')).counts.proactiveToday,0);
  assert.equal((await f.panel('selfies')).items[0].status,'uncertain');
  f.restart();
  t.mock.timers.setTime(NOW+3600000);
  await f.w.maybeProactive(new Date());
  assert.equal(f.calls.length,0);
});

test('本地联调：真实 multipart 请求、可选看图、OneBot 私发和服务端拒绝回执', { timeout:15000 }, async t=>{
  const f=setup(t,{selfieDailyLimit:2,selfieSize:'1536x1024',proactiveDecision:'gate'});
  const w=f.w;
  const requests:Buffer[]=[];
  const messages:any[]=[];
  const http=createServer((req,res)=>{
    const parts:Buffer[]=[];
    req.on('data',bytes=>parts.push(bytes));
    req.on('end',()=>{
      requests.push(Buffer.concat(parts));
      res.writeHead(req.url==='/v1/images/edits'?200:404,{'Content-Type':'application/json'});
      res.end(JSON.stringify({data:[{b64_json:image.toString('base64')}]}));
    });
  });
  http.listen(0,'127.0.0.1');
  await once(http,'listening');
  const addr=http.address();
  assert.ok(addr && typeof addr!=='string');
  const server=new WebSocketServer({server:http});
  server.on('connection',ws=>ws.on('message',data=>{
    const pkt=JSON.parse(String(data));
    const response:any={echo:pkt.echo,retcode:0,status:'ok',data:{}};
    if(pkt.action==='get_login_info') response.data={user_id:998877};
    else if(pkt.action!=='get_version_info'){
      messages.push(pkt);
      if(messages.length===1) response.data={message_id:42};
      else Object.assign(response,{status:'failed',retcode:101});
    }
    ws.send(JSON.stringify(response));
  }));
  t.after(async()=>{await w.oneBot.stop(); server.close(); http.closeAllConnections(); http.close();});
  f.cfg.selfieBaseUrl='http://127.0.0.1:'+addr.port+'/v1';
  w.selfies.generate=generateSelfie;
  w.host.modelFacts.accepts=()=>true;
  delete w.oneBot.call;
  delete w.oneBot.status;
  w.oneBot.saveConfig({enabled:true,wsUrl:'ws://127.0.0.1:'+addr.port});
  await w.oneBot.start();
  await w.oneBot.waitReady();
  for (let i=0;i<2;i++){
    t.mock.timers.setTime(NOW+i*3_600_000);
    f.cfg.selfiePreviewEnabled=i===1;
    await f.invite();
    const res=await f.act('take',{scene:'靠窗微笑'});
    if(i===0) assert.equal(typeof res,'string');
    else {
      assert.equal(res.blobs?.[0]?.mime,'image/jpeg');
      assert.ok(res.blobs[0].bytes.length>100);
    }
    const photo_id=(await f.panel('selfies')).items[0].id;
    await f.act('share',{photo_id,caption:i===0?'看我的帽子':'新衣服好看吗'});
    await w.maybeProactive(new Date());
  }
  assert.equal(requests.length,2);
  assert.ok(requests.every(body=>body.includes('b64_json') && body.includes('1536x1024')));
  assert.ok(requests.every(body=>body.includes(image)&&body.includes('蓝裙子')&&!body.includes('898989')));
  assert.deepEqual(messages.map(p=>p.action),['send_private_msg','send_private_msg']);
  assert.equal(messages[0].params.message[0].data.file,'base64://'+image.toString('base64'));
  assert.equal(messages[0].params.message[1].data.text,'看我的帽子');
  assert.deepEqual((await f.panel('selfies')).items.map((p:any)=>p.status),['failed','sent']);
  assert.equal((await f.panel('dashboard')).counts.proactiveToday,1);
});

test('参考图内容校验失败不会提交或占用当日次数，日志不含文件路径',async t=>{
  const f=setup(t);
  f.w.selfies.generate=generateSelfie;
  const fetchMock=t.mock.method(globalThis,'fetch',async()=>{throw new Error('不得请求服务');});
  const path=join(f.dir,'private-name.png');
  writeFileSync(path,Buffer.alloc(50));
  f.cfg.selfieReferencePath=path;
  await f.invite();
  const reply=await f.act('take',{scene:'窗边'});
  assert.match(reply,/未计入今日次数/);
  assert.equal(fetchMock.mock.callCount(),0);
  assert.equal(f.w.selfies.canTake('2026-12-28'),true);
  const log=f.w.mindLog.tail(10,'error').find((e:any)=>e.refs?.kind==='selfie');
  assert.match(log.summary,/参考图.*未计入今日次数/);
  assert.doesNotMatch(JSON.stringify([log,reply]),/private-name/);
  f.restart();
  assert.equal(f.w.selfies.canTake('2026-12-28'),true);
});

test('接口只返回外链或拒绝参数，记录可定位的原因与耗时，既不下载外链也不重试',async t=>{
  const f=setup(t,{selfieDailyLimit:2,selfieResponseFormat:'default'});
  f.w.selfies.generate=generateSelfie;
  const requests:FormData[]=[];
  t.mock.method(globalThis,'fetch',async(_url:unknown,init:RequestInit)=>{
    requests.push(init.body as FormData);
    return requests.length===1 ? Response.json({data:[{url:'https://example.invalid/?key=private-token'}]})
      : Response.json({error:{message:'unsupported response_format private-token private-scene'}},{status:400});
  });
  for (const [i,expected] of [/HTTP 200.*链接.*b64_json/,/HTTP 400.*response_format/].entries()){
    t.mock.timers.setTime(NOW+i*3600000);
    await f.invite();
    const reply=await f.act('take',{scene:'private-scene'});
    assert.match(reply,/已计入今日次数/);
    assert.equal(requests.length,i+1);
    assert.equal(requests[i].get('response_format'),i===0?null:'b64_json');
    const logs=f.w.mindLog.tail(10,'error').filter((e:any)=>e.refs?.kind==='selfie');
    const log=logs.find((e:any)=>expected.test(e.summary));
    assert.ok(log);
    assert.equal(log.refs.counted,1);
    assert.ok(log.refs.elapsedMs>=0);
    assert.doesNotMatch(JSON.stringify([logs,reply]),/private-token|private-scene|example\.invalid/);
    f.cfg.selfieResponseFormat='b64_json';
  }
  f.restart();
  assert.equal(f.w.selfies.canTake('2026-12-28'),false);
  assert.deepEqual((await f.panel('selfies')).items,[]);
});

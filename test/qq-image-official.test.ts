import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {create,defaults} from '../src/index.ts';
import {isHumanEvent,isGroupEvent,scopeOfEvent} from '../src/event-filter.ts';
import {qqImage} from '../src/channels/qq-image.ts';

function fixture(t:TestContext) {
  const dataDir=mkdtempSync(join(tmpdir(),'coo-qq-test-'));
  const cfg={...defaults(),qqChannelEnabled:true,memoryEnabled:true,memoryCapture:true};
  const w:any=create({id:'companion',cfg,dataDir,botDir:dataDir,timezone:'Asia/Shanghai',secret:()=>'',persist(){}} as never);
  t.after(()=>{w.memoryStore.close();rmSync(dataDir,{recursive:true,force:true});});
  return {w,cfg,dataDir};
}
function msg(kind='c2c',eventType='C2C_MESSAGE_CREATE',id='opaque_123') {
  return {type:'qq-official.message',source:'qq-official',origin:'external',ts:new Date().toISOString(),
    text:'明天晚上八点提醒我',senderKey:'qq-official.'+kind+':'+id,
    meta:{kind:'message',eventType,target:{kind,id},appId:'123',messageId:'abc'}};
}
test('qqbot 的 C2C、频道私信入站入记忆，开放 ID 与 QQ 号及其他机器人分离',t=>{
  const {w}=fixture(t);
  const a=msg(), b=msg('dms','DIRECT_MESSAGE_CREATE'), other=msg('c2c',undefined,'12345');
  assert.ok(isHumanEvent(a) && isHumanEvent(b));
  assert.equal(new Set([a,b,other,{...a,meta:{...a.meta,appId:'456'}}].map(scopeOfEvent)).size,4);
  assert.notEqual(scopeOfEvent(other),'qq:12345');
  const inbound={...a,text:'#1 [私聊 12:00] 用户: '+a.text,meta:{...a.meta,data:{content:a.text}}};
  const events=[inbound,msg('group','GROUP_AT_MESSAGE_CREATE'),msg('channel','MESSAGE_CREATE'),{...a,type:'qq-official.notice'}];
  w.host={store:{latestCursor:()=>events.length,get:(n:number)=>events[n-1]}};
  w.captureIncoming();
  assert.equal(w.activeScope(),scopeOfEvent(a));
  assert.equal(w.memoryStore.lastHumanEvent().text,a.text);
  assert.equal(w.memoryStore.events.length,1);
});
test('qq-official 群、频道、通知、发件和伪造的私信不捕获',()=>{
  const a=msg();
  for(const e of [msg('group','GROUP_MESSAGE_CREATE'),msg('channel','MESSAGE_CREATE')]){
    assert.equal(isGroupEvent(e),true);
    assert.equal(isHumanEvent(e),false);
  }
  for(const type of ['sent','notice','attempt','attachment','acknowledged','removed']) {
    assert.equal(isHumanEvent({...a,type:'qq-official.'+type,meta:{...a.meta,role:'user'}}),false);
  }
  for(const e of [{...a,senderKey:'12345'}, {...a,tags:['speak']}, {...a,meta:{...a.meta,data:{author:{bot:true}}}}, {...a,meta:{...a.meta,fromSelf:true}},
    {...a,meta:{...a.meta,kind:'notice'}},msg('c2c','MESSAGE_CREATE')]) assert.equal(isHumanEvent(e),false);
});

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
test('qq_send 通过宿主异步、同步附件接口发图，仅把 Base64 交给 OneBot',async t=>{
  const {w}=fixture(t);
  const send=w.tools().find((v:any)=>v.name==='qq_send').handler;
  const call=t.mock.method(w.oneBot,'call',async()=>({data:{message_id:1}}));
  w.host={blobAsync:async(ref:string)=>ref==='log:img'?{bytes:png}:null,blob(){throw Error('sync unavailable');}};
  assert.equal(await send({target_type:'private',target_id:'12345',image:'log:img'}),'已发送图片。');
  const image={type:'image',data:{file:'base64://'+png.toString('base64')}};
  assert.deepEqual(call.mock.calls[0].arguments.slice(0,2),['send_private_msg',{user_id:'12345',message:[image]}]);
  w.host={blob:(ref:string)=>ref==='mem:images/cat.png'?{bytes:png}:null};
  assert.equal(await send({target_type:'group',target_id:'22222',image:'mem:images/cat.png',text:'猫'}),'已发送图片。');
  assert.deepEqual(call.mock.calls[1].arguments[1],{group_id:'22222',message:[image,{type:'text',data:{text:'猫'}}]});
  assert.match(await send({target_type:'private',target_id:'12345',image:'log:img',voice:true}),/不能/);
  w.groups.settled('22222',true,'99');
  assert.doesNotMatch(await send({target_type:'group',target_id:'22222',image:'mem:images/cat.png'}),/已发送/);
  assert.equal(call.mock.callCount(),2);
});
test('本地发图限授权目录与真实图片，目录联接不可越界，失败信息不回显数据',async t=>{
  const {w,cfg,dataDir}=fixture(t);
  const root=join(dataDir,'art'),outer=join(dataDir,'other');
  mkdirSync(root);mkdirSync(outer);
  const path=join(root,'cat.png');
  writeFileSync(path,png);writeFileSync(join(root,'fake.png'),'not an image');
  writeFileSync(join(outer,'cat.png'),png);
  symlinkSync(outer,join(root,'outside'),'junction');
  assert.deepEqual(await qqImage(path,root,()=>null),png);
  assert.equal(await qqImage(path,'',()=>null),undefined);
  for(const ref of [join(root,'outside','cat.png'),join(outer,'cat.png'),join(root,'fake.png'),'mem:../cat.png',
    'log:../a','base64://'+png.toString('base64'),'https://example.org/a.png']) {
    assert.equal(await qqImage(ref,root,()=>({bytes:png})),undefined);
  }
  cfg.qqImageDirectory=root;
  const call=t.mock.method(w.oneBot,'call',async()=>{throw Error('base64://private');});
  const confirm=t.mock.method(w,'confirmQqSpeech',()=>{});
  const args={target_id:'12345',target_type:'private',image:path};
  assert.match(await w.toolQqSend(args),/^图片发送未获确认/);
  assert.equal(confirm.mock.callCount(),0);
  call.mock.mockImplementation(async()=>({}));
  assert.match(await w.toolQqSend(args),/^已发送图片/);
  assert.equal(confirm.mock.callCount(),1);
});

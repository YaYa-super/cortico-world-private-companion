import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { create, defaults } from '../src/index.ts';
import { imageThread } from '../src/codex-image.ts';

test('只读取当前成功的生图线程，不信任回复中的路径或其他工具', () => {
  const id = '12345678-1234-1234-1234-123456789abc';
  const events = [
    {type:'thread.started',thread_id:id},
    {type:'item.completed',item:{tool:'image_generation'}},
    {type:'item.completed',item:{type:'agent_message',text:'D:/other.png'}},
    {type:'turn.completed'},
  ].map(e => JSON.stringify(e)).join('\n');
  assert.equal(imageThread(events),id);
  for (const s of [events.replace(id,'../other'),events.replace('image_generation','exec'),
    events.replace('turn.completed','turn.failed'),events+'\n'+events])
    assert.throws(() => imageThread(s));
});

test('桌宠生图单独授权，混合消息与空闲拒绝，每次请求至多一张，结果仅回桌宠', async t => {
  const dir = mkdtempSync(join(tmpdir(),'coo-draw-test-'));
  const cfg = {...defaults(),qqChannelEnabled:false, selfieEnabled:false};
  const w:any = create({cfg,id:'companion',dataDir:dir,botDir:dir,packageDir:dir,repoRoot:dir,
    timezone:'Asia/Shanghai',secret:()=>'',storeSecret(){},persist(){},async restart(){}} as never);
  t.after(()=>{w.memoryStore.close();rmSync(dir,{recursive:true,force:true});});
  const tool = () => w.tools().find((s:any) => s.name==='companion_draw');
  assert.equal(tool(),undefined);
  cfg.codexImageEnabled = true;
  const rows:any[] = [], output:any[] = [];
  w.host = {store:{latestCursor:()=>rows.length,range:({fromCursor}:any)=>rows.slice(fromCursor-1)},
    async pushEvent(e:any){output.push(e);return {cursor:1,contextDelivery:'deliver'};}};
  const input = {kind:'drawing',prompt:'画一只小鲸鱼'};
  const pet = {source:'desktop-pet',type:'desktop-pet.message',origin:'external',senderKey:'desktop-pet.chat',text:input.prompt};
  const qq = {source:'qq',type:'qq.message',origin:'external',senderKey:'123456',text:input.prompt};
  const next = (...events:any[]) => { rows.push(...events); w.onRunPhase({state:'delivering'}); };
  for (const events of [[],[qq],[pet,qq],[{...pet,contextDelivery:'archive-only'}]]) {
    next(...events);
    assert.match(await tool().handler(input),/未启动/);
  }
  next(pet);
  assert.match(await tool().handler({...input,prompt:''}),/检查/);
  // 不请求真实服务，使用离线的图片回执。
  const png = readFileSync(new URL('../assets/icon.png',import.meta.url));
  let calls=0;
  w.drawImage = async (prompt:string) => {
    assert.equal(prompt,input.prompt);
    calls++;
    return {bytes:png,mime:'image/png'};
  };
  assert.match(await tool().handler(input),/后台/);
  assert.match(await tool().handler(input),/未启动/);
  await w.drawing;
  assert.equal(calls,1);
  assert.equal(output[0].type,'companion.drawing');
  assert.match(output[0].text,/pet_say/);
  assert.deepEqual(output[0].blobs[0].bytes,png);
  assert.equal(w.selfies.list().items.length,0);
  next(pet);
  w.drawImage = async () => { throw new Error('secret'); };
  await tool().handler(input);
  await w.drawing;
  assert.match(output[1].text,/失败/);
  assert.doesNotMatch(output[1].text,/secret/);
  next(pet);
  w.onRunPhase({state:'idle'});
  assert.match(await tool().handler(input),/未启动/);
});

test('QQ 点图从真实私聊入口绑定主人和机器人，异步回图不串桌宠、不重复', async t => {
  const dir=mkdtempSync(join(tmpdir(),'coo-qq-draw-'));
  const cfg={...defaults(),codexImageEnabled:true,qqChannelEnabled:true,companionOwnerQq:'123456',selfieEnabled:false};
  const w:any=create({cfg,id:'companion',dataDir:dir,botDir:dir,packageDir:dir,repoRoot:dir,
    timezone:'Asia/Shanghai',secret:()=>'',storeSecret(){},persist(){},async restart(){}} as never);
  t.after(()=>{w.memoryStore.close();rmSync(dir,{recursive:true,force:true});});
  const rows:any[]=[], sends:any[]=[];
  w.host={store:{latestCursor:()=>rows.length,range:({fromCursor}:any)=>rows.slice(fromCursor-1)},
    async pushEvent(e:any){rows.push(e);return {cursor:rows.length,contextDelivery:'deliver'};}};
  let account='654321';
  w.oneBot.status=()=>({state:'online',selfId:account});
  w.oneBot.call=async (action:string,params:any)=>{
    sends.push({action,params});return {status:'ok',retcode:0,data:{message_id:9}};
  };
  const input={kind:'drawing',prompt:'画只鲸鱼',target_id:'999999'};
  const draw=()=>w.tools().find((s:any)=>s.name==='companion_draw').handler(input);
  const next=async(userId='123456')=>w.handleQqMessage({at:new Date().toISOString(),nickname:'test',text:input.prompt,
    messageType:'private',userId,selfId:account,groupId:'',messageId:'42',imageFiles:[],imageKeys:[],
    files:[],voices:[],filePaths:[],voicePaths:[],quote:''});
  const deliver=()=>w.onRunPhase({state:'delivering'});
  await next('999999');deliver();assert.match(await draw(),/未启动/);
  await next();await next('999999');deliver();assert.match(await draw(),/未启动/);
  await next();rows.at(-1).meta.messageType='group';deliver();assert.match(await draw(),/未启动/);
  const png=readFileSync(new URL('../assets/icon.png',import.meta.url));
  w.drawImage=async()=>({bytes:png,mime:'image/png'});
  await next();deliver();assert.match(await draw(),/自动回复/);await w.drawing;
  assert.match(await draw(),/未启动/);
  assert.deepEqual(sends,[{action:'send_private_msg',params:{user_id:'123456',message:[{type:'image',data:{file:'base64://'+png.toString('base64')}}]}}]);
  assert.ok(!rows.some(e=>e.type==='companion.drawing'));
  await next();deliver();const started=draw();account='111111';await started;await w.drawing;
  assert.equal(sends.length,1);
  w.oneBot.call=async()=>{sends.push('timeout');throw Error('timeout');};
  await next();deliver();await draw();await w.drawing;
  assert.equal(sends.length,2);
});

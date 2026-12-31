import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {encode} from 'silk-wasm';
import {create,defaults} from '../src/index.ts';
import {TinyAssets,TinyAsr} from '../src/channels/tiny-asr.ts';

test('TinyASR 仅显式安装，重复点击合并，下载不完整不会加载或写入',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'tiny-download-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const fetch=t.mock.method(globalThis,'fetch',async()=>new Response('broken'));
  const assets=new TinyAssets(dir);
  const signal=new AbortController().signal;
  assert.equal(assets.status().ready,false);
  await assert.rejects(new TinyAsr(assets).text(Buffer.alloc(32000),'auto',signal),/下载/);
  assert.equal(fetch.mock.callCount(),0);
  const task=assets.install(signal);
  assert.equal(assets.install(signal),task);
  await task;
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(assets.status().ready,false);
  assert.match(assets.status().error,/校验失败/);
  assert.deepEqual(readdirSync(assets.dir),[]);
});

test('QQ 默认 DeepSeek，TinyASR 固定语言和自动识别走同一本地解码，异常不回退到云端',async t=>{
  const dataDir=mkdtempSync(join(tmpdir(),'tiny-routing-'));
  const cfg={...defaults(),qqChannelEnabled:true};
  const w:any=create({id:'companion',dataDir,botDir:dataDir,cfg,secret:()=>'',persist(){}} as never);
  t.after(()=>{w.memoryStore.close();rmSync(dataDir,{recursive:true,force:true});});
  assert.equal(cfg.qqAsr,'deepseek');
  assert.equal(cfg.biliAsr,'whisper');
  assert.equal(cfg.biliSpeechTranscription,false);
  const path=join(dataDir,'voice.silk');
  writeFileSync(path,(await encode(Buffer.alloc(16000),16000)).data);
  const cloud=t.mock.method(w.voice,'transcribe',async()=>({text:'原服务'}));
  assert.equal((await w.transcribeQq(path)).text,'原服务');
  cfg.qqAsr='tiny-en';
  assert.match((await w.transcribeQq(path)).error,/下载/);
  t.mock.method(w.tinyAssets,'status',()=>({ready:true}));
  const engine=t.mock.method(w.tinyQq,'text',async (pcm:Buffer,lang:string)=>{
    assert.ok(pcm.byteLength>0);return lang;
  });
  for(const lang of ['auto','zh','ja','en'] as const) {
    cfg.qqAsr=`tiny-${lang}`;
    assert.equal((await w.transcribeQq(path)).text,lang);
  }
  engine.mock.mockImplementation(async()=>{throw Error('offline');});
  assert.match((await w.transcribeQq(path)).error,/未发送给云端/);
  assert.equal(cloud.mock.callCount(),1);
  cfg.biliAsr='tiny-ja';
  cfg.biliSpeechTranscription=true;
  t.mock.method(w.tinyAssets,'status',()=>({ready:false}));
  const download=t.mock.fn();
  await assert.rejects(w.speechSubtitles({downloadAudio:download},'BV1234567890',{cid:1}),/下载 TinyASR/);
  assert.equal(download.mock.callCount(),0);
});

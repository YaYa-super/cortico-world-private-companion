import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { deepSeekCallReady, DeepSeekCallError, transcribeDeepSeekCall } from '../src/channels/call-asr.ts';
import { resolveFfmpeg } from '../src/channels/image-view.ts';

const ffmpeg=resolveFfmpeg();
const key='fixture-test-only';
const sample=(format='webm')=>execFileSync(ffmpeg!,[
  '-nostdin','-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=440:duration=0.12',
  '-c:a','libopus','-f',format,'pipe:1',
],{windowsHide:true,timeout:10_000});

test('未配置专用密钥、空录音、已中断的录音均不上传',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({text:'不应调用'}));
  const audio=Buffer.from('录音');
  const {signal}=new AbortController();
  assert.equal(deepSeekCallReady(' '),false);
  assert.equal(deepSeekCallReady(key),!!ffmpeg);
  await assert.rejects(transcribeDeepSeekCall(audio,' ',signal),/API Key/);
  await assert.rejects(transcribeDeepSeekCall(Buffer.alloc(0),key,signal),/录音为空/);
  await assert.rejects(transcribeDeepSeekCall(audio,key,AbortSignal.abort()),{name:'AbortError'});
  if (ffmpeg) await assert.rejects(transcribeDeepSeekCall(audio,key,signal),/解码失败/);
  assert.equal(fetch.mock.callCount(),0);
});

test('WebM 和 Ogg 均只发送一份标准单声道 WAV 到 DeepSeek 官方接口', {skip:!ffmpeg}, async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({text:'  早上好。  '}));
  for (const format of ['webm','ogg']) {
    const text=await transcribeDeepSeekCall(sample(format),' '+key+' ',new AbortController().signal);
    assert.equal(text,'早上好。');
    const [url,options]=fetch.mock.calls.at(-1)!.arguments;
    assert.equal(url,'https://api.deepseek.com/v1/tools/asr');
    assert.equal(options?.method,'POST');
    assert.equal(options?.redirect,'error');
    assert.equal(new Headers(options?.headers).get('authorization'),'Bearer '+key);
    const form=options?.body;
    assert.ok(form instanceof FormData);
    assert.deepEqual([...form.keys()],['file']);
    const file=form.get('file');
    assert.ok(file instanceof File);
    assert.equal(file.name,'audio.wav');
    assert.equal(file.type,'audio/wav');
    const wav=Buffer.from(await file.arrayBuffer());
    assert.equal(wav.toString('ascii',0,4),'RIFF');
    assert.equal(wav.readUInt32LE(4),wav.length-8);
    assert.equal(wav.toString('ascii',8,16),'WAVEfmt ');
    assert.equal(wav.readUInt32LE(16),16);
    assert.equal(wav.readUInt16LE(20),1);
    assert.equal(wav.readUInt16LE(22),1);
    assert.equal(wav.readUInt32LE(24),16000);
    assert.equal(wav.readUInt32LE(28),32000);
    assert.equal(wav.readUInt16LE(32),2);
    assert.equal(wav.readUInt16LE(34),16);
    assert.equal(wav.toString('ascii',36,40),'data');
    assert.equal(wav.readUInt32LE(40),wav.length-44);
    assert.ok(wav.length>44 && wav.length%2===0);
  }
  assert.equal(fetch.mock.callCount(),2);
});

test('转写失败只显示固定提示，不回显密钥或服务原文，也不重试', {skip:!ffmpeg}, async t=>{
  const audio=sample();
  let status=0;
  const fetch=t.mock.method(globalThis,'fetch',async()=>{
    if (!status) throw Error('network '+key);
    return Response.json({message:'service '+key,text:' '},{status});
  });
  const cases:Array<[number,RegExp]>=[
    [0,/网络/],[200,/没听清/],[401,/API Key/],[402,/余额/],[429,/频繁/],[503,/暂不可用/],
  ];
  for (const [code,reason] of cases) {
    status=code;
    await assert.rejects(transcribeDeepSeekCall(audio,key,new AbortController().signal),error=>{
      assert.ok(error instanceof DeepSeekCallError);
      assert.match(error.message,reason);
      assert.ok(!error.message.includes(key));
      return true;
    });
  }
  assert.equal(fetch.mock.callCount(),cases.length);
});

test('挂断会中止当前上传，即使迟到的结果返回也不会当作用户发言', {skip:!ffmpeg}, async t=>{
  const controller=new AbortController();
  const fetch=t.mock.method(globalThis,'fetch',async()=>{
    controller.abort();
    return Response.json({text:'迟到的结果'});
  });
  await assert.rejects(transcribeDeepSeekCall(sample(),key,controller.signal),{name:'AbortError'});
  assert.equal(fetch.mock.calls[0].arguments[1]?.signal?.aborted,true);
  assert.equal(fetch.mock.callCount(),1);
});

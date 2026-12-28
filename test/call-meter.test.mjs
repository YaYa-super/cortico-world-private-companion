import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import puppeteer from 'puppeteer-core';

const code = readFileSync(new URL('../src/webui/call-meter.js', import.meta.url), 'utf8');
const startCallMeter = runInNewContext(code + '\nstartCallMeter');

function fixture() {
  const levels = [], urls = [], freed = [];
  let Processor, node, worklet, onTimeout;
  const win = {
    Blob,
    URL: {createObjectURL(blob) { urls.push(blob); return 'blob:call-meter'; }, revokeObjectURL(url) { freed.push(url); }},
    setTimeout(fn) { onTimeout = fn; return 1; },
    clearTimeout() { onTimeout = null; },
    AudioWorkletNode: class {
      constructor(context, name, options) {
        assert.equal(options.numberOfOutputs,0);
        assert.equal(options.channelCount,1);
        assert.equal(options.channelCountMode,'explicit');
        assert.equal(name,Processor.name);
        node = this;
        worklet = new Processor.fn();
        this.port = { postMessage: data => worklet.port.onmessage({data}), close: () => { this.closed = true; } };
      }
    },
  };
  const audio = { state:'running', audioWorklet:{ async addModule() {
    runInNewContext(await urls.at(-1).text(), {
      sampleRate: 1000,
      registerProcessor(name,fn) { Processor = {name,fn}; },
      AudioWorkletProcessor: class {
        port = { postMessage: data => node.port.onmessage?.({data}) };
      },
    });
  } } };
  const feed = samples => worklet.process([[samples]]);
  const source = {
    connect() { feed(new Float32Array(30)); feed(new Float32Array(40).fill(.5)); },
    disconnect(target) { assert.equal(target,node); node.disconnected = true; },
  };
  const start = () => startCallMeter(win,audio,source,n=>levels.push(n));
  return {audio, source, win, start, levels, feed, freed, get node(){return node;}, timeout:()=>onTimeout()};
}

test('音频电平按 70 ms 精确切窗，跨块计算均方根，不回传样本，停止后丢弃迟到回调', async () => {
  const f=fixture();
  const stop=await f.start();
  assert.deepEqual(f.freed,['blob:call-meter']);
  assert.deepEqual(f.levels,[Math.sqrt(10/70)]);
  f.feed(new Float32Array(139).fill(-.25));
  assert.deepEqual(f.levels.slice(1),[.25]);
  f.feed(new Float32Array(71));
  assert.deepEqual(f.levels.slice(2),[Math.sqrt(69*.25*.25/70),0]);
  const late=f.node.port.onmessage;
  stop(); stop();
  assert.ok(f.node.disconnected && f.node.closed);
  late({data:.8});
  assert.equal(f.feed(new Float32Array(70)),false);
  assert.equal(f.levels.length,4);
});

test('不支持、模块加载出错、关麦或音频图无信号时拒绝启动，释放独立 URL 和已创建的节点', async () => {
  const unsupported=fixture();
  delete unsupported.win.AudioWorkletNode;
  await assert.rejects(unsupported.start());
  for (const action of ['error','close','timeout','processor']) {
    const f=fixture();
    if (action==='error') f.audio.audioWorklet.addModule=async()=>{throw Error('加载失败');};
    if (action==='close') f.audio.audioWorklet.addModule=async()=>{f.audio.state='closed';};
    if (action==='timeout') f.source.connect=()=>f.timeout();
    if (action==='processor') f.source.connect=()=>f.node.onprocessorerror();
    await assert.rejects(f.start());
    assert.deepEqual(f.freed,['blob:call-meter']);
    if (f.node) assert.ok(f.node.disconnected && f.node.closed);
    assert.equal(f.levels.length,0);
  }
});

const executablePath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

test('浏览器真实音频线程从合成信号到静音，重复开关检测不会回放或残留回调', { skip: !executablePath }, async t => {
  const browser=await puppeteer.launch({executablePath,headless:true,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request',r=>r.respond({contentType:'text/html',body:'<!DOCTYPE html><html></html>'}));
  await page.goto('http://localhost/');
  await page.addScriptTag({content:code});
  const result=await page.evaluate(async()=>{
    // 只用内存中的常量源。整个测试不调用 getUserMedia，也没有连接到 destination。
    const context=new AudioContext();
    const source=context.createConstantSource();
    source.offset.value=.25;
    source.start();
    await context.resume();
    const levels=[];
    try {
      const stop=await startCallMeter(window,context,source,n=>levels.push(n));
      stop();
      const count=levels.length;
      source.offset.value=0;
      const silent=[];
      const stop2=await startCallMeter(window,context,source,n=>silent.push(n));
      stop2();
      return {count,levels,silent};
    } finally { source.stop(); await context.close(); }
  });
  assert.equal(result.levels.length,result.count);
  assert.ok(result.levels.length && result.levels.every(v=>Math.abs(v-.25)<.0001));
  assert.ok(result.silent.length && result.silent.every(v=>v===0));
});

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';
import { builtinPetModel } from '../src/call-pet.ts';

test('桌宠模型接口只接受内置形象标识', async () => {
  assert.deepEqual(await builtinPetModel('coo'), {model:null});
  for (const value of ['other', 'kitten/model.json', '../whale', '__proto__', ['whale'], null]) {
    await assert.rejects(builtinPetModel(value),/仅支持/);
  }
});

const executablePath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

async function serve(t, handler) {
  const server = createServer(handler);
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  return 'http://127.0.0.1:' + server.address().port;
}

// 两个随机回环端口分别扮演设置页和桌宠。只模拟公开消息，不载入桌宠代码、真实设置或设备。
test('通话自动跟随桌宠装扮，校验来源，原地换装，切角色与隐藏恢复，保留原画面和构图', { skip: !executablePath }, async t => {
  const client = readFileSync(new URL('../src/webui/client.js', import.meta.url));
  const stateRequests = [], frameRequests = [], unexpected = [], errors = [];
  let failDraw = false;
  const pet = await serve(t, (req, res) => {
    frameRequests.push(req.method + ' ' + req.url);
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end(`<script>
      const post = msg => parent.postMessage(msg, '*');
      addEventListener('message', ({source, data: m}) => {
        if (source !== parent) return;
        if (m.t === 'init') post({t:'ready'});
        if (m.t === 'scheme') post({t:'scheme',seq:m.seq});
        if (m.t === 'draw') post(${failDraw ? "{t:'error',message:'unavailable'}" : "{t:'drawn',loading:false}"});
        if (m.t === 'tick') post({t:'frame'});
        post({probe:m});
      });
      post({t:'loaded'});
    </script>`);
  });
  const state = { url: pet + '/pet', skin: { figure:'whale', scheme:'deepseek-cape' } };
  const host = await serve(t, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/') return res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8' }).end('<main></main>');
    if (req.url === '/client.js') return res.writeHead(200, { 'Content-Type':'text/javascript' }).end(client);
    if (req.url === '/api/webui/providers/world:desktop-pet/panels/pet/state' ||
        req.url === '/api/webui/providers/world%3Adesktop-pet/panels/pet/state') {
      stateRequests.push(req.method);
      return res.writeHead(200, { 'Content-Type':'application/json' }).end(JSON.stringify(state));
    }
    if (req.url !== '/favicon.ico') unexpected.push(req.url);
    res.writeHead(404).end();
  });
  const browser = await puppeteer.launch({ executablePath, headless:true, args:['--mute-audio','--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', req => {
    const url = new URL(req.url());
    if ([host, pet].includes(url.origin) || ['data:', 'blob:'].includes(url.protocol)) return req.continue();
    unexpected.push(req.url());
    return req.abort();
  });
  const ready = () => page.waitForSelector('.fcall-settings[aria-busy="false"]');
  const mount = async () => {
    await page.goto(host);
    await page.evaluate(async () => {
      const ctrl = new AbortController();
      window.abort = () => ctrl.abort();
      window.ops = []; window.models = []; window.messages = []; window.looks = [];
      window.room = { name:'鲸鲸', rev:1, turn:1, status:'idle', callId:'', lines:[] };
      addEventListener('message', e => { if (e.data?.probe) window.messages.push(e.data.probe); });
      const panel = (await import('/client.js')).default.panels.call;
      await panel.mount({
        root:document.querySelector('main'), signal:ctrl.signal, own(){},
        interval(fn) { window.poll = fn; },
        async invoke(method, args) {
          if (method === 'petLook') {
            window.looks.push(args[0]);
            if (window.failLook) throw Error('装扮提示通道暂不可用');
            return true;
          }
          if (method === 'petModel') {
            window.models.push(args);
            return { model:{ sample:true } };
          }
          const [op] = args;
          window.ops.push(op.action);
          if (op.action === 'voice') return window.wav;
          return structuredClone(window.room);
        },
      });
    });
    await ready();
  };
  const press = async label => {
    await page.evaluate(label => {
      const btn = [...document.querySelectorAll('button')].find(b => b.innerText === label && b.offsetWidth && !b.disabled);
      if (!btn) throw Error('未找到可用按钮 ' + label);
      btn.click();
    }, label);
    await ready();
  };
  const refresh = async () => {
    const read = page.waitForResponse(res => res.url().endsWith('/panels/pet/state'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await (await read).buffer();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const result = () => page.$eval('.fcall-result', node => node.innerText);
  const frame = '.fcall-stage.live iframe.fcall-pet';
  const checkFigure = async () => {
    await page.waitForSelector(frame);
    await page.waitForFunction(() => window.messages.some(m => m.t === 'tick'));
    const init = await page.evaluate(() => window.messages.find(m => m.t === 'init'));
    assert.equal(init.scheme, state.skin.scheme);
    assert.deepEqual(init.start.skin, state.skin);
    assert.equal(init.entry, pet + '/web/whale/figure.js');
    assert.equal(init.export, 'createWhaleBody');
    assert.deepEqual(init.model, { sample:true });
    assert.equal(await page.$eval(frame, el => el.sandbox.value), 'allow-scripts');
    assert.equal(await page.$eval(frame, el => el.src), pet + '/figure-frame?pack=whale');
    assert.deepEqual(await page.evaluate(() => window.models), [['whale']]);
    assert.deepEqual(await page.evaluate(() => window.ops), ['get']);
    const sent = await page.evaluate(() => window.looks);
    assert.equal(sent.length, 1);
    assert.ok(sent[0].source);
    assert.deepEqual(sent[0], {source:sent[0].source,figure:'whale',scheme:state.skin.scheme});
    assert.equal(await result(), '');
  };

  await mount();
  await checkFigure();
  await press('场景与桌宠');
  assert.equal(await page.$eval('input[type=range]', el => el.value), '140');
  await press('半身');
  const first = await page.$(frame);
  // 外观没变不重建，也不重复发送换装动画。实际轮询可在无焦点事件时切换衣服。
  await refresh();
  assert.equal(await page.evaluate(() => window.messages.some(m => m.t === 'scheme')), false);
  assert.equal(await page.evaluate(() => window.looks.length), 1);
  state.skin.scheme = 'deepseek-crew';
  await page.waitForFunction(() => window.messages.some(m => m.t === 'scheme' && m.id === 'deepseek-crew'), { timeout: 8500 });
  await page.waitForFunction(() => window.looks.at(-1)?.scheme === 'deepseek-crew');
  assert.equal(await first.evaluate(el => el.isConnected), true);
  assert.equal(frameRequests.length, 1);
  assert.deepEqual(await page.evaluate(() => window.models), [['whale']]);
  assert.equal(await page.$eval('input[type=range]', el => el.value), '155');
  await first.dispose();

  const reads = stateRequests.length;
  await page.evaluate(() => {
    Object.defineProperty(document,'hidden',{value:true,configurable:true});
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  state.skin.scheme = 'gemini-crew';
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 100)));
  assert.equal(stateRequests.length, reads);
  assert.equal(await page.evaluate(() => window.looks.at(-1).figure), undefined);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForFunction(() => window.messages.some(m => m.t === 'scheme' && m.id === 'gemini-crew'));
  await page.waitForFunction(() => window.looks.at(-1)?.scheme === 'gemini-crew');
  assert.equal(frameRequests.length, 1);

  // 换成其他角色才新建；加载失败不清除仍可显示的旧角色。
  state.skin = {figure:'kitten', scheme:'test'};
  failDraw = true;
  await refresh();
  await page.waitForFunction(() => window.messages.some(m => m.export === 'createKittenBody'));
  await page.waitForFunction(() => document.querySelectorAll('iframe').length === 1);
  assert.equal(await page.evaluate(() => window.looks.some(x=>x.figure==='kitten')),false);
  assert.match(await page.$eval(frame, n => n.src), /pack=whale$/);
  failDraw = false;
  state.skin = { figure:'coo', head:'cap', colors:{eyes:'blue'} };
  await refresh();
  await page.waitForSelector(frame+'[src$="pack=coo"]');
  await page.waitForFunction(() => document.querySelector('.fcall-files').textContent.includes('Coo'));
  const count = frameRequests.length;
  await page.evaluate(() => { window.failLook = true; });
  state.skin.glasses = 'round';
  await refresh();
  await page.waitForFunction(() => window.messages.some(m => m.state?.skin?.glasses === 'round'));
  await page.waitForFunction(() => window.looks.at(-1)?.glasses === 'round');
  assert.equal(await page.evaluate(() => 'colors' in window.looks.at(-1)), false);
  await page.evaluate(() => { window.failLook = false; });
  await refresh();
  assert.equal(await page.evaluate(() => window.looks.filter(x => x.glasses==='round').length),2);
  assert.equal(frameRequests.length, count);
  assert.equal(await page.$eval('input[type=range]', el => el.value), '155');

  for (const invalid of [{url:'https://example.invalid/pet'}, {url:'http://127.0.0.1:80/pet'},
      {url:pet+'/other'}, {url:pet+'/pet', skin:{figure:'unknown'}}]) {
    Object.assign(state, invalid);
    await refresh();
    await page.waitForFunction(() => document.querySelector('.fcall-files').textContent.includes('默认头像'));
    assert.equal(await page.$('iframe'), null);
  }
  assert.equal(frameRequests.length, count);
  state.skin = { figure:'whale', scheme:'deepseek' };
  await mount();
  await checkFigure();
  await press('场景与桌宠');
  assert.equal(await page.$eval('input[type=range]', el => el.value), '155');
  // 200 ms 单声道 PCM，前半静音、后半有信号。仅使用模拟音频时钟。
  const wav = Buffer.alloc(1644, 128);
  wav.write('RIFF'); wav.writeUInt32LE(1636, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34);
  wav.write('data', 36); wav.writeUInt32LE(1600, 40); wav.fill(224, 844);
  await page.evaluate(async data => {
    window.wav = data;
    window.Audio = class { currentTime = .05; async play() { window.audio = this; } pause() {} removeAttribute() {} };
    Object.assign(window.room, { rev:2, status:'connected', mine:true, callId:'demo',
      lines:[{id:'line',who:'fish',text:'通话字幕仅用于测试'}] });
    await window.poll();
  }, wav.toString('base64'));
  await page.waitForSelector('.fcall.speaking');
  await page.waitForFunction(() => window.messages.some(m => m.t==='do' && m.word==='wave'));
  await page.evaluate(() => { window.messages = []; });
  await page.waitForFunction(() => window.messages.filter(m => m.t === 'tick').length >= 2);
  assert.equal(await page.evaluate(() => window.messages.some(m => m.t === 'talk')), false);
  await page.evaluate(() => { window.audio.currentTime = .15; });
  await page.waitForFunction(() => window.messages.some(m => m.t === 'talk'));
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(window.messages)), /通话字幕仅用于测试|UklGR/);
  // 模拟手动录音和发送，用户输入、等待、无声观察及分句回复不能互相抢动作。
  await page.evaluate(async () => {
    window.audio.onended();
    window.AudioContext = class { constructor() { throw Error('模拟手动录音'); } };
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[]})}});
    window.MediaRecorder=class {static isTypeSupported(){return true;} start(){} stop(){}};
    Object.assign(window.room,{rev:3,asr:true});
    await window.poll();
  });
  await press('开启麦克风');
  await press('开始录音');
  await page.waitForFunction(() => window.messages.some(m => m.state?.listening));
  await press('静音');
  await page.evaluate(async () => {
    Object.assign(window.room,{rev:4,busy:true,lines:[{id:'ask',who:'me',text:'用户的私聊内容',gesture:'bow'}]});
    await window.poll();
  });
  await page.waitForFunction(() => window.messages.some(m => m.state?.thinking && !m.state?.listening));
  await page.evaluate(async () => {
    Object.assign(window.room,{rev:5,busy:false,lines:[{id:'two',who:'fish',text:'好呀。一起吧。',parts:['好呀。','一起吧。'],face:'shy',gesture:'nod'}]});
    await window.poll();
  });
  await page.waitForFunction(() => window.messages.some(m => m.word==='shy'));
  await page.evaluate(async () => {
    window.audio.onended();
    await window.poll();
    await window.poll();
  });
  await page.waitForFunction(() => window.messages.slice(window.messages.findIndex(m=>m.word==='shy')).filter(m=>m.t==='tick').length>3);
  const log=await page.evaluate(()=>window.messages);
  assert.deepEqual(log.filter(m=>m.t==='do' && m.word!=='stand').map(m=>m.word),['nod','shy']);
  assert.equal(log.filter(m=>m.state?.thinking).length,1);
  assert.doesNotMatch(JSON.stringify(log),/用户的私聊内容|一起吧|UklGR/);
  await page.evaluate(() => window.abort());
  assert.equal(await page.$('iframe'), null);
  assert.deepEqual(await page.evaluate(() => Object.keys(window.looks.at(-1))), ['source']);
  assert.ok(stateRequests.length > 0 && stateRequests.every(method => method === 'POST'));
  assert.ok(frameRequests.length >= 4 && frameRequests.every(x => /^GET \/figure-frame\?pack=(whale|kitten|coo)$/.test(x)));
  const stopped = stateRequests.length;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(stateRequests.length, stopped);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
});

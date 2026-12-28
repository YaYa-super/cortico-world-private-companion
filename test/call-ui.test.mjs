import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';
import { CallRoom } from '../src/call.ts';

const browserPath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

test('视频通话面板通过模拟媒体验证权限、打断与断线', { skip: !browserPath }, async t => {
  const source = readFileSync(new URL('../src/webui/client.js', import.meta.url), 'utf8');
  const browser = await puppeteer.launch({ executablePath: browserPath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 320, height: 740 });
  const mount = () => page.evaluate(async code => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const panel = (await import(url)).default.panels.call;
    URL.revokeObjectURL(url);
    const ctrl = new AbortController();
    window.dispose = () => ctrl.abort();
    window.calls = [];
    window.tracks = [];
    window.spoken = [];
    window.stopped = 0;
    window.wavStarted = window.wavStopped = 0;
    window.Audio = class {
      volume = 0.8;
      async play() { window.wavStarted++; window.activeAudio = this; }
      pause() { window.wavStopped++; }
      removeAttribute() {}
    };
    window.samples = 0;
    window.sampleTicks = 0;
    window.recordingId = 0;
    const NativeAudio = window.AudioContext;
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    canvas.getContext('2d').fillRect(0, 0, 1280, 720);
    setInterval(() => canvas.getContext('2d').fillRect(0, 0, 12, 12), 80);
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      async getUserMedia(opts) {
        if (window.callBridge && opts.audio) {
          // 仅连接到内存中的媒体流，使用浏览器的真实 WebM 编码器，无设备输入或扬声器输出。
          const context = new NativeAudio();
          const source = context.createOscillator(), dest = context.createMediaStreamDestination();
          source.connect(dest);
          source.start();
          await context.resume();
          ctrl.signal.addEventListener('abort', () => { source.stop(); void context.close(); });
          window.tracks.push(...dest.stream.getTracks());
          return dest.stream;
        }
        const stream = opts.video ? canvas.captureStream(2) : { getTracks: () => [track] };
        const track = opts.video ? stream.getTracks()[0] : Object.assign(new EventTarget(), {
          readyState: 'live', stop() { this.readyState = 'ended'; },
        });
        window.tracks.push(track);
        if (window.delayMedia) await new Promise(resolve => { window.finishMedia = resolve; });
        return stream;
      },
    } });
    if (!window.callBridge) window.MediaRecorder = class {
      static isTypeSupported(type) { return type.includes('webm'); }
      mimeType = 'audio/webm;codecs=opus';
      state = 'inactive';
      start() { this.state = 'recording'; this.id = ++window.recordingId; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['fake-' + this.id], { type: this.mimeType }) });
        this.onstop?.();
      }
    };
    window.AudioContext = class {
      state = 'running';
      async resume() {}
      createMediaStreamSource() { return { connect() {} }; }
      createAnalyser() { return { getFloatTimeDomainData(v) {
        window.sampleTicks++;
        if (window.activeAudio?.volume < 0.8) window.ducked = true;
        v.fill(window.samples * (window.echo ? window.activeAudio.volume : 1));
      } }; }
      async close() {}
    };
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ lang: 'zh-CN', localService: false }, { lang: 'zh-CN', localService: true }],
      speak: line => { window.spoken.push([line.text, line.voice?.localService]); line.onstart?.(); },
      cancel: () => { window.stopped++; },
    } });
    const state = window.room = { status: 'idle', mine: false, camera: false, busy: false, name: '鲸鲸',
      rev: 1, turn: 0, asr: true, vision: true, callId: '', notice: '', lines: [] };
    window.connect = () => Object.assign(state, { status: 'connected', mine: true, rev: state.rev + 1,
      startedAt: new Date().toISOString() });
    window.next = async (data) => { Object.assign(state, data, { rev: state.rev + 1 }); await window.poll(); };
    await panel.mount({ root: document.body, own() {}, signal: ctrl.signal, interval(fn, ms) {
      if (ms === 1500) window.poll = fn;
    }, async invoke(method, [op]) {
      if (method !== 'call' || !op.clientId) throw new Error('请求格式错误');
      window.calls.push(op);
      if (window.callBridge) return window.callBridge(op);
      if (op.action === 'voice') {
        if (window.delayVoice) await new Promise(resolve => { window.finishVoice = resolve; });
        return window.mockWav ? 'UklGRg==' : '';
      }
      if (op.action === 'get') {
        if (window.networkError) throw new Error('已断线');
        const snapshot = structuredClone(state);
        if (window.delayGet) await new Promise(resolve => { window.finishGet = resolve; });
        return snapshot;
      }
      if (op.action === 'start') Object.assign(state, { status: 'ringing', mine: true, callId: 'test-' + state.rev });
      else if (op.action === 'accept') window.connect();
      else if (op.action === 'decline' || op.action === 'hangup') {
        Object.assign(state, { callId: '', status: 'idle', mine: false, camera: false, lines: [] });
      } else if (op.callId !== state.callId || op.turn !== state.turn) throw new Error('回合过期');
      else if (op.action === 'interrupt') {
        if (window.delayInterrupt) await new Promise(resolve => { window.finishInterrupt = resolve; });
        state.busy = false;
      }
      else if (op.action === 'camera') state.camera = op.enabled;
      else if (op.action === 'say') state.lines = [
        { id: 'me', who: 'me', text: op.text || '测试录音' },
        { id: String(state.rev), who: 'fish', text: '<b>看到了' },
      ];
      state.rev++;
      state.turn++;
      return structuredClone(state);
    } });
  }, source);
  await mount();
  const click = async name => assert.ok(await page.evaluate(label => {
    const b = [...document.querySelectorAll('button')].find(node =>
      node.innerText === label && node.offsetWidth > 0 && !node.disabled);
    b?.click();
    return !!b;
  }, name), '缺少可点击的按钮 ' + name);
  const closed = async () => assert.ok(await page.evaluate(() =>
    window.tracks.every(t => t.readyState === 'ended') && !document.querySelector('video')?.srcObject));
  const count = action => page.evaluate(name => window.calls.filter(o => o.action === name).length, action);
  const send = async () => {
    await page.type('input', '你好');
    await click('发送');
  };
  await t.test('暂时不能拨号时显示真实原因，条件解除后自动恢复按钮', async () => {
    await page.evaluate(() => window.next({dialBlock:'正在走棋，落子后就可以拨号。'}));
    assert.match(await page.$eval('.fcall-note',el=>el.innerText),/正在走棋/);
    assert.ok(await page.$eval('.fcall-controls button',el=>el.disabled));
    assert.equal(await count('start'),0);
    await page.evaluate(() => window.next({dialBlock:''}));
    assert.doesNotMatch(await page.$eval('.fcall-note',el=>el.innerText),/正在走棋/);
  });
  await t.test('呼叫、响铃及接通均不请求设备，支持拒绝邀请', async () => {
    await click('呼叫');
    await page.evaluate(() => window.next({ status: 'connected' }));
    assert.equal(await page.evaluate(() => window.tracks.length), 0);
    await click('挂断');
    await page.evaluate(() => window.next({ callId: 'invite', status: 'invited', mine: false }));
    await click('拒绝');
    assert.equal(await count('decline'), 1);
    await page.evaluate(() => window.next({ callId: 'invite2', status: 'invited', mine: false }));
    await click('接听');
    assert.equal(await page.evaluate(() => window.tracks.length), 0);
  });
  await t.test('按需采一帧、只用本机声音、打断字幕朗读，关闭后文字不带图', async () => {
    await click('开启摄像头');
    await page.waitForFunction(() => document.querySelector('video')?.videoWidth > 0, { polling: 80, timeout: 15000 });
    assert.equal(await count('say'), 0);
    await click('看看现在');
    const jpeg = await page.evaluate(() => window.calls.find(o => o.action === 'say').image);
    assert.match(jpeg, /^data:image\/jpeg;base64,/);
    assert.ok(jpeg.length < 500 * 1024 * 4 / 3);
    assert.equal(await page.evaluate(async src => {
      const image = new Image();
      image.src = src;
      await image.decode();
      return image.width;
    }, jpeg), 768);
    assert.deepEqual(await page.evaluate(() => window.spoken), [['<b>看到了', true]]);
    assert.equal(await page.$('b'), null);
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await click('打断');
    assert.equal(await count('interrupt'), 1);
    assert.ok(await page.evaluate(() => window.stopped > 0));
    await click('关闭摄像头');
    await closed();
    await send();
    assert.equal(await page.evaluate(() => !!window.calls.filter(o => o.action === 'say').at(-1).image), false);
    await click('打断');
  });
  await t.test('本地检测语音，仅在停顿后送出一次，静音会释放麦克风', async () => {
    await click('开启麦克风');
    await page.evaluate(() => { window.samples = 0.2; });
    await page.waitForFunction(() => document.body.innerText.includes('正在录音'), { polling: 80, timeout: 15000 });
    await page.evaluate(() => { window.samples = 0; });
    await page.waitForFunction(() => window.calls.some(op => op.audio), { polling: 80, timeout: 15000 });
    assert.equal(await page.evaluate(() => window.calls.filter(op => /^data:audio\/webm/.test(op.audio)).length), 1);
    await click('静音');
    await closed();
    await click('挂断');
  });
  await t.test('挂断后晚到的媒体和旧心跳都不能恢复通话', async () => {
    await page.setViewport({ width: 910, height: 740 });
    await page.evaluate(() => window.next({ callId: 'invite3', status: 'invited', mine: false }));
    await click('接听');
    await page.evaluate(() => { window.delayMedia = true; window.delayGet = true; void window.poll(); });
    await click('开启摄像头');
    await click('挂断');
    await page.evaluate(() => {
      window.delayMedia = window.delayGet = false;
      window.finishMedia();
      window.finishGet();
    });
    await closed();
    await click('呼叫');
    await page.evaluate(() => window.next({ status: 'connected' }));
    await click('开启摄像头');
    await page.evaluate(() => { window.networkError = true; return window.poll(); });
    await closed();
  });
  await t.test('等回复时保留输入，打断后可发下一句，优先播放后端语音', async () => {
    await page.evaluate(() => { window.networkError = false; return window.next({ status: 'idle', mine: false, callId: '' }); });
    await click('呼叫');
    await page.evaluate(() => {
      window.mockWav = true;
      return window.next({ status: 'connected', busy: true });
    });
    const sent = await count('say');
    await page.type('input', '先别急');
    await page.keyboard.press('Enter');
    assert.equal(await count('say'), sent);
    assert.equal(await page.$eval('input', node => node.value), '先别急');
    await page.evaluate(() => { window.room.busy = false; });
    await click('打断');
    await click('发送');
    assert.equal(await page.evaluate(() => window.wavStarted), 1);
    await click('打断');
    assert.equal(await page.evaluate(() => window.wavStopped), 1);
  });
  await t.test('离开面板后停止采集，晚到的合成语音不会播放', async () => {
    await page.evaluate(() => { window.delayVoice = true; });
    await click('开启麦克风');
    await send();
    await page.evaluate(() => {
      dispatchEvent(new Event('pagehide'));
      window.finishVoice();
    });
    await closed();
    assert.equal(await page.evaluate(() => window.wavStarted), 1);
  });
  await t.test('卸载释放设备且不会自动打开', async () => {
    await page.evaluate(() => window.next({ status: 'idle', mine: false, callId: '', busy: false }));
    await click('呼叫');
    await page.evaluate(() => window.next({ status: 'connected' }));
    await click('开启麦克风');
    await page.evaluate(() => window.dispose());
    await closed();
  });
  const samples = (volume, ticks) => page.evaluate(async (v, n) => {
    const end = window.sampleTicks + n, deadline = Date.now() + 3500;
    window.samples = v;
    while (window.sampleTicks < end && Date.now() < deadline) await new Promise(r => setTimeout(r, 10));
    if (window.sampleTicks < end) throw new Error('自动开麦时没有持续检测人声');
  }, volume, ticks);
  await t.test('朗读中忽略短促响声和低电平回声，持续插话立即停播，确认打断后提交完整录音一次', async () => {
    await page.reload();
    await mount();
    await click('呼叫');
    await page.evaluate(() => {
      window.mockWav = window.delayInterrupt = true;
      return window.next({ status: 'connected', lines: [{ id: 'a', who: 'fish', text: '正在说话' }] });
    });
    await click('开启麦克风');
    await samples(0.03, 9);
    await samples(0.18, 2);
    await samples(0.03, 9);
    await page.evaluate(() => { window.echo = true; });
    await samples(0.1, 9);
    await samples(0, 3);
    assert.deepEqual(await page.evaluate(() => [window.ducked, window.activeAudio.volume]), [true, 0.8]);
    await page.evaluate(() => { window.echo = false; });
    assert.equal(await count('interrupt'), 0);
    assert.equal(await count('say'), 0);
    const start = await page.evaluate(() => window.recordingId);
    await samples(0.18, 8);
    assert.equal(await count('interrupt'), 1);
    assert.equal(await page.evaluate(() => window.wavStopped), 1);
    await page.evaluate(() => { window.samples = 0; });
    await new Promise(r => setTimeout(r, 1000));
    assert.equal(await count('say'), 0);
    await page.evaluate(() => window.finishInterrupt());
    await page.waitForFunction(() => window.calls.some(op => op.audio), { timeout: 3500 });
    assert.equal(await page.evaluate(() => atob(window.calls.find(op => op.audio).audio.split(',')[1])), 'fake-' + start);
    assert.equal(await count('say'), 1);
    assert.equal(await count('interrupt'), 1);
    await click('挂断');
    await closed();
  });
  await t.test('跨分句持续说话也能打断，后续预取片段不自动续播', async () => {
    await page.reload();
    await mount();
    await click('呼叫');
    await page.evaluate(() => {
      window.mockWav = true;
      return window.next({ status: 'connected', lines: [{
        id: 'split', who: 'fish', text: '甲。乙。丙。', parts: ['甲。', '乙。', '丙。'],
      }] });
    });
    await click('开启麦克风');
    await samples(0.15, 2);
    await page.evaluate(() => { window.delayVoice = true; window.activeAudio.onended(); });
    await samples(0.15, 4);
    assert.equal(await count('interrupt'), 1);
    await page.evaluate(() => { window.samples = 0; window.finishVoice(); });
    await click('静音');
    assert.deepEqual(await page.evaluate(() => window.calls.filter(op => op.action === 'voice').map(op => op.index)), [0, 1, 2]);
    assert.deepEqual(await page.evaluate(() => [window.wavStarted, window.wavStopped]), [2, 1]);
    await click('挂断');
    await closed();
  });
  await t.test('等待回应或合成时可以插话，过期合成不播，静音撤回未提交的声音', async () => {
    await page.reload();
    await mount();
    await click('呼叫');
    await page.evaluate(() => {
      window.delayVoice = true;
      return window.next({ status: 'connected', busy: true });
    });
    await click('开启麦克风');
    await samples(0.15, 8);
    await page.evaluate(() => { window.samples = 0; });
    await page.waitForFunction(() => window.finishVoice, { timeout: 3500 });
    assert.equal(await count('interrupt'), 1);
    assert.equal(await count('say'), 1);
    await samples(0.15, 8);
    assert.equal(await count('interrupt'), 2);
    await page.evaluate(() => { window.finishVoice(); window.samples = 0; });
    await click('静音');
    await closed();
    await new Promise(r => setTimeout(r, 950));
    assert.equal(await count('say'), 1);
    assert.equal(await page.evaluate(() => window.spoken.length), 0);
    await click('挂断');
  });
  await t.test('真实 CallRoom 接收浏览器录音和单帧，角色答复可打断，关镜后撤回旧画面', async t => {
    const queue = [], audio = [], voices = [], sources=[];
    let rejectLight=false;
    const room = new CallRoom({
      name: () => '鲸鲸', vision: () => true, asr: () => true,
      transcribe: async bytes => { audio.push(bytes); return '窗外下雪了吗'; },
      voice: async text => { voices.push(text); return ''; },
      officialAsr:()=>({configured:true,dedicated:true,verified:true,ready:true}),
      prepareLight: async source => {
        sources.push(source);
        if (rejectLight) throw Error('离线');
        return {respond: async () => ({action:'reply',text:source==='deepseek'?'直连回复':'这句很快呀'}), close() {}};
      },
      enqueue: render => queue.push(render), close() {},
    });
    t.after(() => room.close());
    await page.reload();
    await page.exposeFunction('callBridge', op => room.invoke(op));
    await mount();
    const clientId = await page.evaluate(() => window.calls[0].clientId);
    const get = () => room.invoke({ action: 'get', clientId });
    const until = fn => page.waitForFunction(fn, { polling: 80, timeout: 12000 });
    await click('呼叫');
    await until(() => document.body.innerText.includes('正在呼叫'));
    const { callId } = await get();
    room.assistant({ action: 'accept', callId });
    await page.evaluate(() => window.poll());
    await click('开启摄像头');
    await until(() => document.querySelector('video').videoWidth > 0 && document.body.innerText.includes('看看现在'));
    assert.equal((await get()).camera, true);
    await click('开启麦克风');
    await page.evaluate(() => { window.samples = 0.15; });
    await until(() => document.body.innerText.includes('正在录音'));
    await page.evaluate(() => { window.samples = 0; });
    await until(() => document.body.innerText.includes('窗外下雪了吗'));
    assert.equal(audio.length, 1);
    assert.ok(audio[0].length > 100);
    const first = queue.at(-1)();
    assert.match(first.text, /窗外下雪了吗/);
    assert.equal(first.blobs[0].mime, 'image/jpeg');
    const { turn } = await get();
    room.assistant({ action: 'reply', callId, turn, text: '屋顶都白了呀' });
    await page.evaluate(() => window.poll());
    await until(() => window.spoken.length === 1);
    assert.deepEqual(voices, ['屋顶都白了呀']);
    assert.match(await page.evaluate(() => document.querySelector('.fcall-timing')?.innerText || ''), /普通.*字幕.*开口/);
    await click('打断');
    await until(() => [...document.querySelectorAll('button')].some(b => b.innerText === '打断' && b.disabled));
    assert.ok((await get()).turn > turn);
    assert.equal(await page.evaluate(() => window.stopped), 1);
    await page.evaluate(() => window.poll());
    assert.equal(await count('voice'), 1);
    assert.equal(await count('say'), 1);
    await click('静音');
    await click('看看现在');
    await until(() => document.body.innerText.includes('看看我现在的画面'));
    const previous = queue.at(-1), prior = await get();
    assert.ok(previous().blobs[0].bytes.length);
    await click('关闭摄像头');
    await until(() => [...document.querySelectorAll('button')].some(b => b.innerText === '开启摄像头' && !b.disabled));
    assert.equal((await get()).camera, false);
    assert.equal(previous(), null);
    assert.throws(() => room.assistant({ action: 'reply', callId, turn: prior.turn, text: '过时的画面' }));
    await closed();
    await send();
    await until(() => document.querySelector('.fcall-captions').innerText.includes('你好'));
    assert.equal(queue.at(-1)().blobs, undefined);
    const beforeBarge = await get(), interrupted = queue.at(-1);
    await click('开启麦克风');
    await samples(0.15, 8);
    await page.evaluate(() => { window.samples = 0; });
    await until(() => document.querySelector('.fcall-captions').innerText.includes('窗外下雪了吗'));
    assert.equal(interrupted(), null);
    assert.equal(audio.length, 2);
    assert.throws(() => room.assistant({ action: 'reply', callId, turn: beforeBarge.turn, text: '迟到的话' }));
    assert.equal((await get()).turn, beforeBarge.turn + 2);
    assert.match(queue.at(-1)().text, /窗外下雪了吗/);
    await click('静音');
    await click('打断');
    await until(() => [...document.querySelectorAll('button')].some(b => b.innerText === '发送' && !b.disabled));
    await click('轻度思考');
    await until(() => document.querySelector('.fcall-controls [aria-pressed="true"]')?.innerText === '轻度思考');
    const queuedBefore = queue.length;
    await send();
    // 此处未推进面板心跳，仍应收到即时字幕。
    await until(() => document.querySelector('.fcall-captions').innerText.includes('这句很快呀'));
    await until(() => /轻度.*字幕.*开口/.test(document.querySelector('.fcall-timing').innerText));
    assert.equal(queue.length, queuedBefore);
    assert.equal((await get()).light, true);
    await click('轻度思考');
    await until(() => !document.querySelector('.fcall-controls [aria-pressed="true"]'));
    assert.equal((await get()).light, false);
    await page.click('.fcall-asr summary');
    await click('DeepSeek 直连');
    assert.equal(await page.$eval('.fcall-asr-choices button:first-child',el=>el.getAttribute('aria-pressed')),'true');
    const directReady=()=>until(()=>document.querySelector('.fcall-controls [aria-pressed="true"]')?.hidden &&
      !document.querySelector('.fcall-light-sources button').disabled);
    await directReady();
    assert.equal(await page.$$eval('.fcall-controls button',buttons=>buttons.filter(b=>b.offsetWidth && b.innerText.includes('轻度')).length),0);
    assert.equal((await get()).lightSource,'deepseek');
    await send();
    await until(()=>document.querySelector('.fcall-captions').innerText.includes('直连回复'));
    assert.equal(queue.length,queuedBefore);
    await click('当前模型');
    await until(()=>[...document.querySelectorAll('.fcall-controls button')].some(b=>b.innerText==='轻度思考' && !b.disabled && b.offsetWidth));
    assert.equal((await get()).light,false);
    await click('轻度思考');
    await until(()=>!document.querySelector('.fcall-light-sources button').disabled);
    assert.equal((await get()).lightSource,'host');
    await click('DeepSeek 直连');
    await directReady();
    assert.equal((await get()).lightSource,'deepseek');
    await click('挂断');
    await page.evaluate(() => window.poll());
    assert.equal(room.active(), false);
    assert.equal(await page.evaluate(() => document.querySelector('.fcall-timing').innerText), '');
    // 保留偏好。呼入、呼出分别只启动一次，拒绝或失败不能让轮询反复请求。
    room.assistant({action:'invite'});
    await page.evaluate(()=>window.poll());
    await click('接听');
    await directReady();
    assert.equal((await get()).lightSource,'deepseek');
    await click('挂断');
    await page.evaluate(()=>window.poll());
    await click('呼叫');
    await until(()=>document.body.innerText.includes('正在呼叫'));
    assert.deepEqual(sources,['host','deepseek','host','deepseek','deepseek']);
    room.assistant({action:'accept',callId:(await get()).callId});
    await page.evaluate(()=>window.poll());
    await directReady();
    await page.evaluate(async()=>{await window.poll();await window.poll();});
    assert.equal((await get()).lightSource,'deepseek');
    assert.equal(sources.length,6);
    await click('挂断');
    await page.evaluate(()=>window.poll());
    rejectLight=true;
    room.assistant({action:'invite'});
    await page.evaluate(()=>window.poll());
    await click('接听');
    await until(()=>document.querySelector('.fcall-note').innerText.includes('直连未开启'));
    await page.evaluate(async()=>{await window.poll();await window.poll();});
    assert.equal(sources.length,7);
    assert.equal((await get()).light,false);
    await click('挂断');
    await page.evaluate(() => window.dispose());
  });
  assert.deepEqual(errors, []);
});

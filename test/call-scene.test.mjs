import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';

const executablePath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

// 使用实际交给宿主的单一脚本。所有网络请求在此进程内应答，不访问真实账号或设备。
test('通话场景在本机保存，错误导入不会覆盖原图或上传任何资源', { skip: !executablePath }, async t => {
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--enable-unsafe-swiftshader', '--mute-audio'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 850, height: 960 });
  const client = readFileSync(new URL('../src/webui/client.js', import.meta.url), 'utf8');
  await page.setRequestInterception(true);
  page.on('request', req => {
    if (req.url() === 'http://localhost/') return req.respond({ contentType: 'text/html', body:
      '<meta charset="utf-8"><style>body {margin:0;background:#eef4fa}</style><main></main>' });
    if (req.url() === 'http://localhost/client.js') return req.respond({ contentType: 'text/javascript', body: client });
    if (req.url() === 'http://localhost/api/webui/providers/world:desktop-pet/panels/pet/state') return req.respond({ status: 404 });
    if (/^(data|blob):/.test(req.url())) return req.continue();
    if (!req.url().endsWith('/favicon.ico')) requests.push(req.url());
    return req.respond({ status: 404 });
  });
  const ready = () => page.waitForSelector('.fcall-settings[aria-busy="false"]');
  const mount = async () => {
    await page.goto('http://localhost/');
    await page.evaluate(async () => {
      const panel = (await import('/client.js')).default.panels.call;
      const ctrl = new AbortController();
      window.abort = () => ctrl.abort();
      window.ops = [];
      const room = window.room = { rev: 1, turn: 1, name: '鲸鲸', lines: [], status: 'idle', callId: '' };
      await panel.mount({ root: document.querySelector('main'), own() {}, signal: ctrl.signal,
        interval(fn) { window.poll = fn; },
        async invoke(method, [op]) {
          window.ops.push(op.action);
          if (op.action === 'voice') return window.wav;
          if (op.action === 'interrupt') { room.turn++; room.rev++; }
          return structuredClone(room);
        } });
    });
    await ready();
  };
  const press = async label => {
    await page.evaluate(text => {
      const button = [...document.querySelectorAll('button')].find(b => b.innerText === text && b.offsetWidth && !b.disabled);
      if (!button) throw Error('未找到按钮 ' + text);
      button.click();
    }, label);
    await ready();
  };
  const upload = async (label, path) => {
    const field = await page.$('input[aria-label="' + label + '"]');
    await field.uploadFile(path);
    await ready();
  };
  const snapshot = async name => {
    if (process.env.COO_SCENE_SHOTS)
      await (await page.$('main')).screenshot({ path: join(process.env.COO_SCENE_SHOTS, name + '.png') });
  };
  const result = () => page.$eval('.fcall-result', el => el.textContent);
  const bg = () => page.$eval('.fcall-stage', el => el.style.getPropertyValue('--fcall-bg'));
  const temp = mkdtempSync(join(tmpdir(), 'scene-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const bad = join(temp, 'broken.png');
  writeFileSync(bad, 'not an image');
  await mount();
  assert.doesNotMatch(client, /MochiView|CompanionLive2D|\.model3\.json/);
  assert.equal(await page.$('.fcall-settings input[webkitdirectory]'), null);
  assert.equal(await page.$$eval('.fcall-settings input[type="file"]', a => a.length), 1);
  await snapshot('call-default');
  await page.setViewport({ width: 360, height: 440 });
  await press('场景与桌宠');
  await page.waitForFunction(() => {
    const entry = [...document.querySelectorAll('.fcall-settings button')].find(b => b.innerText === '导入图片');
    const r = entry?.getBoundingClientRect();
    return r?.width > 0 && r.top >= 0 && r.bottom <= innerHeight;
  }, {timeout:2000});
  await page.waitForFunction(() => document.querySelector('.fcall-files').textContent.includes('默认头像'));
  assert.equal(await page.$('.fcall-stage iframe'), null);
  assert.deepEqual(await page.evaluate(() => window.ops), ['get']);
  await page.setViewport({ width: 850, height: 960 });
  await snapshot('call-entry');
  await press('雪夜窗边');
  const snowy = () => page.$eval('.fcall-stage', el => el.classList.contains('winter') &&
    getComputedStyle(el).backgroundImage.includes('data:image/webp;base64,'));
  assert.equal(await snowy(), true);
  await mount();
  assert.equal(await snowy(), true);
  // 旧版深海蓝设置应自动显示新内置场景。
  await page.evaluate(() => new Promise((resolve, reject) => {
    const db = indexedDB.open('private-companion.call.world:companion', 1);
    db.onerror = () => reject(db.error);
    db.onsuccess = () => {
      const tx = db.result.transaction('scene', 'readwrite');
      tx.objectStore('scene').put({place:'blue'}, 'settings');
      tx.oncomplete = () => { db.result.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }));
  await mount();
  assert.equal(await snowy(), true);
  await press('场景与桌宠');
  await upload('导入图片', fileURLToPath(new URL('../assets/call-dusk.webp', import.meta.url)));
  assert.equal(await snowy(), false);
  assert.equal(await result(), '');
  assert.match(await bg(), /blob:/);
  const old = await bg();
  await upload('导入图片', bad);
  assert.match(await result(), /失败/);
  assert.equal(await bg(), old);
  await mount();
  assert.match(await bg(), /blob:/);
  await press('场景与桌宠');
  await press('移除图片');
  assert.equal(await bg(), '');
  assert.equal(await page.$('.fcall-stage iframe'), null);
  assert.deepEqual(await page.evaluate(() => window.ops), ['get']);
  await page.evaluate(() => window.abort());
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
});

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';

const browserPath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

test('生活面板中的表达学习与自拍相册', { skip: !browserPath }, async t => {
  const browser = await puppeteer.launch({ executablePath: browserPath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 320, height: 760 });
  await page.evaluate(async source => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const life = (await import(url)).default.panels.life;
    URL.revokeObjectURL(url);
    window.calls = [];
    const at = '2026-11-01T01:02:00Z';
    window.expressions = { enabled: true, items: [
      { id: 'phrase', title: '句尾的「好耶」', context: '分享好消息', advice: '偶尔用「好耶」收尾。',
        examples: ['<img src=x>好耶'], count: 3, source: '桌宠私聊', status: 'pending' },
    ] };
    window.selfies = { enabled: true, ready: true, reason: '', items: [
      { id: 'one', at, caption: '第一张 <img src=x>', status: 'pending', dueAt: '2026-11-05T14:02:00Z' },
      { id: 'two', at, caption: '第二张', status: 'saved' },
      { id: 'three', at, caption: '第三张', status: 'uncertain' },
      { id: 'four', at, caption: '第四张', status: 'failed' },
      { id: 'five', at, caption: '第五张', status: 'sent' },
    ] };
    window.waitFor = '';
    await life.mount({ root: document.body, own() {}, interval() {}, async invoke(method, args = []) {
      window.calls.push([method, ...args]);
      if (method === window.waitFor) {
        window.waitFor = '';
        await new Promise(resolve => { window.release = resolve; });
      }
      if (method === 'dashboard') return { name: '鲸鲸', now: { date: '2026-11-01', weekday: '周日', time: '10:00', activity: '读书', energy: 60 },
        counts: {}, memory: {}, relationship: {} };
      if (method === 'expressions' || method === 'selfies') return structuredClone(window[method]);
      if (method === 'expressionScan') return 2;
      if (method === 'expressionUpdate') {
        window.expressions.items[0].status = args[0].action === 'disable' ? 'disabled' : 'active';
        return true;
      }
      if (method === 'selfieImage') {
        if (args[0] === 'three') return 'https://invalid.example/test';
        return document.createElement('canvas').toDataURL();
      }
      if (method === 'selfieUpdate') {
        if (args[0].action === 'cancel') window.selfies.items[0].status = 'saved';
        if (args[0].action === 'delete') window.selfies.items = window.selfies.items.filter(p => p.id !== args[0].id);
        return true;
      }
      throw new Error('意外请求 ' + method);
    } });
  }, readFileSync(new URL('../src/webui/life.js', import.meta.url), 'utf8'));

  const click = async (target, index = 0) => assert.ok(await page.evaluate((name, at) => {
    const button = [...document.querySelectorAll('button, summary')].filter(node =>
      node.innerText.includes(name) && node.offsetWidth && !node.disabled)[at];
    button?.click();
    return !!button;
  }, target, index), '缺少可点击的控件 ' + target);
  const text = () => page.evaluate(() => document.body.innerText);
  const calls = method => page.evaluate(key => window.calls.filter(([name]) => name === key), method);
  const fits = async () => assert.ok(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth
    && [...document.querySelectorAll('nav button')].every(b => b.scrollWidth <= b.clientWidth)));
  await t.test('例句按需展开，手动查找、采纳、停用和恢复对应的表达', async () => {
    assert.deepEqual(await page.evaluate(() => window.calls), [['dashboard']]);
    await click('表达');
    assert.deepEqual(await calls('expressionScan'), []);
    assert.match(await text(), /偶尔用「好耶」收尾/);
    assert.match(await text(), /分享好消息/);
    assert.match(await text(), /桌宠私聊/);
    assert.doesNotMatch(await text(), /<img src=x>/);
    await click('例句');
    assert.match(await text(), /<img src=x>好耶/);
    assert.equal(await page.$('img'), null);
    await fits();
    await click('查找新习惯');
    assert.match(await text(), /新增 2 条/);
    await click('采纳');
    await click('停用');
    await click('恢复');
    assert.match(await text(), /已采纳/);
    assert.deepEqual(await calls('expressionUpdate'), ['adopt', 'disable', 'restore'].map(action =>
      ['expressionUpdate', { id: 'phrase', action }]));
  });
  await t.test('相册只取点开的图片，快速切换不会覆盖当前图，不加载外链', async () => {
    await click('相册');
    assert.deepEqual(await calls('selfieImage'), []);
    assert.equal(await page.$('img'), null);
    for (const status of ['已保存', '待分享', '已分享', '分享失败', '结果未知']) assert.ok((await text()).includes(status), status);
    await fits();
    await page.evaluate(() => { window.waitFor = 'selfieImage'; });
    await click('看照片');
    await click('看照片');
    await page.evaluate(() => window.release());
    assert.deepEqual(await calls('selfieImage'), [['selfieImage', 'one'], ['selfieImage', 'two']]);
    assert.deepEqual(await page.$$eval('img', nodes => nodes.map(node => node.alt)), ['第二张']);
    await click('收起');
    await click('看照片', 2);
    assert.equal(await page.$('img'), null);
    assert.match(await text(), /无法显示/);
  });
  await t.test('取消分享后仍保留照片，删除本地照片需要二次确认', async () => {
    await click('删除');
    const pendingPrompt = await text();
    await click('保留');
    await click('取消分享');
    assert.match(await text(), /第一张/);
    assert.doesNotMatch(await text(), /待分享|取消分享/);
    await click('删除');
    await click('保留');
    assert.deepEqual(await calls('selfieUpdate'), [['selfieUpdate', { id: 'one', action: 'cancel' }]]);
    await click('删除');
    await click('确认删除');
    assert.doesNotMatch(await text(), /第一张/);
    assert.deepEqual((await calls('selfieUpdate')).at(-1), ['selfieUpdate', { id: 'one', action: 'delete' }]);
    assert.match(pendingPrompt, /同时取消/);
  });
  await t.test('迟到的刷新结果不覆盖其他面板，停用或无数据时有引导', async () => {
    await page.setViewport({ width: 930, height: 760 });
    await page.evaluate(() => {
      window.waitFor = 'selfies';
      window.expressions.enabled = false;
      window.selfies = { enabled: true, ready: false, reason: '缺少角色参考图', items: [] };
    });
    await click('刷新');
    await click('表达');
    await page.evaluate(() => window.release());
    assert.match(await text(), /表达与自拍/);
    assert.doesNotMatch(await text(), /缺少角色参考图/);
    await fits();
    await click('相册');
    assert.match(await text(), /缺少角色参考图/);
    assert.match(await text(), /还没有照片/);
    await fits();
  });
  await t.test('切走再切回等写入完成再读，宿主不支持时显示原因', async () => {
    await page.evaluate(() => {
      window.expressions.enabled = true;
      window.waitFor = 'expressionUpdate';
    });
    await click('表达');
    const before = (await calls('expressions')).length;
    await click('停用');
    await click('相册');
    await click('表达');
    assert.equal((await calls('expressions')).length, before);
    await page.evaluate(() => window.release());
    assert.match(await text(), /已停用/);
    await page.evaluate(() => { window.expressions.reason = '当前宿主不支持读取私聊'; });
    await click('刷新');
    assert.match(await text(), /当前宿主不支持读取私聊/);
    await page.evaluate(() => {
      delete window.expressions.reason;
      window.expressions.notice = '当前宿主不支持逐轮提示';
    });
    await click('刷新');
    assert.match(await text(), /当前宿主不支持逐轮提示/);
    assert.match(await text(), /查找新习惯/);
  });
  assert.deepEqual(errors, []);
});

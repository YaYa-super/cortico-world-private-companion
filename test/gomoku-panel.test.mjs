import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';
import { ChessTables } from '../src/chess.ts';
import { GomokuRoom } from '../src/gomoku.ts';

const executablePath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

test('棋室里的五子棋可实战，邀请、代下、聊天、胜线与重开在手机和桌面均可操作', { skip: !executablePath }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'coo-gomoku-ui-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const room = new GomokuRoom(dir);
  const tables = new ChessTables(dir);
  const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--disable-background-networking'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', r => r.url().startsWith('http') ? r.abort() : r.continue());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let enabled = true;
  await page.exposeFunction('proxy', (method, args) => {
    const invoke = (key, payload) => {
      const state = (key === 'gomoku' ? room : tables).invoke(key, payload);
      return state && { ...state, kind: state.kind ?? 'gomoku', name: '鲸鲸', modelEnabled: enabled };
    };
    if (method !== 'tables') return invoke(method, args);
    return Object.fromEntries(['chess', 'xiangqi', 'gomoku'].map(kind => [
      kind, invoke(kind === 'gomoku' ? 'gomoku' : 'chess', [{ action: 'get', kind, rev: args[0][kind] }]),
    ]));
  });
  const source = readFileSync(new URL('../src/webui/chess.js', import.meta.url), 'utf8');
  // 手动推进轮询时间，不让测试等待真实的页面定时器。
  await page.evaluate(() => {
    const now = Date.now;
    window.clock = 0;
    Date.now = () => now() + window.clock;
  });
  const poll = () => page.evaluate(() => { window.clock += 16000; return window.poll(); });
  const mount = () => page.evaluate(async src => {
    window.disposer?.dispose();
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const panel = (await import(url)).default.panels.chess;
    URL.revokeObjectURL(url);
    await panel.mount({
      root: document.body, invoke: window.proxy, interval(fn) { window.poll = fn; },
      own(disposer) { window.disposer = disposer; },
    });
  }, source);
  const click = async label => {
    assert.ok(await page.evaluate(name => {
      const b = [...document.querySelectorAll('button')].find(b => b.innerText.trim() === name && b.offsetWidth && !b.disabled);
      b?.click();
      return !!b;
    }, label), '未找到按钮 ' + label);
    await page.waitForFunction(() => !document.querySelector('[aria-busy=true]'));
  };
  const text = () => page.evaluate(() => document.body.innerText);
  const hard = () => page.$eval('.cc-hard[role=switch]', b => b.getAttribute('aria-checked') === 'true');
  const fits = async width => {
    await page.setViewport({ width, height: 800 });
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth));
  };
  room.assistant({ action: 'invite', text: '<img src=x>来一局？' });
  await mount();
  await fits(320);
  assert.match(await text(), /来一局/);
  assert.equal(await page.$('img[src=x]'), null);
  assert.equal(await page.$$eval('[data-at]', cells => cells.length), 225);
  assert.equal(await page.$('.cc-meters,.cc-material,.cc-elapsed,.cc-reward'), null);
  assert.equal(await hard(), false);
  await click('困难模式');
  await click('执白');
  await click('接受邀请');
  assert.equal(room.snapshot().hard, true);
  await mount();
  assert.equal(await hard(), true);
  await click('困难模式');
  assert.equal(room.snapshot().hard, false);
  assert.equal(room.snapshot().turn, 'assistant');
  assert.equal(room.snapshot().moves.length, 0);
  await click('电脑代下一手');
  assert.match(await text(), /电脑.*H8/);
  assert.equal(room.snapshot().moves[0].by, 'computer');
  await page.click('[data-at="G7"]');
  await page.waitForFunction(() => !document.querySelector('[aria-busy=true]'));
  const { id, moves } = room.snapshot();
  assert.equal(moves[1].at, 'G7');
  assert.match(await text(), /电脑代下 1 手/);
  room.assistant({ action: 'move', gameId: id, ply: 2, at: 'G8', text: '<script>bad</script>到你了' });
  await poll();
  await page.waitForFunction(() => document.body.innerText.includes('到你了'));
  assert.equal(await page.$eval('.cc-speech', el => el.textContent), '<script>bad</script>到你了');
  assert.equal(await page.$('script'), null);
  await page.type('textarea', 'hi');
  await click('发送');
  assert.equal(room.snapshot().chat.at(-1).text, 'hi');
  await fits(1060);
  await click('申请悔棋');
  assert.deepEqual(room.snapshot().moves, [{ by: 'computer', at: 'H8' }]);
  assert.doesNotMatch(await page.$eval('.cc-speech', el => el.textContent), /到你了/);
  await click('退出棋局');
  await click('确认退出');
  assert.equal(room.snapshot().status, 'idle');
  assert.equal(await hard(), false);
  await click('执黑');
  await click('开始对局');
  for (let i = 1; i <= 5; i++) {
    await page.click('[data-at="A' + i + '"]');
    await page.waitForFunction(() => !document.querySelector('[aria-busy=true]'));
    if (i === 5) break;
    const { id, moves } = room.snapshot();
    room.assistant({ action: 'move', gameId: id, ply: moves.length, at: 'L' + i });
    await mount();
  }
  assert.equal(await page.$$eval('.gm-win', cells => cells.length), 5);
  assert.match(await text(), /你赢/);
  await click('申请悔棋');
  assert.equal(await page.$('.gm-win'), null);
  assert.equal(room.snapshot().moves.length, 8);
  await click('困难模式');
  assert.equal(room.snapshot().hard, true);
  await page.click('[data-at="A5"]');
  await page.waitForSelector('.gm-win');
  assert.equal(await hard(), false, '重开可单独选择，不继承上一盘难度');
  await click('再来一局');
  assert.equal(room.snapshot().hard, false);
  assert.equal(room.snapshot().moves.length, 0);
  await t.test('长聊天只在消息区滚动，桌面和窄屏都不推走输入框', async () => {
    const sizes = [1060, 758, 640, 320];
    const layout = () => page.evaluate(() => {
      const chat = document.querySelector('.cc-log');
      return {
        height: document.querySelector('.cc-wrap').offsetHeight,
        composer: document.querySelector('.cc-compose').offsetTop,
        scrollable: chat.scrollHeight > chat.clientHeight && chat.clientHeight >= 100,
        bottom: chat.scrollHeight - chat.scrollTop - chat.clientHeight,
      };
    });
    const before = [];
    for (const width of sizes) {
      await fits(width);
      before.push((await layout()).height);
    }
    const gameId = room.snapshot().id;
    for (let i = 0; i < 40; i++) {
      room.assistant({ action: 'chat', gameId, text: i + ' 棋局消息\n' + '棋'.repeat(120) + 'X'.repeat(110) });
    }
    const after = [];
    for (const width of sizes) {
      await fits(width);
      await mount();
      after.push(await layout());
    }
    assert.deepEqual(after.map(x => x.height), before);
    for (const item of after) assert.ok(item.scrollable && Math.abs(item.bottom) < 2, JSON.stringify(item));
    const readFrom = await page.$eval('.cc-log', chat => {
      chat.scrollTop -= 800;
      return chat.lastChild.getBoundingClientRect().top;
    });
    room.assistant({ action: 'chat', gameId, text: '这步不错' });
    await poll();
    assert.match(await text(), /这步不错/);
    const current = await page.$eval('.cc-log', chat => chat.lastChild.previousSibling.getBoundingClientRect().top);
    assert.ok(Math.abs(current - readFrom) < 2, '上翻时，收到新消息要保留阅读位置');
    await page.type('textarea', 'ok');
    await click('发送');
    const sent = await layout();
    assert.ok(Math.abs(sent.bottom) < 2);
    assert.equal(sent.composer, after.at(-1).composer);
  });
  await click('认输');
  await click('确认认输');
  assert.equal(room.snapshot().reason, '认输');
  assert.equal(room.snapshot().winner, 'assistant');
  await click('困难模式');
  await click('再来一局');
  assert.equal(room.snapshot().hard, true);
  enabled = false;
  await mount();
  assert.match(await text(), /本地练习/);
  assert.equal(await page.$eval('.cc-hard', n => n.offsetWidth), 0);
  await fits(320);
  assert.deepEqual(errors, []);
});

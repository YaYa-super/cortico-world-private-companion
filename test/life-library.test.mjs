import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';

const browserPath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

test('生活面板在独立浏览器里管理作品和纪念日', { skip: !browserPath }, async t => {
  const browser = await puppeteer.launch({ executablePath: browserPath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 360, height: 760 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.evaluate(async source => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const life = (await import(url)).default.panels.life;
    URL.revokeObjectURL(url);
    window.calls = [];
    const at = '2026-11-01T01:02:00Z';
    const work = { id: 'book1', title: '海边的信', chapterCount: 2, updatedAt: at, progress: '明天写回信',
      status: 'writing', chapters: [
        { title: '启程', drafts: [{ at, text: '开篇' }] },
        { title: '归来', drafts: [{ at, text: '第一稿' }, { at, text: '<img src=x>海边见' }] },
      ] };
    const anniversaries = [
      { id: 'day1', date: '2025-09-26', title: '<b>第一次见面', ignored: false },
      { id: 'day2', date: '2025-09-27', title: '约好见面', ignored: false },
    ];
    await life.mount({ root: document.body, own() {}, interval() {}, async invoke(method, args = []) {
      window.calls.push([method, ...args]);
      if (method === 'dashboard') return { now: { date: '2026-11-01', time: '10:00', energy: 30 },
        counts: {}, memory: {}, relationship: {}, sleepDebtMinutes: 92 };
      if (method === 'works') return [{ ...work, chapters: undefined },
        { id: 'book2', title: '山上的树', chapterCount: 2, updatedAt: at, status: 'paused' }];
      if (method === 'work' && args[0] === work.id) return work;
      if (method === 'work' && args[0] === 'book2') return { title: '山上的树', chapters: [
        { title: '种子', drafts: [{ at: '2026-11-02T14:05:00Z', text: '补写开头' }] },
        { title: '发芽', drafts: [{ at, text: '原结尾' }] }] };
      if (method === 'anniversaries') return structuredClone(anniversaries);
      if (method === 'anniversaryUpdate') {
        const patch = args[0];
        const day = anniversaries.find(d => d.id === patch.id);
        if (patch.action === 'edit') Object.assign(day, { title: patch.title, date: patch.date });
        else if (patch.action === 'merge') anniversaries.splice(anniversaries.indexOf(day), 1);
        else day.ignored = patch.action === 'ignore';
        return true;
      }
      throw new Error('意外的面板请求 ' + method);
    } });
  }, readFileSync(new URL('../src/webui/life.js', import.meta.url), 'utf8'));

  const click = async name => assert.ok(await page.evaluate(label => {
    const button = [...document.querySelectorAll('button')].find(b => b.innerText === label && b.offsetWidth > 0);
    button?.click();
    return !!button;
  }, name), '缺少可见按钮 ' + name);
  const view = () => page.evaluate(() => document.body.innerText);
  const narrow = async () => assert.ok(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth));
  await t.test('少睡分钟可读，进入书架前不取作品或纪念日', async () => {
    assert.deepEqual(await page.evaluate(() => window.calls), [['dashboard']]);
    assert.match(await view(), /1 小时 32 分钟/);
  });
  await t.test('书架默认打开最新稿，可切换章节和历史稿，正文是纯文本', async () => {
    await click('书架');
    assert.match(await view(), /海边的信/);
    assert.match(await view(), /明天写回信/);
    assert.match(await view(), /<img src=x>海边见/);
    assert.equal(await page.$('img'), null);
    await narrow();
    await page.select('[aria-label="稿次"]', '0');
    assert.match(await view(), /第一稿/);
    assert.doesNotMatch(await view(), /海边见/);
    await page.select('[aria-label="章节"]', '0');
    assert.match(await view(), /开篇/);
  });
  await t.test('只读选中的手稿，旧章节被修订后先展示最近的一稿', async () => {
    assert.deepEqual(await page.evaluate(() => window.calls.filter(([key]) => key === 'work')), [['work', 'book1']]);
    await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.innerText.includes('山上的树')).click());
    assert.match(await view(), /补写开头/);
    assert.doesNotMatch(await view(), /开篇|原结尾/);
    assert.deepEqual(await page.evaluate(() => window.calls.at(-1)), ['work', 'book2']);
  });
  await t.test('纪念日只编辑所选项，可以忽略、恢复，再明确选择合并对象', async () => {
    await click('纪念日');
    assert.match(await view(), /<b>第一次见面/);
    await click('修正');
    await page.evaluate(() => {
      document.querySelector('[aria-label="纪念日名称"]').value = '初见';
      document.querySelector('[aria-label="纪念日日期"]').value = '2025-09-25';
    });
    await narrow();
    await click('保存');
    assert.match(await view(), /初见/);
    await click('忽略');
    await click('恢复');
    await click('合并');
    await page.select('[aria-label="保留的纪念日"]', 'day2');
    await click('确认合并');
    assert.doesNotMatch(await view(), /初见/);
    assert.match(await view(), /约好见面/);
    assert.deepEqual(await page.evaluate(() => window.calls.filter(([key]) => key === 'anniversaryUpdate').map(([, op]) => op)), [
      { id: 'day1', action: 'edit', title: '初见', date: '2025-09-25' },
      { id: 'day1', action: 'ignore' }, { id: 'day1', action: 'restore' },
      { id: 'day1', action: 'merge', targetId: 'day2' },
    ]);
  });
  assert.deepEqual(errors, []);
});

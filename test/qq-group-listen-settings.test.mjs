import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';
import { COMPANION_CONFIG_GROUPS, COMPANION_DEFAULTS, parseQqGroupListenIds,
  parseQqGroupListenQuietHours, validateQqGroupListenSettings } from '../src/config.ts';

test('旁听默认关闭，所有参数只放在正式 QQ 设置中', () => {
  const listen = Object.entries(COMPANION_DEFAULTS).filter(([key]) => key.startsWith('qqGroupListen'));
  assert.deepEqual(Object.fromEntries(listen), { qqGroupListenEnabled: false, qqGroupListenIds: '',
    qqGroupListenCooldownMinutes: 5, qqGroupListenDailyLimit: 15, qqGroupListenQuietHours: '' });
  for (const [key] of listen) {
    const groups = COMPANION_CONFIG_GROUPS.filter(g => Object.hasOwn(g.schema.properties, 'worlds.companion.' + key));
    assert.deepEqual(groups.map(g => g.id), ['world:companion:qq']);
  }
});

test('旁听仅接受明确群号，非法范围和错误时段整组拒绝，允许部分更新', () => {
  assert.deepEqual(parseQqGroupListenIds(' '), []);
  assert.deepEqual(parseQqGroupListenIds(' 123, 345， 123\n678 '), ['123', '345', '678']);
  assert.equal(parseQqGroupListenQuietHours('  '), undefined);
  assert.deepEqual(parseQqGroupListenQuietHours('23:00 - 07:00'), ['23:00', '07:00']);
  for (const value of ['*', '123, *', 'group:123', '001', '0', 123, null, Array(51).fill('123').join(' ')]) {
    assert.equal(parseQqGroupListenIds(value), null);
    assert.ok(validateQqGroupListenSettings({ qqGroupListenIds: value }));
  }
  for (const value of ['23:00', '24:00-07:00', '23:00-08:60', null]) {
    assert.equal(parseQqGroupListenQuietHours(value), null);
    assert.ok(validateQqGroupListenSettings({ qqGroupListenQuietHours: value }));
  }
  assert.equal(validateQqGroupListenSettings({ ...COMPANION_DEFAULTS }), '');
  assert.equal(validateQqGroupListenSettings({ qqGroupListenDailyLimit: 1, qqGroupListenCooldownMinutes: 1440 }), '');
  for (const patch of [{ qqGroupListenEnabled: 'true' }, { qqGroupListenDailyLimit: 0 },
    { qqGroupListenCooldownMinutes: 1441 }, { qqGroupListenDailyLimit: 101 }, { qqGroupListenCooldownMinutes: 1.5 }]) {
    assert.ok(validateQqGroupListenSettings(patch));
  }
});

const executablePath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

test('QQ 设置折叠展示旁听频率，编辑群号需手动保存，拒绝通配符', { skip: !executablePath }, async t => {
  const browser = await puppeteer.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 320, height: 760 });
  const group = COMPANION_CONFIG_GROUPS.find(g => g.id === 'world:companion:qq');
  const fields = Object.entries(group.schema.properties).map(([path, schema]) => {
    const key = path.split('.').pop();
    return { path, key, group: group.id, schema, value: COMPANION_DEFAULTS[key] };
  });
  await page.evaluate(async (source, fields) => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const settings = (await import(url)).default.panels.settings;
    URL.revokeObjectURL(url);
    window.saved = [];
    await settings.mount({ root: document.body, signal: new AbortController().signal, guardLeave() {}, async refresh() {},
      async invoke(method, args) {
        if (method === 'fields') return fields;
        if (method === 'tinyAsr') return { ready:true, downloading:false, progress:6 };
        if (method === 'save') return window.saved.push(args[0]);
        throw new Error('意外调用 ' + method);
      } });
    [...document.querySelectorAll('.fs-nav button')].find(b => b.innerText === 'QQ').click();
  }, readFileSync(new URL('../src/webui/settings.js', import.meta.url), 'utf8'), fields);
  assert.deepEqual(await page.$$eval('#fs-qqAsr option',opts=>opts.map(o=>o.value)),
    ['deepseek','tiny-auto','tiny-zh','tiny-ja','tiny-en']);
  assert.equal(await page.$eval('#fs-qqImageDirectory',node=>node.value),'');
  assert.match(await page.$eval('.fs-body',body=>body.innerText),/已安装/);
  assert.equal(await page.$eval('.fs-advanced', d => d.open), false);
  await page.click('.fs-advanced summary');
  assert.equal(await page.$eval('#fs-qqGroupListenDailyLimit', e => e.value), '15');
  assert.ok(await page.$eval('.fs-body', body => body.scrollWidth <= body.clientWidth));
  const fillIds = value => page.$eval('#fs-qqGroupListenIds', (input, text) => {
    input.value = text;
    input.dispatchEvent(new Event('input'));
  }, value);
  await fillIds('*');
  assert.match(await page.$eval('.fs-note', e => e.innerText), /不支持/);
  await fillIds('123\n456');
  await page.click('#fs-qqGroupListenEnabled');
  await new Promise(resolve => setTimeout(resolve, 800));
  assert.deepEqual(await page.evaluate(() => window.saved), []);
  await page.click('.fs-foot .primary');
  assert.deepEqual(await page.evaluate(() => window.saved), [[{ group: group.id, values: {
    'worlds.companion.qqGroupListenIds': '123\n456', 'worlds.companion.qqGroupListenEnabled': true,
  } }]]);
});

test('QQ 消息页按群显示判断和插话次数，关闭后收起，不混入今日主动', { skip: !executablePath }, async t => {
  const browser = await puppeteer.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 320, height: 760 });
  const result = await page.evaluate(async source => {
    const url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}));
    const qq = (await import(url)).default.panels.qq;
    URL.revokeObjectURL(url);
    let refresh;
    const data = { status:{ state:'online', selfId:'111' }, listening:[
      {group:'1234',sent:1,checks:3,limit:15,receiving:true},
      {group:'5678',sent:0,checks:1,limit:15,receiving:false},
    ]};
    await qq.mount({root:document.body, invoke:async () => data, interval:run => { refresh = run; }});
    const summary = [...document.querySelectorAll('summary')].find(el => el.textContent.includes('群聊旁听'));
    summary.click();
    const details = summary.closest('details');
    const text = details.innerText;
    const width = document.documentElement.scrollWidth;
    data.listening = [];
    await refresh();
    return {text, width, hidden:details.hidden};
  },readFileSync(new URL('../src/webui/qq.js',import.meta.url),'utf8'));
  assert.match(result.text,/今日插话 1 次/);
  assert.match(result.text,/插话 1\/15 · 判断 3\/60/);
  assert.match(result.text,/未接收/);
  assert.doesNotMatch(result.text,/今日主动/);
  assert.equal(result.hidden,true);
  assert.ok(result.width <= 320);
});

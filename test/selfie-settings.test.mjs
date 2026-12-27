import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';
import { COMPANION_CONFIG_GROUPS, COMPANION_DEFAULTS } from '../src/config.ts';

const browserPath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

test('表达与自拍设置单独保存密钥', { skip: !browserPath }, async t => {
  const browser = await puppeteer.launch({ executablePath: browserPath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 320, height: 760 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const fields = COMPANION_CONFIG_GROUPS.flatMap(group => Object.entries(group.schema.properties).map(([path, schema]) => {
    const key = path.split('.').pop();
    return { path, key, group: group.id, schema, value: key === 'selfieBaseUrl' ? 'https://a.invalid/v1' : COMPANION_DEFAULTS[key] };
  }));
  await page.evaluate(async (source, fields) => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const settings = (await import(url)).default.panels.settings;
    URL.revokeObjectURL(url);
    window.calls = [];
    let configured = true;
    await settings.mount({ root: document.body, signal: new AbortController().signal, guardLeave() {}, async refresh() {},
      async invoke(method, args = []) {
        window.calls.push([method, ...args]);
        if (method === 'fields') return fields;
        if (method === 'save') {
          if (args[0].some(g => 'worlds.companion.selfieBaseUrl' in g.values)) configured = false;
          return { saved: 1 };
        }
        if (method === 'selfieKey') {
          if (args[0]?.key === 'reject-test') throw new Error('reject-test');
          if (args[0]) configured = !!args[0].key;
          return { configured };
        }
        throw new Error('意外调用 ' + method);
      } });
  }, readFileSync(new URL('../src/webui/settings.js', import.meta.url), 'utf8'), fields);
  const click = async label => assert.ok(await page.evaluate(label => {
    const b = [...document.querySelectorAll('button')].find(n => n.innerText === label && !n.disabled);
    b?.click();
    return !!b;
  }, label), '缺少可用按钮 ' + label);
  const fill = (selector, value) => page.evaluate((selector, value) => {
    const input = document.querySelector(selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.blur();
  }, selector, value);
  const secret = 'input[type=password]';
  const writes = () => page.evaluate(() => window.calls.filter(([method, args]) => method === 'selfieKey' && args));
  const text = () => page.evaluate(() => document.body.innerText);
  assert.deepEqual(await page.evaluate(() => window.calls), [['fields']]);
  await click('表达与自拍');
  for (const key of ['expressionLearningEnabled', 'companionOwnerQq', 'selfieEnabled', 'selfieShareEnabled',
    'selfieBaseUrl', 'selfieModel', 'selfieReferencePath', 'selfieOutfit', 'selfieDailyLimit', 'selfiePreviewEnabled']) assert.ok(await page.$('#fs-' + key), key);
  assert.match(await text(), /已配置/);
  assert.equal(await page.$eval(secret, input => input.value), '');
  assert.ok(await page.evaluate(() => document.querySelector('.fs-body').scrollWidth <= document.querySelector('.fs-body').clientWidth));
  await fill(secret, 'local-test');
  await click('记忆');
  await click('表达与自拍');
  assert.equal(await page.$eval(secret, input => input.value), '');
  assert.deepEqual(await writes(), []);
  await fill(secret, 'local-test');
  await fill('#fs-selfieModel', 'test-model');
  await click('保存修改');
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(window.calls)), /local-test/);
  await click('保存密钥');
  assert.deepEqual(await writes(), [['selfieKey', { key: 'local-test', baseUrl: 'https://a.invalid/v1' }]]);
  assert.equal(await page.$eval(secret, input => input.value), '');
  await fill(secret, 'discard-test');
  await fill('#fs-selfieBaseUrl', 'https://b.invalid/v1');
  assert.equal(await page.$eval(secret, input => input.value), '');
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.innerText === '保存密钥').disabled));
  await click('保存修改');
  assert.match(await text(), /重新设置密钥/);
  await fill(secret, 'reject-test');
  await click('保存密钥');
  assert.doesNotMatch(await text(), /reject-test/);
  await fill(secret, 'new-test');
  await click('保存密钥');
  assert.deepEqual((await writes()).at(-1), ['selfieKey', { key: 'new-test', baseUrl: 'https://b.invalid/v1' }]);
  await click('清除密钥');
  assert.deepEqual((await writes()).at(-1), ['selfieKey', { clear: true }]);
  assert.match(await text(), /未配置|已清除/);
  await fill('.fs-search', '密钥');
  assert.ok(await page.$(secret));
  assert.deepEqual(errors, []);
});

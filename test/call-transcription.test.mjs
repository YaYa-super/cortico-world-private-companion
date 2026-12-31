import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';

const executablePath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

test('通话转写选择只保留模式，凭据单独提交，切换、折叠和锁定不留密钥', { skip:!executablePath }, async t => {
  const source = readFileSync(new URL('../src/webui/call-transcription.js',import.meta.url),'utf8');
  const sheet = readFileSync(new URL('../src/webui/call.js',import.meta.url),'utf8').split('const CSS = `')[1].split('`;')[0];
  const browser = await puppeteer.launch({executablePath,headless:true});
  t.after(() => browser.close());
  const page=await browser.newPage();
  await page.setViewport({width:300,height:700});
  await page.setRequestInterception(true);
  page.on('request',req=>req.respond({contentType:'text/html',body:'<html><main class="fcall"><form></form><aside></aside></main></html>'}));
  async function setup(origin='http://localhost', initial) {
    await page.goto(origin);
    await page.addStyleTag({content:sheet});
    await page.addScriptTag({content:source});
    await page.evaluate(choice => {
      window.ops=[];
      window.memo = new Map([['call-asr',choice]]);
      window.room={asr:true};
      const privacy=document.querySelector('aside');
      const el=(tag,cls,text)=>{
        const node=document.createElement(tag);
        if(cls) node.className=cls;
        if(text) node.textContent=text;
        return node;
      };
      const ctx={memo, async invoke(method,args){
        ops.push([method,args]);
        if (window.fail) throw Error('error:' + args[0].key);
        return window.result || {configured:true,ready:true,dedicated:true,verified:true};
      }};
      window.ctrl=mountCallTranscription({ctx,el,win:window,privacy,onChange(result){
        if (result) room.officialAsr=result;
        ctrl.update(room,false);
      }});
      ctrl.update(room,false);
    },initial);
  }
  const state = ()=>page.evaluate(()=>({
    mode:ctrl.mode(),ready:ctrl.ready(room),selected:document.querySelector('summary').innerText,
    key:document.querySelector('input').value,ops,stored:[...memo],text:document.body.innerText
  }));
  const supported = ()=>page.evaluate(()=>{
    room.officialAsr={configured:false,ready:false,dedicated:false};ctrl.update(room,false);
  });
  const open = () => page.click('summary');
  const official = () => page.click('.fcall-asr-choices button:last-child');
  const save = () => page.click('.fcall-asr-key button');
  const lock = value => page.evaluate(busy=>ctrl.update(room,busy),value);

  await setup();
  assert.ok(await page.$eval('.fcall-asr',node=>node.hidden && node.nextElementSibling.tagName==='ASIDE'));
  await supported();
  assert.match((await state()).selected,/本地[\s\S]*可用/);
  await open();
  await official();
  let got=await state();
  assert.deepEqual(got.stored,[['call-asr','deepseek']]);
  assert.equal(got.ready,false);
  assert.match(got.text,/待填密钥/);
  assert.match(got.text,/按音频时长收费/);
  assert.ok(await page.$eval('input',node=>node.type==='password' && node.autocomplete==='new-password'));
  assert.ok(await page.$eval('.fcall',node=>node.scrollWidth<=node.clientWidth));
  await page.type('input','never-shown');
  await lock(true);
  assert.equal((await state()).key,'');
  assert.ok(await page.$$eval('button,input',nodes=>nodes.every(n=>n.disabled)));
  await lock(false);
  await page.type('input','close-me');
  await open();
  await page.waitForFunction(()=>document.querySelector('input').value==='');
  await open();
  await page.type('input','do-not-keep');
  await page.click('.fcall-asr-choices button:first-child');
  assert.equal((await state()).key,'');
  await official();
  await page.evaluate(()=>{window.fail=true;});
  await page.type('input','never-show-in-error');
  await save();
  got=await state();
  assert.equal(got.key,'');
  assert.match(got.text,/未保存/);
  assert.doesNotMatch(got.text,/never-show-in-error/);
  await page.evaluate(()=>{window.fail=false;});
  await page.type('input',' fixture-secret ');
  await save();
  got=await state();
  assert.deepEqual(got.ops,[['speechKey',[{key:'never-show-in-error'}]],['speechKey',[{key:'fixture-secret'}]]]);
  assert.equal(got.key,'');
  assert.equal(got.ready,true);
  assert.match(got.selected,/已验证/);
  await page.evaluate(()=>{window.result={error:'auth'};});
  await page.type('input','invalid-new-key');
  await save();
  got=await state();
  assert.match(got.text,/未保存.*401/);
  assert.equal(got.key,'');
  assert.equal(got.ready,true);
  assert.doesNotMatch(got.text,/invalid-new-key/);
  await page.evaluate(()=>{ room.officialAsr={configured:true,dedicated:true,ready:false,reason:'permission'}; ctrl.update(room,false); });
  got=await state();
  assert.equal(got.ready,false);
  assert.match(got.selected,/权限不足/);
  assert.doesNotMatch(got.text,/FFmpeg/);
  await page.evaluate(()=>{ window.result=undefined; });
  await page.click('.fcall-asr-key button:last-child');
  assert.equal((await state()).ready,true);
  assert.deepEqual(got.stored,[['call-asr','deepseek']]);
  assert.doesNotMatch(got.text,/fixture-secret/);
  await page.type('input','replace-me');
  await page.evaluate(()=>ctrl.hide());
  assert.equal((await state()).key,'');
  assert.equal(await page.$eval('details',node=>node.open),false);

  await setup('https://test.invalid','tiny-ja');
  await supported();
  await page.evaluate(()=>{ room.tinyReady=true;ctrl.update(room,false); });
  await open();
  assert.equal((await state()).mode,'tiny-ja');
  assert.equal((await state()).ready,true);
  await page.select('select','tiny-en');
  assert.deepEqual((await state()).stored,[['call-asr','tiny-en']]);
  assert.deepEqual((await state()).ops,[]);
  await page.click('.fcall-asr-choices button:first-child');
  assert.equal((await state()).mode,'local');

  await setup('http://test.invalid','deepseek');
  assert.equal((await state()).mode,'local');
  await supported();
  await open();
  assert.equal((await state()).mode,'deepseek');
  assert.ok(await page.$eval('input',node=>node.disabled && !node.offsetWidth));
  assert.match((await state()).text,/HTTPS/);
  await setup('https://test.invalid','deepseek');
  await supported();
  await open();
  assert.ok(await page.$eval('input',node=>!node.disabled && !!node.offsetWidth));
});

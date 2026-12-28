import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { CallRoom } from '../src/call.ts';

const executablePath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(p => p && existsSync(p));

test('通话面板按句播放，主动观察和安静判断不抢占人的发言', { skip: !executablePath }, async t => {
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const browser=await puppeteer.launch({executablePath,headless:true,args:['--mute-audio']});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const errors=[],events=[],requests=[],synth=[];
  page.on('pageerror',e=>errors.push(e.message));
  const room=new CallRoom({name:()=> '鲸鲸',asr:()=>false,vision:()=>true,close(){},
    async transcribe(){throw new Error('no microphone');},
    async voice(text){synth.push(text);return Buffer.from(text).toString('base64');},
    enqueue:render=>events.push(render),
  });
  t.after(()=>room.close());
  await page.exposeFunction('api',op=>{requests.push(op);return room.invoke(op);});
  await page.setViewport({width:340,height:800});
  await page.evaluate(async source=>{
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    const ui=(await import(url)).default.panels.call;
    URL.revokeObjectURL(url);
    const screen=document.createElement('canvas');
    screen.width=320;screen.height=240;
    window.scene='black';
    setInterval(()=>{
      const brush=screen.getContext('2d');
      brush.fillStyle=window.scene;
      brush.fillRect(0,0,320,240);
    },50);
    Object.defineProperty(navigator,'mediaDevices',{value:{async getUserMedia(){return screen.captureStream(20);}}});
    window.clips=[];
    window.Audio=class {
      constructor(src){this.src=src;}
      async play(){window.clips.push(this);}
      pause(){this.stopped=true;}
      removeAttribute(){}
    };
    const ctrl=new AbortController();
    window.now=Date.now();
    Date.now=()=>window.now;
    await ui.mount({root:document.body,own(){},signal:ctrl.signal,invoke:(_method,[op])=>window.api(op),
      interval(fn,ms){if(ms===1500) window.tick=fn;}});
  },readFileSync(new URL('../src/webui/client.js',import.meta.url),'utf8'));
  const click=label=>page.evaluate(async name=>{
    const btn=Array.from(document.querySelectorAll('button')).find(b=>b.innerText===name && b.offsetWidth && !b.disabled);
    if(!btn) throw Error('找不到 '+name);
    btn.click();
  },label);
  const until=fn=>page.waitForFunction(fn,{polling:50,timeout:12000});
  const tick=async (secs=0)=>{
    t.mock.timers.tick(secs*1000);
    await page.evaluate(async ms=>{window.now+=ms;await window.tick();},secs*1000);
  };
  const last=()=>events.at(-1)();
  await click('呼叫');
  await until(()=>document.body.innerText.includes('正在呼叫'));
  const {clientId}=requests[0];
  const get=()=>room.invoke({action:'get',clientId});
  const {callId}=await get();
  room.assistant({action:'accept',callId,text:'你今天过得怎么样？我刚才还在看书。想听故事吗？'});
  await tick();
  await until(()=>window.clips.length===1);
  await tick();
  assert.deepEqual(synth,['你今天过得怎么样？','我刚才还在看书。']);
  await page.evaluate(()=>window.clips[0].onended());
  await until(()=>window.clips.length===2);
  await tick();
  assert.equal(synth.length,3);
  await click('打断');
  await until(()=>window.clips[1].stopped && !document.querySelector('.fcall').classList.contains('speaking'));
  await tick(1);
  assert.equal(await page.evaluate(()=>window.clips.length),2);
  await click('开启摄像头');
  await until(()=>document.querySelector('video').videoWidth>0 && document.body.innerText.includes('看看现在'));
  await tick(15);
  assert.equal(events.length,1);
  await click('开启主动观察');
  await until(()=>document.body.innerText.includes('关闭主动观察'));
  await tick(9);await tick(2);await tick(2);
  assert.equal(last()?.blobs[0].mime,'image/jpeg');
  const seen=(await get()).turn;
  room.assistant({action:'silence',turn:seen,callId});
  await tick(21);await tick(2);
  assert.equal(events.length,2,'静止画面不重复提交');
  await page.evaluate(()=>{window.scene='white';});
  await until(()=>{
    const c=document.createElement('canvas'),g=c.getContext('2d');
    g.drawImage(document.querySelector('video'),0,0);
    return g.getImageData(0,0,1,1).data[0]>220;
  });
  await tick(2);await tick(2);await tick(2);
  assert.equal(events.length,3);
  assert.equal((await get()).background,'observe');
  assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth),true);
  await click('关闭主动观察');
  await until(()=>document.body.innerText.includes('开启主动观察'));
  assert.equal(last(),null);
  await click('关闭摄像头');
  await until(()=>document.querySelector('video').srcObject===null);
  await page.type('input','等等');
  await tick(100);
  assert.equal(events.length,3,'输入中不打扰');
  await click('发送');
  await until(()=>document.body.innerText.includes('等待回复'));
  const sent=await get();
  room.assistant({action:'reply',callId,turn:sent.turn,text:'我在。'});
  await tick();
  await until(()=>window.clips.length===3);
  await tick(52);
  assert.equal(events.length,4,'朗读时不打扰');
  await page.evaluate(()=>window.clips.at(-1).onended());
  await tick(46);await tick(2);
  assert.equal((await get()).background,'quiet');
  assert.ok(!last().blobs);
  await click('挂断');
  assert.deepEqual(errors,[]);
});

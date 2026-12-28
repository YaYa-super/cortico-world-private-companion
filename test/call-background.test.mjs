import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import puppeteer from 'puppeteer-core';

const executablePath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

test('通话缩小、切页和最小化保留语音及身份，暂停画面，挂断或关闭窗口才释放', {skip:!executablePath}, async t => {
  const client=readFileSync(new URL('../src/webui/client.js',import.meta.url));
  const browser=await puppeteer.launch({executablePath,headless:true,args:['--mute-audio']});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  // 所有请求都在测试内应答。使用真实的 HTTP 页面生命周期和编译出的扩展，不连接宿主。
  const origin='http://127.0.0.1:18774';
  await page.setRequestInterception(true);
  page.on('request',req=>{
    const url=req.url();
    if (url===origin+'/') return req.respond({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><main></main>'});
    if (url===origin+'/client.js') return req.respond({contentType:'text/javascript',body:client});
    if (/^(data|blob):/.test(url)) return req.continue();
    if (!url.startsWith(origin+'/')) errors.push(url);
    return req.respond({status:404,body:''});
  });
  await page.goto(origin+'/');
  await page.evaluate(async()=>{
    const {panels}=(await import('/client.js')).default;
    const root=document.querySelector('main');
    let previous, count=0;
    window.mount=async id=>{
      // 宿主切页顺序：abort、释放登记的资源、清空旧节点、挂载新面板。
      previous?.();
      location.hash='#/provider/world%3Acompanion/'+id;
      const ctl=new AbortController(), owned=[];
      previous=()=>{ctl.abort();for (const d of owned) d.dispose();root.replaceChildren();};
      await panels[id].mount({root,signal:ctl.signal,pageId:'world:companion',panelId:id,
        own(d){owned.push(d);return d;},guardLeave(){},memo:{get:(_,v)=>v},
        async invoke(method){
          if (ctl.signal.aborted) throw Error('旧面板已卸载');
          if(id==='settings' && method==='fields') return [];
          throw Error('不应通过旧面板请求通话');
        },
      });
    };
    window.ops=[];window.played=window.paused=0;
    window.room={status:'idle',mine:false,callId:'',name:'鲸鲸',asr:true,vision:true,lines:[],rev:0,turn:0};
    window.fetch=async(url,init)=>{
      const path=decodeURIComponent(String(url));
      if(path.endsWith('/panels/pet/state')) return Response.json({});
      if(path.endsWith('/panels/call/petLook')) return Response.json(true);
      if(path.endsWith('/panels/call/speechKey')) {
        const [{check}]=JSON.parse(init.body).args;
        if(!check) throw Error('不应保存密钥');
        window.checks=(window.checks||0)+1;
        window.room.officialAsr={configured:true,dedicated:true,ready:false,reason:'auth'};
        return Response.json({error:'auth'});
      }
      if(path!=='/api/webui/providers/world:companion/panels/call/call' || init.method!=='POST') throw Error('非测试接口');
      init.signal?.throwIfAborted();
      const [op]=JSON.parse(init.body).args;
      window.ops.push({...op,keepalive:init.keepalive});
      const state=window.room;
      switch(op.action) {
        case 'start':
          Object.assign(state,{status:'connected',mine:true,callId:'call-'+(++count),lines:[],startedAt:new Date().toISOString()});
          break;
        case 'camera': state.camera=op.enabled; break;
        case 'watch': state.watch=op.enabled; break;
        case 'say':
          state.turn++;
          state.lines=[{id:'a',who:'me',text:'听得到吗'},{id:'b',who:'fish',text:'听得到呀'}];
          break;
        case 'voice': return Response.json('UklGRg==');
        case 'hangup': Object.assign(state,{status:'idle',mine:false,callId:'',camera:false,watch:false,lines:[]}); break;
        case 'get': return Response.json(state);
        default: throw Error('不预期的通话操作 '+op.action);
      }
      state.rev++;
      return Response.json(state);
    };
    // 摄像头用空白画布，麦克风只注入合成电平，绝不申请设备或播放声音。
    window.tracks=[]; window.level=0; window.voiced=0;
    Object.defineProperty(navigator,'mediaDevices',{value:{async getUserMedia(opts){
      const track=Object.assign(new EventTarget(),{kind:'audio',readyState:'live',enabled:true,stop(){this.readyState='ended';}});
      const stream=opts.video?document.createElement('canvas').captureStream(1):{getTracks:()=>[track]};
      window.tracks.push(...stream.getTracks());
      return stream;
    }}});
    window.AudioContext=class {
      state='running';
      createAnalyser(){return {getFloatTimeDomainData(buf){
        buf.fill(window.level);
        if (window.level) window.voiced++;
      }};}
      createMediaStreamSource(){return {connect(){}};}
      async close(){this.state='closed';}
    };
    window.MediaRecorder=class {
      static isTypeSupported(){return true;}
      start(){this.state='recording';}
      stop(){this.state='inactive';this.ondataavailable({data:new Blob(['synthetic'])});this.onstop();}
    };
    window.Audio=class {
      async play(){window.played++;}
      pause(){window.paused++;}
      removeAttribute(){}
    };
    await window.mount('call');
  });
  const click=async label=>{
    await page.evaluate(text=>{
      const b=[...document.querySelectorAll('.fcall button,.fcall-mini button')].find(n=>n.textContent===text && n.offsetWidth && !n.disabled);
      if(!b) throw Error('未找到可用按钮 '+text);
      b.click();
    },label);
  };
  const privacy=()=>page.$eval('.fcall-privacy',n=>!!n.offsetWidth);
  const mount=id=>page.evaluate(id=>window.mount(id),id);
  const live=()=>page.waitForSelector('.fcall.online',{visible:true});
  const closed=()=>page.waitForFunction(()=>window.tracks.every(t=>t.readyState==='ended') && window.room.status==='idle');
  const trackState=()=>page.evaluate(()=>window.tracks.map(t=>[t.kind,t.readyState,t.enabled]));
  assert.equal(await privacy(),true);
  await click('呼叫');
  await live();
  assert.equal(await privacy(),false);
  await click('开启麦克风');
  await click('缩小');
  await page.waitForFunction(()=>document.querySelector('.fcall-mini span')?.textContent.includes('麦克风已开'));
  await click('静音');
  assert.equal((await trackState())[0][1],'ended');
  await click('返回通话');
  await live();
  assert.equal(await privacy(),false);
  await click('开启麦克风');
  await click('开启摄像头');
  await click('开启主动观察');
  await page.evaluate(()=>{document.querySelector('.fcall-form input').value='草稿';});
  await mount('settings');
  await page.waitForSelector('.fish-settings');
  assert.match(await page.$eval('.fcall-mini span',n=>n.innerText),/麦克风已开.*画面已暂停/);
  assert.deepEqual((await trackState()).slice(1),[['audio','live',true],['video','live',false]]);
  await page.evaluate(()=>{window.level=.12;});
  await page.waitForFunction(()=>window.voiced>=5 && window.ops.some(x=>x.action==='get' && x.minimized));
  await page.evaluate(()=>{window.level=0;});
  await page.waitForFunction(()=>window.played===1 && document.querySelector('.fcall-mini span')?.textContent.includes('正在说话'));
  const ops=await page.evaluate(()=>window.ops);
  assert.equal(ops.filter(x=>x.action==='say' && x.audio).length,1);
  assert.ok(!ops.some(x=>x.image || x.action==='hangup' || x.action==='observe'));
  await click('返回通话');
  assert.ok(await page.evaluate(()=>location.hash.endsWith('/call')));
  await mount('call');
  await page.waitForSelector('.fcall.speaking');
  assert.deepEqual((await trackState()).slice(1),[['audio','live',true],['video','live',true]]);
  assert.equal(await page.$eval('.fcall-form input',n=>n.value),'草稿');
  assert.match(await page.$eval('.fcall-captions',n=>n.innerText),/听得到呀/);
  assert.equal(await page.$$eval('.fcall-settings',nodes=>nodes.length),1);
  assert.equal(await privacy(),false);
  const hide=hidden=>page.evaluate(flag=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:flag});
    document.dispatchEvent(new Event('visibilitychange'));
  },hidden);
  await hide(true);
  assert.deepEqual((await trackState()).slice(1),[['audio','live',true],['video','live',false]]);
  await hide(false);
  assert.deepEqual((await trackState()).slice(1),[['audio','live',true],['video','live',true]]);
  assert.deepEqual(await page.evaluate(()=>[window.played,window.paused,new Set(window.ops.map(o=>o.clientId)).size]),[1,0,1]);
  await click('挂断');
  await closed();
  assert.equal(await privacy(),true);
  assert.equal(await page.evaluate(()=>window.paused),1);
  await click('呼叫');
  await live();
  await click('开启麦克风');
  await mount('settings');
  await click('挂断');
  await closed();
  assert.equal(await page.$('.fcall-mini'),null);
  await mount('call');
  assert.equal(await privacy(),true);
  await page.evaluate(()=>{window.room.officialAsr={configured:true,dedicated:true,ready:true};});
  await click('呼叫');
  await live();
  await page.click('.fcall-asr summary');
  await click('DeepSeek 官方');
  assert.match(await page.$eval('.fcall-asr summary',n=>n.innerText),/待验证/);
  await page.click('.fcall-asr summary');
  const before=await trackState();
  await click('开启麦克风');
  await page.waitForFunction(()=>document.querySelector('.fcall-asr').open && document.querySelector('.fcall-note').innerText.includes('401'));
  assert.equal(await page.evaluate(()=>window.checks),1);
  assert.deepEqual(await trackState(),before);
  assert.equal(await page.evaluate(()=>window.ops.filter(o=>o.action==='say').length),1);
  await click('本地');
  assert.doesNotMatch(await page.$eval('.fcall-note',n=>n.innerText),/DeepSeek|401/);
  await click('开启麦克风');
  await mount('settings');
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await closed();
  assert.equal(await page.$('.fcall-mini'),null);
  assert.deepEqual(await page.evaluate(()=>window.ops.filter(x=>x.action==='hangup').map(x=>[x.callId,x.keepalive])),
    [['call-1',true],['call-2',true],['call-3',true]]);
  assert.deepEqual(errors,[]);
});

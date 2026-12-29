import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import puppeteer from 'puppeteer-core';
import {ChessTables} from '../src/chess.ts';
import {GomokuRoom} from '../src/gomoku.ts';

const executablePath = [process.env.EDGE_PATH, process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(path => path && existsSync(path));

test('棋室 · 三种棋局、合法落点、翻转、升变、悔棋、聊天和续局', {skip: !executablePath}, async t => {
  const source = readFileSync(new URL('../src/webui/chess.js', import.meta.url), 'utf8');
  const dir = mkdtempSync(join(tmpdir(), 'coo-chess-ui-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  let room = new ChessTables(dir), gomoku = new GomokuRoom(dir), enabled = true;
  const browser = await puppeteer.launch({executablePath, headless:true, args:['--disable-background-networking']});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  let statusRev = 17, statusByKind = {}, requested;
  let waitForUndo = false, beforeAssistantMove;
  const answers=[];
  page.on('pageerror', e => errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', req => req.url().startsWith('http') ? req.abort() : req.continue());
  await page.exposeFunction('proxy', (method, args) => {
    const invoke = (key, payload) => {
      const state = (key === 'gomoku' ? gomoku : room).invoke(key, payload);
      const kind = state?.kind ?? 'gomoku';
      return state && {...state, kind, name:'鲸鲸', modelEnabled:enabled, ...statusByKind[kind]};
    };
    if (method !== 'tables') {
      const {kind,action}=args[0];
      if (action==='answerUndo') {
        const {requestId,agree,gameId,rev}=args[0];
        answers.push({kind,requestId,agree,gameId,rev});
        const undoRequest={status:agree?'accepted':'declined',by:'assistant',text:''};
        statusByKind[kind]=agree
          ? {...beforeAssistantMove,id:'abcdef456789',rev:rev+1,undoRequest}
          : {undoRequest};
        statusRev++;
        return invoke(method,[{action:'get',kind}]);
      }
      if (action==='undo' && waitForUndo) {
        statusByKind[kind]={undoRequest:{status:'pending',text:''},moveStatus:'thinking'};
        statusRev++;
        return invoke(method,[{action:'get',kind}]);
      }
      if (action!=='get' && statusByKind[kind]?.undoRequest) delete statusByKind[kind].undoRequest;
      return invoke(method, args);
    }
    requested = args[0];
    const updates = {statusRev};
    for (const kind of ['chess','xiangqi','gomoku']) {
      const rev = statusRev === requested.statusRev ? requested[kind] : undefined;
      updates[kind] = invoke(kind === 'gomoku' ? 'gomoku' : 'chess', [{action:'get', kind, rev}]);
    }
    return updates;
  });
  const poll = () => page.evaluate(() => { window.clock += 16000; return window.poll(); });
  const mount = () => page.evaluate(async code => {
    window.disposer?.dispose();
    const url = URL.createObjectURL(new Blob([code], {type:'text/javascript'}));
    const panel = (await import(url)).default.panels.chess;
    URL.revokeObjectURL(url);
    await panel.mount({
      root:document.body, invoke:window.proxy, interval(fn) { window.poll = fn; },
      own(disposer) { window.disposer = disposer; },
    });
  }, source);
  const ready = () => page.waitForFunction(() => !document.querySelector('[aria-busy=true]'));
  const click = async name => {
    const button = await page.evaluateHandle(label => [...document.querySelectorAll('button')].find(b =>
      b.offsetWidth && !b.disabled && (b.innerText.trim() === label ||
        b.closest('.cc-tabs') && b.innerText.trim().startsWith(label))), name);
    assert.ok(button.asElement(), '没有可点击的 ' + name);
    await button.asElement().click();
    await button.dispose();
    await ready();
  };
  const select = async square => { await page.click('[data-at="' + square + '"]'); await ready(); };
  const move = async at => { await select(at.slice(0,2)); await select(at.slice(2,4)); };
  const drag = async (from,to,touch=false) => {
    await page.$eval('.cc-grid', node => node.scrollIntoView({block:'center'}));
    const point = square => page.$eval('[data-at="' + square + '"]', node => {
      const r = node.getBoundingClientRect();
      return [r.left+r.width/2,r.top+r.height/2];
    });
    if (touch) {
      await page.touchscreen.touchStart(...await point(from));
      await page.touchscreen.touchMove(...await point(to));
    } else {
      await page.mouse.move(...await point(from));
      await page.mouse.down();
      await page.mouse.move(...await point(to), {steps:5});
    }
    assert.ok(await page.$('.cc-lift'));
    if (touch) await page.touchscreen.touchEnd();
    else await page.mouse.up();
    await ready();
    assert.equal(await page.$('.cc-lift'), null);
  };
  const text = () => page.evaluate(() => document.body.innerText);
  const fits = async width => {
    await page.setViewport({width, height:800, hasTouch:true});
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth), '横向溢出 ' + width);
  };
  const topLeft = () => page.$eval('[data-at]', el => el.dataset.at);
  const hard = () => page.$eval('.cc-hard[role=switch]', b => b.getAttribute('aria-checked') === 'true');
  const assistant = (action, data) => {
    const s = room.snapshot(data.kind);
    return room.assistant({action, kind:s.kind, gameId:s.id, ply:s.moves.length, rev:s.rev, ...data});
  };
  const noMeters = async () => {
    assert.equal(await page.$('.cc-meters,.cc-material,.cc-elapsed,.cc-reward'), null);
    assert.doesNotMatch(await text(), /(?:^|\n)\s*(?:[+-]?\d+ 分|\+1|\d\d:\d\d)\s*(?:\n|$)/);
  };
  // 终局图形可变化，存档和规则引擎仍保留双方国王。
  const checkKings = async (broken = '') => {
    const kings = Object.entries(room.snapshot('chess').board).filter(([,code]) => code.toLowerCase() === 'k');
    assert.equal(kings.length,2);
    assert.equal(await page.$$eval('.cc-grid .cc-broken',els => els.length),broken ? 1 : 0);
    for (const [at,code] of kings) {
      const view = await page.$eval('[data-at="' + at + '"]', cell => {
        const visible = selector => {
          const el = cell.querySelector(selector);
          if (!el || !el.getBoundingClientRect().width || !el.getBoundingClientRect().height) return false;
          for (let node = el; node; node = node.parentElement) {
            const css = getComputedStyle(node);
            if (css.visibility !== 'visible' || !Number(css.opacity)) return false;
          }
          return true;
        };
        return {
          broken:cell.classList.contains('cc-broken'),
          black:!!cell.querySelector('.cc-piece.cc-black'),
          body:visible('.cc-piece .cc-king-body'),
          base:visible('.cc-piece .cc-king-base'),
        };
      });
      assert.equal(view.black,code === 'k',at + ' 王的颜色');
      assert.equal(view.broken,at === broken,at + ' 碎裂标记');
      assert.equal(view.body,at !== broken,at + ' 王身可见性');
      if (at === broken) assert.ok(view.base,at + ' 将杀后底座应保持可见');
    }
  };
  const stillFriend = async () => {
    const motion = await page.$eval('.cc-friend', el => [getComputedStyle(el).animationName, el.getAnimations().length]);
    assert.deepEqual(motion, ['none', 0], '表情变化时角色应留在原处');
  };

  const motion = value => page.emulateMediaFeatures([{name:'prefers-reduced-motion',value}]);
  await page.setViewport({width:320, height:800, hasTouch:true});
  await motion('no-preference');
  await page.evaluate(() => {
    // 人工推进轮询时钟，保留浏览器的真实动画时间。
    const now = Date.now;
    window.clock = 0;
    Date.now = () => now() + window.clock;
    window.glides = [];
    window.shatters = 0;
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'attributes' && record.target.matches('.cc-shatter')) window.shatters++;
        for (const node of record.addedNodes) {
          if (node.matches?.('.cc-shatter') || node.querySelector?.('.cc-shatter')) window.shatters++;
        }
      }
    }).observe(document.body, {subtree:true, childList:true, attributeFilter:['class']});
    const original = Element.prototype.animate;
    Element.prototype.animate = function(...args) {
      if (this.classList.contains('cc-piece')) window.glides.push(this.parentElement.dataset.at);
      return original.apply(this,args);
    };
  });
  await mount();
  await fits(320);
  assert.equal(await topLeft(), 'a8');
  assert.equal(await hard(),false);
  const tooltip=await page.$eval('.cc-hard', b=>b.title);
  assert.match(tooltip,/消耗更多 token.*本局.*普通聊天/);
  assert.ok(tooltip.endsWith('\n[哦鲸鲸开始雷霆大思考吧！]'));
  assert.equal(await page.$eval('.cc-hard', b=>b.getAttribute('aria-description')),tooltip);
  assert.match(await text(),/消耗更多 token/);
  await click('困难模式');
  assert.equal(await hard(),true);
  assert.equal(room.snapshot('chess').rev,0, '开局前难度只在面板临时选择');
  await click('中国象棋');
  assert.equal(await hard(),false);
  await click('国际象棋');
  assert.equal(await hard(),true);
  await page.click('.cc-guide [data-piece="n"]');
  assert.match(await text(), /跳过/);
  await click('执黑');
  assert.equal(await topLeft(), 'h1');
  await click('执白');
  await click('开始对局');
  assert.equal(room.snapshot('chess').hard,true);
  room = new ChessTables(dir);
  await mount();
  assert.equal(await hard(),true, '续局读取对应棋局难度');
  await click('困难模式');
  assert.equal(room.snapshot('chess').hard,false);
  assert.equal(await hard(),false);
  await noMeters();
  await select('e2');
  assert.deepEqual((await page.$$eval('.cc-target', els => els.map(b=>b.dataset.at))).sort(), ['e3','e4']);
  await select('e5');
  assert.equal(room.snapshot().moves.length, 0);
  await select('e4');
  assert.equal(room.snapshot().moves[0].at, 'e2e4');
  assert.deepEqual(await page.evaluate(() => window.glides), ['e4']);
  const noMoveTimer=async()=>assert.ok(await page.$$eval('.cc-shell [role=timer]',els=>els.every(n=>!n.offsetWidth)));
  await t.test('同一手的进度能独立刷新，保留输入、聊天高度和棋盘，不代走', async () => {
    const before = room.snapshot('chess');
    const layout = () => page.evaluate(() => ['.cc-friend','.cc-frame','.cc-log','.cc-compose'].map(css => {
      const box=document.querySelector(css).getBoundingClientRect();
      return [box.top+scrollY,box.height];
    }));
    const update = async data => {
      const old = statusRev++;
      statusByKind.chess = data;
      await poll();
      assert.equal(requested.statusRev,old);
      assert.equal(requested.chess,before.rev);
      assert.equal(requested.xiangqi,room.snapshot('xiangqi').rev);
      assert.equal(requested.gomoku,gomoku.snapshot().rev);
    };
    await page.type('.cc-compose textarea','e4');
    await page.evaluate(() => {
      window.boardCell=document.querySelector('[data-at="e4"]');
      window.message=document.querySelector('.cc-log').firstChild;
    });
    for (const width of [320,1080]) {
      await fits(width);
      const start = await layout();
      await update({moveStatus:'thinking',hard:true,chatHint:'正在看你的消息…'});
      assert.equal(await page.$eval('.cc-chat-hint',n=>n.textContent),'正在看你的消息…');
      assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.cc-compose button,.cc-compose textarea')].every(el=>!el.disabled)));
      assert.equal(await hard(),true);
      assert.equal(await page.$eval('.cc-waiting',n=>n.innerText),'正在雷霆大思考中');
      await noMoveTimer();
      assert.equal(await page.$eval('.cc-ask',b=>b.disabled),true);
      await update({moveStatus:'recovering',moveHint:'<b>这手正在恢复</b>',chatHint:'这句没能回复，棋局不受影响。'});
      assert.equal(await page.$eval('.cc-chat-hint',n=>n.textContent),'这句没能回复，棋局不受影响。');
      assert.equal(await hard(),false);
      assert.equal(await page.$('.cc-waiting b'),null);
      assert.equal(await page.$eval('.cc-waiting',n=>n.textContent),'<b>这手正在恢复</b>');
      await update({moveStatus:'stalled',moveHint:'请对方接着下'});
      assert.equal(await page.$eval('.cc-waiting',n=>n.dataset.phase),'stalled');
      assert.equal(await page.$eval('.cc-waiting',n=>n.innerText),'请对方接着下');
      await noMoveTimer();
      assert.equal(await page.$eval('.cc-ask',b=>b.disabled),false);
      assert.deepEqual(await layout(),start);
      await update({});
      assert.equal(await page.$eval('.cc-chat-hint',n=>n.offsetWidth),0);
      assert.equal(await page.$('.cc-waiting[data-phase]'),null);
      assert.doesNotMatch(await text(), /这手正在恢复|请对方接着下/);
    }
    assert.equal(await page.evaluate(() => window.boardCell===document.querySelector('[data-at="e4"]') &&
      window.message===document.querySelector('.cc-log').firstChild),true);
    assert.deepEqual(room.snapshot('chess'),before);
    assert.equal(await page.$eval('.cc-compose textarea',n=>n.value),'e4');
    await page.$eval('.cc-compose textarea',n=>{ n.value=''; });
    await fits(320);
  });
  await t.test('思考文字后直接计时，回复聊天、重试和切桌都保留本手已用时间',async()=>{
    const started=await page.evaluate(()=>Date.now()-22000);
    const update=async data=>{
      statusByKind.chess={moveStatus:'thinking',hard:true,moveStartedAt:started,...data};
      statusRev++;
      await poll();
    };
    const hint='.cc-status .cc-waiting';
    const progress=()=>page.$eval(hint,n=>n.innerText);
    const seconds=()=>page.$eval(hint+' [role=timer]',n=>Number(n.innerText.match(/\d+/)?.[0]));
    await update({moveLastActivityAt:started+37000});
    assert.equal(await page.$eval('.cc-status .cc-chip',n=>n.innerText),'第 2 手');
    assert.match(await progress(),/^正在雷霆大思考中\s*·\s*\d+\s*秒$/);
    assert.match(await page.$eval(hint,n=>n.title),/正在雷霆大思考中[\s\S]*模型输出/);
    assert.equal(await page.$('.cc-thinking,.cc-room [role=timer]'),null);
    assert.ok(await page.$eval(hint,n=>n.scrollWidth<=n.clientWidth),'320px 下计时应完整显示');
    const initial=await seconds();
    assert.ok(initial>=38);
    const before=requested;
    await page.evaluate(async()=>{ window.clock+=1000; await window.poll(); });
    assert.ok(await seconds()>initial);
    assert.equal(requested,before,'本地计时不触发额外的棋局轮询');
    statusByKind.chess.chatHint='正在看你的消息…';
    await page.type('textarea','这步怎么样');
    await click('发送');
    assert.match(await progress(),/雷霆大思考/);
    assert.equal(await page.$eval('.cc-chat-hint',n=>n.innerText),'正在看你的消息…');
    assistant('chat',{kind:'chess',text:'我再瞧瞧'});
    await update({});
    assert.match(await page.$eval('.cc-log',n=>n.innerText),/我再瞧瞧/);
    assert.equal(await page.$eval('.cc-chat-hint',n=>n.offsetWidth),0);
    assert.match(await progress(),/雷霆大思考/);
    const title=await page.$eval(hint,n=>n.title);
    assert.match(title,/正在雷霆大思考中/);
    assert.doesNotMatch(title,/模型输出/);
    assert.ok(await seconds()>=initial+16);
    await click('中国象棋');
    await noMoveTimer();
    await click('国际象棋');
    assert.match(await progress(),/雷霆大思考/);
    await update({moveStatus:'recovering'});
    assert.match(await progress(),/^困难模式重试中\s*·\s*\d+\s*秒$/);
    assert.ok(await seconds()>=initial+32);
    await update({undoRequest:{status:'pending',text:''}});
    await noMoveTimer();
    await update({hard:false});
    assert.match(await progress(),/^正在思考这一步…\s*·\s*\d+\s*秒$/);
    await update({moveStatus:'recovering',hard:false});
    assert.match(await progress(),/^正在重新确认棋局…\s*·\s*\d+\s*秒$/);
    await update({moveStatus:'stalled',hard:false});
    assert.equal(await progress(),'这步还没走成，可请对方接着下。');
    await noMoveTimer();
    delete statusByKind.chess;
  });
  await motion('reduce');
  await click('请鲸鲸接着下');
  assert.match(room.takePrompt(), /e2e4|e4/);
  await click('电脑代下一手');
  assert.equal(room.snapshot().moves[1].by, 'computer');
  await noMoveTimer();
  assert.deepEqual(await page.evaluate(() => window.glides), ['e4']);
  await motion('no-preference');
  await t.test('悔棋弹窗只在申请桌等待，结果短暂显示后不因轮询或切桌重复出现', async () => {
    const start=room.snapshot('chess');
    const waitSelector='.cc-undo-wait[role="dialog"]';
    const statusSelector='.cc-undo-status[role="status"]';
    const visibleText=selector=>page.evaluate(css=>{
      const el=document.querySelector(css);
      return el?.getClientRects().length && getComputedStyle(el).visibility==='visible' ? el.textContent : '';
    },selector);
    const waiting=()=>visibleText(waitSelector);
    const feedback=()=>visibleText(statusSelector);
    const update=async (status,text)=>{
      statusByKind.chess={undoRequest:{status,text}};
      statusRev++;
      await poll();
    };
    const dismissed=async ()=>{
      await page.waitForFunction(css=>{
        const el=document.querySelector(css);
        return !el?.getClientRects().length || getComputedStyle(el).visibility==='hidden' || !el.textContent;
      },{timeout:6000},statusSelector);
      // 后端仍保留同一条结果。强制全量轮询，不能再次弹出。
      statusRev++;
      await poll();
      assert.equal(await feedback(),'');
      assert.equal(await waiting(),'');
    };
    waitForUndo=true;
    await page.type('textarea','draft');
    await click('申请悔棋');
    assert.deepEqual(room.snapshot('chess'),start);
    assert.match(await waiting(),/已向鲸鲸申请悔棋/);
    assert.equal(await feedback(),'');
    assert.doesNotMatch(await text(),/正在思考|电脑代下一手|请鲸鲸接着下/);
    assert.ok(await page.evaluate(()=>document.querySelector('.cc-grid').inert &&
      [...document.querySelectorAll('.cc-hard,.cc-compose button,.cc-compose textarea')].every(el=>el.disabled)));
    await fits(320);
    await click('退出棋局');
    await click('取消');
    assert.ok(await waiting());
    await click('中国象棋');
    assert.equal(await waiting(),'');
    await click('国际象棋');
    assert.ok(await waiting());
    await update('declined','<b>先试试看</b>');
    assert.equal(await waiting(),'');
    assert.match(await feedback(),/鲸鲸没有同意.*<b>先试试看<\/b>/);
    assert.equal(await page.$('.cc-undo-status b'),null);
    assert.equal(await page.$eval('textarea',el=>el.disabled),false);
    await dismissed();
    await click('中国象棋');
    await click('国际象棋');
    assert.equal(await feedback(),'');
    await click('申请悔棋');
    assert.ok(await waiting());
    await update('failed','没有收到答复');
    assert.equal(await waiting(),'');
    assert.match(await feedback(),/申请未完成.*没有收到答复/);
    assert.ok(await page.evaluate(()=>!document.querySelector('.cc-grid').inert &&
      [...document.querySelectorAll('.cc-hard,.cc-compose button,.cc-compose textarea')].every(el=>!el.disabled)));
    assert.deepEqual(room.snapshot('chess'),start);
    await click('申请悔棋');
    assert.ok(await waiting());
    assert.equal(await feedback(),'');
    await click('五子棋');
    room.invoke('chess',[{action:'undo',kind:'chess',gameId:start.id,rev:start.rev}]);
    await update('accepted','这次可以哦');
    assert.equal(await waiting(),'');
    assert.equal(await feedback(),'');
    await click('国际象棋');
    assert.equal(await waiting(),'');
    assert.match(await feedback(),/鲸鲸同意了.*这次可以哦/);
    assert.equal(await page.$eval('textarea',el=>el.value),'draft');
    assert.equal(await page.$eval('.cc-grid',el=>el.inert),false);
    await dismissed();
    await page.$eval('textarea',el=>{ el.value=''; });
    await fits(320);
    waitForUndo=false;
  });
  assert.equal(room.snapshot().moves.length, 0);
  await click('翻转');
  assert.equal(await topLeft(), 'h1');
  await drag('e2','e5');
  assert.equal(room.snapshot().moves.length, 0);
  await drag('e2','e4',true);
  assert.equal(await page.evaluate(()=>document.querySelector('.cc-undo-status')?.innerText || ''),'');
  assert.deepEqual(room.snapshot().moves.map(m=>m.at), ['e2e4']);
  await click('申请悔棋');
  await click('翻转');
  await fits(1080);
  for (const [ours,theirs] of [['a2a4','h7h5'],['a4a5','h5h4'],['a5a6','h4h3'],['a6b7','h3g2']]) {
    await move(ours);
    assert.equal(room.snapshot().moves.at(-1).at, ours);
    assistant('move',{at:theirs});
    assert.equal(room.snapshot().moves.at(-1).at, theirs);
    await mount();
  }
  await move('b7a8');
  assert.match(await text(), /升变/);
  assert.equal(room.snapshot().moves.length, 8);
  await page.keyboard.press('Escape');
  assert.equal(await page.$eval('.cc-promote', el=>el.hidden),true);
  await select('a8');
  await click('后');
  assert.equal(room.snapshot().board.a8, 'Q');
  await click('退出棋局');
  await click('确认退出');
  assert.equal(room.snapshot().status, 'idle');
  await click('开始对局');
  await move('e2e4');
  assistant('move',{at:'d7d5',text:'<b>来呀</b>'});
  await mount();
  assert.equal(await page.$eval('.cc-speech', el=>el.textContent), '<b>来呀</b>');
  assert.equal(await page.$('.cc-speech b'),null);
  await select('e4');
  assert.equal(await page.$eval('.cc-capture', el=>el.dataset.at), 'd5');
  await select('d5');
  assert.doesNotMatch(await page.$eval('.cc-speech', el=>el.textContent), /来呀/);
  await noMeters();
  assert.ok(await page.$('.cc-friend.cc-surprise'));
  await stillFriend();
  assistant('move',{at:'d8d5'});
  await poll();
  await noMeters();
  await stillFriend();
  await move('b1c3');
  assistant('move',{at:'d5e5'});
  await poll();
  assert.match(await text(), /将军/);
  assert.equal(await page.$eval('.cc-danger', el=>el.dataset.at),'e1');
  assert.equal(await page.evaluate(() => window.shatters), 0);
  await checkKings();
  await click('退出棋局');
  await click('确认退出');
  await click('开始对局');
  for (const [ours,theirs] of [['g1f3','a7a6'], ['e2e4','a6a5'], ['f1e2','a5a4']]) {
    await move(ours);
    assistant('move',{at:theirs});
    await mount();
  }
  await move('e1g1');
  assert.deepEqual(await page.evaluate(() => window.glides.slice(-2)), ['g1','f1']);
  await click('退出棋局');
  await click('确认退出');

  await t.test('国际象棋将死只碎败方王身，底座留到悔棋或重开；减弱动效直接显示底座', async () => {
    const cases = [
      {at:'e1', opening:['f2f3','e7e5','g2g4'], last:'d8h4'},
      {at:'e8', opening:['e2e4','e7e5','d1h5','b8c6','f1c4','g8f6'], last:'h5f7'},
    ];
    for (const {at,opening,last} of cases) for (const preference of ['no-preference','reduce']) {
      await motion(preference);
      await click('执白');
      await click('开始对局');
      await checkKings();
      const play = async uci => {
        if (room.snapshot('chess').turn === 'player') await move(uci);
        else {
          assistant('move',{at:uci});
          await poll();
        }
      };
      for (const uci of opening) await play(uci);
      const before = await page.evaluate(() => window.shatters);
      await play(last);
      assert.equal(room.snapshot('chess').winner, at === 'e1' ? 'assistant' : 'player');
      assert.match(await text(), /将死|将杀/);
      if (preference === 'reduce') {
        assert.equal(await page.$('.cc-shatter'), null);
        assert.equal(await page.evaluate(() => window.shatters), before);
      } else {
        await page.waitForFunction(n => window.shatters > n, {timeout:2000}, before);
        const pieces = await page.$('[data-at="' + at + '"] .cc-shatter');
        assert.ok(pieces);
        assistant('chat',{text:'这手棋正好将杀。'});
        await poll();
        assert.ok(await pieces.evaluate(el => el.isConnected), '终局聊天不打断碎裂');
        await pieces.dispose();
        await page.waitForFunction(() => !document.querySelector('.cc-shatter'), {timeout:4000});
      }
      await checkKings(at);
      await stillFriend();
      await noMeters();
      const after = await page.evaluate(() => window.shatters);
      await click('翻转');
      await checkKings(at);
      await click('五子棋');
      await click('国际象棋');
      await checkKings(at);
      room = new ChessTables(dir);
      await mount();
      await checkKings(at);
      assert.equal(await page.evaluate(() => window.shatters),after,'重新绘制终局不重播');
      if (preference === 'reduce') await click('再来一局');
      else await click('申请悔棋');
      assert.equal(room.snapshot('chess').status,'playing');
      await checkKings();
      await click('退出棋局');
      await click('确认退出');
    }
    await motion('no-preference');
  });

  await t.test('逼和、认输和重载都不播碎王', async () => {
    const before = await page.evaluate(() => window.shatters);
    await click('执白');
    await click('开始对局');
    for (const at of 'e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 a5c7 a6h6 h2h4 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6'.split(' ')) {
      const s = room.snapshot('chess');
      if (s.turn === 'assistant') assistant('move', {at});
      else room.invoke('chess', [{kind:'chess',action:'move',at,gameId:s.id,rev:s.rev}]);
    }
    await poll();
    await move('c8e6');
    assert.equal(room.snapshot('chess').reason,'逼和');
    assert.match(await text(),/逼和/);
    await checkKings();
    await mount();
    await checkKings();
    await click('再来一局');
    await click('认输');
    await click('确认认输');
    assert.equal(room.snapshot('chess').reason,'认输');
    await checkKings();
    assert.equal(await page.evaluate(() => window.shatters),before);
    await click('退出棋局');
  });

  await t.test('三盘分别保留进度，重启后切回任一桌，悔棋仅作用于本桌', async () => {
    await click('开始对局');
    await move('e2e4');
    const draft = () => page.$eval('.cc-compose textarea', el => el.value);
    await page.type('.cc-compose textarea','e4');
    await click('中国象棋');
    await click('执红');
    await click('开始对局');
    await move('b2e2');
    assert.equal(await draft(),'');
    await page.type('.cc-compose textarea','b2');
    await click('五子棋');
    await click('执黑');
    await click('开始对局');
    await select('H8');
    assert.equal(await draft(),'');
    await click('国际象棋');
    assert.equal(await draft(),'e4');
    await click('中国象棋');
    assert.equal(await draft(),'b2');
    const before = [room.snapshot('chess'), room.snapshot('xiangqi'), gomoku.snapshot()];
    assert.deepEqual(before.map(s => s.moves.map(m => m.at)), [['e2e4'],['b2e2'],['H8']]);
    assert.equal(new Set(before.map(s => s.id)).size, 3);
    room = new ChessTables(dir);
    gomoku = new GomokuRoom(dir);
    await mount();
    const current = () => [room.snapshot('chess'), room.snapshot('xiangqi'), gomoku.snapshot()];
    assert.deepEqual(current(), before);
    for (const [i,tab] of ['国际象棋','中国象棋','五子棋'].entries()) {
      await click(tab);
      await noMeters();
      assert.equal(await page.$$eval('[data-at]', cells => cells.length), [64,90,225][i]);
      if (i < 2) {
        const move = before[i].moves[0].at;
        const last = await page.$$eval('.cc-last', cells => cells.map(el => el.dataset.at).sort());
        assert.deepEqual(last, [move.slice(0,2),move.slice(2)].sort());
      } else assert.match(await text(), /H8/);
      await click('申请悔棋');
      const states = current();
      assert.equal(states[i].moves.length, 0);
      assert.notEqual(states[i].id, before[i].id);
      assert.deepEqual(states.slice(i+1), before.slice(i+1));
      await click('退出棋局');
      await click('确认退出');
    }
    assert.deepEqual(current().map(s => s.status), ['idle','idle','idle']);
  });

  for (const single of [true,false]) await t.test('鲸鲸申请悔棋时显示想撤回的'+(single?'一手':'两手')+'，由玩家明确同意或拒绝',async()=>{
    const priorAnswers=answers.length;
    await click('国际象棋');
    await click('执白');
    await click('开始对局');
    await move('e2e4');
    beforeAssistantMove=room.snapshot('chess');
    assistant('move',{kind:'chess',at:'e7e5'});
    await poll();
    if (!single) await move('g1f3');
    const start=room.snapshot('chess');
    const moves=single?['e7e5']:['e7e5','g1f3'];
    assert.deepEqual(start.moves.map(m=>m.at),['e2e4',...moves]);
    const dialog='.cc-undo-wait[role="dialog"]';
    const offer=async requestId=>{
      statusByKind.chess={undoRequest:{status:'pending',by:'assistant',requestId,
        text:'<b>让我重走一步嘛</b>',moves}};
      statusRev++;
      await poll();
      const prompt=await page.$eval(dialog,el=>el.innerText);
      assert.match(prompt,/<b>让我重走一步嘛<\/b>/);
      assert.match(prompt,/e7e5/i);
      if (single) {
        assert.match(prompt,/只撤回鲸鲸的 e7e5/);
        assert.doesNotMatch(prompt,/和你的|g1f3/i);
      } else assert.match(prompt,/和你的 g1f3/i);
      assert.doesNotMatch(prompt,/已向鲸鲸申请悔棋|undefined/);
      assert.equal(await page.$(dialog+' b'),null);
      const buttons=await page.$$eval(dialog+' button',els=>els.filter(e=>!e.disabled && e.offsetWidth).map(e=>e.innerText.trim()));
      assert.ok(buttons.includes('同意') && buttons.includes('拒绝'));
      assert.equal(await page.$eval('.cc-grid',el=>el.inert),true);
    };
    const response=async (requestId,agree)=>{
      const previous=answers.length;
      await click(agree?'同意':'拒绝');
      assert.equal(answers.length,previous+1);
      assert.deepEqual(answers.at(-1),{kind:'chess',requestId,agree,gameId:start.id,rev:start.rev});
      assert.equal(await page.evaluate(css=>!!document.querySelector(css)?.offsetWidth,dialog),false);
      assert.equal(await page.$eval('.cc-grid',el=>el.inert),false);
      assert.ok(await page.$eval('.cc-undo-status[role="status"]',el=>el.offsetWidth && el.innerText.trim()));
    };
    await fits(320);
    await offer('abc');
    await click('中国象棋');
    assert.equal(await page.evaluate(css=>!!document.querySelector(css)?.offsetWidth,dialog),false);
    await click('国际象棋');
    assert.equal(answers.length,priorAnswers);
    await response('abc',false);
    assert.deepEqual(room.snapshot('chess'),start);
    assert.equal(await page.$eval('[data-at="g1"]',el=>!el.disabled),single);
    await offer('def');
    await response('def',true);
    assert.equal(await page.$eval('[data-at="g1"]',el=>el.disabled),true);
    assert.deepEqual(await page.$$eval('.cc-last',cells=>cells.map(c=>c.dataset.at).sort()),['e2','e4']);
    delete statusByKind.chess;
    room.invoke('chess',[{action:'exit',kind:'chess',gameId:start.id,rev:start.rev}]);
    statusRev++;
    await poll();
  });

  assistant('invite',{kind:'xiangqi',text:'<img src=x>来下棋'});
  await mount();
  assert.match(await text(), /来下棋/);
  assert.equal(await page.$('img[src=x]'), null);
  assert.equal(await topLeft(), 'a9');
  await click('执红');
  await click('困难模式');
  await click('接受邀请');
  assert.equal(room.snapshot('xiangqi').hard,true);
  await fits(320);
  await drag('b2','e2');
  assert.equal(room.snapshot().moves[0].at,'b2e2');
  assistant('move',{at:'b9c7', text:'<script>脚本</script>走马'});
  await poll();
  assert.match(await text(), /走马/);
  assert.equal(await page.$('script'), null);
  room = new ChessTables(dir);
  await mount();
  assert.equal(await hard(),true);
  await click('困难模式');
  assert.equal(room.snapshot('xiangqi').hard,false);
  assert.equal(await page.$$eval('.cc-last', nodes=>nodes.length),2);
  await page.type('textarea', 'hello');
  await click('发送');
  assert.equal(room.snapshot().chat.at(-1).text,'hello');
  const boardHeight = async width => {
    await fits(width);
    return page.$eval('.cc-shell', node => node.offsetHeight);
  };
  const widths = [320,650,750,1024];
  const heights = [];
  for (const width of widths) heights.push(await boardHeight(width));
  for (let i=0;i<40;i++) assistant('chat',{text:i+' · '+'聊棋'.repeat(99)});
  await mount();
  for (const [i,width] of widths.entries()) assert.equal(await boardHeight(width),heights[i]);
  const log = () => page.$eval('.cc-log', n => n.scrollHeight - n.scrollTop - n.clientHeight);
  assert.ok(Math.abs(await log()) <= 1);
  await page.$eval('.cc-log', el=>{ el.scrollTop -= 500; });
  assistant('chat',{text:'新消息'});
  await poll();
  assert.ok(await log() > 200);
  await page.type('textarea', 'ok');
  await click('发送');
  assert.ok(Math.abs(await log()) <= 1);
  await click('认输');
  await click('确认认输');
  assert.equal(room.snapshot().winner,'assistant');
  await click('再来一局');
  assert.equal(room.snapshot().moves.length,0);
  await click('退出棋局');
  await click('确认退出');
  enabled=false;
  await mount();
  assert.equal(await page.$eval('.cc-hard', n => n.offsetWidth),0);
  assert.doesNotMatch(await text(),/困难模式|推理额度/);
  await click('中国象棋');
  await click('执黑');
  await click('开始对局');
  assert.equal(await topLeft(),'i0');
  assert.match(await text(), /本地练习/);
  assert.doesNotMatch(await text(),/申请悔棋/);
  await click('电脑代下一手');
  assert.equal(room.snapshot().moves.length,1);
  assert.deepEqual(errors,[]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CallVoice } from '../src/call-voice.ts';

const parts = (text:string) => new CallVoice(text, async () => '', new AbortController().signal).parts;

test('通话分句保留引号和标点，不切开小数、网址、拉丁单词，单字附带邻句', () => {
  assert.deepEqual(parts('我来啦！“现在玩五子棋？”\n我先下。'), ['我来啦！','“现在玩五子棋？”','我先下。']);
  assert.deepEqual(parts('嗯。再等 3.14 秒。\n你先走吧！'), ['嗯。再等 3.14 秒。','你先走吧！']);
  assert.deepEqual(parts('See https://example.com/a.b?q=3.5. Let’s go!'), ['See https://example.com/a.b?q=3.5.', 'Let’s go!']);
  assert.deepEqual(parts('Hello, Mr. Smith. How are you?'), ['Hello, Mr. Smith.', 'How are you?']);
  assert.deepEqual(parts('看这边\n换个角度\n好。'), ['看这边','换个角度\n好。']);
  assert.deepEqual(parts('  '), []);
});

test('长句优先在逗号断开，超长连续文字不拆代理对，密集标点不会产生大量请求', () => {
  const opening = '能听到你的声音真是太好了，';
  assert.equal(parts(opening + '我正准备给你讲一件今天发生的小事。')[0], opening);
  assert.deepEqual(parts(opening + '对吧？'), [opening + '对吧？']);
  const long = '我想和你说的话'.repeat(5) + '，' + '今天好开心'.repeat(8) + '。';
  assert.equal(parts(long)[0], long.slice(0,long.indexOf('，')+1));
  for (const text of ['好呀。'.repeat(130), '💙'.repeat(200), 'x'.repeat(400)]) {
    const chunks = parts(text);
    assert.equal(chunks.join(''), text);
    assert.ok(chunks.length > 1 && chunks.length <= 12);
    assert.ok(chunks.every(s => !/^\p{Cs}|\p{Cs}$/u.test(s) && Array.from(s).length <= 80));
  }
});

test('按需合成，重复请求去重，拒绝跳段和任意索引，允许预取一段并串行执行', async () => {
  const started:string[] = [];
  let done!:(wav:string)=>void;
  const clip = new CallVoice('第一句。第二句。第三句。', text => {
    started.push(text);
    return new Promise(resolve => { done = resolve; });
  },new AbortController().signal);
  for (const index of [-1,1,0.1,Number.NaN,99]) assert.equal(await clip.get(index),'');
  assert.deepEqual(started,[]);
  const head = clip.get(0), repeat = clip.get(0), next = clip.get(1);
  assert.equal(await clip.get(2),'');
  assert.deepEqual(started,['第一句。']);
  done('first');
  assert.deepEqual(await Promise.all([head,repeat]),['first','first']);
  assert.deepEqual(started,['第一句。','第二句。']);
  done('second');
  assert.equal(await next,'second');
  assert.equal(await clip.get(1),'second');
  assert.deepEqual(started,['第一句。','第二句。']);
  const last = clip.get(2);
  await Promise.resolve();
  done('last');
  assert.equal(await last,'last');
});

test('挂断时立即让无响应的旧合成和排队请求失效，不重播已缓存音频', {timeout:1500}, async () => {
  const ctrl = new AbortController();
  const started:string[] = [];
  const clip = new CallVoice('第一句。第二句。第三句。', async (text, signal) => {
    assert.equal(signal, ctrl.signal);
    started.push(text);
    return started.length === 1 ? 'ok' : new Promise<string>(() => {});
  },ctrl.signal);
  assert.equal(await clip.get(0),'ok');
  const waiting = clip.get(1), queued = clip.get(2);
  await Promise.resolve();
  ctrl.abort();
  assert.deepEqual(await Promise.all([waiting,queued,clip.get(0)]),['','','']);
  assert.deepEqual(started,['第一句。','第二句。']);
});

test('单句出错仅回退该句，过大的音频不缓存、不重试，后续句子可以继续', async () => {
  let n=0;
  const clip = new CallVoice('第一句。第二句。第三句。',async () => {
    if (++n===1) throw new Error('unavailable');
    return n===2 ? 'x'.repeat(10*1024*1024) : 'ok';
  },new AbortController().signal);
  assert.equal(await clip.get(0),'');
  assert.equal(await clip.get(0),'');
  assert.equal(await clip.get(1),'');
  assert.equal(await clip.get(2),'ok');
  assert.equal(n,3);
});

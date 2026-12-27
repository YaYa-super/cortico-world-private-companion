import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { create, defaults } from '../src/index.ts';
import { isDuplicateSent } from '../src/cognition.ts';

const NOW = Date.parse('2026-12-26T15:20:00+08:00');
const at = new Date(NOW).toISOString();
const original = '到货后记得提醒我去楼下拿快递';
const reason = '有件事一直没下文：' + original;
const speech = '刚看完一个测评，Kimi K3.2 Flash 和 DeepSeek 1214 写中文比来比去，还挺有意思。';
const a = { id: 'A', bvid: 'BV1Lr4e64E1G', title: 'DeepSeek 1214 前端测评', thought: '对比 MiniMax M4 的网页效果', at, dueAt: at };
const b = { id: 'B', bvid: 'BV1xx411c7mD', title: 'Kimi K3.2 Flash 对比 DeepSeek 1214', thought: '中文口语测评', at, dueAt: at };

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const dataDir = mkdtempSync(join(tmpdir(), 'contact-topic-'));
  const w = create({ id: 'companion', dataDir, botDir: dataDir, packageDir: dataDir, repoRoot: dataDir,
    cfg: { ...defaults(), proactiveEnabled: true, qqChannelEnabled: true, biliChannelEnabled: true },
    timezone: 'Asia/Shanghai', secret: () => '', storeSecret() {}, persist() {}, async restart() {} } as never) as any;
  t.after(() => { w.memoryStore.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const { id } = w.memoryStore.add({ kind: 'thread', text: original, details: { what: original } });
  const events: any[] = [];
  w.host = { pushEvent: async (event: object) => {
    const row = { ...event, cursor: events.length + 1, contextDelivery: 'deliver' };
    events.push(row);
    return row;
  } };
  w.probeLastUser = () => null;
  w.oneBot.sendPrivate = async () => ({ message_id: 2 });
  Object.assign(w.state, { agenda: [], sleeping: false, biliWatchReviews: [{ ...a }, { ...b }],
    threadSilence: { [id]: { count: 1, at } } });
  const start = () => w.onEventsSettled([{ type: 'companion.proactive', source: 'companion',
    meta: { companionWake: reason, companionThreadId: id } }], 'delivered');
  const send = (text: string) => w.toolQqSend({ target_id: '12345', text });
  const finish = (text?: string) => {
    if (text) w.outputTap().onEvent({ type: 'response.output_text.delta', delta: text });
    w.onTurnEnded();
  };
  const reply = () => {
    w.probeLastUser = () => NOW + 1000;
    w.refreshCognitionFeedback(new Date(NOW + 2000));
  };
  const hint = (topic: string, quote: string, watch_id?: string) =>
    w.toolProactive({ action: 'topic', topic, quote, watch_id });
  return { w, id, start, send, finish, reply, events, hint };
}

test('生活提醒唤醒却聊了测评，只核销实际聊过的那条，原约定仍开放', t => {
  const { w, id, start, finish, reply } = fixture(t);
  start();
  finish(speech);
  const s = w.state;
  assert.equal(w.spokenCount(), 1);
  assert.equal(s.cognitionAwaitingReply, true);
  assert.equal(s.pendingFollowupThreadId, '');
  assert.equal(s.threadSilence[id].count, 1);
  assert.equal(w.memoryStore.openThreads(0)[0].id, id);
  assert.deepEqual(s.biliWatchReviews, [a]);
  assert.equal(s.lastCognitionContactText, speech);
  assert.equal(s.sentTexts[0].wakeReason, reason);
  assert.equal(s.sentTexts[0].originThreadId, id);
  assert.equal(s.sentTexts[0].threadId, undefined);
  assert.equal(s.sentTexts[0].watchId, b.id);
  assert.equal(s.sentTexts[0].bvid, b.bvid);
  assert.equal(isDuplicateSent(reason, s.sentTexts, NOW), false);
  assert.equal(isDuplicateSent(speech, s.sentTexts, NOW), true);
  reply();
  assert.equal(s.cognitionUnanswered, 0);
  assert.equal(s.followupReviewThreadId, '');
});

test('首句问候不抢占话题，第二句真正提及原约定才挂 follow-up', async t => {
  const { w, id, start, send, finish, reply } = fixture(t);
  start();
  await send('在嘛');
  assert.equal(w.state.cognitionAwaitingReply, true);
  assert.equal(w.state.pendingFollowupThreadId, '');
  await send('楼下的快递取了没？');
  finish();
  assert.equal(w.state.pendingFollowupThreadId, id);
  assert.equal(w.state.sentTexts[0].threadId, id);
  assert.equal(w.state.threadSilence[id], undefined);
  assert.equal(isDuplicateSent(reason, w.state.sentTexts, NOW), true);
  reply();
  assert.equal(w.state.followupReviewThreadId, id);
});

test('仅有共同模型名、泛泛寒暄或无法区分的两个候选不能核销或强挂原话头', t => {
  const { w, start, finish } = fixture(t);
  start();
  finish('刚看了个 DeepSeek 1214 测评，今天你吃饭了吗？');
  assert.deepEqual(w.state.biliWatchReviews, [a, b]);
  assert.equal(w.state.pendingFollowupThreadId, '');
});

test('成功消息中的 BV 比相似标题可靠，不消费尚未决定分享或已经过期的观看', async t => {
  const { w, start, send } = fixture(t);
  const expired = { ...b, id: 'old', at: new Date(NOW - 13 * 3_600_000).toISOString() };
  const undecided = { ...b, id: 'new', dueAt: null };
  w.state.biliWatchReviews.push(expired, undecided);
  start();
  await send('看这个 ' + b.bvid);
  w.outputTap().onAbort('停止');
  assert.deepEqual(w.state.biliWatchReviews, [a, expired, undecided]);
  assert.equal(w.state.pendingFollowupThreadId, '');
  assert.equal(w.state.sentTexts[0].watchId, b.id);
});

test('鱼鱼可用实际发出的原话说明隐晦追问，未发出的草稿无效', async t => {
  const { w, id, start, send, finish, hint } = fixture(t);
  start();
  await send('那个小盒子拆开啦？');
  await hint('original', '那个小盒子拆开啦');
  finish();
  assert.equal(w.state.pendingFollowupThreadId, id);
  start();
  await hint('original', '这句话没发出去');
  finish('昨晚做了个梦');
  assert.equal(w.state.pendingFollowupThreadId, '');
});

test('明确换题和只报候选不发送均不会替换真实回执', async t => {
  const { w, start, finish, hint } = fixture(t);
  start();
  await hint('other', '楼下的快递员');
  finish('楼下的快递员养了一只小猫。');
  assert.equal(w.state.pendingFollowupThreadId, '');
  start();
  await hint('video', '那段太有趣了', b.id);
  finish();
  assert.equal(w.spokenCount(), 1);
  assert.deepEqual(w.state.biliWatchReviews, [a, b]);
});

test('视频作为由头时带上观看编号和 BV，投递后改聊别的不能当作已分享或反复唤醒', async t => {
  const { w, finish, events } = fixture(t);
  w.state.biliWatchReviews = [{ ...b }];
  assert.equal(await w.maybeProactiveInner(new Date()), true);
  assert.equal(events[0].meta.companionWatchId, b.id);
  assert.ok(events[0].text.includes(b.bvid));
  w.onEventsSettled(events, 'delivered');
  finish('下午吃什么呀');
  assert.equal(w.state.sentTexts[0].watchId, undefined);
  assert.equal(w.state.biliWatchReviews[0].id, b.id);
  assert.equal(await w.maybeProactiveInner(new Date(NOW + 2 * 3_600_000)), false);
});

test('回合尚未结束时若收到用户回复，不能重新挂起等待', async t => {
  const { w, start, send, finish, reply } = fixture(t);
  start();
  await send('楼下的快递拿了吗');
  reply();
  finish();
  assert.equal(w.state.cognitionAwaitingReply, false);
  assert.equal(w.state.pendingFollowupThreadId, '');
});

test('仅方位、泛词或别句的问号不能触发追问，口语问法可以', async t => {
  const { w, id, start, send, finish } = fixture(t);
  start();
  await send('楼下今天热不热呀？');
  finish('快递小哥在逗猫。');
  assert.equal(w.state.pendingFollowupThreadId, '');
  start();
  finish('快递取了嘛');
  assert.equal(w.state.pendingFollowupThreadId, id);
});

test('同一轮一条问约定，另一条带 BV，两件事都能正确记下', async t => {
  const { w, id, start, send, finish } = fixture(t);
  start();
  await send('楼下的快递拿了吗？');
  finish('顺便给你看看这个 ' + b.bvid);
  assert.equal(w.state.pendingFollowupThreadId, id);
  assert.equal(w.state.sentTexts[0].watchId, b.id);
  assert.equal(w.state.sentTexts[0].threadId, id);
});

test('同一段正文先问约定再带 BV，不能漏掉前半句', t => {
  const { w, id, start, finish } = fixture(t);
  start();
  finish('楼下的快递拿了吗？顺便看看这个 ' + b.bvid);
  assert.equal(w.state.pendingFollowupThreadId, id);
  assert.equal(w.state.sentTexts[0].watchId, b.id);
});

test('宿主丢弃视频唤醒不算已经考虑过，暂缓后可再次评估', async t => {
  const { w, events } = fixture(t);
  w.state.biliWatchReviews = [{ ...a }];
  assert.equal(await w.maybeProactiveInner(new Date()), true);
  w.onEventsSettled(events, 'discarded');
  assert.equal(w.state.biliWatchReviews[0].offeredAt, undefined);
  assert.ok(Date.parse(w.state.biliWatchReviews[0].dueAt) > NOW);
  assert.equal(await w.maybeProactiveInner(new Date(NOW + 3_600_000)), true);
  assert.equal(w.spokenCount(), 0);
});

test('明确的完整标题优先于自报编号，未出现的标注无效', async t => {
  const { w, start, send, finish, hint } = fixture(t);
  start();
  await send('我看了《' + b.title + '》');
  await hint('video', b.title, a.id);
  finish();
  assert.equal(w.state.sentTexts[0].watchId, b.id);
  assert.deepEqual(w.state.biliWatchReviews, [a]);
});

test('已被考虑的视频在另一轮真正分享时仍能认出', async t => {
  const { w, start, events, finish } = fixture(t);
  w.state.biliWatchReviews = [{ ...b }];
  assert.equal(await w.maybeProactiveInner(new Date()), true);
  w.onEventsSettled(events, 'delivered');
  finish('今天风好大');
  start();
  finish(speech);
  assert.equal(w.state.sentTexts[1].watchId, b.id);
  assert.equal(w.state.biliWatchReviews.length, 0);
  assert.equal(w.state.pendingFollowupThreadId, '');
});

test('升级时只校正仍在等待、确实改聊视频的上一轮，不改主动次数且重载幂等', t => {
  const { w, id } = fixture(t);
  Object.assign(w.state, { pendingFollowupThreadId: id, pendingFollowupAt: at,
    lastCognitionContactAt: at, lastCognitionContactText: reason, cognitionAwaitingReply: true,
    sentTexts: [{ text: speech, reason, at }], spokenToday: { day: '2026-12-26', count: 2 } });
  for (let i = 0; i < 2; i++) {
    w.save(true);
    w.load();
    assert.equal(w.state.pendingFollowupThreadId, '');
    assert.equal(w.state.cognitionAwaitingReply, true);
    assert.equal(w.state.lastCognitionContactAt, at);
    assert.equal(w.spokenCount(), 2);
    assert.deepEqual(w.state.biliWatchReviews, [a]);
  }
});

test('上一轮同时提了约定和视频不能清除真实的待回复约定', t => {
  const { w, id } = fixture(t);
  Object.assign(w.state, { pendingFollowupThreadId: id, pendingFollowupAt: at,
    lastCognitionContactAt: at, lastCognitionContactText: reason, cognitionAwaitingReply: true,
    sentTexts: [{ text: '快递拿了没？ / ' + speech, reason, at }] });
  w.save(true);
  w.load();
  assert.equal(w.state.pendingFollowupThreadId, id);
});

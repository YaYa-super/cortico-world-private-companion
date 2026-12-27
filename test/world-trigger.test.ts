import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { create, defaults } from '../src/index.ts';

function world(overrides: Record<string, unknown> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-trigger-'));
  return create({
    id: 'companion',
    cfg: { ...defaults(), enabled: true, proactiveEnabled: true, ...overrides },
    timezone: 'Asia/Shanghai',
    botName: 'coo',
    botDir: dataDir,
    packageDir: dataDir,
    dataDir,
    repoRoot: dataDir,
    secret: () => '',
    storeSecret: () => {},
    persist: () => {},
    restart: async () => {},
  } as never) as unknown as {
    state: {
      energy: number;
      mood: number;
      sleeping: boolean;
      lastAgendaKey: string;
      lastSleeping: boolean;
      pendingTrigger: { key: string } | null;
    };
    scheduleProactiveTriggers: (now: Date) => void;
    decideProactive: (
      candidate: { key: string; text: string; salience: number; source: string },
      now: Date,
      input: { busy: boolean; minutesSinceUser: number | null },
    ) => { ok: boolean; score: number; reason: string; code: string; mode: string };
  };
}

test('没有计时器：低精力是事件触发出来的候选', () => {
  const w = world();
  w.state.energy = 20;
  w.state.mood = 55;
  w.state.sleeping = false;
  w.state.lastAgendaKey = '';
  w.state.lastSleeping = false;
  w.scheduleProactiveTriggers(new Date('2026-11-02T15:00:00+08:00'));
  assert.equal(w.state.pendingTrigger?.key, 'body:low-energy');
});

test('没有状态变化时不产生候选', () => {
  const w = world();
  w.state.energy = 60;
  w.state.mood = 55;
  w.state.sleeping = false;
  w.state.lastAgendaKey = '';
  w.state.lastSleeping = false;
  w.scheduleProactiveTriggers(new Date('2026-11-02T15:00:00+08:00'));
  assert.equal(w.state.pendingTrigger, null);
});

const NOW = new Date('2026-11-02T15:00:00+08:00');

test('utility：空闲时话头放行、天气不放行', () => {
  const w = world({ proactiveDecision: 'utility', proactiveClinginess: 1.3 });
  const high = w.decideProactive(
    { key: 'thread', text: '音色的 bug 还没修', salience: 0.8, source: 'thread' },
    NOW,
    { busy: false, minutesSinceUser: 120 },
  );
  assert.equal(high.mode, 'utility');
  assert.equal(high.ok, true);
  const low = w.decideProactive(
    { key: 'weather', text: '下雨了', salience: 0.3, source: 'weather' },
    NOW,
    { busy: false, minutesSinceUser: 120 },
  );
  assert.equal(low.ok, false);
});

test('utility：忙只加成本，高价值仍可过线，低价值不过', () => {
  const w = world({ proactiveDecision: 'utility' });
  const thread = w.decideProactive(
    { key: 'thread', text: '答应过他的事还没做', salience: 0.8, source: 'thread' },
    NOW,
    { busy: true, minutesSinceUser: 300 },
  );
  assert.equal(thread.ok, true);
  const social = w.decideProactive(
    { key: 'social', text: '很久没说话', salience: 0.55, source: 'social' },
    NOW,
    { busy: true, minutesSinceUser: 300 },
  );
  assert.equal(social.ok, false);
});

test('gate 模式保持旧阈值', () => {
  const w = world({ proactiveDecision: 'gate' });
  const mid = w.decideProactive(
    { key: 'm', text: '随便一条', salience: 0.4, source: 'memory' },
    NOW,
    { busy: false, minutesSinceUser: 120 },
  );
  assert.equal(mid.ok, false);
  const high = w.decideProactive(
    { key: 'h', text: '重要的事', salience: 0.8, source: 'memory' },
    NOW,
    { busy: false, minutesSinceUser: 120 },
  );
  assert.equal(high.ok, true);
  assert.equal(high.mode, 'gate');
});

test('shadow 模式行为跟 gate，分数记效用', () => {
  const w = world({ proactiveDecision: 'shadow' });
  const result = w.decideProactive(
    { key: 'm', text: '随便一条', salience: 0.4, source: 'memory' },
    NOW,
    { busy: false, minutesSinceUser: 120 },
  );
  assert.equal(result.ok, false);
  assert.equal(result.mode, 'shadow');
  assert.match(result.reason, /^\[shadow\]/);
});

type DigestWorld = {
  memoryStore: { add: (input: Record<string, unknown>) => unknown };
  memoryDigest: () => { person?: string; model?: string };
};

function personRecord(): Record<string, unknown> {
  return {
    kind: 'person',
    text: '爸爸（父女）：称呼：主人；偏好：喜欢安静。',
    details: { personId: 'main', relationLabel: '父女', preferences: ['喜欢安静'] },
  };
}

test('utility：记忆由头绕过刚聊过成本', () => {
  const w = world({ proactiveDecision: 'utility' });
  const result = w.decideProactive(
    { key: 'm', text: '忽然想起一件事', salience: 0.8, source: 'memory' },
    NOW,
    { busy: false, minutesSinceUser: 5 },
  );
  // 不绕过时 cost = 0.16 + 0.28，score ≈ 0.34；绕过只剩 0.16，score ≈ 0.62。
  assert.ok(result.score > 0.45, String(result.score));
});

test('onebot_call 只计成功的 send_*，和桌宠同一轮只计一次', async t => {
  const w = world({ qqChannelEnabled: true }) as any;
  t.after(() => w.memoryStore.close());
  const records: object[] = [];
  w.host = { store: { latestCursor: () => records.length, range: () => records } };
  w.onEventsSettled([{ type: 'companion.proactive', source: 'companion' }], 'delivered');
  w.oneBot.call = async () => { throw new Error('offline'); };
  const send = (action: string, params: object) => w.toolOneBotCall({ action, params, confirm: true });
  assert.match(await send('send_private_msg', { user_id: 1, message: '失败的消息' }), /失败/);
  assert.equal(w.spokenCount(), 0);
  w.oneBot.call = async () => ({});
  await send('get_login_info', {});
  assert.equal(w.spokenCount(), 0);
  assert.match(await send('send_private_msg', {
    user_id: 1, message: [{ type: 'text', data: { text: '饭吃了没' } }, { type: 'image', data: { file: 'x.jpg' } }],
  }), /成功/);
  assert.match(await send('send_group_msg', { group_id: 2, message: '群里说一句' }), /成功/);
  w.outputTap().onEvent({ type: 'response.output_item.added', item: { id: '4', type: 'function_call', name: 'pet_say' } });
  records.push({ cursor: 1, type: 'desktop-pet.self', source: 'desktop-pet', contextDelivery: 'archive-only',
    ts: new Date().toISOString(), meta: { kind: 'say' }, text: '喵' });
  w.onTurnEnded();
  assert.equal(w.state.sentTexts.at(-1).text, '饭吃了没 / 群里说一句 / 喵');
  assert.equal(w.spokenCount(), 1);
});

test('用户模型有内容时替代人物摘要', () => {
  const w = world() as unknown as DigestWorld;
  const before = w.memoryDigest();
  assert.equal(before.model, undefined);
  w.memoryStore.add(personRecord());
  const after = w.memoryDigest();
  assert.match(after.model ?? '', /【我对他的理解】/);
  assert.equal(after.person, undefined);
});

test('关掉用户模型后回退人物摘要', () => {
  const w = world({ userModelInPrompt: false }) as unknown as DigestWorld;
  w.memoryStore.add(personRecord());
  const digest = w.memoryDigest();
  assert.equal(digest.model, undefined);
  assert.match(digest.person ?? '', /^他：/);
});

test('心跳标明是自己的念头，刚有别的主动唤醒也不额外等待', async t => {
  const w = world({ heartbeatEnabled: true, heartbeatMinIdleMinutes: 120, heartbeatChancePercent: 8 }) as any;
  t.after(() => w.memoryStore.close());
  w.state.sleeping = false;
  w.state.lastProactiveAt = new Date(+NOW - 60_000).toISOString();
  w.probeLastUser = () => +NOW - 121 * 60_000;
  t.mock.method(Math, 'random', () => 0.01);
  const events: Array<{ text: string }> = [];
  w.host = { pushEvent: async (event: { text: string }) => {
    events.push(event);
    return { cursor: 1, contextDelivery: 'deliver' };
  }};
  const before = w.state.proactiveCount;
  assert.equal(await w.maybeHeartbeat(NOW), true);
  assert.equal(w.state.proactiveCount, before + 1);
  assert.match(events[0].text, /^【自己的念头】/);
  assert.match(events[0].text, /主人没有发来新消息/);
  assert.match(events[0].text, /可以不说/);
  assert.equal(await w.maybeHeartbeat(new Date(+NOW + 59 * 60_000)), false);
});

const DAY = 86_400_000;

function contactFixture(t: import('node:test').TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: +NOW });
  const w = world({ qqChannelEnabled: true, biliChannelEnabled: true, cognitionContactMode: 'send' }) as any;
  t.after(() => w.memoryStore.close());
  const events: any[] = [];
  w.host = {
    pushEvent: async (event: object) => {
      const row = { ...event, cursor: events.length + 1, contextDelivery: 'deliver' };
      events.push(row);
      return row;
    },
    store: {
      latestCursor: () => events.length,
      range: ({ fromCursor = 1, toCursor = Infinity }) => events.filter(e => e.cursor >= fromCursor && e.cursor <= toCursor),
    },
  };
  const candidate = (key = 'wake') => ({ key, reason: '刚醒来', source: 'body', salience: 0.95, at: new Date().toISOString() });
  Object.assign(w.state, { sleeping: false, agenda: [], pendingTrigger: candidate() });
  const advance = (minutes: number) => {
    t.mock.timers.setTime(+NOW + minutes * 60_000);
    w.refreshCognitionFeedback(new Date());
    return w.maybeProactiveInner(new Date());
  };
  const settle = () => w.onEventsSettled([events.at(-1)], 'delivered');
  const tool = (name: string) => {
    w.outputTap().onEvent({ type: 'response.output_item.added', item: { id: 'a', type: 'function_call', name } });
    w.outputTap().onEvent({ type: 'response.function_call_arguments.done', item_id: 'a', arguments: '{"script":"醒啦"}' });
  };
  return { w, advance, events, settle, tool, candidate };
}

test('普通由头唤醒后只 end_turn，三小时后也不会把鱼鱼的沉默算成主人没回', async t => {
  const { w, advance, settle, tool } = contactFixture(t);
  w.state.cognitionUnanswered = 1;
  const previous = new Date(+NOW - 7 * 3_600_000).toISOString();
  w.state.lastCognitionContactAt = previous;
  assert.equal(await advance(0), true);
  settle();
  tool('end_turn');
  w.onTurnEnded();
  await advance(181);
  assert.equal(w.state.cognitionUnanswered, 1);
  assert.equal(w.state.lastCognitionContactAt, previous);
  assert.equal(w.spokenCount(), 0);
  assert.equal(w.countToday(), 1);
});

test('唤醒额度与实际打扰分开，沉默不增加「刚主动过」成本，真发言才增加', async t => {
  const { w, advance, events, settle, tool } = contactFixture(t);
  const cost = () => w.decideProactive({ key: 'meal', text: '该吃饭了', salience: 0.8, source: 'body' },
    new Date(), { busy: false, minutesSinceUser: null }).cost;
  const before = cost();
  await advance(0);
  settle();
  tool('end_turn');
  w.onTurnEnded();
  assert.equal(cost(), before);
  events.push({ type: 'companion.proactive', source: 'companion' });
  settle();
  w.outputTap().onEvent({ type: 'response.output_text.delta', delta: '早啊。' });
  w.onTurnEnded();
  assert.ok(cost() > before);
});

test('认知联系被投递后丢弃，原本的追问和等待起点不变', async t => {
  const { w, events } = contactFixture(t);
  w.ctx.cfg.proactiveDecision = 'gate';
  const previous = new Date(+NOW - 3_600_000).toISOString();
  Object.assign(w.state, { cognitionAwaitingReply: true, pendingFollowupThreadId: 'prior', lastCognitionContactAt: previous });
  const result = await w.reviewAndSendContact({ key: 'check', text: '午后散个步', salience: 1 }, NOW, { date: '2026-11-02', minutes: 900 });
  assert.equal(result.ok, true);
  w.onEventsSettled(events, 'discarded');
  assert.equal(w.state.lastCognitionContactAt, previous);
  assert.equal(w.state.pendingFollowupThreadId, 'prior');
});

test('普通由头过期后不补发，解限仍有一次记录，状态查询与拦截一致', async t => {
  const { w, advance, events } = contactFixture(t);
  Object.assign(w.state, { cognitionUnanswered: 2, lastCognitionContactAt: new Date(+NOW - DAY + 130 * 60_000).toISOString() });
  await advance(0);
  assert.match(await w.toolProactive({}), /未回|未收/);
  await advance(121);
  assert.equal(w.state.pendingTrigger, null);
  await advance(131);
  await advance(132);
  assert.equal(events.length, 0);
  assert.equal(w.mindLog.tail(500).filter((e: any) => e.refs?.code === 'unanswered-cleared').length, 1);
});

test('未回应限制也适用于自动看桌面和空闲心跳，仍然允许低精力休息', async t => {
  const { w, events, candidate } = contactFixture(t);
  Object.assign(w.ctx.cfg, { screenEnabled: true, heartbeatEnabled: true, heartbeatMinIdleMinutes: 60 });
  Object.assign(w.state, { pendingTrigger: null, cognitionUnanswered: 2, lastCognitionContactAt: new Date(+NOW - 4 * 3_600_000).toISOString() });
  w.probeLastUser = () => +NOW - 7 * 3_600_000;
  t.mock.method(Math, 'random', () => 0.01);
  assert.equal(await w.maybeProactive(NOW), false);
  assert.equal(events.length, 0);
  assert.ok(!w.state.lastScreenProbeAt);
  w.state.pendingTrigger = candidate('body:low-energy');
  assert.equal(await w.maybeProactive(NOW), true);
  assert.equal(w.state.activity, '打盹');
});

test('等待期间认知联系不消耗重试次数，解限后恢复，其他意图正常处理', async t => {
  const { w, events } = contactFixture(t);
  w.ctx.cfg.cognitionMode = 'act';
  const item = { id: 'later', key: 'later', createdAt: NOW.toISOString(), dueAt: NOW.toISOString(),
    action: 'contact', text: '想说件事', status: 'pending', salience: 1 };
  Object.assign(w.state, { cognitionUnanswered: 2, lastCognitionContactAt: new Date(+NOW - DAY + 3_600_000).toISOString(),
    intentions: [item, { ...item, id: 'note', action: 'journal' }] });
  for (const minute of [0, 15, 30, 45]) await w.processIntentions(new Date(+NOW + minute * 60_000));
  assert.equal(w.state.intentions[0].tries ?? 0, 0);
  assert.equal(w.state.intentions[1].status, 'done');
  assert.equal(w.mindLog.tail(100, 'review').filter((e: any) => e.refs?.intentionId === item.id).length, 1);
  const later = new Date(+NOW + 3_600_000);
  w.refreshCognitionFeedback(later);
  await w.processIntentions(later);
  assert.equal(events.filter(e => e.type === 'companion.proactive').length, 1);
  assert.equal(w.state.cognitionAwaitingReply, false);
});

test('宿主只通知本插件的事件时，投递前已收到的真人消息也能排除普通回复', async t => {
  const { w, events, advance } = contactFixture(t);
  await advance(0);
  events.push({ cursor: 2, ts: NOW.toISOString(), type: 'qq.message', origin: 'external', source: 'qq', senderKey: '12345', text: '早' });
  w.onEventsSettled([events[0]], 'delivered');
  w.outputTap().onEvent({ type: 'response.output_text.delta', delta: '早呀' });
  w.onTurnEnded();
  assert.equal(w.spokenCount(), 0);
  assert.equal(w.state.cognitionAwaitingReply, false);
});

test('OneBot 单独发送图片、语音也以成功为准，记录不写入媒体数据', async t => {
  const { w, settle, advance } = contactFixture(t);
  await advance(0);
  settle();
  w.oneBot.call = async () => ({ message_id: 123 });
  const result = await w.toolOneBotCall({ action: 'send_private_msg', confirm: true,
    params: { user_id: 1, message: [{ type: 'image', data: { file: 'image-data' } }, { type: 'record', data: { file: 'voice-data' } }] } });
  assert.match(result, /成功/);
  w.onTurnEnded();
  assert.equal(w.spokenCount(), 1);
  assert.equal(w.state.cognitionAwaitingReply, true);
  assert.doesNotMatch(w.state.sentTexts.at(-1).text, /image-data|voice-data/);
});

test('主动轮引用旧 QQ 消息只计成功回执，普通引用回复不计主动', async t => {
  const { w, advance, settle } = contactFixture(t);
  const reply = () => w.toolQqReply({ message_id: '1', text: '之前的事有进展啦' });
  w.oneBot.reply = async () => ({ message_id: 2 });
  await reply();
  assert.equal(w.spokenCount(), 0);
  await advance(0);
  settle();
  w.oneBot.reply = async () => { throw new Error('offline'); };
  await reply();
  assert.equal(w.state.cognitionAwaitingReply, false);
  w.oneBot.reply = async () => ({ message_id: 3 });
  await reply();
  w.onTurnEnded();
  assert.equal(w.state.cognitionAwaitingReply, true);
  assert.equal(w.spokenCount(), 1);
});

test('只有本轮成功的桌宠回录才算发言，单独的工具参数、旧回录和动作不算', async t => {
  const { w, events, settle, tool, advance } = contactFixture(t);
  const pet = { type: 'desktop-pet.self', source: 'desktop-pet', contextDelivery: 'archive-only',
    text: '旧气泡', ts: NOW.toISOString(), meta: { kind: 'say' } };
  events.push({ ...pet, cursor: 1 });
  assert.equal(await advance(0), true);
  settle();
  tool('pet_say');
  events.push({ ...pet, cursor: 3, meta: { kind: 'motion' } });
  w.onTurnEnded();
  assert.equal(w.spokenCount(), 0);
  assert.equal(w.state.cognitionAwaitingReply, false);
  assert.equal(w.state.sentTexts.length, 0);
});

test('QQ 首次成功才开始等回复，第二条、收尾和中止均不重置，跨通道回复可解除', async t => {
  const { w, events, advance, settle } = contactFixture(t);
  await advance(0);
  settle();
  const send = () => w.toolQqSend({ target_id: '12345', text: '醒啦' });
  w.oneBot.sendPrivate = async () => { throw new Error('offline'); };
  await send();
  assert.equal(w.state.cognitionAwaitingReply, false);
  w.oneBot.sendPrivate = async () => ({});
  t.mock.timers.tick(30_000);
  await send();
  const sent = new Date().toISOString();
  assert.equal(w.state.lastCognitionContactAt, sent);
  assert.equal(w.state.cognitionAwaitingReply, true);
  t.mock.timers.tick(20_000);
  await send();
  w.outputTap().onAbort('cancel');
  assert.equal(w.state.lastCognitionContactAt, sent);
  assert.equal(w.spokenCount(), 1);
  events.push({ cursor: 2, ts: new Date().toISOString(), type: 'qq.message', origin: 'external', source: 'qq', senderKey: '12345', text: '早' });
  await advance(1);
  assert.equal(w.state.cognitionAwaitingReply, false);
});

test('连续未回复时同一由头只复核一次，换由头或次数变化重评，回复后仍遵守刚聊天静默', async t => {
  const { w, advance, events, candidate } = contactFixture(t);
  Object.assign(w.state, { cognitionUnanswered: 2, lastCognitionContactAt: new Date(+NOW - 7 * 3_600_000).toISOString() });
  const reviews = () => w.mindLog.tail(500).filter((e: any) => e.refs?.code === 'unanswered');
  for (let i = 0; i < 60; i++) await advance(i);
  assert.equal(reviews().length, 1);
  assert.equal(w.state.lastProactiveDecision.at, NOW.toISOString());
  w.state.cognitionUnanswered = 3;
  await advance(60);
  assert.equal(reviews().length, 2);
  w.state.pendingTrigger = candidate('other');
  await advance(61);
  assert.equal(reviews().length, 3);
  assert.equal(events.length, 0);
  events.push({ cursor: 1, ts: new Date().toISOString(), type: 'qq.message', origin: 'external', source: 'qq', senderKey: '12345', text: '在呢' });
  assert.equal(await advance(62), false);
  assert.equal(w.state.cognitionUnanswered, 0);
  assert.equal(await advance(63), false);
  assert.equal(w.mindLog.tail(500).filter((e: any) => e.refs?.code === 'unanswered-cleared').length, 1);
  assert.equal(await advance(80), true);
});

test('等回复期间已到期的视频分享不重复改排期，24 小时限制解除可再评估', async t => {
  const { w, advance, settle } = contactFixture(t);
  const dueAt = NOW.toISOString();
  Object.assign(w.state, { cognitionUnanswered: 2, pendingTrigger: null,
    lastCognitionContactAt: new Date(+NOW - DAY + 20 * 60_000).toISOString(),
    biliWatchReviews: [{ id: 'video1', bvid: 'BV1xx411c7mD', title: '雪', at: dueAt, dueAt }] });
  for (let i = 0; i < 20; i++) await advance(i);
  assert.equal(w.state.biliWatchReviews[0].dueAt, dueAt);
  assert.equal(await advance(20), true);
  assert.ok(w.state.biliWatchReviews[0].offeredAt);
  settle();
  w.outputTap().onEvent({ type: 'response.output_text.delta', delta: '看看下雪了 BV1xx411c7mD' });
  w.onTurnEnded();
  assert.equal(w.state.biliWatchReviews.length, 0);
  assert.equal(w.mindLog.tail(500).filter((e: any) => e.refs?.code === 'unanswered-cleared').length, 1);
});

test('从旧版加载时只撤销最后一次空唤醒造成的误计，不清空真实联系，重载不重复扣减', t => {
  const { w } = contactFixture(t);
  const sent = new Date(+NOW - 8 * 3_600_000).toISOString();
  const empty = new Date(+NOW - 4 * 3_600_000).toISOString();
  Object.assign(w.state, { sentTexts: [{ at: sent, reason: '约定', text: '早安' }],
    spokenToday: { day: '2026-11-02', count: 1 }, lastCognitionContactAt: empty, lastProactiveAt: empty,
    lastCognitionContactText: '醒来', lastProactiveReason: '醒来', cognitionUnanswered: 2 });
  w.save(true);
  w.load();
  assert.equal(w.state.cognitionUnanswered, 1);
  assert.equal(w.state.lastCognitionContactAt, sent);
  assert.equal(w.state.lastCognitionContactText, '约定');
  assert.equal(w.state.cognitionAwaitingReply, false);
  w.save(true);
  w.load();
  assert.equal(w.state.cognitionUnanswered, 1);
  assert.equal(w.spokenCount(), 1);
});

test('旧版唤醒后确实发送过的消息保留等待，未确认的桌宠语音不能续期', t => {
  const { w, events, settle, tool } = contactFixture(t);
  const sent = new Date(+NOW - 60_000).toISOString();
  const wake = new Date(+NOW - 120_000).toISOString();
  Object.assign(w.state, { sentTexts: [{ at: sent, reason: '约定', text: '早安' }],
    spokenToday: { day: '2026-11-02', count: 1 }, lastCognitionContactAt: wake, lastProactiveAt: wake,
    lastCognitionContactText: '约定', lastProactiveReason: '约定', cognitionAwaitingReply: true });
  w.save(true);
  w.load();
  assert.equal(w.state.cognitionAwaitingReply, true);
  events.push({ type: 'companion.proactive', source: 'companion' });
  settle();
  tool('sovits_speak');
  w.onTurnEnded();
  assert.equal(w.spokenCount(), 1);
});

test('旧版没有任何发言的空记录不再拦截，缺失历史的旧档保守保留', t => {
  const { w } = contactFixture(t);
  const empty = new Date(+NOW - 4 * 3_600_000).toISOString();
  Object.assign(w.state, { sentTexts: undefined, lastCognitionContactAt: empty, lastProactiveAt: empty, cognitionUnanswered: 2 });
  w.save(true);
  w.load();
  assert.equal(w.state.cognitionUnanswered, 2);
  w.state.sentTexts = [];
  w.save(true);
  w.load();
  assert.equal(w.state.cognitionUnanswered, 0);
  assert.equal(w.state.lastCognitionContactAt, '');
});

test('离线超过一天再回来清除等待，不会清零后又算一次超时', t => {
  const { w } = contactFixture(t);
  Object.assign(w.state, { cognitionAwaitingReply: true, cognitionUnanswered: 1, pendingFollowupThreadId: 'old',
    lastCognitionContactAt: new Date(+NOW - DAY - 1000).toISOString() });
  w.refreshCognitionFeedback(NOW);
  assert.equal(w.state.cognitionUnanswered, 0);
  assert.equal(w.state.cognitionAwaitingReply, false);
  assert.equal(w.state.pendingFollowupThreadId, '');
});

function threadFixture(t: import('node:test').TestContext, due?: string) {
  t.mock.timers.enable({ apis: ['Date'], now: +NOW - 10 * DAY });
  const w = world() as any;
  t.after(() => w.memoryStore.close());
  const { id } = w.memoryStore.add({ kind: 'thread', text: '旧话题测试', details: { due } });
  const events: Array<{ text: string; meta: Record<string, string> }> = [];
  w.host = { pushEvent: async (e: typeof events[number]) => {
    events.push(e);
    return { cursor: events.length, contextDelivery: 'deliver' };
  }};
  w.probeLastUser = () => null;
  Object.assign(w.state, { energy: 70, mood: 50, sleeping: false, lastSleeping: false, agenda: [] });
  function schedule(day: number) {
    const now = new Date(+NOW + day * DAY);
    t.mock.timers.setTime(+now);
    w.scheduleProactiveTriggers(now);
    return w.state.pendingTrigger;
  }
  async function wake(day: number) {
    assert.equal(schedule(day)?.threadId, id);
    assert.equal(await w.maybeProactiveInner(new Date()), true);
    const event = events.at(-1)!;
    assert.equal(event.meta.companionThreadId, id);
    w.onEventsSettled([event], 'delivered');
    return event.text;
  }
  function finish(name = 'end_turn') {
    w.outputTap().onEvent({ type: 'response.output_item.added', item: { type: 'function_call', name } });
    w.onTurnEnded();
  }
  return { w, id, schedule, wake, finish };
}

test('未回应期间不反复挑选长期话头，解除后仍可找到到期约定', t => {
  const { w, id, schedule } = threadFixture(t, NOW.toISOString());
  w.state.cognitionUnanswered = 2;
  assert.equal(schedule(0), null);
  w.state.cognitionUnanswered = 0;
  assert.equal(schedule(0)?.threadId, id);
});

test('连续主动沉默 2、3、4 次后分别退让 2、4、7 天，实际发言后恢复', async t => {
  const { w, id, schedule, wake, finish } = threadFixture(t);
  const priorities = [];
  for (const day of [0, 1, 3, 7]) {
    priorities.push(schedule(day).salience);
    await wake(day);
    finish();
    assert.ok(!w.state.pendingFollowupThreadId);
    assert.equal(w.state.cognitionAwaitingReply, false);
    if (day > 0) assert.equal(schedule(day + 1), null);
  }
  assert.equal(priorities[0], priorities[1]);
  assert.ok(priorities[1] > priorities[2] && priorities[2] > priorities[3]);
  assert.equal(schedule(13), null);
  await wake(14);
  w.outputTap().onEvent({ type: 'response.output_text.delta', delta: '后来怎么样啦？' });
  finish();
  assert.equal(w.state.threadSilence[id], undefined);
  assert.equal(w.state.pendingFollowupThreadId, id);
  assert.equal(schedule(15).salience, 0.7);
});

test('鱼鱼可以明确放下长期无进展的话题，原文保留且不再唤醒', async t => {
  const { w, id, wake, finish, schedule } = threadFixture(t);
  const text = await wake(0);
  assert.ok(text.includes(id) && text.includes('companion_thread'));
  await w.toolThread({ id, action: 'cancel' });
  finish();
  assert.equal(w.memoryStore.openThreads().length, 0);
  assert.equal(w.memoryStore.entries().find((x: { id: string }) => x.id === id).text, '旧话题测试');
  assert.equal(schedule(10), null);
});

test('明确期限的约定不因沉默降权，不引导放下', async t => {
  const { w, wake, finish, schedule } = threadFixture(t, NOW.toISOString());
  for (const day of [0, 1, 2]) {
    assert.equal(schedule(day).salience, 0.9);
    assert.doesNotMatch(await wake(day), /companion_thread/);
    finish();
  }
  assert.equal(Object.keys(w.state.threadSilence ?? {}).length, 0);
});

test('中断、尝试发 QQ 和用户同批消息不算主动沉默，更新话题后清除降权', async t => {
  const { w, id, wake, finish } = threadFixture(t);
  await wake(0);
  w.outputTap().onAbort('cancelled');
  await wake(1);
  finish('qq_send');
  await wake(2);
  w.onEventsSettled([{ type: 'companion.proactive', source: 'companion', meta: { companionThreadId: id } },
    { type: 'qq.message', source: 'qq', origin: 'external', senderKey: '123', text: '在吗' }], 'delivered');
  finish();
  assert.equal(w.state.threadSilence?.[id], undefined);
  await wake(3);
  finish();
  assert.equal(w.state.threadSilence[id].count, 1);
  await w.toolThread({ id, action: 'update', what: '新的进展' });
  assert.equal(w.state.threadSilence[id], undefined);
});

test('主动联系异常后本轮走神、认知和意图仍能执行', async t => {
  const w = world({ memoryEnabled: false }) as any;
  t.after(() => w.memoryStore.close());
  const steps: string[] = [];
  for (const method of ['syncQqChannel', 'refreshState', 'captureIncoming', 'scheduleNightly',
    'refreshCognitionFeedback', 'refreshWeather', 'refreshHolidays', 'scheduleProactiveTriggers',
    'offerIdleActivity', 'pollBiliNotices', 'remindPendingQqMedia', 'pushContext']) {
    w[method] = async () => {};
  }
  w.host = { log: { warn: (msg: string) => steps.push(msg) } };
  w.maybeProactive = async () => { throw new Error('simulated'); };
  w.maybeMuse = async () => steps.push('muse');
  w.scheduleCognition = () => steps.push('think');
  w.processIntentions = async () => steps.push('intent');
  await w.tick(true);
  assert.deepEqual(steps, ['[companion] 主动联系检查失败', 'muse', 'think', 'intent']);
});

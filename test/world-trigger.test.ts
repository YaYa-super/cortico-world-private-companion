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
  w.wakeTools = [{ id: '4', name: 'pet_say', args: JSON.stringify({ script: '喵' }) }];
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

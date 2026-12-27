import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { create, defaults } from '../src/index.ts';
import { threadDueMs } from '../src/time.ts';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-11-02T15:00:00+08:00');
const iso = (hours: number) => new Date(NOW + hours * HOUR).toISOString();

function fixture(t: TestContext, start = 0, timezone = 'Asia/Shanghai') {
  t.mock.timers.enable({ apis: ['Date'], now: NOW + start * HOUR });
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-short-promises-'));
  const w = create({
    id: 'companion', cfg: { ...defaults(), enabled: true, proactiveEnabled: true, quietStart: '00:00', quietEnd: '00:00' },
    timezone, dataDir, botDir: dataDir, packageDir: dataDir, repoRoot: dataDir,
    secret: () => '', storeSecret() {}, persist() {}, async restart() {},
  } as never) as any;
  t.after(() => {
    w.memoryStore.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  const events: any[] = [];
  w.host = { pushEvent: async (event: object) => {
    events.push(event);
    return { cursor: events.length, contextDelivery: 'deliver' };
  } };
  w.probeLastUser = () => null;
  Object.assign(w.state, { agenda: [], sleeping: false, lastSleeping: false, energy: 60, mood: 55 });
  const add = (text: string, due?: string) => w.memoryStore.add({ kind: 'thread', text, details: { due } }).id;
  const at = (hours = 0) => {
    t.mock.timers.setTime(NOW + hours * HOUR);
    w.scheduleProactiveTriggers(new Date());
    return w.state.pendingTrigger;
  };
  return { w, add, at, events };
}

test('刚写入的短期约定 24 小时内进入临期候选，含本地期限和保持沉默的选择', t => {
  const { add, at } = fixture(t);
  const id = add('一起散步', iso(24));
  const candidate = at();
  assert.equal(candidate?.key, 'thread-soon:' + id);
  assert.match(candidate.reason, /2026-11-03 15:00/);
  assert.match(candidate.reason, /沉默|不说/);
});

test('记忆工具能直接写含本地时刻的约定，普通文字不推断为期限', async t => {
  const { w, at } = fixture(t);
  const tool = w.tools().find((entry: any) => entry.name === 'companion_remember');
  assert.ok(tool.parameters.properties.details?.properties.due);
  await tool.handler({ kind: 'thread', text: '陪我买菜', details: { what: '去菜场', due: '2026-11-02 16:00' } });
  assert.match(at()?.reason, /16:00.+去菜场/);
});

test('相同时间不同约定不会因为提示前缀相似被当成同一条', async t => {
  const { w, at, add, events } = fixture(t);
  add('买蛋糕', iso(6));
  add('收衣服', iso(6));
  const first = at();
  assert.equal(await w.maybeProactiveInner(new Date()), true);
  w.onEventsSettled([events[0]], 'delivered');
  w.outputTap().onEvent({ type: 'response.output_text.delta', delta: '记得' + first.reason.slice(-3) + '呀' });
  w.onTurnEnded();
  assert.equal(w.state.sentTexts[0].threadId, first.threadId);
  const second = at(2);
  assert.notEqual(second.threadId, first.threadId);
  assert.equal(await w.maybeProactiveInner(new Date()), true);
});

test('刚改成远期的约定不从旧的认知念头提前联系', async t => {
  const { w, add, events } = fixture(t);
  const id = add('去看展览', iso(2));
  w.memoryStore.updateThread(id, { due: iso(72) });
  assert.equal(await w.pushContact('之前的约定', new Date(), id), null);
  assert.equal(events.length, 0);
});

test('一个月前逾期的旧约定不抢今天临近的约定，之后仍保留', async t => {
  const { w, add, at } = fixture(t, -31 * 24);
  const old = add('旧约定', iso(-30 * 24));
  t.mock.timers.setTime(NOW);
  const fresh = add('陪我出门', iso(1));
  assert.equal(at()?.threadId, fresh);
  assert.equal(await w.maybeProactiveInner(new Date()), true);
  assert.equal(at(0.25)?.threadId, old);
});

test('刚改期的约定到点就能被找到，远期约定即使很旧也不作为旧话题', t => {
  const { w, add, at } = fixture(t, -120);
  const id = add('取快递', iso(25));
  assert.equal(at(), null);
  w.memoryStore.updateThread(id, { due: iso(0) });
  assert.equal(at()?.key, 'thread-due:' + id);
});

test('未明确期限的普通话头仍须搁置三天，已完成和已取消的约定不参与', t => {
  const { w, add, at } = fixture(t, -72);
  const id = add('再聊聊旅行');
  w.memoryStore.updateThread(add('尝试新菜', iso(1)), { status: 'done' });
  w.memoryStore.updateThread(add('健身', iso(0)), { status: 'dropped' });
  assert.equal(at(-1), null);
  assert.equal(at(0.1)?.key, 'thread-stale:' + id);
});

test('普通候选不占住短期约定的位置，待处理的临期候选到点会切换', t => {
  const { w, add, at } = fixture(t);
  w.state.pendingTrigger = { key: 'weather', at: iso(0), reason: '下雨了', source: 'weather', salience: 0.6 };
  const id = add('预订球场', iso(1));
  assert.equal(at()?.key, 'thread-soon:' + id);
  assert.equal(at(0.5)?.at, iso(0));
  assert.equal(at(1)?.key, 'thread-due:' + id);
});

test('多条约定优先选刚到期的一条，提前想过但保持沉默可在到点时再考虑一次', async t => {
  const { w, add, at, events } = fixture(t);
  add('看展', iso(4));
  const id = add('去打球', iso(1));
  assert.equal(at()?.key, 'thread-soon:' + id);
  const wake = async () => {
    assert.equal(await w.maybeProactiveInner(new Date()), true);
    w.onEventsSettled([events.at(-1)], 'delivered');
    w.onTurnEnded();
  };
  await wake();
  assert.equal(at(0.25)?.reason.includes('看展'), true);
  assert.equal(at(1)?.key, 'thread-due:' + id);
  await wake();
  assert.notEqual(at(7.5)?.threadId, id);
  assert.equal(events.length, 2);
});

test('当天已真正提及的约定不重复，其他入口考虑过的同一话头也不额外唤醒', t => {
  const { w, add, at } = fixture(t);
  const id = add('看比赛', iso(1));
  const other = add('晨间散步', iso(2));
  Object.assign(w.state, {
    threadDay: { [id]: '2026-11-02', [other]: '2026-11-02' },
    triggerSeen: { ['thread-soon:' + id]: iso(0) },
    sentTexts: [{ threadId: id, text: '记得看比赛呀', at: iso(0) }],
  });
  assert.equal(at(2), null);
});

test('只有日期的约定按部署时区换日，不提前标记到期', t => {
  const { add, at } = fixture(t, 0, 'America/Los_Angeles');
  const id = add('买面包', '2026-11-02');
  const early = at();
  assert.equal(early?.key, 'thread-soon:' + id);
  assert.doesNotMatch(early.reason, /00:00/);
  assert.equal(at(1)?.key, 'thread-due:' + id);
});

test('无偏移的时分按部署时区解析，临期按距离排序', t => {
  const { add, at } = fixture(t, 0, 'America/New_York');
  add('读书会', '2026-11-02T16:00:00+08:00');
  const id = add('晨跑', '2026-11-02 02:15');
  assert.equal(at()?.key, 'thread-soon:' + id);
  assert.equal(at(0.25)?.key, 'thread-due:' + id);
});

test('解析期限尊重偏移和夏令时，不把无效日期或模糊描述当成明确时刻', () => {
  const tz = 'America/New_York';
  assert.equal(threadDueMs('2026-07-12 09:15', tz), Date.parse('2026-07-12T13:15Z'));
  assert.equal(threadDueMs('2026-11-02T15:00:02.045+08:00', tz), NOW + 2045);
  assert.equal(threadDueMs('2026-11-02T07:00Z', tz), NOW);
  for (const value of ['2026-02-30', '2026-11-02 25:00', '下次再看看', undefined]) {
    assert.ok(Number.isNaN(threadDueMs(value, tz)));
  }
});

test('睡眠和免打扰时到期不会消耗冷却，解除后仍能进入候选', async t => {
  const { w, add, at, events } = fixture(t);
  const id = add('帮忙收衣服', iso(0));
  Object.assign(w.ctx.cfg, { quietStart: '14:00', quietEnd: '16:00' });
  assert.equal(at(), null);
  w.state.sleeping = true;
  assert.equal(at(1), null);
  w.state.sleeping = false;
  assert.equal(at(1.25)?.key, 'thread-due:' + id);
  assert.equal(await w.maybeProactiveInner(new Date()), true);
  assert.equal(events.length, 1);
});

test('短期约定不绕过未回应限制、静默时段、用户刚聊过、唤醒间隔和每日额度', async t => {
  const { w, add, at, events } = fixture(t);
  const id = add('一同看日落', iso(0));
  w.state.cognitionUnanswered = 2;
  assert.equal(at(), null);
  w.state.cognitionUnanswered = 0;
  w.probeLastUser = () => NOW - 60_000;
  assert.equal(at()?.threadId, id);
  assert.equal(await w.maybeProactiveInner(new Date()), false);
  w.probeLastUser = () => null;
  w.state.lastProactiveAt = iso(-0.25);
  assert.equal(await w.maybeProactiveInner(new Date()), false);
  w.state.lastProactiveAt = null;
  Object.assign(w.ctx.cfg, { quietStart: '14:00', quietEnd: '16:00' });
  assert.equal(await w.maybeProactiveInner(new Date()), false);
  assert.equal(at(0.1), null);
  w.state.proactiveCount = w.ctx.cfg.proactiveDailyCap;
  add('看直播', iso(1));
  assert.ok(at(2));
  assert.equal(await w.maybeProactiveInner(new Date()), false);
  assert.equal(events.length, 0);
});

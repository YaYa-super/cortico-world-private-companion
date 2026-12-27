import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { create, defaults } from '../src/index.ts';
import { advance, createInitialState } from '../src/state.ts';
import { buildContextText, contextSignature } from '../src/context.ts';

const tz = 'Asia/Shanghai';
const cfg = { ...defaults(), sleepStart: '23:30', sleepEnd: '07:00' };
const at = (time: string, date = 20) => new Date('2026-12-' + date + 'T' + time + '+08:00');
const direct = { type: 'desktop-pet.message', source: 'desktop-pet', senderKey: 'desktop-pet.text',
  text: '还醒着吗', origin: 'external', contextDelivery: 'deliver' };

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: +at('23:20') });
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-sleep-'));
  const w = create({ id: 'companion', cfg, dataDir, botDir: dataDir, packageDir: dataDir,
    repoRoot: dataDir, timezone: tz, secret: () => '', storeSecret() {}, persist() {}, async restart() {} } as never) as any;
  t.after(() => { w.memoryStore.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const events: any[] = [];
  w.host = { store: { latestCursor: () => events.length,
    range: ({ fromCursor = 1 }) => events.slice(fromCursor - 1) } };
  const turn = (start: Date, end: Date, extra: Record<string, unknown> = {}) => {
    events.push({ ...direct, cursor: events.length + 1, ts: start.toISOString(), ...extra });
    t.mock.timers.setTime(+end);
    w.onTurnEnded();
  };
  return { w, turn };
}

test('睡眠期间按聊天实际交集记账，跨午夜、重载和内部回合不重复计', t => {
  const { w, turn } = fixture(t);
  turn(at('23:28'), at('23:32'));
  assert.equal(w.state.sleepDebtMinutes, 2);
  turn(at('23:58'), at('00:03', 21));
  assert.equal(w.state.sleepDebtMinutes, 7);
  w.save(true);
  w.load();
  t.mock.timers.setTime(+at('00:04', 21));
  w.onTurnEnded();
  assert.equal(w.state.sleepDebtMinutes, 7);
  turn(at('00:05', 21), at('00:08', 21));
  assert.equal(w.state.sleepDebtMinutes, 12);
  turn(at('06:58', 21), at('07:03', 21));
  assert.equal(w.state.sleepDebtMinutes, 14);
});

test('不把普通群聊、系统消息、自己发言和白天互动记成夜间打扰', t => {
  const { w, turn } = fixture(t);
  turn(at('23:21'), at('23:23'));
  turn(at('23:31'), at('23:32'), { source: 'qq', type: 'qq.message', senderKey: '12345', contextDelivery: 'archive-only' });
  turn(at('23:33'), at('23:34'), { text: '[系统] 记录时间' });
  turn(at('23:35'), at('23:36'), { meta: { fromSelf: true } });
  assert.equal(w.state.sleepDebtMinutes, 0);
  turn(at('23:37'), at('23:39'), { source: 'qq', type: 'qq.message', senderKey: '12345' });
  assert.equal(w.state.sleepDebtMinutes, 2);
  assert.equal(w.state.sleeping, true);
  assert.equal(w.state.pendingTrigger, null);
});

test('有欠觉次日少些精力，正常夜间睡眠不重复冲抵欠觉', t => {
  const { w, turn } = fixture(t);
  const rested = structuredClone(w.state);
  turn(at('23:30'), at('23:40'));
  turn(at('23:42'), at('23:50'));
  const morning = at('07:15', 21);
  advance(rested, morning, tz, cfg);
  advance(w.state, morning, tz, cfg);
  assert.equal(w.state.sleepDebtMinutes, 20);
  assert.ok(w.state.energy < rested.energy);
  assert.equal(w.state.sleeping, false);
});

test('午间选择补觉，按已经休息的分钟逐步抵扣，重载和重复刷新不额外扣', () => {
  const s = createInitialState(at('12:30'), tz, cfg);
  s.sleepDebtMinutes = 45;
  advance(s, at('12:45'), tz, cfg);
  assert.equal(s.activity, '补觉');
  assert.equal(s.sleepDebtMinutes, 45);
  advance(s, at('12:55'), tz, cfg);
  const loaded = structuredClone(s);
  advance(loaded, at('12:55'), tz, cfg);
  assert.equal(loaded.sleepDebtMinutes, 35);
  advance(loaded, at('14:00'), tz, cfg);
  assert.equal(loaded.sleepDebtMinutes, 15);
  assert.equal(loaded.restUntil, '');
});

test('午间补觉不挤占手工安排，已有明确打盹按实抵扣且不透支', () => {
  const s = createInitialState(at('12:30'), tz, cfg);
  s.sleepDebtMinutes = 12;
  s.agenda = [{ time: '12:20', title: '一起画画', place: '书房' }];
  advance(s, at('12:45'), tz, cfg);
  assert.equal(s.activity, '一起画画');
  assert.equal(s.sleepDebtMinutes, 12);
  s.restUntil = at('13:15').toISOString();
  s.activity = '打盹';
  advance(s, at('12:52'), tz, cfg);
  assert.equal(s.sleepDebtMinutes, 5);
  advance(s, at('13:32'), tz, cfg);
  assert.equal(s.sleepDebtMinutes, 0);
});

test('午睡被直接聊天打断，只抵扣聊天前的部分，不反复开始午睡', t => {
  const { w, turn } = fixture(t);
  w.state.sleepDebtMinutes = 40;
  advance(w.state, at('12:45', 21), tz, cfg);
  turn(at('12:50', 21), at('12:53', 21));
  advance(w.state, at('13:03', 21), tz, cfg);
  assert.equal(w.state.sleepDebtMinutes, 35);
  assert.equal(w.state.restUntil, '');
});

test('欠觉提示只描述角色自身，负债分钟小变动不重复推上下文', () => {
  const now = at('08:00');
  const state = createInitialState(now, tz, cfg);
  const input = { state, cfg, tz, now, profile: undefined, profileKey: 'main', journal: [] };
  const fresh = contextSignature(input);
  state.sleepDebtMinutes = 45;
  const tired = contextSignature(input);
  assert.notEqual(tired, fresh);
  assert.match(buildContextText(input), /补觉/);
  state.sleepDebtMinutes = 46;
  assert.equal(contextSignature(input), tired);
});

test('明确手排的午睡按已执行时间抵扣，下一件事开始就结束', () => {
  const manual = { ...cfg, agendaEnabled: false };
  const state = createInitialState(at('12:00'), tz, manual);
  state.sleepDebtMinutes = 40;
  state.agenda = [
    { time: '12:10', title: '午睡', place: '床' },
    { time: '12:30', title: '出门', place: '门口' },
  ];
  advance(state, at('12:10'), tz, manual);
  advance(state, at('12:30'), tz, manual);
  assert.equal(state.activity, '出门');
  assert.equal(state.sleepDebtMinutes, 20);
});

test('欠觉超过一小时会早些想休息，休息候选不会主动发消息', async t => {
  const { w } = fixture(t);
  const now = at('15:00', 21);
  t.mock.timers.setTime(+now);
  w.ctx.cfg = { ...cfg, proactiveEnabled: true };
  Object.assign(w.state, { energy: 30, sleepDebtMinutes: 80, agenda: [], sleeping: false });
  w.scheduleProactiveTriggers(now);
  assert.equal(w.state.pendingTrigger?.key, 'body:low-energy');
  await w.maybeProactiveInner(now);
  assert.equal(w.state.activity, '打盹');
  assert.equal(w.state.proactiveCount, 0);
});

test('白天角色手动设置状态后查看状态不丢失活动', async t => {
  const { w } = fixture(t);
  await w.toolState({ action: 'update', activity: '剪纸', location: '书桌' });
  assert.match(await w.toolState({ action: 'get' }), /剪纸/);
});

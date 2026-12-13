import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { create } from '../src/index.ts';
import type { MemoryStore } from '../src/memory-store.ts';
import { companionDefaults } from '../src/config.ts';
import { buildContextText, contextSignature, type ContextInput } from '../src/context.ts';
import { SnapshotPusher } from '../src/snapshot.ts';
import { createInitialState } from '../src/state.ts';

function example(): ContextInput {
  const now = new Date('2026-12-01T12:04:00+08:00');
  const tz = 'Asia/Shanghai';
  const cfg = { ...companionDefaults(), agendaEnabled: false };
  const state = createInitialState(now, tz, cfg);
  state.energy = 89;
  state.agenda = [{ time: '12:12', title: '拼模型', place: '书桌' }];
  return { state, cfg, tz, now, profile: undefined, profileKey: 'main', journal: [],
    memory: { rules: [], recent: ['之前的事', '另一件事'] } };
}

test('时间跨五分钟、精力小幅波动、措辞和最近记忆顺序变化都不重推', async () => {
  const input = example();
  const messages: string[] = [];
  const sink = new SnapshotPusher({ push: async text => messages.push(text), withdraw: async () => false });
  const push = () => sink.maybePush(contextSignature(input), buildContextText(input));
  await push();
  input.now = new Date(input.now.getTime() + 60_000);
  input.state.energy = 87;
  input.state.activity = '看窗外';
  input.state.location = '窗边';
  input.memory!.recent.reverse();
  input.memory!.conversationStats = '今天有 3 条对话（12:01–12:05）';
  await push();
  assert.equal(messages.length, 1);
  input.now = new Date('2026-12-01T12:12:00+08:00');
  await push();
  assert.equal(messages.length, 2);
  assert.match(messages[1], /今日：.*拼模型.*现在/);
  assert.match(messages[1], /精力 87/);
  assert.match(messages[1], /今天有 3 条对话/);
  input.memory!.recent[0] = '修正后的记忆';
  input.journal.push({ ts: input.now.toISOString(), kind: '日记', text: '今天补上一笔' });
  await push();
  assert.equal(messages.length, 2);
  input.memory!.rules.push('新的约定');
  await push();
  assert.equal(messages.length, 3);
  assert.match(messages[2], /修正后的记忆/);
  assert.match(messages[2], /今天补上一笔/);
});

test('世界实测：连续记事和切换 QQ、桌宠随下次状态刷新，规则立即同步', async t => {
  const now = Date.parse('2026-12-01T12:00:00+08:00');
  t.mock.timers.enable({ apis: ['Date'], now });
  const dir = mkdtempSync(join(tmpdir(), 'companion-context-replay-'));
  const cfg = { ...companionDefaults(), enabled: true, agendaEnabled: false, proactiveEnabled: false };
  const world = create({ id: 'companion', cfg, timezone: 'Asia/Shanghai', dataDir: dir, botDir: dir } as never);
  const internal = world as unknown as { memoryStore: MemoryStore; pushContext(): Promise<void> };
  const messages: string[] = [];
  t.after(async () => { await world.stop(); rmSync(dir, { recursive: true, force: true }); });
  await world.start({
    log: { info() {}, warn() {}, error() {} },
    store: { latestCursor: () => 0, range: () => [] },
    pushEvent: async (e: { type: string; text: string }) => {
      if (e.type === 'companion.context') messages.push(e.text);
      return { cursor: messages.length, contextDelivery: 'deliver' };
    },
    withdrawPending: async () => false,
  } as never);
  assert.equal(messages.length, 1);
  for (let i = 1; i <= 18; i++) {
    t.mock.timers.tick(60_000);
    const scope = i % 2 ? 'qq:12345' : 'desktop-pet.text';
    internal.memoryStore.appendEvent({ scope, text: '聊天' + i, source: scope });
    internal.memoryStore.add({ kind: 'fact', scope, text: '新记下的事' + i });
    internal.memoryStore.add({ kind: 'episode', scope, text: '今天的经历' + i, importance: 0.85 });
    await internal.pushContext();
  }
  assert.equal(messages.length, 1, '18 次混合记忆更新后的累计推送数');
  internal.memoryStore.add({ kind: 'rule', text: '晚上记得戴耳机' });
  await internal.pushContext();
  await internal.pushContext();
  assert.equal(messages.length, 2);
  assert.match(messages[1], /晚上记得戴耳机/);
  assert.match(messages[1], /新记下的事18/);
});

test('交接期间正在推送的旧签名不会吞掉新会话的第一份快照', async () => {
  let complete!: (cursor: number) => void;
  let calls = 0;
  const sink = new SnapshotPusher({
    push: () => ++calls === 1 ? new Promise(resolve => { complete = resolve; }) : Promise.resolve(2),
    withdraw: async () => false,
  });
  const pushing = sink.maybePush('a', 'A');
  sink.invalidate();
  complete(1);
  await pushing;
  assert.equal(await sink.maybePush('a', 'A'), true);
  assert.equal(await sink.maybePush('a', 'A'), false);
});

test('入睡、低精力、规则更新和换日分别改变指纹', () => {
  const input = example();
  let previous = contextSignature(input);
  for (const change of [
    () => { input.state.sleeping = true; }, () => { input.state.energy = 24; },
    () => { input.memory!.rules.push('重要约定'); }, () => { input.now = new Date(input.now.getTime() + 86_400_000); },
  ]) {
    change();
    const signature = contextSignature(input);
    assert.notEqual(signature, previous);
    previous = signature;
  }
});

test('旧快照撤回成功但新快照投递失败，状态回到旧值也能重试', async () => {
  const sent: string[] = [];
  const sink = new SnapshotPusher({
    push: async text => text === 'B' ? null : sent.push(text),
    withdraw: async () => true,
  });
  await sink.maybePush('a', 'A');
  await sink.maybePush('b', 'B');
  await sink.maybePush('a', 'A');
  assert.deepEqual(sent, ['A', 'A']);
});

test('停止期间才返回的快照会撤回，关闭后没有悬挂快照', async () => {
  let release!: (n: number) => void;
  const removed: number[] = [];
  const sink = new SnapshotPusher({
    push: () => new Promise(resolve => { release = resolve; }),
    withdraw: async id => { removed.push(id); return true; },
  });
  const pending = sink.maybePush('x', 'text');
  const closing = sink.close();
  release(9);
  await closing;
  assert.deepEqual(removed, [9]);
  assert.equal(await pending, false);
  assert.equal(sink.hasPending, false);
});

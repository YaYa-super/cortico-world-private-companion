import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { create, defaults } from '../src/index.ts';

test('proactive 回执：有可见正文才算 spoken', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-tap-'));
  const w = create({
    id: 'companion',
    cfg: { ...defaults(), enabled: true, proactiveEnabled: false, memoryCapture: false },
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
  } as never) as never as {
    start(host: unknown): Promise<void>;
    stop(): Promise<void>;
    tools(): Array<{ name: string; handler: (a: Record<string, unknown>, c: unknown) => Promise<unknown> }>;
    outputTap(): { onEvent(e: unknown): void };
    onTurnEnded(): void;
    onEventsSettled(e: Array<{type:string;source:string;meta?:Record<string,unknown>}>, o: 'delivered'|'discarded'): void;
    state: { sentTexts: Array<{ text: string }> };
  };
  const host = {
    pushEvent: async () => ({ cursor: 1, contextDelivery: 'deliver' }),
    pushDeferred: () => {},
    store: {
      range: () => [], latestCursor: () => 0, get: () => undefined,
      around: () => [], grep: () => [],
    },
    withdrawPending: async () => true,
    modelFacts: {},
    blob: () => null,
    reportUsage: () => {},
    log: { info: () => {}, warn: () => {}, error: () => {} },
  };
  await w.start(host);
  const tool = w.tools().find((item) => item.name === 'companion_proactive');
  assert.ok(tool);
  const out = await tool.handler({ action: 'trigger' }, {});
  assert.match(String(out), /唤醒/);
  w.onEventsSettled([{ type: 'companion.proactive', source: 'companion', meta: { companionWake: '测试' } }], 'delivered');
  w.outputTap().onEvent({ type: 'response.output_text.delta', delta: '我在。' });
  w.onTurnEnded();
  assert.equal(w.state.sentTexts.at(-1)?.text, '我在。');
  const mind = readFileSync(join(dataDir, 'private-companion', 'mind.jsonl'), 'utf8');
  assert.match(mind, /spoken/);
  await w.stop();
});


test('proactive 回执：没有可见正文只记 silent，不写 sentTexts', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-tap-silent-'));
  const w = create({
    id: 'companion',
    cfg: { ...defaults(), enabled: true, proactiveEnabled: false, memoryCapture: false },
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
  } as never) as never as {
    start(host: unknown): Promise<void>;
    stop(): Promise<void>;
    tools(): Array<{ name: string; handler: (a: Record<string, unknown>, c: unknown) => Promise<unknown> }>;
    outputTap(): { onEvent(e: unknown): void };
    onTurnEnded(): void;
    onEventsSettled(e: Array<{type:string;source:string;meta?:Record<string,unknown>}>, o: 'delivered'|'discarded'): void;
    state: { sentTexts: Array<{ text: string }> };
  };
  const host = {
    pushEvent: async () => ({ cursor: 1, contextDelivery: 'deliver' }),
    pushDeferred: () => {},
    store: {
      range: () => [], latestCursor: () => 0, get: () => undefined,
      around: () => [], grep: () => [],
    },
    withdrawPending: async () => true,
    modelFacts: {},
    blob: () => null,
    reportUsage: () => {},
    log: { info: () => {}, warn: () => {}, error: () => {} },
  };
  await w.start(host);
  const tool = w.tools().find((item) => item.name === 'companion_proactive');
  assert.ok(tool);
  await tool.handler({ action: 'trigger' }, {});
  w.onEventsSettled([{ type: 'companion.proactive', source: 'companion', meta: { companionWake: '测试' } }], 'delivered');
  w.outputTap().onEvent({ type: 'response.output_item.added', item: { type: 'function_call' } });
  w.onTurnEnded();
  assert.equal(w.state.sentTexts.length, 0);
  const mind = readFileSync(join(dataDir, 'private-companion', 'mind.jsonl'), 'utf8');
  assert.match(mind, /silent/);
  await w.stop();
});


test('pet_say 成功回录后算 spoken，按实际显示时间等回复', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-tap-say-'));
  const records: object[] = [];
  const w = create({
    id: 'companion',
    cfg: { ...defaults(), enabled: true, proactiveEnabled: false, memoryCapture: false },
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
  } as never) as never as {
    start(host: unknown): Promise<void>;
    stop(): Promise<void>;
    tools(): Array<{ name: string; handler: (a: Record<string, unknown>, c: unknown) => Promise<unknown> }>;
    outputTap(): { onEvent(e: unknown): void };
    onTurnEnded(): void;
    onEventsSettled(e: Array<{type:string;source:string;meta?:Record<string,unknown>}>, o: 'delivered'|'discarded'): void;
    state: { sentTexts: Array<{ text: string }>; lastCognitionContactAt: string; cognitionAwaitingReply: boolean };
  };
  const host = {
    pushEvent: async () => ({ cursor: 1, contextDelivery: 'deliver' }),
    pushDeferred: () => {},
    store: {
      range: () => records, latestCursor: () => records.length, get: () => undefined,
      around: () => [], grep: () => [],
    },
    withdrawPending: async () => true,
    modelFacts: {},
    blob: () => null,
    reportUsage: () => {},
    log: { info: () => {}, warn: () => {}, error: () => {} },
  };
  await w.start(host);
  const tool = w.tools().find((item) => item.name === 'companion_proactive');
  assert.ok(tool);
  await tool.handler({ action: 'trigger' }, {});
  w.onEventsSettled([{ type: 'companion.proactive', source: 'companion', meta: { companionWake: '测试' } }], 'delivered');
  w.outputTap().onEvent({ type: 'response.output_item.added', item: { id: 'c1', type: 'function_call', name: 'pet_say' } });
  w.outputTap().onEvent({ type: 'response.function_call_arguments.delta', item_id: 'c1', delta: '{"script":"我在。"}' });
  const ts = new Date().toISOString();
  records.push({ cursor: 1, type: 'desktop-pet.self', source: 'desktop-pet', contextDelivery: 'archive-only',
    ts, text: '我在。', meta: { kind: 'say' } });
  w.onTurnEnded();
  assert.equal(w.state.sentTexts.at(-1)?.text, '我在。');
  assert.equal(w.state.lastCognitionContactAt, ts);
  assert.equal(w.state.cognitionAwaitingReply, true);
  const mind = readFileSync(join(dataDir, 'private-companion', 'mind.jsonl'), 'utf8');
  assert.match(mind, /spoken/);
  await w.stop();
});

test('今日主动只计算实际开口轮次，QQ 成功才算，和唤醒额度分开', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-contact-count-'));
  const ctx = { id: 'companion', cfg: { ...defaults(), qqChannelEnabled: true, proactiveDailyCap: 4 },
    timezone: 'Asia/Shanghai', dataDir, botDir: dataDir, packageDir: dataDir, repoRoot: dataDir,
    secret: () => '', storeSecret() {}, persist() {}, async restart() {} };
  const w = create(ctx as never) as any;
  t.after(() => w.memoryStore.close());
  const count = async () => (await w.webUi().invoke('life', 'overview', [])).proactiveToday;
  const wake = () => w.onEventsSettled([{ type: 'companion.proactive', source: 'companion' }], 'delivered');
  const send = (voice = false) => w.toolQqSend({ target_id: '12345', text: voice ? '语音问候' : '想你了', voice });
  w.state.proactiveCount = 4;
  wake();
  w.onTurnEnded();
  assert.equal(await count(), 0);
  w.oneBot.sendPrivate = async () => { throw new Error('offline'); };
  wake();
  assert.match(await send(), /发送失败/);
  w.onTurnEnded();
  assert.equal(await count(), 0);
  w.oneBot.sendPrivate = async () => ({});
  await send();
  w.onTurnEnded();
  assert.equal(await count(), 0);
  w.onEventsSettled([
    { type: 'companion.proactive', source: 'companion' },
    { type: 'qq.message', source: 'qq', origin: 'external', senderKey: '12345', text: '在吗' },
  ], 'delivered');
  await send();
  w.onTurnEnded();
  assert.equal(await count(), 0);
  wake();
  await send();
  await send();
  w.onTurnEnded();
  assert.equal(await count(), 1);
  assert.equal(w.state.sentTexts.at(-1).text, '想你了');
  w.previewVoice = async () => 'UklGRg==';
  w.oneBot.sendVoice = async () => ({});
  wake();
  await send(true);
  w.outputTap().onAbort('interrupted after send');
  assert.equal(await count(), 2);
  assert.match(readFileSync(join(dataDir, 'private-companion', 'mind.jsonl'), 'utf8'), /语音问候/);
  for (let i = 0; i < 21; i++) {
    wake();
    w.outputTap().onEvent({ type: 'response.output_text.delta', delta: '你好' });
    w.onTurnEnded();
  }
  assert.equal(await count(), 23);
  assert.equal(w.countToday(), 4);
  assert.equal(w.webUi().badges.find((b: any) => b.label === '今日主动').value, '23 次');
  w.memoryStore.close();
  const next = create(ctx as never) as any;
  t.after(() => next.memoryStore.close());
  assert.equal((await next.webUi().invoke('life', 'overview', [])).proactiveToday, 23);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 86400000 });
  assert.equal((await next.webUi().invoke('life', 'overview', [])).proactiveToday, 0);
});

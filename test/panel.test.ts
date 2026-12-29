import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { create, defaults } from '../src/index.ts';
import { COMPANION_CONFIG_GROUPS } from '../src/config.ts';

function world(extraCfg: Record<string, unknown> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-panel-'));
  return create({
    id: 'companion',
    cfg: { ...defaults(), enabled: true, ...extraCfg },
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
    dataDir: string;
    oneBot: import('../src/channels/onebot.ts').OneBotChannel;
    memoryStore: { add: (input: Record<string, unknown>) => unknown };
    invokeMemoryPanel: (panel: string, method: string, args: unknown[]) => Promise<Record<string, unknown>>;
    decideProactive: (...args: unknown[]) => Record<string, unknown>;
    webUi: () => { panels: Array<{ id: string; title: string }> };
    invokeQqPanel: (method: string, args: unknown[]) => Promise<Record<string, unknown>>;
    invokeBiliPanel: (method: string, args: unknown[]) => Promise<Record<string, unknown>>;
    tools: () => Array<{ name: string; handler: (args: Record<string, unknown>) => Promise<{ text?: string; failed?: boolean }> }>;
  };
}

const person = {
  kind: 'person',
  text: '爸爸（父女）：称呼：主人；偏好：喜欢安静。',
  details: { personId: 'main', relationLabel: '父女', preferences: ['喜欢安静'], closeness: 0.8 },
  importance: 0.9,
};
const episode = {
  kind: 'episode',
  text: '今天一起看了《五分钟学会做白饭》。',
  details: { userEmotion: { label: '开心', intensity: 0.7 } },
  importance: 0.7,
};

test('dashboard 返回此刻/关系/模型/时间线', async () => {
  const w = world();
  w.memoryStore.add(person);
  w.memoryStore.add(episode);
  const dash = await w.invokeMemoryPanel('life', 'dashboard', []);
  assert.equal((dash.now as Record<string, unknown>).date.length, 10);
  assert.ok((dash.relationship as Record<string, unknown>).daysTogether >= 1);
  assert.ok(Array.isArray(dash.model));
  assert.ok((dash.model as unknown[]).length >= 1);
  assert.ok(Array.isArray(dash.timeline));
  assert.ok(Array.isArray(dash.mind));
  assert.equal((dash.memory as Record<string, unknown>).records, 2);
});

test('日记按部署时区分页，旧记录和当天追记都保留完整原文', async (t) => {
  const now = new Date('2026-12-06T23:58:00+08:00');
  t.mock.timers.enable({ apis: ['Date'], now });
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-journal-'));
  t.after(() => rmSync(dataDir, { recursive: true, force: true }));
  const dir = join(dataDir, 'private-companion');
  mkdirSync(dir, { recursive: true });
  const yesterday = { ts: '2026-12-05T15:59:00.000Z', kind: '梦', text: '昨天的梦' };
  const morning = { ts: '2026-12-05T16:01:00.000Z', kind: '日记', text: '今天第一笔\n原来的第二行' };
  const legacy = Array.from({ length: 6 }, (_, index) => ({
    ts: `2026-12-06T0${index}:00:00.000Z`, kind: '生活手记', text: `旧手记 ${index}`,
  }));
  writeFileSync(join(dir, 'journal.jsonl'), [yesterday, morning, ...legacy].map(entry => JSON.stringify(entry)).join('\n') + '\n');
  const w = create({
    id: 'companion', cfg: { ...defaults(), enabled: true }, timezone: 'Asia/Shanghai', dataDir, botDir: dataDir,
  } as never) as unknown as ReturnType<typeof world>;
  const journal = w.tools().find(tool => tool.name === 'companion_journal')!;
  const original = '看完了第二集。\n\n  接着记一笔。';
  await journal.handler({ action: 'write', text: original });
  const dashboard = await w.invokeMemoryPanel('life', 'dashboard', []);
  const page = dashboard.journalDay as { date: string; older: string; newer: string | null; entries: Array<{ ts: string; time: string; text: string }> };
  assert.equal(page.date, '2026-12-06');
  assert.equal(page.older, '2026-12-05');
  assert.equal(page.newer, null);
  assert.equal(page.entries.length, 8);
  assert.deepEqual(page.entries.map(({ text }) => text), [morning.text, ...legacy.map(entry => entry.text), original]);
  assert.equal(page.entries[0].time, '00:01');
  assert.equal(page.entries.at(-1)?.ts, now.toISOString());
  const oldPage = await w.invokeMemoryPanel('life', 'journal_day', [page.older]);
  assert.equal(oldPage.newer, page.date);
  assert.deepEqual((oldPage.entries as Array<{ text: string }>).map(entry => entry.text), [yesterday.text]);

  const today = String(await journal.handler({ action: 'today' }));
  assert.ok(today.includes(morning.text) && today.includes(original));
  assert.ok(!today.includes(yesterday.text));
  t.mock.timers.tick(2 * 60_000);
  assert.equal(String(await journal.handler({ action: 'today' })), '今天还没有日记。');
  await journal.handler({ action: 'write', kind: '生活手记', text: '新一天的第一笔' });
  const after = await w.invokeMemoryPanel('life', 'dashboard', []);
  assert.equal((after.journalDay as typeof page).date, '2026-12-07');
  assert.equal((after.journalDay as typeof page).entries.length, 1);
  assert.ok(String(await journal.handler({ action: 'read', limit: 1 })).includes('新一天的第一笔'));
});

test('constellation 返回节点/边，并且包含人物节点', async () => {
  const w = world();
  w.memoryStore.add(person);
  w.memoryStore.add(episode);
  w.memoryStore.add({ ...episode, text: '第二件事', details: {}, tags: ['日常'] });
  const graph = await w.invokeMemoryPanel('life', 'constellation', []);
  const nodes = graph.nodes as Array<Record<string, unknown>>;
  const edges = graph.edges as Array<Record<string, unknown>>;
  assert.equal(nodes.length, 3);
  assert.ok(nodes.some((node) => node.kind === 'person'));
  assert.ok(Array.isArray(edges));
  assert.equal(graph.total, 3);
});

test('search 全库返回全文/标签/重要度，供新面板展示', async () => {
  const w = world();
  w.memoryStore.add({ ...episode, text: '今天一起加班到很晚，他说有点累。', tags: ['工作', '加班'], importance: 0.82 });
  const result = await w.invokeMemoryPanel('life', 'search', ['加班', '*', 50]);
  const hits = result.hits as Array<Record<string, unknown>>;
  assert.equal(hits.length, 1);
  assert.match(String(hits[0].text), /加班/);
  assert.equal(hits[0].importance, 0.82);
  assert.deepEqual(hits[0].tags, ['工作', '加班']);
});

test('merges 返回合并摘要，供新面板撤销', async () => {
  const w = world();
  const added = w.memoryStore.add({
    ...episode,
    text: '两条原文合并成的一条摘要。',
    tags: ['merge'],
    details: { merged: true, mergedCount: 2, mergedFrom: ['a', 'b'] },
  }) as { id: string };
  const result = await w.invokeMemoryPanel('life', 'merges', []);
  const merges = result.merges as Array<Record<string, unknown>>;
  assert.equal(merges.length, 1);
  assert.equal(merges[0].id, added.id);
  assert.equal(merges[0].count, 2);
});

test('QQ/B站面板和工具默认关闭，打开可选开关后才出现', async () => {
  const off = world();
  assert.deepEqual(off.webUi().panels.map((panel) => panel.id), ['life', 'call', 'chess', 'settings']);
  assert.equal(off.webUi().panels.find(panel => panel.id === 'chess')?.title, '棋室');
  assert.deepEqual((off.webUi() as { config?: unknown[] }).config, []);
  assert.equal(off.tools().some((tool) => tool.name.startsWith('qq_')), false);
  const offRecent = await off.tools().find((tool) => tool.name === 'qq_recent')?.handler({});
  assert.equal(offRecent, undefined);
  const on = world({ qqChannelEnabled: true, biliChannelEnabled: true });
  assert.deepEqual(on.webUi().panels.map((panel) => panel.id), ['life', 'call', 'chess', 'qq', 'bili', 'settings']);
  const onNames = on.tools().map((tool) => tool.name);
  assert.ok(onNames.includes('qq_status'));
  assert.ok(onNames.includes('qq_recent'));
  assert.ok(onNames.includes('bili_search'));
  assert.ok(onNames.includes('bili_info'));
  assert.ok(onNames.includes('qq_view_image'));
  assert.ok(onNames.includes('qq_media_note'));
  assert.ok(onNames.includes('qq_actions'));
  assert.ok(onNames.includes('qq_call'));
  assert.ok(onNames.includes('qq_receive'));
  const catalog = await on.tools().find((tool) => tool.name === 'qq_actions')?.handler({ query: '群', limit: 5 });
  assert.match(String(catalog), /群/);
  const blocked = await on.tools().find((tool) => tool.name === 'qq_call')?.handler({ action: 'set_restart', confirm: true });
  assert.match(String(blocked), /禁用/);
  const qqStatus = await on.tools().find((tool) => tool.name === 'qq_status')?.handler({});
  assert.match(String(qqStatus), /QQ/);
  const qq = await on.invokeQqPanel('status', []);
  assert.equal((qq.status as Record<string, unknown>).state, 'disabled');
  assert.ok(Array.isArray(qq.recent));
  const bili = await on.invokeBiliPanel('status', []);
  const design = bili.design as Record<string, unknown>;
  assert.equal(design.phase, 'readonly');
  assert.equal((design.capabilities as unknown[]).length, 6);
});

test('decideProactive 返回效用 terms 和 threshold', () => {
  const w = world();
  const result = w.decideProactive(
    { key: 'thread', text: '答应过的事', salience: 0.8, source: 'thread' },
    new Date('2026-11-10T15:00:00+08:00'),
    { busy: false, minutesSinceUser: 300 },
  );
  assert.equal(result.mode, 'utility');
  assert.ok(Array.isArray(result.terms));
  assert.ok((result.terms as unknown[]).length >= 2);
  assert.equal(typeof result.threshold, 'number');
});

test('QQ 语音使用合成预览并发送 OneBot record，关掉桌面播放也能用', async (t) => {
  const w = world({ qqChannelEnabled: true });
  writeFileSync(join(dirname(w.dataDir), 'config.json'), JSON.stringify({
    worlds: { 'gpt-sovits': { enabled: true, playLocally: false } },
  }));
  const wav = Buffer.from('RIFF-test-WAVE');
  const preview = t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.match(url, /gpt-sovits\/panels\/voice\/rvcTest$/);
    return new Response(wav, { headers: { 'content-type': 'audio/wav' } });
  });
  const call = t.mock.method(w.oneBot, 'call', async () => ({}));
  const send = w.tools().find(tool => tool.name === 'qq_send')!;
  assert.match(String(await send.handler({ target_type: 'private', target_id: '12345', text: '你好', voice: true })), /已发送语音/);
  assert.deepEqual(call.mock.calls[0].arguments, ['send_private_msg', {
    user_id: '12345', message: [{ type: 'record', data: { file: 'base64://' + wav.toString('base64') } }],
  }]);
  assert.match(String(await send.handler({ target_type: 'group', target_id: '23456', text: '你好' })), /已发送到群/);
  assert.equal(preview.mock.callCount(), 1);
  assert.equal(call.mock.calls[1].arguments[0], 'send_group_msg');
});

test('记忆查询零命中也留下可查的日志', async () => {
  const w = world();
  const recall = w.tools().find(tool => tool.name === 'companion_recall')!;
  assert.match(String(await recall.handler({ query: '没有写入过的事情' })), /没找到/);
  const mind = await w.invokeMemoryPanel('life', 'mind', [10, 'memory']);
  assert.ok((mind.events as Array<{ refs: Record<string, unknown> }>).some(event =>
    event.refs.query === '没有写入过的事情' && event.refs.hits === 0));
});

test('群里公开求助不占主人主动候选，旧的群聊候选升级后不再补发', async t => {
  const w = world({ qqChannelEnabled: true }) as any;
  t.after(() => w.memoryStore.close());
  w.state.pendingTrigger = { source: 'qq', key: 'qq:group:98765:3', reason: 'QQ 群里有新消息' };
  w.save(true);
  w.load();
  assert.equal(w.state.pendingTrigger, null);
  const owner = { source: 'memory', key: 'owner:1', reason: '主人的生日' };
  w.state.pendingTrigger = owner;
  await w.handleQqMessage({
    at: new Date().toISOString(), messageType: 'group', userId: '12345', groupId: '98765', messageId: '1',
    nickname: '群友昵称', text: '请问大家有谁了解这个情况吗？', imageKeys: [],
  });
  assert.equal(w.state.pendingTrigger, owner);
  assert.doesNotMatch(JSON.stringify(w.state), /群友昵称|有谁了解/);
});

test('设置页只读取声明的字段，替换旧的自动配置页', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'coo-settings-'));
  const cfg = { ...defaults(), biliChannelEnabled: true };
  const dir = join(dataDir, 'private-companion', 'bili');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'selfwatch-config.json'), JSON.stringify({ enabled: true, everyMinutes: 100, topics: '月亮' }));
  const w = create({ id: 'companion', cfg, timezone: 'Asia/Shanghai', botDir: dataDir, dataDir, repoRoot: dataDir,
    secret: () => '', persist: (patch: Partial<typeof cfg>) => Object.assign(cfg, patch) } as never) as any;
  t.after(() => { w.memoryStore.close(); rmSync(dataDir, { recursive: true, force: true }); });
  w.migrateSelfWatchSettings();
  const fields = await w.webUi().invoke('settings', 'fields', []);
  const groups = COMPANION_CONFIG_GROUPS;
  const paths = groups.flatMap((g: any) => Object.keys(g.schema.properties));
  assert.deepEqual(fields.map((f: any) => f.path).sort(), paths.sort());
  assert.deepEqual(w.webUi().config, []);
  assert.equal(new Set(paths).size, paths.length);
  assert.equal(fields.find((f: any) => f.key === 'biliSelfWatchTopics').value, '月亮');
  cfg.biliSelfWatchTopics = '水族箱';
  w.migrateSelfWatchSettings();
  assert.equal(w.biliSelfWatchConfig().topics, '水族箱');
  await w.invokeBiliPanel('selfwatch', [{ enabled: false, topics: '', everyMinutes: 180 }]);
  assert.equal(cfg.biliSelfWatchEnabled, false);
  assert.equal(cfg.biliSelfWatchTopics, '');
});

test('QQ 群只响应精确的 OneBot @ 段，排除号码前缀及普通文本', async t => {
  const { parseMessagePayload } = await import('../src/channels/onebot.ts');
  const w = world({ qqChannelEnabled: true }) as any;
  t.after(() => w.memoryStore.close());
  w.oneBot.status = () => ({ selfId: '123456' });
  const deliveries: boolean[] = [];
  w.host = { pushEvent: async (_e: unknown, opts: { deliver: boolean }) => { deliveries.push(opts.deliver); } };
  for (const message of [
    [{ type: 'at', data: { qq: '123456789' } }], [{ type: 'text', data: { text: '@123456' } }],
    [{ type: 'at', data: { qq: '123456' } }], '[CQ:at,qq=123456]', '[CQ:at,qq=123456789]',
  ]) await w.handleQqMessage(parseMessagePayload({ message_type: 'group', user_id: '222', message }));
  assert.deepEqual(deliveries, [false, false, true, true, false]);
});

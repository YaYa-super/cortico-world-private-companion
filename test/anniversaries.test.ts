import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { create, defaults } from '../src/index.ts';
import { localParts } from '../src/time.ts';

const NOW = Date.parse('2026-12-27T15:00:00+08:00');
const firstVideo = '今天是我们第一次一起看视频！';
const recalled = '2025年12月27日我们第一次一起看了视频。';

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-anniversaries-'));
  const config = { ...defaults(), memoryEnabled: true, proactiveEnabled: true, quietStart: '00:00', quietEnd: '00:00' };
  const make = () => create({ id: 'companion', cfg: config, dataDir, botDir: dataDir, packageDir: dataDir, repoRoot: dataDir,
    timezone: 'Asia/Shanghai', secret: () => '', storeSecret() {}, persist() {}, async restart() {} } as never) as any;
  const w = make();
  t.after(() => { w.memoryStore.close(); rmSync(dataDir, { recursive: true, force: true }); });
  w.probeLastUser = () => null;
  Object.assign(w.state, { agenda: [], sleeping: false, lastSleeping: false, energy: 60, mood: 55 });
  const input = (text: string, ts = new Date().toISOString(), source = 'desktop-pet', scope = 'desktop-pet.text') =>
    w.memoryStore.appendEvent({ text, ts, source, scope });
  const list = () => w.invokeMemoryPanel('life', 'anniversaries', []);
  const update = (id: string, action: string, fields = {}) => w.invokeMemoryPanel('life', 'anniversaryUpdate', [{ id, action, ...fields }]);
  const collect = () => w.toolConsolidate({ action: 'apply', records: [] });
  const schedule = () => { w.scheduleProactiveTriggers(new Date()); return w.state.pendingTrigger; };
  return { w, make, input, list, update, collect, schedule, config };
}

test('夜间整理从真实消息按当地日期提取，不依赖模型产出，复跑幂等且不暴露原文', async t => {
  const { w, input, list, collect } = fixture(t);
  input(firstVideo, '2026-12-26T16:01:00Z');
  const event = w.memoryStore.recentEvents(24)[0];
  await w.runConsolidation(localParts(new Date(), 'Asia/Shanghai'));
  const [entry] = await list();
  assert.deepEqual(entry, { id: entry.id, date: '2026-12-27', title: '第一次一起看视频', ignored: false });
  const file = readFileSync(join(w.dataDir, 'anniversaries.json'), 'utf8');
  assert.ok(file.includes(event.id));
  assert.ok(!file.includes(firstVideo));
  await collect();
  assert.deepEqual(await list(), [entry]);
});

test('昨日、明确回忆日期按事件发生日归档，今天提起上个月的事情不猜日期', async t => {
  const { input, list, collect } = fixture(t);
  input('今天想起上个月我们第一次一起看视频了');
  input('我们第一次一起看视频好开心');
  input('昨天我们第一次一起看视频了', '2026-12-26T16:30:00Z');
  input('我们第一次见面是在2025-07-09');
  await collect();
  assert.deepEqual((await list()).map((r: any) => r.date).sort(), ['2025-07-09', '2026-12-26']);
});

test('问题、转述、计划、群消息、引用、单人经历和虚构整理记录都不能生成纪念日', async t => {
  const { w, input, list } = fixture(t);
  for (const text of ['今天我们一起看视频了', '今天我第一次看视频', '今天我和朋友第一次一起看视频',
    '今天我们第一次一起看视频吗？', '今天我们计划第一次一起看视频', '今天我们并没有第一次一起看视频',
    '明天我们第一次一起看视频', '2027年1月1日我们第一次玩游戏', '2026-02-30我们第一次见面',
    '刚才他说今天是我们第一次一起看视频', '今天是我们第一次一起看视频的周年纪念日']) input(text);
  for (const text of ['[QQ 群] 朋友：' + firstVideo, '[QQ 私聊] 对方：嗯[引用 ' + firstVideo + ']',
    '[QQ 私聊] 对方：' + firstVideo + '[引用 昨天的内容]', firstVideo]) input(text, undefined, 'qq', 'qq:12345');
  input(firstVideo, undefined, 'other-plugin', 'main');
  await w.toolConsolidate({ action: 'apply', records: [{ kind: 'episode', text: firstVideo }] });
  assert.deepEqual(await list(), []);
});

test('来自不同 QQ 私聊的原始互动分别归档，只给对应私聊考虑，不交给群或其他人', async t => {
  const { w, input, list, collect, schedule } = fixture(t);
  input('[QQ 私聊] 小白：' + recalled, '2026-12-27T06:20:00Z', 'qq', 'qq:12345');
  input('[QQ 私聊] 小黑：' + recalled, '2026-12-27T06:30:00Z', 'qq', 'qq:23456');
  input('[QQ 群] 小黑：早', '2026-12-27T06:40:00Z', 'qq', 'qq:23456');
  await collect();
  assert.equal((await list()).length, 2);
  assert.equal(schedule(), null);
  input('[QQ 私聊] 小黑：晚上好', undefined, 'qq', 'qq:23456');
  assert.match(schedule()?.reason, /第一次一起看视频/);
  assert.equal(w.state.proactiveCount, 0);
});

test('修正、合并和忽略跨重启保留，对原始消息重新整理不复活', async t => {
  const { w, input, collect, update, list, make } = fixture(t);
  input(firstVideo);
  input('今天我们第一次一起打游戏');
  await collect();
  const [a, b] = await list();
  assert.equal(await update(a.id, 'edit', { title: '共同的夏天', date: '2026-07-02' }), true);
  assert.equal(await update(b.id, 'merge', { targetId: a.id }), true);
  assert.equal(await update(a.id, 'ignore'), true);
  w.memoryStore.close();
  const next = make();
  try {
    await next.toolConsolidate({ action: 'apply', records: [] });
    const current = await next.invokeMemoryPanel('memory', 'anniversaries', []);
    assert.deepEqual(current, [{ id: a.id, title: '共同的夏天', date: '2026-07-02', ignored: true }]);
    assert.equal(await next.invokeMemoryPanel('memory', 'anniversaryUpdate', [{ id: a.id, action: 'restore' }]), true);
    assert.equal((await next.invokeMemoryPanel('life', 'anniversaries', []))[0].ignored, false);
  } finally { next.memoryStore.close(); }
});

test('非法操作、错误日期和未来日期不会改动现有记录', async t => {
  const { input, list, collect, update } = fixture(t);
  input(firstVideo);
  await collect();
  const [a] = await list();
  for (const date of ['2025-02-29', '2027-06-01', '2026-1-1', '']) await assert.rejects(update(a.id, 'edit', { date }));
  await assert.rejects(update(a.id, 'edit', { title: '  ' }));
  await assert.rejects(update(a.id, 'merge', { targetId: a.id }));
  await assert.rejects(update(a.id, 'merge', { targetId: 'gone' }));
  await assert.rejects(update('bogus', 'ignore'));
  await assert.rejects(update(a.id, 'delete'));
  assert.deepEqual(await list(), [a]);
});

test('同一天的纪念日与去年今天只选一次，忽略可撤下待发由头，次日不补发', async t => {
  const { w, input, collect, schedule, update, list } = fixture(t);
  input(recalled);
  w.memoryStore.add({ kind: 'episode', ts: '2025-12-27T05:00:00Z', text: '我们第一次一起看视频。', importance: 0.9 });
  await collect();
  const [a] = await list();
  assert.match(schedule()?.reason, /一周年|1 周年/);
  await update(a.id, 'ignore');
  assert.equal(w.state.pendingTrigger, null);
  t.mock.timers.setTime(NOW + 7 * 3_600_000);
  assert.equal(schedule(), null);
  t.mock.timers.setTime(NOW + 24 * 3_600_000);
  assert.equal(schedule(), null);
});

test('忽略的纪念日不会借普通经历重复出现，其他独立的去年今天仍可触发', async t => {
  const { w, input, collect, schedule, update, list } = fixture(t);
  input(recalled);
  w.memoryStore.add({ kind: 'episode', ts: '2025-12-27T05:00:00Z', text: '我们第一次一起看视频。', importance: 0.9 });
  await collect();
  await update((await list())[0].id, 'ignore');
  assert.equal(schedule(), null);
  w.memoryStore.add({ kind: 'episode', ts: '2025-12-27T07:00:00Z', text: '院子里的梅花开了。', importance: 0.9 });
  assert.match(schedule()?.reason, /梅花/);
});

test('常用语序可识别，未到的今晚、转述和编号不当成已发生', async t => {
  const { input, collect, list } = fixture(t);
  input('今天第一次和你一起看了 B 站视频！');
  input('今天，我们第一次一起打了游戏！');
  input('今晚我们第一次一起看电影');
  input('有人跟我说：今天第一次和你一起创作故事');
  input('0000-12-27我们第一次语音通话');
  await collect();
  assert.deepEqual((await list()).map((r: any) => r.title), ['第一次一起看视频', '第一次一起玩游戏']);
});

test('忽略后同一事件换个说法也不能从去年今天绕过', async t => {
  const { w, input, list, collect, schedule, update } = fixture(t);
  input(recalled);
  w.memoryStore.add({ kind: 'episode', ts: '2025-12-27T05:00:00Z', text: '我们第一次一起看了 B 站视频！', importance: 0.9 });
  await collect();
  await update((await list())[0].id, 'ignore');
  assert.equal(schedule(), null);
});

test('主人改过标题或切回群聊，撤下等待中的旧纪念日', async t => {
  const { w, input, list, collect, schedule, update } = fixture(t);
  input('[QQ 私聊] 小白：' + recalled, '2026-12-27T06:20:00Z', 'qq', 'qq:12345');
  await collect();
  assert.match(schedule()?.reason, /第一次一起看视频/);
  await update((await list())[0].id, 'edit', { title: '电影之夜' });
  assert.equal(w.state.pendingTrigger, null);
  w.state.triggerSeen = {};
  assert.match(schedule()?.reason, /电影之夜/);
  input('[QQ 群] 小白：早', undefined, 'qq', 'qq:12345');
  w.host = {};
  assert.equal(await w.maybeProactiveInner(new Date()), false);
  assert.equal(w.state.pendingTrigger, null);
});

test('QQ 群聊和私聊可能共用旧 scope，无法确认来源的旧经历不在私聊自动提起', async t => {
  const { w, input, schedule } = fixture(t);
  w.memoryStore.add({ kind: 'episode', scope: 'qq:12345', ts: '2025-12-27T05:00:00Z', text: '群友说过的私事', importance: 0.9 });
  input('[QQ 私聊] 小白：早', undefined, 'qq', 'qq:12345');
  assert.equal(schedule(), null);
});

test('查看计划和提交非法整理参数不写入纪念日，空列表仍报告独立整理结果', async t => {
  const { w, input, list, collect } = fixture(t);
  input(firstVideo);
  await w.toolConsolidate({ action: 'plan' });
  await w.toolConsolidate({ action: 'apply', records: [{ kind: 'bogus', text: '假记录' }] });
  assert.deepEqual(await list(), []);
  assert.match(await collect(), /纪念日/);
});

test('桌宠真实气泡、聊天框、语音信封只取用户正文，昵称不参与提取', async t => {
  const { input, list, collect } = fixture(t);
  input('[typed] 伙伴:' + firstVideo);
  input('[typed] 我们第一次: 昨天我们第一次一起玩游戏', undefined, 'desktop-pet', 'desktop-pet.chat');
  input('[voice] 伙伴:今天我们第一次语音通话', undefined, 'desktop-pet', 'desktop-pet.voice');
  input('[typed] 今天我们第一次见面:早呀');
  await collect();
  assert.deepEqual((await list()).map((r: any) => r.title), ['第一次一起看视频', '第一次一起玩游戏', '第一次语音通话']);
});

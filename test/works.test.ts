import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { create, defaults } from '../src/index.ts';
import { evaluate } from '../src/proactive.ts';

const start = Date.parse('2026-12-27T13:00:00+08:00');
function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-writing-'));
  const cfg = { ...defaults(), agendaEnabled: false, idleActivitiesEnabled: true, proactiveEnabled: true,
    qqChannelEnabled: false, biliChannelEnabled: false, holidayEnabled: false };
  const ctx = { id: 'companion', dataDir, botDir: dataDir, repoRoot: dataDir, packageDir: dataDir,
    cfg, timezone: 'Asia/Shanghai', botName: 'coo', secret: () => '', storeSecret() {}, persist() {}, async restart() {} };
  const events: Array<{type:string; text:string; meta:{opportunity:string}}> = [];
  let w: any;
  function restart() {
    w?.memoryStore.close();
    w = create(ctx as never);
    w.host = { async pushEvent(event: any) { events.push(event); return { cursor: events.length, contextDelivery: 'deliver' }; } };
    w.probeLastUser = () => Date.now() - 45 * 60_000;
    Object.assign(w.state, { agenda: [], sleeping: false, energy: 65, mood: 50, activity: '发呆' });
  }
  restart();
  t.after(() => { w.memoryStore.close(); rmSync(dataDir, {recursive:true, force:true}); });
  function tool(name = 'companion_work') { return w.tools().find((x: {name:string}) => x.name === name); }
  async function invite(hour: number) {
    t.mock.timers.setTime(start + hour * 3_600_000);
    const n = events.length;
    await w.offerIdleActivity(new Date());
    assert.equal(events.length, n + 1);
    return events[n];
  }
  const panel = (method: string, ...args: unknown[]) => w.invokeMemoryPanel('life', method, args);
  const call = async (action: string, more: Record<string,unknown> = {}) => {
    assert.ok(tool(), '闲时创作工具应当可用');
    return tool().handler({ opportunity: events.at(-1)?.meta.opportunity, action, ...more });
  };
  return { cfg, dataDir, events, get world() { return w; }, restart, tool, invite, call, panel };
}

test('闲时创作跨重启保留多部作品、位置与逐章原稿，查阅不消费活动，写作不自动分享', async t => {
  const f = fixture(t);
  const first = await f.invite(0);
  assert.match(first.text, /companion_work/);
  const original = '  窗外有一只飞鱼。\n\n  它停下来。';
  await f.call('create', { title: '海', heading: '起风', text: original, progress: '下次写蓝色的云' });
  const [{id}] = await f.panel('works');
  assert.match(await f.tool('companion_idle_decide').handler({ opportunity:first.meta.opportunity, action:'journal', text:'重复' }), /已结束/);
  await f.invite(1);
  await f.call('create', { title: '山', text: '青山' });
  f.restart();
  const next = await f.invite(2);
  assert.match(next.text, /蓝色的云/);
  assert.doesNotMatch(next.text, /窗外有一只飞鱼/);
  assert.match(await f.call('list'), /青山|山/);
  assert.match(await f.call('read', {work_id:id}), /窗外有一只飞鱼/);
  await f.call('continue', { work_id:id, heading:'云', text:'蓝色' });
  await f.invite(3);
  await f.call('revise', { work_id:id, chapter:1, text:'有一只飞鱼。' });
  f.restart();
  const work = await f.panel('work', id);
  assert.equal(work.chapterCount, 2);
  assert.equal(work.chapters[1].title, '云');
  assert.deepEqual(work.chapters[0].drafts.map((d:{text:string}) => d.text), [original, '有一只飞鱼。']);
  assert.deepEqual((await f.panel('works')).map((w:{chapterCount:number}) => w.chapterCount), [2,1]);
  f.world.scheduleProactiveTriggers(new Date());
  assert.ok(!f.world.state.pendingTrigger);
  assert.ok(f.events.every(e => e.type === 'companion.idle'));
});

test('创作守住权限和原稿，搁置、恢复和完结需要明确操作', async t => {
  const f = fixture(t);
  await f.invite(0);
  assert.match(await f.call('create', {opportunity:'伪造', title:'无效', text:'草稿'}), /结束/);
  assert.ok((await f.call('create', {title:'超长', text:'字'.repeat(2600)})).failed);
  assert.deepEqual(await f.panel('works'), []);
  await f.call('create', {title:'海',text:'开头'});
  const [{id:work_id}] = await f.panel('works');
  await assert.rejects(f.panel('work','../state'));
  await f.invite(1);
  assert.ok((await f.call('continue',{work_id,text:'开头'})).failed);
  await f.call('pause',{work_id});
  await f.invite(2);
  assert.ok((await f.call('continue',{work_id,text:'结尾'})).failed);
  await f.call('resume',{work_id});
  await f.invite(3);
  await f.call('finish',{work_id});
  await f.invite(4);
  assert.ok((await f.call('revise',{work_id,text:'结尾'})).failed);
  assert.equal((await f.panel('work', work_id)).status, 'finished');
  writeFileSync(join(f.dataDir,'private-companion','works',work_id+'.json'),'{');
  assert.ok((await f.call('revise',{work_id,text:'覆盖'})).failed);
  assert.deepEqual(await f.panel('works'), []);
});

test('稍后分享跨重启、让开睡眠，只给主动系统一条由头，未发送不计数', async t => {
  const f = fixture(t);
  await f.invite(0);
  await f.call('create', {title:'海',text:'未公开原稿'});
  const [{id:work_id}] = await f.panel('works');
  await f.invite(1);
  await f.call('share', {work_id, share_note:'蓝色的云写好了', delay_minutes:30});
  f.restart();
  const w = f.world;
  const count = w.state.proactiveCount;
  w.scheduleProactiveTriggers(new Date());
  assert.ok(!w.state.pendingTrigger);
  t.mock.timers.setTime(start + 2 * 3_600_000);
  w.state.sleeping = true;
  w.scheduleProactiveTriggers(new Date());
  assert.ok(!w.state.pendingTrigger);
  w.state.sleeping = false;
  w.scheduleProactiveTriggers(new Date());
  assert.equal(w.state.pendingTrigger.key, 'work:' + work_id);
  assert.match(w.state.pendingTrigger.reason, /蓝色的云写好了/);
  assert.doesNotMatch(w.state.pendingTrigger.reason, /未公开原稿/);
  assert.equal(w.state.proactiveCount, count);
  assert.equal(w.state.workShares.length, 0);
  assert.equal(f.events.length, 2);
});

test('关闭闲时创作后保留作品，隐藏入口并取消尚未送出的分享', async t => {
  const f = fixture(t);
  await f.invite(0);
  await f.call('create', {title:'海',text:'开头', share_note:'写了开头'});
  f.cfg.idleWritingEnabled = false;
  f.restart();
  f.world.scheduleProactiveTriggers(new Date());
  assert.ok(!f.world.state.pendingTrigger);
  assert.equal((await f.panel('works')).length,1);
  assert.ok(!f.tool());
  assert.doesNotMatch((await f.invite(1)).text, /companion_work/);
});

test('午睡中不消费到点的分享，醒来再考虑，送达内部邀请不算今日主动', async t => {
  const f = fixture(t);
  await f.invite(0);
  await f.call('create', {title:'海',text:'窗外', share_note:'今天写了海边的故事'});
  const w = f.world;
  f.cfg.proactiveDecision = 'gate';
  w.state.restUntil = new Date(start + 15 * 60_000).toISOString();
  w.state.activity = '补觉';
  w.scheduleProactiveTriggers(new Date());
  assert.ok(!w.state.pendingTrigger);
  assert.equal(w.state.workShares.length, 1);
  assert.equal(evaluate({cfg:f.cfg, state:w.state, now:new Date(), tz:'Asia/Shanghai', lastUserAt:null, countToday:0}).ok, false);
  assert.equal(await w.maybeProactive(new Date()), false);
  t.mock.timers.setTime(start + 15 * 60_000);
  w.refreshState();
  w.scheduleProactiveTriggers(new Date());
  assert.match(w.state.pendingTrigger.key, /^work:/);
  assert.equal(await w.maybeProactive(new Date()), true);
  assert.equal(f.events.at(-1)?.type, 'companion.proactive');
  assert.match(f.events.at(-1)!.text, /今天写了海边的故事/);
  assert.equal((await f.panel('dashboard')).counts.proactiveToday, 0);
});

test('同一部作品只留最新分享，关闭功能后已进入候选的分享也不唤醒', async t => {
  const f = fixture(t);
  f.cfg.proactiveDecision = 'gate';
  await f.invite(0);
  await f.call('create', {title:'海',text:'夜色', share_note:'旧的想法', delay_minutes:120});
  const [{id:work_id}] = await f.panel('works');
  await f.invite(1);
  await f.call('share', {work_id, share_note:'新的想法', delay_minutes:30});
  assert.equal(f.world.state.workShares.length, 1);
  t.mock.timers.setTime(start + 2 * 3_600_000);
  f.world.scheduleProactiveTriggers(new Date());
  assert.match(f.world.state.pendingTrigger.reason, /新的想法/);
  f.cfg.idleWritingEnabled = false;
  assert.equal(await f.world.maybeProactiveInner(new Date()), false);
  assert.ok(!f.world.state.pendingTrigger);
  assert.equal(f.events.length, 2);
});

test('平常有空时使用默认的综合判断也能聊作品，休眠过久的想法自然过期', async t => {
  const f = fixture(t);
  await f.invite(0);
  await f.call('create', {title:'海',text:'夜色', share_note:'准备收尾了'});
  f.world.scheduleProactiveTriggers(new Date());
  assert.equal(await f.world.maybeProactiveInner(new Date()), true, JSON.stringify(f.world.state.lastProactiveDecision));
  await f.invite(1);
  await f.call('create', {title:'月',text:'晴空', share_note:'准备写下篇'});
  t.mock.timers.setTime(start + 24 * 3_600_000);
  f.world.scheduleProactiveTriggers(new Date());
  assert.ok(!f.world.state.pendingTrigger);
  assert.equal(f.world.state.workShares.length, 0);
});

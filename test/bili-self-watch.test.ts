import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { create, defaults } from '../src/index.ts';
import type { BiliReadClient } from '../src/channels/bili.ts';
import type { BiliWatchLedger } from '../src/channels/bili-watch.ts';
import type { CompanionState } from '../src/state.ts';

const NOW = new Date('2026-11-26T14:00:00+08:00');
const OLD = { bvid: 'BV1Lr4e64E1G', title: '旧片：潮汐和月亮', owner: '海边', duration: 600 };
const NEW = { bvid: 'BV1xx411c7mD', title: '新片：怎样烤面包', owner: '烘焙店', duration: 480 };
type Event = { type: string; text: string; meta?: Record<string, unknown>; blobs?: unknown[] };

function fixture(t: TestContext, overrides: Record<string, unknown> = {}, options = { jpeg: false }) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-bili-watch-'));
  const ctx = {
    id: 'companion', cfg: {
      ...defaults(), biliChannelEnabled: true, biliSelfWatchEnabled: true,
      biliSelfWatchTopics: '', proactiveEnabled: false, ...overrides,
    }, timezone: 'Asia/Shanghai', botName: 'coo', botDir: dataDir, packageDir: dataDir,
    dataDir, repoRoot: dataDir, secret: () => '', storeSecret: () => {}, persist: () => {}, restart: async () => {},
  };
  const makeWorld = () => create(ctx as never) as unknown as {
    state: CompanionState;
    together: { open(url: string): Promise<unknown>; status(): Promise<unknown> };
    togetherOpen(input: string): Promise<unknown>;
    captureTogetherObservation(): Promise<void>;
    toolBiliTogetherClose(): Promise<string>;
    stopTogetherObserver(): void;
    bili: BiliReadClient;
    biliWatch: BiliWatchLedger;
    memoryStore: { close(): void };
    host: unknown;
    tools(): Array<{name: string; handler(args: Record<string, unknown>): Promise<string>}>;
    probeLastUser(now: number): number | null;
    offerIdleActivity(now: Date): Promise<void>;
    invokeBiliPanel(method: string, args: unknown[]): Promise<{ history: Array<{ bvid: string; at: string; time: string }> }>;
    oneBot: import('../src/channels/onebot.ts').OneBotChannel;
    maybeProactiveInner(now: Date): Promise<boolean>;
    onEventsSettled(events: Event[], outcome: 'delivered'): void;
    outputTap(): { onEvent(event: { type: string; delta: string }): void };
    onTurnEnded(): void;
    toolBiliFrames(...args: unknown[]): Promise<unknown>;
  };
  const w = makeWorld();
  t.after(() => { w.memoryStore.close(); rmSync(dataDir, { recursive: true, force: true }); });
  w.state.sleeping = false;
  w.state.energy = 70;
  w.state.agenda = [];
  const events: Event[] = [];
  const host = {
    modelFacts: { accepts: () => options.jpeg },
    log: { warn() {} },
    pushEvent: async (event: Event) => { events.push(event); return { cursor: events.length, contextDelivery: 'deliver' }; },
  };
  w.host = host;
  t.mock.method(w, 'probeLastUser', () => NOW.getTime() - 45 * 60_000);
  t.mock.method(w.bili, 'history', async () => [{ ...OLD, author: OLD.owner, at: '2026-11-10T00:00:00Z', progress: 500 }]);
  t.mock.method(w.bili, 'popular', async () => [NEW]);
  t.mock.method(w.bili, 'info', async (bvid: string) => ({
    ...(bvid === OLD.bvid ? OLD : NEW), aid: 1, cid: 1, desc: '', pubdate: 0, pic: '', pages: [], stat: {},
  }));
  t.mock.method(w.bili, 'hasSubtitleTrack', async () => true);
  t.mock.method(w.bili, 'subtitles', async () => [{ from: 0, to: 2, text: '一段可以交给鱼鱼的字幕' }]);
  t.mock.method(w.bili, 'comments', async () => []);
  if ('hasLiked' in w.bili) t.mock.method(w.bili, 'hasLiked', async () => false);
  if ('coinsForVideo' in w.bili) t.mock.method(w.bili, 'coinsForVideo', async () => 0);
  w.biliWatch.record({ ...OLD, via: 'tool', at: '2026-11-10T00:00:00Z' });
  const offers: Event[] = [];
  const push = host.pushEvent;
  host.pushEvent = async (e) => {
    if (e.type !== 'companion.idle') return push(e);
    offers.push(e);
    return { cursor: offers.length, contextDelivery: 'deliver' };
  };
  async function invite(now: Date) {
    t.mock.timers.setTime(now.getTime());
    const n = offers.length;
    await w.offerIdleActivity(now);
    return offers.length > n ? offers.at(-1) : undefined;
  }
  async function decide(offer: Event, args: Record<string, unknown>) {
    return w.tools().find((tool) => tool.name === 'companion_idle_decide')!.handler({
      opportunity: offer.meta?.opportunity, ...args,
    });
  }
  async function watch(now: Date, item = NEW, mode = 'text') {
    const offer = await invite(now);
    if (offer) await decide(offer, {
      action: item.bvid === OLD.bvid ? 'rewatch' : 'discover', bvid: item.bvid, mode, allow_text_fallback: true,
    });
  }
  return { w, events, host, makeWorld, dataDir, watch, invite, decide };
}

test('刚聊天或正在忙时不会自动挑片', async (t) => {
  const { w, watch } = fixture(t);
  const probe = t.mock.method(w, 'probeLastUser', () => NOW.getTime() - 3 * 60_000);
  await watch(NOW);
  assert.equal(w.biliWatch.count(), 1);
  probe.mock.mockImplementation(() => NOW.getTime() - 45 * 60_000);
  w.state.agenda = [{ time: '13:00', title: '开会', place: '书桌' }];
  await watch(NOW);
  assert.equal(w.biliWatch.count(), 1);
});

test('闲时文字观看遇到串片字幕且无法回退时，不记观看也不触发观后决定', async (t) => {
  const { w, invite, decide, events } = fixture(t, { biliSpeechTranscription: false, biliBurnedSubtitleOcr: false });
  t.mock.method(w.bili, 'subtitles', async () => [{ from: 0, to: 540, text: '别的片的字幕' }]);
  const offer = (await invite(NOW))!;
  const result = await decide(offer, { action: 'discover', bvid: NEW.bvid, mode: 'text' });
  assert.match(result, /无法确认视频内容/);
  assert.equal(w.biliWatch.count(), 1);
  assert.deepEqual(events, []);
});

test('闲下来能在主动联系关闭时仍独立发现新片', async (t) => {
  const { w, events, watch } = fixture(t);
  await watch(NOW);
  assert.equal(w.biliWatch.list(1)[0].bvid, NEW.bvid);
  assert.equal(w.biliWatch.list(1)[0].via, 'self');
  assert.equal(w.state.pendingTrigger, null);
  assert.deepEqual(events.map((event) => event.type), ['bili.watch']);
  assert.match(events[0].text, /一段可以交给鱼鱼的字幕/);
});

test('面板可离线查看每次自己看的记录及本地时间，账号历史保留独立入口', async (t) => {
  const { w, watch } = fixture(t);
  await watch(NOW, OLD);
  const earlier = new Date(+NOW - 60_000).toISOString();
  w.biliWatch.record({ ...OLD, at: earlier, via: 'self' });
  w.biliWatch.record({ ...NEW, at: NOW.toISOString(), via: 'tool' });
  const account = t.mock.method(w.bili, 'history', async () => [{
    ...NEW, author: NEW.owner, progress: 300, at: '2026-11-25T16:02:00Z',
  }]);
  const own = await w.invokeBiliPanel('history', [20, 'self']);
  assert.equal(account.mock.callCount(), 0);
  assert.deepEqual(own.history.map(({ bvid, time }) => [bvid, time]), [
    [OLD.bvid, '2026-11-26 14:00'], [OLD.bvid, '2026-11-26 13:59'],
  ]);
  assert.equal(own.history[0].at, NOW.toISOString());

  const remote = await w.invokeBiliPanel('history', [20]);
  assert.equal(account.mock.callCount(), 1);
  assert.equal(remote.history[0].bvid, NEW.bvid);
  assert.equal(remote.history[0].time, '2026-11-26 00:02');
});

test('看完留下的私人兴趣能跨日和重启续上，确实看完时才消掉', async (t) => {
  const { w, events, watch, makeWorld, host } = fixture(t);
  await watch(NOW, OLD);
  const review = w.tools().find(tool => tool.name === 'bili_watch_review')!;
  const watchId = events[0].meta?.watchId;
  const idea = '想找潮汐纪录片的第二集';
  assert.match(await review.handler({ watch_id: watchId, decision: 'private', next_interest: idea }), /下次/);
  assert.match(await review.handler({ watch_id: watchId, decision: 'private', next_interest: '过期的重复调用' }), /已经决定/);
  assert.equal(w.state.pendingTrigger, null);
  assert.equal(w.state.biliWatchReviews.length, 0);

  w.memoryStore.close();
  const next = makeWorld();
  t.after(() => next.memoryStore.close());
  next.host = host;
  Object.assign(next.state, { agenda: [], sleeping: false, energy: 70 });
  t.mock.method(next, 'probeLastUser', () => NOW.getTime() - 45 * 60_000);
  t.mock.method(next.bili, 'history', async () => [{ ...OLD, author: OLD.owner, at: NOW.toISOString(), progress: 500 }]);
  const related = { ...NEW, title: '潮汐纪录片第二集', duration: '08:00' };
  t.mock.method(next.bili, 'popular', async () => [NEW]);
  const search = t.mock.method(next.bili, 'search', async () => [related]);
  t.mock.method(next.bili, 'hasSubtitleTrack', async () => true);
  const video = { ...NEW, title: related.title, aid: 2, cid: 2, desc: '', pubdate: 0, pic: '', pages: [], stat: {} };
  const info = t.mock.method(next.bili, 'info', async () => video);
  t.mock.method(next.bili, 'subtitles', async () => [{ from: 0, to: 2, text: '潮汐的第二个故事' }]);
  t.mock.method(next.bili, 'comments', async () => []);
  const notices: Event[] = [];
  t.mock.method(host, 'pushEvent', async (event: Event) => {
    notices.push(event);
    return { cursor: notices.length, contextDelivery: 'deliver' };
  });
  const decide = next.tools().find(tool => tool.name === 'companion_idle_decide')!;
  async function offer(days: number) {
    const now = new Date(+NOW + days * 86_400_000);
    t.mock.timers.setTime(+now);
    await next.offerIdleActivity(now);
    const event = notices.filter(item => item.type === 'companion.idle').at(-1)!;
    return event;
  }
  const first = await offer(1);
  assert.match(first.text, new RegExp(idea));
  assert.match(first.text, /新视频 discover/);
  assert.match(first.text, /看过的旧视频 rewatch/);
  assert.equal(search.mock.callCount(), 0, '仅提供兴趣时不自动搜');
  await decide.handler({ opportunity: first.meta?.opportunity, action: 'skip' });
  const second = await offer(2);
  assert.match(second.text, new RegExp(idea));
  await decide.handler({ opportunity: second.meta?.opportunity, action: 'find_new', query: '潮汐纪录片' });
  const choice = { action: 'discover', bvid: NEW.bvid, mode: 'text', continue_interest: true };
  info.mock.mockImplementationOnce(async () => ({ ...video, duration: 0 }));
  assert.match(await decide.handler({ ...choice, opportunity: second.meta?.opportunity }), /无法观看/);
  const third = await offer(3);
  assert.match(third.text, new RegExp(idea));
  assert.match(await decide.handler({ ...choice, opportunity: third.meta?.opportunity }), /已看完/);
  assert.doesNotMatch((await offer(4)).text, new RegExp(idea));
  assert.equal(next.state.pendingTrigger, null);
});

test('鱼鱼留下的兴趣七天后过期，上次观看记录仍供参考', async (t) => {
  const { w, watch, events, invite } = fixture(t);
  await watch(NOW, OLD);
  const review = w.tools().find(tool => tool.name === 'bili_watch_review')!;
  await review.handler({ watch_id: events[0].meta?.watchId, decision: 'private', next_interest: '看看有没有番外' });
  const stale = await invite(new Date(+NOW + 7 * 86_400_000));
  assert.ok(stale);
  assert.doesNotMatch(stale.text, /看看有没有番外/);
  assert.match(stale.text, /上次你自己选的是/);
});

test('鱼鱼明确点名重看历史并记录为自动观看', async (t) => {
  const { w, events, watch } = fixture(t);
  await watch(NOW, OLD);
  assert.equal(w.biliWatch.count(), 2);
  assert.equal(w.biliWatch.list(1)[0].bvid, OLD.bvid);
  assert.equal(w.biliWatch.list(1)[0].via, 'self');
  assert.equal(w.state.pendingTrigger, null);
  assert.equal(events[0].meta?.rewatch, true);
});

test('画面和字幕进同一条观察，抽帧失败时保留有额度的文字观看', async (t) => {
  const { w, events, dataDir, watch } = fixture(t, { biliSelfWatchFramesDailyLimit: 5, biliSelfWatchTextDailyLimit: 2 }, { jpeg: true });
  const frame = { bytes: new Uint8Array([1]), mime: 'image/jpeg', name: 'frame.jpg' };
  const capture = t.mock.method(w, 'toolBiliFrames', async () => ({ text: '抽帧结果', blobs: [frame] }));
  // 当天已有一条文字记录，这次明确选画面。
  const path = join(dataDir, 'private-companion', 'bili', 'self-watch-state.json');
  const state = { day: '2026-11-26', lastAt: '2026-11-26T00:00:00Z', textCount: 1, framesCount: 0 };
  writeFileSync(path, JSON.stringify(state));
  await watch(NOW, NEW, 'frames');
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].blobs, [frame]);
  assert.match(events[0].text, /一段可以交给鱼鱼的字幕/);
  capture.mock.mockImplementation(async () => '没有抽到帧');
  writeFileSync(path, JSON.stringify(state));
  await watch(new Date(NOW.getTime() + 4 * 3_600_000), OLD, 'frames');
  assert.equal(events.length, 2);
  assert.equal(events[1].blobs, undefined);
  assert.match(events[1].text, /一段可以交给鱼鱼的字幕/);
});

test('模型选择延后才安排分享，跨重载保留时间并经主动联系入口唤醒', async (t) => {
  const { w, events, host, makeWorld, watch } = fixture(t, { proactiveEnabled: true });
  await watch(NOW);
  assert.equal(w.state.pendingTrigger, null);
  const share = w.tools().find((tool) => tool.name === 'bili_watch_review');
  assert.ok(share);
  await share.handler({ watch_id: events[0].meta?.watchId, decision: 'later', delay_minutes: 45, thought: '新片里的揉面手法挺有意思' });
  w.memoryStore.close();
  const reloaded = makeWorld();
  t.after(() => reloaded.memoryStore.close());
  reloaded.host = host;
  reloaded.state.sleeping = false;
  t.mock.method(reloaded, 'probeLastUser', () => NOW.getTime() - 4 * 3_600_000);
  assert.equal(await reloaded.maybeProactiveInner(new Date(NOW.getTime() + 44 * 60_000)), false);
  assert.equal(await reloaded.maybeProactiveInner(new Date(NOW.getTime() + 45 * 60_000)), true);
  assert.equal(events[1].type, 'companion.proactive');
  assert.match(events[1].text, /揉面手法挺有意思/);
  assert.equal(await reloaded.maybeProactiveInner(new Date(NOW.getTime() + 90 * 60_000)), false);
});

test('模型选留给自己时不唤醒，选现在才能尝试主动开口', async (t) => {
  const { w, events, watch } = fixture(t, { proactiveEnabled: true });
  await watch(NOW);
  const share = w.tools().find((tool) => tool.name === 'bili_watch_review')!;
  const first = { watch_id: events[0].meta?.watchId };
  await share.handler({ ...first, decision: 'private' });
  assert.equal(await w.maybeProactiveInner(NOW), false);
  const later = new Date(NOW.getTime() + 4 * 3_600_000);
  t.mock.timers.setTime(later.getTime());
  await watch(later, OLD);
  const second = { watch_id: events[1].meta?.watchId };
  await share.handler({ ...second, decision: 'now', thought: '今天又想起潮汐' });
  assert.equal(await w.maybeProactiveInner(later), true);
  assert.equal(events[2].type, 'companion.proactive');
  assert.match(events[2].text, /今天又想起潮汐/);
});

test('旧自动观看状态不再按固定间隔等待，但仍遵守当天额度', async (t) => {
  const { w, dataDir, events, watch } = fixture(t, { biliSelfWatchTextDailyLimit: 1 });
  const path = join(dataDir, 'private-companion', 'bili', 'self-watch-state.json');
  writeFileSync(path, JSON.stringify({
    day: '2026-11-26', lastAt: '2026-11-26T15:30:00.000Z', textCount: 1, framesCount: 0,
  }));
  // 旧状态属于前一天：新的一天文字额度归零，闲时活动可以直接选片，不需要等 180 分钟。
  await watch(new Date('2026-11-27T00:30:00+08:00'));
  assert.equal(events.length, 1);
  await watch(new Date('2026-11-27T06:30:00+08:00'));
  assert.equal(events.length, 1);
});

test('破损的空观看状态可以忽略', async (t) => {
  const { w, dataDir, events, watch } = fixture(t);
  writeFileSync(join(dataDir, 'private-companion', 'bili', 'self-watch-state.json'), 'null');
  await watch(NOW);
  assert.equal(events.length, 1);
});

test('看后选择分别执行点赞、投一枚币和带 @ 评论，重载后拦住同片重复评论', async (t) => {
  const { w, events, makeWorld, watch } = fixture(t, { biliReplyEnabled: true, biliOwnerUid: '654321' });
  Object.defineProperty(w.bili, 'accountUid', { value: '123456' });
  const like = t.mock.method(w.bili, 'like', async () => ({ ok: true, message: '已点赞' }));
  const coin = t.mock.method(w.bili, 'coin', async () => ({ ok: true, message: '已投币' }));
  const comment = t.mock.method(w.bili, 'comment', async () => ({ ok: true, message: '已评论', rpid: 1 }));
  await watch(NOW);
  const tool = w.tools().find((item) => item.name === 'bili_watch_review');
  assert.ok(tool);
  const options = { watch_id: events[0].meta?.watchId, decision: 'private', like: true, coin: true,
    comment: '两次折叠面团的对比很直观', mention_owner: true };
  await tool.handler(options);
  await tool.handler(options);
  assert.deepEqual(like.mock.calls.map((call) => call.arguments), [[NEW.bvid, true]]);
  assert.deepEqual(coin.mock.calls.map((call) => call.arguments), [[NEW.bvid, 1]]);
  assert.equal(comment.mock.callCount(), 1);
  assert.equal(comment.mock.calls[0].arguments[2].mentionOwner, true);
  assert.equal(comment.mock.calls[0].arguments[2].mentionUid, '654321');

  w.memoryStore.close();
  const reloaded = makeWorld();
  t.after(() => reloaded.memoryStore.close());
  Object.defineProperty(reloaded.bili, 'accountUid', { value: '123456' });
  const repeat = t.mock.method(reloaded.bili, 'comment', async () => ({ ok: true, message: '已评论' }));
  const repeatLike = t.mock.method(reloaded.bili, 'like', async () => ({ ok: true, message: '已点赞' }));
  const repeatCoin = t.mock.method(reloaded.bili, 'coin', async () => ({ ok: true, message: '已投币' }));
  const react = reloaded.tools().find((item) => item.name === 'bili_act')!;
  assert.match(await react.handler({ action: 'like', bvid: NEW.bvid }), /已点过赞/);
  assert.match(await react.handler({ action: 'coin', bvid: NEW.bvid }), /已投过币/);
  assert.equal(repeatLike.mock.callCount(), 0);
  assert.equal(repeatCoin.mock.callCount(), 0);
  const manual = reloaded.tools().find((item) => item.name === 'bili_comment_reply')!;
  assert.match(await manual.handler({ bvid: NEW.bvid, text: '第二条', confirm: true }), /评论过/);
  assert.equal(repeat.mock.callCount(), 0);
});

test('同账号在视频评论区已有评论时，观察会提示且发评入口挡住重复', async (t) => {
  const { w, events, watch } = fixture(t, { biliReplyEnabled: true });
  Object.defineProperty(w.bili, 'accountUid', { value: '123456' });
  t.mock.method(w.bili, 'comments', async () => [{
    mid: '123456', user: '鱼鱼', message: '之前的评论', like: 0, at: NOW.toISOString(), rpid: 1, root: 0,
  }]);
  const comment = t.mock.method(w.bili, 'comment', async () => ({ ok: true, message: '已评论' }));
  await watch(NOW);
  assert.equal(events[0].meta?.hasCommented, true);
  const tool = w.tools().find((item) => item.name === 'bili_watch_review')!;
  const result = await tool.handler({ watch_id: events[0].meta?.watchId, decision: 'private', comment: '多发一条' });
  assert.match(result, /评论过/);
  assert.equal(comment.mock.callCount(), 0);
});

test('B 站已有点赞和投币会挡住重复，否则才执行动作', async (t) => {
  const { w, watch } = fixture(t);
  Object.defineProperty(w.bili, 'accountUid', { value: '123456' });
  if ('hasLiked' in w.bili) t.mock.method(w.bili, 'hasLiked', async () => true);
  if ('coinsForVideo' in w.bili) t.mock.method(w.bili, 'coinsForVideo', async () => 1);
  const like = t.mock.method(w.bili, 'like', async () => ({ ok: true, message: '已点赞' }));
  const coin = t.mock.method(w.bili, 'coin', async () => ({ ok: true, message: '已投币' }));
  const react = w.tools().find((item) => item.name === 'bili_act')!;
  assert.match(await react.handler({ action: 'like', bvid: NEW.bvid }), /已点过赞/);
  assert.match(await react.handler({ action: 'coin', bvid: NEW.bvid }), /已投过币/);
  assert.equal(like.mock.callCount(), 0);
  assert.equal(coin.mock.callCount(), 0);
});

test('模型点名的视频时长不符合限制时不擅自换片', async (t) => {
  const { w, watch } = fixture(t);
  const bad = { ...NEW, bvid: 'BV1xx411c7mE', title: '暂时没有时长的预览', duration: 0 };
  t.mock.method(w.bili, 'popular', async () => [bad, NEW]);
  const originalInfo = w.bili.info.bind(w.bili);
  t.mock.method(w.bili, 'info', async (bvid: string) => bvid === bad.bvid
    ? { ...await originalInfo(bvid), ...bad, duration: 3600 } : originalInfo(bvid));
  await watch(NOW, bad);
  assert.equal(w.biliWatch.count(), 1);
});

test('互动提交的网关响应无法确认时仍然拦住重试', async (t) => {
  const { w, watch } = fixture(t);
  Object.assign(w.bili, { csrf: 'test-csrf', selfUid: '123456' });
  const post = t.mock.method(globalThis, 'fetch', async () => new Response('bad gateway', { status: 502 }));
  const react = w.tools().find((item) => item.name === 'bili_act')!;
  await react.handler({ action: 'like', bvid: NEW.bvid });
  assert.match(await react.handler({ action: 'like', bvid: NEW.bvid }), /结果未确认/);
  assert.equal(post.mock.callCount(), 1);
});

test('观看决定执行途中换账号时，后续互动不会使用新账号', async (t) => {
  const { w, events, makeWorld, watch } = fixture(t, { biliReplyEnabled: true });
  Object.assign(w.bili, { csrf: 'test-csrf', selfUid: '123456' });
  await watch(NOW);
  const replacement = makeWorld();
  t.after(() => replacement.memoryStore.close());
  Object.assign(replacement.bili, { csrf: 'test-csrf', selfUid: '333333' });
  t.mock.method(replacement.bili, 'coinsForVideo', async () => 0);
  const coin = t.mock.method(replacement.bili, 'coin', async () => ({ ok: true, message: '已投币' }));
  t.mock.method(w.bili, 'like', async () => { w.bili = replacement.bili; return { ok: true, message: '已点赞' }; });
  const review = w.tools().find((item) => item.name === 'bili_watch_review')!;
  await review.handler({ watch_id: events[0].meta?.watchId, decision: 'private', like: true, coin: true });
  assert.equal(coin.mock.callCount(), 0);
});

test('同意 @ 才在B站评论表单里写入准确的昵称与 UID 映射', async (t) => {
  const { w, watch } = fixture(t);
  Object.assign(w.bili, { csrf: 'test-csrf', selfUid: '123456' });
  t.mock.method(w.bili, 'ownerName', async () => '主人');
  const bodies: URLSearchParams[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    bodies.push(init.body as URLSearchParams);
    return Response.json({ code: 0, data: { rpid: 1, reply: { content: { members: [{ mid: '654321' }] } } } });
  });
  const options = { mentionUid: '654321' };
  assert.equal((await w.bili.comment(NEW.bvid, '像在家里做面包', { ...options, mentionOwner: true })).ok, true);
  assert.equal((await w.bili.comment(NEW.bvid, '第二种做法', { ...options, mentionOwner: false })).ok, true);
  assert.match(bodies[0].get('message') ?? '', /^@主人 /);
  assert.deepEqual(JSON.parse(bodies[0].get('at_name_to_mid') ?? '{}'), { 主人: '654321' });
  assert.equal(bodies[1].has('at_name_to_mid'), false);
});

test('兴趣搜索的时长以时间串返回时，优先选择兴趣片源', async (t) => {
  const { w, watch } = fixture(t, { biliSelfWatchTopics: '烘焙' });
  const topic = { ...NEW, bvid: 'BV1xx411c7mE', title: '兴趣片源', duration: '08:00' };
  t.mock.method(w.bili, 'search', async () => [topic]);
  const popular = t.mock.method(w.bili, 'popular', async () => [NEW]);
  const originalInfo = w.bili.info.bind(w.bili);
  t.mock.method(w.bili, 'info', async (bvid: string) => bvid === topic.bvid
    ? { ...await originalInfo(bvid), ...topic, duration: 480 } : originalInfo(bvid));
  await watch(NOW, { ...topic, owner: NEW.owner, duration: 480 });
  assert.equal(w.biliWatch.list(1)[0].bvid, topic.bvid);
  assert.equal(popular.mock.callCount(), 0);
});

test('只列新旧候选，等鱼鱼选；可跳过，同一空闲重启后也不再问', async (t) => {
  const { w, events, invite, decide, makeWorld, host } = fixture(t);
  const info = t.mock.method(w.bili, 'info');
  const offer = (await invite(NOW))!;
  assert.match(offer.text, /新视频 discover：.*怎样烤面包/);
  assert.match(offer.text, /看过的旧视频 rewatch：.*潮汐和月亮/);
  assert.doesNotMatch(offer.text, /想继续的念头/);
  assert.equal(info.mock.callCount(), 0);
  await decide(offer, { action: 'skip', reason: '想趴一会儿' });
  assert.match(await decide(offer, { action: 'rewatch', bvid: OLD.bvid, mode: 'text' }), /已结束/);
  assert.equal(events.length, 0);
  assert.equal(w.biliWatch.count(), 1);
  w.memoryStore.close();
  const next = makeWorld();
  t.after(() => next.memoryStore.close());
  next.host = host;
  Object.assign(next.state, { agenda: [], sleeping: false, energy: 70, activity: w.state.activity, mood: w.state.mood });
  t.mock.method(next, 'probeLastUser', () => NOW.getTime() - 45 * 60_000);
  const later = new Date(NOW.getTime() + 60 * 60_000);
  t.mock.timers.setTime(later.getTime());
  const push = t.mock.method(host, 'pushEvent');
  await next.offerIdleActivity(later);
  assert.equal(push.mock.callCount(), 0);
});

test('可点名反复重看同一个喜欢的旧片，也可拒绝画面失败后转文字', async (t) => {
  const { w, invite, decide, events } = fixture(t, {}, { jpeg: true });
  w.biliWatch.record({ ...OLD, via: 'self', at: new Date(NOW.getTime() - 4 * 3_600_000).toISOString() });
  const first = (await invite(NOW))!;
  assert.match(await decide(first, { action: 'discover', bvid: OLD.bvid, mode: 'text' }), /所选类别/);
  await decide(first, { action: 'rewatch', bvid: OLD.bvid, mode: 'text', reason: '喜欢月亮的倒影' });
  assert.equal(events[0].meta?.bvid, OLD.bvid);
  const next = (await invite(new Date(NOW.getTime() + 4 * 3_600_000)))!;
  assert.match(next.text, /喜欢月亮的倒影/);
  t.mock.method(w, 'toolBiliFrames', async () => '没有画面');
  await decide(next, { action: 'rewatch', bvid: OLD.bvid, mode: 'frames' });
  assert.equal(events.length, 1);
});

test('不用 B站或主动联系也能写生活手记；同一次选择不能重复写', async (t) => {
  const { w, invite, decide, dataDir, events } = fixture(t, { biliChannelEnabled: false });
  const offer = (await invite(NOW))!;
  assert.doesNotMatch(offer.text, /新视频 discover|qzone：/);
  const args = { action: 'journal', text: '窗边刚飞来一只麻雀。\n\n待了一会儿。' };
  await Promise.all([decide(offer, args), decide(offer, args)]);
  const rows = readFileSync(join(dataDir, 'private-companion', 'journal.jsonl'), 'utf8').trim().split('\n');
  assert.equal(rows.length, 1);
  assert.deepEqual(JSON.parse(rows[0]), { ts: NOW.toISOString(), kind: '生活手记', text: args.text });
  assert.equal(w.state.pendingTrigger, null);
  assert.equal(events.length, 0);
});

test('空间动态仅在同账号在线时发，超时不会重复提交', async (t) => {
  const { w, invite, decide } = fixture(t, { qqChannelEnabled: true, idleQzoneEnabled: true });
  const status = { ...w.oneBot.status(), state: 'online' as const, selfId: '123', appName: 'SnowLuma' };
  t.mock.method(w.oneBot, 'status', () => status);
  const publish = t.mock.method(w.oneBot, 'call', async () => { throw new Error('超时'); });
  const offer = (await invite(NOW))!;
  assert.match(offer.text, /好友可见的 QQ 空间动态/);
  status.selfId = '456';
  const args = { action: 'qzone', text: '窗边的风很舒服' };
  assert.match(await decide(offer, args), /无法发表/);
  assert.equal(publish.mock.callCount(), 0);
  status.selfId = '123';
  await Promise.all([decide(offer, args), decide(offer, args)]);
  assert.deepEqual(publish.mock.calls.map((c) => c.arguments), [['send_qzone_msg', { content: args.text, ugc_right: 4 }]]);
  const later = (await invite(new Date(NOW.getTime() + 4 * 3_600_000)))!;
  assert.doesNotMatch(later.text, /qzone：/);
});

test('考虑期间主人回来、机会到期均不会执行旧选择', async (t) => {
  const { w, invite, decide, events } = fixture(t);
  const offer = (await invite(NOW))!;
  const probe = t.mock.method(w, 'probeLastUser', () => NOW.getTime());
  const args = { action: 'discover', bvid: NEW.bvid, mode: 'text' };
  assert.match(await decide(offer, args), /结束/);
  probe.mock.restore();
  t.mock.timers.setTime(NOW.getTime() + 11 * 60_000);
  assert.match(await decide(offer, args), /结束/);
  assert.equal(events.length, 0);
});

test('能从观看账找回清单外的老片，也能主动换关键词找新片，中途检索不算观看', async (t) => {
  const { w, invite, decide, events } = fixture(t);
  for (let i = 0; i < 12; i++) {
    w.biliWatch.record({ bvid: 'BV' + String(i).padStart(10, '0'), title: '最近的片' + i, at: NOW.toISOString(), via: 'self' });
  }
  t.mock.method(w.bili, 'history', async () => []);
  const offer = (await invite(NOW))!;
  assert.doesNotMatch(offer.text, /潮汐/);
  const results = await decide(offer, { action: 'find_old', query: '潮汐' });
  assert.match(results, /看过的旧视频.*BV1Lr4e64E1G/);
  t.mock.method(w.bili, 'search', async (q: string) => [{
    ...NEW, bvid: 'BV0000009999', duration: '08:00', title: q, author: '作者', cover: '', play: 1,
  }]);
  assert.match(await decide(offer, { action: 'find_new', query: '水族造景' }), /新视频.*水族造景/);
  assert.equal(events.length, 0);
  assert.equal(w.biliWatch.count(), 13);
  await decide(offer, { action: 'rewatch', bvid: OLD.bvid, mode: 'text' });
  assert.equal(events[0].meta?.bvid, OLD.bvid);
});

test('转写关闭时新片和重看分别优先带字幕', async (t) => {
  const { w, invite } = fixture(t);
  const silent = { ...NEW, bvid: 'BV1xx411c7mF', title: '无字幕口播' };
  t.mock.method(w.bili, 'popular', async () => [silent, NEW]);
  t.mock.method(w.bili, 'hasSubtitleTrack', async (id: string) => id !== silent.bvid);
  const offer = (await invite(NOW))!;
  assert.doesNotMatch(offer.text, /无字幕口播/);
  assert.match(offer.text, /有字幕轨/);
  assert.match(offer.text, /怎样烤面包/);
  assert.match(offer.text, /潮汐和月亮/);
});

test('打开无字幕时看视频后，候选不因没有字幕而被筛掉', async (t) => {
  const { w, invite } = fixture(t, { biliSpeechTranscription: true });
  const check = t.mock.method(w.bili, 'hasSubtitleTrack', async () => false);
  assert.match((await invite(NOW))!.text, /怎样烤面包/);
  assert.equal(check.mock.callCount(), 0);
});

for (const exit of ['工具关闭', '手动关窗', '播放结束']) {
  test('一起看' + exit + '后恢复闲时活动，暂停期间仍保留陪看', async t => {
    const { w, invite } = fixture(t);
    t.after(() => w.stopTogetherObserver());
    const status = { open: true, paused: true, ended: false, url: '/video/' + OLD.bvid };
    t.mock.method(w.together, 'open', async () => ({}));
    t.mock.method(w.together, 'status', async () => status);
    await w.togetherOpen(OLD.bvid);
    await w.captureTogetherObservation();
    assert.equal(await invite(NOW), undefined);
    if (exit === '工具关闭') await w.toolBiliTogetherClose();
    else {
      status.open = exit !== '手动关窗';
      status.ended = exit === '播放结束';
      await w.captureTogetherObservation();
    }
    assert.ok(await invite(NOW));
  });
}

const short = { ...NEW, bvid: 'BV14rs16uEbR', title: '番外', duration: 27 };
async function withInterest(t: TestContext) {
  const f = fixture(t, { biliSelfWatchMinMinutes: 1, biliMaxVideoMinutes: 10 });
  writeFileSync(join(f.dataDir, 'private-companion', 'idle-activities.json'), JSON.stringify({
    watchInterest: { watchId: 'last', at: NOW.toISOString(), title: OLD.title, text: '补番外' },
  }));
  const offer = await f.invite(NOW);
  assert.ok(offer);
  assert.match(offer.text, /补番外/);
  return { ...f, offer };
}

test('只有明确续接才能直接观看候选外的短片，观看后收起念头', async t => {
  const { w, offer, decide, events, dataDir } = await withInterest(t);
  const args = { action: 'discover', bvid: short.bvid, mode: 'text' };
  assert.match(await decide(offer, args), /不在所选类别/);
  t.mock.method(w.bili, 'info', async () => ({ ...short, aid: 1, cid: 1, pages: [], stat: {} }));
  assert.match(await decide(offer, { ...args, continue_interest: true }), /已看完/);
  assert.equal(events[0].meta?.bvid, short.bvid);
  assert.equal(JSON.parse(readFileSync(join(dataDir, 'private-companion', 'idle-activities.json'), 'utf8')).watchInterests.length, 0);
});

test('续接搜索可找短片，未找到时记日志', async t => {
  const { w, offer, decide, dataDir } = await withInterest(t);
  t.mock.method(w.bili, 'search', async (q: string) => q === '番外' ? [{ ...short, duration: '00:27' }] : []);
  const args = { action: 'find_new', query: '番外' };
  assert.doesNotMatch(await decide(offer, args), /BV14rs16uEbR/);
  assert.match(await decide(offer, { ...args, continue_interest: true }), /BV14rs16uEbR/);
  await decide(offer, { ...args, query: '不存在', continue_interest: true });
  assert.match(readFileSync(join(dataDir, 'private-companion', 'mind.jsonl'), 'utf8'), /续接.*没有/);
});

test('续接仍遵守最长时长，记录原因并保留念头', async t => {
  const { w, offer, decide, dataDir, events } = await withInterest(t);
  t.mock.method(w.bili, 'info', async () => ({ ...short, duration: 601 }));
  const result = await decide(offer, { action: 'discover', bvid: short.bvid, mode: 'text', continue_interest: true });
  assert.match(result, /超过/);
  assert.match(readFileSync(join(dataDir, 'private-companion', 'mind.jsonl'), 'utf8'), /续接.*超过/);
  assert.equal(events.length, 0);
  assert.equal(JSON.parse(readFileSync(join(dataDir, 'private-companion', 'idle-activities.json'), 'utf8')).watchInterests[0].watchId, 'last');
});

test('续接搜索区分网络失败和无字幕，并且不写入异常原文', async t => {
  const { w, offer, decide, dataDir } = await withInterest(t);
  const args = { action: 'find_new', query: '番外', continue_interest: true };
  const search = t.mock.method(w.bili, 'search', async () => [{ ...short, duration: '00:27' }]);
  search.mock.mockImplementationOnce(async () => { throw new Error('private-url'); });
  assert.match(await decide(offer, args), /搜索失败/);
  t.mock.method(w.bili, 'hasSubtitleTrack', async () => false);
  assert.match(await decide(offer, args), /字幕/);
  const log = readFileSync(join(dataDir, 'private-companion', 'mind.jsonl'), 'utf8');
  assert.match(log, /搜索失败/);
  assert.doesNotMatch(log, /private-url/);
});

test('保留旧版念头和新念头，明确按本次编号选片，仅收起完成的一条', async t => {
  const { w, events, offer, decide, invite } = await withInterest(t);
  await decide(offer, { action: 'discover', bvid: NEW.bvid, mode: 'text' });
  const review = w.tools().find(tool => tool.name === 'bili_watch_review')!;
  await review.handler({ watch_id: events[0].meta?.watchId, decision: 'private', next_interest: '面包下集' });
  const second = (await invite(new Date(+NOW + 86_400_000)))!;
  assert.match(second.text, /面包下集/);
  assert.match(second.text, /补番外/);
  const args = { action: 'rewatch', bvid: OLD.bvid, mode: 'text', continue_interest: true };
  assert.match(await decide(second, args), /interest_index/);
  assert.match(await decide(second, { ...args, interest_index: 3 }), /interest_index/);
  assert.match(await decide(second, { ...args, interest_index: 2 }), /已看完/);
  const third = (await invite(new Date(+NOW + 2 * 86_400_000)))!;
  assert.match(third.text, /面包下集/);
  assert.doesNotMatch(third.text, /补番外/);
  assert.match(await decide(third, { action: 'drop_interest', interest_index: 1 }), /放下/);
  assert.doesNotMatch((await invite(new Date(+NOW + 3 * 86_400_000)))!.text, /面包下集/);
});

test('兴趣最多五条，去重并逐条过期，过时编号不能误删替换后的想法', async t => {
  const { dataDir, invite, decide } = fixture(t);
  const path = join(dataDir, 'private-companion', 'idle-activities.json');
  const make = (n: number, hours: number) => ({
    watchId: 'item-' + hours, title: OLD.title, at: new Date(+NOW - hours * 3600000).toISOString(), text: '想法' + n,
  });
  const watchInterests = [make(9, 170), make(6, 6), make(5, 5), make(4, 4), make(3, 3), make(2, 2), make(1, 1), make(1, 0)];
  writeFileSync(path, JSON.stringify({ watchInterests }));
  const offer = (await invite(NOW))!;
  assert.deepEqual(offer.text.match(/想法\d/g), ['想法1', '想法2', '想法3', '想法4', '想法5']);
  writeFileSync(path, JSON.stringify({ watchInterests: [make(8, 7), make(2, 2)] }));
  assert.match(await decide(offer, { action: 'drop_interest', interest_index: 1 }), /已更新/);
  const next = (await invite(new Date(+NOW + 163 * 3600000)))!;
  assert.deepEqual(next.text.match(/想法\d/g), ['想法2']);
});

for (const blocked of ['low-value', 'undelivered']) {
  test('观后分享暂缓后退让 15 分钟，重载后仍能分享一次：' + blocked, async (t) => {
    const { w, events, watch, makeWorld, host } = fixture(t, { proactiveEnabled: true });
    await watch(NOW);
    const id = events[0].meta?.watchId;
    await w.tools().find(tool => tool.name === 'bili_watch_review')!.handler({ watch_id: id, decision: 'now' });
    if (blocked === 'low-value') {
      Object.assign(w, { decideProactive: () => ({ ok: false, reason: '暂缓', code: blocked, score: 0 }) });
    } else {
      Object.assign(w, { push: async () => ({ delivered: false }) });
    }
    assert.equal(await w.maybeProactiveInner(NOW), false);
    assert.equal(w.state.biliWatchReviews[0].dueAt, new Date(+NOW + 900_000).toISOString());
    w.memoryStore.close();
    const next = makeWorld();
    next.host = host;
    t.mock.method(next, 'probeLastUser', () => +NOW - 45 * 60_000);
    try {
      assert.equal(await next.maybeProactiveInner(new Date(+NOW + 899_999)), false);
      assert.equal(await next.maybeProactiveInner(new Date(+NOW + 900_000)), true);
      assert.ok(next.state.biliWatchReviews[0].offeredAt);
      next.onEventsSettled([events.at(-1)!], 'delivered');
      next.outputTap().onEvent({ type: 'response.output_text.delta', delta: NEW.bvid });
      next.onTurnEnded();
      assert.equal(next.state.biliWatchReviews.length, 0);
      assert.equal(events.filter(e => e.type === 'companion.proactive').length, 1);
    } finally { next.memoryStore.close(); }
  });
}

test('观后决定用短编号，编号错误不猜测也不执行互动', async (t) => {
  const { w, events, watch } = fixture(t);
  await watch(NOW);
  assert.match(String(events[0].meta?.watchId), /^w[0-9a-f]{10}$/);
  const tool = w.tools().find(tool => tool.name === 'bili_watch_review')!;
  assert.match(await tool.handler({ watch_id: 'w-invalid', decision: 'now', coin: true }), /不要猜/);
  assert.equal(w.state.biliWatchReviews[0].dueAt, null);
});

test('搜索 412 后换关键词也不重试，投币 -401 单独退让，不影响点赞', async (t) => {
  const { w } = fixture(t);
  Object.assign(w.bili, { csrf: 'test' });
  let searches = 0, coins = 0;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.includes('/finger/spi')) return Response.json({ data: { b_3: 'test' } });
    if (url.includes('/search/type')) return ++searches === 1
      ? new Response(null, { status: 412 }) : Response.json({ code: 0, data: { result: [] } });
    if (url.includes('/coin/add')) return Response.json({ code: ++coins === 1 ? -401 : 0 });
    if (url.includes('/archive/like')) return Response.json({ code: 0 });
    throw new Error('unexpected request');
  });
  await assert.rejects(w.bili.search('烤面包'), /412/);
  await assert.rejects(w.bili.search('换个词'), /不要换关键词/);
  assert.match((await w.bili.coin(NEW.bvid)).message, /-401/);
  assert.equal((await w.bili.coin(OLD.bvid)).ok, false);
  assert.equal((await w.bili.like(OLD.bvid)).ok, true);
  assert.deepEqual([searches, coins], [1, 1]);
  t.mock.timers.setTime(+NOW + 30 * 60_000);
  await w.bili.search('新关键词');
  assert.equal((await w.bili.coin(OLD.bvid)).ok, true);
  assert.deepEqual([searches, coins], [2, 2]);
});

test('到期的视频分享可以排在普通旧话题前，不误删原候选', async (t) => {
  const { w, events, watch } = fixture(t, { proactiveEnabled: true });
  await watch(NOW);
  await w.tools().find(tool => tool.name === 'bili_watch_review')!.handler({
    watch_id: events[0].meta?.watchId, decision: 'now',
  });
  w.state.pendingTrigger = { key: 'thread-stale:a', threadId: 'a', source: 'memory',
    at: NOW.toISOString(), reason: '旧话题', salience: 0.7 };
  assert.equal(await w.maybeProactiveInner(NOW), true);
  assert.match(events[1].text, /想聊聊自己看过的/);
  assert.equal(w.state.pendingTrigger?.key, 'thread-stale:a');
  w.onEventsSettled([events[1]], 'delivered');
  w.outputTap().onEvent({ type: 'response.output_text.delta', delta: NEW.title });
  w.onTurnEnded();
  assert.equal(w.state.biliWatchReviews.length, 0);
});

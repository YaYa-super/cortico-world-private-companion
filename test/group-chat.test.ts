import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { WebSocketServer } from 'ws';
import { create, defaults } from '../src/index.ts';
import { parseMessagePayload } from '../src/channels/onebot.ts';
import { isHumanEvent } from '../src/event-filter.ts';

const bot = '123456';
const peer = '456789';
const group = '111111';
const other = '222222';
const question = '请问大家有谁了解这个情况吗？';
const at = (qq: string) => ({ type: 'at', data: { qq } });
const say = (text: string) => ({ type: 'text', data: { text } });
const reply = (id: number) => ({ type: 'reply', data: { id } });
function packet(id: number, message: unknown, g = group, user = peer) {
  return { post_type: 'message', self_id: Number(bot), sender: { nickname: '成员' },
    message_type: g ? 'group' : 'private', message_id: id, group_id: g, user_id: user, message };
}

function setup(t: TestContext) {
  const dataDir = mkdtempSync(join(tmpdir(), 'companion-group-'));
  const cfg = { ...defaults(), memoryEnabled: true, memoryCapture: true, qqChannelEnabled: true, proactiveEnabled: true };
  const w = create({ id: 'companion', cfg, dataDir, botDir: dataDir, packageDir: dataDir, repoRoot: dataDir,
    timezone: 'Asia/Shanghai', secret: () => '', storeSecret() {}, persist() {}, async restart() {} } as never) as any;
  t.after(() => { w.memoryStore.close(); rmSync(dataDir, { recursive: true, force: true }); });
  const events: any[] = [];
  const delivered = () => events.filter(e => e.contextDelivery === 'deliver');
  w.host = {
    log: { warn() {}, info() {} },
    store: { latestCursor: () => events.length, get: (i: number) => events[i - 1] },
    async pushEvent(e: any, opts: { deliver?: boolean; trigger: string }) {
      const row = { ...e, cursor: events.length + 1, trigger: opts.trigger, contextDelivery: opts.deliver === false ? 'archive-only' : 'deliver' };
      events.push(row);
      return row;
    },
  };
  w.oneBot.statusExtra.selfId = bot;
  const send = (id: number, message: unknown, g = group, user = peer) => w.handleQqMessage(parseMessagePayload(packet(id, message, g, user)));
  const settle = (...items: any[]) => w.onEventsSettled(items.filter(e => e.source === w.id), 'delivered');
  return { w, events, send, delivered, settle, cfg };
}

test('闲聊、发给别人的提问、全体、复读和嵌套转发只归档，不进入私聊记忆、转写或图片理解', async t => {
  const { w, send, delivered, events } = setup(t);
  let expensive = 0;
  w.voice.transcribe = async () => { expensive++; return { text: '私密语音' }; };
  w.ctx.cfg.qqTranscribeVoice = true;
  w.oneBot.mediaGet = () => { expensive++; return null; };
  const message = parseMessagePayload(packet(0, [say('早呀')]));
  await w.handleQqMessage({ ...message, voicePaths: ['unused'], imageKeys: ['unused'] });
  for (let i = 1; i <= 30; i++) await send(i, i % 2 ? '哈哈哈！' : '哈哈哈');
  await send(31, [at('all'), say(question)]);
  await send(32, [at(other), say(question)]);
  await send(33, [reply(11), say(question)]);
  await send(34, [{ type: 'node', data: { content: [at(bot), say(question)] } }]);
  await send(35, [say('@123456 是你在说话吗？')]);
  await send(36, '怎么还没下班？');
  await send(37, [at(bot), say('自己')], group, bot);
  assert.equal(w.state.pendingTrigger, null);
  assert.equal(delivered().length, 0);
  assert.equal(expensive, 0);
  assert.ok(events.some(e => e.text.includes('哈哈哈')));
  await send(38, [at(bot), say('你好')]);
  await send(39, '私聊保留', '');
  assert.equal(delivered().length, 2);
  assert.equal(isHumanEvent(delivered()[0]), true);
  w.captureIncoming();
  assert.equal(w.memoryStore.recentEvents(24).length, 1);
  assert.match(w.memoryStore.recentEvents(24)[0].text, /私聊保留/);
});

test('明确求助只生成无原文的弱候选。冷却按群隔离，@ 本人覆盖本群旧候选，不受冷却限制', async t => {
  const { w, send, delivered } = setup(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  await send(1, question);
  assert.equal(w.state.pendingTrigger.reason, 'QQ 群里有新消息');
  assert.match(w.state.pendingTrigger.key, /111111:1$/);
  w.state.pendingTrigger = null;
  await send(2, question.replace('？', '?!'), group, '777777');
  await send(3, '请问大家有谁会调这个音量吗？');
  assert.equal(w.state.pendingTrigger, null);
  await send(4, question, other);
  assert.match(w.state.pendingTrigger.key, /222222:4$/);
  await send(5, [at(bot), say('这题呢')], other);
  assert.equal(w.state.pendingTrigger, null);
  await send(6, '[CQ:at,qq=123456]下一题');
  await send(6, '[CQ:at,qq=123456]下一题');
  await send(7, '[CQ:at,qq=123456]下一题！');
  await send(6, '[CQ:at,qq=123456]下一题', other);
  assert.deepEqual(delivered().map(e => e.meta.messageId), ['5', '6', '6']);
  assert.equal(w.state.proactiveCount, 0);
  t.mock.timers.tick(121_000);
  await send(8, '请问大家谁知道怎么导出文档？');
  assert.match(w.state.pendingTrigger.key, /111111:8$/);
});

test('同一轮的 QQ 最近消息、引用、直接发送和通用 action 都不能越群；混合群不猜目的地', async t => {
  const { w, send, delivered, settle } = setup(t);
  const captured: unknown[] = [];
  w.oneBot.call = async (action: string, params: unknown) => { captured.push({ action, params }); return { data: { message_id: 44 } }; };
  w.oneBot.messages = [packet(17, '本群的内容'), packet(18, '另一群内容', other), packet(19, '个人隐私', '')].map(parseMessagePayload);
  await send(20, [at(bot), say('看一下群消息')]);
  settle(delivered()[0]);
  assert.equal(w.inGroupTurn(), true);
  const recent = await w.toolQqRecent({});
  assert.match(recent, /本群的内容/);
  assert.doesNotMatch(recent, /另一群内容|个人隐私/);
  for (const id of ['18', '19']) await w.toolQqReply({ message_id: id, text: '不能发' });
  for (const [target_type, target_id] of [['group', other], ['private', peer]]) await w.toolQqSend({ target_type, target_id, text: '不能发' });
  await w.toolOneBotCall({ action: 'send_private_msg', params: { user_id: peer, message: '不能发' }, confirm: true });
  assert.equal(captured.length, 0);
  await w.toolQqReply({ message_id: '17', text: '在这里' });
  await w.toolQqSend({ target_type: 'group', target_id: group, text: '在这里' });
  assert.equal(captured.length, 2);
  await send(21, [at(bot), say('另一个群')], other);
  settle(...delivered());
  await w.toolQqSend({ target_type: 'group', target_id: group, text: '不确定不发' });
  assert.equal(captured.length, 2);
  w.onTurnEnded();
  assert.equal(w.inGroupTurn(), false);
  await w.toolQqSend({ target_type: 'private', target_id: peer, text: '普通私聊' });
  assert.equal(captured.length, 3);
});

test('模拟 OneBot 只认同群顶层引用和确切的成功发送回执，拒绝跨群、私人引用、伪造、嵌套和另 @ 他人的消息', {timeout: 7000}, async t => {
  const { w, events, delivered } = setup(t);
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>(resolve => server.once('listening', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  t.after(async () => { await w.oneBot.stop(); for (const s of server.clients) s.terminate(); server.close(); });
  const actions: string[] = [];
  server.on('connection', socket => socket.on('message', raw => {
    const { action, params, echo } = JSON.parse(raw.toString());
    actions.push(action);
    let data: any = {};
    if (action === 'get_login_info') data = { user_id: Number(bot) };
    if (action === 'send_group_msg') data = { message_id: 101 };
    if (action === 'get_msg') {
      const id = Number(params.message_id);
      data = id === 101 ? {} : packet(id === 106 ? 105 : id, [say('引用原文' + id)],
        id === 102 ? other : id === 103 ? '' : group, id === 104 ? peer : bot);
    }
    socket.send(JSON.stringify({ status: 'ok', retcode: 0, echo, data }));
  }));
  w.oneBot.saveConfig({ wsUrl: 'ws://127.0.0.1:' + addr.port, receive: 'private:* group:*', enabled: true });
  await w.oneBot.start();
  await w.oneBot.waitReady();
  await w.oneBot.sendGroup(group, '测试回复');
  const client = [...server.clients][0];
  const replay = (id: number, message: unknown) => client.send(JSON.stringify(packet(id, message)));
  replay(1, [reply(101), say('直接回给鱼鱼')]);
  replay(2, [reply(102), say('跨群')]);
  replay(3, [reply(103), say('跨私聊')]);
  replay(4, [reply(104), say('同群回别人')]);
  replay(5, '[CQ:reply,id=105]确实是鱼鱼发的');
  replay(6, [reply(106), say('反查 ID 不符')]);
  replay(7, [reply(105), at(peer), say('在问别人')]);
  replay(8, [{ type: 'forward', data: { message: [reply(105), at(bot)] } }]);
  replay(9, [reply(104), at(bot), say('但直接 @ 鱼鱼')]);
  replay(10, [say('[CQ:at,qq=123456]')]);
  replay(11, [at(bot), say('重投')]);
  replay(11, [at(bot), say('重投')]);
  for (let i = 0; i < 100 && events.length < 11; i++) await wait(10);
  assert.deepEqual(delivered().map(e => e.meta.messageId).sort(), ['1', '11', '5', '9']);
  assert.equal(events.length, 11);
  assert.doesNotMatch(JSON.stringify(events), /引用原文10[23]/);
  assert.ok(actions.includes('get_msg'));
});

test('群公开求助复核只看原群，群名、昵称和外部正文不进入内部唤醒。已被回答的求助不再考虑', async t => {
  const { w, cfg, send, settle, delivered } = setup(t);
  Object.assign(cfg, { idleGateMin: 0, quietStart: '00:00', quietEnd: '00:00' });
  Object.assign(w.state, { sleeping: false, restUntil: '', lastProactiveAt: '' });
  w.oneBot.config.receive = 'group:* private:*';
  w.probeLastUser = () => null;
  w.decideProactive = () => ({ ok: true, mode: 'utility', code: 'ok', reason: '可考虑', score: 0.8 });
  w.oneBot.messages = [packet(55, question), packet(56, '私聊消息', ''), packet(57, '别群的消息', other)].map(parseMessagePayload);
  await send(55, question);
  assert.equal(await w.maybeProactiveInner(new Date()), true);
  const wake = delivered()[0];
  assert.equal(wake.meta.companionGroupId, group);
  assert.doesNotMatch(wake.text, /成员|谁了解|私聊消息|别群的消息/);
  settle(wake);
  const seen = await w.toolQqRecent({});
  assert.match(seen, /谁了解/);
  assert.doesNotMatch(seen, /私聊消息|别群的消息/);
  w.onTurnEnded();
  await send(58, question, other);
  assert.ok(w.state.pendingTrigger);
  await send(59, [reply(58), say('解决了')], other, '778899');
  assert.equal(w.state.pendingTrigger, null);
});

test('账号切换不读取前一账号的缓存，失配的同号消息不可引用，私聊默认不混入群聊', async t => {
  const { w } = setup(t);
  w.oneBot.messages = [packet(17, '本群的内容'), packet(17, '另一群内容', other), packet(19, '个人隐私', '')].map(parseMessagePayload);
  assert.equal(w.oneBot.findMessage('17'), null);
  assert.match(await w.toolQqRecent({}), /个人隐私/);
  assert.doesNotMatch(await w.toolQqRecent({}), /另一群内容|本群的内容/);
  assert.match(await w.toolQqRecent({ group_id: group }), /本群的内容/);
  w.oneBot.statusExtra.selfId = '777777';
  assert.equal(w.oneBot.findMessage('17', group), null);
  assert.doesNotMatch(await w.toolQqRecent({ group_id: group }), /本群的内容/);
  assert.doesNotMatch(await w.toolQqRecent({}), /个人隐私/);
});

test('只在明确求助时创建弱候选，复读切换 CQ 字符串与数组也只唤醒一次', async t => {
  const { w, send, delivered, settle } = setup(t);
  await send(1, '有人今天去吃饭啦');
  await send(2, '大家都知道今天下雨了。');
  assert.equal(w.state.pendingTrigger, null);
  await send(3, [at(bot), say('在吗')]);
  await send(4, '[CQ:at,qq=123456] 在吗？');
  assert.equal(delivered().length, 1);
  settle(delivered()[0]);
  w.oneBot.statusExtra.selfId = '777777';
  let sent = false;
  w.oneBot.sendGroup = async () => { sent = true; };
  await w.toolQqSend({ target_type: 'group', target_id: group, text: '不应使用另一个账号发送' });
  assert.equal(sent, false);
});

test('群聊和私聊在同一批投递时不猜接收人，不支持结清回调时这轮停发，下一轮恢复', async t => {
  const { w, send, delivered, settle } = setup(t);
  const phase = (state: string) => w.onRunPhase({ state, running: [], enteredAt: new Date().toISOString() });
  let sent = 0;
  w.oneBot.sendGroup = async () => sent++;
  const attempt = () => w.toolQqSend({ target_type: 'group', target_id: group, text: '混合内容' });
  await send(1, [at(bot), say('在吗')]);
  await send(2, '这是主人的私聊', '');
  phase('delivering');
  settle(...delivered());
  phase('model');
  await attempt();
  assert.equal(sent, 0);
  phase('idle');
  await send(3, [at(bot), say('我再问一次')]);
  phase('delivering');
  phase('model');
  await attempt();
  assert.equal(sent, 0);
  phase('idle');
  assert.equal(w.inGroupTurn(), false);
  await send(4, [at(bot), say('这次只在群说话')]);
  phase('delivering');
  settle(delivered().at(-1));
  phase('model');
  await attempt();
  assert.equal(sent, 1);
});

test('大量无关刷屏之后的直接 @ 仍能正常回复，连续空 @ 只打扰一次，合成语音期间切换账号不发送', async t => {
  const { w, send, delivered, settle } = setup(t);
  for (let i = 0; i < 90; i++) await send(i, '刷屏');
  await send(100, [at(bot)]);
  await send(101, [at(bot)]);
  assert.equal(delivered().length, 1);
  w.onRunPhase({ state: 'delivering', running: [], enteredAt: new Date().toISOString() });
  settle(delivered()[0]);
  let sent = 0;
  w.oneBot.sendGroup = async () => sent++;
  w.oneBot.sendVoice = async () => sent++;
  w.previewVoice = async () => { w.oneBot.statusExtra.selfId = '999999'; return Buffer.from('test').toString('base64'); };
  const action = { target_type: 'group', target_id: group, text: '可以' };
  await w.toolQqSend(action);
  assert.equal(sent, 1);
  await w.toolQqSend({ ...action, voice: true });
  assert.equal(sent, 1);
});

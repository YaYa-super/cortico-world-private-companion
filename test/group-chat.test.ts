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

function groupFixture(t: TestContext, listen = false) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.parse('2026-12-29T06:00:00Z') });
  const setupResult = setup(t);
  const { w, cfg } = setupResult;
  Object.assign(cfg, { qqGroupListenEnabled: listen, qqGroupListenIds: group + ',' + other,
    quietStart: '00:00', quietEnd: '00:00', sleepStart: '00:00', sleepEnd: '00:00' });
  Object.assign(w.state, { sleeping: false, restUntil: '' });
  w.oneBot.saveConfig({ receive: 'group:* private:*', enabled: true });
  w.oneBot.state = 'online';
  w.oneBot.statusExtra.connectedAt = new Date().toISOString();
  const inputs: any[] = [];
  const sent: any[] = [];
  let response: string[] = [];
  w.groupListener.opts.decide = async (input: any) => { inputs.push(input); return response; };
  w.oneBot.call = async (action: string, params: any) => {
    sent.push({ action, ...params });
    return { status: 'ok', retcode: 0, data: { message_id: sent.length } };
  };
  t.after(() => w.groupListener.reset());
  const tick = async (ms = 8000) => {
    t.mock.timers.tick(ms);
    await new Promise<void>(resolve => setImmediate(resolve));
  };
  return { ...setupResult, inputs, sent, tick, replyWith: (...parts: string[]) => { response = parts; } };
}

test('求助和点名均不会挤占主人候选，求助按群冷却，重复点名合并', async t => {
  const { w, send, delivered, inputs, tick } = groupFixture(t);
  await send(1, question);
  await tick();
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].mode, 'question');
  await send(2, question.replace('？', '?!'), group, '777777');
  await send(3, '请问大家有谁会调这个音量吗？');
  await send(4, question, other);
  await send(5, [at(bot), say('这题呢')], other);
  await send(6, '[CQ:at,qq=123456]下一题');
  await send(6, '[CQ:at,qq=123456]下一题');
  await send(7, '[CQ:at,qq=123456]下一题！');
  await send(6, '[CQ:at,qq=123456]下一题', other);
  await tick();
  assert.equal(inputs.length, 1);
  assert.deepEqual(delivered().map(e => e.meta.messageId), ['5', '6', '6']);
  assert.equal(w.state.proactiveCount, 0);
  assert.equal(w.state.pendingTrigger, null);
  await tick(121_000);
  await send(8, '请问大家谁知道怎么导出文档？');
  await tick();
  assert.equal(inputs.length, 2);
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
  t.after(async () => {
    // 等客户端清理 ws 关闭定时器，避免下一项测试的模拟时钟接管真实 clearTimeout。
    const socket = w.oneBot.socket;
    const closed = socket && new Promise<void>(resolve => socket.once('close', resolve));
    await w.oneBot.stop();
    for (const s of server.clients) s.terminate();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await closed;
  });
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

test('旁听默认关，旧公开求助只有本句，已被引用回答的取消，不带私聊、其他群或普通闲聊', async t => {
  const { w, send, delivered, inputs, tick } = groupFixture(t);
  await send(51, '本群普通聊天');
  await send(52, '另一个群里的事情', other);
  await send(53, '私人话题', '');
  await send(55, question);
  await send(58, question, other);
  await send(59, [reply(58), say('解决了')], other, '778899');
  await tick();
  assert.equal(inputs.length, 1);
  assert.deepEqual(inputs[0].lines, [{from:'群友1', text:question}]);
  assert.doesNotMatch(JSON.stringify(inputs), /私人话题|普通聊天|成员|另一个群/);
  assert.deepEqual(delivered().map(e => e.meta.messageId), ['53']);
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

test('指定群普通闲聊合并一次判断，只给本群文字，三条短答只计一次，不受主人开关和额度影响', async t => {
  const { w, cfg, send, tick, inputs, sent, replyWith, delivered } = groupFixture(t, true);
  cfg.proactiveEnabled = false;
  cfg.proactiveDailyCap = 1;
  cfg.qqGroupListenIds = group;
  cfg.styleNote = '私人设定';
  w.state.proactiveCount = 1;
  w.state.lastProactiveAt = new Date().toISOString();
  w.state.pendingTrigger = { source: 'memory', reason: '主人生日', key: 'birthday' };
  await send(1, '🐟私聊内容', '');
  const before = JSON.stringify(w.state);
  replyWith('我也想玩', '上一局下了多久啊', '再来一盘怎么样');
  await send(2, '未选中群的普通话题', other);
  await send(3, '今天五子棋下了好久');
  await tick(4000);
  await send(4, '这盘足足花了二十分钟！', group, '1234567');
  await send(5, '这盘足足花了二十分钟');
  await tick(3999);
  assert.equal(inputs.length, 0);
  await tick(1);
  assert.equal(inputs.length, 1);
  assert.deepEqual(inputs[0].lines, [
    {from:'群友1', text:'今天五子棋下了好久'}, {from:'群友2', text:'这盘足足花了二十分钟！'},
  ]);
  assert.doesNotMatch(JSON.stringify(inputs), /私聊|生日|未选中|私人设定|成员|123456/);
  assert.equal(sent.length, 1);
  await tick(1200);
  await tick(1200);
  assert.deepEqual(sent.map(r => r.message[0].data.text), ['我也想玩','上一局下了多久啊','再来一盘怎么样']);
  assert.ok(sent.every(r => r.action === 'send_group_msg' && r.group_id === group && r.message[0].type === 'text'));
  assert.deepEqual(w.qqSnapshot().listening, [{ group, checks:1, sent:1, limit:15, receiving:true }]);
  assert.deepEqual(delivered().map(e => e.meta.messageId), ['1']);
  assert.equal(JSON.stringify(w.state), before);
  await send(6, '再来一盘我肯定赢');
  await tick(61_000);
  assert.equal(inputs.length, 1);
  await tick(240_000);
  await send(7, '这一次终于赢啦');
  await tick();
  assert.equal(inputs.length, 2);
  assert.ok(inputs[1].lines.some((l: any) => l.from === '我' && l.text === '我也想玩'));
});

test('判断、成功插话、沉默分开计数，限额和静默跨午夜，重建后冷却不丢', async t => {
  const { w, cfg, send, tick, inputs, sent, replyWith } = groupFixture(t, true);
  cfg.qqGroupListenDailyLimit = 1;
  cfg.qqGroupListenQuietHours = '13:00-15:00';
  await send(1, '现在不该打扰');
  await tick();
  assert.equal(inputs.length, 0);
  cfg.qqGroupListenQuietHours = '23:00-07:00';
  for (let i = 0; i < 5; i++) {
    await send(i + 2, '不同的群聊内容' + i);
    await tick();
    await send(i + 20, '刚刚说了' + i);
    await tick(53_000);
  }
  assert.equal(inputs.length, 4);
  assert.equal(sent.length, 0);
  replyWith('我也喜欢');
  await send(33, '聊聊秋天的色彩', other);
  await tick();
  assert.equal(sent.length, 1);
  const { GroupListener } = await import('../src/group-listen.ts');
  const { readFileSync } = await import('node:fs');
  const saved = readFileSync(w.groupListener.opts.file,'utf8');
  assert.doesNotMatch(saved,/不同的群聊|我也喜欢|秋天的色彩/);
  w.groupListener = new GroupListener(w.groupListener.opts);
  const stats = () => w.qqSnapshot().listening.map((g:any) => [g.checks,g.sent]);
  assert.deepEqual(stats(), [[4,0],[1,1]]);
  await tick(360_000);
  await send(34, '已经换了话题', other);
  await tick();
  assert.equal(sent.length, 1);
  await tick(10 * 3600_000);
  assert.deepEqual(stats(), [[0,0],[0,0]]);
  await send(35, '已经到第二天早上零点', other);
  await tick();
  assert.equal(sent.length, 1);
  await tick(7 * 3600_000);
  await send(36, '早晨空气好清新', other);
  await tick();
  assert.equal(sent.length, 2);
});

test('点名和引用优先，取消等待、在途模型判断和剩余分句，不能双回', async t => {
  const { w, send, tick, inputs, sent, delivered, replyWith } = groupFixture(t, true);
  replyWith('今晚吃鱼', '可以吗');
  await send(1, [at(bot), say('晚饭吃点啥')]);
  await send(2, '陪我再想想');
  await tick();
  assert.equal(inputs.length, 0);
  await tick(60_000);
  await send(3, '今天又加班啦');
  await send(4, [at(bot), say('你也加班吗')]);
  await tick();
  assert.equal(inputs.length, 0);
  await send(5, '那今天晚饭怎么办', other);
  await tick();
  assert.equal(sent.length, 1);
  await w.handleQqMessage({ ...parseMessagePayload(packet(6, [reply(123), say('真的吗')], other)), replyUserId: bot });
  await tick(1800);
  assert.equal(sent.length, 1);
  let resolve!: (s: string[]) => void;
  w.groupListener.opts.decide = () => new Promise<string[]>(r => { resolve = r; });
  await tick(60_000);
  await send(7, '还有一个办法');
  await tick();
  await send(8, [at(bot), say('你说说看')]);
  resolve(['已经过时的答案']);
  await tick(10);
  assert.equal(sent.length, 1);
  assert.deepEqual(delivered().map(e=>e.meta.messageId), ['1','4','6','8']);
});

test('失联、换号、移除接收范围、重复文本和机器消息不会让待发的内容外发', async t => {
  const { w, send, tick, inputs, sent, replyWith, cfg } = groupFixture(t, true);
  replyWith('听起来不错');
  await send(1, '哈哈哈哈');
  await send(2, '[CQ:image,file=123]');
  await send(3, [at('all'), say('大家好呀')]);
  await w.handleQqMessage(parseMessagePayload({...packet(4,'欢迎入群'), sender: {is_bot:true}}));
  await tick();
  assert.equal(inputs.length, 0);
  for (const [i, change] of [
    () => { w.oneBot.state = 'disabled'; },
    () => { w.oneBot.statusExtra.selfId = '1234567'; },
    () => { w.oneBot.config.receive = 'private:*'; },
    () => { cfg.qqGroupListenEnabled = false; },
    () => { w.state.sleeping = true; },
    () => { w.groupListener.reset(); },
  ].entries()) {
    w.oneBot.state = 'online';
    w.oneBot.statusExtra.selfId = bot;
    w.oneBot.config.receive = '*';
    cfg.qqGroupListenEnabled = true;
    w.state.sleeping = false;
    await send(i+5, '今天有什么活动' + i);
    change();
    await tick();
  }
  assert.equal(inputs.length, 0);
  assert.equal(sent.length, 0);
});

test('只有明确成功才计数，失败不重发；无论何种工具，发群均不记为打扰主人', async t => {
  const { w, send, tick, replyWith } = groupFixture(t, true);
  let attempts = 0;
  w.oneBot.call = async () => ++attempts === 2 ? {status:'ok',retcode:0,data:{message_id:102}} : {status:'async',retcode:1};
  replyWith('确实', '听起来很累');
  await send(5, '今天通勤了三小时');
  await tick();
  assert.equal(attempts,1);
  assert.equal(w.qqSnapshot().listening[0].sent, 0);
  await tick(61_000);
  await send(6, '又得加班到半夜');
  await tick();
  await tick(1200);
  assert.equal(attempts,3);
  assert.equal(w.qqSnapshot().listening[0].sent, 1);
  w.oneBot.messages = [parseMessagePayload(packet(5, '今天通勤了三小时'))];
  w.onEventsSettled([{type:'companion.proactive', source:'companion'}], 'delivered');
  w.oneBot.call = async () => ({status:'ok',retcode:0,data:{message_id:103}});
  await w.toolQqReply({message_id:'5', text:'帮忙看看'});
  await w.toolQqSend({target_type:'group', target_id:group, text:'加油'});
  await w.toolOneBotCall({action:'send_group_msg',params:{group_id:123456,message:'辛苦了'},confirm:true});
  w.onTurnEnded();
  assert.equal(w.spokenCount(),0);
  assert.equal(w.state.sentTexts.length,0);
});

test('独立模型只可返回沉默或至多三句短文本，拒绝 CQ 和非约定指令', async () => {
  const {parseGroupReply} = await import('../src/group-listen-model.ts');
  assert.deepEqual(parseGroupReply('{"messages":[]}'), []);
  assert.deepEqual(parseGroupReply('{"messages":["你好","你好","好久不见"]}'), ['你好','好久不见']);
  for (const raw of ['普通回复','{"messages":["[CQ:at,qq=all]"]}','{"messages":[1]}','{"messages":["多","说","一","句"]}']) {
    assert.throws(() => parseGroupReply(raw));
  }
});

test('同一个发言者持续互答时停止接话，新群友可以加入。表情和重复刷屏不消耗判断', async t => {
  const { send, inputs, tick, sent, replyWith, cfg } = groupFixture(t, true);
  cfg.qqGroupListenCooldownMinutes = 1;
  replyWith('下一局也加油');
  await send(1, [{type:'face', data:{id:121}}]);
  await tick();
  assert.equal(inputs.length, 0);
  for (let i = 0; i < 3; i++) {
    await send(i + 2, '我已经赢了' + i + '局');
    await tick();
    await tick(60_000);
  }
  assert.equal(sent.length,2);
  await send(6,'我也来试试',group,'7654321');
  await tick();
  assert.equal(sent.length,3);
  assert.equal(inputs.length,3);
});

test('语音错误标明获取阶段，转写成功才给角色正文，未点名旁听不触发语音转写', async t => {
  const {w, delivered, inputs, tick} = groupFixture(t, true);
  let calls = 0;
  w.voice.transcribe = async () => { calls++; return {text:'测试声音'}; };
  const audio = { type: 'record', data: { file: 'x.silk' } };
  const record = (i: number, g: string) => parseMessagePayload(packet(i, [audio], g));
  await w.handleQqMessage({...record(1,''),voiceError:'QQ 语音下载失败'});
  await w.handleQqMessage({...record(2,''),voicePaths:['mock.audio']});
  await w.handleQqMessage({...record(3,group),voicePaths:['mock.audio']});
  await tick();
  assert.match(delivered()[0].text,/语音未能获取/);
  assert.match(delivered()[1].text,/转写：测试声音/);
  assert.equal(calls,1);
  assert.equal(inputs.length,0);
});

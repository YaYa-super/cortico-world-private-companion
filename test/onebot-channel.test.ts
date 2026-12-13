import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { OneBotChannel, parseMessagePayload } from '../src/channels/onebot.ts';

function dirs() {
  const root = mkdtempSync(join(tmpdir(), 'companion-onebot-'));
  return { root, dataDir: join(root, 'data'), botDir: root };
}

test('OneBot 通道默认关闭，保存后能读回地址/开关', () => {
  const { root, dataDir, botDir } = dirs();
  const channel = new OneBotChannel({ dataDir });
  const initial = channel.loadConfig();
  assert.equal(initial.enabled, false);
  assert.equal(initial.wsUrl, 'ws://127.0.0.1:3001');
  channel.saveConfig({ enabled: true, wsUrl: 'ws://127.0.0.1:3999' });
  const again = new OneBotChannel({ dataDir }).loadConfig();
  assert.equal(again.enabled, true);
  assert.equal(again.wsUrl, 'ws://127.0.0.1:3999');
  assert.equal(channel.status().state, 'disabled');
  assert.ok(root.length > 0);
});

test('OneBot 忽略别的扩展配置，新 Token 通过专用密钥存储', () => {
  const { dataDir, botDir } = dirs();
  writeFileSync(join(botDir, 'config.json'), JSON.stringify({
    worlds: { onebot: { wsUrl: 'ws://127.0.0.1:3002', token: 'legacy-token' } },
  }), 'utf8');
  let token = '';
  const channel = new OneBotChannel({ dataDir, getToken: () => token, setToken: value => { token = value; } });
  const config = channel.loadConfig();
  assert.equal(config.wsUrl, 'ws://127.0.0.1:3001');
  assert.equal(config.token, '');
  channel.saveConfig({ token: 'companion-token' });
  assert.doesNotMatch(readFileSync(channel.configPath, 'utf8'), /companion-token/);
  assert.equal(channel.loadConfig().token, 'companion-token');
  assert.equal(channel.status().hasToken, true);
});

test('OneBot 消息段归一化：文本 / @ / 图片', () => {
  const message = parseMessagePayload({
    post_type: 'message',
    message_type: 'group',
    user_id: 3553975852,
    group_id: 123456,
    message_id: 9,
    sender: { card: '鲸鲸' },
    message: [
      { type: 'text', data: { text: '晚上好' } },
      { type: 'at', data: { qq: '3553975852' } },
      { type: 'image', data: { url: 'https://example.com/a.png' } },
    ],
  });
  assert.equal(message.messageType, 'group');
  assert.equal(message.nickname, '鲸鲸');
  assert.match(message.text, /晚上好/);
  assert.match(message.text, /@3553975852/);
  assert.match(message.text, /\[图片\]/);
  assert.deepEqual(message.images, ['https://example.com/a.png']);
});

test('OneBot 接收策略按会话过滤', () => {
  const { dataDir, botDir } = dirs();
  const channel = new OneBotChannel({ dataDir });
  channel.saveConfig({ receive: 'private:* group:123' });
  assert.equal(channel.accepts({ messageType: 'private', userId: '42', groupId: '' } as never), true);
  assert.equal(channel.accepts({ messageType: 'group', userId: '42', groupId: '123' } as never), true);
  assert.equal(channel.accepts({ messageType: 'group', userId: '42', groupId: '456' } as never), false);
});

test('握手时关闭会结束启动等待，旧连接回调不能改写停用状态', async t => {
  const { createServer } = await import('node:net');
  const server = createServer(socket => socket.end());
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const c = new OneBotChannel({ dataDir: dirs().dataDir });
  c.saveConfig({ enabled: true, wsUrl: 'ws://127.0.0.1:' + addr.port });
  const starting = c.start();
  await c.stop();
  const { setTimeout: delay } = await import('node:timers/promises');
  assert.equal(await Promise.race([starting.then(() => true), delay(500, false)]), true);
  await delay(30);
  assert.equal(c.status().state, 'disabled');
});

test('重连与停用相遇时，最后一次停用生效', async t => {
  const { createServer } = await import('node:net');
  const server = createServer(socket => socket.end());
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const c = new OneBotChannel({ dataDir: dirs().dataDir });
  t.after(async () => { await c.stop(); server.close(); });
  c.saveConfig({ enabled: true, wsUrl: 'ws://127.0.0.1:' + addr.port });
  const restarting = c.restart();
  await c.stop();
  await restarting;
  assert.equal(c.status().state, 'disabled');
});

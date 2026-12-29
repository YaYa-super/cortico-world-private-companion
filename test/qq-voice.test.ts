import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { WebSocketServer } from 'ws';
import { encode } from 'silk-wasm';
import { monoWav } from '../src/channels/call-asr.ts';
import { OneBotChannel, parseMessagePayload, type OneBotMessage } from '../src/channels/onebot.ts';
import { ChannelMediaStore } from '../src/channels/media-store.ts';
import { captureVoice } from '../src/channels/qq-record.ts';
import { DeepSeekVoice } from '../src/channels/deepseek-voice.ts';

function temp(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'qq-voice-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const pcm = Buffer.alloc(16000);
for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(Math.sin(i * .183) * 13000), 2 * i);
const wav = Buffer.from(await monoWav(pcm).arrayBuffer());
const silk = Buffer.from((await encode(pcm, 16000)).data);
const via = { file: 'a.silk', id: '', url: '' };
const local = 'ws://127.0.0.1:3001';
const remote = 'wss://bot.example.invalid';
const asr = new DeepSeekVoice({ getKey: () => 'mock-key' });

test('OneBot 语音仅对私聊和直接点名下载，支持文件名、CQ 字符串、数组和 get_record 失败回退', { timeout: 8000 }, async t => {
  const channel = new OneBotChannel({ dataDir: temp(t) });
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  t.after(async () => { await channel.stop(); for (const s of server.clients) s.terminate(); server.close(); });
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const actions: unknown[] = [];
  server.on('connection', socket => socket.on('message', raw => {
    const { action, params, echo } = JSON.parse(raw.toString());
    let data: unknown = {};
    if (action === 'get_login_info') data = { user_id: 111 };
    if (action === 'get_record') {
      actions.push(params);
      if (params.file === 'b.silk') {
        socket.send(JSON.stringify({ status: 'failed', retcode: 1404, wording: 'private details', echo }));
        return;
      }
      data = { base64: wav.toString('base64') };
    }
    socket.send(JSON.stringify({ status: 'ok', retcode: '0', echo, data }));
  }));
  channel.saveConfig({ wsUrl: 'ws://127.0.0.1:' + addr.port, enabled: true, receive: '*' });
  await channel.start();
  await channel.waitReady();
  const send = (message: unknown, group = false) => new Promise<OneBotMessage>(resolve => {
    channel.onMessage = resolve;
    [...server.clients][0]!.send(JSON.stringify({
      post_type: 'message', message_type: group ? 'group' : 'private', self_id: 111, user_id: 222,
      group_id: group ? 333 : undefined, message,
    }));
  });
  const addressed: number[] = [];
  channel.onGroupAddressed = () => addressed.push(actions.length);
  const archived = await send('[CQ:record,file=d.silk]', true);
  assert.deepEqual(archived.voicePaths, []);
  assert.deepEqual(actions, []);
  const privateMsg = await send('听听[CQ:record,file=a.silk,url=https://example.invalid/x?token=secret]');
  assert.equal(privateMsg.text, '听听[语音]');
  assert.deepEqual(readFileSync(privateMsg.voicePaths[0]!), wav);
  const groupMsg = await send([{ type: 'at', data: { qq: 111 } },
    { type: 'record', data: { file: 'b.silk', url: 'base64://' + silk.toString('base64') } }], true);
  assert.deepEqual(readFileSync(groupMsg.voicePaths[0]!), silk);
  assert.deepEqual(addressed, [1]);
  assert.deepEqual(actions, [{ file: 'a.silk', out_format: 'wav' }, { file: 'b.silk', out_format: 'wav' }]);
  assert.doesNotMatch(JSON.stringify([channel.recentMessages(), channel.mediaList()]), /token=|base64:|private details/);
  const failed = await send('[CQ:record,file=b.silk]');
  assert.match(failed.voiceError!, /下载失败/);
  assert.doesNotMatch(failed.voiceError!, /private details/);
});

test('QQ 语音缓存仅接受同机回执中的音频文件，不信消息路径、远端路径、任意文件或伪 WAV', async t => {
  const dir = temp(t);
  const media = new ChannelMediaStore(join(dir, 'media'));
  const cache = join(dir, 'record');
  mkdirSync(cache);
  const path = join(cache, 'a.silk.wav');
  const outside = join(dir, 'other.wav');
  const fake = join(cache, 'b.wav');
  writeFileSync(path, wav);
  writeFileSync(outside, wav);
  writeFileSync(fake, 'private-not-an-audio');
  const result = (file: string) => async () => ({ data: { file } });
  assert.equal((await captureVoice(via, media, result(outside), local)).path, undefined);
  assert.equal((await captureVoice(via, media, result(path), remote)).path, undefined);
  assert.match((await captureVoice(via, media, result(fake), local)).error!, /解码失败/);
  let calls = 0;
  for (const file of [path, 'file://' + path, '../a.silk', '..\\a.silk', 'http://127.0.0.1/secret', 'http://[::ffff:127.0.0.1]/secret']) {
    const blocked = await captureVoice({ ...via, file }, media, async () => { calls++; }, local);
    assert.equal(blocked.path, undefined);
  }
  assert.equal(calls, 0);
  assert.equal(media.list().length, 0);
  const captured = await captureVoice(via, media, result(path), local);
  assert.ok(captured.path && captured.path !== path);
  assert.deepEqual(readFileSync(captured.path), wav);
  assert.equal(media.list()[0]!.mime, 'audio/wav');
});

test('OneBot 远端回执 URL 和原文件 ID 均可回退，临时签名不写入索引', async t => {
  const media = new ChannelMediaStore(temp(t));
  let url = '';
  t.mock.method(media, 'download', async (raw: string) => {
    url = raw;
    return { bytes: silk, mime: 'application/octet-stream', url: raw };
  });
  const out = await captureVoice(via, media, async () => ({ data: { url: 'https://example.invalid/voice?key=secret' } }), remote);
  assert.ok(out.path);
  assert.match(url, /key=secret/);
  assert.equal(media.list()[0]!.mime, 'audio/silk');
  assert.equal(media.list()[0]!.url, '');
  const calls: string[] = [];
  const raw = await captureVoice({ ...via, id: 'file-id' }, media, async action => {
    calls.push(action);
    if (action === 'get_record') throw new Error('unsupported');
    return { data: { file: 'base64://' + silk.toString('base64') } };
  }, remote);
  assert.deepEqual(calls, ['get_record', 'get_file']);
  assert.equal(raw.path, out.path);
  const named = await captureVoice(via, media, async action => {
    const empty = Buffer.from(wav);
    empty.writeUInt32LE(0, 40);
    return { data: { base64: (action === 'get_record' ? empty : silk).toString('base64') } };
  }, remote);
  assert.equal(named.path, out.path);
});

test('真实合成的腾讯 SILK 和标准 SILK 无需 FFmpeg，普通 WAV 沿用 FFmpeg，上传标准 PCM WAV', async t => {
  const dir = temp(t);
  const path = join(dir, 'voice.audio');
  const uploads: Buffer[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    assert.equal(url, 'https://api.deepseek.com/v1/tools/asr');
    assert.equal(opts.redirect, 'error');
    const file = (opts.body as FormData).get('file') as File;
    uploads.push(Buffer.from(await file.arrayBuffer()));
    return Response.json({ text: ' 测试成功 ' });
  });
  const original = process.env.FFMPEG_PATH;
  try {
    process.env.FFMPEG_PATH = join(dir, 'missing-ffmpeg');
    for (const input of [silk, silk.subarray(1)]) {
      writeFileSync(path, input);
      assert.deepEqual(await asr.transcribe(path), { text: '测试成功' });
    }
  } finally {
    if (original === undefined) delete process.env.FFMPEG_PATH;
    else process.env.FFMPEG_PATH = original;
  }
  writeFileSync(path, wav);
  assert.deepEqual(await asr.transcribe(path), { text: '测试成功' });
  assert.equal(uploads.length, 3);
  for (const audio of uploads) {
    assert.equal(audio.toString('ascii', 0, 4), 'RIFF');
    assert.equal(audio.readUInt16LE(22), 1);
    assert.equal(audio.readUInt32LE(24), 16000);
    assert.equal(audio.readUInt16LE(34), 16);
    assert.equal(audio.readUInt32LE(40), pcm.length);
    assert.ok(audio.subarray(44).some(b => b));
  }
});

test('损坏的 SILK 不上传，ASR 错误不透传原文，不自动重试', async t => {
  const path = join(temp(t), 'damaged.audio');
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'private details' }, { status: 401 }));
  writeFileSync(path, silk.subarray(0, 17));
  assert.match((await asr.transcribe(path)).error!, /解码失败.*SILK/);
  assert.equal(fetch.mock.callCount(), 0);
  writeFileSync(path, silk);
  assert.equal((await asr.transcribe(path)).error, 'DeepSeek ASR HTTP 401');
  assert.equal(fetch.mock.callCount(), 1);
});

test('群消息识别显式机器人标记，照常入站', () => {
  for (const flags of [{ is_bot: true }, { sender: { bot: true } }, { sender: { is_bot: true } }, { sender: { role: 'bot' } }]) {
    assert.equal(parseMessagePayload({ ...flags, message: '早' }).senderBot, true);
  }
  assert.equal(parseMessagePayload({ sender: { card: '某某机器人' } }).senderBot, false);
});

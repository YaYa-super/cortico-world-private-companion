import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { collectLine, type Subtitle } from '../src/channels/bili-ocr.ts';
import { VisionRuntime } from '../src/channels/vision-runtime.ts';
import { create, defaults } from '../src/index.ts';

test('相邻重复字幕合并，跨无字幕间隔出现的同一句保留', () => {
  const lines: Subtitle[] = [];
  collectLine(lines, 0, 1, '看海！');
  collectLine(lines, 1, 2, '看 海');
  collectLine(lines, 2, 3, '');
  collectLine(lines, 3, 4, '看海！');
  assert.deepEqual(lines, [{ from: 0, to: 2, text: '看海！' }, { from: 3, to: 4, text: '看海！' }]);
});

test('OCR 默认关闭，有 CC 时即使开启也不下载视频或启动模型', async (t) => {
  const cfg = { ...defaults(), biliChannelEnabled: true };
  const dir = mkdtempSync(join(tmpdir(), 'coo-cc-'));
  const w = create({ cfg, dataDir: dir, botDir: dir, timezone: 'Asia/Shanghai' } as never) as any;
  t.after(() => { w.memoryStore.close(); rmSync(dir, { recursive: true, force: true }); });
  assert.equal(cfg.biliBurnedSubtitleOcr, false);
  let subtitles: Subtitle[] = [];
  t.mock.method(w.bili, 'subtitles', async () => subtitles);
  t.mock.method(w.bili, 'info', async (bvid: string) => ({ bvid, cid: 1, duration: 22, pages: [] }));
  const download = t.mock.method(w.bili, 'downloadVideo');
  const start = t.mock.method(w.visionRuntime, 'use');
  const bvid = 'BV1Lr4e64E1G';
  assert.deepEqual((await w.videoSubtitles(bvid)).subtitles, []);
  cfg.biliBurnedSubtitleOcr = true;
  subtitles = [{ from: 0, to: 3, text: '原字幕' }];
  assert.match(await w.toolBiliSubtitles({ bvid }), /原字幕/);
  assert.deepEqual((await w.invokeBiliPanel('subtitles', [bvid])).subtitles, subtitles);
  assert.equal(download.mock.callCount(), 0);
  assert.equal(start.mock.callCount(), 0);
});

test('复用已有进程时，错误和停止扩展都不会关闭外部服务', async (t) => {
  const server = createServer((_req, res) => res.end('ok'));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const port = (server.address() as {port:number}).port;
  const base = 'http://127.0.0.1:' + port + '/v1';
  const profile = { executable: 'unused', weights: '', projector: '', model: 'vision', base };
  const runtime = new VisionRuntime();
  await assert.rejects(runtime.use(profile, base, 'vision', async () => { throw Error('任务失败'); }), /任务失败/);
  await runtime.stop();
  assert.equal(await (await fetch(base)).text(), 'ok');
});

test('本地语音转写默认关闭，已有 CC 优先；无清晰人声时明确标记', async (t) => {
  const cfg = { ...defaults(), biliChannelEnabled: true };
  assert.equal(cfg.biliSpeechTranscription, false);
  const dir = mkdtempSync(join(tmpdir(), 'coo-speech-'));
  const w = create({cfg, dataDir: dir, botDir: dir, timezone: 'Asia/Shanghai'} as never) as any;
  t.after(() => { w.memoryStore.close(); rmSync(dir, {recursive: true, force: true}); });
  const bvid = 'BV1Lr4e64E1G';
  const cc = t.mock.method(w.bili, 'subtitles', async () => []);
  t.mock.method(w.bili, 'info', async (bvid: string) => ({ bvid, cid: 12, duration: 22, pages: [] }));
  const asr = t.mock.method(w, 'speechSubtitles', async () => []);
  await w.videoSubtitles(bvid);
  assert.equal(asr.mock.callCount(), 0);
  cfg.biliSpeechTranscription = true;
  cc.mock.mockImplementation(async () => [{from: 0, to: 1, text: '原字幕'}]);
  assert.equal((await w.videoSubtitles(bvid)).source, 'cc');
  assert.equal(asr.mock.callCount(), 0);
  cc.mock.mockImplementation(async () => []);
  assert.match(await w.toolBiliSubtitles({bvid}), /未检测到清晰人声/);
  asr.mock.mockImplementation(async () => [{from: 0, to: 1, text: '语音测试'}]);
  assert.match(await w.toolBiliSubtitles({bvid}), /本地语音转写.*\n.*语音测试/);
});

test('串片字幕按当前分 P 校验，拒绝整条轨并用本地转写兜底', async (t) => {
  const cfg = { ...defaults(), biliChannelEnabled: true };
  const dir = mkdtempSync(join(tmpdir(), 'coo-invalid-cc-'));
  const w = create({ cfg, dataDir: dir, botDir: dir, timezone: 'Asia/Shanghai' } as never) as any;
  t.after(() => { w.memoryStore.close(); rmSync(dir, { recursive: true, force: true }); });
  const bvid = 'BV1rDWj61EFi';
  const info = { bvid, title: '22 秒短片', cid: 12, duration: 900, pages: [
    { cid: 12, duration: 22 }, { cid: 13, duration: 878 },
  ] };
  t.mock.method(w.bili, 'info', async () => info);
  const firstLine = { from: 0.28, to: 1.9, text: '串片正文，开头也不应采信' };
  const cc = t.mock.method(w.bili, 'subtitles', async () => [firstLine, { from: 420, to: 423.02, text: '串片结尾' }]);
  t.mock.method(w.bili, 'comments', async () => []);
  const asr = t.mock.method(w, 'speechSubtitles', async () => [{ from: 0, to: 2, text: '本地读到的正文' }]);
  const panel = await w.invokeBiliPanel('subtitles', [bvid]);
  assert.deepEqual(panel.subtitles, []);
  assert.match(panel.error, /字幕时间轴/);
  assert.match(await w.toolBiliWatch({ bvid }), /无法确认视频内容/);
  assert.equal(w.biliWatch.count(), 0);
  assert.equal(asr.mock.callCount(), 0);

  cfg.biliSpeechTranscription = true;
  const watch = await w.toolBiliWatch({ bvid });
  assert.match(watch, /本地读到的正文/);
  assert.doesNotMatch(watch, /串片正文/);
  assert.equal(asr.mock.calls[0].arguments[2].cid, 12);
  assert.equal(w.biliWatch.count(), 1);

  cc.mock.mockImplementation(async () => [{ from: 20, to: 22.4, text: '正常的末尾字幕' }]);
  assert.equal((await w.videoSubtitles(bvid)).source, 'cc');
  assert.equal(asr.mock.callCount(), 1);
});

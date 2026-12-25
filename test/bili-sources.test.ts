import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { cropSprite, resolveFfmpeg } from '../src/channels/image-view.ts';
import { create, defaults } from '../src/index.ts';

const bvid = 'BV1vrSWzKETA';
const info = { bvid, aid: 123, cid: 456, duration: 202, pages: [], title: '饭饭等我哦', owner: 'UP' };
const track = { id_str: '2180545280091386880', lan: 'ai-zh', subtitle_url: '//aisubtitle.hdslb.com/bfs/a.json?k=1' };

function setup(t: import('node:test').TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'coo-bili-source-'));
  const cfg = { ...defaults(), biliChannelEnabled: true };
  const w = create({ cfg, dataDir: dir, botDir: dir, timezone: 'Asia/Shanghai' } as never) as any;
  t.after(() => { w.memoryStore.close(); rmSync(dir, { recursive: true, force: true }); });
  t.mock.method(w.bili, 'info', async () => info);
  t.mock.method(w.bili, 'comments', async () => []);
  w.host = { modelFacts: { accepts: () => true }, log: { warn() {} } };
  return { w, cfg };
}

function playerMock(t: import('node:test').TestContext, second = track, identity = { bvid, aid: 123, cid: 456 }) {
  const lookups: URL[] = [];
  let downloads = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/spi')) return Response.json({ data: { b_3: 'fixture' } });
    if (u.hostname === 'aisubtitle.hdslb.com') {
      downloads++;
      assert.equal(new Headers(options?.headers).has('cookie'), false);
      return Response.json({ body: [{ from: 0, to: 5, content: '饭饭等我哦' }] });
    }
    lookups.push(u);
    const item = lookups.length === 1 ? track : second;
    return Response.json({ code: 0, data: { ...identity, subtitle: { subtitles: [item] } } });
  });
  return { lookups, downloads: () => downloads };
}

test('字幕按稿件号和 BV 号核对分 P，允许同一文件的临时签名变化', async t => {
  const { w } = setup(t);
  const mock = playerMock(t, { ...track, subtitle_url: track.subtitle_url.replace('k=1', 'k=2') });
  assert.equal(await w.bili.hasSubtitleTrack(bvid), true);
  assert.match(await w.toolBiliSubtitles({ bvid }), /饭饭等我哦/);
  assert.equal(mock.lookups.length, 2);
  assert.ok(mock.lookups.every(u => u.pathname === '/x/player/wbi/v2' && u.searchParams.get('cid') === '456'));
  assert.deepEqual(mock.lookups.map(u => u.searchParams.get('aid') ?? u.searchParams.get('bvid')).sort(), ['123', bvid]);
  assert.equal(mock.downloads(), 1);
});

for (const [cause, change] of [
  ['轨道编号变化', { id_str: '2180545280091386881' }],
  ['字幕文件变化', { subtitle_url: '//aisubtitle.hdslb.com/bfs/b.json' }],
  ['语言变化', { lan: 'en' }],
] as const) {
  test('即使字幕时长合规也拒绝' + cause + '，不写观看记录，能回退本地转写', async t => {
    const { w, cfg } = setup(t);
    const mock = playerMock(t, { ...track, ...change });
    assert.match(await w.toolBiliWatch({ bvid }), /无法确认视频内容/);
    assert.equal(w.biliWatch.count(), 0);
    cfg.biliSpeechTranscription = true;
    t.mock.method(w, 'speechSubtitles', async () => [{ from: 0, to: 3, text: '本地听到的内容' }]);
    const result = await w.toolBiliSubtitles({ bvid });
    assert.match(result, /本地听到的内容/);
    assert.equal(mock.downloads(), 0);
  });
}

test('分 P 编号不符时不读取字幕文件', async t => {
  const { w } = setup(t);
  const mock = playerMock(t, track, { bvid, aid: 123, cid: 789 });
  const result = await w.videoSubtitles(bvid);
  assert.equal(result.subtitles.length, 0);
  assert.match(result.error, /分 P/);
  assert.equal(mock.downloads(), 0);
});

const ffmpeg = resolveFfmpeg();
function sampleImage(source: string) {
  const result = spawnSync(ffmpeg!, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', source,
    '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-'], { windowsHide: true });
  assert.equal(result.status, 0);
  return result.stdout;
}

test('短片缩略图只填了第一格，不能把它当成片头跳过', { skip: !ffmpeg }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'coo-test-grid-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'grid.jpg');
  writeFileSync(path, sampleImage('testsrc2=size=160x90,pad=480:90:0:0:black'));
  const frames = await cropSprite(path, 3, 1, 160, 90, 3, 1);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].mime, 'image/jpeg');
});

test('缩略图索引的起始零不算两格，10×10 容量不等于 100 张画面', async t => {
  const { w } = setup(t);
  t.mock.method(w.bili, 'json', async () => ({ data: {
    image: ['//bimp.hdslb.com/video.jpg'], index: [0, 0], img_x_len: 10, img_y_len: 10,
  } }));
  assert.equal((await w.bili.videoShots(bvid)).cells, 1);
});

test('缩略图完全不可用时，正片取帧失败不能泄露临时播放地址', async t => {
  const { w } = setup(t);
  t.mock.method(w.bili, 'videoShots', async () => { throw new Error('missing'); });
  const fallback = t.mock.method(w.bili, 'playUrl', async () => { throw new Error('SECRET-SIGNED-URL'); });
  const result = await w.toolBiliFrames({ bvid, count: 3 });
  assert.match(result, /正片/);
  assert.doesNotMatch(result, /SECRET-SIGNED-URL/);
  assert.equal(fallback.mock.callCount(), 1);
});

test('正片补齐一格短片缺少的两帧，三帧均有内容', { skip: !ffmpeg }, async t => {
  const { w } = setup(t);
  const sprite = sampleImage('testsrc2=size=160x90,pad=480:90:0:0:black');
  t.mock.method(w.bili, 'videoShots', async () => ({
    imageUrl: 'unused', cols: 3, rows: 1, cellW: 160, cellH: 90, cells: 1,
  }));
  t.mock.method(w.bili, 'downloadSprite', async () => sprite);
  const clip = spawnSync(ffmpeg!, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=8:d=6',
    '-an', '-c:v', 'libvpx', '-f', 'webm', 'pipe:1'], { windowsHide: true });
  assert.equal(clip.status, 0);
  const server = createServer((req, res) => {
    const start = Number(req.headers.range?.match(/bytes=(\d+)-/)?.[1] || 0);
    const bytes = clip.stdout.subarray(start);
    res.setHeader('Content-Type', 'video/webm');
    res.setHeader('Content-Length', bytes.length);
    res.setHeader('Accept-Ranges', 'bytes');
    if (req.headers.range) { res.statusCode = 206; res.setHeader('Content-Range', `bytes ${start}-${clip.stdout.length - 1}/${clip.stdout.length}`); }
    res.end(bytes);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const url = 'http://127.0.0.1:' + (server.address() as { port: number }).port;

  const play = t.mock.method(w.bili, 'playUrl', async () => ({ url, duration: 6 }));
  const result = await w.toolBiliFrames({ bvid, count: 3 });
  assert.deepEqual(play.mock.calls[0].arguments, [bvid, 'video', info.cid]);
  assert.equal(result.blobs.length, 3);
  assert.equal(new Set(result.blobs.map((f: { bytes: Buffer }) => f.bytes.toString('base64'))).size, 3);
});

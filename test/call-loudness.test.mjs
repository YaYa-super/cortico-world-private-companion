import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/webui/call-loudness.js', import.meta.url), 'utf8');
const callLoudness = runInNewContext(source + '\ncallLoudness');
const levelsOf = wav => callLoudness(wav.toString('base64'), { atob });

function sampleWav(width = 2, channels = 1, frames = 8000) {
  const block = width * channels;
  const wav = Buffer.alloc(44 + frames * block);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(channels, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000 * block, 28);
  wav.writeUInt16LE(block, 32); wav.writeUInt16LE(width * 8, 34);
  wav.write('data', 36); wav.writeUInt32LE(frames * block, 40);
  if (width === 1) wav.fill(128, 44);
  return wav;
}

test('口型逐段按 WAV 的静音和响度变化', () => {
  const wav = sampleWav();
  wav.fill(48, 8044);
  const levels = levelsOf(wav);
  assert.equal(levels?.length, 40);
  assert.ok(levels.slice(0, 20).every(level => level === 0));
  assert.ok(levels.slice(20).every(level => level > .8 && level <= 1));
});

test('8/16/24 位立体声按各声道能量合并，末尾不足 25 ms 仍可驱动口型', () => {
  for (const width of [1, 2, 3]) {
    const wav = sampleWav(width, 2, 201);
    if (width === 1) wav[44 + 401] = 112;
    else wav.writeIntLE(-(2 ** (width * 8 - 4)), 44 + 401 * width, width);
    const levels = levelsOf(wav);
    assert.equal(levels.length, 2);
    assert.equal(levels[0], 0);
    assert.ok(Math.abs(levels[1] - (.125 / Math.sqrt(2) - .008) * 6) < 1e-6);
  }
});

test('跳过带补齐字节的元数据块，流式长度标记受实际数据约束', () => {
  const pcm = sampleWav(2, 1, 200);
  const meta = Buffer.from('JUNK\x01\0\0\0a\0');
  const wav = Buffer.concat([pcm.subarray(0, 12), meta, pcm.subarray(12)]);
  wav.writeUInt32LE(0xffffffff, 4);
  wav.writeUInt32LE(0xffffffff, 40 + meta.length);
  assert.deepEqual([...levelsOf(wav)], [0]);
});

test('损坏的输入、非 PCM 和超限 WAV 可回退，不按伪造长度分配包络', () => {
  for (const [offset, value] of [[0, 0], [4, 2], [16, 0xfffffffe], [20, 3], [22, 0xffff],
    [24, 0], [32, 0], [34, 32], [40, 0xfffffffe], [40, 0], [40, 7]]) {
    const wav = sampleWav();
    if ([20, 22, 32, 34].includes(offset)) wav.writeUInt16LE(value, offset);
    else wav.writeUInt32LE(value, offset);
    assert.equal(levelsOf(wav), undefined);
  }
  const tinyRate = sampleWav(1, 1, 1024 * 1024 + 1);
  tinyRate.writeUInt32LE(1, 24);
  assert.equal(levelsOf(tinyRate), undefined);
  assert.equal(callLoudness('UklGRg==', { atob }), undefined);
  assert.equal(callLoudness('###', { atob }), undefined);
  let decoded = false;
  assert.equal(callLoudness('A'.repeat(16 * 1024 * 1024 + 1), { atob() { decoded = true; } }), undefined);
  assert.equal(decoded, false);
});

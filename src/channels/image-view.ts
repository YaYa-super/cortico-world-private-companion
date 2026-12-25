/**
 * 图片/动图查看辅助：GIF 用 ffmpeg 抽几帧，失败就退回原 GIF。
 *
 * ffmpeg 是可选能力：环境变量 FFMPEG_PATH、@ffmpeg-installer/ffmpeg、PATH 任一可用即可。
 * 抽帧上限受工具层控制，避免把一条动图拆成几十张图烧 token。
 */
import { promisify } from 'node:util';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';

export interface ImageBlob {
  bytes: Uint8Array;
  mime: string;
  name: string;
  fallbackText: string;
}

const require = createRequire(import.meta.url);

export function resolveFfmpeg(): string | null {
  const env = process.env.FFMPEG_PATH;
  if (env) return env;
  try {
    // 可选依赖；没装就继续找 PATH。
    const mod = require('@ffmpeg-installer/ffmpeg') as { path?: string };
    if (mod?.path) return mod.path;
  } catch {
    // ignore
  }
  const probe = spawnSync('ffmpeg', ['-version'], { timeout: 3_000, windowsHide: true });
  return probe.status === 0 ? 'ffmpeg' : null;
}

/** 给视觉模型准备一张 BMP/WebP/GIF 也能吃的 JPEG；失败返回 null。 */
export function imageForVision(path: string, maxWidth = 1280): { bytes: Uint8Array; mime: string } | null {
  const ffmpeg = resolveFfmpeg();
  if (!ffmpeg) return null;
  const dir = mkdtempSync(join(tmpdir(), 'coo-vision-'));
  try {
    const output = join(dir, 'image.jpg');
    const result = spawnSync(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', path,
      '-vf', `scale='min(${maxWidth},iw)':-2`,
      '-frames:v', '1', '-q:v', '3', output,
    ], { timeout: 30_000, windowsHide: true });
    if (result.status !== 0 || !existsSync(output)) return null;
    return { bytes: new Uint8Array(readFileSync(output)), mime: 'image/jpeg' };
  } catch {
    return null;
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

export function videoFrames(path: string, maxFrames = 4): ImageBlob[] {
  const ffmpeg = resolveFfmpeg();
  if (!ffmpeg) return [];
  const dir = mkdtempSync(join(tmpdir(), 'coo-video-'));
  try {
    const result = spawnSync(ffmpeg, [
      '-hide_banner', '-loglevel', 'error',
      '-i', path,
      '-vf', 'fps=1/8,scale=640:-1',
      '-frames:v', String(Math.max(1, Math.min(6, maxFrames))),
      join(dir, 'frame-%02d.jpg'),
    ], { timeout: 60_000, windowsHide: true });
    if (result.status !== 0) return [];
    return readdirSync(dir).filter((file) => file.endsWith('.jpg')).sort().slice(0, maxFrames).map((file, index) => ({
      bytes: readFileSync(join(dir, file)),
      mime: 'image/jpeg',
      name: `video-frame-${index + 1}.jpg`,
      fallbackText: `[视频第 ${index + 1} 帧]`,
    }));
  } catch {
    return [];
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}


/** 给屏幕探测用：画面有足够亮度和变化才算桌面前有人。 */
export function imageHasContent(path: string): boolean {
  return usefulFrame(path);
}

/** 把若干张同尺寸截图拼成一张图集（2×2 等），返回是否成功。 */
export function montageImages(paths: string[], output: string, cols = 2, rows = 2): boolean {
  const ffmpeg = resolveFfmpeg();
  if (!ffmpeg || paths.length < 2) return false;
  const count = Math.min(paths.length, cols * rows);
  if (count !== cols * rows || count < 2) return false;
  const inputs = paths.slice(0, count).flatMap((path) => ['-i', path]);
  const filters: string[] = [];
  const rowLabels: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    const indexes = Array.from({ length: cols }, (_, col) => row * cols + col).filter((index) => index < count);
    if (!indexes.length) continue;
    const sources = indexes.map((index) => `[${index}:v]`).join('');
    filters.push(`${sources}hstack=inputs=${indexes.length}[r${row}]`);
    rowLabels.push(`[r${row}]`);
  }
  if (!rowLabels.length) return false;
  const map = rowLabels.length === 1 ? rowLabels[0] : '[out]';
  if (rowLabels.length > 1) filters.push(`${rowLabels.join('')}vstack=inputs=${rowLabels.length}[out]`);
  filters.push(`${map}scale=w='min(iw,1280)':h='min(ih,720)':force_original_aspect_ratio=decrease[preview]`);
  const result = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y', ...inputs,
    '-filter_complex', filters.join(';'), '-map', '[preview]', '-frames:v', '1', '-q:v', '3', output,
  ], { timeout: 30_000, windowsHide: true });
  return result.status === 0 && existsSync(output);
}

/** 黑帧/纯色帧检测：8×8 灰度均值和方差都太低就认为没有信息。 */
function usefulFrame(path: string): boolean {
  const ffmpeg = resolveFfmpeg();
  if (!ffmpeg) return true;
  const result = spawnSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-i', path,
    '-vf', 'scale=8:8', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-',
  ], { timeout: 10_000, windowsHide: true, maxBuffer: 1_000_000 });
  const bytes = result.stdout;
  if (result.status !== 0 || !bytes || bytes.length < 64) return true;
  let sum = 0;
  for (const value of bytes) sum += value;
  const mean = sum / bytes.length;
  let variance = 0;
  for (const value of bytes) variance += (value - mean) ** 2;
  variance /= bytes.length;
  return mean >= 18 && variance >= 8;
}

const exec = promisify(execFile);

export async function cropSprite(path: string, cols: number, rows: number, cellW: number, cellH: number,
  count = 4, filled = cols * rows, signal?: AbortSignal): Promise<ImageBlob[]> {
  const ffmpeg = resolveFfmpeg();
  if (!ffmpeg || ![cols, rows, cellW, cellH, filled].every(n => Number.isSafeInteger(n) && n > 0)) return [];
  const total = Math.min(cols * rows, filled);
  const wanted = Math.min(total, Math.max(1, Math.min(6, count)));
  // 先按时间均匀取样。额外保留第 0 格，避免短片或缺索引时漏掉唯一的有效画面。
  const candidates = new Set<number>();
  const sample = (n: number) => {
    for (let i = 0; i < n; i++) candidates.add(Math.floor((i + 0.5) * total / n));
  };
  sample(wanted);
  candidates.add(0);
  sample(Math.min(total, 8));
  const dir = mkdtempSync(join(tmpdir(), 'coo-sprite-'));
  try {
    const selected = new Map<number, Buffer>();
    for (const cell of candidates) {
      if (selected.size >= wanted || signal?.aborted) break;
      const x = (cell % cols) * cellW;
      const y = Math.floor(cell / cols) * cellH;
      const out = join(dir, `sprite-${cell}.jpg`);
      try {
        await exec(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe',
          '-i', path, '-vf', `crop=${cellW}:${cellH}:${x}:${y}`, '-frames:v', '1', '-y', out],
        { signal, timeout: 5000, windowsHide: true });
        if (existsSync(out) && usefulFrame(out)) selected.set(cell, readFileSync(out));
      } catch { break; } // 解码失败时改从正片取帧。
    }
    return [...selected.entries()].sort(([a], [b]) => a - b).map(([, bytes], i) => ({
      bytes, mime: 'image/jpeg', name: `bili-frame-${i + 1}.jpg`, fallbackText: `[B站画面 ${i + 1}]`,
    }));
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

export function gifFrames(path: string, maxFrames = 4): ImageBlob[] {
  const ffmpeg = resolveFfmpeg();
  if (!ffmpeg) return [];
  const dir = mkdtempSync(join(tmpdir(), 'coo-gif-'));
  try {
    const result = spawnSync(ffmpeg, [
      '-hide_banner', '-loglevel', 'error',
      '-i', path,
      '-vf', 'fps=2,scale=480:-1',
      '-frames:v', String(Math.max(1, Math.min(8, maxFrames))),
      join(dir, 'frame-%02d.jpg'),
    ], { timeout: 20_000, windowsHide: true });
    if (result.status !== 0) return [];
    const files = readdirSync(dir).filter((file) => file.endsWith('.jpg')).sort();
    return files.slice(0, maxFrames).map((file, index) => ({
      bytes: readFileSync(join(dir, file)),
      mime: 'image/jpeg',
      name: `gif-frame-${index + 1}.jpg`,
      fallbackText: `[动图第 ${index + 1} 帧]`,
    }));
  } catch {
    return [];
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

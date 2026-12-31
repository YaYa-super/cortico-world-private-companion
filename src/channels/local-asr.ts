import { promisify } from 'node:util';
import { resolveFfmpeg } from './image-view.ts';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Subtitle } from './bili-ocr.ts';

export interface SpeechProfile { python: string; modelDir: string; device?: 'cuda' | 'cpu' }

// 使用临时 PCM 文件分段读取，长视频不在 JS 堆内展开完整浮点音轨。
export async function tinyVideoAudio(audio: Uint8Array, signal: AbortSignal,
  recognize: (path:string)=>Promise<Subtitle[]>):Promise<Subtitle[]> {
  const ffmpeg=resolveFfmpeg();
  if (!ffmpeg) throw Error('找不到用于解码音轨的 FFmpeg');
  const dir=await mkdtemp(join(tmpdir(),'coo-tiny-'));
  try {
    const file=join(dir,'audio.m4a'), pcm=join(dir,'speech.pcm');
    await writeFile(file,audio,{signal});
    await promisify(execFile)(ffmpeg,['-nostdin','-hide_banner','-loglevel','error','-protocol_whitelist','file',
      '-f','mov','-i',file,'-vn','-t','14400','-ar','16000','-ac','1','-f','s16le',pcm],
      {signal,windowsHide:true,timeout:180000});
    return await recognize(pcm);
  } finally { await rm(dir,{recursive:true,force:true,maxRetries:4}); }
}

export async function transcribeLocal(audio: Uint8Array, profile: SpeechProfile, signal: AbortSignal): Promise<Subtitle[]> {
  if (!isAbsolute(profile.python) || !isAbsolute(profile.modelDir)) throw new Error('需要本机 Python 和模型的绝对路径');
  signal.throwIfAborted();
  const dir = await mkdtemp(join(tmpdir(), 'coo-asr-'));
  try {
    const file = join(dir, 'audio.m4a');
    await writeFile(file, audio, { signal });
    const ffmpeg = resolveFfmpeg();
    if (!ffmpeg) throw new Error('找不到用于解码音轨的 FFmpeg');
    const pcm = join(dir, 'audio.wav');
    await promisify(execFile)(ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe',
      '-i', file, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', pcm], { signal, windowsHide: true, timeout: 180000 });
    const script = fileURLToPath(new URL('./local-asr.py', import.meta.url));
    const json = await new Promise<string>((resolve, reject) => {
      // Resolve on close, so the GPU is released before the next queued job starts.
      let result = '', failure: Error | null = null;
      const child = execFile(profile.python, ['-u', script, profile.modelDir, pcm, profile.device ?? 'cuda'],
        { windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 2 * 3600000 }, (err, stdout, stderr) => {
          result = stdout;
          if (err) failure = new Error('本地转写失败：' + (stderr.trim().split(/\r?\n/).at(-1) || err.message).slice(0, 240));
        });
      const kill = () => { child.kill(); };
      const abort = () => { kill(); };
      process.once('exit', kill);
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      child.once('close', () => {
        process.off('exit', kill);
        signal.removeEventListener('abort', abort);
        if (signal.aborted) reject(new Error('转写已取消'));
        else if (failure) reject(failure);
        else resolve(result);
      });
    });
    const rows: Subtitle[] = JSON.parse(json);
    if (!Array.isArray(rows) || rows.some(r => typeof r.text !== 'string' || !Number.isFinite(r.from) || !(r.to >= r.from))) {
      throw new Error('本地转写结果无效');
    }
    return rows;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

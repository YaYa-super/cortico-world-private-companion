/**
 * DeepSeek 语音转写：ASR。
 *
 * 用本扩展专用的 DeepSeek API Key 调官方接口：
 *   POST /v1/tools/asr  multipart file（16-bit PCM WAV / Ogg Opus，≤120s）
 */
import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { resolveFfmpeg } from './image-view.ts';
import { monoWav } from './call-asr.ts';
import { MAX_VOICE_BYTES, voiceFormat } from './qq-record.ts';

const MAX_PCM = 120 * 32_000;

async function silkPcm(input: Buffer): Promise<Buffer> {
  // QQ 头多出一个 0x02。先核对每包长度和包数，避免异常的长度交给解码器。
  const bytes = input[0] === 2 ? input : Buffer.concat([Buffer.from([2]), input]);
  let at = 10;
  let packets = 0;
  while (at < bytes.length && packets < 6000) {
    const size = bytes.readUInt16LE(at);
    if (size === 0xffff && at + 2 === bytes.length) break;
    if (!size || size > 1250 || at + 2 + size > bytes.length) throw new Error('SILK 数据包不完整');
    at += 2 + size;
    packets++;
  }
  if (!packets) throw new Error('SILK 为空');
  const { decode } = await import('silk-wasm');
  const pcm = await decode(bytes.subarray(0, at), 16_000);
  return Buffer.from(pcm.data.subarray(0, MAX_PCM));
}

async function ffmpegPcm(input: Buffer, format: string): Promise<Buffer> {
  const ffmpeg = resolveFfmpeg();
  if (!ffmpeg) throw new Error('缺少 FFmpeg');
  return new Promise((resolve, reject) => {
    const proc = execFile(ffmpeg, [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'pipe',
      '-f', format, '-i', 'pipe:0', '-vn', '-t', '120', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1',
    ], { windowsHide: true, timeout: 30_000, encoding: 'buffer', maxBuffer: MAX_PCM },
    (error, pcm) => error ? reject(error) : resolve(pcm));
    // 超过 120 秒时 FFmpeg 可能提前关闭输入管道，由进程退出码决定是否成功。
    proc.stdin?.on('error', () => {}).end(input);
  });
}

export interface DeepSeekVoiceOptions {
  baseUrl?: string;
  getKey: () => string;
}

export async function decodeQqVoice(path:string):Promise<{pcm:Buffer}|{error:string}> {
  let input: Buffer;
  try {
    const info = await stat(path);
    if (!info.isFile() || !info.size || info.size > MAX_VOICE_BYTES) return { error: 'QQ 语音为空或超过 12 MiB' };
    input = await readFile(path);
  } catch {
    return { error: 'QQ 语音文件读取失败' };
  }
  const format = voiceFormat(input);
  if (!format) return { error: 'QQ 语音解码失败，音频格式无法识别' };
  let pcm: Buffer;
  try {
    pcm = format === 'silk' ? await silkPcm(input) : await ffmpegPcm(input, format);
    if (!pcm.length || pcm.length % 2) throw new Error('PCM 为空或不完整');
  } catch {
    return { error: 'QQ 语音解码失败（' + (format === 'silk' ? 'SILK' : 'FFmpeg，' + format) + '）' };
  }
  return {pcm};
}

export class DeepSeekVoice {
  private readonly baseUrl: string;
  private readonly getKey: () => string;

  constructor(opts: DeepSeekVoiceOptions) {
    this.baseUrl = (opts.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '').replace(/\/v1$/, '');
    this.getKey = opts.getKey;
  }

  async transcribe(path: string): Promise<{ text: string; error?: string }> {
    const key = this.getKey().trim();
    if (!key) return { text: '', error: '请配置本扩展的 COMPANION_DEEPSEEK_API_KEY' };
    const decoded=await decodeQqVoice(path);
    if ("error" in decoded) return {text:"",error:decoded.error};
    const {pcm}=decoded;
    try {
      const form = new FormData();
      form.append('file', monoWav(pcm), 'audio.wav');
      const response = await fetch(`${this.baseUrl}/v1/tools/asr`, {
        method: 'POST', redirect: 'error',
        headers: { authorization: `Bearer ${key}` },
        body: form,
        signal: AbortSignal.timeout(120_000),
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return { text: '', error: `DeepSeek ASR HTTP ${response.status}` };
      }
      const payload = await response.json() as Record<string, unknown>;
      const text = typeof payload.text === 'string' ? payload.text.trim() : '';
      return text ? { text } : { text: '', error: 'DeepSeek ASR 未识别出文字' };
    } catch {
      return { text: '', error: 'DeepSeek ASR 请求失败或响应无效' };
    }
  }
}

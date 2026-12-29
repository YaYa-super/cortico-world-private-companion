/** OneBot 语音接收。原消息中的 file 只可当作文件标识，绝不能自行当成本地路径读取。 */
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, normalize } from 'node:path';
import type { ChannelMediaStore } from './media-store.ts';

export type VoiceSource = { file: string; id: string; url: string };
export const MAX_VOICE_BYTES = 12 * 1024 * 1024;

export function voiceFormat(b: Buffer) {
  const head = b.toString('latin1', 0, 12);
  if (head.startsWith('\x02#!SILK_V3') || head.startsWith('#!SILK_V3')) return 'silk';
  if (head.startsWith('RIFF') && head.endsWith('WAVE')) {
    // 部分实现遇到转码失败仍返回空 WAV 或错误页，继续尝试原始 SILK。
    for (let at = 12; at + 8 < b.length;) {
      const len = b.readUInt32LE(at + 4);
      if (len && b.toString('ascii', at, at + 4) === 'data') return 'wav';
      at += 8 + len + (len & 1);
    }
    return null;
  }
  if (head.startsWith('#!AMR')) return 'amr';
  if (head.startsWith('OggS')) return 'ogg';
  if (head.startsWith('fLaC')) return 'flac';
  if (head.startsWith('\x1a\x45\xdf\xa3')) return 'matroska';
  if (head.slice(4, 8) === 'ftyp') return 'mov';
  if (b[0] === 0xff && (b[1]! & 0xf6) === 0xf0) return 'aac';
  if (head.startsWith('ID3') || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)) return 'mp3';
  return null;
}

function inlineBytes(value: string) {
  const base64 = value.replace(/^base64:\/\//i, '');
  if (!base64 || base64.length > Math.ceil(MAX_VOICE_BYTES / 3) * 4 || !/^[\w+/]+={0,2}$/.test(base64)) return null;
  return Buffer.from(base64, 'base64');
}

async function localRecord(path: string, wsUrl: string) {
  // 仅接受来自同机 OneBot 回执的常规语音缓存，不读取远程路径、链接或任意 QQ 附件。
  if (!['127.0.0.1', '[::1]', 'localhost'].includes(new URL(wsUrl).hostname)
    || !isAbsolute(path) || /^[\\/]{2}/.test(path) || /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path)
    || !/[\\/](?:record|ptt|voice|silk)[\\/]/i.test(path)
    || !/\.(wav|amr|silk|ogg|opus|mp3|flac|m4a|aac)$/i.test(path)
    || normalize(path) !== await realpath(path) || !(await lstat(path)).isFile()) return null;
  const handle = await open(path, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.nlink !== 1 || !info.size || info.size > MAX_VOICE_BYTES) return null;
    const bytes = Buffer.alloc(info.size);
    const result = await handle.read(bytes);
    return result.bytesRead === info.size ? bytes : null;
  } finally { await handle.close(); }
}

type Request = (action: string, params: Record<string, unknown>) => Promise<unknown>;

function safeId(text: string) {
  return /^[\w.+@=-]{1,512}$/.test(text) && !text.includes('..') && !text.startsWith('.');
}

export async function captureVoice(source: VoiceSource, media: ChannelMediaStore, request: Request, wsUrl: string) {
  const file = safeId(source.file) ? { file: source.file } : safeId(source.id) ? { file_id: source.id } : null;
  const tried = new Set<string>();
  let error = 'QQ 语音下载失败，未获取到可用音频';
  async function read(value: string, fromAction: boolean) {
    if (!value || tried.has(value)) return null;
    tried.add(value);
    try {
      let bytes: Buffer | null = null;
      if (/^base64:\/\//i.test(value)) {
        bytes = inlineBytes(value);
      } else if (/^https?:\/\//i.test(value) && value.length <= 8192) {
        const audio = await media.download(value, true, MAX_VOICE_BYTES);
        if (audio) bytes = Buffer.from(audio.bytes);
      } else if (fromAction && wsUrl && value.length <= 1024) {
        bytes = await localRecord(value, wsUrl);
      }
      if (!bytes?.length) return null;
      const format = voiceFormat(bytes);
      if (!format) { error = 'QQ 语音解码失败，音频格式无法识别'; return null; }
      return media.saveVoice(bytes, 'audio/' + format);
    } catch { return null; }
  }
  async function obtain(action: string, args: Record<string, unknown>) {
    try {
      const res = await request(action, args) as { data?: Record<string, unknown> };
      const data = res?.data;
      if (!data) return null;
      if (typeof data.base64 === 'string' && data.base64) {
        const record = await read('base64://' + data.base64.replace(/^base64:\/\//i, ''), true);
        if (record) return record;
      }
      for (const key of ['file', 'url']) {
        const value = data[key];
        if (typeof value !== 'string') continue;
        const record = await read(value, true);
        if (record) return record;
      }
    } catch { /* 不透传 OneBot 错误中的临时 URL、机器路径或凭据。 */ }
    return null;
  }
  // 个别实现把文件 ID 放在 file 字段。仅在没有可用原声时再向适配器索取一次。
  const original = safeId(source.id) ? source.id : safeId(source.file) ? source.file : '';
  const record = (file && await obtain('get_record', { ...file, out_format: 'wav' }))
    || await read(source.url, false) || await read(source.file, false)
    || (original && await obtain('get_file', { file_id: original }));
  return record ? { path: record.path } : { error };
}

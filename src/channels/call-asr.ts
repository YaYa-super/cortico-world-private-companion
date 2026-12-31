import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SpeechProfile } from './local-asr.ts';
import { resolveFfmpeg } from './image-view.ts';

const script = fileURLToPath(new URL('./local-asr.py', import.meta.url));

export function callAsrReady(profile:SpeechProfile|null):profile is SpeechProfile {
  return !!profile && typeof profile.python==='string' && isAbsolute(profile.python) && existsSync(profile.python)
    && typeof profile.modelDir==='string' && isAbsolute(profile.modelDir)
    && existsSync(join(profile.modelDir,'tokenizer.json')) && existsSync(join(profile.modelDir,'model.bin'))
    && !!resolveFfmpeg();
}

export function decodeCallAudio(audio:Buffer,signal:AbortSignal,ffmpeg=resolveFfmpeg()) {
  if (!ffmpeg) throw new Error('缺少 FFmpeg');
  const format=audio.subarray(0,4).toString()==='OggS' ? 'ogg' : 'webm';
  return new Promise<Buffer>((resolve,reject)=>{
    const proc=execFile(ffmpeg,['-nostdin','-hide_banner','-loglevel','error','-protocol_whitelist','pipe',
      '-f',format,'-i','pipe:0','-vn','-t','26','-ac','1','-ar','16000','-f','s16le','pipe:1'],
      {encoding:'buffer',signal,windowsHide:true,timeout:10_000,maxBuffer:26*32_000},
      (error,pcm)=>error || !pcm.length ? reject(new Error('录音解码失败')) : resolve(pcm));
    proc.stdin?.on('error',reject).end(audio);
  });
}

export type CallCredentialFailure = 'auth' | 'permission' | 'balance';
function refusal(status:number):CallCredentialFailure | undefined {
  if (status===401) return 'auth';
  if (status===403) return 'permission';
  if (status===402) return 'balance';
}

/** 不发送录音。密钥只交给官方，网络异常不能当成密钥失效。 */
export async function checkDeepSeekCallKey(key:string) {
  try {
    const response=await fetch('https://api.deepseek.com/models',{
      method:'GET',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{authorization:'Bearer '+key.trim()},
    });
    if (!response.ok) {
      void response.body?.cancel().catch(()=>{});
      return refusal(response.status) ?? 'network' as const;
    }
    const body=await response.json() as {data?:unknown};
    return Array.isArray(body?.data) ? undefined : 'network' as const;
  } catch { return 'network' as const; }
}

/** 只有本模块的固定提示可以直接显示给通话窗口。 */
export class DeepSeekCallError extends Error {
  readonly reason?:CallCredentialFailure;
  constructor(message:string,status?:number) {
    super(message);
    if (status) this.reason=refusal(status);
  }
}

export function deepSeekCallReady(key:string):boolean {
  return !!key.trim() && !!resolveFfmpeg();
}

// 浏览器录音和本地转写共用解码器。管道输出没有可回填的音频长度，直接在内存写标准 WAV 头。
export function monoWav(pcm:Buffer) {
  const wav=Buffer.alloc(44+pcm.length);
  wav.write('RIFF',0);
  wav.writeUInt32LE(36+pcm.length,4);
  wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16);
  wav.writeUInt16LE(1,20); // PCM
  wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(16_000,24);
  wav.writeUInt32LE(32_000,28);
  wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34);
  wav.write('data',36);
  wav.writeUInt32LE(pcm.length,40);
  pcm.copy(wav,44);
  return new Blob([wav],{type:'audio/wav'});
}

function deepSeekFailure(status:number) {
  switch (status) {
    case 401: return 'DeepSeek 密钥验证失败（401），请更换官方 API Key 或切换到本地转写。';
    case 403: return 'DeepSeek 拒绝了转写请求（403），请检查权限或切换到本地转写。';
    case 402: return 'DeepSeek 余额不足，可切换到本地转写。';
    case 429: return 'DeepSeek 请求过于频繁，请稍后再试。';
    case 400: case 413: case 415: case 422: return 'DeepSeek 无法识别这段录音，请重新说一小段。';
    default: return 'DeepSeek 转写服务暂不可用，请稍后再试。';
  }
}

/** 仅在通话明确选用官方转写时调用。只发送当前一句，不跟随跳转，不重试。 */
export async function transcribeDeepSeekCall(audio:Buffer,key:string,cancel:AbortSignal):Promise<string> {
  cancel.throwIfAborted();
  if (!key.trim()) throw new DeepSeekCallError('请先配置本扩展的 DeepSeek API Key。');
  if (!audio.length) throw new DeepSeekCallError('录音为空，请重新说一句。');
  const ffmpeg=resolveFfmpeg();
  if (!ffmpeg) throw new DeepSeekCallError('缺少 FFmpeg，无法转换通话录音。');
  const signal=AbortSignal.any([cancel,AbortSignal.timeout(25_000)]);
  try {
    const pcm=await decodeCallAudio(audio,signal,ffmpeg).catch(()=>{
      throw new DeepSeekCallError('通话录音解码失败，请重新说一句。');
    });
    signal.throwIfAborted();
    const form=new FormData();
    form.append('file',monoWav(pcm),'audio.wav');
    const response=await fetch('https://api.deepseek.com/v1/tools/asr',{
      method:'POST',redirect:'error',signal,headers:{authorization:'Bearer '+key.trim()},body:form,
    });
    if (!response.ok) {
      void response.body?.cancel().catch(()=>{});
      throw new DeepSeekCallError(deepSeekFailure(response.status),response.status);
    }
    const result=await response.json().catch(()=>null) as {text?:unknown}|null;
    signal.throwIfAborted();
    if (typeof result?.text!=='string') throw new DeepSeekCallError('DeepSeek 转写返回异常，请稍后再试。');
    if (!result.text.trim()) throw new DeepSeekCallError('没听清这句话，请重新说一句或打字。');
    return result.text.trim();
  } catch (error) {
    cancel.throwIfAborted();
    if (signal.aborted) throw new DeepSeekCallError('DeepSeek 转写超时，请重说或打字。');
    if (error instanceof DeepSeekCallError) throw error;
    throw new DeepSeekCallError('DeepSeek 转写失败，请检查网络或切换到本地转写。');
  }
}

/** A single turn owns the worker. Stopping it also discards any unread reply. */
export class CallAsr {
  private worker?:ChildProcessWithoutNullStreams;
  private idle?:ReturnType<typeof setTimeout>;
  private current?:AbortController;

  close() {
    clearTimeout(this.idle);
    this.current?.abort();
    this.current=undefined;
    this.worker?.kill();
    this.worker=undefined;
  }

  async transcribe(audio:Buffer,profile:SpeechProfile|null,cancel:AbortSignal) {
    if (!callAsrReady(profile)) throw new Error('未配置本地语音转写');
    cancel.throwIfAborted();
    if (this.current) this.close();
    clearTimeout(this.idle);
    const job=this.current=new AbortController();
    const signal=AbortSignal.any([cancel,job.signal,AbortSignal.timeout(50_000)]);
    try {
      const pcm=await decodeCallAudio(audio,signal);
      signal.throwIfAborted();
      const worker=this.worker ??= this.start(profile);
      const text=await new Promise<string>((resolve,reject)=>{
        let output='';
        function cleanup() {
          worker.stdout.off('data',data);
          worker.off('close',fail);
          signal.removeEventListener('abort',fail);
        }
        function fail() { cleanup(); reject(new Error('通话转写中断')); }
        function data(chunk:Buffer) {
          output+=chunk.toString('ascii');
          if (output.length>64_000) return fail();
          if (!output.includes('\n')) return;
          cleanup();
          try {
            const value=JSON.parse(output);
            if (typeof value!=='string') throw new Error();
            resolve(value);
          } catch { fail(); }
        }
        worker.once('close',fail);
        signal.addEventListener('abort',fail,{once:true});
        worker.stdout.on('data',data);
        worker.stdin.write(pcm.toString('base64')+'\n',err=>{if (err) fail();});
      });
      signal.throwIfAborted();
      return text;
    } catch (error) {
      if (this.current===job) this.close();
      throw error;
    } finally {
      if (this.current===job) {
        this.current=undefined;
        this.idle=setTimeout(()=>this.close(),60_000);
        this.idle.unref?.();
      }
    }
  }

  private start(profile:SpeechProfile) {
    const worker=spawn(profile.python,['-u',script,profile.modelDir,'--call',profile.device==='cpu'?'cpu':'cuda'],{windowsHide:true});
    worker.stderr.resume();
    worker.stdin.on('error',()=>worker.kill());
    worker.on('error',()=>worker.kill());
    worker.once('close',()=>{ if (this.worker===worker) this.worker=undefined; });
    return worker;
  }
}

import { Worker } from 'node:worker_threads';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Subtitle } from './bili-ocr.ts';

const revision = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84';
export const tinyVersion = 'tinyasr-' + revision.slice(0,8);
const files: Record<string,string> = {
  'tinyasr.wasm':'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7',
  'silero_vad.onnx.gz':'4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
  'tinylid.bin.gz':'3c5a84e8ef21c8245f07a9fe1f3ea2c0bf1366b2a2db7ecc26668d491ecf8e79',
  'zh.tzf.gz':'5c381dab6ed388ac485c957835e3fe0d67edaebf00c98163b0666dabab478eea',
  'ja.tzf.gz':'a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7',
  'en-ru-uk.tzf.gz':'5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53',
};
export type TinyLanguage = 'auto'|'zh'|'ja'|'en';
export type TinyMode = 'tiny-auto'|'tiny-zh'|'tiny-ja'|'tiny-en';
export function isTinyMode(mode:unknown):mode is TinyMode {
  return mode==='tiny-auto'||mode==='tiny-zh'||mode==='tiny-ja'||mode==='tiny-en';
}
export const tinyLanguage = (mode:TinyMode)=>mode.slice(5) as TinyLanguage;
type Input = {pcm:Buffer} | {path:string};
type Result = {language:string; lines:Subtitle[]};

export class TinyAssets {
  readonly dir:string;
  private pending?: Promise<void>;
  private error='';
  private progress=0;
  private checkedAt=-Infinity;
  private available=false;

  constructor(root:string) { this.dir=join(root,tinyVersion); }

  status() {
    if (!this.pending && Date.now()-this.checkedAt>5000) {
      this.available=Object.keys(files).every(f=>existsSync(join(this.dir,f)));
      this.checkedAt=Date.now();
    }
    return {ready: !this.pending && !this.error && this.available,
      downloading:!!this.pending, progress:this.progress, error:this.error};
  }

  install(cancel:AbortSignal) {
    if(this.pending) return this.pending;
    this.progress=0;
    this.error='';
    this.checkedAt=-Infinity;
    this.pending=this.download(cancel).catch(()=>{
      this.error='TinyASR 下载或校验失败，请检查 GitHub 网络和磁盘空间后重试。';
    }).finally(()=>{this.pending=undefined;});
    return this.pending;
  }

  private async download(cancel:AbortSignal) {
    await mkdir(this.dir,{recursive:true});
    for(const [name,digest] of Object.entries(files)) {
      cancel.throwIfAborted();
      const path=join(this.dir,name);
      const valid=(buf:Buffer)=>createHash('sha256').update(buf).digest('hex')===digest;
      if(!await readFile(path).then(valid,()=>false)) {
        const folder=name.endsWith('.wasm')?'web':'models';
        const signal=AbortSignal.any([cancel,AbortSignal.timeout(300_000)]);
        const response=await fetch('https://raw.githubusercontent.com/dkaraush/tinyasr/'+revision+'/'+folder+'/'+name,
          {redirect:'error',signal});
        if(!response.ok || !response.body) throw Error('download');
        let length=0;
        const chunks:Uint8Array[]=[];
        for await(const chunk of response.body) {
          length+=chunk.length;
          if(length>40*1024*1024) throw Error('size');
          chunks.push(chunk);
        }
        const data=Buffer.concat(chunks);
        if(!valid(data)) throw Error('integrity');
        const tmp=path+'.'+randomUUID()+'.tmp';
        try {
          await writeFile(tmp,data,{signal,flag:'wx'});
          await rename(tmp,path);
        } finally { await rm(tmp,{force:true}); }
      }
      this.progress++;
    }
  }
}

// 每路独立排队，视频长音轨不阻塞通话。取消时销毁该 worker，避免迟到的结果串到下一句。
export class TinyAsr {
  private worker?:Worker;
  private idle?:ReturnType<typeof setTimeout>;
  private queue=Promise.resolve();
  private lifetime = new AbortController();
  private readonly assets:TinyAssets;

  constructor(assets:TinyAssets) { this.assets=assets; }

  private dispose() {
    clearTimeout(this.idle);
    void this.worker?.terminate();
    this.worker=undefined;
  }

  close() {
    this.lifetime.abort();
    this.lifetime=new AbortController();
    this.dispose();
  }

  run(input:Input, language:TinyLanguage, cancel:AbortSignal) {
    const signal=AbortSignal.any([cancel,this.lifetime.signal]);
    const task=this.queue.then(()=>this.process(input,language,signal));
    this.queue=task.then(()=>{},()=>{});
    return task;
  }

  private async process(input:Input, language:TinyLanguage, signal:AbortSignal):Promise<Result> {
    signal.throwIfAborted();
    if(!this.assets.status().ready) throw Error('请在配置的 QQ 或 B 站页面下载 TinyASR 三语包。');
    clearTimeout(this.idle);
    const worker=this.worker ??= new Worker(new URL('./tiny-asr-worker.cjs',import.meta.url),
      {workerData:{dir:this.assets.dir,files},execArgv:[]});
    try {
      return await new Promise<Result>((resolve,reject)=>{
        const cleanup=()=>{
          worker.off('message',done);
          worker.off('error',fail);
          worker.off('exit',fail);
          signal.removeEventListener('abort',fail);
        };
        const done=(value:Result)=>{cleanup(); resolve(value);};
        const fail=()=>{cleanup();reject(signal.aborted?signal.reason:Error('TinyASR 转写失败，请重新校验三语包。'));};
        worker.once('message',done);
        worker.once('error',fail);
        worker.once('exit',fail);
        signal.addEventListener('abort',fail,{once:true});
        worker.postMessage({...input,language});
      });
    } catch (err) {
      this.dispose();
      throw err;
    } finally {
      if ('path' in input) this.dispose();
      else if(this.worker) this.idle=setTimeout(()=>this.dispose(),45_000).unref();
    }
  }

  async text(pcm:Buffer, language:TinyLanguage, signal:AbortSignal) {
    const result=await this.run({pcm},language,signal);
    return result.lines.map(l=>l.text).join(result.language==='en'?' ':'').trim();
  }
}

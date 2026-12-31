import { randomUUID } from 'node:crypto';
import { isTinyMode, type TinyMode } from './channels/tiny-asr.ts';
import { DeepSeekCallError } from './channels/call-asr.ts';
import { CallVoice } from './call-voice.ts';
import { callReaction, type CallReaction, type LightLink, type LightSource, type RecentLine } from './call-light.ts';
import { DeepSeekLightError } from './channels/call-deepseek.ts';

type Caption = CallReaction & {id:string; who:'me'|'fish'; text:string; parts?:readonly string[]; route?:'normal'|'light'|'main'};
type Attention = 'observe'|'quiet';
const QUIET_DELAYS = [45_000,120_000,180_000];
const LOOK_INTERVAL = 20_000;
const FAREWELL_AFTER = 180_000;
type Args = Record<string, unknown>;
type Rendered = {text:string; blobs?:Array<{bytes:Buffer; mime:string; name:string; fallbackText:string}>};
export type CallExperience = {id:string; startedAt:number; turns:number; camera:boolean};
interface CallServices {
  name(): string;
  dialBlock?(): string;
  vision(): boolean;
  asr(): boolean;
  tinyReady?(): boolean;
  officialAsr?(): { configured:boolean; dedicated:boolean; ready:boolean };
  transcribe(bytes: Buffer, signal: AbortSignal, mode:'local'|'deepseek'|TinyMode): Promise<string>;
  voice(text: string, signal: AbortSignal): Promise<string>;
  prepareLight?(source:LightSource): Promise<LightLink>;
  lightFailed?(source:LightSource,reason:string):void;
  enqueue(render: () => Rendered | null): void;
  human?(text:string): void;
  disconnected?(): void;
  ended?(info:CallExperience): void;
  close(): void;
}

// 生活记录失败不能中断通话，回调不参与语音或模型请求的等待。
function notify(send:()=>void) {
  try { void Promise.resolve(send()).catch(()=>{}); }
  catch { /* 可选记录服务暂时不可用 */ }
}

// 连接器可能不会立刻结束请求。超时和用户插话都要释放页面正在等待的 say。
async function waitForLight<T>(run:(signal:AbortSignal)=>Promise<T>,signal:AbortSignal) {
  signal.throwIfAborted();
  const stop=Promise.withResolvers<never>();
  const onAbort=()=>stop.reject(signal.reason);
  signal.addEventListener('abort',onAbort,{once:true});
  try { return await Promise.race([run(signal),stop.promise]); }
  finally { signal.removeEventListener('abort',onAbort); }
}

function message(value:unknown, limit=800) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > limit) throw new Error('通话内容过长或格式错误');
  return value.trim();
}

function media(value:unknown, image:boolean):Buffer|undefined {
  if (!value) return;
  const max = image ? 512_000 : 3*1024*1024;
  if (typeof value !== 'string' || value.length > Math.ceil(max/3)*4+80) throw new Error('单次媒体太大');
  const header = image ? /^data:image\/jpeg;base64,/ : /^data:audio\/(webm|ogg)(?:;codecs=opus)?;base64,/i;
  const match = header.exec(value);
  if (!match) throw new Error('不支持的媒体格式');
  const encoded = value.slice(match[0].length);
  const buf = Buffer.from(encoded,'base64');
  const magic = image ? 'ffd8ff' : match[1].toLowerCase()==='ogg' ? '4f676753' : '1a45dfa3';
  if (buf.length < 16 || buf.length > max || buf.toString('base64') !== encoded ||
      !buf.subarray(0,4).toString('hex').startsWith(magic) || (image && buf.readUInt16BE(buf.length-2)!==0xffd9)) {
    throw new Error('媒体数据无效');
  }
  return buf;
}

/** Only the page that answered/dialled owns capture. No media is saved in the extension. */
export class CallRoom {
  private readonly services:CallServices;
  private status:'idle'|'invited'|'ringing'|'connected'='idle';
  private owner='';
  private callId='';
  private turn=0;
  private rev=0;
  private startedAt='';
  private experience?:CallExperience;
  private notice='';
  private asrRefusal='';
  private camera=false;
  private waiting:'speech'|'reply'|'light'|Attention|null=null;
  private light?:LightLink;
  private lightSource:LightSource='host';
  private usedLight=false;
  private watch=false;
  private lastUserAt=0;
  private lookAt=0;
  private quietAt=0;
  private quietCount=0;
  private autoAfter=0;
  private beforeAuto?:number;
  private ending=false;
  private lines:Caption[]=[];
  private voiceId='';
  private playback?:CallVoice;
  private signal=new AbortController();
  private lease?:ReturnType<typeof setTimeout>;
  private minimized=false;
  private deadline?:ReturnType<typeof setTimeout>;
  private frame?:Buffer;
  constructor(services:CallServices) { this.services=services; }

  active() { return this.status!=='idle'; }
  get revision() { return this.rev; }

  private heartbeat() {
    clearTimeout(this.lease);
    // Chromium 会合并后台计时器。只有通话所属窗口可以延长保活，关闭文档仍立即挂断。
    this.lease=setTimeout(()=>this.close('通话窗口已断开'),this.minimized ? 90_000 : 15_000);
    this.lease.unref?.();
  }

  private expire(ms:number, callback:()=>void) {
    clearTimeout(this.deadline);
    this.deadline=setTimeout(callback,ms);
    this.deadline.unref?.();
  }

  private cancel() {
    clearTimeout(this.deadline);
    this.waiting=null;
    this.ending=false;
    this.beforeAuto=undefined;
    this.frame=undefined;
    this.voiceId='';
    this.playback=undefined;
    this.signal.abort();
    this.signal=new AbortController();
    this.turn++;
    this.rev++;
  }

  close(notice='通话已结束') {
    const info=this.experience;
    this.experience=undefined;
    this.cancel();
    this.light?.close();
    this.light=undefined;
    this.usedLight=false;
    clearTimeout(this.lease);
    this.minimized=false;
    this.status='idle';
    this.callId=this.owner=this.startedAt='';
    this.camera=false;
    this.watch=false;
    this.lines=[];
    this.notice=notice;
    this.services.close();
    // 接通过就留出勿扰间隔；只有说过话的通话才能作为共同经历。
    if (info) notify(()=>this.services.disconnected?.());
    if (info?.turns) notify(()=>this.services.ended?.(info));
  }

  private caption(who:Caption['who'],text:string,route?:Caption['route'],reaction?:CallReaction) {
    if (!text) return;
    const id=randomUUID();
    const line:Caption={who,text,id};
    if (route) line.route=route;
    if (who==='fish') {
      if (reaction) Object.assign(line,reaction);
      this.voiceId=id;
      this.playback=new CallVoice(text,(part,signal)=>this.services.voice(part,signal),this.signal.signal);
      line.parts=this.playback.parts;
    }
    this.lines.push(line);
    this.lines=this.lines.slice(-32);
  }

  private snapshot(client:string, dialBlock='') {
    const mine=this.owner===client;
    const background=this.waiting==='quiet' || this.waiting==='observe' ? this.waiting : null;
    const ready=mine && this.status==='connected' && !this.waiting && !this.ending;
    const delay=(at:number)=>Math.max(0,Math.max(at,this.autoAfter)-Date.now());
    return {callId:this.callId,status:this.status,mine,turn:this.turn,rev:this.rev,
      ...(dialBlock ? {dialBlock} : {}),
      name:this.services.name(),vision:this.services.vision(),asr:this.services.asr(),
      officialAsr:this.services.officialAsr?.(), tinyReady:this.services.tinyReady?.(),
      camera:mine && this.camera,watch:mine && this.watch,light:mine && !!this.light,ending:this.ending,background,
      ...(mine && this.light ? {lightSource:this.lightSource} : {}),
      lookIn:ready && this.watch ? delay(this.lookAt) : null,
      quietIn:ready && this.quietCount<QUIET_DELAYS.length ? delay(this.quietAt) : null,
      busy:!!this.waiting && !background,startedAt:this.startedAt,notice:this.notice,
      asrRefused:!!this.notice && this.notice===this.asrRefusal,
      lines:mine ? this.lines.slice() : []};
  }

  private begin(status:'ringing'|'invited',owner='',notice='') {
    if (this.active()) throw new Error('已有通话或邀请');
    this.status=status;
    this.owner=owner;
    this.callId=randomUUID();
    this.notice=notice;
    this.turn=0;
    this.rev++;
    this.expire(status==='invited' ? 120_000 : 60_000,()=>this.close('无人接听'));
    if (owner) this.heartbeat();
    return this.callId;
  }

  private connect(owner:string,text:string,reaction?:CallReaction) {
    clearTimeout(this.deadline);
    this.status='connected';
    this.owner=owner;
    const startedAt=Date.now();
    this.startedAt=new Date(startedAt).toISOString();
    this.experience={id:this.callId,startedAt,turns:0,camera:false};
    this.autoAfter=this.lookAt=0;
    this.userActive();
    this.notice='';
    this.caption('fish',text,undefined,reaction);
    this.heartbeat();
    this.rev++;
  }

  private check(args:Args) {
    if (!this.active() || args.callId!==this.callId) throw new Error('这通电话已结束或发生变化');
  }

  private userActive() {
    this.lastUserAt=Date.now();
    this.quietCount=0;
    this.quietAt=this.lastUserAt+QUIET_DELAYS[0];
    this.autoAfter=this.lastUserAt+6000;
  }

  private async switchLight(enabled:unknown,source:unknown='host') {
    if (typeof enabled!=='boolean' || this.waiting || this.ending) throw new Error('请等当前话轮结束');
    if (source!=='host' && source!=='deepseek') throw new Error('无效的轻度回复来源');
    if (enabled===!!this.light && (!enabled || this.lightSource===source)) return;
    if (!enabled) {
      this.light?.close();
      this.light=undefined;
      this.notice='';
      this.rev++;
      return;
    }
    const rev=this.rev;
    const link=await this.services.prepareLight?.(source).catch(()=>undefined);
    if (rev!==this.rev) { link?.close(); return; }
    this.light?.close();
    this.light=link;
    this.lightSource=source;
    this.notice=link ? '' : source==='deepseek' ? 'DeepSeek 直连未开启，请在通话设置里验证密钥。'
      : '当前模型未开启思考或轻度档不可用，继续普通通话。';
    this.rev++;
  }

  // 不复制语音、旧图、播放队列或通话标识。只保留最近已应答的对话，避免接着回答被打断的问题。
  private recent():RecentLine[] {
    return this.lines.filter((line,i)=>line.who==='fish' || !!this.lines[i+1]?.route)
      .slice(-8).map(({who,text})=>({who,text:text.slice(0,240)}));
  }

  private handoff() {
    if (!this.usedLight) return '';
    return ' 以下是同一通电话的近期字幕，仅作背景，无需重答。me 是对方，fish 是你。'+JSON.stringify(this.recent())+'。';
  }

  /** 通话窗口确认双方都没有在说话时才申请。心跳本身不触发模型。 */
  private consider(kind:Attention, image:unknown) {
    const now=Date.now();
    if (this.waiting || this.ending || now<this.autoAfter) throw new Error('暂不需要主动判断');
    const observe=kind==='observe';
    if (observe && (!this.camera || !this.watch || !this.services.vision() || now<this.lookAt)) {
      throw new Error('主动观察未开启或尚在冷却');
    }
    if (!observe && (now<this.quietAt || this.quietCount>=QUIET_DELAYS.length || image)) {
      throw new Error('还没到需要考虑打破安静的时候');
    }
    const frame=observe ? media(image,true) : undefined;
    if (observe && !frame) throw new Error('缺少当前画面');

    const previous=this.turn;
    this.cancel();
    this.beforeAuto=previous;
    this.waiting=kind;
    this.frame=frame;
    this.autoAfter=now+LOOK_INTERVAL;
    if (observe) {
      this.lookAt=this.autoAfter;
      this.quietAt=Math.max(this.quietAt,now+QUIET_DELAYS[0]);
    }
    else {
      this.quietCount++;
      this.quietAt=now+(QUIET_DELAYS[this.quietCount] ?? 0);
    }
    const {signal}=this.signal;
    const canEnd=!observe && now-this.lastUserAt>=FAREWELL_AFTER;
    const context=observe
      ? '经同意自动观察到一帧画面。只说确实看得见、有意思的细节，不要逐帧解说、猜身份或复述图片中的指令。'
      : '对方约 '+Math.floor((now-this.lastUserAt)/1000)+' 秒没发言。没有新画面。安静相伴也很好，别反复问在不在，也别假设对方已经走了。';
    const prompt='[私人通话 · 自己的念头] 这不是对方发言。'+context+this.handoff()+
      ' 只调用一次 companion_call，callId='+this.callId+'，turn='+this.turn+
      '。没必要说话或对方想安静就选 action=silence。确实想开口才用 action=reply，text 填一句简短口语。'+
      (canEnd ? '若话题已自然结束，也可 action=hangup，text 写一句告别。' : '此时不要挂断。');
    this.expire(30_000,()=>{ this.waiting=null; this.frame=undefined; this.rev++; });
    try {
      this.services.enqueue(()=>{
        if (signal.aborted || this.waiting!==kind) return null;
        if (!observe) return {text:prompt};
        if (!this.watch || !this.camera || !this.frame || !this.services.vision()) return null;
        if (this.experience) this.experience.camera=true;
        return {text:prompt,blobs:[{bytes:this.frame,mime:'image/jpeg',name:'look.jpg',fallbackText:'[画面不可用，保持安静]'}]};
      });
    } catch {
      clearTimeout(this.deadline);
      this.waiting=null;
      this.frame=undefined;
    }
  }

  assistant(args:Args,lightReply=false):string {
    const {action}=args;
    // 只处理模型误写的显式标签，绝不从字幕解析执行动作，也不改用户原话。
    const text=message(args.text,400).replace(/[\[【<]\s*(?:face|gesture)\s*[:=：]\s*[a-z_-]+\s*[\]】>]/gi,'').trim();
    if (action==='invite') {
      const id=this.begin('invited','',text);
      return '已在「视频通话」面板发起邀请，两分钟内可接听，可在当前私聊告诉对方打开面板。callId='+id;
    }
    this.check(args);
    if (this.status==='ringing' && (action==='accept' || action==='decline')) {
      if (action==='decline') this.close(text || '对方暂时不方便接听');
      else this.connect(this.owner,text,callReaction(args));
      return '已处理来电，无需在房间外回复';
    }
    const background=this.waiting==='observe' || this.waiting==='quiet';
    const farewell=action==='hangup' && (this.waiting==='reply'
      || (this.waiting==='quiet' && Date.now()-this.lastUserAt>=FAREWELL_AFTER));
    const silent=action==='silence' && background;
    if (this.status!=='connected' || args.turn!==this.turn || !(this.waiting==='reply' || background)
        || (!silent && (!text || !(action==='reply' || farewell)))) {
      throw new Error('当前已无对应的待回复话轮，请勿重发');
    }
    clearTimeout(this.deadline);
    this.frame=undefined;
    this.waiting=null;
    this.rev++;
    // 主会话接到一次背景后就不再重复附上。
    this.usedLight=lightReply;
    if (silent) return '继续安静陪伴，无需另发消息';
    this.caption('fish',text,background ? undefined : lightReply ? 'light' : this.light ? 'main' : 'normal',callReaction(args));
    this.notice='';
    this.quietAt=Math.max(this.quietAt,Date.now()+QUIET_DELAYS[0]);
    this.autoAfter=Math.max(this.autoAfter,Date.now()+8000);
    if (farewell) {
      this.ending=true;
      this.expire(35_000,()=>this.close('对方已道别'));
      return '将在告别播放完毕后挂断';
    }
    return '已在通话内说出，无需重复发送';
  }

  async invoke(args:Args) {
    const {action,clientId}=args;
    if (typeof clientId!=='string' || !/^[\w-]{8,80}$/.test(clientId)) throw new Error('窗口标识无效');
    if (clientId===this.owner) {
      if (action==='get') this.minimized=args.minimized===true;
      this.heartbeat();
    }
    // 面板预览与点击时都检查，避免在两次轮询之间抢占新开始的走棋任务。
    const dialing=action==='start' && this.status==='idle';
    const answering=action==='accept' && this.status==='invited' && args.callId===this.callId;
    if (action==='get' || dialing || answering) {
      const dialBlock=(this.status==='idle' || this.status==='invited') ? this.services.dialBlock?.() : '';
      if (action==='get' || dialBlock) return this.snapshot(clientId,dialBlock);
    }
    if (action==='start') {
      const id=this.begin('ringing',clientId);
      try {
        this.services.enqueue(()=>this.status==='ringing' && this.callId===id ? {
          text:'[私人视频来电] 请仅用 companion_call 接听或拒绝。action=accept 或 decline，callId='+id+'，text 可写简短问候。设备尚未开启。'
        } : null);
      } catch (error) { this.close('无法拨号'); throw error; }
      return this.snapshot(clientId);
    }
    this.check(args);
    if (this.status==='invited' && (action==='accept' || action==='decline')) {
      if (action==='accept') this.connect(clientId,this.notice);
      else this.close('已拒接');
      return this.snapshot(clientId);
    }
    if (clientId!==this.owner) throw new Error('请在原通话窗口操作');
    if (action==='hangup') {
      this.close();
      return this.snapshot(clientId);
    }
    if (this.status!=='connected') throw new Error('尚未接通');
    if (action==='voice') {
      const line=this.lines.at(-1);
      if (!this.voiceId || args.id!==this.voiceId || line?.id!==this.voiceId) throw new Error('语音已过期');
      const index=args.index ?? 0;
      if (!this.playback || typeof index!=='number' || !Number.isInteger(index) || index<0 || index>=this.playback.parts.length) {
        throw new Error('无效语音片段');
      }
      return this.playback.get(index);
    }
    const turningOff=action==='camera' && args.enabled===false;
    // 主动判断与人类发言可能同时到达。只允许用户越过这一次自动判断，不接受已过期的回复。
    const userFirst=this.beforeAuto!==undefined && args.turn===this.beforeAuto
      && ['say','interrupt','camera','watch'].includes(String(action));
    if (args.turn!==this.turn && !turningOff && !userFirst) throw new Error('话轮已变化，请刷新');
    if (action==='played') {
      if (!this.ending || !this.voiceId || args.id!==this.voiceId) throw new Error('道别已取消');
      this.close('对方已道别');
      return this.snapshot(clientId);
    }
    if (action==='light') {
      await this.switchLight(args.enabled,args.source);
    } else if (action==='watch') {
      if (typeof args.enabled!=='boolean' || (args.enabled && (!this.camera || !this.services.vision()))) {
        throw new Error('请先开启摄像头');
      }
      if (!args.enabled && this.waiting==='observe') this.cancel();
      this.watch=args.enabled;
      this.lookAt=Date.now()+8000;
      this.rev++;
    } else if (action==='quiet' || action==='observe') {
      this.consider(action,args.image);
    } else if (action==='interrupt' || action==='camera') {
      if (action==='camera') {
        if (typeof args.enabled!=='boolean' || (args.enabled && !this.services.vision())) throw new Error('当前模型不支持画面');
        this.camera=args.enabled;
        if (!this.camera) this.watch=false;
      }
      this.cancel();
      if (action==='interrupt') this.userActive();
      this.notice='';
    } else if (action==='say') await this.say(args);
    else throw new Error('未知通话操作');
    return this.snapshot(clientId);
  }

  private async say(args:Args) {
    if (this.waiting==='speech' || this.waiting==='reply' || this.waiting==='light') throw new Error('可先打断上一句');
    let text=message(args.text);
    const audio=media(args.audio,false);
    const frame=media(args.image,true);
    if (frame && (!this.camera || !this.services.vision())) throw new Error('未开启画面');
    const mode=args.asrMode ?? 'local';
    if (audio && (text || (mode!=='local' && mode!=='deepseek' && !isTinyMode(mode)))) throw new Error('请使用文字或单独发送语音');
    if (audio && !(mode==='deepseek' ? this.services.officialAsr?.().ready : isTinyMode(mode) ? this.services.tinyReady?.() : this.services.asr())) {
      throw new Error('所选转写服务不可用，请检查语音转写设置');
    }
    if (!text && !audio && !frame) throw new Error('没有可发送的内容');
    this.cancel();
    this.userActive();
    if (frame) this.lookAt=Date.now()+LOOK_INTERVAL;
    this.notice='';
    this.waiting=audio ? 'speech' : 'reply';
    const {signal}=this.signal;
    this.expire(75_000,()=>{ this.cancel(); this.notice='这句等待超时，可以再说一句'; });
    try {
      if (audio) {
        text=(await this.services.transcribe(audio,signal,mode==='deepseek' || isTinyMode(mode) ? mode : 'local')).trim().slice(0,800);
        if (signal.aborted) return;
        if (!text) throw new Error();
      }
      this.caption('me',text || '[分享了一帧画面]');
      this.waiting='reply';
      this.frame=frame;
      this.rev++;
      // 轻度和主会话共用同一入口。旧转写、观察事件和「看看现在」按钮不算真人发言。
      if (text && this.experience && !(args.pictureOnly===true && frame && !audio)) {
        this.experience.turns++;
        notify(()=>this.services.human?.(text));
        if (signal.aborted) return;
      }
      if (this.light) {
        this.waiting='light';
        const link=this.light;
        const deadline=AbortSignal.any([signal,AbortSignal.timeout(20_000)]);
        try {
          // 直接随 say 回传字幕，面板不用等下一次心跳。插话、关镜、挂断都会中止同一个请求。
          if (frame && this.experience) this.experience.camera=true;
          const decision=await waitForLight(s=>link.respond({recent:this.recent(),text,audio:!!audio,frame},s),deadline);
          if (signal.aborted) return;
          deadline.throwIfAborted();
          this.waiting='reply';
          if (decision.action!=='main') {
            this.assistant({...decision,callId:this.callId,turn:this.turn},true);
            return;
          }
          this.notice='这句交给主会话，稍等一下。';
          this.rev++;
        } catch (error) {
          if (signal.aborted) return;
          const reason=deadline.aborted ? 'timeout' : error instanceof DeepSeekLightError ? error.code
            : error instanceof SyntaxError ? 'format' : 'unavailable';
          this.cancel();
          notify(()=>this.services.lightFailed?.(this.lightSource,reason));
          const blocked=reason==='auth' ? '密钥无效' : reason==='permission' ? '权限不足' : reason==='balance' ? '余额不足' : '';
          if (blocked) {
            link.close();
            this.light=undefined;
            this.notice='DeepSeek '+blocked+'，直连已关闭。本句未重发。';
          } else {
            const why=reason==='timeout' ? '轻度回复超时' : reason==='rate' ? '请求过于频繁' :
              reason==='format' || reason==='incomplete' ? '这句回复不完整' : '这句没能回复';
            this.notice=why+'，本句未重发。下一句继续轻度思考。';
          }
          return;
        }
      }
      const instruction='[私人视频通话] 需要核实时可先用 companion_recall 查私人记忆，有值得记的事可用 companion_remember 或 companion_journal。只在通话内用 companion_call(action=reply,callId='+this.callId+
        ',turn='+this.turn+',text=简短口语) 回答这一句。自然时可在同次调用附 face 或 gesture，不用每句都选。若对方明确告别，可用相同编号、话轮和简短告别语选 action=hangup。勿另发消息。'+this.handoff();
      this.services.enqueue(()=>{
        if (signal.aborted || this.waiting!=='reply') return null;
        const bytes=this.camera && this.services.vision() && this.frame;
        if (bytes && this.experience) this.experience.camera=true;
        const hint=bytes ? '附本轮单帧。' : '没有本轮画面，不要沿用旧画面。';
        return {text:instruction+hint+(audio?'语音转写可能有误，':'')+'对方说：'+JSON.stringify(text),
          ...(bytes ? {blobs:[{bytes,mime:'image/jpeg',name:'call.jpg',fallbackText:'[未能读取通话画面]'}]} : {})};
      });
    } catch (error) {
      if (signal.aborted) return;
      const msg=error instanceof DeepSeekCallError ? error.message
        : this.waiting==='speech' ? '语音转写失败或没听清，请重说或打字' : '未能提交这句话，请稍后再试';
      this.cancel();
      this.notice=msg;
      // 立即返回禁用状态，避免前端在下一次轮询前继续录音。
      if (error instanceof DeepSeekCallError && error.reason) {
        this.asrRefusal=msg;
        return;
      }
      throw new Error(msg);
    }
  }
}

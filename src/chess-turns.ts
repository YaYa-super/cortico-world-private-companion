import { randomUUID } from 'node:crypto';
import type { Choice, GameKind, MoveInput } from './chess-thinking.ts';

type Board = {
  id:string; rev:number; hard:boolean; turn:string|null; status:string;
  moves:readonly unknown[]; chat:MoveInput['chat'];
};
type Phase = 'thinking' | 'recovering' | 'stalled';
type Job = {
  key:string; kind:GameKind; id:string; ply:number; rev:number; hard:boolean;
  phase:Phase; delivered:boolean; controller?:AbortController; timer?:ReturnType<typeof setTimeout>;
};
type Hooks = {
  available:()=>boolean;
  board:(kind:GameKind)=>Board;
  prompt:(kind:GameKind)=>string|null;
  queue:(kind:GameKind,key:string,render:()=>{text:string}|null)=>void;
  choose:(input:MoveInput,signal:AbortSignal)=>Promise<Choice>;
  play:(kind:GameKind,move:{action:'move';gameId:string;ply:number;at:string;text?:string})=>void;
  log:(kind:GameKind,ply:number,reason:string)=>void;
};

/** 一手棋只允许一个待落子请求。普通请求按宿主实际投递的标识结算，困难请求单独取消。 */
export class ChessTurns {
  private jobs=new Map<GameKind,Job>();
  private hooks:Hooks;
  statusRev=0;

  constructor(hooks:Hooks) { this.hooks=hooks; }

  private current(job:Job) {
    if (this.jobs.get(job.kind)!==job || !this.hooks.available()) return false;
    const s=this.hooks.board(job.kind);
    return s.id===job.id && s.rev===job.rev && s.moves.length===job.ply &&
      s.status==='playing' && s.turn==='assistant' && s.hard===job.hard;
  }

  cancel(kind:GameKind) {
    const job=this.jobs.get(kind);
    if (!job) return;
    this.jobs.delete(kind);
    this.statusRev++;
    clearTimeout(job.timer);
    job.controller?.abort();
  }

  close() { for (const kind of this.jobs.keys()) this.cancel(kind); }

  // 已停滞或过期的请求不再占用通话。没有待落子请求时无需读取棋谱。
  thinking() {
    for (const job of this.jobs.values()) {
      if (job.phase!=='stalled' && this.current(job)) return true;
    }
    return false;
  }

  view(kind:GameKind, s:Board) {
    if (s.turn!=='assistant' || s.status!=='playing') return {};
    const job=this.jobs.get(kind);
    if (!job || s.id!==job.id || s.rev!==job.rev) return {moveStatus:'stalled'};
    const moveHint=job.phase==='recovering'
      ? job.hard ? '本次未走成，改用普通额度重试…' : '这步没走完，正在重新落子…'
      : job.phase==='thinking' && job.hard ? '困难模式下正在仔细推演…' : undefined;
    return {moveStatus:job.phase,moveHint};
  }

  /** 在同一手反复按继续，不能叠加模型请求或重置自动恢复次数。 */
  waiting(kind:GameKind, s:Board) {
    const job=this.jobs.get(kind);
    return job && job.id===s.id && job.rev===s.rev && job.phase!=='stalled';
  }

  start(kind:GameKind, s:Board, text:string) {
    this.cancel(kind);
    const job:Job={key:randomUUID(),kind,id:s.id,ply:s.moves.length,rev:s.rev,hard:s.hard,
      phase:'thinking',delivered:false};
    this.jobs.set(kind,job);
    this.statusRev++;
    if (s.hard) void this.think(job,{kind,prompt:text,chat:s.chat});
    else this.enqueue(job,text);
  }

  private enqueue(job:Job, text:string) {
    // 未投递、断线或宿主未发结束通知时只恢复手动按钮，不因慢请求重复消费。
    job.timer=setTimeout(()=>this.stall(job,'等待宿主超时'),240_000);
    job.timer.unref?.();
    const key=job.key;
    try { this.hooks.queue(job.kind,key,()=>job.key===key && this.current(job) && job.phase!=='stalled' ? {text} : null); }
    catch { this.stall(job,'投递失败'); }
  }

  private async think(job:Job, input:MoveInput) {
    const controller=job.controller=new AbortController();
    job.timer=setTimeout(()=>{ controller.abort(); this.retry(job,'困难请求超时'); },240_000);
    job.timer.unref?.();
    try {
      const choice=await this.hooks.choose(input,controller.signal);
      if (controller.signal.aborted) return;
      if (!this.current(job)) {
        if (this.jobs.get(job.kind)===job) this.cancel(job.kind);
        return;
      }
      this.hooks.play(job.kind,{action:'move',gameId:job.id,ply:job.ply,at:choice.at,text:choice.text});
      const next=this.hooks.board(job.kind);
      if (next.id===job.id && next.moves.length===job.ply+1) {
        this.hooks.log(job.kind,job.ply,'困难模式已落子');
        this.cancel(job.kind);
      } else this.retry(job,'走法未通过校验');
    } catch {
      if (!controller.signal.aborted) this.retry(job,'困难请求未完成');
    } finally {
      if (job.controller===controller) {
        clearTimeout(job.timer);
        job.controller=undefined;
      }
    }
  }

  private stall(job:Job, reason:string) {
    if (this.jobs.get(job.kind)!==job || job.phase==='stalled') return;
    clearTimeout(job.timer);
    job.phase='stalled';
    job.delivered=false;
    this.statusRev++;
    this.hooks.log(job.kind,job.ply,reason+'，等待手动继续');
  }

  private retry(job:Job, reason:string) {
    if (this.jobs.get(job.kind)!==job || job.phase==='stalled') return;
    if (!this.current(job)) return this.cancel(job.kind);
    if (job.phase==='recovering') return this.stall(job,reason);
    const prompt=this.hooks.prompt(job.kind);
    if (!prompt) return this.cancel(job.kind);
    this.hooks.log(job.kind,job.ply,reason+'，自动恢复一次');
    clearTimeout(job.timer);
    job.controller=undefined;
    job.phase='recovering';
    job.key=randomUUID();
    job.delivered=false;
    this.statusRev++;
    this.enqueue(job, prompt+'\n这一步还没有提交。现在只从当前合法走法里选一手，优先采用建议。'+
      '第一件事就是调用 move，只填必要参数，不再重复推演、不另发聊天。成功后停止。');
  }

  settle(key:unknown, delivered:boolean) {
    if (typeof key!=='string') return;
    for (const job of this.jobs.values()) {
      if (job.key!==key || job.controller || job.phase==='stalled') continue;
      if (delivered) job.delivered=true;
      else this.stall(job,'事件未投递');
    }
  }

  /** 只有已投递、仍轮到角色的局面才需要补救。聊天不能视为落子。 */
  finish(context?:{incompleteReason?:string|null}) {
    for (const job of this.jobs.values()) {
      if (!job.delivered || job.phase==='stalled') continue;
      job.delivered=false;
      if (!this.current(job)) { this.cancel(job.kind); continue; }
      if (context?.incompleteReason && context.incompleteReason!=='max_output_tokens') {
        this.stall(job,'模型未完成回复');
      } else this.retry(job,context ? '模型回复截断' : '回合结束仍未落子');
    }
  }

  /** 防止切换难度后旧主会话与新独立请求抢下同一步。 */
  blocks(id:unknown, roomTurn=false) {
    for (const job of this.jobs.values()) {
      if (job.id===id && (job.controller || (!job.delivered && (roomTurn || job.phase==='recovering')))) return true;
    }
    return false;
  }

  afterTool(id:unknown) {
    for (const job of this.jobs.values()) {
      if (job.id!==id) continue;
      const s=this.hooks.board(job.kind);
      if (s.id!==job.id || s.turn!=='assistant' || s.moves.length!==job.ply) this.cancel(job.kind);
      else job.rev=s.rev;
    }
  }
}

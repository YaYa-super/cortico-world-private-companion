import { randomUUID } from 'node:crypto';
import { chessFailureReason, undoReflection, type Choice, type GameKind, type MoveInput } from './chess-thinking.ts';

type Board = {
  id:string; rev:number; hard:boolean; turn:string|null; status:string;
  moves:readonly {at:string}[]; chat:MoveInput['chat'];
};
type Phase = 'thinking' | 'recovering' | 'stalled';
type Attempt = 'initial' | 'retry' | 'chat';
type Job = {
  key:string; kind:GameKind; id:string; ply:number; hard:boolean;
  startedAt:number; attemptAt:number; lastActivityAt?:number; attempt:Attempt;
  phase:Phase; delivered:boolean; separateChat:boolean; noRescue?:boolean; invalidMove?:boolean;
  controller?:AbortController; timer?:ReturnType<typeof setTimeout>;
};
type MoveLog = {
  kind:GameKind; ply:number; hard:boolean; attempt:Attempt; elapsedMs:number; attemptMs:number;
  event:'retry'|'stalled'|'rescue'|'played'|'discarded'; reason:string; sinceActivityMs?:number;
};
type Hooks = {
  available:()=>boolean;
  board:(kind:GameKind)=>Board;
  prompt:(kind:GameKind,hard:boolean)=>string|null;
  queue:(kind:GameKind,key:string,render:()=>{text:string}|null)=>void;
  canOffer:(kind:GameKind)=>boolean;
  offer:(kind:GameKind,text:string)=>boolean;
  choose:(input:MoveInput,signal:AbortSignal,progress:()=>void)=>Promise<Choice>;
  play:(kind:GameKind,move:{action:'move';gameId:string;ply:number;at:string;text?:string})=>void;
  log:(entry:MoveLog)=>void;
};

const ATTEMPT_MS=240_000;

// 消息也会改变存档 rev。悔棋和开新局会换 id，走棋只绑定这一盘的这一手。
function matches(job:Job,s:Board) {
  return s.status==='playing' && s.turn==='assistant' && s.id===job.id &&
    s.moves.length===job.ply && s.hard===job.hard;
}

// 玩家回合没有走棋任务。用棋种、局号和聊天写入后的版本绑定本轮已投递的申请权限。
export function undoChatKey(kind:GameKind,s:Pick<Board,'id'|'rev'>) {
  return kind+'/'+s.id+'/'+s.rev;
}

/** 一手棋只允许一个待落子请求。普通请求按宿主实际投递的标识结算，困难请求单独取消。 */
export class ChessTurns {
  private jobs=new Map<GameKind,Job>();
  private hooks:Hooks;
  statusRev=0;

  constructor(hooks:Hooks) { this.hooks=hooks; }

  private current(job:Job) {
    return this.jobs.get(job.kind)===job && this.hooks.available() && matches(job,this.hooks.board(job.kind));
  }

  private log(job:Job,event:MoveLog['event'],reason:string) {
    const now=Date.now();
    this.hooks.log({kind:job.kind,ply:job.ply,hard:job.hard,event,reason,attempt:job.attempt,
      elapsedMs:now-job.startedAt,attemptMs:now-job.attemptAt,
      ...(job.lastActivityAt!==undefined && {sinceActivityMs:now-job.lastActivityAt})});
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

  thinking() {
    for (const job of this.jobs.values()) {
      if (job.phase!=='stalled' && this.current(job)) return true;
    }
    return false;
  }

  view(kind:GameKind, s:Board) {
    if (s.turn!=='assistant' || s.status!=='playing') return {};
    const job=this.jobs.get(kind);
    if (!job || !matches(job,s) || job.phase==='stalled') return {moveStatus:'stalled'};
    const moveHint=job.phase==='recovering'
      ? job.hard ? '正在按困难模式重新思考…' : '这步没走完，正在重新落子…'
      : job.hard ? '正在雷霆大思考中' : undefined;
    return {moveStatus:job.phase,moveHint,moveStartedAt:job.startedAt,moveLastActivityAt:job.lastActivityAt};
  }

  /** 在同一手反复按继续，不能叠加模型请求或重置自动恢复次数。 */
  waiting(kind:GameKind, s:Board) {
    const job=this.jobs.get(kind);
    return job && matches(job,s) && job.phase!=='stalled';
  }

  // 仅玩家发来的聊天触发，回复结束时再检查一次。正常推理、重试及其计时都不受聊天影响。
  keepAlive(kind:GameKind,s:Board) {
    if (s.turn!=='assistant' || s.status!=='playing' || !this.hooks.available()) return;
    const job=this.jobs.get(kind);
    if (job && matches(job,s)) {
      job.separateChat=true;
      if (job.phase!=='stalled' || job.noRescue || job.attempt==='chat') return;
    }
    const prompt=this.hooks.prompt(kind,s.hard);
    if (prompt) this.begin(kind,s,prompt,true,'chat');
  }

  separateChat(id:unknown) {
    for (const job of this.jobs.values()) if (job.id===id && job.separateChat) return true;
    return false;
  }

  // 普通和困难模式的玩家回合都走棋室聊天。角色回合仍由对应的走棋任务决定。
  offerFromTool(panel:'gomoku'|'chess',id:unknown,ply:unknown,kind:unknown,text:unknown,chats?:ReadonlySet<string>) {
    if (typeof text!=='string') return false;
    if (chats?.size && this.hooks.available()) {
      const tables:GameKind[]=panel==='gomoku'?['gomoku']:['chess','xiangqi'];
      for (const table of tables) {
        if (kind!==undefined && table!==kind) continue;
        const s=this.hooks.board(table);
        if (s.turn==='player' && s.id===id && s.moves.length===ply && chats.has(undoChatKey(table,s)))
          return this.hooks.offer(table,text);
      }
    }
    for (const job of this.jobs.values()) {
      if (job.id!==id || job.ply!==ply || job.hard || !job.delivered || job.phase!=='thinking' ||
          (job.kind==='gomoku'?'gomoku':'chess')!==panel || (kind!==undefined && kind!==job.kind) ||
          !this.current(job)) continue;
      return this.hooks.offer(job.kind,text);
    }
    return false;
  }

  start(kind:GameKind, s:Board, text:string, separateChat=false) {
    this.begin(kind,s,text,separateChat,'initial');
  }

  // 每次尝试都有独立身份、计时器和取消信号。旧请求迟到时不能影响新请求。
  private begin(kind:GameKind,s:Board,text:string,separateChat:boolean,attempt:Attempt,startedAt=Date.now()) {
    this.cancel(kind);
    const recovering=attempt!=='initial';
    const job:Job={key:randomUUID(),kind,id:s.id,ply:s.moves.length,hard:s.hard,startedAt,attemptAt:Date.now(),
      attempt,phase:recovering?'recovering':'thinking',delivered:false,separateChat};
    this.jobs.set(kind,job);
    this.statusRev++;
    if (attempt==='chat') this.log(job,'rescue','聊天保活检查发现走棋任务已丢失或停滞，恢复一次');
    const canRequestUndo=!recovering && this.hooks.canOffer(kind);
    // 本手可申请时，上一手和玩家的应手都已经通过棋盘校验。
    if (canRequestUndo) text+='\n你上一手走了 '+s.moves.at(-2)!.at+'，玩家应了 '+s.moves.at(-1)!.at+'。';
    if (s.hard) {
      const prompt=recovering ? text+'\n这一步仍未提交。按困难模式重新判断，只返回一个合法走法的 JSON 对象，省略附言。' : text;
      void this.think(job,{kind,prompt,chat:recovering?[]:s.chat,canRequestUndo});
    } else {
      const note=recovering
        ? '\n这一步还没有提交。现在只从当前合法走法里选一手，优先采用建议。第一件事就是调用 move，只填必要参数，不另发聊天。成功后停止。'
        : canRequestUndo?'\n本手允许申请悔棋。'+undoReflection+
          '申请就用 request_undo，照抄 gameId 和 ply，理由放在 text 里，等玩家答复。不申请就用 move 走一手。二选一，提交即停。':'';
      this.enqueue(job,text+note);
    }
  }

  private enqueue(job:Job,text:string) {
    job.timer=setTimeout(()=>this.stall(job,'等待宿主超时'),ATTEMPT_MS);
    job.timer.unref?.();
    try { this.hooks.queue(job.kind,job.key,()=>this.current(job) && job.phase!=='stalled' ? {text} : null); }
    catch { this.stall(job,'投递失败'); }
  }

  private async think(job:Job, input:MoveInput) {
    const controller=job.controller=new AbortController();
    job.timer=setTimeout(()=>{controller.abort();this.retry(job,'困难请求超时');},ATTEMPT_MS);
    job.timer.unref?.();
    let notifiedAt:number|undefined;
    const progress=()=>{
      if (controller.signal.aborted || this.jobs.get(job.kind)!==job) return;
      const now=Date.now();
      // 只让面板偶尔刷新一次活动时间。收到增量不续期，缺少增量也不提前杀掉慢请求。
      if (notifiedAt===undefined || now-notifiedAt>=5000) {
        notifiedAt=now;
        this.statusRev++;
      }
      job.lastActivityAt=now;
    };
    try {
      const choice=await this.hooks.choose(input,controller.signal,progress);
      if (controller.signal.aborted) return;
      if (!this.current(job)) return this.discard(job);
      if ('action' in choice) {
        if (!input.canRequestUndo || choice.action!=='request_undo' || !this.hooks.offer(job.kind,choice.text))
          this.retry(job,'悔棋申请无效');
        return;
      }
      this.hooks.play(job.kind,{action:'move',gameId:job.id,ply:job.ply,at:choice.at,text:job.separateChat ? undefined : choice.text});
      const next=this.hooks.board(job.kind);
      if (next.id===job.id && next.moves.length===job.ply+1) {
        this.log(job,'played','困难推演已落子');
        this.cancel(job.kind);
      } else this.retry(job,'走法未通过棋盘校验');
    } catch (error) {
      if (controller.signal.aborted) return;
      const reason=chessFailureReason(error);
      if (reason==='模型回复被过滤' || reason==='模型鉴权失败' || reason==='模型上下文不足')
        this.stall(job,reason,true);
      else this.retry(job,reason);
    } finally {
      clearTimeout(job.timer);
      job.controller=undefined;
    }
  }

  private discard(job:Job) {
    if (this.jobs.get(job.kind)!==job) return;
    this.log(job,'discarded',this.hooks.available()?'棋局或回合已变化':'互动房间暂不可用');
    this.cancel(job.kind);
  }

  private stall(job:Job, reason:string, noRescue=false) {
    if (this.jobs.get(job.kind)!==job || job.phase==='stalled') return;
    clearTimeout(job.timer);
    job.controller?.abort();
    job.controller=undefined;
    job.phase='stalled';
    job.noRescue=noRescue;
    job.delivered=false;
    this.statusRev++;
    this.log(job,'stalled',reason+'，等待手动继续');
  }

  private retry(job:Job,reason:string) {
    if (this.jobs.get(job.kind)!==job || job.phase==='stalled') return;
    if (!this.current(job)) return this.discard(job);
    if (job.attempt!=='initial') return this.stall(job,reason);
    const prompt=this.hooks.prompt(job.kind,job.hard);
    if (!prompt) return this.stall(job,'无法取得当前盘面');
    this.log(job,'retry',reason+'，按原难度自动恢复一次');
    this.begin(job.kind,this.hooks.board(job.kind),prompt,job.separateChat,'retry',job.startedAt);
  }

  settle(key:unknown, delivered:boolean) {
    if (typeof key!=='string') return;
    for (const job of this.jobs.values()) {
      if (job.key!==key || job.hard || job.phase==='stalled') continue;
      if (delivered) job.delivered=true;
      else this.stall(job,'事件未投递',true);
    }
  }

  /** 只有已投递、仍轮到角色的局面才需要补救。聊天不能视为落子。 */
  finish(context?:{incompleteReason?:string|null}) {
    for (const job of this.jobs.values()) {
      if (!job.delivered || job.phase==='stalled') continue;
      job.delivered=false;
      if (!this.current(job)) { this.cancel(job.kind); continue; }
      if (context?.incompleteReason && context.incompleteReason!=='max_output_tokens') {
        this.stall(job,context.incompleteReason==='content_filter'?'模型回复被过滤':'模型未完成回复',true);
      } else this.retry(job,context ? '模型回复截断' : job.invalidMove ? '走法未通过棋盘校验' : '回合结束仍未落子');
    }
  }

  /** 防止切换难度后旧主会话与新独立请求抢下同一步。 */
  blocks(id:unknown, roomTurn=false) {
    for (const job of this.jobs.values()) {
      if (job.id===id && (job.controller || (!job.delivered && (roomTurn || job.phase==='recovering')))) return true;
    }
    return false;
  }

  afterTool(id:unknown,action:'move'|'chat') {
    for (const job of this.jobs.values()) {
      if (job.id!==id) continue;
      const s=this.hooks.board(job.kind);
      if (matches(job,s)) {
        if (action==='move' && job.delivered) job.invalidMove=true;
        continue;
      }
      if (s.id===job.id && s.moves.length===job.ply+1) this.log(job,'played','普通模式已落子');
      this.cancel(job.kind);
    }
  }
}

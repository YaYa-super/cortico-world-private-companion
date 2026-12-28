import type { OneBotMessage } from './channels/onebot.ts';
import type { RunPhase, WorldHost } from 'cortico/core/types.ts';
import { isGroupEvent, isHumanEvent } from './event-filter.ts';

type GroupInput = Pick<OneBotMessage, 'groupId' | 'userId' | 'messageId' | 'text'>
  & Partial<Pick<OneBotMessage, 'mentions' | 'replyTo' | 'replyUserId'>>;

export function addressedToBot(message: GroupInput, selfId: string): boolean {
  if (!selfId) return false;
  const targets = message.mentions ?? [];
  if (targets.includes(selfId)) return true;
  // 引用鱼鱼的发言、同时点名别的成员时，把话留给那位成员。
  return !!message.replyTo && message.replyUserId === selfId && !targets.length;
}

const COOLDOWN = 120_000;
const publicHelp = /^(?:请问(?:一下)?[，,]?)?(?:大家|各位|群里|群友们?)?[，,]?(?:(?:有谁|有没有人|有人|谁)(?:知道|懂|了解|熟悉|清楚|会|能|可以|帮|遇到过)|能不能帮忙|求助)/;
const groupCall = /^(?:请问(?:一下)?[，,]?)?(?:大家|各位|群里|群友们?)[，,]?(?:请教|求助|帮忙|帮我|能帮|可以帮|知道.{2,}(?:吗|么|嘛|不)|有办法)/;

/** 群聊冷却和入站去重只在本机内存保留，不写到个人关系卡。 */
export class GroupChat {
  private seen = new Map<string, number>();
  private scope = '';
  private account = '';
  private waiting = 0;
  private delivering = 0;
  private cursor = 0;
  private mixed = false;

  private repeated(key: string, ttl: number, now: number) {
    if ((this.seen.get(key) ?? 0) > now) return true;
    this.seen.delete(key);
    this.seen.set(key, now + ttl);
    if (this.seen.size > 1024) this.seen.delete(this.seen.keys().next().value!);
    return false;
  }

  admit(message: GroupInput, selfId: string, now = Date.now()): 'direct' | 'question' | 'archive' | 'drop' {
    const { groupId, messageId, userId } = message;
    const key = selfId + ':' + groupId;
    if (messageId && this.repeated('id:' + key + ':' + messageId, 600_000, now)) return 'drop';
    const compact = message.text.replace(/\[CQ:(?:at|reply),[^\]]+\]|\[引用\]|@\d+/g, '')
      .replace(/\s+/g, '').replace(/[，。！？、,.!?~～…]+$/, '');
    if (addressedToBot(message, selfId)) {
      // 相同群友几秒内反复发同一条 @。图片、语音等只有占位符的消息不能据此合并。
      if (messageId && compact.length <= 160 && !/[\[\]]/.test(compact)
        && this.repeated('repeat:' + key + ':' + userId + ':' + (message.replyTo ?? '') + ':' + compact, 12_000, now)) return 'archive';
      this.seen.set('cool:' + key, now + COOLDOWN);
      return 'direct';
    }
    if (!/^\d+$/.test(groupId) || !/^-?\d+$/.test(messageId) || message.mentions?.length || message.replyTo || message.text.includes('@')
      || /[@\[\]]/.test(compact) || compact.length < 7 || compact.length > 180
      || !(publicHelp.test(compact) || groupCall.test(compact))) return 'archive';
    if (this.repeated('cool:' + key, COOLDOWN, now)) return 'archive';
    return 'question';
  }

  /** 已投递、尚未收到批次回调时先限制外发。多群同批不猜要回哪个群。 */
  queued() { this.waiting++; }
  privateRoomDelivered() { this.mixed = true; }
  discarded() {
    this.waiting = Math.max(0, this.waiting - 1);
    this.delivering = Math.max(0, this.delivering - 1);
  }
  settled(id: unknown, delivered: boolean, account: unknown) {
    this.discarded();
    if (!delivered) return;
    const group = String(id ?? '');
    const self = String(account ?? '');
    this.scope = /^\d+$/.test(group) && (!this.scope || (this.scope === group && self === this.account)) ? group : 'blocked';
    this.account = self;
  }
  /** 宿主只把本 World 的结清通知送来。同批的私聊、桌宠输入需另核实，不能发到群里。 */
  phase(phase: RunPhase, store?: WorldHost['store']) {
    if (phase.state === 'idle' || phase.state === 'handoff') this.end();
    if (phase.state !== 'delivering') return;
    this.delivering = this.waiting;
    try {
      if (!store) { this.mixed = true; return; }
      const from = this.cursor;
      this.cursor = store.latestCursor();
      if (!this.target || this.cursor === from) return;
      if (this.cursor < from || this.cursor - from > 1024) { this.mixed = true; return; }
      const rows = store.range ? store.range({ fromCursor: from + 1, toCursor: this.cursor, origin: 'external' })
        : Array.from({ length: this.cursor - from }, (_, i) => store.get(from + i + 1));
      if (rows.some(e => !e || (e.contextDelivery !== 'archive-only' && (
        (e.source === 'companion' && (e.type === 'companion.call' || e.type === 'companion.gomoku' || e.type === 'companion.chess'))
        || (isHumanEvent(e) && !isGroupEvent(e)))))) this.mixed = true;
    } catch { this.mixed = true; }
  }
  get target(): string { return this.waiting || (this.scope && this.mixed) ? 'blocked' : this.scope; }
  targetFor(self: string): string { return this.account && this.account !== self ? 'blocked' : this.target; }
  end() {
    this.scope = this.account = '';
    this.mixed = false;
    this.waiting -= this.delivering;
    this.delivering = 0;
  }
  reset(store?: WorldHost['store']) {
    this.end();
    this.waiting = 0;
    this.seen.clear();
    try { this.cursor = store?.latestCursor() ?? 0; } catch { this.cursor = 0; }
  }
}

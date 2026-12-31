/**
 * 判断一条宿主事件是不是“人说的话”。捕获层只记这个，其余都是遥测。
 * 单独成文件便于单测（不依赖 World / host）。
 */
import { createHash } from 'node:crypto';

export interface CapturableEvent {
  type?: string;
  origin?: string;
  source?: string;
  senderKey?: string;
  text?: string;
  meta?: Record<string, unknown>;
  tags?: readonly string[];
  contextDelivery?: 'deliver' | 'archive-only';
}

/** 各世界自己的动作/通知/元事件，不算入站。 */
const SELF_KEYS = /\.(self|touch|answer)$/;

// qqbot 0.4.x 用 openid 路由，不能与 OneBot 的数字 QQ 号合并。
function officialTarget(event: CapturableEvent) {
  const target = event.meta?.target as { kind?: string; id?: string } | undefined;
  if (event.source !== 'qq-official' || event.type !== 'qq-official.message'
    || event.meta?.kind !== 'message' || typeof target?.id !== 'string' || !target.id.trim()
    || event.senderKey !== 'qq-official.' + target.kind + ':' + target.id) return;
  return target.kind;
}

/** QQ 群消息始终与私人记忆分开，包括群里直接点名的消息。 */
export function isGroupEvent(event: CapturableEvent): boolean {
  if (event.source === 'qq-official') return ['group','channel'].includes(officialTarget(event) ?? '');
  if (event.source !== 'qq' && event.source !== 'onebot'
    && !(event.source === 'companion' && event.type === 'qq.message')) return false;
  return event.meta?.messageType === 'group' || !!event.meta?.groupId
    || /^\[(?:QQ 群|群聊|群)\]/.test(event.text ?? '');
}

export function isHumanEvent(event: CapturableEvent): boolean {
  if (event.origin !== 'external' || event.tags?.some(tag => tag === 'snapshot' || tag === 'speak')) return false;
  const who = event.senderKey ?? '';
  const source = event.source ?? '';
  if (SELF_KEYS.test(who) || who === 'bili.together') return false;
  if (source === 'persona' || source === 'console') return false;
  if (/^(civ6-assistant|terrarium|bilibili)$/.test(source)) return false;
  const text = (event.text ?? '').trim();
  if (!text) return false;
  if (text.startsWith('[system]') || text.startsWith('[系统]')) return false;
  if (/^\[(notice|request|meta_event)\//.test(text)) return false;
  const meta = event.meta ?? {};
  if (meta.kind === 'activity' || meta.kind === 'delivered' || meta.direction === 'outgoing' ||
    meta.direction === 'outbound' || meta.isBot === true || meta.fromSelf === true ||
    ['assistant', 'bot', 'system', 'tool'].includes(String(meta.role))) return false;
  const type = event.type || '';
  if (source === 'qq-official') {
    const kind = officialTarget(event);
    const data = meta.data as {author?:{bot?:boolean}} | undefined;
    if (data?.author?.bot || event.contextDelivery === 'archive-only') return false;
    return (kind === 'c2c' && meta.eventType === 'C2C_MESSAGE_CREATE')
      || (kind === 'dms' && meta.eventType === 'DIRECT_MESSAGE_CREATE');
  }
  if (source === 'desktop-pet') {
    if (who === 'desktop-pet.voice') return !type || type === 'desktop-pet.speech';
    return (who === 'desktop-pet.text' || who === 'desktop-pet.chat') && (!type || type === 'desktop-pet.message');
  }
  if (source === 'qq' || source === 'onebot' || isGroupEvent(event)) {
    if (!/^\d+$/.test(who)) return false;
    // 早期 OneBot 记录缺 type，但保留了入站私聊/群聊前缀。
    return type ? /^(?:message|qq\.message|onebot\.message)$/.test(type) : /^\[(私聊|群聊|群)\]/.test(text);
  }
  // 跨插件只认可结构化的用户消息；通知正文、时间戳和 senderKey 本身都不是聊天凭据。
  return Boolean(source && /(?:^|\.)(message|speech)$/.test(type) && meta.role === 'user');
}

/** 官方 QQ 的展示文字包含编号、发件人和引用。优先记消息正文。 */
export function incomingText(event: CapturableEvent) {
  const raw = event.source === 'qq-official' ? (event.meta?.data as {content?:unknown})?.content : null;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : event.text ?? '';
}

/** QQ 号统一成 qq:<号>，其余沿用 senderKey/source。 */
export function scopeOfEvent(event: CapturableEvent): string {
  if (event.source === 'qq-official' && officialTarget(event)) {
    // 工具的 scope 上限为 40 字符。按机器人和会话分开，保留完整 openid 的区分度。
    return 'qqo:' + createHash('sha256').update(JSON.stringify([event.meta?.appId, event.senderKey])).digest('hex').slice(0,32);
  }
  const key = event.senderKey ?? '';
  if (/^\d{4,}$/.test(key)) return `qq:${key}`;
  return key || event.source || 'main';
}

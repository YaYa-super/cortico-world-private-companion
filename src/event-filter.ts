/**
 * 判断一条宿主事件是不是“人说的话”。捕获层只记这个，其余都是遥测。
 * 单独成文件便于单测（不依赖 World / host）。
 */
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

/** QQ 群消息始终与私人记忆分开，包括群里直接点名的消息。 */
export function isGroupEvent(event: CapturableEvent): boolean {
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

/** QQ 号统一成 qq:<号>，其余沿用 senderKey/source。 */
export function scopeOfEvent(event: { senderKey?: string; source?: string }): string {
  const key = event.senderKey ?? '';
  if (/^\d{4,}$/.test(key)) return `qq:${key}`;
  return key || event.source || 'main';
}

/**
 * 原生 OneBot v11 通道（骨架）。
 *
 * 不依赖 cortico-world-onebot：自己维护连接、echo、重连和状态。
 * 目标是给 companion 的 QQ 通道打底；消息入记忆、工具、面板在后续提交接入。
 */
import { WebSocket } from 'ws';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ChannelMediaStore } from './media-store.ts';
import { captureVoice, type VoiceSource } from './qq-record.ts';
import { addressedToBot } from '../group-chat.ts';

export type OneBotState = 'disabled' | 'connecting' | 'online' | 'offline' | 'error';

export interface OneBotChannelConfig {
  enabled: boolean;
  wsUrl: string;
  /** 空 = 不发送 Authorization。 */
  token: string;
  /** 接收哪些会话：* / private:* / group:* / private:<QQ> / group:<群号>，逗号或空格分隔。 */
  receive: string;
  /** 可选：语音转写命令模板，{file} 会被替换成音频路径。 */
  sttCommand: string;
}

export interface OneBotStatus {
  state: OneBotState;
  enabled: boolean;
  wsUrl: string;
  hasToken: boolean;
  selfId: string;
  appName: string;
  appVersion: string;
  eventCount: number;
  lastEventAt: string | null;
  connectedAt: string | null;
  lastError: string;
  reconnects: number;
}

export interface OneBotEvent {
  at: string;
  type: string;
  detail: string;
}

export interface OneBotMessage {
  at: string;
  messageType: 'private' | 'group';
  userId: string;
  groupId: string;
  nickname: string;
  messageId: string;
  mentions: string[];
  text: string;
  images: string[];
  imageFiles: string[];
  imageKeys: string[];
  files: string[];
  voices: string[];
  filePaths: string[];
  voicePaths: string[];
  voiceError?: string;
  senderBot?: boolean;
  replyTo: string;
  replyUserId?: string;
  selfId?: string;
  quote: string;
}

function textOfSegments(raw: unknown, sources: VoiceSource[] = []) {
  const mentions: string[] = [];
  const voices: string[] = [];
  const record = (data: Record<string, unknown>) => {
    if (sources.length >= 2) return '[语音]';
    const file = asString(data.file);
    const id = Number.isSafeInteger(data.file_id) ? String(data.file_id) : asString(data.file_id);
    const raw = asString(data.base64);
    const url = asString(data.url) || (raw && 'base64://' + raw.replace(/^base64:\/\//i, ''));
    sources.push({ file, id, url });
    // 原始链接和内嵌音频不进消息列表、面板或上下文。
    voices.push('[语音]');
    return '[语音]';
  };
  if (typeof raw === 'string') {
    // OneBot 字符串格式只识别 CQ 段，普通文本里的 @号码 不唤醒。
    for (const match of raw.matchAll(/\[CQ:at,([^\]]+)\]/g)) {
      const id = match[1].split(',').find(part => /^qq=(?:\d+|all)$/.test(part));
      if (id) mentions.push(id.slice(3));
    }
    const replies = [...raw.matchAll(/\[CQ:reply,([^\]]+)\]/g)];
    const replyTo = replies.length === 1
      ? replies[0][1].split(',').find(part => /^id=-?\d+$/.test(part))?.slice(3) ?? '' : '';
    const text = raw.replace(/\[CQ:record,([^\]]+)\]/g, (_, args: string) => {
      const data: Record<string, string> = {};
      for (const part of args.split(',')) {
        const eq = part.indexOf('=');
        const key = part.slice(0, eq);
        if (eq > 0 && ['file', 'file_id', 'url'].includes(key)) {
          data[key] = part.slice(eq + 1).replaceAll('&#44;', ',').replaceAll('&#91;', '[')
            .replaceAll('&#93;', ']').replaceAll('&amp;', '&');
        }
      }
      return record(data);
    });
    return { mentions, text: text.trim(), images: [], files: [], voices, replyTo };
  }
  if (!Array.isArray(raw)) return { mentions, text: '', images: [], files: [], voices: [], replyTo: '' };
  const parts: string[] = [];
  const images: string[] = [];
  const files: string[] = [];
  let replyTo = '';
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const segment = item as Record<string, unknown>;
    const data = segment.data && typeof segment.data === 'object' ? segment.data as Record<string, unknown> : {};
    if (segment.type === 'text') {
      const text = asString(data.text);
      if (text) parts.push(text);
    } else if (segment.type === 'image') {
      const url = asString(data.url) || asString(data.file);
      if (url) images.push(url);
      parts.push('[图片]');
    } else if (segment.type === 'file') {
      const name = asString(data.name) || asString(data.file) || '文件';
      const url = asString(data.url);
      files.push(url || name);
      parts.push(`[文件 ${name}]`);
    } else if (segment.type === 'record') {
      parts.push(record(data));
    } else if (segment.type === 'reply') {
      replyTo = replyTo || !/^-?\d+$/.test(String(data.id)) ? 'ambiguous' : String(data.id);
      parts.push('[引用]');
    } else if (segment.type === 'at') {
      const qq = String(data.qq ?? '');
      if (/^(?:\d+|all)$/.test(qq)) mentions.push(qq);
      if (qq) parts.push(`@${qq}`);
    } else if (segment.type === 'face') {
      parts.push('[表情]');
    }
  }
  return { mentions, text: parts.join(' ').trim(), images, files, voices, replyTo };
}

export function parseMessagePayload(payload: Record<string, unknown>): OneBotMessage {
  return parseWithSources(payload, []);
}

function parseWithSources(payload: Record<string, unknown>, sources: VoiceSource[]): OneBotMessage {
  const sender = payload.sender && typeof payload.sender === 'object' ? payload.sender as Record<string, unknown> : {};
  const parsed = textOfSegments(payload.message, sources);
  return {
    at: new Date().toISOString(),
    messageType: payload.message_type === 'group' ? 'group' : 'private',
    userId: String(payload.user_id ?? ''),
    groupId: String(payload.group_id ?? ''),
    nickname: asString(sender.card) || asString(sender.nickname) || String(payload.user_id ?? ''),
    messageId: String(payload.message_id ?? ''),
    senderBot: payload.is_bot === true || sender.is_bot === true || sender.bot === true || sender.role === 'bot',
    selfId: String(payload.self_id ?? ''),
    mentions: parsed.mentions,
    text: parsed.text,
    images: parsed.images,
    imageFiles: [],
    imageKeys: [],
    files: parsed.files,
    voices: parsed.voices,
    filePaths: [],
    voicePaths: [],
    replyTo: parsed.replyTo,
    quote: '',
  };
}

const DEFAULT_CONFIG: OneBotChannelConfig = {
  enabled: false,
  wsUrl: 'ws://127.0.0.1:3001',
  token: '',
  receive: 'private:*',
  sttCommand: '',
};

function readJson(path: string): Record<string, unknown> | null {
  try {
    if (!existsSync(path)) return null;
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export class OneBotChannel {
  private readonly dir: string;
  private readonly media: ChannelMediaStore;
  private config: OneBotChannelConfig = { ...DEFAULT_CONFIG };
  private socket: WebSocket | null = null;
  private finishConnect?: () => void;
  private stopped = true;
  private events: OneBotEvent[] = [];
  private messages: OneBotMessage[] = [];
  private sentGroups = new Map<string, string>();
  onGroupAddressed?: (message: OneBotMessage) => void;
  onMessage: ((message: OneBotMessage) => void | Promise<void>) | null = null;
  private echoSeq = 0;
  private pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectCount = 0;
  private statusExtra: Pick<OneBotStatus, 'selfId' | 'appName' | 'appVersion' | 'lastError' | 'connectedAt'> = {
    selfId: '', appName: '', appVersion: '', lastError: '', connectedAt: null,
  };
  private state: OneBotState = 'disabled';
  private lastEventAt: string | null = null;
  private eventCount = 0;

  private readonly opts: { getToken?: () => string; setToken?: (token: string) => void };

  constructor(opts: { dataDir: string; getToken?: () => string; setToken?: (token: string) => void }) {
    this.opts = opts;
    this.dir = join(opts.dataDir, 'channels');
    this.media = new ChannelMediaStore(join(opts.dataDir, 'media', 'onebot'));
  }

  get configPath(): string {
    return join(this.dir, 'onebot.json');
  }

  loadConfig(): OneBotChannelConfig {
    const saved = readJson(this.configPath);
    const merged: OneBotChannelConfig = {
      ...DEFAULT_CONFIG,
      ...(saved ? {
        enabled: saved.enabled === true,
        wsUrl: asString(saved.wsUrl, DEFAULT_CONFIG.wsUrl),
        receive: asString(saved.receive) || DEFAULT_CONFIG.receive,
        sttCommand: asString(saved.sttCommand),
      } : {}),
      token: this.opts.getToken?.() || asString(saved?.token),
    };
    this.config = merged;
    return merged;
  }

  saveConfig(patch: Partial<OneBotChannelConfig>): OneBotChannelConfig {
    this.loadConfig();
    const newToken = patch.token?.trim();
    if (newToken) {
      if (!this.opts.setToken) throw new Error('当前宿主无法保存 QQ Token');
      this.opts.setToken(newToken);
    }
    this.config = {
      ...this.config,
      ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
      ...(typeof patch.wsUrl === 'string' ? { wsUrl: patch.wsUrl.trim() || DEFAULT_CONFIG.wsUrl } : {}),
      ...(newToken ? { token: newToken } : {}),
      ...(typeof patch.receive === 'string' ? { receive: patch.receive.trim() || DEFAULT_CONFIG.receive } : {}),
      ...(typeof patch.sttCommand === 'string' ? { sttCommand: patch.sttCommand.trim() } : {}),
    };
    mkdirSync(this.dir, { recursive: true });
    const saved = { ...this.config, token: newToken || this.opts.getToken?.() ? undefined : this.config.token };
    writeFileSync(this.configPath, `${JSON.stringify(saved, null, 2)}\n`, 'utf8');
    return { ...this.config };
  }

  status(): OneBotStatus {
    return {
      state: this.state,
      enabled: this.config.enabled,
      wsUrl: this.config.wsUrl,
      hasToken: Boolean(this.config.token),
      ...this.statusExtra,
      eventCount: this.eventCount,
      lastEventAt: this.lastEventAt,
      reconnects: this.reconnectCount,
    };
  }

  recent(limit = 12): OneBotEvent[] {
    return this.events.slice(-Math.max(1, Math.min(50, limit))).reverse();
  }

  recentMessages(limit = 12, groupId?: string): OneBotMessage[] {
    const account = this.messages.filter(m => !m.selfId || m.selfId === this.statusExtra.selfId);
    const rows = groupId === undefined ? account : account.filter(m => groupId
      ? m.messageType === 'group' && m.groupId === groupId : m.messageType === 'private');
    return rows.slice(-Math.max(1, Math.min(50, limit))).reverse();
  }

  mediaList(limit = 20): ReturnType<ChannelMediaStore['list']> {
    return this.media.list(limit);
  }

  mediaSearch(query: string, limit = 20): ReturnType<ChannelMediaStore['search']> {
    return this.media.search(query, limit);
  }

  mediaGet(key: string): ReturnType<ChannelMediaStore['get']> {
    return this.media.get(key);
  }

  mediaRead(record: ReturnType<ChannelMediaStore['get']>): Uint8Array | null {
    if (!record) return null;
    try { return this.media.read(record); } catch { return null; }
  }

  mediaMarkViewed(record: NonNullable<ReturnType<ChannelMediaStore['get']>>): void {
    this.media.markViewed(record);
  }

  mediaMarkSeen(record: NonNullable<ReturnType<ChannelMediaStore['get']>>): void {
    this.media.markSeen(record);
  }

  mediaMarkReminded(record: NonNullable<ReturnType<ChannelMediaStore['get']>>): void {
    this.media.markReminded(record);
  }

  mediaPendingMeaning(limit = 4): ReturnType<ChannelMediaStore['pendingMeaning']> {
    return this.media.pendingMeaning(limit);
  }

  mediaNote(key: string, meaning: string): ReturnType<ChannelMediaStore['attachMeaning']> {
    return this.media.attachMeaning(key, meaning);
  }

  mediaRemove(key: string): ReturnType<ChannelMediaStore['remove']> {
    return this.media.remove(key);
  }

  mediaImportFile(source: string): ReturnType<ChannelMediaStore['importFile']> {
    return this.media.importFile(source);
  }

  receiveText(): string {
    return this.config.receive;
  }

  sttCommand(): string {
    return this.config.sttCommand;
  }

  accepts(message: Pick<OneBotMessage, 'messageType' | 'groupId' | 'userId'>): boolean {
    const patterns = this.config.receive.split(/[,\s]+/).filter(Boolean);
    if (!patterns.length || patterns.includes('*')) return true;
    const key = `${message.messageType}:${message.messageType === 'group' ? message.groupId : message.userId}`;
    return patterns.some((pattern) => {
      if (pattern === 'private:*') return message.messageType === 'private';
      if (pattern === 'group:*') return message.messageType === 'group';
      return pattern === key;
    });
  }

  async sendPrivate(userId: string, text: string): Promise<unknown> {
    return this.call('send_private_msg', { user_id: userId, message: text });
  }

  async sendGroup(groupId: string, text: string): Promise<unknown> {
    return this.call('send_group_msg', { group_id: groupId, message: text });
  }

  async sendVoice(targetType: 'private' | 'group', targetId: string, audio: Buffer): Promise<unknown> {
    const message = [{ type: 'record', data: { file: `base64://${audio.toString('base64')}` } }];
    return targetType === 'group'
      ? this.call('send_group_msg', { group_id: targetId, message })
      : this.call('send_private_msg', { user_id: targetId, message });
  }

  /** 只信本账号、本会话内的成功回执或经 OneBot 核实的原消息，引用正文不能用来证明身份。 */
  private async resolveQuote(message: OneBotMessage): Promise<void> {
    const id = message.replyTo;
    if (!/^-?\d+$/.test(id)) return;
    const self = this.statusExtra.selfId || message.selfId;
    const group = message.messageType === 'group';
    const sent = group && self && this.sentGroups.get(self + ':' + message.groupId + ':' + id);
    if (typeof sent === 'string' && self) {
      message.replyUserId = self;
      if (sent) message.quote = '自己：' + sent;
      return;
    }
    const local = this.messages.find(m => m.messageId === id && m.messageType === message.messageType
      && (!m.selfId || m.selfId === self) && (group ? m.groupId === message.groupId : m.userId === message.userId));
    if (local) {
      message.replyUserId = local.userId;
      message.quote = local.nickname + '：' + local.text.slice(0, 200);
      return;
    }
    try {
      const response = await this.call('get_msg', { message_id: Number.isSafeInteger(Number(id)) ? Number(id) : id }, 4_000) as Record<string, unknown>;
      const data = response.data && typeof response.data === 'object' ? response.data as Record<string, unknown> : {};
      const sender = data.sender && typeof data.sender === 'object' ? data.sender as Record<string, unknown> : {};
      const author = String(sender.user_id ?? data.user_id ?? '');
      if (String(data.message_id) !== id || !author || (data.user_id != null && String(data.user_id) !== author)) return;
      if (data.message_type && data.message_type !== message.messageType) return;
      if (group) {
        if (!message.groupId || String(data.group_id) !== message.groupId) return;
      } else if (data.group_id || !(author === message.userId || (author === self && String(data.target_id) === message.userId))) return;
      message.replyUserId = author;
      const parsed = textOfSegments(data.message);
      const nickname = asString(sender.card) || asString(sender.nickname) || String(data.user_id ?? '') || '对方';
      const quotedText = parsed.text.replace(/^\[引用\]\s*/, '').trim();
      if (quotedText) message.quote = `${nickname}：${quotedText.slice(0, 200)}`;
    } catch { /* 反查失败就保留占位 */ }
  }

  findMessage(messageId: string, groupId?: string): OneBotMessage | null {
    const id = messageId.trim();
    if (!id) return null;
    const matches = this.messages.filter(m => m.messageId === id && (!m.selfId || m.selfId === this.statusExtra.selfId) && (groupId === undefined
      || (m.messageType === 'group' && m.groupId === groupId)));
    const first = matches[0];
    if (!first || matches.some(m => m.messageType !== first.messageType || m.groupId !== first.groupId
      || m.userId !== first.userId)) return null;
    return first;
  }

  async reply(messageId: string, text: string, groupId?: string): Promise<unknown> {
    const original = this.findMessage(messageId, groupId);
    if (!original) throw new Error('没有找到被引用的消息');
    const message = [
      { type: 'reply', data: { id: original.messageId } },
      { type: 'text', data: { text } },
    ];
    if (original.messageType === 'group') return this.call('send_group_msg', { group_id: original.groupId, message });
    return this.call('send_private_msg', { user_id: original.userId, message });
  }

  async start(force = false): Promise<void> {
    this.stopped = false;
    this.loadConfig();
    if (force) this.config.enabled = true;
    if (!this.config.enabled) return this.stop();
    await this.connect();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.clearReconnect();
    this.state = 'disabled';
    this.rejectPending(new Error('通道已停止'));
    this.disconnect();
  }

  private disconnect(): void {
    const socket = this.socket;
    this.socket = null;
    this.finishConnect?.();
    this.statusExtra.connectedAt = null;
    this.statusExtra.selfId = '';
    if (socket) {
      try { socket.close(); } catch { /* ignore */ }
    }
  }

  async restart(): Promise<void> {
    // connect 在创建新连接前同步释放旧连接，避免 await 后反过来覆盖后到的 stop。
    return this.start();
  }

  /** 等登录信息/首个事件出现一小会儿，让面板第一次快照不是空的。 */
  async waitReady(timeoutMs = 1_200): Promise<void> {
    const deadline = Date.now() + Math.max(100, timeoutMs);
    while (Date.now() < deadline) {
      if (this.status().selfId || this.status().lastEventAt) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  /** OneBot 通用 action；骨架先提供发送能力，供后续工具层复用。 */
  async call(action: string, params: Record<string, unknown> = {}, timeoutMs = 10_000): Promise<unknown> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error('OneBot 未连接');
    }
    const echo = `companion-${Date.now()}-${++this.echoSeq}`;
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(echo);
        reject(new Error(`OneBot action 超时：${action}`));
      }, timeoutMs);
      this.pending.set(echo, { resolve: result => {
        if (action === 'send_group_msg' || (action === 'send_msg' && params.group_id)) {
          const response = result as { data?: { message_id?: string | number } };
          const id = response.data?.message_id;
          const self = this.statusExtra.selfId;
          if (self && params.group_id && id != null && /^-?\d+$/.test(String(id))) {
            const key = self + ':' + params.group_id + ':' + id;
            this.sentGroups.set(key, textOfSegments(params.message).text.slice(0, 200));
            if (this.sentGroups.size > 200) this.sentGroups.delete(this.sentGroups.keys().next().value!);
          }
        }
        resolve(result);
      }, reject, timer });
      this.socket?.send(JSON.stringify({ action, params, echo }));
    });
  }

  private connect(): Promise<void> {
    this.clearReconnect();
    this.disconnect();
    this.rejectPending(new Error('正在重连'));
    return new Promise((resolve) => {
      this.state = 'connecting';
      this.statusExtra.lastError = '';
      const headers: Record<string, string> = {};
      if (this.config.token) headers.Authorization = `Bearer ${this.config.token}`;
      let socket: WebSocket;
      try {
        socket = new WebSocket(this.config.wsUrl, { headers });
      } catch (error) {
        this.state = 'error';
        this.statusExtra.lastError = error instanceof Error ? error.message : String(error);
        this.scheduleReconnect();
        resolve();
        return;
      }
      this.socket = socket;
      const openTimer = setTimeout(() => {
        if (this.socket === socket && this.state !== 'online') {
          this.statusExtra.lastError = '连接超时';
          try { socket.close(); } catch { /* ignore */ }
        }
      }, 8_000);
      const finish = () => {
        clearTimeout(openTimer);
        if (this.finishConnect === finish) this.finishConnect = undefined;
        resolve();
      };
      this.finishConnect = finish;
      socket.on('open', () => {
        finish();
        if (this.socket !== socket) return;
        this.state = 'online';
        this.statusExtra.selfId = '';
        this.statusExtra.appName = '';
        this.statusExtra.appVersion = '';
        this.statusExtra.connectedAt = new Date().toISOString();
        this.reconnectCount = 0;
        void this.call('get_login_info').then((result) => {
          const data = result && typeof result === 'object' ? (result as Record<string, unknown>).data as Record<string, unknown> | undefined : undefined;
          if (data && this.socket === socket) {
            this.statusExtra.selfId = String(data.user_id ?? '');
            if (!this.statusExtra.appName) this.statusExtra.appName = asString(data.nickname);
          }
        }).catch(() => {});
        void this.call('get_version_info').then((result) => {
          const data = result && typeof result === 'object' ? (result as Record<string, unknown>).data as Record<string, unknown> | undefined : undefined;
          if (data && this.socket === socket) {
            this.statusExtra.appName = asString(data.app_name, this.statusExtra.appName);
            this.statusExtra.appVersion = asString(data.app_version);
          }
        }).catch(() => {});
      });
      socket.on('message', async (raw) => {
        if (this.socket !== socket) return;
        let payload: Record<string, unknown>;
        try { payload = JSON.parse(raw.toString()) as Record<string, unknown>; } catch { return; }
        if (typeof payload.echo === 'string') {
          const pending = this.pending.get(payload.echo);
          if (pending) {
            clearTimeout(pending.timer);
            this.pending.delete(payload.echo);
            if (payload.status === 'failed' || (payload.retcode != null && Number(payload.retcode) !== 0)) {
              const error = new Error(asString(payload.wording, asString(payload.message, 'OneBot action 失败')));
              error.name = 'OneBotRejected';
              pending.reject(error);
            } else {
              pending.resolve(payload);
            }
          }
          return;
        }
        const type = asString(payload.post_type, 'event');
        // 心跳/生命周期不是聊天事件，不占 UI 的「事件」计数。
        if (type === 'meta_event') return;
        this.eventCount += 1;
        this.lastEventAt = new Date().toISOString();
        if (type === 'message') {
          const sources: VoiceSource[] = [];
          const message = parseWithSources(payload, sources);
          if (!this.accepts(message)) return;
          const self = this.statusExtra.selfId || message.selfId || '';
          if (self && message.selfId && self !== message.selfId) return;
          if (!this.statusExtra.selfId && /^\d+$/.test(self)) this.statusExtra.selfId = self;
          if (message.userId === self || (message.messageType === 'group' && !/^\d+$/.test(message.groupId))) return;
          message.selfId = self;
          if (message.replyTo) await this.resolveQuote(message);
          if (this.socket !== socket) return;
          this.messages.push(message);
          if (this.messages.length > 100) this.messages = this.messages.slice(-100);
          this.pushEvent({ at: this.lastEventAt, type, detail: this.describeEvent(payload, message) });
          const addressed = message.messageType === 'group' && addressedToBot(message, self);
          if (addressed) {
            try { this.onGroupAddressed?.(message); } catch { /* 取消旁听失败不丢弃点名 */ }
          }
          if (message.messageType === 'private' || addressed) {
            await Promise.all([this.captureImages(message), this.captureAttachments(message, sources, socket)]);
          }
          if (this.socket !== socket) return;
          try { await this.onMessage?.(message); } catch { /* 回调失败不影响连接 */ }
          return;
        }
        this.pushEvent({ at: this.lastEventAt, type, detail: this.describeEvent(payload) });
      });
      socket.on('error', (error) => {
        if (this.socket !== socket) return;
        this.state = 'error';
        this.statusExtra.lastError = error instanceof Error ? error.message : String(error);
      });
      socket.on('close', () => {
        finish();
        if (this.socket !== socket) return;
        this.socket = null;
        this.rejectPending(new Error('连接已关闭'));
        if (this.stopped || !this.config.enabled) {
          this.state = 'disabled';
          return;
        }
        this.state = 'offline';
        this.scheduleReconnect();
      });
    });
  }

  private async captureImages(message: OneBotMessage): Promise<void> {
    const records = await Promise.all(message.images.slice(0, 4).map((url) => this.media.capture(url)));
    for (const record of records) {
      if (record) {
        message.imageFiles.push(record.path);
        message.imageKeys.push(record.hash);
      }
    }
  }

  private async captureAttachments(message: OneBotMessage, sources: VoiceSource[], socket: WebSocket): Promise<void> {
    const [files, voices] = await Promise.all([
      Promise.all(message.files.slice(0, 3).map((url) => /^https?:/i.test(url) ? this.media.capture(url, true) : null)),
      Promise.all(sources.map(source => captureVoice(source, this.media, (action, params) => {
        if (this.socket !== socket) throw new Error('连接已变化');
        return this.call(action, params, 6_000);
      }, socket.url))),
    ]);
    for (const record of files) if (record) message.filePaths.push(record.path);
    for (const voice of voices) {
      if (voice.path) message.voicePaths.push(voice.path);
      else message.voiceError = voice.error;
    }
  }

  private describeEvent(payload: Record<string, unknown>, message?: OneBotMessage): string {
    const type = asString(payload.post_type);
    if (type === 'message') {
      if (message) {
        const kind = message.messageType === 'group' ? '群' : '私聊';
        return `${kind}消息 · ${message.nickname}${message.text ? `：${message.text.slice(0, 70)}` : ''}`;
      }
      const sender = payload.sender && typeof payload.sender === 'object' ? payload.sender as Record<string, unknown> : {};
      const who = asString(sender.card) || asString(sender.nickname) || String(payload.user_id ?? '');
      const kind = payload.message_type === 'group' ? '群' : '私聊';
      return `${kind}消息 · ${who}`;
    }
    if (type === 'notice') return `通知 · ${asString(payload.notice_type)}`;
    if (type === 'request') return `请求 · ${asString(payload.request_type)}`;
    if (type === 'meta_event') return `元事件 · ${asString(payload.meta_event_type)}`;
    return type || '事件';
  }

  private pushEvent(event: OneBotEvent): void {
    this.events.push(event);
    if (this.events.length > 100) this.events = this.events.slice(-100);
  }

  private scheduleReconnect(): void {
    if (this.stopped || !this.config.enabled || this.reconnectTimer) return;
    this.reconnectCount += 1;
    const delay = Math.min(30_000, 2_000 * Math.max(1, this.reconnectCount));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.stopped && this.config.enabled) void this.connect();
    }, delay);
    this.reconnectTimer.unref?.();
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private rejectPending(error: Error): void {
    for (const [echo, item] of this.pending) {
      clearTimeout(item.timer);
      item.reject(error);
      this.pending.delete(echo);
    }
  }
}

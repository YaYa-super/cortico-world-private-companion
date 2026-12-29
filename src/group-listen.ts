import timers from 'node:timers/promises';
import type { OneBotMessage } from './channels/onebot.ts';
import { parseQqGroupListenIds, parseQqGroupListenQuietHours, type CompanionConfig } from './config.ts';
import type { GroupPrompt } from './group-listen-model.ts';
import { isSleeping } from './state.ts';
import { readJson, writeJsonAtomic } from './store.ts';
import { inWindow, localParts } from './time.ts';

type Entry = { day: string; checks: number; sent: number; lastCheck: number; lastSent: number };
type Line = { at: number; user: string; text: string };
type Job = { controller: AbortController; timer?: ReturnType<typeof setTimeout>; id: string; at: number };
type Room = {
  key: string; group: string; account: string; session: string; mode: GroupPrompt['mode'];
  lines: Line[]; job?: Job; lastPeer?: string; streak: number;
};

type ListenOptions = {
  file: string;
  cfg(): CompanionConfig;
  tz(): string;
  resting(): boolean;
  session(group: string, account: string): string;
  decide(input: GroupPrompt, signal: AbortSignal): Promise<string[]>;
  send(group: string, text: string): Promise<void>;
  note(event: 'spoken' | 'silent' | 'error', summary: string, count?: number): void;
};

const MINUTE = 60_000;
const CONTEXT_AGE = 15 * MINUTE;
const MERGE_MS = 8_000;

function topic(text: string) {
  return text.replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase();
}

function plainText(m: OneBotMessage) {
  if (m.senderBot || m.replyTo || m.mentions?.length || m.images?.length || m.voices?.length || m.files?.length) return '';
  const text = m.text.replace(/\s+/g, ' ').trim();
  if (text.length > 300 || /[@＠]|\[CQ:|\[(?:图片|文件|语音|引用|转发|表情|动画表情)|https?:\/\/|^[/!！#]/i.test(text)) return '';
  const content = topic(text);
  if (content.length < 2 || !/[\p{L}]/u.test(content)
      || /^(?:哈|啊|嗯|哦|呵|ok|好|收到|早|晚安|打卡|签到|谢谢|[w草])+$/i.test(content)
      || /^(.)\1+$/u.test(content)) return '';
  return text.slice(0, 140);
}

// 普通旁听只在明确列出的群运行。未开启的群沿用「公开求助」入口，只给模型那一句问题。
function modeFor(cfg: CompanionConfig, group: string): GroupPrompt['mode'] | null {
  if (!cfg.qqChannelEnabled) return null;
  if (cfg.qqGroupListenEnabled === true) {
    const ids = parseQqGroupListenIds(cfg.qqGroupListenIds);
    if (!ids) return null;
    if (ids.includes(group)) return 'listen';
  }
  return cfg.proactiveEnabled ? 'question' : null;
}

export class GroupListener {
  private readonly opts: ListenOptions;
  private readonly rooms = new Map<string, Room>();
  private readonly counts = new Map<string, Entry>();
  private running = 0;
  private readonly addressedAt = new Map<string, number>();

  constructor(opts: ListenOptions) {
    this.opts = opts;
    const saved = readJson<Record<string, Entry>>(opts.file, {});
    for (const [key, entry] of Object.entries(saved ?? {})) {
      if (/^\d+:\d+$/.test(key) && entry && typeof entry.day === 'string'
          && [entry.checks, entry.sent, entry.lastCheck, entry.lastSent].every(n => Number.isSafeInteger(n) && n >= 0)
          && entry.lastCheck > Date.now() - 2 * 86400000) this.counts.set(key, entry);
    }
  }

  private save() {
    for (const [key, item] of this.counts) {
      if (item.lastCheck < Date.now() - 2 * 86400000) this.counts.delete(key);
    }
    writeJsonAtomic(this.opts.file, Object.fromEntries(this.counts));
  }

  private today(key: string, day: string): Entry {
    const prev = this.counts.get(key);
    return prev?.day === day ? prev : { day, checks: 0, sent: 0,
      lastCheck: prev?.lastCheck ?? 0, lastSent: prev?.lastSent ?? 0 };
  }

  summary(account: string) {
    const cfg = this.opts.cfg();
    if (!cfg.qqGroupListenEnabled || !account) return [];
    const day = localParts(new Date(), this.opts.tz()).date;
    return (parseQqGroupListenIds(cfg.qqGroupListenIds) ?? []).map(group => {
      const item = this.today(account + ':' + group, day);
      return { group, checks: item.checks, sent: item.sent, limit: cfg.qqGroupListenDailyLimit,
        receiving: !!this.opts.session(group, account) };
    });
  }

  private cancel(room: Room) {
    const job = room.job;
    if (!job) return;
    room.job = undefined;
    clearTimeout(job.timer);
    job.controller.abort();
  }

  // 先于图片/语音下载暂停旁听，首次收到点名时该群也可能尚未创建缓存。
  addressed(account: string, group: string) {
    const key = account + ':' + group;
    const room = this.rooms.get(key);
    if (room) {
      this.cancel(room);
      room.streak = 0;
    }
    this.addressedAt.delete(key);
    this.addressedAt.set(key, Date.now());
    if (this.addressedAt.size > 256) this.addressedAt.delete(this.addressedAt.keys().next().value!);
  }

  reset() {
    this.addressedAt.clear();
    for (const room of this.rooms.values()) this.cancel(room);
    this.rooms.clear();
  }

  // 每次开口前重新核实账号、连接、接收范围和静默设置。首条确认后，后续分句沿用同一次额度。
  private allowed(room: Room, phase: 'check' | 'send' | 'continue'): Entry | null {
    const cfg = this.opts.cfg();
    if (this.opts.session(room.group, room.account) !== room.session || modeFor(cfg, room.group) !== room.mode ||
        this.opts.resting() || Date.now() - (this.addressedAt.get(room.key) ?? -Infinity) < MINUTE) return null;
    const p = localParts(new Date(), this.opts.tz());
    const quiet = room.mode === 'listen' ? parseQqGroupListenQuietHours(cfg.qqGroupListenQuietHours ?? '') : undefined;
    if (quiet === null || isSleeping(p, cfg) || inWindow(p.minutes, quiet?.[0] ?? cfg.quietStart, quiet?.[1] ?? cfg.quietEnd)) return null;
    const item = this.today(room.key, p.date);
    const cap = cfg.qqGroupListenDailyLimit ?? 15;
    const minutes = room.mode === 'question' ? 2 : cfg.qqGroupListenCooldownMinutes;
    if (!Number.isInteger(cap) || cap < 1 || cap > 100 || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return null;
    if (phase !== 'continue' && (item.sent >= cap || Date.now() - item.lastSent < minutes * MINUTE)) return null;
    if (phase === 'check' && (item.checks >= cap * 4 || Date.now() - item.lastCheck < MINUTE)) return null;
    return item;
  }

  receive(m: OneBotMessage, route: 'direct' | 'archive' | 'question', account: string) {
    const group = m.groupId;
    if (m.messageType !== 'group' || !/^\d+$/.test(group) || !/^\d+$/.test(account) ||
        !/^\d+$/.test(m.userId) || m.userId === account || (m.selfId && m.selfId !== account)) return;
    const key = account + ':' + group;
    const mode = modeFor(this.opts.cfg(), group);
    let room = this.rooms.get(key);
    const now = Date.now();
    if (route === 'direct') return this.addressed(account, group);
    if (m.replyTo || m.mentions?.length) {
      if (room && (room.job?.id === m.replyTo || m.mentions?.length)) this.cancel(room);
      return;
    }
    if (!mode || (mode === 'question' && route !== 'question') || !/^-?\d+$/.test(m.messageId)) return;
    const text = plainText(m);
    if (!text) return;
    const session = this.opts.session(group, account);
    if (!session) return;
    if (!room || room.mode !== mode || room.session !== session) {
      if (room) this.cancel(room);
      if (this.rooms.size >= 100) {
        const oldest = this.rooms.values().next().value!;
        this.cancel(oldest);
        this.rooms.delete(oldest.key);
      }
      room = { group, account, session, key, mode, lines: [], streak: 0 };
      this.rooms.set(key, room);
    }
    room.lines = room.lines.filter(line => now - line.at < CONTEXT_AGE).slice(-19);
    if (!room.lines.length) room.streak = 0;
    const normalized = topic(text);
    if (room.lines.some(line => topic(line.text) === normalized)) return;
    if (room.lastPeer !== m.userId) room.streak = 0;
    if (mode === 'question') room.lines.length = 0;
    room.lines.push({ at: now, user: m.userId, text });
    // 同一发言者反复接话时最多连续插话两轮，避免未标记的机器人互相唤起。
    if (room.job || room.streak >= 2 || !this.allowed(room, 'check')) return;
    const job: Job = { controller: new AbortController(), at: now, id: m.messageId };
    room.job = job;
    // 从第一条起合并，活跃群不会因不断刷新定时器而永远等不到判断。
    job.timer = setTimeout(() => { void this.run(room, job); }, MERGE_MS);
    job.timer.unref?.();
  }

  private async run(room: Room, job: Job) {
    const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(30_000)]);
    let slot = false;
    let sent = 0;
    let stage = '判断';
    try {
      if (room.job !== job || this.running >= 2 || Date.now() - job.at > MINUTE) return;
      const item = this.allowed(room, 'check');
      if (!item) return;
      const peer = room.lines.at(-1)!.user;
      const speakers = new Map<string, string>();
      const lines = room.lines.map(({ user, text }) => {
        if (user !== room.account && !speakers.has(user)) speakers.set(user, '群友' + (speakers.size + 1));
        return { from: user === room.account ? '我' : speakers.get(user)!, text };
      });
      this.running++;
      slot = true;
      item.lastCheck = Date.now();
      item.checks++;
      this.counts.set(room.key, item);
      this.save();
      const reply = await this.opts.decide({ mode: room.mode, lines, name: this.opts.cfg().displayName?.slice(0, 32) || '大肥鱼' }, signal);
      signal.throwIfAborted();
      if (room.job !== job) return;
      if (!reply.length) {
        this.opts.note('silent', '群聊判断后保持安静');
        return;
      }
      stage = '发送';
      for (const text of reply.slice(0, 3)) {
        if (sent) await timers.setTimeout(1200, undefined, { signal, ref: false });
        if (signal.aborted || room.job !== job || Date.now() - job.at > MINUTE) return;
        const quota = this.allowed(room, sent ? 'continue' : 'send');
        if (!quota || quota.day !== item.day) return;
        await this.opts.send(room.group, text);
        if (++sent === 1) {
          const current = this.today(room.key, localParts(new Date(), this.opts.tz()).date);
          current.sent++;
          current.lastSent = Date.now();
          this.counts.set(room.key, current);
          room.streak = room.lastPeer === peer ? room.streak + 1 : 1;
          room.lastPeer = peer;
          this.save();
        }
        room.lines.push({ at: Date.now(), user: room.account, text });
        room.lines = room.lines.slice(-20);
      }
    } catch {
      if (!job.controller.signal.aborted) this.opts.note('error', '群聊' + stage + '未完成，已停止本轮');
    } finally {
      if (sent) this.opts.note('spoken', '群聊主动接话', sent);
      if (slot) this.running--;
      if (room.job === job) room.job = undefined;
    }
  }
}

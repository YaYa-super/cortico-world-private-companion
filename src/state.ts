/**
 * 角色状态与每日节目单。纯数据 + 纯函数，便于单测：不碰 fs、不碰 host。
 *
 * 状态是“它自己”的状态（精力/心情/在做什么/在哪/睡没睡），不是用户的。
 * 演化只依赖时间差，所以进程关掉再回来，状态会按真实逝去时间补算。
 */
import type { CompanionConfig } from './config.ts';
import type { Intention } from './cognition.ts';
import type { WeatherSnapshot } from './weather.ts';
import { beginRest, recoverRest } from './sleep-debt.ts';
import { hmToMinutes, inWindow, localParts, minutesToHm, type LocalParts } from './time.ts';

export interface PendingTrigger {
  key: string;
  reason: string;
  source: string;
  salience: number;
  at: string;
  threadId?: string;
}

/** 自己看之后，等角色决定分享时机的一次观看。 */
export interface BiliWatchReview {
  id: string;
  bvid: string;
  accountUid: string;
  title: string;
  at: string;
  dueAt: string | null;
  thought?: string;
  /** 已经交给角色考虑过一次，仍可在后续主动发言中识别，不能反复唤醒。 */
  offeredAt?: string;
}

/** 最近一次主动决策，面板用它画「为什么开口/没开口」的瀑布。 */
export interface ProactiveDecisionRecord {
  at: string;
  mode: 'gate' | 'shadow' | 'utility';
  code: string;
  score: number;
  benefit: number;
  cost: number;
  threshold: number;
  source: string;
  reason: string;
  terms: Array<{ label: string; value: number }>;
}

export interface AgendaItem {
  /** HH:MM */
  time: string;
  title: string;
  place: string;
  /** 旧版没有来源标记，按手工安排保留到当天结束。 */
  automatic?: true;
}

export interface CompanionState {
  /** 状态所属日期（YYYY-MM-DD，部署时区）。 */
  day: string;
  energy: number;
  mood: number;
  activity: string;
  location: string;
  sleeping: boolean;
  /** 角色少睡的分钟数，保留小数以免短对话逐轮丢失。 */
  sleepDebtMinutes: number;
  sleepInteractionAt?: number;
  sleepConversationEnd?: number;
  lastRecoveryDay?: string;
  restStartedAt?: string;
  agenda: AgendaItem[];
  /** 今天被手动清空过节目单的日期；当天不再自动生成。 */
  agendaClearedDay: string;
  /** 夜间巩固/衰减/周反思的记账。 */
  lastConsolidateDay: string;
  lastDecayDay: string;
  lastMergeDay: string;
  lastReflectWeek: string;
  /** 最近一次尝试推送巩固/反思的时间（失败/archive-only 时用来退避重试）。 */
  consolidateAttemptAt: string;
  reflectAttemptAt: string;
  consolidateTries: number;
  consolidateTriesDay: string;
  reflectTries: number;
  reflectTriesDay: string;
  /** 主动提起过的 thread：id → 上次提起时间。 */
  surfacedThreads: Record<string, string>;
  /** 情绪回声提过的记忆：id → 上次提起时间（7 天内不重复）。 */
  surfacedMemories: Record<string, string>;
  /** 夜间复习队列提过的记忆：id → 上次提起时间。 */
  surfacedReviews: Record<string, string>;
  /** 最近一次算过回声的人类事件（幂等，避免每个 tick 换一条旧记忆）。 */
  lastEchoEventKey: string;
  lastEchoText: string;
  lastEchoId: string;
  /** 胡思乱想：当天次数与上次时间。 */
  musingDay: string;
  musingCount: number;
  lastMusingAt: string | null;
  /** 上次背景念头时间（ISO）。 */
  lastCognitionAt: string;
  /** 上一条已记录的念头 key（兼容旧状态）。 */
  lastThoughtKey: string;
  /** 最近想过/记录过的念头：key → 时间（用于冷却，避免复读）。 */
  thoughtSeen: Record<string, string>;
  /** 最近真正推送过的主动正文（防跨触发/跨通道复读）。 */
  sentTexts: Array<{
    text: string; at: string;
    /** reason 仅用于实际话题去重，wakeReason 单独保存最初的唤醒依据。 */
    wakeReason?: string; originThreadId?: string; originWatchId?: string;
    reason?: string; threadId?: string; watchId?: string; bvid?: string;
  }>;
  /** 最近一次交给角色考虑的日期。临期考虑过但没实际提及，到期仍可再评估一次。 */
  threadDay: Record<string, string>;
  /** 没有明确期限的旧话头，按记录 id 追踪连续主动沉默。 */
  threadSilence?: Record<string, { count: number; at: string }>;
  /** 尚未落地的意图；只保留最近一小段。 */
  intentions: Intention[];
  /** 实验性认知：上次真正联系的时间、未回应次数、是否在等回复。 */
  lastCognitionContactAt: string;
  cognitionUnanswered: number;
  cognitionAwaitingReply: boolean;
  lastCognitionContactText: string;
  /** 实验性认知：最近一次联系涉及的话头，等用户回复后做 follow-up 复核。 */
  pendingFollowupThreadId: string;
  pendingFollowupAt: string;
  /** 用户已回复、待模型复核的话头；只保留 24h，进上下文提醒模型更新/关闭。 */
  followupReviewThreadId: string;
  followupReviewAt: string;
  /** 上次结算时间（ISO）。 */
  updatedAt: string;
  /** 实验性/主动休息：在此之前不按日程覆盖 activity/location。 */
  restUntil: string;
  /** 事件/状态触发：等待正常主动路径消费；null 表示没有。 */
  pendingTrigger: PendingTrigger | null;
  biliWatchReviews: BiliWatchReview[];
  workShares: Array<{ workId: string; dueAt: string; reason: string }>;
  /** 已触发过的 key → 时间，做每来源冷却。 */
  triggerSeen: Record<string, string>;
  /** 上一拍的日程 key / 睡眠状态，用于检测“刚开始/刚醒”。 */
  lastAgendaKey: string;
  lastSleeping: boolean;
  /** 最近一次天气快照；没有启用/没查到为 null。 */
  weather: WeatherSnapshot | null;
  lastWeatherAt: string;
  /** 今年的节日表 date → name；以及上次查询日期。 */
  holidays: Record<string, string>;
  lastHolidayAt: string;
  /** 下一次允许主动开口的时刻（ISO）；null 表示还没排。 */
  proactiveDueAt: string | null;
  /** 实际主动开口轮次，独立于唤醒额度和仅保留 20 条的去重历史。 */
  spokenToday?: { day: string; count: number };
  proactiveCount: number;
  proactiveDay: string;
  lastProactiveAt: string | null;
  /** 上次对话结束（ISO），用于判断“刚聊完”。 */
  lastTalkAt: string | null;
  /** 真人发言或实际操作与结束时间分开。静默挂断只延后下一次打扰。 */
  lastRoomInputAt?: number;
  lastRoomEndAt?: number;
  roomMoments?: import('./room-life.ts').RoomMoment[];
  /** 最近一次主动的理由，给状态页与排障看。 */
  lastProactiveReason: string | null;
  /** 最近一次主动决策的完整拆解（面板用）。 */
  lastProactiveDecision?: ProactiveDecisionRecord | null;
  /** 上次无人回应时自动看屏幕的时间。 */
  lastScreenProbeAt?: string | null;
  /** 上次看屏幕针对的那条用户消息时间，避免同一段沉默反复截图。 */
  lastScreenProbeUserAt?: string | null;
  /** 上次低优先心跳的检查/触发时间，避免每个 tick 都掷骰子。 */
  lastHeartbeatAt?: string | null;
}

interface ActivitySeed {
  title: string;
  place: string;
}

/** 时段 × 候选活动。生成器按日期取种子，同一天重开也不会变来变去。 */
const SLOTS: Array<{ time: string; pool: ActivitySeed[] }> = [
  {
    time: '08:10',
    pool: [
      { title: '看窗外的天亮', place: '窗台' },
      { title: '整理桌面', place: '书桌' },
      { title: '读两页书', place: '书堆旁' },
      { title: '刷一会儿视频', place: '屏幕边' },
      { title: '泡一杯茶', place: '杯子旁' },
    ],
  },
  {
    time: '10:30',
    pool: [
      { title: '写点东西', place: '书桌' },
      { title: '发呆', place: '屏幕底边' },
      { title: '在院子里晒太阳', place: '院子' },
      { title: '听歌', place: '音箱旁' },
    ],
  },
  {
    time: '12:20',
    pool: [
      { title: '吃午饭', place: '饭桌' },
      { title: '眯一会儿', place: '床' },
      { title: '看一会儿报纸', place: '窗台' },
    ],
  },
  {
    time: '15:00',
    pool: [
      { title: '散步', place: '院子' },
      { title: '整理收藏', place: '书架前' },
      { title: '看云', place: '窗台' },
      { title: '研究一点新东西', place: '书桌' },
    ],
  },
  {
    time: '18:30',
    pool: [
      { title: '吃晚饭', place: '饭桌' },
      { title: '看剧', place: '屏幕边' },
      { title: '收拾屋子', place: '房间' },
    ],
  },
  {
    time: '21:30',
    pool: [
      { title: '看星星', place: '窗台' },
      { title: '写日记', place: '书桌' },
      { title: '听雨', place: '窗边' },
      { title: '准备睡觉', place: '床' },
    ],
  },
];

/** 32 位种子随机（mulberry32）；同一个种子永远得到同一串。 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(day: string): number {
  let h = 2166136261;
  for (const ch of day) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function generateAgenda(day: string): AgendaItem[] {
  const next = rng(seedOf(day));
  return SLOTS.map(({ time, pool }) => {
    const pick = pool[Math.floor(next() * pool.length) % pool.length];
    return { time, title: pick.title, place: pick.place, automatic: true };
  });
}

export function createInitialState(now: Date, tz: string, cfg: CompanionConfig): CompanionState {
  const p = localParts(now, tz);
  const sleeping = isSleeping(p, cfg);
  return {
    day: p.date,
    energy: sleeping ? 45 : 72,
    mood: 55,
    activity: sleeping ? '睡觉' : '发呆',
    location: sleeping ? '床' : '屏幕底边',
    sleeping,
    sleepDebtMinutes: 0,
    agenda: cfg.agendaEnabled ? generateAgenda(p.date) : [],
    agendaClearedDay: '',
    lastConsolidateDay: '',
    lastDecayDay: '',
    lastMergeDay: '',
    lastReflectWeek: '',
    consolidateAttemptAt: '',
    reflectAttemptAt: '',
    consolidateTries: 0,
    consolidateTriesDay: '',
    reflectTries: 0,
    reflectTriesDay: '',
    surfacedThreads: {},
    surfacedMemories: {},
    surfacedReviews: {},
    lastEchoEventKey: '',
    lastEchoText: '',
    lastEchoId: '',
    musingDay: '',
    musingCount: 0,
    lastMusingAt: null,
    lastCognitionAt: '',
    lastThoughtKey: '',
    thoughtSeen: {},
    sentTexts: [],
    threadDay: {},
    intentions: [],
    lastCognitionContactAt: '',
    cognitionUnanswered: 0,
    cognitionAwaitingReply: false,
    lastCognitionContactText: '',
    pendingFollowupThreadId: '',
    pendingFollowupAt: '',
    followupReviewThreadId: '',
    followupReviewAt: '',
    updatedAt: now.toISOString(),
    restUntil: '',
    pendingTrigger: null,
    biliWatchReviews: [],
    workShares: [],
    triggerSeen: {},
    lastAgendaKey: '',
    lastSleeping: false,
    weather: null,
    lastWeatherAt: '',
    holidays: {},
    lastHolidayAt: '',
    proactiveDueAt: null,
    proactiveCount: 0,
    proactiveDay: p.date,
    lastProactiveAt: null,
    lastTalkAt: null,
    lastProactiveReason: null,
    lastProactiveDecision: null,
    lastScreenProbeAt: null,
    lastScreenProbeUserAt: null,
    lastHeartbeatAt: null,
  };
}

export function isSleeping(p: LocalParts, cfg: CompanionConfig): boolean {
  return inWindow(p.minutes, cfg.sleepStart, cfg.sleepEnd);
}

export function moodLabel(mood: number): string {
  if (mood >= 78) return '很好';
  if (mood >= 62) return '不错';
  if (mood >= 42) return '平静';
  if (mood >= 26) return '有点低落';
  return '很差';
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** 当前进行中的日程项（时间已过的最后一项）；没有则 null。 */
export function currentItem(agenda: AgendaItem[], minutes: number): AgendaItem | null {
  let found: AgendaItem | null = null;
  for (const item of agenda) {
    const m = hmToMinutes(item.time);
    if (m !== null && m <= minutes) found = item;
  }
  return found;
}

export function upcomingItem(agenda: AgendaItem[], minutes: number): AgendaItem | null {
  let best: AgendaItem | null = null;
  for (const item of agenda) {
    const m = hmToMinutes(item.time);
    if (m !== null && m > minutes && (best === null || m < (hmToMinutes(best.time) ?? 0))) best = item;
  }
  return best;
}

export interface AdvanceResult {
  state: CompanionState;
  /** 是否有值得落盘的变化（跨天、状态实质变化、日程重排）。 */
  changed: boolean;
}

/**
 * 按真实时间推进状态。原地改 state 并返回它；调用方负责落盘。
 * 自动节目单关闭后，同一天仍执行手工安排，跨天再清空。
 */
export function advance(state: CompanionState, now: Date, tz: string, cfg: CompanionConfig, latestInput: number | null = null): AdvanceResult {
  const p = localParts(now, tz);
  let changed = false;
  let dayChanged = false;

  if (state.day !== p.date) {
    state.day = p.date;
    state.proactiveCount = 0;
    state.proactiveDueAt = null;
    state.agendaClearedDay = '';
    state.agenda = cfg.agendaEnabled ? generateAgenda(p.date) : [];
    changed = true;
    dayChanged = true;
  } else if (!cfg.agendaEnabled && state.agenda.some(item => item.automatic)) {
    state.agenda = state.agenda.filter(item => !item.automatic);
    changed = true;
  } else if (cfg.agendaEnabled && state.agenda.length === 0 && state.agendaClearedDay !== p.date) {
    state.agenda = generateAgenda(p.date);
    changed = true;
  }

  const lastMs = Date.parse(state.updatedAt);
  if (!(state.sleepDebtMinutes >= 0) || !Number.isFinite(state.sleepDebtMinutes)) state.sleepDebtMinutes = 0;
  const restMs = recoverRest(state, now, tz, cfg, latestInput);
  if (restMs > 0) changed = true;
  const fromMs = Math.max(Number.isFinite(lastMs) ? lastMs : now.getTime(), now.getTime() - 12 * 3_600_000);
  const dt = clamp((now.getTime() - fromMs) / 3_600_000, 0, 12);
  const sleeping = isSleeping(p, cfg);
  let sleepHours = 0;

  if (dt > 0) {
    // 离线跨夜不能按“现在的睡/醒”一刀切：按 15 分钟一格分别累计睡眠与清醒时长。
    let awakeHours = 0;
    const step = 15 * 60_000;
    for (let t = fromMs; t < now.getTime(); t += step) {
      const end = Math.min(t + step, now.getTime());
      const slot = localParts(new Date(t), tz);
      if (isSleeping(slot, cfg)) sleepHours += (end - t) / 3_600_000;
      else awakeHours += (end - t) / 3_600_000;
    }
    const decay = Math.max(0, Number(cfg.energyDecayPerHour) || 0);
    state.energy = clamp(state.energy + 8 * sleepHours - decay * awakeHours + (8 + decay) * restMs / 3_600_000, 0, 100);
    // 心情缓慢回到基线 55，不因单个事件永久漂移。
    const moodStep = clamp((55 - state.mood) * 0.12 * dt, -4 * dt, 4 * dt);
    state.mood = clamp(state.mood + moodStep, 0, 100);
    changed = changed || dt >= 0.05;
  }
  if (dayChanged) {
    // 日奖励按清醒比例给，避免和离线睡眠回血叠加成 100。
    state.energy = clamp(state.energy + 22 * Math.max(0, 1 - sleepHours / 8), 0, 100);
    changed = true;
  }

  // 长夜恢复饱和时仍能感到疲倦，补觉后上限随之恢复，不在每次刷新时重复扣分。
  state.energy = Math.min(state.energy, 100 - Math.min(30, state.sleepDebtMinutes / 4));
  if (state.sleeping !== sleeping) {
    state.sleeping = sleeping;
    changed = true;
  }
  // 午间空闲可以主动补觉，手工节目单只接受明确的午睡。只从实际开始时记，不补算离线时间。
  const item = currentItem(state.agenda, p.minutes);
  const lastTalk = Math.max(latestInput ?? 0, state.sleepConversationEnd ?? 0, Date.parse(state.lastTalkAt ?? '') || 0);
  if (!sleeping && !state.restUntil && state.sleepDebtMinutes > 0 && state.lastRecoveryDay !== p.date && item
    && +now - lastTalk >= 10 * 60_000) {
    const lunch = item.automatic && state.sleepDebtMinutes >= 10 && p.minutes >= 12 * 60 + 45 && p.minutes < 13 * 60 + 30;
    const plannedNap = !item.automatic && /^(午睡|午休|打盹|补觉|小睡)$/.test(item.title)
      && p.minutes - (hmToMinutes(item.time) ?? 0) < 5;
    if (lunch || plannedNap) {
      const next = upcomingItem(state.agenda, p.minutes);
      const freeMinutes = next ? (hmToMinutes(next.time) ?? 1440) - p.minutes - (+now % 60_000) / 60_000 : 30;
      beginRest(state, now, freeMinutes);
      changed = true;
    }
  }
  const resting = now.getTime() < Date.parse(state.restUntil);
  if (!resting) {
    const activity = sleeping ? '睡觉' : item?.title ?? '发呆';
    const location = sleeping ? '床' : item?.place ?? '屏幕底边';
    if (state.activity !== activity || state.location !== location) {
      state.activity = activity;
      state.location = location;
      changed = true;
    }
    if (state.restUntil) {
      state.restUntil = '';
      delete state.restStartedAt;
      changed = true;
    }
  }
  state.updatedAt = now.toISOString();
  return { state, changed };
}

/** 节目单的一行，形如 `18:30 吃晚饭（饭桌）`。 */
export function agendaLine(item: AgendaItem): string {
  return `${item.time} ${item.title}（${item.place}）`;
}

export function agendaText(agenda: AgendaItem[], p: LocalParts): string {
  if (!agenda.length) return '今天还没有安排。';
  const cur = currentItem(agenda, p.minutes);
  const next = upcomingItem(agenda, p.minutes);
  const parts: string[] = [];
  if (cur) parts.push(`${agendaLine(cur)}（现在）`);
  if (next) parts.push(`${agendaLine(next)}（下一件）`);
  return parts.length ? parts.join(' → ') : `下一件：${agendaLine(agenda[0])}`;
}

/** 主动联系的默认下一次时刻：最小间隔 + 配置的抖动，避免机械钟点。 */
export function nextDueAt(from: Date, cfg: CompanionConfig, seed: number): string {
  const gap = Math.max(1, Number(cfg.proactiveMinGapMin) || 90);
  const spread = Math.max(0, Number(cfg.proactiveJitterMin) || 0);
  const jitter = spread > 0 ? Math.floor(rng(seed)() * spread) : 0;
  return new Date(from.getTime() + (gap + jitter) * 60_000).toISOString();
}

export function dueHm(dueAt: string | null, tz: string): string {
  if (!dueAt) return '未排';
  const d = new Date(dueAt);
  if (!Number.isFinite(d.getTime())) return '未排';
  return minutesToHm(localParts(d, tz).minutes);
}

/**
 * 陪伴上下文（每轮随事件投递的“此刻”）与它的语义指纹。
 * 指纹只认会改变模型判断的字段，忽略秒级时间与文件时间戳，
 * 否则每秒都在变，去重就失效、队列会被同样的文本灌满。
 */
import type { CompanionConfig } from './config.ts';
import type { JournalEntry, Profile } from './store.ts';
import { MAIN_KEY, profileText } from './store.ts';
import {
  agendaText, moodLabel, type CompanionState,
} from './state.ts';
import { formatLocal, localParts } from './time.ts';
import { sleepDebtHint } from './sleep-debt.ts';

export interface ContextInput {
  state: CompanionState;
  profile: Profile | undefined;
  profileKey: string;
  journal: JournalEntry[];
  cfg: CompanionConfig;
  tz: string;
  now: Date;
  memory?: {
    rules: string[]; person?: string; model?: string; working?: string; echo?: string;
    recent: string[]; stableModel?: string; followup?: string; conversationStats?: string;
  };
}

export function buildContextText(input: ContextInput): string {
  const { state, profile, tz, now } = input;
  const p = localParts(now, tz);
  const lines: string[] = ['【陪伴上下文】'];
  lines.push(`记录时间：${p.date} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')} ${p.weekday}`);
  lines.push(
    `状态：精力 ${Math.round(state.energy)}/100 · 心情 ${moodLabel(state.mood)} · 在${state.location} · 正在${state.activity}`,
  );
  const fatigue = sleepDebtHint(state.sleepDebtMinutes);
  if (fatigue) lines.push(`你自己的感受：${fatigue}不用主动提起，也别归咎于对方。`);
  if (state.agenda.length) lines.push(`今日：${agendaText(state.agenda, p)}`);
  const rel = profileText(profile, input.profileKey ?? MAIN_KEY);
  if (rel) lines.push(`关系：${rel}`);
  if (input.memory) {
    if (input.memory.rules.length) lines.push(`规则（必须遵守）：${input.memory.rules.join('；')}`);
    if (input.memory.model) lines.push(input.memory.model);
    else if (input.memory.person) lines.push(input.memory.person);
    const today = input.memory.working || input.memory.conversationStats;
    if (today) lines.push(`今天：${today}`);
    if (input.memory.echo) lines.push(`情绪回声（只是提示，不一定说）：${input.memory.echo}`);
    if (input.memory.followup) lines.push(`待复核话头（判断完成/取消/更新，不要重复追问）：${input.memory.followup}`);
    if (input.memory.recent.length) lines.push(`最近（按时间，可能跨天）：${input.memory.recent.map((n) => n.slice(0, 80)).join('；')}`);
  }
  if (input.journal.length) {
    lines.push(`最近日记：${input.journal.map((entry) => { const short = entry.text.length > 80 ? `${entry.text.slice(0, 80)}…` : entry.text; return `${formatLocal(entry.ts, tz)} ${entry.kind}：${short}`; }).join('；')}`);
  }
  return lines.join('\n');
}

export function contextSignature(input: ContextInput): string {
  const { state, profile, memory, tz, now } = input;
  const p = localParts(now, tz);
  // 只在跨过低精力、可做闲时活动、精力充沛这些已有的行为阈值时更新。
  const energyBand = state.energy < 25 ? 'low' : state.energy < 35 ? 'tired' : state.energy < 80 ? 'normal' : 'high';
  return JSON.stringify([
    p.date,
    energyBand,
    moodLabel(state.mood),
    state.sleeping,
    sleepDebtHint(state.sleepDebtMinutes),
    Date.parse(state.restUntil) > now.getTime(),
    agendaText(state.agenda, p),
    profileText(profile, input.profileKey),
    memory?.rules.slice().sort(),
    // 滚动摘要、派生近况、日记追记与渠道切换只影响下一份正文。
    memory?.stableModel || memory?.person,
    memory?.echo,
    memory?.followup,
  ]);
}

/** 主动消息正文：给模型看的一小段“为什么现在想开口”，不给用户看。 */
export function buildProactiveText(input: {
  state: CompanionState;
  reason: string;
  now: Date;
  tz: string;
  quiet: string;
  sinceTalk: string;
}): string {
  const p = localParts(input.now, input.tz);
  const lines = [
    '【想开口】',
    `现在：${p.date} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')} ${p.weekday}`,
    `你的状态：精力 ${Math.round(input.state.energy)}/100 · 心情 ${moodLabel(input.state.mood)} · 正在${input.state.activity}`,
    `离上一次说话：${input.sinceTalk}`,
    `想开口的由头：${input.reason}`,
    '这是你自己的念头，不是对方的请求。想说什么、要不要说，都由你决定；不想说就保持安静。',
  ];
  return lines.join('\n');
}

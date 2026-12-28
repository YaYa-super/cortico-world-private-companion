import type { GameKind } from './chess-thinking.ts';
import type { CallExperience } from './call.ts';
import { formatLocal } from './time.ts';

export type RoomKind = GameKind | 'call';
export type RoomMoment = { id: string; kind: RoomKind; at: number; summary: string };
const DAY = 86_400_000;
const games = { chess: '国际象棋', xiangqi: '中国象棋', gomoku: '五子棋' };

// 房间内只开本地、非破坏性的私人操作。群聊限制和工具自身的开关仍单独生效。
export function privateRoomTool(name: string, args: Record<string, unknown>): boolean {
  switch (name) {
    case 'companion_state':
      return (args.action ?? 'get') === 'get' || (args.action === 'update'
        && typeof args.mood === 'number' && Object.keys(args).every(k => k === 'action' || k === 'mood'));
    case 'companion_journal': return ['read','today','write'].includes(String(args.action ?? 'read'));
    case 'companion_recall': case 'companion_memory_read': case 'companion_memory_timeline': return true;
    case 'companion_remember': return ['fact','episode','thread'].includes(String(args.kind ?? 'fact'));
    case 'companion_memory': return (args.action ?? 'stats') === 'stats';
    default: return false;
  }
}

// 共同经历只保留裁判或通话服务可核实的事实。用户原话另走已有捕获开关，不在状态文件复制字幕。
export function callSummary(info: CallExperience, at: number): string {
  const minutes = Math.max(0, Math.floor((at - info.startedAt) / 60_000));
  return '和主人通话' + (minutes ? '约' + minutes + '分钟' : '不到一分钟')
    + '，对方说了' + info.turns + '次' + (info.camera ? '，期间分享过画面' : '') + '。';
}

export function recentMoments(rows: RoomMoment[] | undefined, at: number): RoomMoment[] {
  return Array.isArray(rows) ? rows.filter(m => m && (m.kind === 'call' || Object.hasOwn(games,m.kind))
    && typeof m.id === 'string' && typeof m.summary === 'string' && m.at <= at && at - m.at < DAY).slice(-6) : [];
}

export function momentsText(rows: RoomMoment[], tz: string): string {
  return rows.map(m => formatLocal(new Date(m.at).toISOString(),tz).slice(5,16) + ' ' + m.summary).join(' ');
}

/** 只给一次考虑的机会。不会自动拨号、开局，或把通话字幕带入联系理由。 */
export function invitationReason(moment: RoomMoment): string {
  return moment.kind === 'call'
    ? '想起和主人上次通话。想再聊时可以在私聊里先问他方不方便，不用直接拨号。'
    : '想起和主人下过的' + games[moment.kind] + '。想再玩时可以在私聊里问他要不要再来一局。';
}

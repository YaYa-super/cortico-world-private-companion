import type { ChessTables } from './chess.ts';
import type { GameKind } from './chess-thinking.ts';
import { assistantUndoIndex } from './chess-undo-index.ts';
import type { GomokuRoom } from './gomoku.ts';

type Board = ReturnType<ChessTables['snapshot']> | ReturnType<GomokuRoom['snapshot']>;
type Interaction = { active: boolean; text?: string; exited?: boolean; ended?: { id: string; summary: string } };
const names = { chess: '国际象棋', xiangqi: '中国象棋', gomoku: '五子棋' };

function summary(kind: GameKind, game: Board) {
  const result = game.winner === 'draw' ? '和棋' : game.winner === 'player' ? '主人获胜' : '我方获胜';
  const reason = game.reason === '认输' ? '主人认输' : game.reason;
  const assisted = game.moves.filter(move => move.by === 'computer').length;
  return '和主人下了一盘' + names[kind] + '，共' + game.moves.length + '手，' + result
    + (reason ? '（' + reason + '）' : '') + '。'
    + (game.hard ? '结束时为困难模式。' : '')
    + (assisted ? '我方有' + assisted + '手由电脑代下。' : '');
}

/** 比较同桌一次提交前后的独立快照。只认可已落盘的变化，结局由裁判给出，和谁触发这次提交无关。 */
export function gameInteraction(kind: GameKind, before: Board, after: Board,
  userAction?: Record<string, unknown>): Interaction {
  if (after.rev !== before.rev + 1
    || ('kind' in before ? before.kind : 'gomoku') !== kind
    || ('kind' in after ? after.kind : 'gomoku') !== kind) return { active: false };

  const action = userAction?.action;
  if (action === 'exit' && before.status === 'playing' && after.status === 'idle') {
    return { active: false, exited: true };
  }
  if (!after.id) return { active: false };
  // 开局（包括接受邀请）和悔棋都会换编号；旧局的聊天、胜负不能跨到新编号。
  if (before.id !== after.id) {
    const start = action === 'start' && before.status !== 'playing' && !after.moves.length;
    const undo = action === 'undo' && (userAction?.by === 'assistant'
      ? assistantUndoIndex(before) === after.moves.length
      : before.canUndo && before.moves.length > after.moves.length);
    return { active: after.status === 'playing' && (start || undo) };
  }

  if (action === 'chat' && before.status === after.status) {
    // 聊天只保留最近 40 条。满窗后即使连续说同一句，提交版本仍会增加。
    const last = after.chat.at(-1);
    if (last?.by === 'player' && last.text.trim()) return { active: true, text: last.text };
  }
  if (before.status !== 'playing') return { active: false };
  const moved = after.moves.length === before.moves.length + 1;
  const resigned = after.status === 'finished' && after.reason === '认输';
  const active = (action === 'move' && moved && after.moves.at(-1)?.by === 'player')
    || (action === 'resign' && resigned);
  if (after.status === 'finished' && after.winner && (moved || resigned)
    && after.moves.some(move => move.by === 'player')) {
    return { active, ended: { id: after.id, summary: summary(kind, after) } };
  }
  return { active };
}

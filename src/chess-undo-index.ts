/** 返回角色可以申请收回的那一手的下标。玩家已应手时一起撤回，不代电脑悔棋。 */
export function assistantUndoIndex(s: { status: string; turn: string | null; moves: readonly { by: string }[] }): number {
  if (s.status !== 'playing') return -1;
  const last = s.moves.length - 1;
  const index = s.turn === 'player' ? last
    : s.turn === 'assistant' && s.moves[last]?.by === 'player' ? last - 1 : -1;
  return s.moves[index]?.by === 'assistant' ? index : -1;
}

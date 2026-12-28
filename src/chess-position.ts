/** 两种象棋都用红/白方在下的固定坐标。只依赖本地规则库，模型不负责裁判。 */
import { Chess, type Move } from 'chess.js';
import { Chess as Xiangqi, type Move as XMove } from '@weshell/xiangqi.js';

export type Kind = 'chess' | 'xiangqi';
export type Colour = 'w' | 'b';
type Mark = { key: string; check: boolean };
export type Position = {
  kind: Kind;
  fen: string;
  history: Mark[];
  quiet: number;
  winner: Colour | 'draw' | null;
  reason: string;
};
type Candidate = { at: string; label: string; score: number; note: string };
type Engine = Chess | Xiangqi;
const engine = (kind: Kind, fen?: string): Engine => kind === 'chess' ? new Chess(fen) : new Xiangqi(fen);
const mark = (fen: string, check: boolean): Mark => ({ key: fen.split(' ').slice(0, 4).join(' '), check });
const label = (m: Move | XMove) => 'zh' in m ? m.zh : m.san;

export function initial(kind: Kind): Position {
  const fen = engine(kind).fen();
  return { kind, fen, history: [mark(fen, false)], quiet: 0, winner: null, reason: '' };
}

function repetitions(p: Position) {
  const key = p.history.at(-1)!.key;
  const hits: number[] = [];
  for (let i = p.history.length - 1; i >= 0 && hits.length < 3; i -= 2) {
    if (key === p.history[i].key) hits.push(i);
  }
  return hits;
}

// 休闲规则：国际象棋的可申和条件自动生效。中国象棋区分单方长将，其他三次重复按和棋。
function adjudicate(p: Position, game: Engine) {
  const defending = game.turn();
  if (game.isCheckmate()) {
    p.winner = defending === 'w' ? 'b' : 'w';
    p.reason = game.isCheck() ? '将死' : '困毙';
    return;
  }
  const material = p.kind === 'chess' ? game.isInsufficientMaterial() : !/[rcnp]/i.test(p.fen.split(' ')[0]);
  const hits = repetitions(p);
  if (game.isStalemate()) p.reason = '逼和';
  else if (material) p.reason = '子力不足';
  else if (hits.length === 3) {
    if (p.kind === 'xiangqi') {
      const checking = { w: true, b: true };
      for (let i = hits[2] + 1; i <= hits[0]; i++) {
        if (!p.history[i].check) checking[i % 2 ? 'w' : 'b'] = false;
      }
      if (checking.w !== checking.b) {
        p.reason = (checking.w ? '红' : '黑') + '方长将判负';
        p.winner = checking.w ? 'b' : 'w';
        return;
      }
    }
    p.reason = '三次重复局面';
  } else if (p.kind === 'chess' && game.isDrawByFiftyMoves()) p.reason = '五十回合未吃子且未动兵';
  else if (p.kind === 'xiangqi' && p.quiet >= 120) p.reason = '六十回合无吃子';
  if (p.reason) p.winner = 'draw';
}

function after(p: Position, game: Engine, move: Move | XMove) {
  const fen = game.fen();
  const next: Position = {
    ...p, fen, history: [...p.history, mark(fen, game.isCheck())],
    quiet: move.captured ? 0 : p.quiet + 1,
  };
  adjudicate(next, game);
  return next;
}

/** 存档只信逐手的原始坐标。恢复、悔棋与实际落子使用同一套合法性及终局判定。 */
export function advance(p: Position, at: string) {
  if (p.winner || !/^[a-i]\d[a-i]\d[qrbn]?$/.test(at)) throw new Error('棋局已结束或坐标无效');
  const game = engine(p.kind, p.fen);
  const request = { from: at.slice(0, 2), to: at.slice(2, 4), promotion: at[4] };
  const move = game.move(request);
  if (move.lan !== at) throw new Error('走法与坐标不一致');
  return { position: after(p, game, move), label: label(move), captured: move.captured };
}

const values: Record<string,number> = { k: 0, q: 900, r: 500, b: 330, n: 320, p: 100 };
const xiangValues: Record<string,number> = { k: 0, r: 900, c: 450, n: 400, b: 200, a: 200, p: 100 };
const mate = (m: Move | XMove) => 'san' in m ? m.san.endsWith('#') : m.isCheckmate;

// 给角色选项，不替它落子。尝试对手的应手，避免只看吃子收益而把后或车白送。
function evaluate(p: Position, move: Move | XMove): Candidate {
  const { kind } = p;
  const xq = kind === 'xiangqi';
  const value = xq ? xiangValues : values;
  const pick = { at: move.lan, label: label(move), score: 0, note: '' };
  const reply = engine(kind, move.after);
  const next = after(p, reply, move);
  if (next.winner) {
    pick.score = next.winner === 'draw' ? 0 : next.winner === move.color ? 100000 : -100000;
    pick.note = next.reason;
    return pick;
  }
  const promotion = 'promotion' in move ? move.promotion : undefined;
  const gain = (move.captured ? value[move.captured] : 0) + (promotion ? value[promotion] - value.p : 0);
  let risk = 0;
  for (const counter of reply.moves({ verbose: true })) {
    if (mate(counter)) { risk = 50000; break; }
    let loss = 0;
    if (counter.captured) {
      loss += value[counter.captured];
      if (counter.piece !== 'k' && loss > risk) {
        const defended = 'san' in counter
          ? new Chess(counter.after).isAttacked(counter.to, move.color)
          : new Xiangqi(counter.after).isAttacked(counter.to, move.color);
        if (defended) loss -= value[counter.piece] * 0.85;
      }
    }
    if ('promotion' in counter && counter.promotion) loss += value[counter.promotion] - value.p;
    risk = Math.max(risk, loss);
  }
  const central = (sq: string) => Math.abs(sq.charCodeAt(0) - (xq ? 101 : 100.5)) + Math.abs(Number(sq[1]) - 4.5);
  const development = central(move.from) - central(move.to);
  const castle = 'san' in move && move.san.startsWith('O-O');
  const check = reply.isCheck();
  pick.score = gain - risk + (castle ? 30 : 0) + (check ? 18 : 0)
    + (move.piece === 'k' ? -10 : development * (move.piece === 'n' ? 4 : 2));
  pick.note = castle ? '易位' : promotion ? '升变' : check ? '将军'
    : gain > risk ? '吃子' : gain ? '交换' : development > 0 ? '向中心' : '调动';
  return pick;
}

/** 完整可视盘面与合法着法均从一个 FEN 生成。只有角色行棋时才计算建议，每个局面只计算一次。 */
export function inspect(p: Position, rank: boolean) {
  const game = engine(p.kind, p.fen);
  const board: Record<string,string> = {};
  for (const row of game.board()) for (const piece of row) {
    if (piece) board[piece.square] = piece.color === 'w' ? piece.type.toUpperCase() : piece.type;
  }
  const moves = p.winner ? [] : game.moves({ verbose: true });
  const ranked = rank ? moves.map(m => evaluate(p, m)).sort((a,b) => b.score - a.score) : [];
  const legal = rank ? ranked.map(c => c.at) : moves.map(m => m.lan);
  const tips = ranked.slice(0, 3).map((m,i) =>
    '#' + (i+1) + ' ' + m.at + '（' + m.label + '，' + m.note + '）').join('、');
  const [, , castle, ep, half] = p.fen.split(' ');
  const rights = p.kind === 'chess'
    ? '易位权 ' + castle + '（KQ白短长，kq黑短长），吃过路兵目标 ' + ep + '，无兵步或吃子 ' + half + '/100 步'
    : '无吃子 ' + p.quiet + '/120 步';
  return { board, legal, tips, check: game.isCheck(), rights: rights + '，同局面第 ' + repetitions(p).length + ' 次' };
}

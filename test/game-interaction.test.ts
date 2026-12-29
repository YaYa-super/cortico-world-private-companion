import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { ChessTables } from '../src/chess.ts';
import type { GameKind } from '../src/chess-thinking.ts';
import { gameInteraction } from '../src/game-interaction.ts';
import { GomokuRoom } from '../src/gomoku.ts';

function setup(t: TestContext, kind: GameKind) {
  const dir = mkdtempSync(join(tmpdir(), 'companion-game-interaction-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const chess = new ChessTables(dir), gomoku = new GomokuRoom(dir);
  const room = kind === 'gomoku' ? gomoku : chess;
  const snapshot = () => kind === 'gomoku' ? gomoku.snapshot() : chess.snapshot(kind);
  const ui = (action: string, extra = {}) => {
    const before = snapshot();
    const input = { action, gameId: before.id, rev: before.rev, kind, ...extra };
    const after = room.invoke(kind === 'gomoku' ? 'gomoku' : 'chess', [input]);
    return gameInteraction(kind, before, after ?? snapshot(), input);
  };
  const bot = (action: string, extra = {}) => {
    const before = snapshot();
    room.assistant({ action, gameId: before.id, kind, ply: before.moves.length, ...extra });
    return gameInteraction(kind, before, snapshot());
  };
  const move = (at: string) => (snapshot().turn === 'player' ? ui : bot)('move', { at });
  return { ui, bot, snapshot, move };
}

const quiet = { active: false };
const human = { active: true };

test('角色先手后玩家同意角色撤回开局一手，也算真人互动', t => {
  const { ui, bot, snapshot } = setup(t, 'gomoku');
  ui('start', { first: 'assistant' });
  assert.deepEqual(bot('move', { at: 'G4' }), quiet);
  assert.equal(snapshot().canUndo, false);
  assert.deepEqual(ui('undo', { by:'assistant' }), human);
});

test('五子棋邀请、开局、手动落子和悔棋分别判断，读盘和重复检查不算真人', t => {
  const { ui, bot, snapshot } = setup(t, 'gomoku');
  assert.deepEqual(bot('invite', { text: '下盘棋？' }), quiet);
  assert.deepEqual(ui('start', { first: 'player' }), human);
  assert.deepEqual(ui('get'), quiet);
  assert.deepEqual(ui('move', { at: 'H8', text: '不属于棋局聊天' }), human);
  assert.deepEqual(ui('ask'), quiet);
  assert.deepEqual(ui('difficulty', { hard: true }), quiet);
  assert.deepEqual(bot('move', { at: 'H8' }), quiet);
  assert.deepEqual(bot('move', { at: 'A1', text: '轮到你了' }), quiet);
  assert.deepEqual(ui('undo'), human);
  const now = snapshot();
  assert.deepEqual(gameInteraction('gomoku', now, now, { action: 'start' }), quiet);
  assert.deepEqual(ui('exit'), { active: false, exited: true });
});

test('聊天取实际保存文字，聊天窗口已满时重复同一条也可识别，鱼鱼消息不算真人', t => {
  const { ui, bot, snapshot } = setup(t, 'xiangqi');
  ui('start', { first: 'player' });
  for (let i = 0; i < 41; i++) {
    assert.deepEqual(ui('chat', { text: '  等我一下  ' }), { active: true, text: '等我一下' });
  }
  assert.equal(snapshot().chat.length, 40);
  assert.deepEqual(ui('chat', { text: '想'.repeat(300) }), { active: true, text: '想'.repeat(240) });
  assert.throws(() => ui('chat', { text: ' ' }));
  assert.deepEqual(bot('chat', { text: '慢慢来' }), quiet);
  assert.deepEqual(ui('resign'), human); // 没有落过一手，不能编造一盘共同经历。
});

test('五子棋玩家最后一手获胜，仅终局转变产出经历，聊结果与退出不重复', t => {
  const { ui, bot, snapshot, move } = setup(t, 'gomoku');
  ui('start', { first: 'player', hard: true });
  for (const at of 'A1 A2 B1 B2 C1 C2 D1 D2'.split(' ')) assert.equal(move(at).ended, undefined);
  const end = move('E1');
  assert.equal(end.active, true);
  assert.equal(end.ended?.id, snapshot().id);
  assert.match(end.ended!.summary, /五子棋.*9手.*主人获胜.*五连.*困难模式/);
  assert.deepEqual(bot('chat', { text: '你赢啦' }), quiet);
  assert.deepEqual(ui('chat', { text: '再来' }), { active: true, text: '再来' });
  assert.deepEqual(ui('exit'), quiet);
});

for (const computer of [false, true]) {
  test('国际象棋' + (computer ? '电脑代下' : '鱼鱼') + '最后一手将死，有经历但不冒充真人', t => {
    const { ui, bot, move } = setup(t, 'chess');
    ui('start', { first: 'player' });
    for (const at of ['f2f3','e7e5','g2g4']) move(at);
    const end = computer ? ui('computer') : bot('move', { at: 'd8h4' });
    assert.equal(end.active, false);
    assert.match(end.ended!.summary, /国际象棋.*4手.*我方获胜.*将死/);
    assert.equal(end.ended!.summary.includes('1手由电脑代下'), computer);
    assert.deepEqual(ui('undo'), human);
    const next = ui('resign');
    assert.equal(next.active, true);
    assert.notEqual(next.ended?.id, end.ended?.id);
    assert.match(next.ended!.summary, /国际象棋.*2手.*我方获胜.*主人认输/);
  });
}

test('中国象棋三次重复局面为和棋，不猜最后落子方获胜', t => {
  const { ui, move, snapshot } = setup(t, 'xiangqi');
  ui('start', { first: 'assistant' });
  for (const at of 'b0c2 b9c7 c2b0 c7b9 b0c2 b9c7 c2b0'.split(' ')) move(at);
  const before = snapshot();
  const end = move('c7b9');
  assert.equal(end.active, true);
  assert.match(end.ended!.summary, /中国象棋.*8手.*和棋.*三次重复局面/);
  assert.deepEqual(gameInteraction('chess', before, snapshot(), { action: 'move' }), quiet);
});

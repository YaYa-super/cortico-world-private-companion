import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { Chess as Xiangqi } from '@weshell/xiangqi.js';
import { ChessRoom, ChessTables } from '../src/chess.ts';
import { initial, advance, inspect, type Kind } from '../src/chess-position.ts';

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'companion-chess-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const room = new ChessRoom(dir);
  const state = () => room.snapshot();
  const ui = (action: string, extra = {}) => room.invoke('chess', [{ action, rev: state().rev, gameId: state().id, ...extra }])!;
  const bot = (action: string, extra = {}) => room.assistant({ action, gameId: state().id, ply: state().moves.length, ...extra });
  const start = (kind: Kind = 'chess', first = 'player') => ui('start', { first, kind });
  function play(line: string) {
    for (const at of line.split(' ')) {
      if (state().turn === 'player') ui('move', { at });
      else bot('move', { at });
      assert.equal(state().moves.at(-1)?.at, at);
    }
    return state();
  }
  return { room, state, ui, bot, start, play, dir };
}

function onTable(tables: ChessTables, kind: Kind, action: string, extra = {}) {
  const { id, rev } = tables.snapshot(kind);
  return tables.invoke('chess',[{ kind, action, gameId:id, rev, ...extra }])!;
}

for (const kind of ['chess','xiangqi'] as const) {
  test(kind+' 同意角色悔棋后重建原盘面，不能替电脑申请', t => {
    const { room, ui, bot, state, dir } = setup(t);
    ui('start',{ kind, first:'player', hard:true });
    const undo = () => ui('undo',{ by:'assistant' });
    const initial = ui('move',{ at:kind==='chess' ? 'e2e4' : 'b2e2' });
    assert.throws(undo,/不能撤回/);
    bot('move',{ at:initial.legal[0], text:'我走这里' });
    ui('move',{ at:state().legal[0] });
    const before = ui('chat',{ text:'我跟上了' });
    const after = undo();
    assert.equal(after.turn,'assistant');
    assert.equal(after.hard,true);
    assert.notEqual(after.id,before.id);
    assert.deepEqual(after.moves,initial.moves);
    assert.deepEqual(after.board,initial.board);
    assert.deepEqual(after.legal,initial.legal);
    assert.deepEqual(after.chat.map(c=>c.ply),[-1,-1]);
    assert.deepEqual(new ChessRoom(dir).snapshot(),after);
    assert.equal(room.takePrompt(),null);
    assert.match(bot('move',{gameId:before.id,at:'#1'}),/未执行/);
    ui('computer');
    assert.throws(undo,/不能撤回/);
    const reply=ui('move',{ at:state().legal[0] });
    assert.throws(undo,/不能撤回/);
    assert.deepEqual(state(),reply);
  });

  test(kind+' 轮到玩家时同意角色悔棋只退角色刚走的一手，包含角色先手开局', t => {
    const { room, ui, bot, state, dir } = setup(t);
    for (const first of ['assistant','player']) {
      ui('start',{ kind, first });
      if (first==='player') ui('move',{ at:kind==='chess' ? 'e2e4' : 'b2e2' });
      const before=state();
      bot('move',{ at:'#1', text:'我走这里' });
      ui('chat',{ text:'想悔棋吗' });
      assert.equal(state().turn,'player');
      assert.doesNotMatch(room.takePrompt()!,/只能 chat/);
      assert.doesNotMatch(bot('get'),/只能 chat/);
      if (first==='assistant') assert.throws(()=>ui('undo'),/暂无/);
      const after=ui('undo',{ by:'assistant' });
      assert.equal(after.turn,'assistant');
      assert.notEqual(after.id,before.id);
      assert.deepEqual(after.moves,before.moves);
      assert.deepEqual(after.board,before.board);
      assert.deepEqual(after.legal,before.legal);
      assert.deepEqual(after.chat.map(c=>c.ply),[-1,-1]);
      assert.deepEqual(new ChessRoom(dir).snapshot(),after);
      ui('exit');
    }
  });

  test(kind+' 难度按盘切换并持久化，续接提示只读且参数可直接落子', t => {
    const { dir } = setup(t);
    const tables = new ChessTables(dir);
    const ui = (action:string, data={}) => onTable(tables,kind,action,data);
    assert.equal(tables.movePrompt(kind),null);
    assert.throws(()=>ui('difficulty',{ hard:true }),/没有进行/);
    assert.throws(()=>ui('start',{ first:'player',hard:'true' }),/布尔/);
    const start = ui('start',{ first:'player',hard:true });
    assert.equal(start.hard,true);
    assert.equal(tables.snapshot(kind==='chess'?'xiangqi':'chess').hard,false);
    assert.equal(ui('difficulty',{ hard:false }).hard,false);
    assert.equal(tables.takePrompt(),null);
    assert.equal(tables.movePrompt(),null);
    const played = ui('move',{ at:kind==='chess'?'e2e4':'b2e2' });
    assert.throws(()=>ui('difficulty',{ hard:true, rev:start.rev }),/已更新/);
    assert.throws(()=>ui('difficulty',{ hard:true, gameId:'expired' }),/已更新/);
    for (const hard of [undefined,null,0,'false']) assert.throws(()=>ui('difficulty',{hard}),/布尔/);
    assert.deepEqual(tables.snapshot(kind),played);
    const harder = ui('difficulty',{ hard:true });
    assert.match(tables.takePrompt()!,/困难模式/);
    assert.equal(harder.id,played.id);
    assert.equal(harder.rev,played.rev+1);
    assert.deepEqual(harder.moves,played.moves);
    const normal = ui('difficulty',{ hard:false });
    const recovery = tables.movePrompt(kind)!;
    assert.equal(tables.movePrompt(),recovery);
    assert.deepEqual(tables.snapshot(kind),normal);
    assert.match(tables.takePrompt()!,/普通模式/);
    assert.equal(tables.takePrompt(),null);
    assert.equal(new ChessTables(dir).movePrompt(kind),recovery);
    for (const [i,at] of normal.legal.slice(0,3).entries()) assert.ok(recovery.includes('#'+(i+1)+' '+at));
    const example = JSON.parse(recovery.match(/\{"action":"move"[^}]+\}/)![0]);
    assert.deepEqual(example,{action:'move',gameId:normal.id,ply:1,at:'#1'});
    ui('difficulty',{ hard:true });
    const again = new ChessTables(dir);
    assert.match(again.movePrompt(kind)!,/困难模式/);
    assert.equal(again.takePrompt(),null);
    again.assistant({ ...example,text:'  \t' });
    assert.equal(again.movePrompt(kind),null);
    assert.equal(again.snapshot(kind).moves.at(-1)?.at,normal.legal[0]);
    assert.equal(again.snapshot(kind).moves.at(-1)?.by,'assistant');
    assert.equal(again.snapshot(kind).chat.length,0);
    again.assistant(example);
    assert.equal(again.snapshot(kind).moves.length,2);
    const undone = onTable(again,kind,'undo');
    assert.equal(undone.hard,true);
    assert.deepEqual(new ChessTables(dir).snapshot(kind),undone);
    onTable(again,kind,'resign');
    assert.equal(again.movePrompt(kind),null);
    assert.throws(()=>onTable(again,kind,'difficulty',{ hard:false }),/没有进行/);
    assert.equal(onTable(again,kind,'start',{ first:'assistant' }).hard,false);
  });
}

test('旧棋局缺省普通难度，另一桌轮到玩家时默认续接仍指向待走的一盘', t => {
  const { dir, start } = setup(t);
  const s = start('xiangqi','assistant');
  const file = join(dir,'chess.json');
  const raw = JSON.parse(readFileSync(file,'utf8'));
  delete raw.hard;
  writeFileSync(file,JSON.stringify(raw));
  const tables = new ChessTables(dir);
  assert.equal(tables.snapshot('xiangqi').hard,false);
  onTable(tables,'chess','start',{ first:'player',hard:true });
  assert.equal(tables.movePrompt('chess'),null);
  assert.equal(tables.movePrompt(),tables.movePrompt('xiangqi'));
  assert.ok(tables.movePrompt()?.includes(s.id));
  assert.match(tables.movePrompt()!,/普通模式/);
  assert.equal(tables.snapshot().kind,'chess');
});

test('双棋桌切换只读不抢回合，按编号应手，重新打开仍各自续局', t => {
  const { dir } = setup(t);
  const tables = new ChessTables(dir);
  assert.equal(tables.active(),false);
  assert.equal(tables.snapshot('xiangqi').kind,'xiangqi');
  onTable(tables,'chess','start',{ first:'player' });
  const west = onTable(tables,'chess','move',{ at:'e2e4' });
  const east = onTable(tables,'xiangqi','start',{ first:'assistant' });
  assert.equal(tables.active(),true);
  assert.equal(tables.lastActivityAt(),east.updatedAt);
  assert.deepEqual(tables.invoke('chess',[{ action:'get',kind:'chess' }]),west);
  assert.equal(tables.invoke('chess',[{ action:'get',kind:'chess',rev:west.rev }]),null);
  assert.match(tables.assistant({ action:'get',gameId:west.id }),/国际象棋/);
  assert.equal(tables.snapshot().id,east.id);
  assert.match(tables.assistant({ action:'get' }),/中国象棋.*轮到你/);
  assert.ok(tables.takePrompt()?.includes(east.id));
  assert.equal(tables.takePrompt(),null);
  assert.match(tables.assistant({ action:'move',gameId:east.id,ply:0,at:'b2e2' }),/轮到玩家/);
  const moved = tables.snapshot('xiangqi');
  assert.equal(tables.snapshot().id,east.id);
  assert.match(tables.assistant({ action:'get' }),/国际象棋.*轮到你/);
  assert.match(tables.assistant({ action:'get',kind:'xiangqi' }),/中国象棋.*轮到玩家/);
  const again = new ChessTables(dir);
  assert.deepEqual(again.snapshot(),moved);
  assert.deepEqual(again.snapshot('chess'),west);
  assert.match(again.assistant({ action:'move',gameId:west.id,ply:1,at:'e7e5' }),/国际象棋/);
  const chat = again.invoke('chess',[{ action:'chat',gameId:moved.id,rev:moved.rev,text:'这边下炮' }])!;
  assert.equal(chat.kind,'xiangqi');
  assert.equal(chat.chat.at(-1)?.text,'这边下炮');
  assert.equal(again.snapshot('chess').chat.length,0);
  assert.equal(again.snapshot('chess').moves.length,2);
  assert.ok(again.takePrompt()?.includes(east.id));
});

for (const kind of ['chess','xiangqi'] as const) {
  test('原单盘 '+kind+' 直接续局，另一盘的邀请、开局和退出不会改写旧文件', t => {
    const { dir, start, ui } = setup(t);
    const other = kind==='chess' ? 'xiangqi' : 'chess';
    start(kind);
    const before = ui('move',{ at:kind==='chess' ? 'e2e4' : 'b2e2' });
    const file = join(dir,'chess.json');
    const raw = readFileSync(file,'utf8');
    const tables = new ChessTables(dir);
    assert.deepEqual(tables.snapshot(),before);
    assert.equal(tables.snapshot(other).kind,other);
    assert.equal(tables.snapshot(other).status,'idle');
    assert.match(tables.assistant({ action:'invite',kind:other,text:'再开一盘？' }),/已发出邀请/);
    const invite = tables.invoke('chess',[{ action:'get' }])!;
    assert.equal(invite.kind,other);
    assert.equal(invite.status,'invited');
    const fresh = new ChessTables(dir);
    const opened = onTable(fresh,other,'start',{ first:'player' });
    assert.equal(opened.chat[0].text,'再开一盘？');
    assert.equal(opened.moves.length,0);
    assert.equal(fresh.snapshot(kind).moves.length,1);
    const idle = onTable(fresh,other,'exit');
    assert.equal(fresh.takePrompt(),null);
    assert.equal(fresh.active(),true);
    assert.equal(fresh.lastActivityAt(),before.updatedAt);
    assert.equal(readFileSync(file,'utf8'),raw);
    const resumed = new ChessTables(dir);
    assert.deepEqual(resumed.snapshot(),before);
    assert.deepEqual(resumed.snapshot(other),idle);
    assert.equal(resumed.snapshot(other).kind,other);
    onTable(resumed,kind,'exit');
    assert.equal(resumed.active(),false);
  });
}

test('同修订号也不能跨盘操作，悔棋或退出后拒绝旧界面和旧回复', t => {
  const { dir } = setup(t);
  const tables = new ChessTables(dir);
  onTable(tables,'chess','start',{ first:'player' });
  const west = onTable(tables,'chess','move',{ at:'e2e4' });
  onTable(tables,'xiangqi','start',{ first:'player' });
  const east = onTable(tables,'xiangqi','move',{ at:'b2e2' });
  assert.equal(west.rev,east.rev);
  assert.throws(()=>onTable(tables,'xiangqi','exit',{ gameId:west.id }),/已更新/);
  assert.match(tables.assistant({ action:'move',kind:'chess',gameId:east.id,ply:1,at:'#1' }),/未执行/);
  assert.deepEqual(tables.snapshot('chess'),west);
  assert.deepEqual(tables.snapshot('xiangqi'),east);
  const stale = new ChessTables(dir);
  onTable(tables,'chess','undo');
  const replay = onTable(tables,'chess','move',{ at:'d2d4' });
  assert.match(tables.assistant({ action:'move',gameId:west.id,ply:1,at:'#1' }),/未执行/);
  assert.deepEqual(tables.snapshot('chess'),replay);
  onTable(tables,'xiangqi','exit');
  assert.throws(()=>tables.invoke('chess',[{ action:'chat',gameId:east.id,rev:east.rev,text:'过期消息' }]),/已更新/);
  assert.match(tables.assistant({ action:'chat',gameId:east.id,text:'在吗' }),/未执行/);
  assert.match(tables.assistant({ action:'get',gameId:east.id }),/未执行/);
  assert.match(stale.assistant({ action:'invite',gameId:east.id,kind:'xiangqi' }),/未执行/);
  assert.deepEqual(new ChessTables(dir).snapshot('chess'),replay);
  assert.equal(new ChessTables(dir).snapshot('xiangqi').status,'idle');
});

test('等待玩家接邀请，双方固定执色，聊天不能替代落子或更改编号', t => {
  const { room, state, ui, bot, start } = setup(t);
  assert.match(bot('invite', { kind:'xiangqi', text:'下盘象棋？' }), /中国象棋/);
  assert.ok(room.active());
  assert.equal(state().status, 'invited');
  assert.match(bot('invite', { kind:'chess' }), /已有棋局/);
  const s = start('xiangqi','assistant');
  assert.equal(s.board.e0, 'K');
  assert.equal(s.board.e9, 'k');
  assert.equal(s.legal.length, 44);
  assert.equal(s.chat[0].text, '下盘象棋？');
  assert.equal(ui('get'), null);
  const text = room.takePrompt()!;
  assert.match(text, /你执红，玩家执黑/);
  assert.match(text, /全部合法走法/);
  assert.ok(text.includes('#1:' + s.legal[0]));
  assert.equal(room.takePrompt(), null);
  assert.throws(() => ui('move',{at:'h2e2'}),/轮到/);
  assert.throws(() => ui('start',{kind:'chess',first:'player'}),/当前棋局/);
  assert.match(bot('move',{at:'f9d9'}),/不合法.*\n.*中国象棋[\s\S]*#1:/);
  assert.match(bot('move',{at:'#1',kind:'chess'}),/类型不符/);
  assert.match(bot('move',{at:'#1',ply:7}),/ply/);
  assert.deepEqual(s,state());
  const reply = bot('move',{at:'#1',text:'上马！'});
  assert.match(reply,/轮到玩家/);
  assert.equal(state().moves[0].at,s.legal[0]);
  assert.equal(state().chat.at(-1)?.text,'上马！');
  assert.equal(state().canUndo,false);
  assert.throws(() => ui('undo'),/暂无/);
  assert.throws(() => ui('move',{at:state().legal[0],rev:s.rev}),/已更新/);
  ui('chat',{text:'我走左边'});
  assert.match(room.takePrompt()!, /先用 get/);
  assert.match(bot('get'),/我走左边/);
  bot('chat',{text:'那我等你'});
  assert.equal(state().moves.length,1);
  assert.equal(state().chat.at(-1)?.text,'那我等你');
  const offline = ui('exit');
  assert.equal(offline.status,'idle');
  assert.equal(room.active(),false);
  assert.match(bot('move',{gameId:s.id,at:'#2'}),/未执行/);
});

test('国际象棋将军应对、速杀、悔棋、过期话轮和认输',t=>{
  const { room, start, play, state, ui, bot, dir } = setup(t);
  const initial = start();
  assert.equal(initial.legal.length,20);
  play('f2f3 e7e5 g2g4');
  assert.equal(state().legal[0],'d8h4');
  assert.match(room.takePrompt()!,/将死/);
  const over = ui('computer');
  assert.equal(over.status,'finished');
  assert.equal(over.winner,'assistant');
  assert.equal(over.reason,'将死');
  assert.equal(over.moves[3].by,'computer');
  assert.deepEqual(over.legal,[]);
  assert.equal(over.check,true);
  assert.equal(room.active(),false);
  assert.deepEqual(new ChessRoom(dir).snapshot(), over);
  assert.throws(()=>ui('move',{at:'a2a3'}));
  const after = ui('undo');
  assert.equal(after.moves.length,2);
  assert.notEqual(after.id,initial.id);
  assert.equal(after.turn,'player');
  play('g2g3');
  const before = state();
  assert.match(bot('move',{gameId:initial.id,at:'#1'}),/未执行/);
  assert.deepEqual(state(),before);
  const out = ui('resign');
  assert.equal(out.reason,'认输');
  assert.equal(out.canUndo,false);
  assert.equal(out.turn,null);
  assert.deepEqual(new ChessRoom(dir).snapshot(),out);
  assert.equal(start('xiangqi').kind,'xiangqi');
});

test('王车易位权、吃过路兵、升变都从持久棋谱重建',t=>{
  const { room, start, play, state, ui, bot, dir } = setup(t);
  start();
  play('g1f3 g8f6 e2e4 e7e5 f1c4 f8c5');
  assert.ok(state().legal.includes('e1g1'));
  const castled = play('e1g1');
  assert.equal(castled.board.g1,'K');
  assert.equal(castled.board.f1,'R');
  assert.match(room.takePrompt()!,/易位权 kq/);
  const again = new ChessRoom(dir);
  assert.deepEqual(again.snapshot(),castled);
  assert.match(again.assistant({action:'get'}),/e8g8/);
  ui('exit');
  start('chess','assistant');
  play('e2e4 a7a6 e4e5 d7d5');
  assert.match(room.takePrompt()!,/吃过路兵目标 d6/);
  assert.ok(new ChessRoom(dir).snapshot().legal.includes('e5d6'));
  play('e5d6');
  assert.match(bot('get'),/e5d6.*吃掉玩家的兵/);
  assert.equal(state().board.d6,'P');
  assert.equal(state().board.d5,undefined);
  ui('exit');
  start('chess','assistant');
  play('a2a4 h7h5 a4a5 h5h4 a5a6 h4h3 a6b7 h3g2');
  assert.deepEqual(state().legal.filter(m=>m.startsWith('b7a8')).sort(),['b7a8b','b7a8n','b7a8q','b7a8r']);
  assert.match(bot('move',{at:'b7a8'}),/不合法/);
  play('b7a8n');
  assert.equal(state().board.a8,'N');
  assert.deepEqual(new ChessRoom(dir).snapshot(),state());
});

test('象棋蹩马腿、塞象眼、过河、将帅照面、困毙和将死',()=>{
  const position=initial('xiangqi');
  const puzzle=(fen:string)=>({...position,fen:fen+' w - - 0 1'});
  const opening=inspect(position,false);
  assert.ok(opening.legal.includes('h2h9')); // 隔一炮架吃马
  assert.ok(!opening.legal.includes('h2h7'));
  assert.ok(!opening.legal.includes('a3b3'));
  assert.ok(opening.legal.includes('c0e2'));
  const blocked=inspect(puzzle('4k4/9/9/9/4P4/9/9/9/1C1R5/1NB1K4'),false);
  assert.ok(!blocked.legal.includes('b0c2'));
  assert.ok(!blocked.legal.includes('c0e2'));
  assert.ok(!blocked.legal.includes('e5d5')); // 兵虽过河，走开后两将照面
  const free=inspect(puzzle('4k4/9/9/9/3P5/9/9/9/9/3K5'),false);
  assert.ok(free.legal.includes('d5e5'));
  assert.ok(!free.legal.includes('d5d4'));
  const trap=puzzle('4k4/9/3R1R3/9/9/9/9/9/9/3K5');
  for(const [at,reason] of [['d7d8','困毙'],['d7e7','将死']]) {
    const end=advance(trap,at).position;
    assert.equal(end.winner,'w');
    assert.equal(end.reason,reason);
  }
});

test('象棋长将判负，无吃子达六十回合与国际象棋五十回合规则分开判断',()=>{
  let p=initial('xiangqi');
  p.fen='4k4/9/3R5/9/9/9/9/9/9/5K3 w - - 0 1';
  p.history[0].key=p.fen.split(' ').slice(0,4).join(' ');
  for(const at of 'd7e7 e9d9 e7d7 d9e9 d7e7 e9d9 e7d7 d9e9'.split(' ')) {
    p=advance(p,at).position;
  }
  assert.equal(p.winner,'b');
  assert.equal(p.reason,'红方长将判负');
  const xq={...initial('xiangqi'),quiet:119};
  assert.equal(advance(xq,'h0g2').position.winner,'draw');
  assert.equal(advance(xq,'h2h9').position.winner,null);
  const chess=initial('chess');
  chess.fen=chess.fen.replace(' 0 1',' 99 50');
  assert.equal(advance(chess,'g1f3').position.winner,'draw');
  assert.equal(advance(chess,'a2a3').position.winner,null);
});

test('重载保留重复计数，三次重复自动和棋，终局允许悔棋',t=>{
  const { ui,start,play,dir }=setup(t);
  for(const [kind,line] of [['chess','g1f3 g8f6 f3g1 f6g8'],['xiangqi','b0c2 b9c7 c2b0 c7b9']] as const) {
    start(kind);
    play(line);
    assert.match(new ChessRoom(dir).assistant({action:'get'}),/同局面第 2 次/);
    const end=play(line);
    assert.equal(end.winner,'draw');
    assert.equal(end.reason,'三次重复局面');
    assert.deepEqual(new ChessRoom(dir).snapshot(),end);
    assert.equal(ui('undo').turn,'player');
    ui('exit');
  }
});

test('同一存档的旧窗口、旧回复和损坏的派生数据不会覆盖新棋局',t=>{
  const {start,state,ui,dir}=setup(t);
  start();
  const s=ui('move',{at:'e2e4'});
  const old=new ChessRoom(dir);
  ui('computer');
  assert.match(old.assistant({action:'move',at:'#1',gameId:s.id,ply:1}),/已更新/);
  assert.deepEqual(old.snapshot(),state());
  const file=join(dir,'chess.json');
  const raw=JSON.parse(readFileSync(file,'utf8'));
  writeFileSync(file,JSON.stringify({...raw,board:{},legal:['a1a2'],winner:'player',turn:'assistant',status:'finished'}));
  assert.deepEqual(new ChessRoom(dir).snapshot(),state());
  raw.moves[0].at='a1a8';
  writeFileSync(file,JSON.stringify(raw));
  assert.equal(new ChessRoom(dir).snapshot().status,'idle');
});

for(const kind of ['chess','xiangqi'] as const) {
  test(kind+' 121 手实际推进，重启后完整文本局面和合法列表与连续对弈一致',t=>{
    const {room,start,ui,bot,state,dir}=setup(t);
    const reference=kind==='chess'?new Chess():new Xiangqi();
    start(kind);
    for(let i=0;i<121;i++) {
      const legal=reference.moves({verbose:true}).map(m=>m.lan).sort();
      assert.deepEqual(state().legal.sort(),legal,'第 '+(i+1)+' 手');
      const at=legal[(i*19+7)%legal.length];
      reference.move(at);
      if(i%2===0) ui('move',{at});
      else bot('move',{at});
      assert.equal(state().moves.length,i+1);
    }
    const p=room.takePrompt()!;
    assert.ok(p.includes('FEN '+reference.fen()));
    assert.match(p,/ply=121/);
    assert.match(p,/你执黑/);
    assert.doesNotMatch(p,/115玩家/);
    assert.ok(p.includes('121玩家'+state().moves.at(-1)?.at));
    const s=state();
    for(const [sq,piece] of Object.entries(s.board)) assert.ok(p.includes(piece+sq));
    for(const at of s.legal) assert.ok(p.includes(':'+at));
    assert.ok(p.length<1800);
    const resumed=new ChessRoom(dir);
    assert.deepEqual(resumed.snapshot(),s);
    const status=resumed.assistant({action:'get'});
    assert.ok(status.includes(reference.fen()));
    resumed.assistant({action:'move',gameId:s.id,ply:121,at:'#1'});
    assert.equal(resumed.snapshot().moves[121].at,s.legal[0]);
    assert.equal(resumed.snapshot().moves[121].by,'assistant');
    reference.move(s.legal[0]);
    assert.ok(resumed.assistant({action:'get'}).includes(reference.fen()));
  });
}

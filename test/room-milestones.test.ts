import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { AnniversaryBook, privateSource } from '../src/anniversaries.ts';
import { ExpressionBook } from '../src/expressions.ts';

const tz = 'Asia/Shanghai';
const at = new Date('2026-12-28T16:01:00Z');
const today = '2026-12-29';
const event = (id: string, text: string, source = 'desktop-pet', scope = 'desktop-pet.text') =>
  ({ id, text, source, scope, ts: at.toISOString() });

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'companion-room-milestones-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const book = new AnniversaryBook(dir);
  return { book, dir, file: join(dir, 'anniversaries.json') };
}

test('通话和三个棋种各留一条本地日期，重复回调、换局和重启均不重复', t => {
  const { book, dir, file } = fixture(t);
  for (const kind of ['call', 'chess', 'xiangqi', 'gomoku'] as const) {
    assert.equal(book.recordRoom(kind, 'abc-12', at, tz), true);
    assert.equal(book.recordRoom(kind, 'abc-12', at, tz), false);
    assert.equal(new AnniversaryBook(dir).recordRoom(kind, 'xyz-34', at, tz), false);
  }
  assert.deepEqual(book.list().map(r => [r.title, r.date]), [
    ['首次记录的通话', today], ['首次记录的国际象棋对局', today],
    ['首次记录的中国象棋对局', today], ['首次记录的五子棋对局', today],
  ]);
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(saved[0].sources, [
    { eventId: 'room:call:abc-12', at: at.toISOString(), scope: 'desktop', kind: '首次记录的通话', date: today },
  ]);
  const nextYear = '2027-12-29';
  assert.match(book.candidate(nextYear, tz, event('e', '你好', 'companion.call', 'main'), [])!.reason, /通话.*1 周年/);
  assert.equal(book.candidate(nextYear, tz, event('e', '[QQ 私聊] 小林：你好', 'qq', 'qq:private:12345'), []), null);
});

test('保留已有本人明确日期，同种房间纪念日不能以其他说法重复生成', t => {
  const { book } = fixture(t);
  const recalled = event('first', '昨天我们第一次视频通话');
  const chess = event('chess', '我们昨天第一次一起下了国际象棋');
  assert.equal(book.collect([recalled, chess], tz, +at), 2);
  assert.equal(book.recordRoom('call', 'later', at, tz), false);
  assert.equal(book.recordRoom('chess', 'later', at, tz), false);
  assert.equal(book.list()[0].title, '第一次视频通话');
  assert.equal(book.list()[0].date, '2026-12-28');
  assert.equal(book.recordRoom('xiangqi', 'earlier', at, tz), true);
  assert.equal(book.collect([event('third', '今天我们第一次下中国象棋', 'companion.xiangqi', 'main')], tz, +at), 0);
  assert.equal(book.list().length, 3);
});

test('编辑、合并、忽略后按原始证据去重，不能通过重放或整理原文复活', t => {
  const { book, dir } = fixture(t);
  book.recordRoom('call', 'abc', at, tz);
  book.recordRoom('gomoku', 'def', at, tz);
  const [a, b] = book.list();
  book.update({ action: 'merge', id: b.id, targetId: a.id }, today);
  book.update({ action: 'edit', id: a.id, title: '一起玩的晚上', date: '2026-11-27' }, today);
  book.update({ action: 'ignore', id: a.id }, today);
  const reloaded = new AnniversaryBook(dir);
  assert.equal(reloaded.recordRoom('call', 'next-1', at, tz), false);
  assert.equal(reloaded.recordRoom('gomoku', 'next-2', at, tz), false);
  assert.equal(reloaded.collect([event('voice', '我们今天第一次打电话'), event('game', '今天我们第一次下五子棋')], tz, +at), 0);
  assert.deepEqual(reloaded.list(), [{ id: a.id, date: '2026-11-27', title: '一起玩的晚上', ignored: true }]);
});

test('只把 main 下的四类真人房间原话用于本机表达学习，群聊和普通工具事件不能混入', t => {
  const { dir } = fixture(t);
  const events = ['call', 'chess', 'xiangqi', 'gomoku'].map((kind, i) =>
    event('e' + i, ['好耶，终于通关啦', '好耶，又赢了一次', '好耶，成功过关', '好耶，今天真开心'][i],
      'companion.' + kind, 'main'));
  for (const e of events) {
    assert.deepEqual(privateSource(e), { scope: 'desktop', text: e.text });
    assert.equal(privateSource({ ...e, scope: 'qq:group:12345' }), null);
    assert.equal(privateSource({ ...e, text: '[QQ 群] 群友：你好' }), null);
    assert.equal(privateSource({ ...e, source: 'companion' }), null);
    assert.equal(privateSource({ ...e, source: 'companion.call.reply' }), null);
  }
  const rules = new ExpressionBook(dir);
  const cfg = { memoryEnabled: true, memoryCapture: true, expressionLearningEnabled: true, companionOwnerQq: '' };
  assert.equal(rules.scan(events.map(e => ({ ...e, scope: 'qq:group:12345' })), cfg, +at), 0);
  assert.equal(rules.scan(events, cfg, +at), 1);
  assert.equal(rules.panel(events, cfg, tz).items[0].count, 4);
});

test('无效编号、错误日期或损坏的文件不会写入或者覆盖原记录', t => {
  const { book, dir, file } = fixture(t);
  assert.equal(book.recordRoom('call', '用户说过的秘密', at, tz), false);
  assert.equal(book.recordRoom('call', 'valid-id', new Date('invalid'), tz), false);
  assert.deepEqual(book.list(), []);
  writeFileSync(file, 'broken');
  assert.equal(new AnniversaryBook(dir).recordRoom('call', 'valid-id', at, tz), false);
  assert.equal(readFileSync(file, 'utf8'), 'broken');
});

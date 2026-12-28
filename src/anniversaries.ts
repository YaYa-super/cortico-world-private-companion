/** 根据本人原话或可核对的房间记录整理。保留来源编号，不复制私聊原文到纪念日或主动提示。 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MemoryRecord, RawEvent } from './memory-store.ts';
import { writeJsonAtomic } from './store.ts';
import { localDate, localParts } from './time.ts';

interface Evidence {
  eventId: string;
  at: string;
  scope: string;
  kind: string;
  date: string;
}
interface Anniversary {
  id: string;
  title: string;
  date: string;
  ignored: boolean;
  sources: Evidence[];
}

// 保守处理第一版能辨认的共同经历。完整句必须成立，不能只靠“第一次”关键词。
const milestones: [string, RegExp][] = [
  ['第一次见面', /^(?:见面|见了面|相遇|认识)$/],
  ['第一次聊天', /^(?:聊天|聊了天|说上话)$/],
  ['第一次一起看视频', /^(?:一起|共同)?看(?:完了?|了)?(?:B站|哔哩哔哩)?(?:的)?视频$/i],
  ['第一次一起看电影', /^(?:一起|共同)?看(?:完了?|了)?电影$/],
  ['第一次一起玩游戏', /^(?:一起|共同)?(?:玩|打)了?游戏$/],
  ['第一次下国际象棋', /^(?:一起|共同)?(?:下|玩)了?(?:一盘|一局)?国际象棋$/],
  ['第一次下中国象棋', /^(?:一起|共同)?(?:下|玩)了?(?:一盘|一局)?中国象棋$/],
  ['第一次下五子棋', /^(?:一起|共同)?(?:下|玩)了?(?:一盘|一局)?五子棋$/],
  ['第一次语音通话', /^(?:打了?)?(?:语音电话|语音通话|电话|通话)$/],
  ['第一次视频通话', /^(?:打了?)?(?:视频电话|视频通话)$/],
  ['第一次完成约定', /^(?:一起|共同)?(?:兑现|完成|实现)了?(?:我们|这|那|一个)?(?:的)?(?:约定|承诺)$/],
  ['第一次共同创作', /^(?:一起|共同)(?:写|创作)(?:完了?|了)?(?:小说|故事|作品)$/],
];

// 插件可能在相识多年后才启用，房间记录只说明第一次留档。不同棋种分别计算。
const roomTitles = {
  call: '首次记录的通话', chess: '首次记录的国际象棋对局',
  xiangqi: '首次记录的中国象棋对局', gomoku: '首次记录的五子棋对局',
};
const explicitKinds = new Map([
  [roomTitles.call, ['第一次语音通话', '第一次视频通话']],
  [roomTitles.chess, ['第一次下国际象棋']],
  [roomTitles.xiangqi, ['第一次下中国象棋']],
  [roomTitles.gomoku, ['第一次下五子棋']],
]);
function sameKind(a: string, b: string): boolean {
  return a === b || !!explicitKinds.get(a)?.includes(b) || !!explicitKinds.get(b)?.includes(a);
}
function filed(rows: Anniversary[], item: Evidence) {
  return rows.some(row => row.sources.some(s => s.eventId === item.eventId
    || (s.scope === item.scope && sameKind(s.kind, item.kind))));
}

const who = '(?:我们俩?|咱们俩?|我和你|你和我|我跟你|你跟我|咱俩)';
const before = new RegExp('^(?:#[，,]?是?' + who + '|' + who + '(?:在|就)?#)(?:终于)?第一次(.+)$');
const after = new RegExp('^' + who + '第一次(.+?)(?:是|是在|在)#$');
const together = /^#[，,]?我?(?:终于)?第一次(?:和|跟)你(.+)$/;

function milestone(action?: string): string | undefined {
  if (!action) return;
  const clean = action.replace(/[了啦呀啊呢哦喵]+$/, '');
  return milestones.find(([, pattern]) => pattern.test(clean))?.[0];
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

/** 桌宠输入带 [typed]/[voice] 和昵称。QQ 同一个 senderKey 也会出现在群里，必须另核实信封。 */
export function privateSource(event: Pick<RawEvent, 'source' | 'scope' | 'text'>): { scope: string; text: string } | null {
  if (typeof event.text !== 'string') return null;
  // 仅接受由房间回调单独写入的本人原话，排除同名群聊和主会话中的工具事件。
  if (event.scope === 'main' && /^companion\.(?:call|chess|xiangqi|gomoku)$/.test(event.source)) {
    if (!event.text.trim() || /^\s*\[(?:QQ 群|群聊|群)\]/.test(event.text)) return null;
    return { scope: 'desktop', text: event.text };
  }
  if (event.source === 'desktop-pet' && /^desktop-pet\.(text|chat|voice)$/.test(event.scope)) {
    return { scope: 'desktop', text: event.text.replace(/^\[(?:typed|voice)\]\s*[^:\n]*:\s*/, '') };
  }
  if (event.source !== 'qq' || !/^qq:(private:)?\d+$/.test(event.scope)) return null;
  const matched = /^\[QQ 私聊\]\s*[^：\n]*：(.+)$/.exec(event.text);
  return matched ? { scope: event.scope.replace('qq:private:', 'qq:'), text: matched[1] } : null;
}

function evidence(event: RawEvent, tz: string, now: number): Evidence | null {
  if (!event.id || typeof event.text !== 'string' || !event.text.includes('第一次') || !(Date.parse(event.ts) <= now)) return null;
  const source = privateSource(event);
  if (!source) return null;
  const text = source.text.replace(/\s+/g, '').replace(/[！!。~～]+$/, '');
  const dates = text.match(/今天|今晚|刚才|刚刚|昨天|昨晚|前天|\d{4}(?:年\d{1,2}月\d{1,2}[日号]|[-/]\d{1,2}[-/]\d{1,2})/g);
  if (dates?.length !== 1) return null;
  const token = dates[0];
  const { date: sent, hour } = localParts(new Date(event.ts), tz);
  if (token === '今晚' && hour < 18) return null;
  let date: string;
  if (/^\d/.test(token)) {
    date = token.split(/\D+/).slice(0, 3).map(n => n.padStart(2, '0')).join('-');
    if (!validDate(date) || date > sent) return null;
  } else {
    const days = token === '前天' ? 2 : token.startsWith('昨') ? 1 : 0;
    date = new Date(Date.parse(sent + 'T00:00:00Z') - days * 86_400_000).toISOString().slice(0, 10);
  }
  // 日期只能修饰这次互动，不能把“今天想起上个月……”里的今天用作发生日。
  const statement = text.replace(token, '#');
  const kind = milestone((before.exec(statement) ?? after.exec(statement) ?? together.exec(statement))?.[1]);
  return kind ? { eventId: event.id, at: event.ts, scope: source.scope, kind, date } : null;
}

export class AnniversaryBook {
  private readonly path: string;
  private rows: Anniversary[] = [];
  private damaged = false;

  constructor(dir: string) {
    this.path = join(dir, 'anniversaries.json');
    try {
      const rows = JSON.parse(readFileSync(this.path, 'utf8'));
      if (!Array.isArray(rows) || !rows.every(row => row?.id && typeof row.title === 'string' && validDate(row.date)
        && typeof row.ignored === 'boolean' && Array.isArray(row.sources) && row.sources.length
        && row.sources.every((s: Evidence) => s?.eventId && s.scope && s.kind && validDate(s.date)))) {
        throw new Error('纪念日记录损坏');
      }
      this.rows = rows;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.damaged = true;
    }
  }

  private save(rows: Anniversary[]) {
    if (this.damaged) throw new Error('纪念日记录无法读取，已保留原文件。');
    writeJsonAtomic(this.path, rows);
    this.rows = rows;
  }

  list() {
    if (this.damaged) throw new Error('纪念日记录无法读取，已保留原文件。');
    return this.rows.map(({ id, title, date, ignored }) => ({ id, title, date, ignored }));
  }

  recordRoom(kind: keyof typeof roomTitles, id: string, at: Date, tz: string): boolean {
    if (this.damaged || !Object.hasOwn(roomTitles, kind) || typeof id !== 'string'
      || !/^[a-zA-Z0-9:_-]{1,128}$/.test(id) || !Number.isFinite(at.getTime())) return false;
    const date = localParts(at, tz).date;
    if (!validDate(date)) return false;
    const title = roomTitles[kind];
    const source = { eventId: 'room:' + kind + ':' + id, at: at.toISOString(), scope: 'desktop', kind: title, date };
    if (filed(this.rows, source)) return false;
    this.save([...this.rows, { id: randomUUID(), title, date, ignored: false, sources: [source] }]);
    return true;
  }

  collect(events: RawEvent[], tz: string, now = Date.now()): number {
    if (this.damaged) return 0;
    const rows = this.rows.slice();
    for (const event of events) {
      const item = evidence(event, tz, now);
      if (!item) continue;
      // 改名、调日期、忽略或合并均保留证据。再扫描旧对话不能推翻面板决定。
      if (filed(rows, item)) continue;
      rows.push({ id: randomUUID(), title: item.kind, date: item.date, ignored: false, sources: [item] });
    }
    const added = rows.length - this.rows.length;
    if (added) this.save(rows);
    return added;
  }

  update(input: unknown, today: string) {
    if (!input || typeof input !== 'object') throw new Error('请指定纪念日。');
    const { id, action, title, date, targetId } = input as Record<string, unknown>;
    const record = this.rows.find(row => row.id === id);
    if (!record) throw new Error('找不到该纪念日，请刷新面板。');
    const next = { ...record };
    if (action === 'merge') {
      const target = this.rows.find(row => row.id === targetId);
      if (!target || target === record || target.ignored) throw new Error('请选择另一条未忽略的纪念日。');
      this.save(this.rows.filter(row => row !== record).map(row => row !== target ? row
        : { ...row, sources: [...row.sources, ...record.sources] }));
      return;
    }
    if (action === 'edit') {
      if (title !== undefined) {
        if (typeof title !== 'string' || !title.trim() || title.trim().length > 50 || /[<>\r\n]/.test(title)) {
          throw new Error('纪念日名称请填写 1 到 50 个字，请勿包含换行或尖括号。');
        }
        next.title = title.trim();
      }
      if (date !== undefined) {
        if (!validDate(date) || date > today) throw new Error('请选择真实发生的日期，不能晚于今天。');
        next.date = date;
      }
    } else if (action === 'ignore' || action === 'restore') {
      next.ignored = action === 'ignore';
    } else throw new Error('不支持的纪念日操作。');
    this.save(this.rows.map(row => row === record ? next : row));
  }

  /** 同一自然日只交给鱼鱼考虑一次。不能把 QQ 私聊里的回忆带到另一人或群聊。 */
  candidate(today: string, tz: string, last: RawEvent | null, records: readonly MemoryRecord[]) {
    const scope = last ? privateSource(last)?.scope : 'desktop';
    if (!scope || this.damaged) return null;
    const matches = (date: string) => date.slice(5) === today.slice(5) && date < today;
    const day = this.rows.find(row => !row.ignored && row.sources[0].scope === scope && matches(row.date));
    if (day) {
      const years = Number(today.slice(0, 4)) - Number(day.date.slice(0, 4));
      return { key: 'anniversary:shared:' + day.id + ':' + today, reason: '今天是「' + day.title + '」' + years + ' 周年。' };
    }
    // 旧的 qq:<号> 记忆不区分私聊、群聊，只回顾来源明确的经历。
    const sameScope = (value: string) => scope === 'desktop'
      ? /^(main|desktop-pet\.(text|chat|voice))$/.test(value) : value === scope.replace('qq:', 'qq:private:');
    const alreadyFiled = (text: string) => {
      const actions = text.replace(/\s+/g, '').split('第一次').slice(1)
        .map(fragment => milestone(fragment.replace(/^(?:和|跟)你/, '').split(/[。，！？!?,]/)[0]));
      return this.rows.some(row => row.sources.some(s => s.scope === scope
        && (actions.some(kind => kind && sameKind(kind, s.kind)) || text.includes(s.kind) || text.includes(row.title))));
    };
    // 保留普通的往年回忆。不能借普通经历再次提醒已经修正或忽略的同一事件。
    const past = records.filter(r => r.kind === 'episode' && !r.archived && r.reviewStatus === 'approved'
      && r.importance >= 0.6 && !r.tags.some(tag => ['legacy-chat', 'recap', 'musing'].includes(tag))
      && sameScope(r.scope) && matches(localDate(r.ts, tz)) && !alreadyFiled(r.text))
      .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))[0];
    if (!past) return null;
    const when = Number(today.slice(0, 4)) - Number(localDate(past.ts, tz).slice(0, 4)) === 1 ? '去年的今天' : '往年的今天';
    return { key: 'anniversary:' + past.id + ':' + today, reason: when + '：' + past.text.slice(0, 60) };
  }
}

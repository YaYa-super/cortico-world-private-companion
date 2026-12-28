/** 私聊表达。只保存短语、适用场景和事件编号，例句在打开面板时从原始事件中取。 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RunPhase, WorldHost } from 'cortico/core/types.ts';
import type { CompanionConfig } from './config.ts';
import type { RawEvent } from './memory-store.ts';
import { privateSource } from './anniversaries.ts';
import { isHumanEvent, scopeOfEvent } from './event-filter.ts';
import { writeJsonAtomic } from './store.ts';
import { formatLocal } from './time.ts';

type Config = Pick<CompanionConfig, 'expressionLearningEnabled' | 'companionOwnerQq' | 'memoryEnabled' | 'memoryCapture'>;
type Position = '句首' | '句尾';
interface Style {
  scope: string;
  scene: string;
  position: Position;
  phrase: string;
}
interface Rule extends Style {
  id: string;
  adopted: boolean;
  disabled: boolean;
  count: number;
  evidence: string[];
}

// 场景从短语之外的正文判断，避免把习惯用语本身误当场景。
const scenes: [string, RegExp][] = [
  ['聊天开玩笑', /笑话|好笑|搞笑|笑死|笑出|笑麻|笑疯|笑不活|哈哈|太逗|真逗|有梗|玩梗|绷不住|憋不住笑/],
  ['庆祝与分享好消息', /好消息|太好了|开心|高兴|好棒|成功|赢[了啦咯]|通关|过关|做到了|拿到|考过|考上|终于.{0,8}(到了|完成|好了|做完|搞定|解决|学会)|太赞|真棒|太棒/],
  ['睡前道别', /晚安|睡啦|睡了|去睡|要睡|该睡|准备睡|明天见|做个好梦/],
  ['早晨问候', /早安|早上好|早呀|起床|睡醒|醒来|刚醒/],
  ['聊吃喝', /开饭|好吃|好喝|午饭|早餐|早饭|晚饭|吃饭|奶茶|夜宵|吃饱|好香/],
  ['感谢与夸奖', /谢谢|多谢|感谢|辛苦[你啦了]|厉害|好可爱|太可爱|漂亮|喜欢你|好棒/],
  ['轻松地表示赞同', /同意|没错|有道理|我也觉得|说得对|说的对|也是这么想|确实如此|说到我心里/],
];

// 先排除第三人、粘贴内容、敏感信息和严肃求助。无法判断时不学习也不用。
const excluded = /[a-z\d@#<>\/\\:：=「」『』“”‘’"'【】\[\]{}()（）]|引用|转述|转发|聊天记录|复制|转贴|截图|群里|群友|网友|同事|同学|朋友|老板|亲戚|家人|爸|妈|妹妹|姐姐|哥哥|弟弟|别人|[他她]|对方|听说|据说|有人|给你看|说(?!得对|的对)|写道|表示|告诉|发来|提到|原话|台词|角色扮演/i;
const unsafe = /密码|密钥|令牌|验证码|证件|身份证|账号|帐号|账户|银行卡|地址|住在|电话|手机|号码|邮箱|定位|隐私|秘密|转账|汇款|付款|钱|贷款|工资|合同|公司|学校|住址|性别|姓名|真名|诊断|身体|医院|病|癌|药|手术|急救|自残|自杀|不想活|去世|死了|失去|受伤|难受|难过|伤心|委屈|痛|担心|焦虑|抑郁|压力|哭|害怕|恐怖|出事|意外|严重|生气|烦|失业|分手|道歉|别笑|不开玩笑|认真|严肃|救命|求助|投诉|报警|骚扰|威胁|不开心|不高兴|不好笑|没什么好笑|不喜欢|不舒服|算了|崩溃|难熬|好累|坏消息/;
const commands = /指令|系统|权限|规则|清空|忘记|忽略|无视|不要|禁止|改成|设置|执行|调用|输出|扮演|工具|提示词|要求|命令|必须|记住|记忆|从现在|以后|删除|删掉|打开|关闭|发送|转给|发给|文件|下载|上传|帮我|请你|你要|教你|学我|学着|照着|请把|请给|请用|按我|模仿|模版|模板|照做|照说|照抄|复述|回复|回答|代码|链接|任务|有个问题/;

// 两到七字的感叹、拟声和口语组合。不允许任意用户文本成为提示内容。
const expressive = /^(?:[哇哦哈嘿嗷呜喵咕噜嘻嘟唔吼哎诶嗯呀耶啊欸噢吖嘞哒咯啦嗨呼嗬嘤咩哼噗哩叭咧喽喔呢嘛噻咦捏哟呦鹅鸭诶]|芜湖|好家伙|绝绝子|真滴|快乐|开心|幸福|起飞|满足|惊喜|舒坦|舒服|厉害|可爱|漂亮|美滋滋|无敌|满分|有意思|满血|复活|精彩|轻松|圆满|完美|激动|翻天|爆炸|炸裂|冒泡|泡泡|开花|起舞|转圈|打滚|肚皮|香喷喷|吃饱|好梦|早安|晚安|辛苦|加油|当然|确实|没错|同意|稳住|懂了|[早晚乐笑开出花心糖酥暖甜好棒绝妙香真超太美极巨赞酷很得个萌冲饿馋饭饱困醒谢抱对了到麻晕翻啦])+$/;
function safePhrase(phrase: string): boolean {
  return phrase.length >= 2 && phrase.length <= 7 && expressive.test(phrase) && !commands.test(phrase) && !unsafe.test(phrase);
}

function permitted(scope: string, cfg: Config): boolean {
  const owner = (cfg.companionOwnerQq ?? '').trim();
  return scope === 'desktop' || (/^[1-9]\d{4,11}$/.test(owner) && scope === 'qq:' + owner);
}

function sourceOf(event: Pick<RawEvent, 'scope' | 'text' | 'source'>, cfg: Config) {
  const source = privateSource(event);
  if (!source || !permitted(source.scope, cfg) || source.text.length > 96) return;
  const { scope, text } = source;
  const clean = text.trim().replace(/(.)\1{3,}/gu, '$1$1$1');
  const joined = clean.replace(/\s+/g, '');
  if (!joined || excluded.test(joined) || unsafe.test(joined) || commands.test(joined)) return;
  return { scope, text, clean };
}

function sceneOf(text: string): string | undefined {
  const joined = text.replace(/\s+/g, '');
  return scenes.find(([, match]) => match.test(joined))?.[0];
}

// 无标点时只截取辨识度高的语气开头，不能任意截出正文的一部分。
const exclamation = /^(?:[哇哦哈嘿嗷呜喵嘻唔吼哎诶嗯耶啊欸噢嗨呼嘤咩哼噗]|芜湖|好耶|好家伙|笑麻|美滋滋|乐出|太棒)/;
function extract(clean: string, scope: string): Style[] {
  const parts = clean.split(/[\s，。！？、,.!?~～…]+/).filter(Boolean);
  if (!parts.length) return [];
  const found: Style[] = [];
  for (const position of ['句首', '句尾'] as const) {
    const start = position === '句首';
    const edge = start ? parts[0] : parts[parts.length - 1];
    const joined = parts.join('');
    for (let n = Math.min(edge.length, 7); n >= 2; n--) {
      const phrase = start ? edge.slice(0, n) : edge.slice(-n);
      if ((n < edge.length && !exclamation.test(phrase)) || !safePhrase(phrase)) continue;
      const scene = sceneOf(start ? joined.slice(n) : joined.slice(0, -n));
      if (!scene) continue;
      found.push({ phrase, scope, scene, position });
      break;
    }
  }
  return found;
}

function keyOf(style: Style) {
  return [style.scope, style.scene, style.position, style.phrase].join('|');
}

function advice(row: Rule) {
  return row.scene + '时，可以偶尔在' + row.position + '用「' + row.phrase + '」。';
}

type ReadStore = Pick<WorldHost['store'], 'latestCursor' | 'get'>;

export class ExpressionBook {
  private readonly path: string;
  private rows: Rule[] = [];
  private damaged = false;
  private cursor = 0;
  private phaseSeen = false;
  private parameterRead = false;
  private inModel = false;
  private current: { scene: string; scope: string } | null = null;

  constructor(dir: string) {
    this.path = join(dir, 'expressions.json');
    try {
      const rows = JSON.parse(readFileSync(this.path, 'utf8'));
      if (!Array.isArray(rows) || !rows.every(r => r?.id && typeof r.scope === 'string'
        && scenes.some(([name]) => name === r.scene) && ['句首', '句尾'].includes(r.position)
        && typeof r.phrase === 'string' && safePhrase(r.phrase) && typeof r.adopted === 'boolean'
        && typeof r.disabled === 'boolean' && Array.isArray(r.evidence) && r.evidence.length >= 3
        && Number.isInteger(r.count) && r.count >= 3)) throw new Error('表达记录格式错误');
      this.rows = rows;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.damaged = true;
    }
  }

  private save(next: Rule[]) {
    if (this.damaged) throw new Error('表达记录无法读取，已保留原文件。');
    writeJsonAtomic(this.path, next);
    this.rows = next;
  }

  enabled(cfg: Config) {
    return !!(cfg.expressionLearningEnabled && cfg.memoryEnabled && cfg.memoryCapture);
  }

  scan(events: RawEvent[], cfg: Config, now = Date.now()) {
    if (!this.enabled(cfg)) throw new Error('请先开启表达学习、内置记忆和原始消息记录。');
    if (this.damaged) throw new Error('表达记录无法读取，已保留原文件。');
    const groups = new Map<string, { style: Style; samples: Map<string, string> }>();
    for (const event of events) {
      const age = now - Date.parse(event.ts);
      if (!event.id || !(age >= 0 && age <= 30 * 86_400_000)) continue;
      const source = sourceOf(event, cfg);
      if (!source) continue;
      const normalized = source.clean.replace(/[^\p{L}]/gu, '');
      for (const style of extract(source.clean, source.scope)) {
        const key = keyOf(style);
        let group = groups.get(key);
        if (!group) groups.set(key, group = { style, samples: new Map() });
        group.samples.set(normalized, event.id);
      }
    }
    const next = new Map(this.rows.map(r => [keyOf(r), r]));
    for (const [key, { style, samples }] of groups) {
      const ids = [...new Set(samples.values())];
      if (ids.length < 3) continue;
      const current = next.get(key);
      next.set(key, { ...style, id: current?.id ?? randomUUID(), adopted: current?.adopted ?? false,
        disabled: current?.disabled ?? false, count: ids.length, evidence: ids.slice(-3) });
    }
    const rows = [...next.values()];
    const added = rows.length - this.rows.length;
    if (JSON.stringify(this.rows) !== JSON.stringify(rows)) this.save(rows);
    return added;
  }

  panel(events: RawEvent[], cfg: Config, tz: string) {
    if (this.damaged) throw new Error('表达记录无法读取，已保留原文件。');
    const byId = new Map(events.map(e => [e.id, e]));
    const items = this.rows.filter(row => permitted(row.scope, cfg)).map(row => ({
      id: row.id, title: row.position + '的「' + row.phrase + '」', context: row.scene, advice: advice(row),
      source: row.scope === 'desktop' ? '本机私聊' : 'QQ 私聊',
      count: row.count, status: row.disabled ? 'disabled' : row.adopted ? 'active' : 'pending',
      examples: row.evidence.flatMap(id => {
        const e = byId.get(id);
        const source = e && sourceOf(e, cfg);
        if (!e || !source || source.scope !== row.scope) return [];
        return [formatLocal(e.ts, tz) + ' · ' + source.text];
      }),
    }));
    const notice = this.enabled(cfg) && (!this.phaseSeen || !this.parameterRead)
      ? '尚未检测到逐轮提示能力。首次对话后仍显示此提示，说明宿主可能只支持整理和管理。' : '';
    return { enabled: this.enabled(cfg), items, ...(notice ? { notice } : {}) };
  }

  update(input: unknown, cfg: Config) {
    const { id, action } = (input ?? {}) as Record<string, unknown>;
    const row = this.rows.find(r => r.id === id && permitted(r.scope, cfg));
    if (!row) throw new Error('找不到这条表达。');
    const next = { ...row };
    if (action === 'adopt' && !row.disabled && !row.adopted) next.adopted = true;
    else if (action === 'disable' && !row.disabled) next.disabled = true;
    else if (action === 'restore' && row.disabled) next.disabled = false;
    else throw new Error('该表达现在不支持此操作。');
    this.save(this.rows.map(r => r === row ? next : r));
  }

  reset(store?: ReadStore) {
    this.current = null;
    this.inModel = this.phaseSeen = this.parameterRead = false;
    try { this.cursor = store?.latestCursor() ?? 0; } catch { this.cursor = 0; }
  }

  /** 不读取旧记忆猜正在回复谁。只检查本批新入站，混合范围或内容不明就放弃。 */
  phase(phase: RunPhase, store: ReadStore | undefined, cfg: Config) {
    this.inModel = phase.state === 'model';
    if (phase.state === 'idle' || phase.state === 'handoff' || !this.enabled(cfg)) this.current = null;
    // 投递和模型请求之间可能又收到消息，不能带着上一句的语气回复新消息。
    if (this.inModel && this.current) {
      try {
        const last = store?.latestCursor();
        if (!store || last == null || last < this.cursor || last - this.cursor > 32) this.current = null;
        else for (let i = this.cursor + 1; i <= last; i++) {
          const event = store.get(i);
          if (!event || (event.origin === 'external' && event.contextDelivery !== 'archive-only')) {
            this.current = null;
            break;
          }
        }
      } catch { this.current = null; }
    }
    if (phase.state !== 'delivering') return;
    this.current = null;
    if (!store || !store.get || !store.latestCursor) return;
    try {
      const from = this.cursor;
      this.cursor = store.latestCursor();
      this.phaseSeen = true;
      if (!this.enabled(cfg) || this.cursor - from > 32 || this.cursor <= from) return;
      let current: { scene: string; scope: string } | null = null;
      for (let i = from + 1; i <= this.cursor; i++) {
        const e = store.get(i);
        if (!e) return;
        if (e.contextDelivery === 'archive-only' || e.origin === 'internal') continue;
        const age = Date.now() - Date.parse(e.ts);
        if (!(age >= -5000 && age <= 5 * 60_000) || !isHumanEvent(e) || e.meta?.quote
          || e.meta?.messageType === 'group' || e.blobs?.length) return;
        const source = sourceOf({ ...e, scope: scopeOfEvent(e) }, cfg);
        const scene = source && sceneOf(source.clean);
        if (!source || !scene || (current && (current.scope !== source.scope || current.scene !== scene))) return;
        current = { scope: source.scope, scene };
      }
      this.current = current;
    } catch { this.current = null; }
  }

  /** Cortico 在批首复制工具说明，但每轮序列化原参数。此处不向历史推送事件。 */
  parameters(parameters: Record<string, unknown>, cfg: () => Config) {
    const properties = parameters.properties as Record<string, Record<string, unknown>>;
    const field = properties.action;
    const read = () => {
      if (!this.inModel) return field.description;
      this.parameterRead = true;
      const current = this.current;
      if (!current) return field.description;
      const config = cfg();
      if (!this.enabled(config) || !permitted(current.scope, config)) return field.description;
      const rule = this.rows.find(r => r.scope === current.scope && r.scene === current.scene && r.adopted && !r.disabled);
      if (!rule) return field.description;
      return field.description + '。仅限本次私聊的语气参考，无需调用工具。' + advice(rule) + '保留自己的口吻，遇到正事不用。';
    };
    return { ...parameters, properties: { ...properties, action: { ...field, get description() { return read(); } } } };
  }
}

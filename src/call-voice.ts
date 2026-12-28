type Synthesize = (text: string, signal: AbortSignal) => Promise<string>;

const MAX_PARTS = 12;
const MAX_WAV_CHARS = 8 * 1024 * 1024;

// 输入来自通话工具（最多 400 字）。把网址、带小数点的数字和拉丁单词作为整体看待。
const tokens = /(?:https?:\/\/|www\.)[\w./~:#?@!$&'()*+,;=%-]*[\w/~#=%-]|[\p{Script=Latin}\d]+(?:[.’'-][\p{Script=Latin}\d]+)*|[。！？!?…；;.]+[”’」』】）》"')\]]*|\r?\n|./gisu;
const stop = /^[。！？!?…；;.\r\n]/;
const phrase = /[\p{L}\p{N}\p{So}].*?[\p{L}\p{N}\p{So}]/su;
const abbreviation = /\b(?:Mrs?|Ms|Dr|Prof|Sr|Jr|e\.g|i\.e)\.$/i;

function split(text: string): string[] {
  const chunks: string[] = [];
  let line = '', pause = 0;
  const flush = (end = line.length) => {
    // 第一段有自然停顿时先出声，避免留下只有一两个字的尾巴。
    if (!chunks.length && pause >= 12 && end - pause >= 10 && /[，,：]/.test(line[pause - 1])) {
      chunks.push(line.slice(0, pause), line.slice(pause, end));
    } else chunks.push(line.slice(0, end));
    line = line.slice(end);
    pause = 0;
  };
  for (const token of text.match(tokens) ?? []) {
    // 没有自然断点的长单词也能分段，u 标志保证不会拆开代理对。
    const units = token.length > 60 && !/^(https?:\/\/|www\.)/i.test(token)
      ? token.match(/.{1,48}/gsu)! : [token];
    for (const unit of units) {
      if (!stop.test(unit) && line.length + unit.length > 60 && line.trim()) {
        if (pause >= 16) flush(pause);
        if (line.length + unit.length > 60 && line.trim()) flush();
      }
      line += unit;
      if (/^[，、：,:\s]/.test(unit)) pause = line.length;
      if (stop.test(unit) && phrase.test(line) && !abbreviation.test(line)) flush();
    }
  }
  if (line.trim()) {
    if (chunks.length && !phrase.test(line)) chunks[chunks.length - 1] += line;
    else flush();
  }
  // 合并相邻短句，保留原文和顺序，限制一句回复能触发的请求数。
  while (chunks.length > MAX_PARTS) {
    let best = 0;
    for (let i = 1; i < chunks.length - 1; i++) {
      if (chunks[i].length + chunks[i + 1].length < chunks[best].length + chunks[best + 1].length) best = i;
    }
    chunks.splice(best, 2, chunks[best] + chunks[best + 1]);
  }
  return chunks.map(chunk => chunk.trim());
}

/** 每条已确认的角色回复独享一条队列。只允许按序取下一段，最多等待一段。 */
export class CallVoice {
  readonly parts: string[];
  private readonly voice: Synthesize;
  private readonly signal: AbortSignal;
  private readonly recent = new Map<number, Promise<string>>();
  private next = 0;
  private completed = 0;

  constructor(text: string, voice: Synthesize, signal: AbortSignal) {
    this.parts = split(text);
    Object.freeze(this.parts);
    this.voice = voice;
    this.signal = signal;
  }

  get(index: number): Promise<string> {
    if (this.signal.aborted) return Promise.resolve('');
    const cached = this.recent.get(index);
    if (cached) return cached;
    if (index !== this.next || index >= this.parts.length || index > this.completed + 1) return Promise.resolve('');
    this.next++;
    const previous = this.recent.get(index - 1);
    const result = previous && this.completed < index
      ? previous.then(() => this.synthesize(index))
      : this.synthesize(index);
    this.recent.set(index, result);
    this.recent.delete(index - 2);
    return result;
  }

  private async synthesize(index: number): Promise<string> {
    const signal = this.signal;
    if (signal.aborted) return '';
    let cancel!: () => void;
    const stopped = new Promise<string>(resolve => { cancel = () => resolve(''); });
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const wav = await Promise.race([stopped, this.voice(this.parts[index], signal)]);
      return !signal.aborted && typeof wav === 'string' && wav.length <= MAX_WAV_CHARS ? wav : '';
    } catch {
      return '';
    } finally {
      signal.removeEventListener('abort', cancel);
      this.completed++;
    }
  }
}

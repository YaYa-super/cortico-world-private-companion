import type { BiliWatchReview } from './state.ts';

/** 模型可以补充本轮的指代。只有最终发送的消息中出现了原话才采用。 */
export type TopicHint = { topic: 'original' | 'other' | 'video'; quote: string; watchId?: string };

const words = new Intl.Segmenter('zh', { granularity: 'word' });
const filler = new Set(('今天 明天 昨天 前天 后天 上午 下午 中午 晚上 早上 现在 时候 最近 之前 这次 那个 这个 事情 '
  + '自己 我们 你们 主人 记得 提醒 一下 刚才 已经 还是 可以 怎么 怎么样 没有 看看 视频 看了 看完 分享 一个 觉得 对比 测评 '
  + '我去 楼下 楼上 这里 那里 这边 那边 对方 之后 一起 时间 到时 到点 别忘').split(' '));
const bvPattern = /BV[0-9a-zA-Z]{10}(?![0-9a-zA-Z])/g;
const aboutVideo = /视频|看了|看完|测评|评测|刷到|B站|哔哩|片子|UP主/i;

function normalize(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function terms(text: string): Set<string> {
  const result = new Set<string>();
  for (const part of words.segment(normalize(text))) {
    if (part.isWordLike && part.segment.length >= 2 && /\p{L}/u.test(part.segment)
      && !filler.has(part.segment)) result.add(part.segment);
  }
  return result;
}

function matchWatch(text: string, watches: BiliWatchReview[], offered?: string, hint?: TopicHint): BiliWatchReview | undefined {
  if (!watches.length) return;
  const ids = new Set(text.match(bvPattern));
  if (ids.size) {
    const hits = watches.filter(w => ids.has(w.bvid));
    return hits.length === 1 ? hits[0] : hits.find(w => w.id === offered);
  }
  const line = normalize(text);
  const titles = watches.filter(w => {
    const title = normalize(w.title);
    return title.length >= 5 && line.includes(title);
  });
  if (titles.length === 1) return titles[0];
  if (hint?.topic === 'video') return watches.find(w => w.id === hint.watchId);
  if (hint?.topic === 'original') return watches.find(w => w.id === offered);
  if (hint?.topic === 'other') return;
  if (!offered && !aboutVideo.test(text)) return;
  const spoken = terms(text);
  // 相似测评常共享产品名，只有多个线索且领先次选时才自动关联。
  const ranked = watches.map(w => {
    const title = terms(w.title);
    const thought = terms(w.thought ?? '');
    let score = 0;
    for (const term of spoken) score += title.has(term) ? 2 : thought.has(term) ? 1 : 0;
    return { w, score };
  }).sort((a, b) => b.score - a.score);
  if (ranked[0].score >= 4 && ranked[0].score >= (ranked[1]?.score ?? 0) + 2) return ranked[0].w;
}

function mentionsSubject(text: string, subject: Set<string>): boolean {
  const spoken = terms(text);
  const shared = [...subject].filter(term => spoken.has(term));
  const direct = shared.some(term => term.length >= 3) || shared.length >= 2;
  // 短问句里一个具体名词往往就足够。仅有问候或口头语时不猜。
  const question = shared.length > 0 && /[?？]|了吗|了没|如何|怎么样|别忘|记得|[嘛么没呢吗][呀啊喵。！!]*$/.test(text);
  const reference = /^(?:那|嗯|对了|喵|\s|[，,])*(?:后来|那件事|上次那件事|那事)(?:怎么样|咋样|有进展|解决|弄好|完成)(?:了|啦|吗|嘛|呢|呀|没|喵|[？?。！!\s])*$/u.test(text);
  return direct || question || reference;
}

/** 只用本轮可见发言。多句可以共同识别一个视频，追问则要在同一句里有依据。 */
export function contactTopic(input: {
  messages: string[]; subject?: string; watches: BiliWatchReview[]; offered?: string; hint?: TopicHint;
}): { discussed: boolean; watch?: BiliWatchReview } {
  const { messages, subject, watches, offered, hint } = input;
  const verified = hint?.quote && messages.some(line => line.includes(hint.quote)) ? hint : undefined;
  const watch = matchWatch(messages.join(' '), watches, offered, verified);
  if (!subject) return { discussed: false, watch };
  const keywords = terms(subject);
  const discussed = messages.some(message => message.split(/(?<=[。！？!?\n])/u).some(line => {
    if (line.match(bvPattern) || (watch && normalize(line).includes(normalize(watch.title)))) return false;
    if (verified && line.includes(verified.quote)) return verified.topic === 'original' && !offered;
    if (watch && aboutVideo.test(line)) return false;
    return mentionsSubject(line.trim(), keywords);
  }));
  return { discussed, watch };
}
